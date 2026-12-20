"""Cadastra um órgão novo: o município, a conta da coordenação e o contorno.

Uso (com SUPABASE_URL e SUPABASE_SERVICE_KEY no .env da raiz do repositório):
    cd etl && uv run novo_orgao.py --cidade "Paragominas" \\
        --email coord@prefeitura.gov.br --coordenacao "Fulana Souza"

    --uf PA          restringe a busca a um estado
    --ibge 1505502   pula a busca, para quem já tem o código
    --orgao "..."    nome do órgão (padrão: "Secretaria de Meio Ambiente de <cidade>")

O que faz, nesta ordem:
  1. acha o município na lista do IBGE pelo nome (sem acento, sem maiúscula);
     com mais de um resultado, pede para escolher; sem nenhum, sugere os
     parecidos;
  2. pede confirmação;
  3. baixa o contorno do município (IBGE) e grava o órgão na tabela tenant,
     com o centro do mapa tirado do contorno;
  4. cria a conta da coordenação com senha PROVISÓRIA de 24 h, a mesma regra
     da função admin-usuarios: no primeiro acesso a pessoa cria a própria, e
     até lá a sessão não vê dado nenhum (migração 0128);
  5. grava o contorno no mapa (limite_municipal).

A senha provisória aparece uma vez, no terminal, e não fica em lugar nenhum.
A partir daí, a carga diária (municipios.py) já inclui o município.
"""

from __future__ import annotations

import argparse
import difflib
import gzip
import json
import sys
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone

from carregar import abrir_carga, ambiente, rpc, rpc_bruto
from criar_contas import senha as gerar_senha
from municipios import IBGE_LOCALIDADES, sem_acento, slug_de, termo_de_busca, uf_do_ibge

VALIDADE_PROVISORIA_HORAS = 24  # a mesma de supabase/functions/admin-usuarios
IBGE_MALHA = "https://servicodados.ibge.gov.br/api/v3/malhas/municipios/"


# ---------------------------------------------------------------- IBGE

def _baixar(url: str, aceita: str = "application/json") -> bytes:
    req = urllib.request.Request(url, headers={"Accept": aceita})
    with urllib.request.urlopen(req, timeout=120) as r:
        corpo = r.read()
    # O IBGE manda gzip conforme quem pede (ver carregar_limites).
    return gzip.decompress(corpo) if corpo[:2] == b"\x1f\x8b" else corpo


def lista_do_ibge(uf: str | None) -> list[dict]:
    """[{cod, nome, uf}] de todos os municípios (ou só de uma UF)."""
    url = f"https://servicodados.ibge.gov.br/api/v1/localidades/estados/{uf}/municipios" if uf else IBGE_LOCALIDADES
    itens = json.loads(_baixar(url))
    return [{"cod": str(i["id"]), "nome": i["nome"], "uf": uf_do_ibge(i)} for i in itens]


def chave(texto: str) -> str:
    return " ".join(sem_acento(texto).lower().replace("-", " ").replace("'", " ").split())


def procurar(cidade: str, municipios: list[dict]) -> tuple[list[dict], list[str]]:
    """(achados, sugestões). Nome igual vence; sem igual, nome que contém o
    que foi digitado; sem nenhum, os nomes mais parecidos como sugestão."""
    alvo = chave(cidade)
    iguais = [m for m in municipios if chave(m["nome"]) == alvo]
    if iguais:
        return iguais, []
    contem = [m for m in municipios if alvo in chave(m["nome"])]
    if contem:
        return contem, []
    nomes = {chave(m["nome"]): m["nome"] for m in municipios}
    parecidos = difflib.get_close_matches(alvo, list(nomes), n=5, cutoff=0.75)
    return [], [nomes[p] for p in parecidos]


def escolher(achados: list[dict]) -> dict:
    if len(achados) == 1:
        return achados[0]
    print("Mais de um município com esse nome:")
    for i, m in enumerate(achados, 1):
        print(f"  {i}) {m['nome']}, {m['uf']} ({m['cod']})")
    while True:
        resposta = input(f"Qual? [1-{len(achados)}] ").strip()
        if resposta.isdigit() and 1 <= int(resposta) <= len(achados):
            return achados[int(resposta) - 1]


