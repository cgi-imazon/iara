"""Contas de acesso por município: um fiscal e um coordenador em cada.

As secretarias recebem estas credenciais, então o script é idempotente: rodar de
novo não duplica conta, só troca a senha e garante o perfil. A senha é gerada
aqui e impressa uma vez; ela não fica no repositório.

Uso:
    uv run criar_contas.py                    # todos os municípios
    uv run criar_contas.py --municipio tailandia
"""

from __future__ import annotations

import argparse
import json
import secrets
import string
import sys
import urllib.error
import urllib.request

from carregar import MUNICIPIOS, ambiente

PAPEIS = [("fiscal", "Fiscal"), ("coord", "Coordenacao")]

# Sem caracteres que se confundem ao ditar por telefone ou copiar do WhatsApp:
# nada de O/0, l/1/I, nem pontuação que quebre ao colar.
ALFABETO = "".join(c for c in string.ascii_letters + string.digits if c not in "Oo0lI1")


def senha() -> str:
    return "-".join("".join(secrets.choice(ALFABETO) for _ in range(4)) for _ in range(3))


def chamar(caminho: str, metodo: str, corpo: dict | None = None) -> dict:
    url, chave = ambiente()
    dados = json.dumps(corpo).encode() if corpo is not None else None
    req = urllib.request.Request(
        f"{url}{caminho}",
        data=dados,
        method=metodo,
        headers={
            "apikey": chave,
            "Authorization": f"Bearer {chave}",
            "Content-Type": "application/json",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            texto = r.read().decode()
            return json.loads(texto) if texto else {}
    except urllib.error.HTTPError as erro:
        detalhe = erro.read().decode()
        raise SystemExit(f"{metodo} {caminho} falhou ({erro.code}): {detalhe}")


def usuario_por_email(email: str) -> dict | None:
    resposta = chamar(f"/auth/v1/admin/users?page=1&per_page=200", "GET")
    for u in resposta.get("users", []):
        if u.get("email", "").lower() == email.lower():
            return u
    return None


def garantir_usuario(email: str, nova_senha: str) -> str:
    existente = usuario_por_email(email)
    if existente:
        chamar(f"/auth/v1/admin/users/{existente['id']}", "PUT", {"password": nova_senha})
        return existente["id"]
    criado = chamar(
        "/auth/v1/admin/users",
        "POST",
        {"email": email, "password": nova_senha, "email_confirm": True},
    )
    return criado["id"]


def garantir_perfil(user_id: str, tenant_id: str, nome: str, papel: str) -> None:
    url, chave = ambiente()
    corpo = json.dumps(
        {"id": user_id, "tenant_id": tenant_id, "nome": nome, "papel": papel}
    ).encode()
    req = urllib.request.Request(
        f"{url}/rest/v1/perfil?on_conflict=id",
        data=corpo,
        method="POST",
        headers={
            "apikey": chave,
            "Authorization": f"Bearer {chave}",
            "Content-Type": "application/json",
            "Prefer": "resolution=merge-duplicates",
        },
    )
    try:
        urllib.request.urlopen(req, timeout=60).read()
    except urllib.error.HTTPError as erro:
        raise SystemExit(f"perfil de {nome} falhou ({erro.code}): {erro.read().decode()}")


def tenant_de(cod_municipio: str) -> dict:
    url, chave = ambiente()
    req = urllib.request.Request(
        f"{url}/rest/v1/tenant?cod_municipio_ibge=eq.{cod_municipio}&select=id,nome,slug",
        headers={"apikey": chave, "Authorization": f"Bearer {chave}"},
    )
    linhas = json.loads(urllib.request.urlopen(req, timeout=60).read())
    if not linhas:
        raise SystemExit(f"não existe tenant para o município {cod_municipio}")
    return linhas[0]


def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("--municipio", choices=sorted(MUNICIPIOS), default=None)
    args = p.parse_args()

    alvos = [args.municipio] if args.municipio else sorted(MUNICIPIOS)
    print("Credenciais geradas (guarde: a senha não é recuperável depois daqui)\n")

    for chave_mun in alvos:
        mun = MUNICIPIOS[chave_mun]
        tenant = tenant_de(mun["cod"])
        s = senha()
        print(f"## {mun['nome']} ({tenant['nome']})")
        for prefixo, rotulo in PAPEIS:
            email = f"{prefixo}@{tenant['slug']}.dev"
            papel = "fiscal" if prefixo == "fiscal" else "coordenador"
            nome = f"{rotulo} de {mun['nome']}"
            user_id = garantir_usuario(email, s)
            garantir_perfil(user_id, tenant["id"], nome, papel)
            print(f"  {papel:12s} {email:30s} {s}")
        print()


if __name__ == "__main__":
    sys.exit(main())
