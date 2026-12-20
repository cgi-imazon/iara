-- Ensaio da 0128 (senha provisória e conta desativada não veem nada) e da 0129
-- (cada conta no seu município, Telemetria sem nome) no banco LOCAL. Roda numa
-- transação e desfaz tudo no fim: nada fica gravado.
--
--   PGPASSWORD=postgres psql -h 127.0.0.1 -p 54322 -U postgres -d postgres \
--     -v ON_ERROR_STOP=1 -f supabase/testes/contas-e-isolamento.sql
--
-- Cada `ok:` impresso é uma afirmação que passou; a primeira que falha
-- interrompe com a mensagem. Pessoas e órgãos são inventados.

begin;

-- Sessão de quem: o `sub` e, se pedido, a marca de senha provisória, como o
-- Auth põe no token.
create function pg_temp.como(u uuid, provisoria boolean default false, email text default null)
returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object(
    'sub', u, 'role', 'authenticated', 'email', email,
    'app_metadata', json_build_object('senha_provisoria', provisoria))::text, true)
$$;

create function pg_temp.ok(cond boolean, msg text) returns void language plpgsql as $$
begin
  if cond is not true then raise exception 'FALHOU: %', msg; end if;
  raise notice 'ok: %', msg;
end $$;

create function pg_temp.falha(sql text, trecho text, msg text) returns void language plpgsql as $$
begin
  execute sql;
  raise exception 'FALHOU (não deu erro): %', msg;
exception when others then
  if sqlerrm like 'FALHOU%' then raise; end if;
  if position(trecho in sqlerrm) = 0 then
    raise exception 'FALHOU: % (erro inesperado: %)', msg, sqlerrm;
  end if;
  raise notice 'ok: %', msg;
end $$;

-- ------------------------------------------------------------- personagens
-- Duas secretarias (X e Y) e um órgão de teste (T). F é fiscal de X; S é a
-- equipe da Iara, com casa em T.
insert into tenant (id, nome, slug, cod_municipio_ibge, uf, de_teste) values
  ('e1000000-0000-0000-0000-000000000001', 'SEMMA Ensaio X', 'ensaio-x', '0000001', 'PA', false),
  ('e2000000-0000-0000-0000-000000000002', 'SEMMA Ensaio Y', 'ensaio-y', '0000002', 'PA', false),
  ('e3000000-0000-0000-0000-000000000003', 'Ensaio Teste', 'ensaio-teste', '0000003', 'PA', true);

insert into auth.users (id, instance_id, aud, role, email) values
  ('f0000000-0000-0000-0000-00000000000f', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'f@ensaio.teste'),
  ('50000000-0000-0000-0000-000000000005', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 's@ensaio.teste');
-- O gatilho da casa cria o `perfil_tenant` de cada um.
insert into perfil (id, tenant_id, nome, papel) values
  ('f0000000-0000-0000-0000-00000000000f', 'e1000000-0000-0000-0000-000000000001', 'Fiscal Fulano', 'fiscal'),
  ('50000000-0000-0000-0000-000000000005', 'e3000000-0000-0000-0000-000000000003', 'Suporte Sicrano', 'coordenador');

\set F '''f0000000-0000-0000-0000-00000000000f'''
\set S '''50000000-0000-0000-0000-000000000005'''
\set X '''e1000000-0000-0000-0000-000000000001'''
\set Y '''e2000000-0000-0000-0000-000000000002'''
\set T '''e3000000-0000-0000-0000-000000000003'''

-- Uso no app do fiscal, para a Telemetria.
insert into evento_uso (id, tenant_id, usuario_id, evento, criado_em)
values (gen_random_uuid(), :X, :F, 'ocorrencia_criada', now()),
       (gen_random_uuid(), :X, :F, 'download_recorte', now());

-- ------------------------------------------------------ 0128: quem não entra
set local role authenticated;

select pg_temp.como(:F);
select pg_temp.ok(meu_tenant() = :X, 'fiscal ativo, sem marca: vê o próprio órgão');
select pg_temp.ok((select count(*) from tenant) = 1, 'e só ele');

