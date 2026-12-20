"""Carga das camadas territoriais reais no Supabase.

Fonte: as extrações de extrair_fontes.py, na pasta EXTRACAO_DIR.
Nada aqui inventa dado: o que não existe na extração fica registrado como lacuna.

Uso:
    uv run carregar.py --municipio paragominas
    uv run carregar.py --municipio paragominas --so car,deter
"""

from __future__ import annotations

import argparse
import csv
import gzip
import json
import os
import re
import sys
import time
import urllib.error
import urllib.request
from datetime import date, datetime, timezone
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent


def _ler_env() -> None:
    """Põe no ambiente o .env da raiz, sem sobrescrever o que já estiver lá."""
    arquivo = RAIZ / ".env"
    if arquivo.exists():
        for linha in arquivo.read_text().splitlines():
            linha = linha.strip()
            if linha and not linha.startswith("#") and "=" in linha:
                chave, valor = linha.split("=", 1)
                os.environ.setdefault(chave.strip(), valor.strip().strip('"'))


# Lido já na importação: EXTRACAO_DIR pode vir do .env.
_ler_env()

# Onde ficam os arquivos baixados das fontes. Sem EXTRACAO_DIR, numa pasta
# dentro do repositório, fora do git. No GitHub Actions os workflows apontam
# para o diretório de trabalho do runner.
EXTRACAO = Path(os.environ.get("EXTRACAO_DIR") or (RAIZ / "etl" / "extracao"))

# Os municípios vêm dos órgãos cadastrados no banco (tabela tenant), e não mais
# de uma lista fixa aqui: ver municipios.py.
from municipios import MUNICIPIOS

LOTE = 200

# Mesmas esperas do extrair_autos_pamgia.py, para não haver duas escadas de
# retentativa diferentes no mesmo ETL.
ESPERAS = (15, 60, 150, 300)

# Espera pela janela de carga: 10 x 30s = 5 minutos. O recálculo de Altamira
# leva ~74s, então cinco minutos cobrem uma rodada inteira com folga.
TENTATIVAS_DE_JANELA = 10
ESPERA_DA_JANELA = 30

# Divisões por eixo da grade que quebra o ST_Node: 8 dá 64 blocos. Quanto maior,
# mais chamadas curtas; o teto é o gateway, não o banco.
LADO_DA_GRADE = 8


# ---------------------------------------------------------------- infraestrutura

def ambiente() -> tuple[str, str]:
    _ler_env()
    url = os.environ.get("SUPABASE_URL")
    chave = os.environ.get("SUPABASE_SERVICE_KEY")
    if not url or not chave:
        sys.exit("Faltam SUPABASE_URL e SUPABASE_SERVICE_KEY no .env da raiz do repo.")
    return url.rstrip("/"), chave


