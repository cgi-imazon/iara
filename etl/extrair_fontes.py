"""Extrator das fontes abertas, por município. Portado do extrator histórico do
projeto (extract_municipio.py, fora deste repositório) para o repo, para o
pipeline diário do GitHub Actions extrair e carregar no mesmo lugar.

A fonte grande (SINAFLOR) é baixada UMA vez e filtrada para todos os
municípios; as WFS (DETER, SICAR) e a camada ArcGIS de embargos do IBAMA são
consultadas por município. O geojson de embargos fica em
EXTRACAO/<MUNICIPIO>/IBAMA_Embargos.geojson, onde o extrair_embargo_areas.py
espera encontrá-lo.

Uso:
    uv run extrair_fontes.py                       # os municípios dos órgãos cadastrados
    uv run extrair_fontes.py PARAGOMINAS ALTAMIRA  # só estes (o termo de cada um)

Saída: EXTRACAO/<MUNICIPIO>/<fonte>.{geojson,csv} (mesmo layout que o
carregar.py já lê; o termo de cada município vem de municipios.py, que dá
ULIAN e TAIL para Ulianópolis e Tailândia).
"""

import csv
import io
import json
import ssl
import sys
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone

from carregar import EXTRACAO, MUNICIPIOS

csv.field_size_limit(100_000_000)
HDRS = {"User-Agent": "Mozilla/5.0 (Imazon extractor)"}
# TLS VERIFICADO por padrão (revisão pré-deploy de 20/10/2026, ETL-01: até
# aqui a verificação estava desligada para todas as fontes, e um intermediário
# na rota do runner podia trocar alerta ou embargo do mapa dos fiscais). Em
# 20/10 as cinco fontes passaram com verificação. Servidor público com cadeia
# quebrada acontece: nesse caso o download repete SEM verificar, mas avisa no
# log com o nome do host, em vez de desligar para todo mundo em silêncio.
CTX = ssl.create_default_context()
CTX_SEM_VERIFICAR = ssl.create_default_context()
CTX_SEM_VERIFICAR.check_hostname = False
CTX_SEM_VERIFICAR.verify_mode = ssl.CERT_NONE
for _ctx in (CTX, CTX_SEM_VERIFICAR):
    try:
        _ctx.set_ciphers("DEFAULT@SECLEVEL=1")
    except Exception:
        pass

# O termo de cada município é a sua pasta de extração (MUNICIPIOS[*]["pasta"]).

resumo: dict[str, dict[str, object]] = {}

# Fontes cuja ausência muda o que o fiscal vê em campo. As de fogo saíram em
# 28/08: eram extraídas todo dia e descartadas - o carregar.py nunca as leu.
FONTES_CRITICAS = ("DETER", "SICAR", "IBAMA_Embargos")
MARCA_DE_FALHA = "_extracao_falhou.txt"


def sem_dado(valor) -> bool:
    texto = str(valor)
    return texto.startswith("erro") or "parcial" in texto


def get(url, t=120):
    req = urllib.request.Request(url, headers=HDRS)
    try:
        return urllib.request.urlopen(req, timeout=t, context=CTX).read()
    except urllib.error.URLError as e:
        if not isinstance(getattr(e, "reason", None), ssl.SSLCertVerificationError):
            raise
        host = urllib.parse.urlsplit(url).hostname
        print(f"::warning::certificado de {host} não verificou ({e.reason}); baixando SEM verificação")
        return urllib.request.urlopen(req, timeout=t, context=CTX_SEM_VERIFICAR).read()


def norm(s):
    return "".join(c for c in unicodedata.normalize("NFKD", s) if not unicodedata.combining(c)).upper()


def pasta_de(termo):
    d = EXTRACAO / termo
    d.mkdir(parents=True, exist_ok=True)
    return d


def note(termo, fonte, n):
    resumo.setdefault(termo, {})[fonte] = n
    print(f"    [{termo}] {fonte}: {n}", flush=True)


def wfsurl(ows, **p):
    sep = "&" if "?" in ows else "?"
    base = {"service": "WFS", "version": "2.0.0"}
    base.update(p)
    return ows + sep + urllib.parse.urlencode(base)


