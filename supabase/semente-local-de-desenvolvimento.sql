-- Semente para rodar o fluxo de relatório NUMA MÁQUINA DE DESENVOLVIMENTO.
--
-- ⚠ ESTE ARQUIVO NÃO É O `seed.sql` E NÃO RODA SOZINHO. O `seed.sql` semeia as
-- branches de preview e está deliberadamente vazio: dado inventado lá vira
-- captura de tela em reunião. Este aqui é para `supabase start` local e precisa
-- ser aplicado à mão:
--
--   docker exec -i supabase_db_iara psql -U postgres -d postgres \
--     < supabase/semente-local-de-desenvolvimento.sql
--
-- ⚠ TUDO AQUI É INVENTADO e sai da operação fictícia do AmazôniaHack. Nenhum
-- nome, CPF ou número é de pessoa real. O CPF tem dígito verificador QUEBRADO
-- de propósito, para a regra de consistência ter o que pegar.

begin;

-- Sem a conta do Auth, as inserções abaixo (que procuram o e-mail) não
-- inserem nada e o arquivo terminaria sem erro. Melhor parar aqui.
do $$
begin
  if not exists (select 1 from auth.users where email = 'local@iara.teste') then
    raise exception 'falta a conta local@iara.teste no Auth: crie-a antes (ver COMO-RODAR-O-RELATORIO-LOCAL.md, seção 2)';
  end if;
end $$;

insert into tenant (id, nome, slug, cod_municipio_ibge, uf)
values ('11111111-1111-1111-1111-111111111111', 'SEMMA Paragominas', 'paragominas', '1505502', 'PA')
on conflict (id) do nothing;

-- O usuário do Auth é criado pelo script que acompanha este arquivo; aqui só a
-- identidade do lado da aplicação.
-- `perfil` não tem coluna de e-mail: a identidade é o id do Auth.
insert into perfil (id, tenant_id, nome, papel, matricula)
select u.id, '11111111-1111-1111-1111-111111111111', 'Fiscal de Teste', 'coordenador', '0001'
  from auth.users u where u.email = 'local@iara.teste'
on conflict (id) do update set tenant_id = excluded.tenant_id, papel = excluded.papel;

insert into perfil_tenant (perfil_id, tenant_id)
select p.id, p.tenant_id from perfil p
  join auth.users u on u.id = p.id and u.email = 'local@iara.teste'
on conflict do nothing;

-- Três ocorrências do mesmo dia, que é o caso que o relatório existe para
-- resolver: uma saída de carro gera duas ou três.
with f as (select p.id from perfil p join auth.users u on u.id = p.id and u.email = 'local@iara.teste')
insert into ocorrencia (id, tenant_id, autor_id, titulo, alerta_id, status,
                        criado_em_dispositivo, atualizado_em_dispositivo)
select v.id, '11111111-1111-1111-1111-111111111111', f.id, v.titulo, v.alerta, 'aberta', v.quando, v.quando
  from f, (values
    -- `alerta_id` fica nulo: ele tem chave estrangeira para `alerta`, e semear
    -- alerta inventado criaria dado de monitoramento falso no banco local.
    ('aaaaaaaa-0000-0000-0000-000000000001'::uuid, 'Desmatamento', null::bigint, '2026-06-10T12:14:00Z'::timestamptz),
    ('aaaaaaaa-0000-0000-0000-000000000002'::uuid, 'Desmatamento', null,   '2026-06-10T14:02:00Z'::timestamptz),
    ('aaaaaaaa-0000-0000-0000-000000000003'::uuid, 'Exploração madeireira', null, '2026-06-10T17:50:00Z'::timestamptz)
  ) as v(id, titulo, alerta, quando)
on conflict (id) do nothing;

with f as (select p.id from perfil p join auth.users u on u.id = p.id and u.email = 'local@iara.teste')
insert into constatacao (id, tenant_id, ocorrencia_id, autor_id, tipo_dano, descricao,
                         area_estimada_ha, geom, endereco, criado_em_dispositivo, atualizado_em_dispositivo)