def rpc_bruto(funcao: str, argumentos: dict):
    """Chama a função no banco e devolve o corpo decodificado, repetindo erro
    transitório.

    Morrer na primeira falha custou caro: em 10/09 um `40P01 deadlock detected`
    derrubou a carga de Altamira no lote 18.400 de 18.876, e 97% do trabalho foi
    refeito na rodada seguinte (issue #17; #8 e #9 são o mesmo com 57014).

    Repetir é seguro porque nada aqui é acumulativo: `ingerir_alerta` e
    `ingerir_imovel_car` são upsert (`on conflict do update`, migrações 0065 e
    0005) e `limpar_camada` é delete. Cada chamada é uma transação, então lote
    que estoura reverte inteiro em vez de ficar pela metade.

    4xx não se repete: erro de quem chama não melhora com espera.
    """
    url, chave = ambiente()
    dados = json.dumps(argumentos, ensure_ascii=False).encode()
    ultimo = ""
    for tentativa, espera in enumerate((*ESPERAS, None), start=1):
        req = urllib.request.Request(
            f"{url}/rest/v1/rpc/{funcao}",
            data=dados,
            headers={
                "apikey": chave,
                "Authorization": f"Bearer {chave}",
                "Content-Type": "application/json",
            },
            method="POST",
        )
        try:
            # 1800s porque montar_malha_nodada roda ST_Node sobre a malha
            # inteira, e ela decuplicou quando a camada do Imazon entrou (3.392
            # linhas para ~39 mil). Esperar menos que o statement_timeout da
            # função derruba a carga do lado do cliente com o banco ainda
            # trabalhando.
            with urllib.request.urlopen(req, timeout=1800) as resposta:
                # Função void (registrar_atualizacao) volta corpo vazio ou null.
                return json.loads(resposta.read() or b"null")
        except urllib.error.HTTPError as erro:
            detalhe = erro.read().decode(errors="replace")[:600]
            ultimo = f"HTTP {erro.code} {detalhe}"
            if erro.code < 500:
                sys.exit(f"Erro em {funcao}: HTTP {erro.code}\n{detalhe}")
        except (urllib.error.URLError, TimeoutError, OSError) as erro:
            # URLError e TimeoutError descendem de OSError; o EOF de SSL que
            # matou a carga em 24/08 (issue #7) chega por aqui.
            ultimo = f"rede: {erro}"
        if espera is None:
            break
        print(
            f"  {funcao}: {ultimo.splitlines()[0][:160]}, repetindo em {espera}s"
            f" (tentativa {tentativa} de {len(ESPERAS) + 1})",
            flush=True,
        )
        time.sleep(espera)
    sys.exit(f"Erro em {funcao} depois de {len(ESPERAS) + 1} tentativas: {ultimo}")


def rpc(funcao: str, argumentos: dict) -> int:
    corpo = rpc_bruto(funcao, argumentos)
    return int(corpo) if corpo is not None else 0


def abrir_carga(origem: str) -> int:
    """Abre a janela de carga, esperando o recálculo de prioridade terminar.

    `iniciar_carga` devolve nulo quando o job `recalculo-apos-carga` está
    correndo (migração 0095). Esperar é mais barato que disputar: a disputa
    custou três cargas inteiras entre 26/08 e 10/09.
    """
    for tentativa in range(1, TENTATIVAS_DE_JANELA + 1):
        id_carga = rpc_bruto("iniciar_carga", {"p_origem": origem})
        if id_carga is not None:
            return int(id_carga)
        print(
            f"  recálculo de prioridade em andamento; esperando {ESPERA_DA_JANELA}s"
            f" (tentativa {tentativa} de {TENTATIVAS_DE_JANELA})",
            flush=True,
        )
        time.sleep(ESPERA_DA_JANELA)
    sys.exit(
        "Recálculo de prioridade não liberou a janela em "
        f"{TENTATIVAS_DE_JANELA * ESPERA_DA_JANELA}s; a carga não começou."
    )


def limpar(tabela: str, cod_municipio: str, fonte: str | None = None) -> int:
    """A limpeza é passo próprio: se ficasse dentro da ingestão, cada lote
    apagaria os anteriores (foi o bug que reduziu 2.592 autos a 192).

    Desde que a base municipal entrou (28/07), auto_infracao e embargo_area têm
    duas origens no mesmo município. Limpar sem dizer a fonte apagaria a base da
    secretaria junto com a federal, em silêncio."""
    argumentos = {"p_tabela": tabela, "p_cod_municipio": cod_municipio}
    if fonte:
        argumentos["p_fonte"] = fonte
    return rpc("limpar_camada", argumentos)


def em_lotes(funcao: str, registros: list[dict]) -> int:
    total = 0
    for inicio in range(0, len(registros), LOTE):
        fatia = registros[inicio : inicio + LOTE]
        total += rpc(funcao, {"p_dados": fatia})
        print(f"  {funcao}: {min(inicio + LOTE, len(registros))}/{len(registros)}", flush=True)
    return total


# ---------------------------------------------------------------- conversões

