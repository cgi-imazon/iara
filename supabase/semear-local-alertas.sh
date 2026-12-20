#!/usr/bin/env bash
# Roda supabase/semente-local-alertas.sql no Supabase LOCAL (supabase start).
#
# Só fala com 127.0.0.1:54322. Não lê .env, não usa DB_PASS: o banco de
# produção é único e tem fiscal de verdade usando. Qualquer host diferente de
# localhost faz o script parar antes de conectar.
#
#   supabase/semear-local-alertas.sh
#
# Pode rodar quantas vezes quiser: a semente apaga o que ela mesma criou e
# recria, com as datas relativas ao dia de hoje. No fim, semear-local-arquivos.py
# sobe ao bucket `evidencias` local a foto, a página e o áudio de cada registro
# (pula o que já está lá) e acerta hash e tamanho dos registros da semente.
set -euo pipefail

HOST="${SEMENTE_HOST:-127.0.0.1}"
PORTA="${SEMENTE_PORTA:-54322}"

case "$HOST" in
  127.0.0.1|localhost|::1) ;;
  *) echo "Recusado: host '$HOST' não é local. Esta semente só roda no banco de desenvolvimento." >&2; exit 1 ;;
esac
if [ "$PORTA" != "54322" ]; then
  echo "Recusado: porta '$PORTA' não é a do Supabase local (54322)." >&2
  exit 1
fi

# O que este roteiro e o semear-local-arquivos.py precisam na máquina.
for prog in psql python3; do
  command -v "$prog" > /dev/null || { echo "Falta o programa '$prog' (ver COMO-RODAR-O-RELATORIO-LOCAL.md, requisitos)." >&2; exit 1; }
done

AQUI="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SQL="$AQUI/semente-local-alertas.sql"

# Variáveis do libpq que poderiam redirecionar a conexão ficam de fora.
unset PGHOST PGHOSTADDR PGPORT PGSERVICE PGSERVICEFILE DATABASE_URL

PGPASSWORD=postgres psql -X -v ON_ERROR_STOP=1 \
  -h "$HOST" -p "$PORTA" -U postgres -d postgres -f "$SQL"

# Arquivos das evidências: sem eles a lista e a ficha mostram quadrados vazios.
# Com o uv, as dependências Python (requests, numpy, pillow) vêm do cabeçalho do
# script; sem ele, precisam estar instaladas no python3 da máquina.
if command -v uv > /dev/null; then
  SEMENTE_HOST="$HOST" SEMENTE_PORTA="$PORTA" uv run --quiet "$AQUI/semear-local-arquivos.py"
else
  SEMENTE_HOST="$HOST" SEMENTE_PORTA="$PORTA" python3 "$AQUI/semear-local-arquivos.py"
fi