select pg_temp.como(:F, true);
select pg_temp.ok(meu_tenant() is null, 'com senha provisória, nenhum órgão');
select pg_temp.ok((select count(*) from tenant) = 0, 'com senha provisória, não lê órgão nenhum');
select pg_temp.ok((select count(*) from perfil where id = :F) = 1, 'com senha provisória, lê o próprio perfil');

reset role;
update perfil set ativo = false where id = :F;
set local role authenticated;
select pg_temp.como(:F);
select pg_temp.ok(meu_tenant() is null, 'desativado, nenhum órgão, com o token que já tinha');
select pg_temp.ok((select count(*) from tenant) = 0, 'desativado, não lê órgão nenhum');
select pg_temp.ok((select not ativo from perfil where id = :F), 'desativado, lê o próprio perfil e vê que está desativado');

reset role;
update perfil set ativo = true where id = :F;
set local role authenticated;
select pg_temp.como(:F);
select pg_temp.ok(meu_tenant() = :X, 'reativado, volta a ver na hora');

-- ---------------------------------------------- 0129: cada conta no seu município
reset role;
select pg_temp.falha(format('insert into perfil_tenant (perfil_id, tenant_id) values (%L, %L)', :F, :Y),
  'só é visto por quem tem ele como casa', 'fiscal de X não ganha acesso à secretaria Y');
select pg_temp.falha(format('insert into perfil_tenant (perfil_id, tenant_id) values (%L, %L)', :S, :X),
  'só é visto por quem tem ele como casa', 'equipe da Iara não ganha acesso a secretaria');
insert into perfil_tenant (perfil_id, tenant_id) values (:F, :T);
select pg_temp.ok(true, 'órgão de teste pode ser acrescentado a qualquer conta');
select pg_temp.falha(format('update perfil_tenant set tenant_id = %L where perfil_id = %L and tenant_id = %L', :Y, :F, :T),
  'só é visto por quem tem ele como casa', 'nem trocando o acesso de teste por uma secretaria');
select pg_temp.falha(format('update perfil set tenant_id = %L where id = %L', :Y, :F),
  'tire antes o acesso', 'mudar a casa não deixa a secretaria antiga à vista');
delete from perfil_tenant where perfil_id = :F and tenant_id = :X;
update perfil set tenant_id = :Y where id = :F;
select pg_temp.ok(true, 'mudar a casa depois de tirar o acesso antigo passa');
delete from perfil_tenant where perfil_id = :F and tenant_id = :T;
update perfil set tenant_id = :X where id = :F;
insert into perfil_tenant (perfil_id, tenant_id) values (:F, :X);

set local role authenticated;
select pg_temp.como(:S);
select pg_temp.ok((select count(*) from meus_tenants()) = 1, 'equipe da Iara só vê o órgão de teste');
select pg_temp.ok(not ia_liberada(), 'com um órgão só, sem escolha de IA');
reset role;
insert into tenant (id, nome, slug, cod_municipio_ibge, uf, de_teste)
values ('e4000000-0000-0000-0000-000000000004', 'Ensaio Teste 2', 'ensaio-teste-2', '0000004', 'PA', true);
insert into perfil_tenant (perfil_id, tenant_id) values (:S, 'e4000000-0000-0000-0000-000000000004');
set local role authenticated;
select pg_temp.como(:S);
select pg_temp.ok(ia_liberada(), 'com dois órgãos de teste, a escolha de IA continua');

-- ------------------------------------------------------ Telemetria sem nome
reset role;
insert into interno.acesso_telemetria (perfil_id) values (:S);
set local role authenticated;
select pg_temp.como(:S);
select pg_temp.ok(telemetria_liberada(), 'quem está em interno.acesso_telemetria vê a Telemetria');
select pg_temp.ok(
  (select bool_and(a ->> 'nome' = 'Ensaio X ' || left(md5(:F::text), 4))
     from jsonb_array_elements(telemetria_atividade(14)) a
    where a ->> 'nome' like 'Ensaio X%'),
  'atividade: o fiscal de outro órgão aparece como órgão e quatro letras, sem nome');
