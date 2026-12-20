# /// script
# requires-python = ">=3.11"
# dependencies = ["rasterio", "numpy"]
# ///
"""Camada PrevisIA (Imazon): do GeoTIFF de risco para células de ~1 km no banco.

Dado anual, entregue à mão pelo Imazon: roda fora do cron, como as estradas do
Imazon e o limite do IBGE. O rasterio fica fora do `pip install pyshp` do
GitHub Actions de propósito.

    uv run etl/carregar_previsia.py --municipio paragominas
    uv run etl/carregar_previsia.py --municipio paragominas --so-contar

Cada pixel com valor vira uma linha de previsia_celula (migração 0117). O
raster já vem em EPSG:4326, o SRID de alerta e imovel_car: o script manda só
linha, coluna, valor e classe, mais a origem e o passo da grade, e o banco
monta o quadrado exato do pixel. Sem reprojeção, sem reamostragem.
"""

import argparse
import hashlib
import sys
from pathlib import Path

import numpy as np
import rasterio

from carregar import MUNICIPIOS, rpc

PASTA_PREVISIA = Path.home() / "Imazon" / "ImazonData" / "Database" / "Previsia"

# ⚠ LIMITES PROVISÓRIOS até o Imazon confirmar (pergunta 2 do plano de 08/10).
# O .qml traz uma rampa interpolada, e os pontos dela viraram limite inferior de
# cada faixa por hipótese. Cores: a tabela do próprio PrevisIA, pedida pelo
# Imazon em 10/11 (`paleta_risco_proporcao_2026.txt`, igual ao .qml), cada
# rótulo com a cor que tem lá. Substitui o índigo de 15/10; o estudo
# de cores da integração (fora deste repositório) registra as colisões com o
# magenta do embargo e o amarelo do CAR.
CLASSES = [
    {"classe": 1, "rotulo": "Muito baixo", "de": 0.0, "cor": "#771aae"},
    {"classe": 2, "rotulo": "Baixo", "de": 0.00169, "cor": "#f8c371"},
    {"classe": 3, "rotulo": "Moderado", "de": 0.00615, "cor": "#f59d33"},
    {"classe": 4, "rotulo": "Alto", "de": 0.01152, "cor": "#f84b4b"},
    {"classe": 5, "rotulo": "Muito alto", "de": 0.02693, "cor": "#c20b0b"},
]
CLASSES_PROVISORIAS = True
LOTE = 5_000


def celulas(tif: Path) -> tuple[list[list], dict]:
    with rasterio.open(tif) as ds:
        if ds.count != 1 or ds.crs is None or ds.crs.to_epsg() != 4326:
            sys.exit(f"{tif.name}: esperava 1 banda em EPSG:4326, veio {ds.count} banda(s) em {ds.crs}")
        t = ds.transform
        if t.b != 0 or t.d != 0 or t.e >= 0:
            sys.exit(f"{tif.name}: grade girada ou de cabeça para baixo, o banco monta só grade norte-acima")
        valores = ds.read(1).astype("float64")
        if ds.nodata is not None and not np.isnan(ds.nodata):
            valores[valores == ds.nodata] = np.nan

    linhas, colunas = np.nonzero(~np.isnan(valores))
    v = valores[linhas, colunas]
    classe = np.digitize(v, [c["de"] for c in CLASSES[1:]]) + 1
    lista = [[int(l), int(c), round(float(x), 6), int(k)] for l, c, x, k in zip(linhas, colunas, v, classe)]
    grade = {"p_origem_lon": t.c, "p_origem_lat": t.f, "p_passo_lon": t.a, "p_passo_lat": -t.e}

    print(f"  grade {valores.shape[1]} x {valores.shape[0]}, passo {t.a:.6f} grau, {len(lista)} células com valor")
    contagem = np.bincount(classe, minlength=len(CLASSES) + 1)
    for c in CLASSES:
        print(f"    {c['rotulo']}: {contagem[c['classe']]}")
    return lista, grade


def main() -> None:
    analisador = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    analisador.add_argument("--municipio", required=True, choices=sorted(MUNICIPIOS))
    analisador.add_argument("--ano", type=int, default=2026)
    analisador.add_argument("--tif", type=Path, help="padrão: previsia_<ano>_<municipio>.tif na pasta do Imazon")
    analisador.add_argument("--so-contar", action="store_true", help="só lê e conta, sem tocar no banco")
    args = analisador.parse_args()

    mun = MUNICIPIOS[args.municipio]
    tif = args.tif or PASTA_PREVISIA / f"previsia_{args.ano}_{args.municipio}.tif"
    if not tif.exists():
        sys.exit(f"Arquivo não encontrado: {tif}")
    print(f"PrevisIA {args.ano}, {mun['nome']} ({mun['cod']}): {tif}")

    lista, grade = celulas(tif)
    if args.so_contar:
        print("  banco não tocado")
        return

    classes = [
        {**c, "ate": CLASSES[i + 1]["de"] if i + 1 < len(CLASSES) else None}
        for i, c in enumerate(CLASSES)
    ]
    # Três passos (migração 0117): numa chamada só, Altamira estourava o
    # statement_timeout e a memória do banco.
    rpc("abrir_previsia", {
        "p_cod": mun["cod"],
        "p_ano": args.ano,
        "p_classes": classes,
        "p_classes_provisorias": CLASSES_PROVISORIAS,
        "p_fonte": f"PrevisIA {args.ano} (Imazon), {tif.name}",
        "p_sha256_origem": hashlib.sha256(tif.read_bytes()).hexdigest(),
    })
    for i in range(0, len(lista), LOTE):
        rpc("ingerir_previsia_celulas", {"p_cod": mun["cod"], **grade, "p_celulas": lista[i:i + LOTE]})
    total = rpc("fundir_previsia", {"p_cod": mun["cod"]})
    print(f"  carregado: {total} células")
    while (faltam := rpc("classificar_previsia", {"p_cod": mun["cod"]})) > 0:
        print(f"  classificando alertas: faltam {faltam}")
    print("  alertas classificados")


if __name__ == "__main__":
    main()