def contorno(cod: str) -> dict:
    url = f"{IBGE_MALHA}{cod}?formato=application/vnd.geo%2Bjson&qualidade=maxima"
    colecao = json.loads(_baixar(url, "application/vnd.geo+json"))
    feicoes = colecao.get("features") or []
    if not feicoes:
        raise SystemExit(f"o IBGE não devolveu o contorno do município {cod}")
    return feicoes[0]["geometry"]


def centro(geometria: dict) -> tuple[float, float]:
    """(lat, lon) do meio da caixa que envolve o município: é onde o mapa abre."""
    def pontos(c):
        if isinstance(c[0], (int, float)):
            yield c
        else:
            for x in c:
                yield from pontos(x)

    xs, ys = zip(*((p[0], p[1]) for p in pontos(geometria["coordinates"])))
    return round((min(ys) + max(ys)) / 2, 5), round((min(xs) + max(xs)) / 2, 5)


# ---------------------------------------------------------------- Supabase

def chamar(caminho: str, metodo: str = "GET", corpo=None, prefer: str | None = None):
    url, chave_servico = ambiente()
    cabecalhos = {
        "apikey": chave_servico,
        "Authorization": f"Bearer {chave_servico}",
        "Content-Type": "application/json",
    }
    if prefer:
        cabecalhos["Prefer"] = prefer
    dados = json.dumps(corpo).encode() if corpo is not None else None
    req = urllib.request.Request(f"{url}{caminho}", data=dados, method=metodo, headers=cabecalhos)
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            texto = r.read().decode()
            return json.loads(texto) if texto else None
    except urllib.error.HTTPError as erro:
        raise SystemExit(f"{metodo} {caminho} falhou ({erro.code}): {erro.read().decode()}")


def orgaos_do_municipio(cod: str) -> list[dict]:
    return chamar(f"/rest/v1/tenant?cod_municipio_ibge=eq.{cod}&de_teste=is.false&select=id,slug,nome") or []


def slug_livre(base: str, uf: str) -> str:
    for candidato in (base, f"{base}-{uf.lower()}"):
        if not chamar(f"/rest/v1/tenant?slug=eq.{urllib.parse.quote(candidato)}&select=id"):
            return candidato
    raise SystemExit(f"já existem órgãos com os slugs {base} e {base}-{uf.lower()}")


def criar_orgao(mun: dict, nome_orgao: str, lat: float, lon: float) -> dict:
    linhas = chamar(
        "/rest/v1/tenant",
        "POST",
        {
            "slug": slug_livre(slug_de(mun["nome"]), mun["uf"]),
            "nome": nome_orgao,
            "cod_municipio_ibge": mun["cod"],
            "uf": mun["uf"],
            "centro_lat": lat,
            "centro_lon": lon,
        },
        prefer="return=representation",
    )
    return linhas[0]


def criar_coordenacao(tenant_id: str, email: str, nome: str) -> str:
    """Mesmo caminho da ação `criar` da função admin-usuarios: conta no Auth
    com a marca de senha provisória, perfil de coordenador e registro na
    auditoria. Devolve a senha provisória."""
    senha = gerar_senha()
    ate = (datetime.now(timezone.utc) + timedelta(hours=VALIDADE_PROVISORIA_HORAS)).isoformat()
    usuario = chamar(
        "/auth/v1/admin/users",
        "POST",
        {
            "email": email,
            "password": senha,
            "email_confirm": True,
            "app_metadata": {"senha_provisoria": True, "provisoria_ate": ate},
        },
    )
    try:
        chamar("/rest/v1/perfil", "POST", {"id": usuario["id"], "tenant_id": tenant_id, "nome": nome, "papel": "coordenador"})
    except SystemExit:
        # Sem perfil a conta loga e não vê nada; desfaz, como a admin-usuarios.
        chamar(f"/auth/v1/admin/users/{usuario['id']}", "DELETE")
        raise
    chamar(
        "/rest/v1/auditoria",
        "POST",
        {
            "tenant_id": tenant_id,
            "autor_id": None,
            "acao": "criacao",
            "entidade": "usuario",
            "entidade_id": usuario["id"],
            "detalhe": {"papel": "coordenador", "origem": "novo_orgao"},
        },
    )
    return senha


