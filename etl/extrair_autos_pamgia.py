"""Puxa a série completa de autos de infração do IBAMA (PAMGIA) por município.

A amostra que tínhamos era de 50 registros com 1 coordenada, o que zerava o peso
de reincidência no score. O endpoint é aberto, sem token, e pagina de mil em mil.

Uso: uv run extrair_autos_pamgia.py --municipio paragominas
"""

from __future__ import annotations

import argparse
import json
import time
import unicodedata
import urllib.parse
import urllib.request

from carregar import EXTRACAO, MUNICIPIOS

ENDPOINT = (
    "https://pamgia.ibama.gov.br/server/rest/services/"
    "app_dadosabertos/adm_auto_infracao_p/FeatureServer/0/query"
)
PAGINA = 1000


def consultar(where: str, offset: int) -> dict:
    params = {
        "where": where,
        "outFields": "*",
        "returnGeometry": "false",
        "resultOffset": str(offset),
        "resultRecordCount": str(PAGINA),
        "f": "json",
    }
    url = f"{ENDPOINT}?{urllib.parse.urlencode(params)}"
    # O ArcGIS do IBAMA responde 403 para o user-agent padrão do urllib.
    req = urllib.request.Request(url, headers={"User-Agent": "curl/8.7.1", "Accept": "application/json"})
    # Esperas em segundos entre as tentativas. O backoff antigo somava 7
    # segundos, o que só cobre soluço de rede. Em 15/08 o PAMGIA devolveu 403
    # às 05:13 e voltou a responder 4h26 depois, no mesmo runner e com o mesmo
    # user-agent: é bloqueio temporário de WAF, não indisponibilidade. Estas
    # esperas cobrem cerca de 8,5 minutos, que resolve o caso curto; o caso longo
    # é da segunda rodada do dia, não de deixar o runner dormindo. O teto importa
    # porque minuto de runner é cobrado: quatro municípios recusando gastariam
    # 35 minutos só esperando.
    ESPERAS = (15, 60, 150, 300)
    for tentativa in range(len(ESPERAS) + 1):
        try:
            with urllib.request.urlopen(req, timeout=180) as r:
                return json.loads(r.read())
        except Exception as erro:
            if tentativa == len(ESPERAS):
                raise
            espera = ESPERAS[tentativa]
            print(f"    falhou ({erro}), repetindo em {espera}s", flush=True)
            time.sleep(espera)
    return {}


def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("--municipio", required=True, choices=sorted(MUNICIPIOS))
    args = p.parse_args()
    mun = MUNICIPIOS[args.municipio]

    # O PAMGIA grava o município sem acento (ULIANOPOLIS, TAILANDIA). Comparar
    # com o nome acentuado devolve zero registro em silêncio, que é pior que um
    # erro: parece município sem histórico de autuação e zera o peso de
    # reincidência no score. Conferido contra o endpoint em 27/07.
    sem_acento = "".join(
        c for c in unicodedata.normalize("NFD", mun["nome"].upper())
        if unicodedata.category(c) != "Mn"
    )
    where = f"municipio='{sem_acento}' AND uf='{mun['uf']}'"
    saida = EXTRACAO / "NOVAS_FONTES" / f"PAMGIA_autos_completo_{args.municipio}.json"
    registros: list[dict] = []
    offset = 0
    while True:
        try:
            dados = consultar(where, offset)
        except Exception as erro:
            # Série truncada NÃO pode ser gravada: `carregar_autos` limpa a
            # camada antes de inserir, então um arquivo com metade das páginas
            # apaga a metade que ele não trouxe, e o carimbo de atualização
            # avança porque o total é maior que zero. Sai sem escrever: a carga
            # de hoje usa a última extração completa que existir.
            print(f"::warning::PAMGIA recusou a consulta de {args.municipio} ({erro})")
            print(f"  {len(registros)} autos baixados antes da recusa, DESCARTADOS por serem série parcial")
            if saida.exists():
                print(f"  mantido o arquivo anterior: {saida.name}")
            else:
                print("  sem extração completa anterior nesta máquina: a carga vai pular os autos")
            raise SystemExit(0)
        feicoes = dados.get("features") or []
        registros.extend(f["attributes"] for f in feicoes)
        print(f"  {len(registros)} autos baixados", flush=True)
        if not dados.get("exceededTransferLimit") and len(feicoes) < PAGINA:
            break
        offset += PAGINA

    com_coord = sum(1 for r in registros if r.get("num_latitude_auto"))
    saida.parent.mkdir(parents=True, exist_ok=True)
    saida.write_text(json.dumps(registros, ensure_ascii=False))
    print(f"\n{len(registros)} autos gravados em {saida.name}")
    print(f"{com_coord} com coordenada ({round(100 * com_coord / max(1, len(registros)))}%)")
    if registros:
        amostra = next((r for r in registros if r.get("num_latitude_auto")), registros[0])
        print("formato da coordenada:", repr(amostra.get("num_latitude_auto")), repr(amostra.get("num_longitude_auto")))


if __name__ == "__main__":
    main()