select pg_temp.ok(
  (select count(*) = 1 from jsonb_array_elements(telemetria_atividade(14)) a where a ->> 'nome' like 'Ensaio X%'),
  'atividade: e aparece, mesmo sendo de outro órgão');
select pg_temp.ok(
  not exists (select 1 from jsonb_array_elements(telemetria_download_por_usuario(30)) a
               where a ->> 'nome' like '%Fulano%'),
  'downloads: sem nome de pessoa');
select pg_temp.como(:F);
select pg_temp.falha('select telemetria_atividade(14)', 'telemetria restrita', 'fora da tabela, a Telemetria recusa');

-- ------------------------------------------- 0134: domínio restrito
reset role;
insert into interno.dominio_restrito (dominio, tenant_id) values ('restrito.teste', :X);
select pg_temp.como(:F, false, 'Fulano@Restrito.Teste');
select pg_temp.ok(interno.dominio_restrito_da_sessao() = :X, 'domínio restrito, sem caixa: devolve o órgão dele');
select pg_temp.como(:F);
select pg_temp.ok(interno.dominio_restrito_da_sessao() is null, 'domínio fora da tabela: sem restrição');
insert into ocorrencia (id, tenant_id, autor_id, titulo, status, criado_em_dispositivo, atualizado_em_dispositivo)
values ('0c000000-0000-0000-0000-000000000009', :X, :F, 'Ensaio portão', 'aberta', now(), now());
insert into registro (id, ocorrencia_id, tenant_id, autor_id, tipo, capturado_em)
values ('0d000000-0000-0000-0000-000000000001', '0c000000-0000-0000-0000-000000000009', :X, :F, 'nota', now());
-- O sync do app amarra a mídia com UPDATE direto, como authenticated: o gatilho
-- do portão roda com esse papel, que não enxerga o schema interno.
set local role authenticated;
select pg_temp.como(:F);
update registro set status_midia = status_midia where id = '0d000000-0000-0000-0000-000000000001';
select pg_temp.ok(true, 'portão: conta comum amarra a mídia (UPDATE direto como authenticated)');
select pg_temp.como(:F, false, 'fulano@restrito.teste');
update registro set status_midia = status_midia where id = '0d000000-0000-0000-0000-000000000001';
select pg_temp.ok(true, 'portão: domínio restrito no órgão dele também amarra');
reset role;
update interno.dominio_restrito set tenant_id = :Y where dominio = 'restrito.teste';
set local role authenticated;
select pg_temp.como(:F, false, 'fulano@restrito.teste');
select pg_temp.falha('update registro set status_midia = status_midia where id = ''0d000000-0000-0000-0000-000000000001''',
  'registram apenas', 'portão: domínio restrito fora do órgão dele não amarra (UPDATE direto)');
reset role;
update interno.dominio_restrito set tenant_id = :X where dominio = 'restrito.teste';
reset role;
delete from registro where id = '0d000000-0000-0000-0000-000000000001';
delete from ocorrencia where id = '0c000000-0000-0000-0000-000000000009';
set local role authenticated;
select pg_temp.como(:F, false, 'fulano@restrito.teste');
select pg_temp.falha('select apagar_entidade(''ocorrencia'', gen_random_uuid())', 'domínio restrito', 'domínio restrito não apaga registro de campo');

