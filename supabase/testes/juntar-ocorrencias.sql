-- Ensaio da 0127 (juntar ocorrências) no banco LOCAL. Roda numa transação e
-- desfaz tudo no fim: nada fica gravado.
--
--   PGPASSWORD=postgres psql -h 127.0.0.1 -p 54322 -U postgres -d postgres \
--     -v ON_ERROR_STOP=1 -f supabase/testes/juntar-ocorrencias.sql
--
-- Cada `ok:` impresso é uma afirmação que passou; a primeira que falha
-- interrompe com a mensagem. Fiscais e coordenação são inventados e vivem só
-- dentro da transação.

begin;

create function pg_temp.como(u uuid) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', u, 'role', 'authenticated')::text, true)
$$;

create function pg_temp.mut(ent text, eid uuid, dados jsonb, ts timestamptz) returns jsonb
language sql as $$
  select jsonb_build_array(jsonb_build_object(
    'id', gen_random_uuid(), 'entidade', ent, 'entidade_id', eid,
    'dados', dados, 'atualizado_em', ts))
$$;

create function pg_temp.res(r jsonb) returns text language sql as $$
  select r -> 'resultados' -> 0 ->> 'resultado'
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
insert into tenant (id, nome, slug, cod_municipio_ibge, uf)
values ('11111111-1111-1111-1111-111111111111', 'SEMMA Paragominas', 'paragominas', '1505502', 'PA')
on conflict (id) do nothing;