def wfs_extract(fonte, ows, typename, campo_municipio, termos, timeout=120, pagina=2000, teto=40000, ordenar_por=None):
    print(f"  {fonte} (WFS {typename}, paginado)")
    for termo in termos:
        feicoes = []
        inicio = 0
        erro_pagina = None
        while len(feicoes) < teto:
            p = dict(
                request="GetFeature",
                typeNames=typename,
                count=str(pagina),
                startIndex=str(inicio),
                outputFormat="application/json",
                srsName="EPSG:4326",
                CQL_FILTER=f"{campo_municipio} ILIKE '%{termo}%'",
            )
            if ordenar_por:
                p["sortBy"] = ordenar_por
            try:
                lote = json.loads(get(wfsurl(ows, **p), timeout)).get("features", [])
            except Exception as e:
                # O codigo importa mais que a classe: 429 e 503 querem dizer
                # coisas opostas (limite nosso contra servidor deles caindo) e
                # "HTTPError" seco nao distingue as duas.
                erro_pagina = f"HTTP {e.code}" if getattr(e, "code", None) else type(e).__name__
                break  # para a paginação e salva o que já tem
            feicoes.extend(lote)
            if len(lote) < pagina:
                break
            inicio += pagina
        if not feicoes and erro_pagina:
            note(termo, fonte, f"erro:{erro_pagina}")
            continue
        estourou = len(feicoes) >= teto
        colecao = {"type": "FeatureCollection", "features": feicoes[:teto]}
        with open(pasta_de(termo) / f"{fonte}.geojson", "w", encoding="utf-8") as f:
            json.dump(colecao, f)
        marca = " (teto)" if estourou else (f" (parcial: {erro_pagina})" if erro_pagina else "")
        note(termo, fonte, f"{len(colecao['features'])}{marca}")


def csv_extract(fonte, url, achar_coluna, termos, delim=";", timeout=200):
    print(f"  {fonte} (CSV)")
    try:
        texto = get(url, timeout).decode("utf-8", "replace")
        linhas = texto.splitlines()
        matriz = list(csv.reader(io.StringIO("\n".join(linhas)), delimiter=delim))
        titulos = [t.strip() for t in matriz[0]]
        indice = achar_coluna(titulos)
        if indice is None:
            print(f"    coluna de município não achada em {titulos[:6]}")
            return
        for termo in termos:
            sel = [titulos]
            for linha in matriz[1:]:
                if indice < len(linha) and termo in norm(linha[indice]):
                    sel.append(linha)
            with open(pasta_de(termo) / f"{fonte}.csv", "w", newline="", encoding="utf-8") as f:
                csv.writer(f, delimiter=delim).writerows(sel)
            note(termo, fonte, len(sel) - 1)
    except Exception as e:
        print(f"    ERRO {fonte}: {type(e).__name__}: {str(e)[:60]}")


IBAMA_EMBARGOS = (
    "https://pamgia.ibama.gov.br/server/rest/services/"
    "01_Publicacoes_Bases/adm_embargos_ibama_a/MapServer/0/query"
)
IBAMA_PAGINA = 2000  # maxRecordCount da camada
# O que o carregar_embargos lê do CSV; o geojson ao lado guarda os 39 campos.
IBAMA_COLUNAS = [
    "municipio", "uf", "num_auto_infracao", "des_infracao", "nome_imovel", "nome_embargado",
    "cpf_cnpj_embargado", "dat_embargo", "num_latitude_tad", "num_longitude_tad",
]