def data_iso(valor) -> str | None:
    """Aceita ISO com ou sem hora, dd/mm/aaaa, dd/mm/aa e epoch em milissegundos."""
    if valor in (None, "", "null"):
        return None
    if isinstance(valor, (int, float)):
        return datetime.fromtimestamp(valor / 1000, tz=timezone.utc).date().isoformat()
    texto = str(valor).strip()
    if not texto:
        return None
    if "T" in texto or re.match(r"^\d{4}-\d{2}-\d{2}", texto):
        return texto[:10]
    corpo = texto.split(" ")[0]
    for formato in ("%d/%m/%Y", "%d/%m/%y"):
        try:
            return datetime.strptime(corpo, formato).date().isoformat()
        except ValueError:
            continue
    return None


def instante_iso(valor) -> str | None:
    if valor in (None, "", "null"):
        return None
    if isinstance(valor, (int, float)):
        return datetime.fromtimestamp(valor / 1000, tz=timezone.utc).isoformat()
    return data_iso(valor)


def numero(valor) -> float | None:
    """Aceita 1234.56 e 1.234,56 (o dado brasileiro vem das duas formas)."""
    if valor in (None, "", "null"):
        return None
    if isinstance(valor, (int, float)):
        return float(valor)
    texto = str(valor).strip().replace(" ", "")
    if not texto:
        return None
    if "," in texto:
        texto = texto.replace(".", "").replace(",", ".")
    try:
        return float(texto)
    except ValueError:
        return None


def coordenada(valor) -> float | None:
    """Decimal ou grau-minuto-segundo do IBAMA ("03° 19' 01.999'' S")."""
    if valor in (None, "", "null"):
        return None
    if isinstance(valor, (int, float)):
        return float(valor)
    texto = str(valor).strip()
    if not texto:
        return None
    dms = re.search(r"(\d+)\D+(\d+)'\s*([\d.,]+)''?\s*([NSEWLO])", texto, re.IGNORECASE)
    if dms:
        grau, minuto, segundo, rumo = dms.groups()
        graus = float(grau) + float(minuto) / 60 + float(segundo.replace(",", ".")) / 3600
        if rumo.upper() in ("S", "W", "O"):
            graus = -graus
        return graus
    return numero(texto)


def ler_geojson(caminho: Path) -> list[dict]:
    if not caminho.exists():
        return []
    dados = json.loads(caminho.read_text())
    return dados.get("features") or []


def ler_csv(caminho: Path, delimitador: str = ",") -> list[dict]:
    if not caminho.exists():
        return []
    for codificacao in ("utf-8-sig", "latin-1"):
        try:
            with caminho.open(encoding=codificacao) as arquivo:
                return list(csv.DictReader(arquivo, delimiter=delimitador))
        except UnicodeDecodeError:
            continue
    return []


# ---------------------------------------------------------------- camadas

def carregar_car(mun: dict, pasta: Path) -> int:
    feicoes = ler_geojson(pasta / "SICAR.geojson")
    registros = [
        {
            "cod_imovel": f["properties"].get("cod_imovel"),
            "status_imovel": f["properties"].get("status_imovel"),
            "condicao": f["properties"].get("condicao"),
            "tipo_imovel": f["properties"].get("tipo_imovel"),
            "area_ha": numero(f["properties"].get("area")),
            "dat_criacao": data_iso(f["properties"].get("dat_criacao")),
            "dat_atualizacao": data_iso(f["properties"].get("data_atualizacao")),
            "cod_municipio_ibge": mun["cod"],
            "municipio": mun["nome"],
            "uf": mun["uf"],
            "geom": f.get("geometry"),
        }
        for f in feicoes
        if f.get("geometry") and f["properties"].get("cod_imovel")
    ]
    return em_lotes("ingerir_imovel_car", registros) if registros else 0