insert into auth.users (id, instance_id, aud, role, email) values
  ('aaaaaaaa-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'a@ensaio.teste'),
  ('bbbbbbbb-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'b@ensaio.teste'),
  ('cccccccc-0000-0000-0000-00000000000c', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'c@ensaio.teste');
insert into perfil (id, tenant_id, nome, papel) values
  ('aaaaaaaa-0000-0000-0000-00000000000a', '11111111-1111-1111-1111-111111111111', 'Fiscal A', 'fiscal'),
  ('bbbbbbbb-0000-0000-0000-00000000000b', '11111111-1111-1111-1111-111111111111', 'Fiscal B', 'fiscal'),
  ('cccccccc-0000-0000-0000-00000000000c', '11111111-1111-1111-1111-111111111111', 'Coordenação C', 'coordenador');
insert into perfil_tenant (perfil_id, tenant_id)
select id, tenant_id from perfil where id in (
  'aaaaaaaa-0000-0000-0000-00000000000a', 'bbbbbbbb-0000-0000-0000-00000000000b',
  'cccccccc-0000-0000-0000-00000000000c')
on conflict do nothing;

-- ids fixos: OA e OB (ocorrências), CA e CB (fichas), RA1, RB1, RB2 (registros)
\set A  '''aaaaaaaa-0000-0000-0000-00000000000a'''
\set B  '''bbbbbbbb-0000-0000-0000-00000000000b'''
\set C  '''cccccccc-0000-0000-0000-00000000000c'''
\set OA '''0a000000-0000-0000-0000-000000000001'''
\set OB '''0b000000-0000-0000-0000-000000000001'''
\set CA '''ca000000-0000-0000-0000-000000000001'''
\set CB '''cb000000-0000-0000-0000-000000000001'''
\set RA1 '''1a000000-0000-0000-0000-000000000001'''
\set RB1 '''1b000000-0000-0000-0000-000000000001'''
\set RB2 '''1b000000-0000-0000-0000-000000000002'''

-- ------------------------------------------- campo: cada fiscal abre a sua
select pg_temp.como(:A);
select pg_temp.ok(pg_temp.res(aplicar_mutacoes(pg_temp.mut('ocorrencia', :OA,
  jsonb_build_object('titulo', 'Ocorrência A', 'criado_em', now() - interval '2 hours'),
  now() - interval '2 hours'))) = 'aplicada', 'A cria a ocorrência dela');
select aplicar_mutacoes(pg_temp.mut('constatacao', :CA, jsonb_build_object(
  'ocorrencia_id', :OA, 'tipo_dano', 'desmatamento', 'area_estimada_ha', 2, 'descricao', 'nota A',
  'lat', -3.0, 'lon', -47.35, 'criado_em', now() - interval '2 hours'), now() - interval '2 hours'));
select aplicar_mutacoes(pg_temp.mut('registro', :RA1, jsonb_build_object(
  'ocorrencia_id', :OA, 'tipo', 'nota', 'texto', 'foto A', 'capturado_em', now() - interval '2 hours',
  'lat', -3.0, 'lon', -47.35), now() - interval '2 hours'));

select pg_temp.como(:B);
select aplicar_mutacoes(pg_temp.mut('ocorrencia', :OB, jsonb_build_object(
  'titulo', 'Ocorrência B', 'cod_imovel', 'PA-1505502-CARB',
  'criado_em', now() - interval '1 hour'), now() - interval '1 hour'));
select aplicar_mutacoes(pg_temp.mut('constatacao', :CB, jsonb_build_object(
  'ocorrencia_id', :OB, 'tipo_dano', 'outro', 'campos_extras', jsonb_build_object('tipo_outro', 'Garimpo'),
  'area_estimada_ha', 5, 'descricao', 'nota B',
  'lat', -3.0007, 'lon', -47.35, 'criado_em', now() - interval '1 hour'), now() - interval '1 hour'));
select pg_temp.ok(pg_temp.res(aplicar_mutacoes(pg_temp.mut('registro', :RB1, jsonb_build_object(
  'ocorrencia_id', :OB, 'tipo', 'nota', 'texto', 'foto B', 'capturado_em', now() - interval '1 hour',
  'lat', -3.0007, 'lon', -47.35), now() - interval '1 hour'))) = 'aplicada', 'B registra na dela');

-- ------------------------------------------------ aviso no aparelho (com sinal)
select pg_temp.como(:B);
select pg_temp.ok((select count(*) = 1 and min(autor_nome) = 'Fiscal A' and min(distancia_m) < 10
                     from ocorrencias_abertas_perto(-3.0, -47.35) where id in (:OA, :OB)),
  'B, no ponto da A, vê a ocorrência da A');
select pg_temp.ok((select count(*) = 0 from ocorrencias_abertas_perto(-3.0, -47.35, 300, 1) where id in (:OA, :OB)),
  'janela de 1 hora: a da A (2 h atrás) não aparece');
select pg_temp.ok((select count(*) = 0 from ocorrencias_abertas_perto(-3.05, -47.35) where id in (:OA, :OB)),
  'a 5 km, nada');
select pg_temp.como(:A);
select pg_temp.ok((select count(*) = 1 and min(autor_nome) = 'Fiscal B'
                     from ocorrencias_abertas_perto(-3.0, -47.35) where id in (:OA, :OB)),
  'A não vê a própria, vê a da B (78 m)');

-- ---------------------------------------------- sugestões e permissão de juntar
select pg_temp.como(:A);
select pg_temp.ok((select count(*) = 0 from sugestoes_de_juncao()), 'fiscal não recebe sugestão');
select pg_temp.falha(format('select juntar_ocorrencias(%L, array[%L]::uuid[])', :OA, :OB),
  'so a coordenacao', 'fiscal não junta');

select pg_temp.como(:C);
select pg_temp.ok((select count(*) = 1 and bool_and('perto' = any (motivos))
                     from sugestoes_de_juncao() s
                    where (s.a, s.b) in ((:OA::uuid, :OB::uuid), (:OB::uuid, :OA::uuid))),
  'coordenação recebe o par A+B (mesmo dia, 78 m)');
select pg_temp.falha(format('select juntar_ocorrencias(%L, array[%L]::uuid[])', :OA, :OA),
  'principal nao entra', 'principal não pode estar nas outras');
select pg_temp.falha(format('select juntar_ocorrencias(%L, array[%L]::uuid[], %L)', :OA, :OB,
  jsonb_build_object('tipo', gen_random_uuid())), 'precisa vir de uma', 'valor de cabeçalho de fora');

-- ------------------------------------------------------------------- juntar
select pg_temp.ok(juntar_ocorrencias(:OA, array[:OB]::uuid[],
  jsonb_build_object('tipo', :OB, 'car', :OB)) is not null, 'coordenação junta B em A');

select pg_temp.ok((select ocorrencia_id = :OA::uuid and ocorrencia_origem_id = :OB::uuid
                     from registro where id = :RB1), 'a prova da B mudou para A, com origem');
select pg_temp.ok((select ocorrencia_origem_id is null from registro where id = :RA1),
  'a prova da A segue sem origem');
select pg_temp.ok((select incorporada_a = :OA::uuid and incorporada_por = :C::uuid
                     from ocorrencia where id = :OB), 'B marcada como juntada a A');
select pg_temp.ok((select tipo_dano = 'outro' and campos_extras ->> 'tipo_outro' = 'Garimpo'
                          and area_estimada_ha = 2 and descricao = 'nota A'
                     from constatacao where id = :CA), 'cabeçalho: tipo da B, área e nota da A');
select pg_temp.ok((select cod_imovel = 'PA-1505502-CARB' from ocorrencia where id = :OA),
  'cabeçalho: CAR da B');
select pg_temp.ok((select count(*) = 1 from auditoria
                    where entidade_id = :OA and detalhe ->> 'operacao' = 'juncao'), 'junção auditada');
select pg_temp.falha(format('select juntar_ocorrencias(%L, array[%L]::uuid[])', :OB, :OA),
  'principal ja foi juntada', 'a juntada não vira principal');

-- -------------------------------------------- o aparelho da B não sabe da junção
select pg_temp.como(:B);
select pg_temp.ok(pg_temp.res(aplicar_mutacoes(pg_temp.mut('registro', :RB2, jsonb_build_object(
  'ocorrencia_id', :OB, 'tipo', 'nota', 'texto', 'foto B depois', 'capturado_em', now(),
  'lat', -3.0007, 'lon', -47.35), now() + interval '1 minute'))) = 'aplicada',
  'B manda prova nova para a dela');
select pg_temp.ok((select ocorrencia_id = :OA::uuid and ocorrencia_origem_id = :OB::uuid
                     from registro where id = :RB2), 'prova nova da B cai em A, com origem');
select pg_temp.ok(pg_temp.res(aplicar_mutacoes(pg_temp.mut('registro', :RB1, jsonb_build_object(
  'ocorrencia_id', :OB, 'tipo', 'nota', 'texto', 'foto B corrigida', 'capturado_em', now() - interval '1 hour',
  'lat', -3.0007, 'lon', -47.35), now() + interval '2 minutes'))) = 'aplicada',
  'B corrige a própria prova');
select pg_temp.ok((select texto = 'foto B corrigida' and ocorrencia_id = :OA::uuid
                     from registro where id = :RB1), 'correção vale e a prova continua em A');

select pg_temp.ok(pg_temp.res(aplicar_mutacoes(pg_temp.mut('constatacao', :CB, jsonb_build_object(
  'ocorrencia_id', :OB, 'tipo_dano', 'mineracao', 'criado_em', now()), now() + interval '2 minutes')))
  = 'conflito_descartada', 'B não edita a ficha da juntada (sumiria calada)');
select pg_temp.ok((select count(*) = 1 from auditoria_conflito where entidade_id = :CB
                    and motivo = 'cabecalho de ocorrencia juntada'), 'a edição da B fica em auditoria_conflito');
select pg_temp.ok(pg_temp.res(aplicar_mutacoes(pg_temp.mut('ocorrencia', :OB, jsonb_build_object(
  'titulo', 'Ocorrência B', 'cod_imovel', 'TROCADO', 'criado_em', now()), now() + interval '2 minutes')))
  = 'aplicada', 'B ainda mexe no status da dela');
select pg_temp.ok((select cod_imovel is distinct from 'TROCADO' from ocorrencia where id = :OB),
  'mas o CAR da juntada não muda');

-- B tenta mexer no que é da A (o aparelho com a ocorrência da A em cache faria isso)
select pg_temp.ok(pg_temp.res(aplicar_mutacoes(pg_temp.mut('constatacao', :CA, jsonb_build_object(
  'ocorrencia_id', :OA, 'tipo_dano', 'queimada', 'criado_em', now()), now() + interval '3 minutes')))
  = 'conflito_descartada', 'B não reescreve a ficha da A');
select pg_temp.ok(pg_temp.res(aplicar_mutacoes(pg_temp.mut('ocorrencia', :OA, jsonb_build_object(
  'titulo', 'sequestrada', 'criado_em', now()), now() + interval '3 minutes')))
  = 'conflito_descartada', 'B não reescreve a ocorrência da A');
select pg_temp.ok(pg_temp.res(aplicar_mutacoes(pg_temp.mut('registro', :RA1, jsonb_build_object(
  'ocorrencia_id', :OA, 'tipo', 'nota', 'texto', 'apagado', 'capturado_em', now()), now() + interval '3 minutes')))
  = 'conflito_descartada', 'B não reescreve a prova da A');
select pg_temp.ok(pg_temp.res(aplicar_mutacoes(pg_temp.mut('registro', '1b000000-0000-0000-0000-000000000003',
  jsonb_build_object('ocorrencia_id', :OA, 'tipo', 'nota', 'texto', 'B registra na da A',
  'capturado_em', now()), now() + interval '3 minutes'))) = 'aplicada',
  'B registra prova na ocorrência da A (aviso de ocorrência perto)');
select pg_temp.ok(pg_temp.res(aplicar_mutacoes(pg_temp.mut('constatacao', gen_random_uuid(), jsonb_build_object(
  'ocorrencia_id', :OA, 'tipo_dano', 'queimada', 'criado_em', now()), now() + interval '3 minutes')))
  = 'conflito_descartada', 'B não cria ficha na ocorrência da A');
select pg_temp.ok((select count(*) = 3 from auditoria_conflito where motivo = 'linha de outro autor'
                    and entidade_id in (:CA, :OA, :RA1)), 'as três recusas ficam em auditoria_conflito');

-- --------------------------------- a A não troca mais o cabeçalho da juntada
select pg_temp.como(:A);
select pg_temp.ok(pg_temp.res(aplicar_mutacoes(pg_temp.mut('constatacao', :CA, jsonb_build_object(
  'ocorrencia_id', :OA, 'tipo_dano', 'desmatamento', 'criado_em', now()), now() + interval '4 minutes')))
  = 'conflito_descartada', 'A não troca a ficha de ocorrência juntada');
select pg_temp.ok(pg_temp.res(aplicar_mutacoes(pg_temp.mut('ocorrencia', :OA, jsonb_build_object(
  'titulo', 'Ocorrência A', 'status', 'concluida', 'cod_imovel', 'OUTRO-CAR',
  'criado_em', now()), now() + interval '4 minutes'))) = 'aplicada', 'A conclui a dela');
select pg_temp.ok((select status = 'concluida' and cod_imovel = 'PA-1505502-CARB'
                     from ocorrencia where id = :OA), 'status muda, CAR escolhido fica');

-- ------------------------------------------------------------------- apagar
select pg_temp.falha(format('select apagar_entidade(%L, %L)', 'ocorrencia', :OA),
  'registros de outro fiscal', 'A não apaga a ocorrência com prova da B');
select pg_temp.falha(format('select apagar_entidade(%L, %L)', 'registro', :RB1),
  'quem registrou', 'A não apaga prova da B');
select pg_temp.como(:B);
select pg_temp.falha(format('select apagar_entidade(%L, %L)', 'ocorrencia', :OB),
  'juntada a outra', 'B não apaga a ocorrência juntada');

select pg_temp.como(:C);
select pg_temp.falha(format('select apagar_entidade(%L, %L)', 'ocorrencia', :OA),
  'desfaça a junção', 'nem a coordenação apaga a principal com junção de pé');
select pg_temp.falha(format('select apagar_entidade(%L, %L)', 'ocorrencia', :OB),
  'desfaça a junção', 'nem a juntada');

-- ------------------------------------------------------------------- desfazer
select pg_temp.como(:A);
select pg_temp.falha(format('select desfazer_juncao(%L)', :OA), 'so a coordenacao', 'fiscal não desfaz');
select pg_temp.como(:C);
select pg_temp.ok(desfazer_juncao(:OA) is not null, 'coordenação desfaz');
select pg_temp.ok((select bool_and(ocorrencia_id = :OB::uuid and ocorrencia_origem_id is null)
                     from registro where id in (:RB1, :RB2)), 'as duas provas da B voltam para B');
select pg_temp.ok((select ocorrencia_id = :OA::uuid from registro where id = :RA1), 'a da A fica');
select pg_temp.ok((select incorporada_a is null from ocorrencia where id = :OB), 'B volta a ser solta');
select pg_temp.ok((select tipo_dano = 'desmatamento' and campos_extras -> 'tipo_outro' is null
                          and area_estimada_ha = 2 and descricao = 'nota A'
                     from constatacao where id = :CA), 'ficha da A volta ao tipo dela');
select pg_temp.ok((select cod_imovel is null and status = 'aberta' from ocorrencia where id = :OA),
  'CAR e status da A voltam ao que eram');
select pg_temp.falha(format('select desfazer_juncao(%L)', :OA), 'nao ha juncao', 'desfazer duas vezes não dá');

-- --------------------------------- principal sem ficha: a junção cria e desfaz apaga
select pg_temp.como(:A);
select aplicar_mutacoes(pg_temp.mut('ocorrencia', '0a000000-0000-0000-0000-000000000002',
  jsonb_build_object('titulo', 'sem ficha', 'criado_em', now()), now()));
select pg_temp.como(:C);
select juntar_ocorrencias('0a000000-0000-0000-0000-000000000002', array[:OB]::uuid[],
  jsonb_build_object('nota', :OB));
select pg_temp.ok((select descricao = 'nota B' from constatacao
                    where ocorrencia_id = '0a000000-0000-0000-0000-000000000002'), 'ficha criada com a nota da B');
select desfazer_juncao('0a000000-0000-0000-0000-000000000002');
select pg_temp.ok((select count(*) = 0 from constatacao
                    where ocorrencia_id = '0a000000-0000-0000-0000-000000000002'), 'desfazer apaga a ficha criada');

-- ------------------------------------------- nota: todas, como notas separadas
select juntar_ocorrencias(:OA, array[:OB]::uuid[], jsonb_build_object('nota', 'todas'));
select pg_temp.ok((select descricao = 'nota A' from constatacao where id = :CA),
                  'nota "todas": a ficha da principal fica só com a nota dela');
select pg_temp.ok((select count(*) = 1 from registro r join constatacao c on c.id = :CB
                    where r.ocorrencia_id = :OA and r.tipo = 'nota' and r.texto = 'nota B'
                      and r.ocorrencia_origem_id = :OB and r.autor_id = :B
                      and r.capturado_em = c.criado_em_dispositivo),
                  'a nota da B vira registro de nota na A, com a hora em que foi escrita');
select pg_temp.ok((select count(*) = 0 from registro r where r.ocorrencia_id = :OA
                    and r.texto like '%Fiscal%'), 'nenhum nome de fiscal no texto das notas');
select pg_temp.ok((select descricao = 'nota B' from constatacao where id = :CB),
                  'a ficha da B continua com a nota original');
select pg_temp.ok((select count(*) > 0 and bool_and(autor = 'Fiscal A')
                     from registros_para_pacote_ocorrencia(:OA)),
                  'pacote de evidências da juntada mostra um nome só, o de quem assina');
select desfazer_juncao(:OA);
select pg_temp.ok((select descricao = 'nota A' from constatacao where id = :CA), 'desfazer mantém a nota da A');
select pg_temp.ok((select count(*) = 0 from registro where texto = 'nota B'),
                  'desfazer apaga a nota criada, sem levar cópia para a B');
select pg_temp.falha(format('select juntar_ocorrencias(%L, array[%L]::uuid[], %L)', :OA, :OB,
  jsonb_build_object('tipo', 'todas')), 'invalid input syntax', '"todas" só vale para a nota');

-- ------------------------------------------------------------------- grants
select pg_temp.ok(not has_function_privilege('anon', 'juntar_ocorrencias(uuid, uuid[], jsonb)', 'execute')
  and not has_function_privilege('anon', 'desfazer_juncao(uuid)', 'execute')
  and not has_function_privilege('anon', 'sugestoes_de_juncao(integer, integer)', 'execute')
  and not has_function_privilege('anon', 'ocorrencias_abertas_perto(double precision, double precision, integer, integer)', 'execute')
  and not has_function_privilege('authenticated', 'interno.ponto_da_ocorrencia(uuid)', 'execute'),
  'anon não executa nada novo; ponto_da_ocorrencia é interno');

rollback;