-- ------------------------------------------- 0130: remover quem nunca registrou
reset role;
select pg_temp.ok(not conta_tem_registro(:F), 'fiscal só com telemetria de uso: sem registro');
insert into auditoria (tenant_id, autor_id, acao, entidade, entidade_id, detalhe)
values (:X, :F, 'edicao', 'usuario', :F, '{"acao":"definir_senha"}');
select pg_temp.ok(not conta_tem_registro(:F), 'criar a própria senha não conta como registro');
insert into auditoria (tenant_id, autor_id, acao, entidade, entidade_id, detalhe)
values (:X, :S, 'criacao', 'usuario', :F, '{"acao":"criar"}');
select pg_temp.ok(conta_tem_registro(:S), 'quem administrou outra conta tem registro');
delete from auditoria where autor_id = :S and entidade = 'usuario';
insert into ocorrencia (id, tenant_id, autor_id, titulo, status, criado_em_dispositivo, atualizado_em_dispositivo)
values ('0c000000-0000-0000-0000-000000000001', :X, :F, 'Ensaio', 'aberta', now(), now());
select pg_temp.ok(conta_tem_registro(:F), 'com uma ocorrência, tem registro');
select pg_temp.falha(format('select remover_conta_sem_registro(%L)', :F), 'desative a conta', 'quem registrou não se remove');
delete from ocorrencia where id = '0c000000-0000-0000-0000-000000000001';
select remover_conta_sem_registro(:F);
select pg_temp.ok(not exists (select 1 from auth.users where id = :F)
  and not exists (select 1 from perfil where id = :F)
  and not exists (select 1 from perfil_tenant where perfil_id = :F)
  and not exists (select 1 from evento_uso where usuario_id = :F),
  'sem registro, sai do Auth, do perfil, dos acessos e da telemetria');

-- ------------------------------------------- 0131: alerta que sumiu não prende
insert into ocorrencia (id, tenant_id, autor_id, titulo, status, alerta_id, criado_em_dispositivo, atualizado_em_dispositivo)
values ('0c000000-0000-0000-0000-000000000002', :X, :S, 'Ensaio alerta', 'aberta', -424242, now(), now());
select pg_temp.ok((select alerta_id is null from ocorrencia where id = '0c000000-0000-0000-0000-000000000002'),
  'alerta inexistente: a ocorrência grava, sem o vínculo');
select pg_temp.ok(
  (select count(*) = 0 from pg_proc where proname in ('conta_tem_registro', 'remover_conta_sem_registro')
     and (has_function_privilege('authenticated', oid, 'execute') or has_function_privilege('anon', oid, 'execute'))),
  'remover e conferir registro: só a chave de serviço');

-- ------------------------------------------- 0132: o dia da lista é o de Belém
insert into ocorrencia (id, tenant_id, autor_id, titulo, status, criado_em_dispositivo, atualizado_em_dispositivo)
values ('0c000000-0000-0000-0000-000000000003', :X, :S, 'Ensaio 22h30', 'aberta',
        '2026-12-03 22:30:00-03', '2026-12-03 22:30:00-03');
reset role;
-- quem lista é um fiscal de X (S é da equipe da Iara e não vê X)
insert into auth.users (id, instance_id, aud, role, email) values
  ('f1000000-0000-0000-0000-00000000001f', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'f2@ensaio.teste');
insert into perfil (id, tenant_id, nome, papel) values
  ('f1000000-0000-0000-0000-00000000001f', :X, 'Fiscal Dois', 'fiscal');
set local role authenticated;
select pg_temp.como('f1000000-0000-0000-0000-00000000001f');
select pg_temp.ok(
  exists (select 1 from diligencias_do_tenant('2026-12-03', '2026-12-03', null, false, null, false)
           where ocorrencia_id = '0c000000-0000-0000-0000-000000000003'),
  'registrada às 22h30 de Belém, entra no dia 03 (antes caía no dia 04, em UTC)');
select pg_temp.ok(
  not exists (select 1 from diligencias_do_tenant('2026-12-04', '2026-12-04', null, false, null, false)
               where ocorrencia_id = '0c000000-0000-0000-0000-000000000003'),
  'e não aparece no dia 04');

-- ------------------------------------------------------------------- grants
reset role;
select pg_temp.ok(not has_function_privilege('authenticated', 'interno.acesso_so_ao_proprio_municipio()', 'execute')
  and not has_function_privilege('authenticated', 'interno.pessoa_sem_nome(uuid, uuid)', 'execute')
  and not has_function_privilege('anon', 'telemetria_atividade(integer)', 'execute')
  and not has_table_privilege('authenticated', 'interno.perfil_tenant_removido_0129', 'select'),
  'nada novo aberto a anon nem authenticated');

rollback;
