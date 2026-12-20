"""Extrai as áreas embargadas do IBAMA (polígonos) do geojson por município que
o extrair_fontes.py grava a partir da camada ArcGIS REST do PAMGIA.

O CSV que usávamos traz ponto; a camada (adm_embargos_ibama_a) traz a área
embargada de verdade, com o texto do embargo. ~90.000 polígonos no país.

Uso: uv run extrair_embargo_areas.py --municipio paragominas
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path

from carregar import EXTRACAO, MUNICIPIOS


def extrair(fonte: Path) -> list[dict]:
    feicoes = json.loads(fonte.read_text()).get("features") or []
    com_geom = [f for f in feicoes if (f.get("geometry") or {}).get("coordinates")]
    print(f"  {len(com_geom)} polígonos, {len(feicoes) - len(com_geom)} registros sem geometria (descartados)")
    return com_geom


def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("--municipio", required=True, choices=sorted(MUNICIPIOS))
    p.add_argument("--saida", default=None)
    args = p.parse_args()

    mun = MUNICIPIOS[args.municipio]
    fonte = EXTRACAO / mun["pasta"] / "IBAMA_Embargos.geojson"
    if not fonte.exists():
        print(f"FONTE AUSENTE: {fonte} não foi baixado nesta rodada.")
        print("EMBARGO NÃO ATUALIZADO: o dado de embargo que já está no banco permanece como está.")
        return

    print(f"Extraindo embargos de {mun['nome']} de {fonte.relative_to(EXTRACAO)}")
    feicoes = extrair(fonte)

    saida = Path(args.saida or (EXTRACAO / f"embargo_areas_{args.municipio}.geojson"))
    saida.write_text(json.dumps({"type": "FeatureCollection", "features": feicoes}, ensure_ascii=False), encoding="utf-8")
    total = sum(float(f["properties"].get("qtd_area_embargada") or 0) for f in feicoes)
    print(f"  gravado em {saida} ({round(total)} ha embargados no total)")


if __name__ == "__main__":
    main()