def carregar_deter(mun: dict, pasta: Path) -> int:
    feicoes = ler_geojson(pasta / "DETER.geojson")
    registros = []
    vistos: set[str] = set()
    for f in feicoes:
        p = f["properties"]
        if not f.get("geometry") or not p.get("gid"):
            continue
        # O gid do DETER é reciclado: o mesmo "15608_hist" aparece em 2016 e em 2023.
        # A identidade real é gid + data de detecção.
        id_fonte = f"{p['gid']}:{data_iso(p.get('view_date')) or 'sem-data'}"
        if id_fonte in vistos:
            continue
        vistos.add(id_fonte)
        area_km2 = numero(p.get("areamunkm"))
        registros.append(
            {
                "fonte": "DETER",
                "id_fonte": id_fonte,
                "classe": p.get("classname"),
                "data_alerta": data_iso(p.get("view_date")),
                "area_ha": round(area_km2 * 100, 4) if area_km2 is not None else None,
                "sensor": p.get("sensor"),
                "satelite": p.get("satellite"),
                "unidade_conservacao": p.get("uc"),
                "cod_municipio_ibge": mun["cod"],
                "municipio": mun["nome"],
                "uf": mun["uf"],
                "geom": f["geometry"],
            }
        )
    return em_lotes("ingerir_alerta", registros) if registros else 0


def destorcer(texto: str | None) -> str | None:
    """O CSV do IBAMA vem com texto UTF-8 codificado duas vezes: "áreas" chega
    como "Ã¡reas". Reinterpretar como latin-1 e ler de novo como utf-8 desfaz.
    Só mexe no que der certo: "SEBASTIÃO" tem Ã de verdade e não converte,
    então o try devolve o original em vez de estragar nome próprio."""
    if not texto or not any(c in texto for c in "ÃÂ"):
        return texto
    try:
        return texto.encode("latin-1").decode("utf-8")
    except (UnicodeEncodeError, UnicodeDecodeError):
        return texto


def carregar_embargos(mun: dict, pasta: Path) -> int:
    linhas = ler_csv(pasta / "IBAMA_Embargos.csv")
    registros = []
    for linha in linhas:
        lat = coordenada(linha.get("num_latitude_tad"))
        lon = coordenada(linha.get("num_longitude_tad"))
        if lat is None or lon is None:
            continue
        # 00°00'00" é o "sem coordenada" do IBAMA. Carregar isso põe embargo de
        # Paragominas no golfo da Guiné.
        if abs(lat) < 0.001 and abs(lon) < 0.001:
            continue
        registros.append(
            {
                "num_auto": (linha.get("num_auto_infracao") or "").strip() or None,
                "des_infracao": destorcer((linha.get("des_infracao") or "").strip() or None),
                "nome_imovel": destorcer((linha.get("nome_imovel") or "").strip() or None),
                "cpf_cnpj": (linha.get("cpf_cnpj_embargado") or "").strip() or None,
                "data_embargo": data_iso(linha.get("dat_embargo")),
                "cod_municipio_ibge": mun["cod"],
                "municipio": mun["nome"],
                "uf": mun["uf"],
                "latitude": lat,
                "longitude": lon,
            }
        )
    if not registros:
        return 0
    limpar("embargo", mun["cod"])
    return em_lotes("ingerir_embargo", registros)


def carregar_embargo_areas(mun: dict) -> int:
    """Áreas embargadas como polígono. Gere o arquivo antes com
    extrair_embargo_areas.py, que lê o geojson que o extrair_fontes.py baixa
    da camada ArcGIS do IBAMA."""
    caminho = EXTRACAO / f"embargo_areas_{mun['slug']}.geojson"
    feicoes = ler_geojson(caminho)
    if not feicoes:
        print(f"  (sem {caminho.name}: rode extrair_embargo_areas.py antes)")
        return 0
    registros = []
    for f in feicoes:
        p = f["properties"]
        registros.append(
            {
                "num_tad": p.get("num_tad"),
                "serie_tad": p.get("serie_tad"),
                "nome_embargado": p.get("nome_embargado"),
                "cpf_cnpj": p.get("cpf_cnpj_embargado"),
                "nome_imovel": p.get("nome_imovel"),
                "tipo_area": (p.get("tipo_area") or "").strip() or None,
                "des_tad": (p.get("des_tad") or "").strip() or None,
                "des_infracao": (p.get("des_infracao") or "").strip() or None,
                "num_processo": p.get("num_processo"),
                "area_embargada_ha": numero(p.get("qtd_area_embargada")),
                "data_embargo": data_iso(p.get("dat_embargo")),
                "unidade_controle": p.get("unid_controle"),
                "cod_municipio_ibge": mun["cod"],
                "municipio": mun["nome"],
                "uf": mun["uf"],
                "geom": f.get("geometry"),
            }
        )
    if not registros:
        return 0
    limpar("embargo_area", mun["cod"], fonte="IBAMA")
    return em_lotes("ingerir_embargo_area", registros)


