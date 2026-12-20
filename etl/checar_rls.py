"""Vigia de RLS: falha (exit 1) se existir tabela desprotegida em public.

Condição da ADR 0005: RLS é opt-in no Supabase e toda reconstrução de topologia
pode recriar tabela de vértices sem proteção. Roda no fim do workflow diário;
a consulta vive no banco (tabelas_sem_protecao, migração 0036, só service_role).

Uso: python checar_rls.py
"""

from __future__ import annotations

import json
import sys
import urllib.request

from carregar import ambiente


def main() -> None:
    url, chave = ambiente()
    req = urllib.request.Request(
        f"{url}/rest/v1/rpc/tabelas_sem_protecao",
        data=b"{}",
        headers={
            "apikey": chave,
            "Authorization": f"Bearer {chave}",
            "Content-Type": "application/json",
        },
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=60) as resposta:
        problemas = json.loads(resposta.read() or b"[]")

    if problemas:
        print("TABELAS DESPROTEGIDAS em public:")
        for p in problemas:
            print(f"  {p['tabela']}: {p['motivo']}")
        sys.exit(1)
    print("RLS ok: nenhuma tabela desprotegida em public.")


if __name__ == "__main__":
    main()
