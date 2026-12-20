"""Malha viária do Imazon (detecção por imagem), + os conectores que a tornam
roteável.

Esta camada tem 2,9x mais quilômetros que o OSM e é onde estão os ramais — mas
ela NÃO é uma rede topológica, é produto de detecção: em Paragominas são 35.791
linhas em 1.874 componentes desconectados, o maior com 5,8% delas. Mediana de
86 m de vão entre uma ponta solta e a estrada mais próxima. Carregada sozinha,
a rota fica pior que com o OSM (92,8% num componente só).

Por isso ela ENTRA SOMANDO, não substituindo: o OSM é a espinha conectada e os
fragmentos do Imazon penduram nela. Com conectores de até 100 m, o maior
componente da malha fundida vai de 8% para ~67%.

Os conectores são geometria fabricada, então saem marcados:
  - vão <= 30 m  -> fonte IMAZON, classe 'conector'. Está dentro do erro de
    vetorização da camada (vértices a cada 20 m); é a mesma estrada partida.
  - vão 30-100 m -> fonte PONTE, classe 'vao_interpolado'. Trecho NÃO
    confirmado: a rota só passa por ele se não houver alternativa, e o app
    avisa o fiscal.

Escolha dos conectores por Kruskal: candidatos do mais curto ao mais longo, e
só entra o que une dois componentes distintos. Fabrica o mínimo de geometria
pelo máximo de conexão.

Uso: uv run extrair_estradas_imazon.py --municipio paragominas
"""

from __future__ import annotations

import argparse
import collections
import json
import math
from pathlib import Path

import shapefile

from carregar import EXTRACAO, MUNICIPIOS

BASE = Path.home() / "Imazon" / "ImazonData" / "Database" / "Estradas"

VAO_CONECTOR_M = 30.0   # até aqui é erro de vetorização: conta como estrada
VAO_PONTE_M = 100.0     # daqui até aqui é chute assumido, penalizado na rota

TOL = 1e-6              # ~0,11 m: dois pontos assim são o mesmo nó
CELULA = 0.004          # ~440 m, a grade de busca de vizinhos


def chave(p) -> tuple[int, int]:
    return (round(p[0] / TOL), round(p[1] / TOL))


class Componentes:
    """Union-find. Serve duas vezes: para saber em quantos pedaços a malha
    está e para o Kruskal dos conectores."""

    def __init__(self) -> None:
        self.pai: dict = {}

    def raiz(self, x):
        self.pai.setdefault(x, x)
        while self.pai[x] != x:
            self.pai[x] = self.pai[self.pai[x]]
            x = self.pai[x]
        return x

    def unir(self, a, b) -> bool:
        ra, rb = self.raiz(a), self.raiz(b)
        if ra == rb:
            return False
        self.pai[ra] = rb
        return True


def metros(a, b, lat: float) -> float:
    return math.hypot(
        (a[0] - b[0]) * 111320 * math.cos(math.radians(lat)),
        (a[1] - b[1]) * 110570,
    )


def ler_imazon(chave_mun: str) -> list[list[tuple[float, float]]]:
    pasta = BASE / chave_mun
    arquivos = sorted(pasta.glob("*.shp"))
    if not arquivos:
        raise SystemExit(f"Sem shapefile em {pasta}")
    leitor = shapefile.Reader(str(arquivos[0]))
    linhas = []
    for forma in leitor.shapes():
        pontos = forma.points
        partes = list(forma.parts) + [len(pontos)]
        for i in range(len(partes) - 1):
            trecho = [(p[0], p[1]) for p in pontos[partes[i]:partes[i + 1]]]
            if len(trecho) >= 2:
                linhas.append(trecho)
    return linhas


def ler_osm(chave_mun: str) -> list[list[tuple[float, float]]]:
    """O OSM já carregado é o que dá a espinha. Se não existir, o aviso importa:
    sem ele a malha do Imazon não conecta."""
    caminho = EXTRACAO / f"estradas_osm_{chave_mun}.json"
    if not caminho.exists():
        print(f"  (!) sem {caminho.name} — os conectores vão ter muito menos onde encostar")
        return []
    return [
        [(p[0], p[1]) for p in f["geom"]["coordinates"]]
        for f in json.loads(caminho.read_text())
        if len(f["geom"]["coordinates"]) >= 2
    ]


