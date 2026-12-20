# Arquitetura e stack

Resumo de uma página. O passo a passo de instalação está em `INSTALAR.md`.

## As três superfícies

| Onde | O quê | Como |
|---|---|---|
| **Aplicativo** | celular do fiscal, funciona sem rede | React Native + Expo, TypeScript |
| **Web** | desktop da secretaria, navegador | React + Vite, TypeScript |
| **Servidor** | invisível ao usuário | Supabase gerenciado, sem servidor próprio |

## Stack

| Camada | Tecnologia | Nota |
|---|---|---|
| Aplicativo | React Native + Expo | nome e pacote Android definidos em `app/app.json` por quem instala |
| Banco local | SQLite | fonte da verdade em campo |
| Sessão no aparelho | expo-secure-store | token no Keystore do Android |
| Mapa no aplicativo | MapLibre nativo | offline, com recorte por município |
| Web | React + Vite + MapLibre GL JS | |
| Banco | PostgreSQL + PostGIS + pgRouting | no Supabase |
| API | PostgREST | gerada do schema, não escrita à mão |
| Funções no servidor | Supabase Edge Functions | `admin-usuarios` (contas) e `relatorio-ia` (opcional) |
| Autenticação | Supabase Auth | multi-tenant, isolamento por RLS no token |
| Storage | Supabase Storage | buckets privados, política por pasta de órgão |
| ETL | Python com uv | agendado por GitHub Actions |
| Hospedagem da web | Vercel | Root Directory apontando para `web/` |
| CI | GitHub Actions | migrações, checagem de RLS, testes, build |

Sem servidor de aplicação próprio, sem Docker em produção: o Supabase faz o papel de API, autenticação e
arquivos, e o ETL roda no GitHub Actions.

## Fluxo do dado

```
fiscal em campo                                    secretaria
  |                                                     |
  captura (foto, ponto, formulário)                 consulta
  |                                                     |
  SQLite local  ---- fila de sincronização ---->  Supabase  <---- ETL (GitHub Actions)
     (uuid do aparelho, hash SHA-256)             (Postgres,     (SICAR, TerraBrasilis,
                                                   Storage)       IBAMA, PAMGIA)
```

O aplicativo nunca depende de rede para registrar. A fila sobe sozinha quando a conexão volta, e o reenvio
não duplica porque o identificador é gerado no aparelho.

As fontes do ETL são públicas. O PAMGIA (autos de infração) é do Pará; em outro estado, essa fonte fica
vazia até alguém escrever o extrator equivalente.

## Modelo de dados (núcleo)

```
tenant  1--N  perfil
tenant  1--N  ocorrencia  1--1  constatacao        a ficha: tipo, descrição, área, ponto
                    |
                    +-----------  1--N  registro   foto, áudio, ponto, nota, documento
                                          |
                                    hash SHA-256, coordenada, hora, procedência
territorio (público, recortado por município):
  alerta, imovel_car, embargo, auto_infracao, estrada
```

`tenant` é o órgão (uma secretaria municipal). Operação é isolada por órgão com RLS e FORCE.
Território é público, recortado por município.

## Segurança: as cinco coisas que não se simplificam

1. **Isolamento entre órgãos** com RLS e FORCE em toda tabela de operação.
2. **Idempotência do envio**: uuid gerado no aparelho, reenvio nunca duplica.
3. **Hash SHA-256** calculado nos bytes na captura.
4. **Negação por padrão**: tudo que não é superfície de API deliberada vive no schema `interno`, porque o
   PostgREST publica automaticamente toda tabela do schema exposto.
5. **Log de auditoria de aplicação**: criação, edição, exportação e exclusão.

Duas regras que quebram em silêncio: função nova no Postgres nasce executável por todos (precisa de
`revoke execute`), e a chave de serviço do Supabase ignora a RLS por completo (vive só nos segredos do
GitHub e das Edge Functions, nunca no aplicativo nem na web).

## Limites conhecidos desta arquitetura

Aceitos de propósito; vale registrá-los nos documentos de quem implanta:

- banco com endereço público na internet, protegido por credencial;
- chave de cifra em repouso é da plataforma, não sob custódia própria;
- sem trilha de auditoria da infraestrutura (só a de aplicação);
- instância única, sem troca automática em caso de falha (mitigado por o aplicativo ser offline-first);
- ETL pesado roda fora da plataforma, no GitHub Actions;
- desenvolvimento local via `supabase start` (Docker); um ambiente de homologação separado fica a cargo
  de quem implanta.
