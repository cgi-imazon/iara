# iara

Apoio à fiscalização ambiental municipal na Amazônia. Os fiscais registram ocorrências em campo pelo
celular, mesmo sem rede. A secretaria vê, num mapa, essas ocorrências ao lado dos alertas oficiais de
desmatamento, dos imóveis rurais, dos embargos e das autorizações, e prepara os documentos da
fiscalização.

Responde a duas perguntas: **"o que aconteceu lá"**, no campo, e **"o que fazer com isso"**, na mesa
da secretaria.

## Usar sem instalar

A iara também funciona como serviço, em **[plataforma-iara.com.br](https://plataforma-iara.com.br)**:
a secretaria pede acesso pelo site e começa a usar, sem montar banco, servidor nem carga de dados. O
aplicativo dos fiscais está em fase de testes e em breve será liberado ao público nas lojas.

Este repositório é para quem quer rodar a própria instalação, estudar o código ou contribuir.

## Quem faz

<p align="center"><img src=".github/quem-faz.png" alt="Moiru, Imazon, Libélula e Fundo Vale" width="820"></p>

- **[Moiru](https://moiru.ai)**: produto, design e tecnologia, do desenho com os fiscais à operação.
- **[Imazon](https://imazon.org.br)**: pesquisa e contato com as secretarias de meio ambiente da Amazônia.
- **[Libélula](https://libelula.cc)**: engajamento da comunidade e organização de hackathons.

Financiamento do **[Fundo Vale](https://fundovale.org)**.

## Como funciona

| Parte | O que faz | Tecnologia |
| --- | --- | --- |
| Aplicativo | captura foto, ponto e formulário sem rede; sincroniza quando pega sinal | React Native + Expo, SQLite |
| Web | mapa, fila de alertas por prioridade, ocorrências, contas, relatórios | React + Vite + MapLibre GL |
| Banco | dados, login, arquivos e regras de acesso, com um órgão isolado do outro | Supabase: Postgres, PostGIS, pgRouting, RLS |
| Carga de dados | busca DETER, CAR, embargos e autos do IBAMA e SINAFLOR duas vezes por dia | Python com uv, GitHub Actions |
| Funções | contas de usuário e relatórios com IA (opcional) | Supabase Edge Functions |

App e web falam direto com o banco. Não há API intermediária: a separação entre órgãos é feita pelo
próprio Postgres (Row Level Security), linha por linha. Por isso as chaves públicas do Supabase podem
ir no aplicativo e na web.

A iara serve a municípios da **Amazônia Legal**, a área coberta pelo DETER, do INPE.

Mais detalhe, com o modelo de dados e as regras de segurança, em **[ARQUITETURA.md](ARQUITETURA.md)**.

## Instalar

O guia completo, com o porquê de cada decisão, está em **[INSTALAR.md](INSTALAR.md)**. Em resumo:

1. **Banco:** crie um projeto no Supabase e rode `supabase link --project-ref <ref>` e
   `supabase db push`. Desligue o cadastro aberto em Authentication.
2. **Funções:** `supabase functions deploy admin-usuarios` e `relatorio-ia`, e
   `supabase secrets set ORIGENS_PERMITIDAS=<endereço da web>`. A IA fica simulada até você definir
   `IA_MODO=real` com as chaves do provedor.
3. **Órgão e coordenação:** preencha o `.env` da raiz (a partir de `.env.exemplo`) e rode
   ```bash
   cd etl && uv run novo_orgao.py --cidade "Nome da Cidade" --email coordenacao@orgao.gov.br --coordenacao "Nome"
   ```
   O script acha o município no IBGE pelo nome, cria o órgão, a conta da coordenação com senha
   provisória de 24 horas e o contorno do município no mapa.
4. **Dados:** ponha `SUPABASE_URL` e `SUPABASE_SERVICE_KEY` nos segredos do GitHub e rode, na aba
   Actions, `carregar limites municipais` e depois `atualizar dados`. A carga segue sozinha duas
   vezes por dia, para todos os municípios com órgão cadastrado.
5. **Web:** publique `web/` num host estático (Vercel, por exemplo) com `VITE_SUPABASE_URL` e
   `VITE_SUPABASE_ANON_KEY`, e preencha os modelos das páginas de privacidade, termos e ajuda.
6. **Aplicativo:** troque nome e pacote em `app/app.json`, preencha `app/.env` e gere o pacote
   assinado para a Google Play.

## Rodar na máquina

```bash
cd web && npm install && npm run dev        # exige web/.env.local (ver web/.env.exemplo)
cd app && npm install && npx expo start     # exige app/.env (ver app/.env.exemplo)
cd etl && uv run municipios.py              # municípios com órgão cadastrado
```

Requisitos: Node 22, Python 3.12 com uv, Supabase CLI e, para o aplicativo, Android Studio.

## Estrutura

```
supabase/migrations/   banco: tabelas, RLS, Storage, pg_cron (um arquivo de base)
supabase/functions/    admin-usuarios e relatorio-ia
app/                   aplicativo Expo + TypeScript
web/                   site React + Vite + MapLibre GL JS
etl/                   extração e carga das fontes públicas; cadastro de órgão
.github/workflows/     carga agendada, limites municipais e verificação de PR
```

## Testes

```bash
cd app && npx jest
cd web && npx tsc -b && npm test
python -m unittest discover -s etl -p 'teste_*.py'
```

O CI (`.github/workflows/verificar.yml`) roda esses testes e confere que toda tabela nova declara RLS.

## Licença

Apache-2.0. Ver [LICENSE](LICENSE).