def conectores(linhas: list, n_imazon: int, lat: float) -> list[dict]:
    """Liga cada ponta solta ao vértice mais próximo de outra linha, até 100 m.

    Ponta solta = nó de grau 1. Ligo a vértice (e não à projeção perpendicular
    no segmento) porque com vértice a cada 20 m o erro é menor que 10 m, e o
    ST_Node parte a linha alvo no ponto de encosto de qualquer jeito."""
    grau = collections.Counter()
    for linha in linhas:
        grau[chave(linha[0])] += 1
        grau[chave(linha[-1])] += 1

    comp = Componentes()
    grade = collections.defaultdict(list)
    for i, linha in enumerate(linhas):
        for p in linha:
            comp.unir(("L", i), chave(p))
            grade[(int(p[0] / CELULA), int(p[1] / CELULA))].append((i, p))

    antes = len({comp.raiz(("L", i)) for i in range(len(linhas))})

    raio = int(VAO_PONTE_M / (CELULA * 111320 * math.cos(math.radians(lat)))) + 1
    candidatos = []
    for i, linha in enumerate(linhas):
        for ponta in (linha[0], linha[-1]):
            if grau[chave(ponta)] != 1:
                continue
            cx, cy = int(ponta[0] / CELULA), int(ponta[1] / CELULA)
            melhor, alvo = VAO_PONTE_M, None
            for ax in range(cx - raio, cx + raio + 1):
                for ay in range(cy - raio, cy + raio + 1):
                    for (j, q) in grade.get((ax, ay), ()):
                        if j == i:
                            continue
                        d = metros(ponta, q, lat)
                        if d < melhor:
                            melhor, alvo = d, (j, q)
            if alvo is not None:
                candidatos.append((melhor, i, ponta, alvo[0], alvo[1]))

    candidatos.sort(key=lambda c: c[0])
    saida = []
    for d, i, ponta, j, alvo in candidatos:
        if not comp.unir(("L", i), ("L", j)):
            continue  # já estavam ligados: não fabrico geometria à toa
        ponte = d > VAO_CONECTOR_M
        saida.append(
            {
                "fonte": "PONTE" if ponte else "IMAZON",
                "classe": "vao_interpolado" if ponte else "conector",
                "confianca": round(max(0.0, 1 - d / VAO_PONTE_M), 3),
                "_origem_imazon": i < n_imazon or j < n_imazon,
                "geom": {"type": "LineString", "coordinates": [list(ponta), list(alvo)]},
                "_m": d,
            }
        )
    depois = len({comp.raiz(("L", i)) for i in range(len(linhas))})
    maior = collections.Counter(comp.raiz(("L", i)) for i in range(len(linhas))).most_common(1)[0][1]
    print(f"  componentes: {antes} -> {depois} | maior com {maior} linhas ({100 * maior / len(linhas):.1f}%)")
    return saida


def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("--municipio", required=True, choices=sorted(MUNICIPIOS))
    args = p.parse_args()
    mun = MUNICIPIOS[args.municipio]

    imazon = ler_imazon(args.municipio)
    osm = ler_osm(args.municipio)
    print(f"{mun['nome']}: {len(imazon)} linhas do Imazon + {len(osm)} do OSM")

    lat = imazon[0][0][1]
    pontes = conectores(imazon + osm, len(imazon), lat)

    feicoes = [
        {
            "fonte": "IMAZON",
            "id_fonte": None,
            "classe": "detectada",
            "nome": None,
            "confianca": None,
            "cod_municipio_ibge": mun["cod"],
            "geom": {"type": "LineString", "coordinates": [list(p) for p in linha]},
        }
        for linha in imazon
    ]
    for c in pontes:
        feicoes.append(
            {
                "fonte": c["fonte"],
                "id_fonte": None,
                "classe": c["classe"],
                "nome": None,
                "confianca": c["confianca"],
                "cod_municipio_ibge": mun["cod"],
                "geom": c["geom"],
            }
        )

    curtos = [c for c in pontes if c["fonte"] == "IMAZON"]
    longos = [c for c in pontes if c["fonte"] == "PONTE"]
    print(f"  conectores <= {VAO_CONECTOR_M:.0f} m: {len(curtos)} ({sum(c['_m'] for c in curtos) / 1000:.1f} km)")
    print(f"  pontes {VAO_CONECTOR_M:.0f}-{VAO_PONTE_M:.0f} m: {len(longos)} ({sum(c['_m'] for c in longos) / 1000:.1f} km) — NÃO confirmados")

    saida = EXTRACAO / f"estradas_imazon_{args.municipio}.json"
    saida.write_text(json.dumps(feicoes))
    print(f"  {len(feicoes)} feições gravadas em {saida.name}")


if __name__ == "__main__":
    main()
