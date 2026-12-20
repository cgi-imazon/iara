"""Vigia de frescor: falha (exit 1) se o dado no banco envelheceu.

Conferir o scraper é conferir quem tem interesse em dizer que deu certo. Este
vigia olha o outro lado: o carimbo de fonte_atualizacao, que só avança quando a
linha entra mesmo. Em 27/08/2026 a execução saiu verde com DETER fora em 3 dos
4 municípios, SICAR fora nos 4 e IBAMA em 403 nos 4; nenhum carimbo andou, e
ninguém ficou sabendo.

Roda depois da carga, como último passo do workflow, e também recolhe o
_extracao_falhou.txt que o extrair_fontes.py deixa quando uma fonte crítica
falha em parte dos municípios (falha parcial não aborta a extração de
propósito: o dado bom ainda tem que entrar).

Três verificações, em ordem de gravidade:

1. Carimbo parado: a carga de uma fonte x município não avança há mais de
   --horas (30h). São duas rodadas por dia, mas o GitHub descarta slot de
   agendamento sob carga - o das 04:30 de 28/08 nunca rodou - e atraso de
   agendador não é defeito de dado.
2. Dado velho na fonte: o carimbo avança, mas o dado_ate (a data mais nova
   que existe no banco) ficou para trás. Em 09/09/2026 o DETER estava parado
   em 28/08 nos quatro municípios, o INPE não tinha nada mais novo, e o vigia
   estava verde porque só media a carga. Só o DETER tem dado_ate (ver
   registrar_atualizacao na migração 0036).

   ⚠ O teto --dias-deter vale para o CONJUNTO, não para cada município. Entre
   18 e 19/09/2026 esta verificação derrubou quatro execuções seguidas (issues
   #18 a #21) porque Ulianópolis estava com 17 dias contra um teto fixo de 15 -
   e 17 dias lá é abaixo da média histórica dele (p90 de 38 dias, medido em
   19/09 sobre 365 dias). Município sozinho em silêncio é ausência de desmate,
   não defeito de dado. O que é defeito é a fonte parar de publicar, e isso se
   vê quando NENHUM dos quatro tem alerta novo. Por município sai aviso, contra
   a taxa dele (intervalo_tipico_do_deter, migração 0096).
3. Falha de extração nesta execução: só pinta de vermelho se o carimbo da
   fonte também está parado. Em 09/09/2026 o PAMGIA devolveu 403 ao runner na
   rodada da tarde, a da manhã tinha passado, e o alerta foi ruído: o dado no
   banco tinha 8h. Falha com carimbo fresco vira aviso.

sinaflor fica fora da lista crítica: Altamira legitimamente não tem nenhuma
autorização, e o carimbo não avança com zero registro.

Uso: python checar_frescor.py [--horas 30] [--dias-deter 15] [--avisar]
"""

from __future__ import annotations

import argparse
import json
import re
import sys
import urllib.request
from datetime import date, datetime, timedelta, timezone

from carregar import EXTRACAO, MUNICIPIOS, ambiente

FONTES_CRITICAS = ("deter", "sicar", "ibama_embargos", "ibama_embargo_areas", "pamgia_autos")
MARCA_DE_FALHA = "_extracao_falhou.txt"
# nome da fonte no extrair_fontes.py -> carimbos que ela alimenta
CARIMBOS_DA_EXTRACAO = {
    "DETER": ("deter",),
    "SICAR": ("sicar",),
    "IBAMA_Embargos": ("ibama_embargos", "ibama_embargo_areas"),
}