def gravar_contorno(cod: str, geometria: dict) -> None:
    id_carga = abrir_carga(f"novo_orgao:{cod}:limites")
    try:
        total = rpc("ingerir_limite_municipal", {"p_cod": cod, "p_geom": geometria})
        if total > 0:
            rpc("registrar_atualizacao", {"p_fonte": "ibge_limite", "p_cod_municipio": cod, "p_registros": total})
    finally:
        rpc_bruto("terminar_carga", {"p_id": id_carga})


# ---------------------------------------------------------------- principal

def main() -> None:
    p = argparse.ArgumentParser(description="Cadastra um órgão novo na Iara")
    p.add_argument("--cidade", help="nome do município, com ou sem acento")
    p.add_argument("--uf", help="sigla do estado, para restringir a busca")
    p.add_argument("--ibge", help="código IBGE do município, no lugar de --cidade")
    p.add_argument("--email", required=True, help="e-mail da coordenação")
    p.add_argument("--coordenacao", required=True, help="nome de quem coordena")
    p.add_argument("--orgao", help='nome do órgão (padrão: "Secretaria de Meio Ambiente de <cidade>")')
    args = p.parse_args()

    if not args.cidade and not args.ibge:
        p.error("informe --cidade (ou --ibge)")
    if "@" not in args.email:
        p.error("--email não parece um e-mail")
    ambiente()  # falha cedo, antes de perguntar qualquer coisa

    uf = args.uf.upper() if args.uf else None
    municipios = lista_do_ibge(uf)
    if args.ibge:
        achados = [m for m in municipios if m["cod"] == args.ibge.strip()]
        if not achados:
            sys.exit(f"o IBGE não tem município com o código {args.ibge}")
    else:
        achados, sugestoes = procurar(args.cidade, municipios)
        if not achados:
            dica = f" Parecidos: {', '.join(sugestoes)}." if sugestoes else ""
            sys.exit(f"nenhum município chamado {args.cidade!r}{' em ' + uf if uf else ''}.{dica}")
    mun = escolher(achados)

    termo = termo_de_busca(mun["nome"])  # falha aqui, antes de gravar, se o nome não servir
    nome_orgao = args.orgao or f"Secretaria de Meio Ambiente de {mun['nome']}"

    existentes = orgaos_do_municipio(mun["cod"])
    if existentes:
        sys.exit(f"{mun['nome']} já tem órgão cadastrado: {', '.join(o['nome'] for o in existentes)}")

    print(f"\nMunicípio: {mun['nome']}, {mun['uf']} (IBGE {mun['cod']})")
    print(f"Órgão:      {nome_orgao}")
    print(f"Coordenação: {args.coordenacao} <{args.email}>")
    if input("Confirma? [s/n] ").strip().lower() not in ("s", "sim"):
        sys.exit("nada foi gravado")

    geometria = contorno(mun["cod"])
    lat, lon = centro(geometria)
    tenant = criar_orgao(mun, nome_orgao, lat, lon)
    print(f"  órgão criado: {tenant['slug']}")
    try:
        senha = criar_coordenacao(tenant["id"], args.email.strip().lower(), args.coordenacao.strip())
    except SystemExit:
        # Órgão sem coordenação não tem quem entre; apaga para a próxima
        # tentativa não esbarrar no "já tem órgão cadastrado".
        chamar(f"/rest/v1/tenant?id=eq.{tenant['id']}", "DELETE")
        print("  a conta não foi criada; o órgão foi apagado, nada ficou gravado", file=sys.stderr)
        raise
    print("  conta da coordenação criada")
    gravar_contorno(mun["cod"], geometria)
    print("  contorno do município no mapa")

    print(
        f"\nPronto. Passe à coordenação, por um canal seguro:\n"
        f"  e-mail: {args.email.strip().lower()}\n"
        f"  senha provisória: {senha}  (vale {VALIDADE_PROVISORIA_HORAS} h; no primeiro acesso, cria-se a própria)\n"
        f"\nA carga diária inclui {mun['nome']} a partir da próxima rodada (termo de busca nas fontes: {termo})."
    )


if __name__ == "__main__":
    main()