def carregar_estradas(mun: dict, chave: str) -> int:
    """Malha viária, e o grafo de rota em cima dela. Gere os arquivos antes com
    extrair_estradas_osm.py e extrair_estradas_imazon.py. São três passos porque
    pgr_createTopology só cria nó nas pontas de cada linha: sem nodar a rede
    antes, toda vicinal que desemboca no meio de uma estrada vira ilha (1.896
    componentes soltos em Paragominas; depois de nodar, 28).

    As duas fontes entram JUNTAS, na mesma limpeza. O OSM é a espinha conectada
    e o Imazon é a capilaridade: separados, o Imazon sozinho tem 5,8% da malha
    no maior componente e não roteia nada."""
    registros = []
    for prefixo in ("estradas_osm", "estradas_imazon"):
        caminho = EXTRACAO / f"{prefixo}_{chave}.json"
        if not caminho.exists():
            print(f"  (sem {caminho.name}: rode extrair_{prefixo}.py antes)")
            continue
        parte = json.loads(caminho.read_text())
        print(f"  {caminho.name}: {len(parte)} feições")
        registros += parte
    if not registros:
        return 0
    limpar("estrada", mun["cod"])
    total = em_lotes("ingerir_estrada", registros)
    print(f"  topologia da malha bruta: {rpc('montar_topologia', {'p_cod_municipio': mun['cod']})} trechos")

    # Nodar a coleção inteira numa chamada só parou de caber quando o Imazon
    # entrou: o gateway do Supabase devolve 504 muito antes do statement_timeout
    # e a queda da conexão cancela o ST_Node. Por blocos, cada chamada é curta.
    rpc("preparar_malha_nodada", {"p_cod_municipio": mun["cod"]})
    segmentos = 0
    for i in range(LADO_DA_GRADE * LADO_DA_GRADE):
        segmentos += rpc(
            "nodar_bloco",
            {"p_cod_municipio": mun["cod"], "p_indice": i, "p_lado": LADO_DA_GRADE},
        )
        print(f"  nodando: bloco {i + 1}/{LADO_DA_GRADE ** 2}, {segmentos} segmentos", end="\r")
    print(f"  malha nodada para a rota: {segmentos} segmentos" + " " * 20)
    print(f"  topologia da malha nodada: {rpc('montar_topologia_nodada', {'p_cod_municipio': mun['cod']})} arestas ligadas")
    return total


def carregar_autos(mun: dict) -> int:
    """Só carrega a série completa (extrair_autos_pamgia.py). Sem ela, pula."""
    chave = next(k for k, v in MUNICIPIOS.items() if v["cod"] == mun["cod"])
    completo = EXTRACAO / "NOVAS_FONTES" / f"PAMGIA_autos_completo_{chave}.json"
    # A amostra de 50 registros que `extrair_fontes.py` grava NÃO serve de
    # substituto: a carga limpa a camada antes de inserir, então carregar a
    # amostra por cima da série completa apagaria o histórico de autuação e
    # zeraria a reincidência em silêncio. Sem série completa, não se toca no
    # que já está no banco.
    if not completo.exists():
        print("  sem a série completa do PAMGIA nesta extração: autos preservados como estão")
        return 0
    atributos = json.loads(completo.read_text())
    feicoes = [{"properties": a} for a in atributos]
    print(f"  usando a série completa: {len(feicoes)} autos")
    registros = []
    for f in feicoes:
        p = f["properties"]
        registros.append(
            {
                "num_auto": p.get("num_auto_infracao"),
                "serie": p.get("ser_auto_infracao"),
                "tipo_auto": p.get("tipo_auto"),
                "des_infracao": p.get("des_infracao"),
                "tipo_infracao": p.get("tipo_infracao"),
                "gravidade": p.get("gravidade_infracao"),
                "valor": numero(p.get("val_auto_infracao")),
                "area_ha": numero(p.get("qt_area")),
                "data_auto": instante_iso(p.get("dat_hora_auto_infracao")),
                "nome_infrator": p.get("nome_infrator"),
                "cpf_cnpj_infrator": p.get("cpf_cnpj_infrator"),
                "num_processo": p.get("num_processo"),
                "cod_municipio_ibge": mun["cod"],
                "municipio": mun["nome"],
                "uf": mun["uf"],
                "latitude": coordenada(p.get("num_latitude_auto")),
                "longitude": coordenada(p.get("num_longitude_auto")),
            }
        )
    if not registros:
        return 0
    limpar("auto_infracao", mun["cod"], fonte="IBAMA")
    return em_lotes("ingerir_auto_infracao", registros)