def arcgis_paginas(url, where, pagina):
    """Todas as feições de uma consulta ArcGIS REST em geoJSON, página a página.
    Levanta exceção em vez de devolver série parcial: quem carrega limpa a
    camada antes de inserir, e metade das páginas apagaria a outra metade."""
    # orderByFields: sem ordem explícita o servidor não garante página estável,
    # e a mesma feição pode sair duas vezes ou nenhuma.
    feicoes = []
    offset = 0
    # Mesmo WAF do extrair_autos_pamgia.py: 403 passageiro resolve em minutos;
    # o longo é da rodada seguinte, não de deixar o runner dormindo. Em
    # 09/09/2026 o PAMGIA devolveu 403 aos quatro municípios na rodada das
    # 13:41 e as duas esperas (75 s) não bastaram; as mesmas quatro do
    # extrair_autos_pamgia.py cobrem ~8,5 min, que resolve o caso curto.
    esperas = (15, 60, 150, 300)
    while True:
        q = urllib.parse.urlencode(
            {"where": where, "outFields": "*", "outSR": "4326", "f": "geoJSON", "orderByFields": "objectid", "resultOffset": offset, "resultRecordCount": pagina}
        )
        for tentativa in range(len(esperas) + 1):
            try:
                d = json.loads(get(f"{url}?{q}", 180))
                break
            except Exception as e:
                if tentativa == len(esperas):
                    raise
                print(f"    falhou ({e}), repetindo em {esperas[tentativa]}s", flush=True)
                time.sleep(esperas[tentativa])
        if "error" in d:
            raise RuntimeError(d["error"].get("message") or d["error"])
        lote = d.get("features") or []
        feicoes.extend(lote)
        # Em geoJSON a flag vem dentro de "properties"; em json, na raiz.
        excedeu = d.get("exceededTransferLimit") or (d.get("properties") or {}).get("exceededTransferLimit")
        if not excedeu and len(lote) < pagina:
            return feicoes
        offset += pagina


def ibama_embargos(termos):
    """Consulta a camada nacional de embargos do IBAMA (ArcGIS REST) por
    município. O zip estático (adm_embargo_ibama_a.shp.zip) devolve 404 desde
    18/08/2026; a camada é a mesma base, com os nomes de campo inteiros em vez
    dos 10 caracteres do DBF. Grava o geojson completo (com polígono) para o
    extrair_embargo_areas.py e o CSV que o carregar_embargos lê."""
    print("  IBAMA Embargos (ArcGIS REST)")
    for t in termos:
        try:
            # Filtra pelo nome, não por cod_municipio: MUNICIPIOS traz para
            # Tailândia e Ulianópolis os códigos IBGE de Santa Luzia do Pará e
            # Vitória do Xingu (conferido no IBGE em 26/08/2026), e por código
            # viria embargo de outro município. O uf tira homônimos de outro
            # estado (Altamira do Maranhão).
            mun = next((m for m in MUNICIPIOS.values() if m["pasta"] == t), None)
            where = f"upper(municipio) LIKE '%{t}%'" + (f" AND uf='{mun['uf']}'" if mun else "")
            feicoes = [f for f in arcgis_paginas(IBAMA_EMBARGOS, where, IBAMA_PAGINA) if t in norm(f["properties"].get("municipio") or "")]
            pasta = pasta_de(t)
            (pasta / "IBAMA_Embargos.geojson").write_text(json.dumps({"type": "FeatureCollection", "features": feicoes}, ensure_ascii=False), encoding="utf-8")
            linhas = [IBAMA_COLUNAS]
            for f in feicoes:
                p = dict(f["properties"])
                # A data vem em epoch ms; data_iso() só entende epoch como número,
                # e do CSV chegaria string.
                ms = p.get("dat_embargo")
                p["dat_embargo"] = datetime.fromtimestamp(ms / 1000, tz=timezone.utc).date().isoformat() if isinstance(ms, (int, float)) else ""
                linhas.append(["" if p.get(c) is None else p[c] for c in IBAMA_COLUNAS])
            with open(pasta / "IBAMA_Embargos.csv", "w", newline="", encoding="utf-8") as f:
                csv.writer(f).writerows(linhas)
            note(t, "IBAMA_Embargos", len(linhas) - 1)
        except Exception as e:
            note(t, "IBAMA_Embargos", f"erro:{type(e).__name__}")
            print(f"    ERRO IBAMA [{t}]: {type(e).__name__}: {str(e)[:60]}")