def idade_legivel(d: timedelta) -> str:
    horas = int(d.total_seconds() // 3600)
    return f"{horas // 24}d {horas % 24}h" if horas >= 24 else f"{horas}h"


def falha_coberta(falha: str, carimbo: dict, agora: datetime, teto: timedelta) -> bool:
    """A falha de extração está coberta por carimbo fresco em todos os municípios que ela cita?"""
    m = re.match(r"(\w+): sem dado em \d+/\d+ \((.*)\)", falha)
    if not m:
        return False
    fontes = CARIMBOS_DA_EXTRACAO.get(m.group(1))
    if not fontes:
        return False
    pasta_para_cod = {mun["pasta"]: mun["cod"] for mun in MUNICIPIOS.values()}
    for pasta in (p.strip() for p in m.group(2).split(",")):
        cod = pasta_para_cod.get(pasta)
        if cod is None:
            return False
        for fonte in fontes:
            bruto = carimbo.get((fonte, cod))
            if bruto is None or agora - datetime.fromisoformat(bruto["executado_em"]) > teto:
                return False
    return True


def intervalo_tipico(url: str, chave: str) -> dict[str, float]:
    """p90 do intervalo entre alertas do DETER, por município (migração 0096).

    Se a função não existir (banco antes da 0096) ou a chamada falhar, devolve
    vazio e o vigia cai no teto geral. O vigia não pode morrer por causa da
    própria calibração.
    """
    req = urllib.request.Request(
        f"{url}/rest/v1/rpc/intervalo_tipico_do_deter",
        data=b"{}",
        headers={"apikey": chave, "Authorization": f"Bearer {chave}", "Content-Type": "application/json"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=60) as resposta:
            linhas = json.loads(resposta.read() or b"[]")
    except Exception as erro:
        print(f"AVISO: intervalo típico do DETER indisponível ({erro}); usando o teto geral.")
        return {}
    return {l["cod_municipio_ibge"]: float(l["p90_dias"]) for l in linhas if l.get("p90_dias") is not None}


def main() -> None:
    analisador = argparse.ArgumentParser(description="Vigia de frescor do dado carregado")
    analisador.add_argument("--horas", type=float, default=30.0, help="idade máxima aceita da carga, por fonte x município")
    analisador.add_argument("--dias-deter", type=float, default=15.0, help="idade máxima aceita do alerta mais novo do DETER")
    analisador.add_argument("--avisar", action="store_true", help="imprime o diagnóstico e sai 0")
    opcoes = analisador.parse_args()

    url, chave = ambiente()
    req = urllib.request.Request(
        f"{url}/rest/v1/fonte_atualizacao?select=fonte,cod_municipio_ibge,executado_em,dado_ate",
        headers={"apikey": chave, "Authorization": f"Bearer {chave}"},
    )
    with urllib.request.urlopen(req, timeout=60) as resposta:
        linhas = json.loads(resposta.read() or b"[]")

    carimbo = {(l["fonte"], l["cod_municipio_ibge"]): l for l in linhas}
    agora = datetime.now(timezone.utc)
    teto = timedelta(hours=opcoes.horas)
    teto_deter = timedelta(days=opcoes.dias_deter)

    tipico = intervalo_tipico(url, chave)

    parados, velhos, quietos = [], [], []
    idades_do_deter: dict[str, int] = {}
    for mun in MUNICIPIOS.values():
        for fonte in FONTES_CRITICAS:
            l = carimbo.get((fonte, mun["cod"]))
            if l is None:
                parados.append(f"{mun['nome']}/{fonte}: nunca carregado")
                continue
            idade = agora - datetime.fromisoformat(l["executado_em"])
            if idade > teto:
                parados.append(f"{mun['nome']}/{fonte}: {idade_legivel(idade)}")
            if fonte == "deter" and l.get("dado_ate"):
                idade_dado = (agora.date() - date.fromisoformat(l["dado_ate"])).days
                idades_do_deter[mun["nome"]] = idade_dado
                # Aviso por município, contra a taxa DELE. Piso no teto geral
                # para que município movimentado não vire alarme a cada semana.
                teto_do_municipio = max(tipico.get(mun["cod"], opcoes.dias_deter), opcoes.dias_deter)
                if idade_dado > teto_do_municipio:
                    quietos.append(
                        f"{mun['nome']}: alerta mais novo é de {l['dado_ate']} ({idade_dado}d);"
                        f" o intervalo típico dele (p90, 365 dias) é {teto_do_municipio:g}d"
                    )

    # VERMELHO é a fonte parar de publicar, e isso se vê no conjunto: se o INPE
    # para, os quatro congelam juntos. Município sozinho em silêncio é ausência
    # de desmate, não defeito - foi o que derrubou as execuções de 18 e 19/09
    # (issues #18 a #21) com Ulianópolis em 17 dias, abaixo da média dele.
    if idades_do_deter and min(idades_do_deter.values()) > opcoes.dias_deter:
        mais_novo = min(idades_do_deter.values())
        velhos.append(
            f"DETER: nenhum dos {len(idades_do_deter)} municípios tem alerta com menos de"
            f" {mais_novo}d (teto {opcoes.dias_deter:g}d). A fonte parou de publicar."
        )

    marca = EXTRACAO / MARCA_DE_FALHA
    falhas = marca.read_text(encoding="utf-8").splitlines() if marca.exists() else []
    cobertas = [f for f in falhas if falha_coberta(f, carimbo, agora, teto)]
    descobertas = [f for f in falhas if f not in cobertas]

    if not parados and not velhos and not falhas and not quietos:
        print(f"Frescor ok: {len(FONTES_CRITICAS)} fontes x {len(MUNICIPIOS)} municípios dentro de {opcoes.horas:g}h; DETER dentro de {opcoes.dias_deter:g} dias.")
        return

    if cobertas:
        print(f"AVISO, falha de extração coberta por carga com menos de {opcoes.horas:g}h (execução segue verde):")
        for falha in cobertas:
            print(f"  {falha}")
    if descobertas:
        print("FALHAS DE EXTRAÇÃO nesta execução, sem carga fresca que cubra:")
        for falha in descobertas:
            print(f"  {falha}")
    if parados:
        print(f"DADO PARADO (teto de {opcoes.horas:g}h):")
        for parado in parados:
            print(f"  {parado}")
    if quietos:
        print("AVISO, município mais quieto que o normal dele (execução segue verde):")
        for quieto in quietos:
            print(f"  {quieto}")
    if velhos:
        print("DADO VELHO NA FONTE (a carga roda, a fonte é que não publica):")
        for velho in velhos:
            print(f"  {velho}")

    if opcoes.avisar or not (parados or velhos or descobertas):
        if opcoes.avisar:
            print("\n--avisar: execução segue verde.")
        return
    sys.exit(1)


if __name__ == "__main__":
    main()
