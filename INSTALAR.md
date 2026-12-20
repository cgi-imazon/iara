# Instalar a Iara do zero

Este guia leva uma instalação nova da Iara do nada até um fiscal registrando uma ocorrência no
celular. Cada passo diz **o que fazer** e **por que é assim**, para quem precisar adaptar.

A Iara serve a municípios da **Amazônia Legal**: o DETER, do INPE, que é a fonte dos alertas de
desmatamento, só cobre essa região. As outras fontes (CAR, IBAMA, SINAFLOR) são nacionais.

Tempo estimado de quem já conhece as ferramentas: uma tarde para banco, funções, órgão e web; o
aplicativo depende da aprovação da Google Play.

---

## 0. O que precisa ter

**Contas:** Supabase, Vercel (ou outro host de site estático), GitHub e Google Play Console
(só para publicar o aplicativo).

**Na máquina:**

| Ferramenta | Versão | Para quê |
| --- | --- | --- |
| Node.js | 22 | web e aplicativo (a mesma versão do CI) |
| Python | 3.12, com [uv](https://docs.astral.sh/uv/) | carga de dados e cadastro de órgão |
| Supabase CLI | recente | aplicar o banco e publicar as funções |
| Android Studio (JDK 17 e SDK) | recente | gerar o aplicativo |

**Por que assim:** cada peça mora num serviço gerenciado com plano gratuito ou barato. Não há
servidor próprio para manter, atualizar ou vigiar.

## Visão geral

```
celular (Expo, offline)  ─┐
                          ├──>  Supabase  <──  GitHub Actions (carga 2x/dia: DETER, CAR, IBAMA, SINAFLOR)
navegador (React, Vite) ──┘     Postgres + PostGIS + RLS, Auth, Storage, Edge Functions, pg_cron
```

App e web falam direto com o Supabase. Não existe uma API intermediária: a segurança mora no
próprio banco (RLS), linha por linha.

---

## Parte 1: banco (Supabase)

### 1. Criar o projeto

No painel do Supabase, crie um projeto novo. Para órgãos no Brasil, escolha a região **São Paulo**.

**Por quê:** o Supabase junta banco Postgres, login, arquivos e funções num lugar só. Região no
Brasil reduz latência no campo e mantém os dados no país.

### 2. Aplicar o banco

Na raiz do repositório:

```bash
supabase login
supabase link --project-ref <ref-do-projeto>
supabase db push
```

Isso aplica as migrações de `supabase/migrations/`. No repositório público é um arquivo só,
`0134_base.sql`, que cria:

- **Tabelas com `tenant_id` e RLS forçada.** Cada linha diz de qual órgão é, e o banco só devolve
  as linhas do órgão de quem pediu. Por isso a chave `anon` que vai no app e na web pode ser
  pública: sem login de um órgão, ela não lê nada.
- **PostGIS e pgRouting.** Geometria dos alertas, imóveis e embargos, e a malha de estradas usada
  para calcular a rota até o alerta.
- **pg_cron.** O job `recalculo-apos-carga` roda a cada 15 minutos e recalcula a prioridade dos
  alertas quando houve carga nova. Fica dentro do banco porque lá o recálculo leva cerca de um
  minuto; pela API, passava do tempo limite do gateway e caía.
- **Quatro pastas privadas de arquivos** (`evidencias`, `bases`, `mapa`, `modelos`), também
  separadas por órgão pelas políticas de Storage.
- **Vault, pgcrypto, uuid-ossp e pg_stat_statements.**

**Por que um arquivo só:** o histórico de desenvolvimento tem mais de cem migrações, algumas com
permissões que o Supabase de hoje já não concede. A base é o estado final, conferido contra um
banco em operação.

### 3. Configurar o login

Em **Authentication**, no painel:

- **Site URL:** o endereço da web (passo 10), por exemplo `https://iara.suaprefeitura.gov.br`.
- **Redirect URLs:** o mesmo endereço.
- **Cadastro aberto (Allow new users to sign up):** desligado.

**Por quê:** ninguém se cadastra sozinho. Quem cria conta é a coordenação do órgão, pela web.
Cadastro aberto deixaria qualquer pessoa criar um login, mesmo que sem acesso a dado nenhum.

---

## Parte 2: funções de borda

### 4. Publicar as funções

```bash
supabase functions deploy admin-usuarios
supabase functions deploy relatorio-ia
```

**Por quê só duas:** quase tudo é consulta direta ao banco com RLS. Só duas operações precisam de
um servidor:

- **`admin-usuarios`** cria, desativa e reativa contas e redefine senhas. Isso exige a chave de
  serviço, que passa por cima da RLS, então a função confere que quem pede é coordenador do mesmo
  órgão do alvo. É a única função autorizada a usar a chave de serviço; o CI (`verificar.yml`)
  barra qualquer outra que tente.
- **`relatorio-ia`** chama a IA com o login de quem pediu, então a RLS continua valendo, e grava o
  resultado por uma porta única no banco.

### 5. Segredos das funções

```bash
supabase secrets set ORIGENS_PERMITIDAS=https://iara.suaprefeitura.gov.br
```

- **`ORIGENS_PERMITIDAS`** (obrigatório): endereços da web, separados por vírgula. As funções só
  aceitam chamadas vindas daí (CORS). Sem ele, só `http://localhost:5173` é aceito.

IA (opcional):

```bash
supabase secrets set IA_MODO=real ANTHROPIC_API_KEY=... GROQ_API_KEY=...
```

- **`IA_MODO`**: o padrão é `falso`, e a IA devolve respostas simuladas, marcadas como tais na
  tela. Com `real`, o texto e as fotos vão para a Anthropic (`ANTHROPIC_API_KEY`) e o áudio para a
  transcrição da Groq (`GROQ_API_KEY`).

**Por que o padrão é falso:** chamada a provedor de IA custa dinheiro e manda dado para fora do
país. Esquecer de configurar não pode virar fatura nem envio de dado; vira resposta simulada.

---

## Parte 3: o órgão e a coordenação

### 6. Chaves para os scripts

Copie `.env.exemplo` para `.env`, na **raiz** do repositório, e preencha:

```
SUPABASE_URL=https://<ref>.supabase.co
SUPABASE_SERVICE_KEY=<chave de serviço do projeto>
```

O `.env` fica fora do git. A chave de serviço só é usada pelos scripts da pasta `etl/`, nunca pelo
app nem pela web.

### 7. Cadastrar o órgão

```bash
cd etl
uv run novo_orgao.py --cidade "Paragominas" \
  --email coordenacao@suaprefeitura.gov.br --coordenacao "Fulana Souza"
```

O script:

1. procura o município na lista do IBGE pelo nome, com ou sem acento. Com vários de nome parecido
   (há duas Palmas, três Altamiras), mostra uma lista numerada para escolher. Sem nenhum, sugere os
   nomes mais próximos;
2. mostra o que vai gravar e pede confirmação;
3. cria o órgão, com o centro do mapa tirado do contorno do município;
4. cria a conta da coordenação com **senha provisória de 24 horas**;
5. grava o contorno do município no mapa;
6. mostra o e-mail e a senha provisória **uma vez**, no terminal.

Opções: `--uf PA` restringe a busca a um estado; `--ibge 1505502` pula a busca; `--orgao "..."`
dá o nome do órgão (o padrão é "Secretaria de Meio Ambiente de <cidade>").

**Por quê:**

- **Órgão (tenant) é a unidade de separação.** Um banco atende vários municípios, e cada órgão só
  vê o que é seu.
- **Senha provisória:** a pessoa cria a própria no primeiro acesso. Até lá, o banco não mostra
  nada para aquela sessão, então uma senha vazada no caminho não abre dado nenhum.
- **Município já cadastrado é recusado**, para não haver dois órgãos disputando o mesmo território.
  Se a criação da conta falhar, o órgão recém-criado é apagado e nada fica pela metade.

Passe a senha à coordenação por um canal seguro. Depois disso, as demais contas (fiscais e outras
coordenações) são criadas pela própria coordenação, na web.

---

## Parte 4: dados territoriais

### 8. Segredos do repositório

No GitHub, em **Settings**, depois **Secrets and variables** e **Actions**, crie `SUPABASE_URL` e
`SUPABASE_SERVICE_KEY` com os mesmos valores do passo 6.

**Por quê:** a carga roda no GitHub Actions, que é um agendador gratuito, com histórico de cada
rodada. Sem os segredos, a carga agendada pula com um aviso em vez de falhar todo dia.

### 9. Primeira carga

Na aba **Actions**, rode manualmente, nesta ordem:

1. **carregar limites municipais**: o contorno de cada município (IBGE). Só precisa rodar de novo
   quando o IBGE publicar malha nova.
2. **atualizar dados**: depois disso, roda sozinho duas vezes por dia (05:07 e 13:41 UTC).

O que a carga diária traz, para cada município com órgão cadastrado:

| Fonte | O que é |
| --- | --- |
| DETER (INPE) | alertas de desmatamento |
| SICAR | imóveis rurais do CAR, da camada do estado do município |
| IBAMA | embargos (lista e polígonos) e autos de infração |
| SINAFLOR | autorizações de supressão de vegetação |

**Por quê:**

- **A lista de municípios sai do banco** (`etl/municipios.py`): órgão criado no passo 7 é
  município carregado na rodada seguinte, sem mexer em código.
- **Duas rodadas por dia:** a segunda cobre as recusas passageiras dos portais públicos.
- **Carimbo de atualização só avança com dado de verdade.** Extração que falhou não carimba, e a
  tela mostra a data real do último dado em vez de fingir que está em dia.
- **Falha abre (ou comenta) uma issue** no próprio repositório, que é onde alguém vai ver.

Atenção: a checagem de frescor ao fim da carga acusa "nunca carregado" para um município sem
nenhum embargo ou auto de infração, porque o carimbo só avança com registro. Em município pequeno,
isso pode deixar a carga vermelha sem haver defeito.

### 10. Estradas (para a rota até o alerta)

As estradas não entram na carga diária: mudam pouco e a extração é pesada. Para cada município:

```bash
cd etl
uv run extrair_estradas_osm.py --municipio <slug>
uv run carregar.py --municipio <slug> --so estradas
```

O `<slug>` é o nome do município sem acento e com hífens (`uv run municipios.py` lista todos).

**Por quê:** a rota usa pgRouting sobre essa malha. O OpenStreetMap cobre bem a rede formal, mas
pouco das estradas não oficiais da zona rural; onde houver uma camada local melhor, use
`extrair_estradas_imazon.py` no mesmo esquema.

---

## Parte 5: web

### 11. Publicar o site

Na Vercel (ou em outro host de site estático):

- **Root directory:** `web`
- **Build command:** `npm run build` (saída em `web/dist`)
- **Variáveis:**

| Variável | Valor |
| --- | --- |
| `VITE_SUPABASE_URL` | `https://<ref>.supabase.co` |
| `VITE_SUPABASE_ANON_KEY` | a chave `anon` do projeto |
| `VITE_FORMULARIO_CONTATO` | opcional: endpoint que recebe o "Solicitar acesso" |
| `VITE_FORMULARIO_COPIA` | opcional: e-mail que recebe cópia |
| `VITE_AVISO_LOGIN` | opcional: recado no pé da tela de entrada |

Ligue um domínio próprio do órgão e use esse endereço nos passos 3, 5 e 13.

**Por quê:** a web é um site estático (React com mapa MapLibre GL) que fala direto com o Supabase.
Não há servidor para manter. O domínio próprio importa porque o aplicativo aponta para ele.

Para rodar na máquina: copie `web/.env.exemplo` para `web/.env.local` e rode
`cd web && npm install && npm run dev`.

### 12. Páginas legais

`web/public/privacidade.html`, `termos.html` e `ajuda.html` vêm como **modelos**, com um aviso
amarelo no topo e campos entre colchetes: nome e CNPJ do órgão, endereço do site, e-mail de contato,
região do banco e provedores. Preencha todos, apague o aviso e, se a IA não estiver ligada (passo 5),
tire os trechos marcados como só para IA. A política de privacidade descreve tratamento de dados
pessoais: passe-a pela revisão jurídica do órgão antes de publicar.

**Por quê:** a Google Play exige um link de política de privacidade dentro do aplicativo, e ela
precisa ser de quem trata os dados, que é o órgão.

---

## Parte 6: aplicativo Android

### 13. Identidade e variáveis

Em `app/app.json`, troque o nome, o `slug` e o pacote Android (`android.package`, por exemplo
`br.gov.suaprefeitura.iara`).

**Por quê:** o pacote é permanente. Depois do primeiro envio à Play, não muda mais e fica amarrado
à chave de assinatura.

Copie `app/.env.exemplo` para `app/.env` e preencha:

| Variável | Valor |
| --- | --- |
| `EXPO_PUBLIC_SUPABASE_URL` | `https://<ref>.supabase.co` |
| `EXPO_PUBLIC_SUPABASE_ANON_KEY` | a chave `anon` |
| `EXPO_PUBLIC_SITE` | o domínio da web, sem barra no fim |
| `EXPO_PUBLIC_FORMULARIO_CONTATO` e `_COPIA` | opcionais, como na web |
| `EXPO_PUBLIC_AVISO_LOGIN` | opcional, como na web |

**Por quê:** essas variáveis vão embutidas no aplicativo na hora do build. `EXPO_PUBLIC_SITE`
monta os links de privacidade, termos e ajuda.

### 14. Assinatura e build

Gere uma chave de assinatura (Android Studio ou `keytool`) e guarde-a com cópia de segurança.
Exporte, no terminal do build:

```bash
export SAMAUMA_KEYSTORE=/caminho/da/chave.jks
export SAMAUMA_KEYSTORE_SENHA=...
export SAMAUMA_KEY_ALIAS=...        # padrão: samauma
export SAMAUMA_KEY_SENHA=...        # se diferente da senha do arquivo
```

Depois:

```bash
cd app
npm install
npx expo prebuild --platform android
cd android && ./gradlew bundleRelease
```

O pacote para a Play sai em `app/android/app/build/outputs/bundle/release/`.

**Por quê:** a chave prova à Play que cada atualização veio de quem publicou. Perdeu a chave, não
atualiza mais o aplicativo. Sem as variáveis, o build sai com a chave de depuração, que serve só
para teste.

### 15. Publicar na Play

Suba o pacote na Play Console, primeiro na trilha de **teste interno**.

**Por quê:** o aplicativo funciona sem rede. Guarda tudo no celular (SQLite) e sincroniza quando
pega sinal. Vale testar com fiscais de verdade, em campo, antes de abrir para todos.

---

## Parte 7: teste de ponta a ponta

16. A coordenação entra na web com a senha provisória e cria a própria.
17. Na web, a coordenação cria uma conta de fiscal.
18. O fiscal entra no aplicativo, desliga a rede e registra uma ocorrência com foto.
19. Ao voltar a rede, a ocorrência aparece na web, junto do alerta do DETER no mapa.

Se os quatro passos funcionarem, a instalação está completa.

---

## Problemas comuns

- **Mapa vazio depois da carga:** confira na aba Actions se `atualizar dados` terminou verde e se
  o município aparece em `uv run municipios.py`.
- **Erro de CORS na web ao criar conta:** o endereço da web não está em `ORIGENS_PERMITIDAS`
  (passo 5), ou está com barra no fim.
- **Login funciona mas a tela não mostra nada:** a senha ainda é provisória (troque-a) ou a conta
  não tem perfil no órgão.
- **Relatório com texto "simulado":** `IA_MODO` não está como `real` (passo 5), o que é o padrão.