def carregar_sinaflor(mun: dict, pasta: Path) -> int:
    linhas = ler_csv(pasta / "SINAFLOR.csv", delimitador=";")
    registros = [
        {
            "nro_autorizacao": linha.get("NRO_AUTORIZACAO"),
            "data_emissao": data_iso(linha.get("DATA_DE_EMISSAO")),
            "data_validade": data_iso(linha.get("DATA_DE_VALIDADE")),
            "situacao": linha.get("SITUACAO"),
            "detentor": linha.get("NOME_DETENTOR"),
            "cod_car": (linha.get("NRO_CAR_IMOVEL_RURAL") or "").strip() or None,
            "area_ha": numero(linha.get("AREA_TOTAL_PROJ")),
            "finalidade": linha.get("FINALIDADE_SUPRESSAO"),
            "cod_municipio_ibge": mun["cod"],
            "municipio": mun["nome"],
            "uf": mun["uf"],
            "latitude": coordenada(linha.get("LATITUDE_PONTO_CENTR_EMPREEND")),
            "longitude": coordenada(linha.get("LONGITUDE_PONTO_CENTR_EMPREEND")),
        }
        for linha in linhas
    ]
    if not registros:
        return 0
    limpar("autorizacao_supressao", mun["cod"])
    return em_lotes("ingerir_autorizacao_supressao", registros)


def carregar_limites(mun: dict) -> int:
    # Malha municipal do IBGE: dado anual, uma requisição por município, sem
    # chave. Fora do cron 2x/dia de propósito; rodar manual quando o IBGE
    # publicar malha nova. Sem arquivo de extração: o dado é pequeno e a fonte
    # é estável, buscar e ingerir no mesmo passo.
    endereco = (
        "https://servicodados.ibge.gov.br/api/v3/malhas/municipios/"
        f"{mun['cod']}?formato=application/vnd.geo%2Bjson&qualidade=maxima"
    )
    req = urllib.request.Request(endereco, headers={"Accept": "application/vnd.geo+json"})
    try:
        with urllib.request.urlopen(req, timeout=120) as resposta:
            corpo = resposta.read()
        # O IBGE manda gzip conforme quem pede: daqui veio texto puro, para o
        # runner do GitHub veio comprimido e sem avisar (19/10/2026). Os dois
        # primeiros bytes do gzip decidem.
        if corpo[:2] == b"\x1f\x8b":
            corpo = gzip.decompress(corpo)
        colecao = json.loads(corpo)
    except (urllib.error.URLError, TimeoutError) as erro:
        print(f"    limite IBGE [{mun['pasta']}]: erro de rede: {erro}")
        return 0
    feicoes = colecao.get("features") or []
    if not feicoes:
        print(f"    limite IBGE [{mun['pasta']}]: resposta sem feição")
        return 0
    return rpc("ingerir_limite_municipal", {"p_cod": mun["cod"], "p_geom": feicoes[0]["geometry"]})


# ---------------------------------------------------------------- principal

