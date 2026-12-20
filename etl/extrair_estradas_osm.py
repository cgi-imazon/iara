"""Malha viária do OpenStreetMap por município, via Overpass.

Fonte PROVISÓRIA. A camada boa é a do Imazon (3,46 M km, 86% não oficiais), que
ainda não chegou. O OSM cobre a rede formal e, no rural amazônico, uma fração
pequena dela: carregar isto serve para a máquina de rota ficar pronta e para
medir o tamanho do buraco que o Desafio 3 tem que preencher.

Uso: uv run extrair_estradas_osm.py --municipio paragominas
"""

from __future__ import annotations

import argparse
import json
import time
import urllib.parse
import urllib.request

from carregar import EXTRACAO, MUNICIPIOS

OVERPASS = "https://overpass-api.de/api/interpreter"


def consultar(cod_ibge: str) -> dict:
    consulta = f"""
    [out:json][timeout:300];
    area["IBGE:GEOCODIGO"="{cod_ibge}"]->.mun;
    (way["highway"](area.mun););
    out geom;
    """
    dados = urllib.parse.urlencode({"data": consulta}).encode()
    req = urllib.request.Request(OVERPASS, data=dados, headers={"User-Agent": "sumauma/0.1"})
    for tentativa in range(3):
        try:
            with urllib.request.urlopen(req, timeout=420) as r:
                return json.loads(r.read())
        except Exception as erro:
            if tentativa == 2:
                raise
            print(f"  falhou ({erro}), repetindo em {5 * (tentativa + 1)}s")
            time.sleep(5 * (tentativa + 1))
    return {}


def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("--municipio", required=True, choices=sorted(MUNICIPIOS))
    args = p.parse_args()
    mun = MUNICIPIOS[args.municipio]

    print(f"Consultando o Overpass para {mun['nome']} ({mun['cod']}). Pode levar minutos.")
    dados = consultar(mun["cod"])
    vias = [e for e in dados.get("elements", []) if e.get("type") == "way" and e.get("geometry")]
    print(f"  {len(vias)} vias recebidas")

    feicoes = []
    for v in vias:
        pontos = [[g["lon"], g["lat"]] for g in v["geometry"]]
        if len(pontos) < 2:
            continue
        etiquetas = v.get("tags", {})
        feicoes.append(
            {
                "fonte": "OSM",
                "id_fonte": str(v["id"]),
                "classe": etiquetas.get("highway"),
                "nome": etiquetas.get("name"),
                "confianca": None,
                "cod_municipio_ibge": mun["cod"],
                "geom": {"type": "LineString", "coordinates": pontos},
            }
        )

    saida = EXTRACAO / f"estradas_osm_{args.municipio}.json"
    saida.write_text(json.dumps(feicoes))
    print(f"  {len(feicoes)} segmentos gravados em {saida.name}")


if __name__ == "__main__":
    main()
