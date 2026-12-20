"""Os municípios que o ETL carrega: os dos órgãos cadastrados no banco.

Até 12/2026 a lista era um dicionário fixo em carregar.py, repetido nos
workflows. Agora quem manda é a tabela `tenant`: órgão criado (ver
novo_orgao.py) é município carregado na rodada seguinte, sem mexer em código.

Cada município vira o mesmo dicionário de antes:
    {"slug", "cod", "nome", "uf", "pasta"}
  - slug: o nome sem acento, em minúsculas (`--municipio paragominas`);
  - pasta: o termo que filtra as fontes por nome (ver termo_de_busca).

O nome e a UF vêm da tabela CONHECIDOS abaixo ou, para município fora dela, da
API de localidades do IBGE. A tabela existe para a carga diária dos municípios
já em operação não passar a depender do IBGE a cada rodada.

Uso na linha de comando (os workflows leem daqui):
    python municipios.py            # um slug por linha
    python municipios.py --pastas   # uma pasta de extração por linha

Para rodar sem banco (teste, máquina sem .env): MUNICIPIOS_IBGE=1505502,1500602
"""

from __future__ import annotations

import json
import os
import sys
import time
import unicodedata
import urllib.error
import urllib.request
from collections.abc import Iterator, Mapping

# Nome e UF de municípios já em operação, para não consultar o IBGE todo dia.
# Município novo não precisa entrar aqui: sem ele, o nome vem do IBGE.
CONHECIDOS = {
    "1505502": ("Paragominas", "PA"),
    "1500602": ("Altamira", "PA"),
    "1508126": ("Ulianópolis", "PA"),
    "1507953": ("Tailândia", "PA"),
}

IBGE_LOCALIDADES = "https://servicodados.ibge.gov.br/api/v1/localidades/municipios"
ESPERAS = (5, 30, 90)


def sem_acento(texto: str) -> str:
    return "".join(c for c in unicodedata.normalize("NFKD", texto) if not unicodedata.combining(c))


def slug_de(nome: str) -> str:
    """'São Félix do Xingu' -> 'sao-felix-do-xingu'."""
    limpo = "".join(c if c.isalnum() else " " for c in sem_acento(nome).lower())
    return "-".join(limpo.split())


def termo_de_busca(nome: str) -> str:
    """O trecho do nome que vai no filtro das fontes (WFS, ArcGIS, CSV).

    As fontes guardam o nome do município ora com acento, ora sem, e o filtro
    do servidor compara texto cru. Por isso o termo é o MAIOR trecho do nome,
    em maiúsculas, sem letra acentuada nem pontuação: casa com as duas grafias.
    Empate fica com o primeiro. É a regra que dava, à mão, os termos dos
    municípios do piloto: TAILÂNDIA -> TAIL, ULIANÓPOLIS -> ULIAN,
    PARAGOMINAS e ALTAMIRA inteiros.

    Só letra sem acento, algarismo, espaço e hífen entram: aspas e apóstrofo
    (Pau d'Arco) quebrariam o filtro, que é texto montado.
    """
    trechos, atual = [], ""
    for c in nome.upper():
        if ("A" <= c <= "Z") or c.isdigit() or c in " -":
            atual += c
        else:
            trechos.append(atual)
            atual = ""
    trechos.append(atual)
    melhor = ""
    for trecho in trechos:
        trecho = trecho.strip(" -")
        if len(trecho) > len(melhor):
            melhor = trecho
    if len(melhor) < 4:
        # Termo curto casa com metade do estado; melhor parar do que carregar
        # alerta de outro município.
        raise ValueError(f"o nome {nome!r} não rende termo de busca seguro ({melhor!r})")
    return melhor


def _get_json(url: str):
    req = urllib.request.Request(url, headers={"Accept": "application/json"})
    for tentativa in range(len(ESPERAS) + 1):
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                return json.loads(r.read())
        except (urllib.error.URLError, TimeoutError, json.JSONDecodeError):
            if tentativa == len(ESPERAS):
                raise
            time.sleep(ESPERAS[tentativa])


def uf_do_ibge(item: dict) -> str:
    """A UF de um município da API de localidades. Município criado depois da
    divisão em microrregiões (Boa Esperança do Norte, MT) vem com
    `microrregiao` nulo; a região imediata sempre vem."""
    micro = item.get("microrregiao") or {}
    uf = ((micro.get("mesorregiao") or {}).get("UF") or {}).get("sigla")
    if uf:
        return uf
    imediata = item.get("regiao-imediata") or {}
    return ((imediata.get("regiao-intermediaria") or {}).get("UF") or {}).get("sigla", "")


def nome_e_uf(cod: str) -> tuple[str, str]:
    if cod in CONHECIDOS:
        return CONHECIDOS[cod]
    item = _get_json(f"{IBGE_LOCALIDADES}/{cod}")
    if not item or not item.get("nome"):
        raise SystemExit(f"o IBGE não conhece o código de município {cod}")
    return item["nome"], uf_do_ibge(item)


def codigos_dos_orgaos() -> list[str]:
    """Os códigos IBGE distintos da tabela tenant. Órgão de teste entra: ele
    também precisa de dado para servir de teste."""
    fixos = os.environ.get("MUNICIPIOS_IBGE", "").strip()
    if fixos:
        return sorted({c.strip() for c in fixos.split(",") if c.strip()})
    from carregar import ambiente  # aqui dentro: carregar.py importa este módulo

    url, chave = ambiente()
    req = urllib.request.Request(
        f"{url}/rest/v1/tenant?select=cod_municipio_ibge",
        headers={"apikey": chave, "Authorization": f"Bearer {chave}"},
    )
    with urllib.request.urlopen(req, timeout=60) as r:
        linhas = json.loads(r.read())
    return sorted({l["cod_municipio_ibge"] for l in linhas if l.get("cod_municipio_ibge")})


def montar(codigos: list[str]) -> dict[str, dict]:
    saida: dict[str, dict] = {}
    for cod in codigos:
        nome, uf = nome_e_uf(cod)
        slug = slug_de(nome)
        if slug in saida:  # homônimo de outro estado na mesma instalação
            slug = f"{slug}-{uf.lower()}"
        saida[slug] = {"slug": slug, "cod": cod, "nome": nome, "uf": uf, "pasta": termo_de_busca(nome)}
    return dict(sorted(saida.items()))


class _Municipios(Mapping):
    """Dicionário que só consulta o banco quando alguém olha dentro dele: os
    scripts importam MUNICIPIOS no topo, e importar não pode exigir rede."""

    def __init__(self) -> None:
        self._dados: dict[str, dict] | None = None

    def _carregar(self) -> dict[str, dict]:
        if self._dados is None:
            self._dados = montar(codigos_dos_orgaos())
        return self._dados

    def __getitem__(self, chave: str) -> dict:
        return self._carregar()[chave]

    def __iter__(self) -> Iterator[str]:
        return iter(self._carregar())

    def __len__(self) -> int:
        return len(self._carregar())


MUNICIPIOS: Mapping[str, dict] = _Municipios()


if __name__ == "__main__":
    campo = "pasta" if "--pastas" in sys.argv[1:] else "slug"
    for mun in MUNICIPIOS.values():
        print(mun[campo])
