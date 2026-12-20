# Rodar a aba Relatórios na sua máquina

Tudo roda contra um **Supabase local**. Nenhum projeto na nuvem é tocado, e a IA começa em
**modo simulado**: nenhuma chamada paga acontece sem que você ligue a chave de propósito.

## Requisitos

- Docker (ou colima) e Node 22, para o Supabase local e a web.
- `python3`, para ler a chave do `supabase status` (seção 2).
- Só para os alertas e as fotos de teste (`supabase/semear-local-alertas.sh`, seção 2): o cliente
  `psql` do PostgreSQL, o `ffmpeg` (áudio `.m4a`) e as bibliotecas Python `requests`, `numpy` e
  `pillow`. Com o `uv` instalado, as bibliotecas vêm sozinhas.

## 1. Subir o banco local

```bash
# na raiz do repositório
npx supabase start
```

O stack local se chama `iara` (em `supabase/config.toml`), então o contêiner do banco é
`supabase_db_iara`.

## 2. Criar o usuário e semear

```bash
SRV=$(npx supabase status -o json | python3 -c 'import sys,json;print(json.load(sys.stdin)["SERVICE_ROLE_KEY"])')
curl -s -o /dev/null -w 'criar conta: HTTP %{http_code}\n' -X POST http://127.0.0.1:54321/auth/v1/admin/users \
  -H "apikey: $SRV" -H "Authorization: Bearer $SRV" -H "Content-Type: application/json" \
  -d '{"email":"local@iara.teste","password":"Local1234","email_confirm":true}'

docker exec -i supabase_db_iara psql -U postgres -d postgres \
  < supabase/semente-local-de-desenvolvimento.sql
```

`HTTP 200`: conta criada. `HTTP 422` numa segunda rodada: a conta já existe, pode seguir. Outro
código, ou `422` na primeira vez: a conta não foi criada, e a semente para com erro dizendo isso. A
senha segue a regra de `supabase/config.toml` (8 caracteres, com maiúscula, minúscula e número).

A conta e a senha acima só existem no banco da sua máquina. As sementes e os roteiros de teste
procuram esse e-mail, por isso ele é o mesmo em todos.

Entram 3 ocorrências fictícias do mesmo dia, com 2 documentos fotografados, 2 áudios, 1 foto e um
autuado cujo CPF tem dígito verificador quebrado de propósito.

Opcional, para ter também alertas no mapa e no Início, com fotos, páginas e áudios nos registros:

```bash
supabase/semear-local-alertas.sh
```

## 3. Subir as funções de borda e a web

```bash
npx supabase functions serve --no-verify-jwt     # deixe rodando
cp web/.env.exemplo web/.env.local               # já aponta para http://127.0.0.1:54321
# preencha VITE_SUPABASE_ANON_KEY com a chave anon que `npx supabase status` mostra
cd web && npm run dev
```

Entrar com **local@iara.teste** / **Local1234**, e abrir a aba **Relatórios**.

⚠ Se o seu `web/.env.local` já aponta para um projeto na nuvem, guarde uma cópia antes de trocar:
a aba precisa falar com o banco local, que é onde estão a semente e as funções.

## 4. O que dá para fazer

Criar relatório, escolher as três ocorrências da semente, subir um modelo de papel e processar.
Para o modelo, use um `.docx` de relatório de fiscalização do seu órgão. Um relatório já
preenchido também serve: o que importa é a estrutura do arquivo, não os dados dele.

## 5. Ligar a IA de verdade

Na sua máquina, com chaves suas:

```bash
# supabase/functions/.env está no .gitignore
( umask 077; printf 'IA_MODO=real\nANTHROPIC_API_KEY=%s\nGROQ_API_KEY=%s\n' \
    "$(grep '^CLAUDE_API_KEY=' .env | cut -d= -f2-)" "$(grep '^GROQ_API_KEY=' .env | cut -d= -f2-)" > supabase/functions/.env )
npx supabase functions serve --no-verify-jwt --env-file supabase/functions/.env
```

⚠ `npx supabase secrets set` grava no projeto da nuvem ligado ao repositório, não na máquina. Para
testar, use o arquivo acima.

Sem `IA_MODO=real` o adaptador devolve respostas gravadas e grava `provedor = 'simulado'` em
`relatorio_leitura`, e a tela diz isso em cima. Sem `GROQ_API_KEY`, no modo real, a transcrição de
áudio falha com erro nomeado; o resto funciona. ⚠ O `functions serve` só lê o arquivo ao subir:
chave nova pede reiniciar.

A IA lê a foto do papel e redige com um modelo da Anthropic, e transcreve áudio com o Whisper na
Groq. O custo de cada chamada fica em `relatorio_leitura.custo_centavos`, em centavos de dólar.

## 6. Conferir sem abrir o navegador

```bash
cd web && npm test          # testes
npx tsc -b                  # tipos. ⚠ NÃO `tsc -p .`: a raiz só tem referências e passa sempre
npm run build               # build de produção
```

## 7. Teste ponta a ponta no navegador

O roteiro faz o caminho da secretaria na bancada pelo Chrome sem janela: entra, sobe o modelo
(Word, PDF ou foto), marca a ocorrência, confere a pré-visualização, arrasta uma foto da gaveta
para a figura 1, processa, aprova, decide as lacunas e exporta.

```bash
node web/e2e/relatorio-ponta-a-ponta.mjs <modelo> "<texto da ocorrência na lista>" [pasta de saída]
# <modelo>: arquivo .docx, .pdf ou foto, ou "modelo:<começo do nome>" para um da lista
# PROCESSAR=0 na frente: para na pré-visualização (com Word ou modelo:..., não chama IA)
```

Precisa da web em `127.0.0.1:5173` apontando para o banco LOCAL, das funções de pé e de uma
ocorrência com fotos no bucket local. Com IA real cada rodada custa alguns centavos de dólar; PDF e
foto pagam também a leitura do papel. Saem capturas da tela e o `.docx` baixado na pasta de saída.

⚠ Se a redação falhar com "Edge Function returned a non-2xx" e nada mais, confira
`curl -s -X POST http://127.0.0.1:54321/functions/v1/relatorio-ia -H "Authorization: Bearer <anon>" -d '{"acao":"modo"}'`.
"name resolution failed" quer dizer que o contêiner das funções caiu e o `functions serve` ficou
órfão: mate o processo e suba de novo (seção 5).

Para ver o `.docx` gerado sem o Word: `libreoffice --headless --convert-to pdf`.