def main():
    por_termo = {m["pasta"]: m for m in MUNICIPIOS.values()}
    termos = [a.upper() for a in sys.argv[1:]] or list(por_termo)
    desconhecidos = [t for t in termos if t not in por_termo]
    if desconhecidos:
        sys.exit(f"termo sem órgão cadastrado: {', '.join(desconhecidos)}. Válidos: {', '.join(por_termo)}")
    if not termos:
        print("::notice::nenhum órgão cadastrado na tabela tenant; nada a extrair")
        return
    EXTRACAO.mkdir(parents=True, exist_ok=True)
    (EXTRACAO / MARCA_DE_FALHA).unlink(missing_ok=True)
    print(f"Extraindo para: {termos} em {EXTRACAO}\n")

    print("Fontes WFS (consulta por município):")
    wfs_extract("DETER", "https://terrabrasilis.dpi.inpe.br/geoserver/deter-amz/ows", "deter-amz:deter_amz", "municipality", termos, ordenar_por="gid")
    # O SICAR publica uma camada por estado (sicar_imoveis_pa, _mt, ...).
    for uf in sorted({por_termo[t]["uf"] for t in termos}):
        do_estado = [t for t in termos if por_termo[t]["uf"] == uf]
        wfs_extract("SICAR", "https://geoserver.car.gov.br/geoserver/sicar/wfs", f"sicar:sicar_imoveis_{uf.lower()}", "municipio", do_estado, timeout=150)

    ibama_embargos(termos)

    print("\nFontes de arquivo (baixa 1x, filtra todos):")
    csv_extract(
        "SINAFLOR",
        "https://stibamadadosabertosprd.blob.core.windows.net/dados-abertos/dados/SINAFLOR/AutSuprVegetacao/sinaflor-autorizacao-de-supressao-de-vegetacao.csv",
        lambda t: next((i for i, c in enumerate(t) if c.strip().upper() == "MUNICIPIO"), None),
        termos,
    )

    print(f"\n{'=' * 60}\nRESUMO (registros por município x fonte):")
    fontes = sorted({f for v in resumo.values() for f in v})
    print("  " + "município".ljust(14) + " ".join(f.split("_")[0][:9].rjust(10) for f in fontes))
    for t in termos:
        linha = resumo.get(t, {})
        print("  " + t.ljust(14) + " ".join(str(linha.get(f, "-")).rjust(10) for f in fontes))

    # O gate anterior olhava só o DETER e só falhava se TODOS os municípios
    # falhassem. Em 27/08 um "2000 (parcial)" em Paragominas absolveu três
    # municípios vazios, SICAR fora nos quatro e IBAMA em 403 nos quatro: job
    # verde, banco parado. Por isso "parcial" agora conta como falta - paginação
    # que morreu no meio é dado truncado, não sucesso.
    #
    # Nada aqui aborta, nem fonte morta nos quatro municípios. O passo roda com
    # `bash -e`: sair diferente de zero mata a carga inteira junto, e as camadas
    # são independentes. Em 28/08 o IBAMA levou 403 nos quatro e DETER, SICAR e
    # CAR carregaram normalmente nos quatro - abortar teria jogado essa carga
    # fora por causa de uma fonte. O carregar.py já protege o que não veio
    # ("FONTE AUSENTE: o dado que já está no banco permanece como está").
    #
    # Quem pinta a execução de vermelho é o checar_frescor.py, no fim do
    # workflow, depois de o dado bom entrar. A falta chega até ele por este
    # arquivo.
    faltas = []
    for fonte in FONTES_CRITICAS:
        ruins = [t for t in termos if sem_dado(resumo.get(t, {}).get(fonte, "erro:ausente"))]
        if ruins:
            faltas.append(f"{fonte}: sem dado em {len(ruins)}/{len(termos)} ({', '.join(ruins)})")

    if faltas:
        (EXTRACAO / MARCA_DE_FALHA).write_text("\n".join(faltas) + "\n", encoding="utf-8")
        print("\nFALHAS DE EXTRAÇÃO:")
        for falta in faltas:
            print(f"  {falta}")


if __name__ == "__main__":
    main()