def carregar_camadas(camadas: list[str], executores: dict, mun: dict) -> dict[str, int]:
    contagens: dict[str, int] = {}
    for camada in camadas:
        if camada not in executores:
            continue
        rotulo, fonte, executar = executores[camada]
        total = executar()
        contagens[rotulo] = total
        # O carimbo de atualização é o que a interface mostra ("DETER até X,
        # atualizado às Y"); registrar depois da carga, nunca antes. E só com
        # dado de verdade: extração que falhou vira total 0, e carimbar 0 seria
        # exatamente o "servir dado velho como novo" que o carimbo existe para
        # impedir. Carimbo parado = staleness honesta.
        if total > 0:
            rpc("registrar_atualizacao", {"p_fonte": fonte, "p_cod_municipio": mun["cod"], "p_registros": total})
        else:
            print(f"  {fonte}: 0 registros; carimbo de atualização NÃO avançou.")
    return contagens


def main() -> None:
    analisador = argparse.ArgumentParser(description="Carga territorial no Supabase")
    analisador.add_argument("--municipio", required=True, choices=sorted(MUNICIPIOS))
    analisador.add_argument(
        "--so",
        default="car,deter,embargos,embargo_areas,autos,sinaflor,estradas",
        help="camadas a carregar, separadas por vírgula",
    )
    analisador.add_argument(
        "--sem-recalculo",
        action="store_true",
        help="não recalcular a priorização ao final (o pg_cron das 06:30 UTC faz; "
        "em Altamira o recálculo via REST morre no gateway antes de terminar)",
    )
    args = analisador.parse_args()

    mun = MUNICIPIOS[args.municipio]
    pasta = EXTRACAO / mun["pasta"]
    camadas = [c.strip() for c in args.so.split(",") if c.strip()]

    print(f"Município: {mun['nome']} ({mun['cod']}), extração em {pasta}")
    if not pasta.exists():
        sys.exit(f"Pasta de extração não encontrada: {pasta}")

    # (rótulo de impressão, nome da fonte em fonte_atualizacao, função de carga)
    executores = {
        "car": ("imóveis CAR", "sicar", lambda: carregar_car(mun, pasta)),
        "deter": ("alertas DETER", "deter", lambda: carregar_deter(mun, pasta)),
        "embargos": ("embargos IBAMA", "ibama_embargos", lambda: carregar_embargos(mun, pasta)),
        "embargo_areas": ("áreas embargadas", "ibama_embargo_areas", lambda: carregar_embargo_areas(mun)),
        "autos": ("autos de infração", "pamgia_autos", lambda: carregar_autos(mun)),
        "sinaflor": ("autorizações SINAFLOR", "sinaflor", lambda: carregar_sinaflor(mun, pasta)),
        "estradas": ("vias da malha", "estradas", lambda: carregar_estradas(mun, args.municipio)),
        "limites": ("limite municipal", "ibge_limite", lambda: carregar_limites(mun)),
    }

    # A janela de carga faz o recálculo de prioridade sair calado enquanto esta
    # carga escreve. Sem ela os dois disputavam `alerta` e `alerta_prioritario`,
    # e o banco matava um dos lados (migração 0095).
    id_carga = abrir_carga(f"{args.municipio}:{args.so}")

    contagens: dict[str, int] = {}
    try:
        contagens = carregar_camadas(camadas, executores, mun)
    finally:
        # Fechar sempre: carga que morre sem fechar bloqueia o recálculo até o
        # carimbo vencer (30 min).
        rpc_bruto("terminar_carga", {"p_id": id_carga})

    print("\nCarregado:")
    for nome, total in contagens.items():
        print(f"  {nome}: {total}")

    if args.sem_recalculo:
        print("\nPriorização não recalculada (--sem-recalculo): fica para o pg_cron das 06:30 UTC.")
    else:
        priorizados = rpc("recalcular_prioridade", {"p_cod_municipio": mun["cod"]})
        print(f"\nCruzamentos recalculados: {priorizados} alertas com motivos e resumo.")


if __name__ == "__main__":
    main()