select gen_random_uuid(), '11111111-1111-1111-1111-111111111111', v.oc, f.id, v.dano, v.desc,
       v.area, st_setsrid(st_makepoint(v.lon, v.lat), 4326), v.endereco, v.quando, v.quando
  from f, (values
    ('aaaaaaaa-0000-0000-0000-000000000001'::uuid, 'desmatamento'::tipo_dano,
     'Supressão de vegetação nativa com solo exposto e vestígio de esteira.',
     18.9862, -46.892620, -2.981648, 'Fazenda Santa Terezinha', '2026-06-10T12:14:00Z'::timestamptz),
    ('aaaaaaaa-0000-0000-0000-000000000002'::uuid, 'desmatamento'::tipo_dano,
     'Derrubada recente fora de alerta.', 4.1300, -46.894000, -2.983000, null, '2026-06-10T14:02:00Z'::timestamptz),
    ('aaaaaaaa-0000-0000-0000-000000000003'::uuid, 'exploracao_madeireira'::tipo_dano,
     'Pátio com madeira serrada sem documentação apresentada.', 0, -46.900000, -2.990000, null, '2026-06-10T17:50:00Z'::timestamptz)
  ) as v(oc, dano, "desc", area, lon, lat, endereco, quando)
on conflict do nothing;

-- O autuado, digitado em campo. O CPF é inválido de propósito.
with f as (select p.id from perfil p join auth.users u on u.id = p.id and u.email = 'local@iara.teste')
insert into autuado (id, tenant_id, ocorrencia_id, autor_id, nome, cpf_cnpj, logradouro, municipio,
                     criado_em_dispositivo, atualizado_em_dispositivo)
select gen_random_uuid(), '11111111-1111-1111-1111-111111111111',
       'aaaaaaaa-0000-0000-0000-000000000001', f.id,
       'Antônio Ferreira da Silva', '123.456.789-00', 'Travessão da 27', 'Paragominas',
       '2026-06-10T12:30:00Z', '2026-06-10T12:30:00Z'
  from f on conflict do nothing;

-- Registros: dois documentos fotografados, dois áudios e fotos. Os caminhos
-- apontam para objetos que não existem no bucket local, e isso é de propósito:
-- no modo simulado a função não baixa arquivo nenhum.
with f as (select p.id from perfil p join auth.users u on u.id = p.id and u.email = 'local@iara.teste')
insert into registro (id, tenant_id, ocorrencia_id, autor_id, tipo, caminho_armazenamento, mime,
                      tipo_documento, numero_documento, pagina, capturado_em, geom,
                      origem_coordenada, criado_em_dispositivo, atualizado_em_dispositivo)
select v.id, '11111111-1111-1111-1111-111111111111', v.oc, f.id, v.tipo, v.caminho, v.mime,
       v.tipodoc, v.numero, v.pagina, v.quando,
       case when v.lon is null then null else st_setsrid(st_makepoint(v.lon, v.lat), 4326) end,
       case when v.lon is null then 'ausente' else 'camera' end, v.quando, v.quando
  from f, (values
    ('bbbbbbbb-0000-0000-0000-000000000001'::uuid, 'aaaaaaaa-0000-0000-0000-000000000001'::uuid,
     'documento', '11111111-1111-1111-1111-111111111111/auto-p1.jpg', 'image/jpeg',
     'auto_infracao'::tipo_documento, '00134', 1, '2026-06-10T13:00:00Z'::timestamptz, -46.892620, -2.981648),
    ('bbbbbbbb-0000-0000-0000-000000000002'::uuid, 'aaaaaaaa-0000-0000-0000-000000000003'::uuid,
     'documento', '11111111-1111-1111-1111-111111111111/embargo.jpg', 'image/jpeg',
     'termo_embargo'::tipo_documento, '00184', 1, '2026-06-10T18:10:00Z'::timestamptz, -46.900000, -2.990000),
    ('bbbbbbbb-0000-0000-0000-000000000003'::uuid, 'aaaaaaaa-0000-0000-0000-000000000001'::uuid,
     'audio', '11111111-1111-1111-1111-111111111111/a1.m4a', 'audio/mp4',
     null::tipo_documento, null, null::integer, '2026-06-10T12:20:00Z'::timestamptz, null, null),
    ('bbbbbbbb-0000-0000-0000-000000000004'::uuid, 'aaaaaaaa-0000-0000-0000-000000000002'::uuid,
     'audio', '11111111-1111-1111-1111-111111111111/a2.m4a', 'audio/mp4',
     null::tipo_documento, null, null::integer, '2026-06-10T14:10:00Z'::timestamptz, null, null),
    ('bbbbbbbb-0000-0000-0000-000000000005'::uuid, 'aaaaaaaa-0000-0000-0000-000000000001'::uuid,
     'foto', '11111111-1111-1111-1111-111111111111/f1.jpg', 'image/jpeg',
     null::tipo_documento, null, null::integer, '2026-06-10T12:16:00Z'::timestamptz, -46.892620, -2.981648)
  ) as v(id, oc, tipo, caminho, mime, tipodoc, numero, pagina, quando, lon, lat)
on conflict (id) do nothing;

commit;
