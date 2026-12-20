-- Base do banco da Iara: o esquema inteiro num arquivo só.
--
-- Equivale às migrações 0001 a 0134 do repositório de desenvolvimento,
-- aplicadas em sequência. Gerado por publicar/gerar-base.sh, que confere o
-- resultado contra o banco das migrações (colunas, índices, restrições,
-- políticas de RLS, grants, funções, gatilhos, cron e buckets).
--
-- Migração nova entra num arquivo à parte, com número maior que 0134.
-- Não editar este arquivo à mão: ele é gerado.

-- Objeto nasce só com o dono. Quem pode o quê vem dos GRANT explícitos mais
-- abaixo; o padrão da imagem do Supabase muda de versão para versão e daria a
-- anon e authenticated acesso que a produção não dá. O fim do dump devolve os
-- padrões da produção, que valem para as migrações seguintes.
alter default privileges for role postgres in schema public revoke all on tables from anon, authenticated, service_role;
alter default privileges for role postgres in schema public revoke all on sequences from anon, authenticated, service_role;
alter default privileges for role postgres in schema public revoke all on functions from anon, authenticated, service_role;




SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;


CREATE EXTENSION IF NOT EXISTS "pg_cron" WITH SCHEMA "pg_catalog";






CREATE SCHEMA IF NOT EXISTS "interno";


ALTER SCHEMA "interno" OWNER TO "postgres";








COMMENT ON SCHEMA "public" IS 'standard public schema';



CREATE EXTENSION IF NOT EXISTS "pg_stat_statements" WITH SCHEMA "extensions";






CREATE EXTENSION IF NOT EXISTS "pgcrypto" WITH SCHEMA "extensions";






CREATE EXTENSION IF NOT EXISTS "postgis" WITH SCHEMA "extensions";






CREATE EXTENSION IF NOT EXISTS "pgrouting" WITH SCHEMA "extensions";






CREATE EXTENSION IF NOT EXISTS "supabase_vault" WITH SCHEMA "vault";






CREATE EXTENSION IF NOT EXISTS "uuid-ossp" WITH SCHEMA "extensions";






CREATE TYPE "public"."status_midia" AS ENUM (
    'aguardando',
    'armazenada'
);


ALTER TYPE "public"."status_midia" OWNER TO "postgres";


CREATE TYPE "public"."tipo_dano" AS ENUM (
    'desmatamento',
    'queimada',
    'exploracao_madeireira',
    'mineracao',
    'ocupacao_irregular',
    'outro'
);


ALTER TYPE "public"."tipo_dano" OWNER TO "postgres";


CREATE TYPE "public"."tipo_documento" AS ENUM (
    'auto_infracao',
    'notificacao',
    'termo_embargo',
    'termo_apreensao',
    'outro'
);


ALTER TYPE "public"."tipo_documento" OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "interno"."acesso_so_ao_proprio_municipio"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
begin
  if tg_table_name = 'perfil_tenant' then
    if exists (
      select 1
        from tenant t, perfil p
       where t.id = new.tenant_id
         and p.id = new.perfil_id
         and not t.de_teste
         and p.tenant_id <> new.tenant_id
    ) then
      raise exception 'acesso negado: o órgão % é de uma secretaria e só é visto por quem tem ele como casa (0129)',
        new.tenant_id;
    end if;
  else
    -- Mudar a casa de alguém com acesso a outra secretaria deixaria a antiga à vista.
    if new.tenant_id is distinct from old.tenant_id and exists (
      select 1
        from perfil_tenant pt
        join tenant t on t.id = pt.tenant_id
       where pt.perfil_id = new.id
         and not t.de_teste
         and pt.tenant_id <> new.tenant_id
    ) then
      raise exception 'mudar a casa do perfil %: tire antes o acesso às outras secretarias (0129)', new.id;
    end if;
  end if;
  return new;
end;
$$;


ALTER FUNCTION "interno"."acesso_so_ao_proprio_municipio"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "interno"."alerta_que_sumiu_nao_prende"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
begin
  if new.alerta_id is not null and not exists (select 1 from alerta where id = new.alerta_id) then
    new.alerta_id := null;
  end if;
  return new;
end;
$$;


ALTER FUNCTION "interno"."alerta_que_sumiu_nao_prende"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "interno"."carga_em_andamento"() RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'interno', 'extensions'
    AS $$
  select exists (
    select 1 from interno.carga_etl
     where terminada_em is null
       and iniciada_em > now() - interval '30 minutes'
  );
$$;


ALTER FUNCTION "interno"."carga_em_andamento"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "interno"."dominio_restrito_da_sessao"() RETURNS "uuid"
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  select d.tenant_id from interno.dominio_restrito d
   where d.dominio = lower(split_part(coalesce(auth.jwt() ->> 'email', ''), '@', 2))
$$;


ALTER FUNCTION "interno"."dominio_restrito_da_sessao"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "interno"."pessoa_sem_nome"("p_usuario" "uuid", "p_tenant" "uuid") RETURNS "text"
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  select regexp_replace(coalesce((select nome from tenant where id = p_tenant), 'Sem órgão'), '^SE[A-Z]+ ', '')
         || ' ' || left(md5(p_usuario::text), 4)
$$;


ALTER FUNCTION "interno"."pessoa_sem_nome"("p_usuario" "uuid", "p_tenant" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "interno"."ponto_da_ocorrencia"("p_id" "uuid") RETURNS "extensions"."geometry"
    LANGUAGE "sql" STABLE
    SET "search_path" TO 'public', 'extensions'
    AS $$
  select coalesce(
    (select c.geom from constatacao c
      where c.ocorrencia_id = p_id and c.geom is not null
      order by c.atualizado_em_dispositivo desc limit 1),
    (select st_centroid(st_collect(r.geom)) from registro r
      where r.ocorrencia_id = p_id and r.geom is not null))
$$;


ALTER FUNCTION "interno"."ponto_da_ocorrencia"("p_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "interno"."portao_imazon"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare
  casa uuid := interno.dominio_restrito_da_sessao();
begin
  if casa is not null and new.tenant_id <> casa then
    raise exception 'contas deste domínio registram apenas no órgão indicado para ele';
  end if;
  return new;
end;
$$;


ALTER FUNCTION "interno"."portao_imazon"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "interno"."prova_nao_muda"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    SET "search_path" TO 'public'
    AS $$
begin
  if old.caminho_armazenamento is not null
     and new.caminho_armazenamento is distinct from old.caminho_armazenamento then
    raise exception 'o arquivo de um registro nao muda depois de amarrado';
  end if;
  if old.hash_sha256 is not null
     and new.hash_sha256 is distinct from old.hash_sha256 then
    raise exception 'o hash de um registro nao muda depois de gravado';
  end if;
  return new;
end;
$$;


ALTER FUNCTION "interno"."prova_nao_muda"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."abrir_previsia"("p_cod" "text", "p_ano" integer, "p_classes" "jsonb", "p_classes_provisorias" boolean, "p_fonte" "text", "p_sha256_origem" "text") RETURNS integer
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions'
    AS $$
begin
  -- Células primeiro, num delete só: pela cascata da chave, uma a uma, as
  -- 172 mil de Altamira passavam dos 8 s.
  delete from previsia_alerta where cod_municipio_ibge = p_cod;
  delete from previsia_celula where cod_municipio_ibge = p_cod;
  delete from previsia_carga where cod_municipio_ibge = p_cod;
  insert into previsia_carga (cod_municipio_ibge, ano, classes, classes_provisorias, fonte, sha256_origem, geojson)
  values (p_cod, p_ano, p_classes, p_classes_provisorias, p_fonte, p_sha256_origem,
          '{"type": "FeatureCollection", "features": []}'::jsonb);
  return 0;
end;
$$;


ALTER FUNCTION "public"."abrir_previsia"("p_cod" "text", "p_ano" integer, "p_classes" "jsonb", "p_classes_provisorias" boolean, "p_fonte" "text", "p_sha256_origem" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."alerta_geojson"("p_alerta_id" bigint) RETURNS "jsonb"
    LANGUAGE "sql" STABLE
    SET "search_path" TO 'public', 'extensions'
    AS $$
  select jsonb_build_object(
    'type', 'FeatureCollection',
    'features', jsonb_build_array(
      jsonb_build_object(
        'type', 'Feature',
        'geometry', extensions.st_asgeojson(a.geom)::jsonb,
        'properties', jsonb_build_object(
          'alerta_id', p.alerta_id,
          'score', p.score,
          'classe', p.classe,
          'data_alerta', p.data_alerta,
          'area_ha', round(p.area_ha, 2),
          'motivos', p.motivos
        )
      )
    )
  )
  from alerta_prioritario p
  join alerta a on a.id = p.alerta_id
  where p.alerta_id = p_alerta_id;
$$;


ALTER FUNCTION "public"."alerta_geojson"("p_alerta_id" bigint) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."alertas_geojson"("p_limite" integer DEFAULT 200) RETURNS "jsonb"
    LANGUAGE "sql" STABLE
    SET "search_path" TO 'public', 'extensions'
    AS $$
  select jsonb_build_object(
    'type', 'FeatureCollection',
    'features', coalesce(jsonb_agg(jsonb_build_object(
      'type', 'Feature',
      'id', p.alerta_id,
      'geometry', extensions.st_asgeojson(extensions.st_simplifypreservetopology(a.geom, 0.0001))::jsonb,
      'properties', jsonb_build_object(
        'alerta_id', p.alerta_id,
        'qtd_cruzamentos', p.qtd_cruzamentos,
        'tem_autorizacao_vigente', p.tem_autorizacao_vigente,
        'classe', p.classe,
        'data_alerta', p.data_alerta,
        'area_ha', round(p.area_ha, 2),
        'cod_imovel', p.cod_imovel,
        'tem_embargo', p.tem_embargo,
        'motivos', p.motivos
      )
    )), '[]'::jsonb)
  )
  from (
    select * from alerta_prioritario
    order by data_alerta desc nulls last, area_ha desc nulls last
    limit p_limite
  ) p
  join alerta a on a.id = p.alerta_id;
$$;


ALTER FUNCTION "public"."alertas_geojson"("p_limite" integer) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."alertas_no_recorte"("p_meses" integer DEFAULT 2, "p_teto" integer DEFAULT 2000) RETURNS "jsonb"
    LANGUAGE "sql" STABLE
    SET "search_path" TO 'public', 'extensions'
    AS $$
  with corte as (
    select (select max(data_alerta) from alerta_prioritario) as ate,
           greatest(100, least(coalesce(p_teto, 2000), 5000)) as teto
  ),
  no_recorte as (
    select p.* from alerta_prioritario p, corte
    where p.data_alerta is not null
      and (p_meses is null
           or p.data_alerta >= corte.ate - (greatest(1, p_meses) * interval '1 month'))
  ),
  quantos as (select count(*) as n from no_recorte),
  pagina as (
    select r.* from no_recorte r, corte
    order by r.data_alerta desc nulls last, r.area_ha desc nulls last
    limit (select teto from corte)
  )
  select jsonb_build_object(
    'type', 'FeatureCollection',
    'recorte', jsonb_build_object(
      'desenhados', (select count(*) from pagina),
      'no_recorte', (select n from quantos),
      'truncado', (select n from quantos) > (select count(*) from pagina)
    ),
    'features', coalesce((
      select jsonb_agg(jsonb_build_object(
        'type', 'Feature',
        'id', p.alerta_id,
        'geometry', extensions.st_asgeojson(extensions.st_simplifypreservetopology(a.geom, 0.0001))::jsonb,
        'properties', jsonb_build_object(
          'alerta_id', p.alerta_id,
          'classe', p.classe,
          'data_alerta', p.data_alerta,
          'area_ha', round(p.area_ha, 2)
        )
      ))
      from pagina p join alerta a on a.id = p.alerta_id
    ), '[]'::jsonb)
  );
$$;


ALTER FUNCTION "public"."alertas_no_recorte"("p_meses" integer, "p_teto" integer) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."ancora_do_recorte"() RETURNS TABLE("ate" "date", "alertas_no_municipio" bigint)
    LANGUAGE "sql" STABLE
    SET "search_path" TO 'public', 'extensions'
    AS $$
  select max(data_alerta), count(*) from alerta_prioritario;
$$;


ALTER FUNCTION "public"."ancora_do_recorte"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."apagar_entidade"("p_entidade" "text", "p_id" "uuid") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions'
    AS $_$
declare
  meu_tnt   uuid := meu_tenant();
  detalhe   jsonb;
  caminhos  text[];
  apagadas  integer := 0;
  dono      uuid;
begin
  if interno.dominio_restrito_da_sessao() is not null then
    raise exception 'contas de domínio restrito não apagam registros de campo';
  end if;

  if p_entidade not in ('ocorrencia', 'constatacao', 'registro', 'trilha') then
    raise exception 'entidade desconhecida: %', p_entidade;
  end if;

  if meu_tnt is null then
    raise exception 'usuario sem tenant';
  end if;

  if not sou_coordenador() then
    execute format('select autor_id from %I where id = $1 and tenant_id = $2', p_entidade)
      into dono
      using p_id, meu_tnt;
    if dono is not null and dono is distinct from auth.uid() then
      raise exception 'só quem registrou, ou a coordenação, apaga';
    end if;
    if p_entidade = 'ocorrencia' then
      if exists (select 1 from ocorrencia o where o.id = p_id and o.incorporada_a is not null) then
        raise exception 'esta ocorrência foi juntada a outra pela coordenação; só a coordenação apaga';
      end if;
      if exists (select 1 from registro r where r.ocorrencia_id = p_id and r.autor_id <> auth.uid())
         or exists (select 1 from trilha t where t.ocorrencia_id = p_id and t.autor_id <> auth.uid())
         or exists (select 1 from autuado u where u.ocorrencia_id = p_id and u.autor_id <> auth.uid()) then
        raise exception 'esta ocorrência tem registros de outro fiscal; só a coordenação apaga';
      end if;
    end if;
  end if;

  -- junção de pé não se apaga por baixo, nem pela coordenação: apagar a
  -- principal levaria junto a prova dos outros fiscais, e apagar a que
  -- entrou deixaria o desfazer sem para onde devolver
  if p_entidade = 'ocorrencia' and exists (
       select 1 from interno.juncao_ocorrencia j
        where j.tenant_id = meu_tnt and j.desfeita_em is null
          and (j.principal_id = p_id or p_id = any (j.outras))) then
    raise exception 'esta ocorrência está numa junção; desfaça a junção antes de apagar';
  end if;

  case p_entidade
    when 'ocorrencia' then
      -- o que vai junto por cascade, dito no log antes de sumir
      select jsonb_build_object(
               'titulo', o.titulo,
               'alerta_id', o.alerta_id,
               'registros', (select count(*) from registro r where r.ocorrencia_id = o.id))
        into detalhe
        from ocorrencia o
       where o.id = p_id and o.tenant_id = meu_tnt;

      select array_agg(r.caminho_armazenamento)
        into caminhos
        from registro r
       where r.ocorrencia_id = p_id
         and r.tenant_id = meu_tnt
         and r.caminho_armazenamento is not null;

      delete from ocorrencia where id = p_id and tenant_id = meu_tnt;
      get diagnostics apagadas = row_count;

    when 'registro' then
      select jsonb_build_object(
               'tipo', r.tipo,
               'ocorrencia_id', r.ocorrencia_id,
               'capturado_em', r.capturado_em),
             case when r.caminho_armazenamento is null
                  then null else array[r.caminho_armazenamento] end
        into detalhe, caminhos
        from registro r
       where r.id = p_id and r.tenant_id = meu_tnt;

      delete from registro where id = p_id and tenant_id = meu_tnt;
      get diagnostics apagadas = row_count;

    when 'constatacao' then
      select jsonb_build_object('ocorrencia_id', c.ocorrencia_id, 'tipo_dano', c.tipo_dano)
        into detalhe
        from constatacao c
       where c.id = p_id and c.tenant_id = meu_tnt;

      delete from constatacao where id = p_id and tenant_id = meu_tnt;
      get diagnostics apagadas = row_count;

    else
      select jsonb_build_object('ocorrencia_id', t.ocorrencia_id)
        into detalhe
        from trilha t
       where t.id = p_id and t.tenant_id = meu_tnt;

      delete from trilha where id = p_id and tenant_id = meu_tnt;
      get diagnostics apagadas = row_count;
  end case;

  -- Já apagado (reenvio da fila do aparelho, que é offline e repete): sucesso
  -- silencioso. Idempotência é o que faz a fila poder tentar de novo sem medo.
  if apagadas = 0 then
    return jsonb_build_object('apagadas', 0, 'ja_estava_fora', true, 'objetos', '[]'::jsonb);
  end if;

  -- os caminhos entram na auditoria: é o que permite achar um objeto órfão
  -- depois, se o cliente cair entre o delete do banco e o remove do Storage
  perform registrar_auditoria(
    'exclusao', p_entidade, p_id::text,
    detalhe || jsonb_build_object('objetos', to_jsonb(coalesce(caminhos, '{}'::text[]))));

  return jsonb_build_object(
    'apagadas', apagadas,
    'ja_estava_fora', false,
    -- quem chama apaga estes objetos no Storage; ver o cabeçalho
    'objetos', to_jsonb(coalesce(caminhos, '{}'::text[])));
end;
$_$;


ALTER FUNCTION "public"."apagar_entidade"("p_entidade" "text", "p_id" "uuid") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."apagar_entidade"("p_entidade" "text", "p_id" "uuid") IS 'Apaga uma linha de operação do proprio tenant, com o objeto do Storage e o registro na auditoria. Unica porta de exclusao: nao ha policy de delete.';



CREATE OR REPLACE FUNCTION "public"."aplicar_mutacoes"("mutacoes" "jsonb") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions'
    AS $_$
declare
  meu_id       uuid := auth.uid();
  meu_tnt      uuid := meu_tenant();
  item         jsonb;
  dados        jsonb;
  ent          text;
  ent_id       uuid;
  mut_id       uuid;
  novo_ts      timestamptz;
  atual_ts     timestamptz;
  atual_linha  jsonb;
  dono_tnt     uuid;
  oc_id        uuid;
  resultados   jsonb := '[]'::jsonb;
  veredito     text;
  eu_coord     boolean := sou_coordenador();
  principal    uuid;
  origem       uuid;
  oc_da_linha  uuid;
begin
  if meu_id is null or meu_tnt is null then
    raise exception 'sem sessao ou sem perfil neste orgao';
  end if;

  for item in select * from jsonb_array_elements(mutacoes)
  loop
    mut_id := null;
    oc_id  := null;
    origem := null;
    -- (4) tudo o que pode falhar por item fica dentro do bloco do item
    begin
      mut_id  := (item ->> 'id')::uuid;
      ent     := item ->> 'entidade';
      ent_id  := (item ->> 'entidade_id')::uuid;
      dados   := item -> 'dados';
      novo_ts := (item ->> 'atualizado_em')::timestamptz;

      if mut_id is null or ent_id is null then
        raise exception 'mutacao sem id ou sem entidade_id';
      end if;

      if exists (select 1 from mutacao_processada where id = mut_id) then
        resultados := resultados || jsonb_build_object('id', mut_id, 'resultado', 'duplicada');
        continue;
      end if;

      if ent is null or ent not in ('ocorrencia', 'constatacao', 'registro', 'trilha', 'autuado') then
        resultados := resultados || jsonb_build_object(
          'id', mut_id, 'resultado', 'falha', 'motivo', format('entidade desconhecida: %s', ent));
        continue;
      end if;

      -- (3) relógio do aparelho: um dia de folga para fuso e acerto de rede
      if novo_ts is null then
        raise exception 'mutacao sem atualizado_em';
      end if;
      if novo_ts > now() + interval '1 day' then
        resultados := resultados || jsonb_build_object(
          'id', mut_id, 'resultado', 'falha',
          'motivo', 'relogio do aparelho adiantado: confira a data e a hora do celular');
        continue;
      end if;

      -- (1) a linha existe em outro órgão? Então não é deste aparelho mexer nela.
      execute format('select tenant_id from %I where id = $1', ent)
        into dono_tnt
        using ent_id;
      if dono_tnt is not null and dono_tnt <> meu_tnt then
        resultados := resultados || jsonb_build_object(
          'id', mut_id, 'resultado', 'falha',
          'motivo', 'registro de outro orgao: volte ao municipio em que ele foi feito para enviar');
        continue;
      end if;

      -- (2) filho só se pendura em ocorrência deste órgão
      if ent <> 'ocorrencia' then
        oc_id := nullif(dados ->> 'ocorrencia_id', '')::uuid;
        if oc_id is not null
           and exists (select 1 from ocorrencia o where o.id = oc_id and o.tenant_id <> meu_tnt) then
          resultados := resultados || jsonb_build_object(
            'id', mut_id, 'resultado', 'falha',
            'motivo', 'ocorrencia de outro orgao: volte ao municipio em que ela foi feita para enviar');
          continue;
        end if;
      end if;

      -- (8) prova enviada para ocorrência juntada vai para a principal; a
      -- origem fica escrita, que é o que deixa desfazer
      if ent in ('registro', 'trilha', 'autuado') and oc_id is not null then
        select o.incorporada_a into principal from ocorrencia o where o.id = oc_id;
        if principal is not null then
          origem := oc_id;
          dados  := jsonb_set(dados, '{ocorrencia_id}', to_jsonb(principal::text));
        end if;
      end if;

      execute format(
        'select atualizado_em_dispositivo, to_jsonb(t) from %I t where id = $1 and tenant_id = $2', ent)
        into atual_ts, atual_linha
        using ent_id, meu_tnt;

      -- (7) linha de outro autor: só a coordenação edita
      if atual_linha is not null and not eu_coord
         and (atual_linha ->> 'autor_id')::uuid is distinct from meu_id then
        insert into auditoria_conflito (
          tenant_id, entidade, entidade_id, versao_perdedora, timestamp_perdedor,
          timestamp_vencedor, motivo)
        values (meu_tnt, ent, ent_id, dados, novo_ts, atual_ts, 'linha de outro autor');
        insert into mutacao_processada (id, tenant_id) values (mut_id, meu_tnt);
        resultados := resultados || jsonb_build_object('id', mut_id, 'resultado', 'conflito_descartada');
        continue;
      end if;

      -- (7) ficha NOVA em ocorrência de outro autor também não: o fiscal que
      -- registra na ocorrência do colega (aviso de ocorrência aberta perto)
      -- leva foto e nota; tipo, área e nota da ficha são de quem abriu
      if atual_linha is null and not eu_coord and ent = 'constatacao' and oc_id is not null
         and exists (select 1 from ocorrencia o where o.id = oc_id and o.autor_id <> meu_id) then
        insert into auditoria_conflito (
          tenant_id, entidade, entidade_id, versao_perdedora, timestamp_perdedor,
          timestamp_vencedor, motivo)
        values (meu_tnt, ent, ent_id, dados, novo_ts, now(), 'ficha em ocorrencia de outro autor');
        insert into mutacao_processada (id, tenant_id) values (mut_id, meu_tnt);
        resultados := resultados || jsonb_build_object('id', mut_id, 'resultado', 'conflito_descartada');
        continue;
      end if;

      -- (9) o cabeçalho de ocorrência juntada é da coordenação, dos dois
      -- lados: a principal (que recebeu outras) e a que entrou nela. A ficha
      -- da que entrou não aparece em lugar nenhum, e o aparelho da autora
      -- ainda não sabe da junção: aceitar a edição seria perdê-la calado.
      if not eu_coord and ent in ('ocorrencia', 'constatacao') then
        oc_da_linha := case when ent = 'ocorrencia' then ent_id
                            else coalesce((atual_linha ->> 'ocorrencia_id')::uuid, oc_id) end;
        if exists (select 1 from ocorrencia f where f.incorporada_a = oc_da_linha)
           or exists (select 1 from ocorrencia f where f.id = oc_da_linha and f.incorporada_a is not null) then
          if ent = 'constatacao' then
            insert into auditoria_conflito (
              tenant_id, entidade, entidade_id, versao_perdedora, timestamp_perdedor,
              timestamp_vencedor, motivo)
            values (meu_tnt, ent, ent_id, dados, novo_ts, coalesce(atual_ts, now()),
                    'cabecalho de ocorrencia juntada');
            insert into mutacao_processada (id, tenant_id) values (mut_id, meu_tnt);
            resultados := resultados || jsonb_build_object('id', mut_id, 'resultado', 'conflito_descartada');
            continue;
          end if;
          -- status e arquivamento continuam do autor; CAR e alerta, não
          dados := dados || jsonb_build_object(
            'cod_imovel', atual_linha -> 'cod_imovel', 'alerta_id', atual_linha -> 'alerta_id');
        end if;
      end if;

      if atual_ts is not null and atual_ts >= novo_ts then
        insert into auditoria_conflito (
          tenant_id, entidade, entidade_id, versao_perdedora, timestamp_perdedor, timestamp_vencedor)
        values (meu_tnt, ent, ent_id, dados, novo_ts, atual_ts);
        insert into mutacao_processada (id, tenant_id) values (mut_id, meu_tnt);
        resultados := resultados || jsonb_build_object('id', mut_id, 'resultado', 'conflito_descartada');
        continue;
      end if;

      case ent
        when 'ocorrencia' then
          insert into ocorrencia (
            id, tenant_id, autor_id, titulo, alerta_id, cod_imovel, status,
            arquivada_em, criado_em_dispositivo, atualizado_em_dispositivo)
          values (
            ent_id, meu_tnt, meu_id,
            dados ->> 'titulo',
            nullif(dados ->> 'alerta_id', '')::bigint, dados ->> 'cod_imovel',
            coalesce(dados ->> 'status', 'aberta'),
            nullif(dados ->> 'arquivada_em', '')::timestamptz,
            (dados ->> 'criado_em')::timestamptz, novo_ts)
          on conflict (id) do update set
            titulo = excluded.titulo,
            alerta_id = excluded.alerta_id, cod_imovel = excluded.cod_imovel,
            status = excluded.status, arquivada_em = excluded.arquivada_em,
            atualizado_em_dispositivo = excluded.atualizado_em_dispositivo
          where ocorrencia.tenant_id = excluded.tenant_id;  -- (1)

        when 'constatacao' then
          insert into constatacao (
            id, tenant_id, ocorrencia_id, autor_id, tipo_dano, descricao, area_estimada_ha,
            geom, precisao_m, campos_extras, endereco, bairro, cep,
            criado_em_dispositivo, atualizado_em_dispositivo)
          values (
            ent_id, meu_tnt, (dados ->> 'ocorrencia_id')::uuid, meu_id,
            nullif(dados ->> 'tipo_dano', '')::tipo_dano, dados ->> 'descricao',
            nullif(dados ->> 'area_estimada_ha', '')::numeric,
            ponto(dados), nullif(dados ->> 'precisao_m', '')::numeric,
            dados -> 'campos_extras',
            dados ->> 'endereco', dados ->> 'bairro', dados ->> 'cep',
            (dados ->> 'criado_em')::timestamptz, novo_ts)
          on conflict (id) do update set
            tipo_dano = excluded.tipo_dano, descricao = excluded.descricao,
            area_estimada_ha = excluded.area_estimada_ha,
            geom = excluded.geom, precisao_m = excluded.precisao_m,
            campos_extras = excluded.campos_extras,
            -- O local (0102) só muda quando a CHAVE vem no envio. O aplicativo
            -- antigo não conhece endereço, bairro nem CEP; sem esta guarda, a
            -- edição dele numa ficha apagaria o que o aplicativo novo gravou.
            -- Chave presente com nulo continua limpando, que é o que o novo
            -- manda quando o fiscal apaga o campo.
            endereco = case when dados ? 'endereco' then excluded.endereco else constatacao.endereco end,
            bairro   = case when dados ? 'bairro'   then excluded.bairro   else constatacao.bairro   end,
            cep      = case when dados ? 'cep'      then excluded.cep      else constatacao.cep      end,
            atualizado_em_dispositivo = excluded.atualizado_em_dispositivo
          where constatacao.tenant_id = excluded.tenant_id;  -- (1)

        when 'registro' then
          insert into registro (
            id, ocorrencia_id, tenant_id, autor_id, tipo, texto,
            caminho_armazenamento, hash_sha256, geom, precisao_m, capturado_em,
            origem_coordenada, ocorrencia_origem_id,
            tipo_documento, documento_id, numero_documento, serie, pagina, mime,
            tamanho_bytes,
            criado_em_dispositivo, atualizado_em_dispositivo)
          values (
            ent_id, (dados ->> 'ocorrencia_id')::uuid, meu_tnt, meu_id,
            dados ->> 'tipo', dados ->> 'texto',
            dados ->> 'caminho_armazenamento', dados ->> 'hash_sha256',
            ponto(dados), nullif(dados ->> 'precisao_m', '')::numeric,
            (dados ->> 'capturado_em')::timestamptz,
            coalesce(nullif(dados ->> 'origem_coordenada', ''), 'camera'), origem,
            nullif(dados ->> 'tipo_documento', '')::tipo_documento,
            nullif(dados ->> 'documento_id', '')::uuid,
            dados ->> 'numero_documento',
            coalesce(dados ->> 'tipo_documento_outro', dados ->> 'serie'),
            nullif(dados ->> 'pagina', '')::integer, dados ->> 'mime',
            nullif(dados ->> 'tamanho_bytes', '')::bigint,
            coalesce(
              nullif(dados ->> 'criado_em', '')::timestamptz,
              nullif(dados ->> 'capturado_em', '')::timestamptz),
            novo_ts)
          on conflict (id) do update set
            texto = excluded.texto,
            -- (5) Quem sabe o caminho é o servidor, depois que os bytes sobem; o
            -- aparelho nunca manda esse campo. Uma vez gravado, a fila não o
            -- troca (nem apaga, que foi o defeito de 24/08).
            caminho_armazenamento =
              coalesce(registro.caminho_armazenamento, excluded.caminho_armazenamento),
            -- (5) O hash é da captura e não muda nunca: o gravado vence.
            hash_sha256 = coalesce(registro.hash_sha256, excluded.hash_sha256),
            geom = excluded.geom,
            precisao_m = excluded.precisao_m,
            tipo_documento = excluded.tipo_documento,
            -- a que documento a página pertence se decide na captura e não muda.
            -- Reenvio sem o campo (página capturada antes da 0085) não pode
            -- desamarrar o que já estava amarrado.
            documento_id = coalesce(excluded.documento_id, registro.documento_id),
            numero_documento = excluded.numero_documento, serie = excluded.serie,
            pagina = excluded.pagina, mime = excluded.mime,
            tamanho_bytes = excluded.tamanho_bytes,
            origem_coordenada = excluded.origem_coordenada,
            atualizado_em_dispositivo = excluded.atualizado_em_dispositivo
          where registro.tenant_id = excluded.tenant_id;  -- (1)

        when 'trilha' then
          insert into trilha (
            id, tenant_id, ocorrencia_id, autor_id, pontos, iniciada_em, encerrada_em,
            ocorrencia_origem_id, criado_em_dispositivo, atualizado_em_dispositivo)
          values (
            ent_id, meu_tnt, (dados ->> 'ocorrencia_id')::uuid, meu_id,
            coalesce(dados -> 'pontos', '[]'::jsonb),
            nullif(dados ->> 'iniciada_em', '')::timestamptz,
            nullif(dados ->> 'encerrada_em', '')::timestamptz,
            origem, (dados ->> 'criado_em')::timestamptz, novo_ts)
          on conflict (id) do update set
            pontos = excluded.pontos, iniciada_em = excluded.iniciada_em,
            encerrada_em = excluded.encerrada_em,
            atualizado_em_dispositivo = excluded.atualizado_em_dispositivo
          where trilha.tenant_id = excluded.tenant_id;  -- (1)

        when 'autuado' then
          insert into autuado (
            id, tenant_id, ocorrencia_id, autor_id,
            nome, cpf_cnpj, logradouro, cep, atividade, telefone, bairro, municipio,
            uf, numero, rg, complemento, apelido, inscricao_estadual,
            representante, naturalidade, estado_civil, email,
            ocorrencia_origem_id, criado_em_dispositivo, atualizado_em_dispositivo)
          values (
            ent_id, meu_tnt, (dados ->> 'ocorrencia_id')::uuid, meu_id,
            dados ->> 'nome', dados ->> 'cpf_cnpj', dados ->> 'logradouro',
            dados ->> 'cep', dados ->> 'atividade', dados ->> 'telefone',
            dados ->> 'bairro', dados ->> 'municipio', dados ->> 'uf',
            dados ->> 'numero', dados ->> 'rg', dados ->> 'complemento',
            dados ->> 'apelido', dados ->> 'inscricao_estadual',
            dados ->> 'representante', dados ->> 'naturalidade',
            dados ->> 'estado_civil', dados ->> 'email',
            origem, (dados ->> 'criado_em')::timestamptz, novo_ts)
          on conflict (id) do update set
            nome = excluded.nome, cpf_cnpj = excluded.cpf_cnpj,
            logradouro = excluded.logradouro, cep = excluded.cep,
            atividade = excluded.atividade, telefone = excluded.telefone,
            bairro = excluded.bairro, municipio = excluded.municipio,
            uf = excluded.uf, numero = excluded.numero, rg = excluded.rg,
            complemento = excluded.complemento, apelido = excluded.apelido,
            inscricao_estadual = excluded.inscricao_estadual,
            representante = excluded.representante,
            naturalidade = excluded.naturalidade,
            estado_civil = excluded.estado_civil, email = excluded.email,
            atualizado_em_dispositivo = excluded.atualizado_em_dispositivo
          where autuado.tenant_id = excluded.tenant_id;  -- (1)
      end case;

      insert into mutacao_processada (id, tenant_id) values (mut_id, meu_tnt);

      -- (6) uma linha por mutação aplicada; o detalhe diz qual mutação foi
      insert into auditoria (tenant_id, autor_id, acao, entidade, entidade_id, detalhe)
      values (meu_tnt, meu_id,
              case when atual_ts is null then 'criacao' else 'edicao' end,
              ent, ent_id::text,
              jsonb_build_object('mutacao', mut_id, 'origem', 'aplicativo'));

      veredito := 'aplicada';
      resultados := resultados || jsonb_build_object('id', mut_id, 'resultado', veredito);

    exception when others then
      resultados := resultados || jsonb_build_object(
        'id', coalesce(mut_id::text, item ->> 'id'), 'resultado', 'falha', 'motivo', sqlerrm);
    end;
  end loop;

  return jsonb_build_object('resultados', resultados);
end;
$_$;


ALTER FUNCTION "public"."aplicar_mutacoes"("mutacoes" "jsonb") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."assinatura_de_alerta"("p_geom" "extensions"."geometry", "p_data" "date", "p_classe" "text") RETURNS "text"
    LANGUAGE "sql" IMMUTABLE PARALLEL SAFE
    SET "search_path" TO 'public', 'extensions'
    AS $$
  select md5(extensions.st_astext(p_geom)) || '|'
         || coalesce(to_char(p_data, 'YYYY-MM-DD'), '') || '|' || coalesce(p_classe, '')
$$;


ALTER FUNCTION "public"."assinatura_de_alerta"("p_geom" "extensions"."geometry", "p_data" "date", "p_classe" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."atualizar_cobertura"() RETURNS "void"
    LANGUAGE "sql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions'
    AS $$
  insert into cobertura_base (
    cod_municipio_ibge, autos_com_geo, autos_ibama, autos_secretaria, autos_sem_geo,
    embargos, embargos_ibama, embargos_secretaria, desembargos, autorizacoes,
    imoveis_car, alertas, calculado_em
  )
  select
    t.cod_municipio_ibge,
    (select count(*) from auto_infracao x where x.cod_municipio_ibge = t.cod_municipio_ibge and x.geom is not null),
    (select count(*) from auto_infracao x where x.cod_municipio_ibge = t.cod_municipio_ibge and x.geom is not null and x.fonte = 'IBAMA'),
    (select count(*) from auto_infracao x where x.cod_municipio_ibge = t.cod_municipio_ibge and x.geom is not null and x.fonte <> 'IBAMA'),
    (select count(*) from auto_infracao x where x.cod_municipio_ibge = t.cod_municipio_ibge and x.geom is null),
    (select count(*) from embargo_area x where x.cod_municipio_ibge = t.cod_municipio_ibge),
    (select count(*) from embargo_area x where x.cod_municipio_ibge = t.cod_municipio_ibge and x.fonte = 'IBAMA'),
    (select count(*) from embargo_area x where x.cod_municipio_ibge = t.cod_municipio_ibge and x.fonte <> 'IBAMA'),
    (select count(*) from desembargo_area x where x.cod_municipio_ibge = t.cod_municipio_ibge),
    (select count(*) from autorizacao_supressao x where x.cod_municipio_ibge = t.cod_municipio_ibge),
    (select count(*) from imovel_car x where x.cod_municipio_ibge = t.cod_municipio_ibge),
    (select count(*) from alerta x where x.cod_municipio_ibge = t.cod_municipio_ibge),
    now()
  from (select distinct cod_municipio_ibge from tenant) t
  on conflict (cod_municipio_ibge) do update set
    autos_com_geo = excluded.autos_com_geo,
    autos_ibama = excluded.autos_ibama,
    autos_secretaria = excluded.autos_secretaria,
    autos_sem_geo = excluded.autos_sem_geo,
    embargos = excluded.embargos,
    embargos_ibama = excluded.embargos_ibama,
    embargos_secretaria = excluded.embargos_secretaria,
    desembargos = excluded.desembargos,
    autorizacoes = excluded.autorizacoes,
    imoveis_car = excluded.imoveis_car,
    alertas = excluded.alertas,
    calculado_em = excluded.calculado_em;
$$;


ALTER FUNCTION "public"."atualizar_cobertura"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."car_do_municipio"() RETURNS "jsonb"
    LANGUAGE "sql" STABLE
    SET "search_path" TO 'public', 'extensions'
    AS $$
  select jsonb_build_object(
    'gerado_em', now(),
    'recorte', jsonb_build_object('total', count(*)),
    'car', jsonb_build_object(
      'type', 'FeatureCollection',
      'features', coalesce(jsonb_agg(jsonb_build_object(
        'type', 'Feature',
        'geometry', extensions.st_asgeojson(coalesce(i.geom_simples, i.geom), 5)::jsonb,
        'properties', jsonb_build_object(
          'cod_imovel', i.cod_imovel,
          'condicao', i.condicao,
          'status', i.status_imovel,
          'area_ha', i.area_ha
        )
      )), '[]'::jsonb)
    )
  )
  from imovel_car i
  where i.geom is not null or i.geom_simples is not null;
$$;


ALTER FUNCTION "public"."car_do_municipio"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."chave_do_ponto"("p_geom" "extensions"."geometry") RETURNS "text"
    LANGUAGE "sql" IMMUTABLE
    SET "search_path" TO 'public', 'extensions'
    AS $$
  -- 1e-5 grau, ~1,1 m: a mesma tolerância que o pgr_createTopology usava.
  select round(extensions.st_x(p_geom)::numeric, 5)::text || ',' ||
         round(extensions.st_y(p_geom)::numeric, 5)::text
$$;


ALTER FUNCTION "public"."chave_do_ponto"("p_geom" "extensions"."geometry") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."checar_consistencia"("p_ocorrencias" "uuid"[]) RETURNS TABLE("regra" "text", "gravidade" "text", "entidade" "text", "entidade_id" "uuid", "ocorrencia_id" "uuid", "detalhe" "text")
    LANGUAGE "sql" STABLE
    SET "search_path" TO 'public', 'extensions'
    AS $$
with oc as (
  select o.id, o.tenant_id, o.alerta_id, o.cod_imovel, o.titulo,
         t.cod_municipio_ibge
    from ocorrencia o
    join tenant t on t.id = o.tenant_id
   where o.id = any (p_ocorrencias)
),
lim as (
  select l.cod_municipio_ibge, l.geom
    from limite_municipal l
   where l.cod_municipio_ibge in (select cod_municipio_ibge from oc)
),
pontos as (
  -- Todo ponto medido da ocorrência, com quem o mediu.
  select r.ocorrencia_id, 'registro'::text as entidade, r.id as entidade_id, r.geom,
         r.tipo as origem, r.capturado_em as quando, r.origem_coordenada
    from registro r
   where r.ocorrencia_id = any (p_ocorrencias) and r.geom is not null
  union all
  select c.ocorrencia_id, 'constatacao', c.id, c.geom, 'ficha', c.criado_em_dispositivo, null
    from constatacao c
   where c.ocorrencia_id = any (p_ocorrencias) and c.geom is not null
)

select 'coordenada_fora_do_municipio', 'erro', p.entidade, p.entidade_id, p.ocorrencia_id,
       format('%s de %s cai a %s m do limite de %s',
              p.origem, to_char(p.quando at time zone 'America/Belem', 'DD/MM HH24:MI'),
              round(st_distance(p.geom::geography, lim.geom::geography)), oc.cod_municipio_ibge)
  from pontos p
  join oc on oc.id = p.ocorrencia_id
  join lim on lim.cod_municipio_ibge = oc.cod_municipio_ibge
 where not st_covers(lim.geom, p.geom)

union all
select 'limite_nao_carregado', 'info', 'municipio', null, oc.id,
       format('a regra de coordenada fora do município não rodou: limite_municipal vazio para %s', oc.cod_municipio_ibge)
  from oc
 where not exists (select 1 from lim where lim.cod_municipio_ibge = oc.cod_municipio_ibge)

union all
select 'data_futura', 'erro', 'registro', r.id, r.ocorrencia_id,
       format('%s capturado em %s, depois de agora', r.tipo, to_char(r.capturado_em at time zone 'America/Belem', 'DD/MM/YYYY HH24:MI'))
  from registro r
 where r.ocorrencia_id = any (p_ocorrencias) and r.capturado_em > now() + interval '5 minutes'
union all
select 'data_futura', 'erro', 'constatacao', c.id, c.ocorrencia_id,
       format('ficha criada em %s, depois de agora', to_char(c.criado_em_dispositivo at time zone 'America/Belem', 'DD/MM/YYYY HH24:MI'))
  from constatacao c
 where c.ocorrencia_id = any (p_ocorrencias) and c.criado_em_dispositivo > now() + interval '5 minutes'

union all
select 'documento_do_autuado_invalido', 'erro', 'autuado', a.id, a.ocorrencia_id,
       format('CPF/CNPJ "%s" não fecha o dígito verificador', a.cpf_cnpj)
  from autuado a
 where a.ocorrencia_id = any (p_ocorrencias) and cpf_cnpj_valido(a.cpf_cnpj) = false

union all
select 'area_incompativel_com_alerta', 'aviso', 'constatacao', c.id, c.ocorrencia_id,
       format('área estimada %s ha contra %s ha do alerta %s (razão %s)',
              c.area_estimada_ha, al.area_ha, al.id, round(c.area_estimada_ha / nullif(al.area_ha, 0), 1))
  from constatacao c
  join oc on oc.id = c.ocorrencia_id
  join alerta al on al.id = oc.alerta_id
 where c.area_estimada_ha is not null and al.area_ha > 0
   and (c.area_estimada_ha > al.area_ha * 3 or c.area_estimada_ha < al.area_ha / 3)

union all
select 'imovel_sem_registro', 'aviso', 'ocorrencia', oc.id, oc.id,
       format('CAR %s informado na ocorrência não existe na base do SICAR carregada', oc.cod_imovel)
  from oc
 where oc.cod_imovel is not null
   and not exists (select 1 from imovel_car i where i.cod_imovel = oc.cod_imovel)

union all
select distinct on (p.entidade_id, e.id)
       'embargo_existente_no_ponto', 'info', p.entidade, p.entidade_id, p.ocorrencia_id,
       format('%s cai dentro de área embargada (%s, %s%s)', p.origem, e.fonte,
              coalesce(e.num_tad, e.num_auto, 'sem número'),
              case when e.data_embargo is not null then ', ' || to_char(e.data_embargo, 'DD/MM/YYYY') else '' end)
  from pontos p
  join embargo_area e on st_intersects(e.geom, p.geom)

union all
select 'ocorrencia_incompleta', 'aviso', 'ocorrencia', oc.id, oc.id,
       'sem ficha de constatação'
  from oc
 where not exists (select 1 from constatacao c where c.ocorrencia_id = oc.id)
union all
select 'ocorrencia_incompleta', 'aviso', 'ocorrencia', oc.id, oc.id,
       'sem nenhuma foto'
  from oc
 where not exists (select 1 from registro r where r.ocorrencia_id = oc.id and r.tipo = 'foto')
union all
select 'ocorrencia_incompleta', 'aviso', 'ocorrencia', oc.id, oc.id,
       'nenhum registro nem a ficha tem coordenada'
  from oc
 where not exists (select 1 from pontos p where p.ocorrencia_id = oc.id)


union all
select 'coordenada_divergente', 'aviso', 'registro', r.id, r.ocorrencia_id,
       format('%s (%s) a %s m da coordenada da ficha', r.tipo, coalesce(r.origem_coordenada, 'origem não informada'),
              round(st_distance(r.geom::geography, c.geom::geography)))
  from registro r
  join constatacao c on c.ocorrencia_id = r.ocorrencia_id and c.geom is not null
 where r.ocorrencia_id = any (p_ocorrencias) and r.geom is not null
   and st_distance(r.geom::geography, c.geom::geography) > 1000
$$;


ALTER FUNCTION "public"."checar_consistencia"("p_ocorrencias" "uuid"[]) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."classe_legivel"("p_classe" "text") RETURNS "text"
    LANGUAGE "sql" IMMUTABLE
    SET "search_path" TO 'public', 'extensions'
    AS $$
  select case p_classe
    when 'DESMATAMENTO_CR' then 'desmatamento com corte raso'
    when 'DESMATAMENTO_VEG' then 'desmatamento com vegetação remanescente'
    when 'CICATRIZ_DE_QUEIMADA' then 'cicatriz de queimada'
    when 'DEGRADACAO' then 'degradação florestal'
    when 'CS_DESORDENADO' then 'corte seletivo desordenado'
    when 'CS_GEOMETRICO' then 'corte seletivo geométrico'
    when 'MINERACAO' then 'mineração'
    else lower(replace(coalesce(p_classe, 'desmatamento'), '_', ' '))
  end;
$$;


ALTER FUNCTION "public"."classe_legivel"("p_classe" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."classes_de_alerta"() RETURNS TABLE("classe" "text", "alertas" bigint)
    LANGUAGE "sql" STABLE
    SET "search_path" TO 'public', 'extensions'
    AS $$
  select classe, count(*) from alerta where classe is not null group by classe order by classe;
$$;


ALTER FUNCTION "public"."classes_de_alerta"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."classificar_previsia"("p_cod" "text", "p_lote" integer DEFAULT 2000) RETURNS integer
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions'
    AS $$
declare
  v_ids bigint[];
begin
  if not exists (select 1 from previsia_carga where cod_municipio_ibge = p_cod) then
    return 0;
  end if;
  select array_agg(id) into v_ids from (
    select a.id from alerta a
    where a.cod_municipio_ibge = p_cod
      and not exists (select 1 from previsia_alerta pa where pa.alerta_id = a.id)
    order by a.id
    limit p_lote) s;
  if v_ids is null then
    return 0;
  end if;
  insert into previsia_alerta (alerta_id, cod_municipio_ibge, classe)
  select i.id, p_cod, c.classe
  from unnest(v_ids) as i(id)
  left join previsia_classes_de(p_cod, v_ids) c on c.alerta_id = i.id
  on conflict (alerta_id) do nothing;
  return (select count(*) from alerta a
          where a.cod_municipio_ibge = p_cod
            and not exists (select 1 from previsia_alerta pa where pa.alerta_id = a.id));
end;
$$;


ALTER FUNCTION "public"."classificar_previsia"("p_cod" "text", "p_lote" integer) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."cliente_da_requisicao"() RETURNS "text"
    LANGUAGE "sql" STABLE
    SET "search_path" TO 'public'
    AS $$
  select case
    when nullif(current_setting('request.headers', true), '')::json ->> 'x-cliente' = 'app'
      then 'app'
    else 'web'
  end
$$;


ALTER FUNCTION "public"."cliente_da_requisicao"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."cnpj_valido"("p" "text") RETURNS boolean
    LANGUAGE "plpgsql" IMMUTABLE
    AS $_$
declare
  d text := regexp_replace(coalesce(p, ''), '\D', '', 'g');
  pesos1 int[] := array[5,4,3,2,9,8,7,6,5,4,3,2];
  pesos2 int[] := array[6,5,4,3,2,9,8,7,6,5,4,3,2];
  soma int; dv1 int; dv2 int; i int;
begin
  if length(d) <> 14 or d ~ '^(\d)\1{13}$' then return false; end if;
  soma := 0;
  for i in 1..12 loop soma := soma + substr(d, i, 1)::int * pesos1[i]; end loop;
  dv1 := soma % 11; dv1 := case when dv1 < 2 then 0 else 11 - dv1 end;
  soma := 0;
  for i in 1..13 loop soma := soma + substr(d, i, 1)::int * pesos2[i]; end loop;
  dv2 := soma % 11; dv2 := case when dv2 < 2 then 0 else 11 - dv2 end;
  return dv1 = substr(d, 13, 1)::int and dv2 = substr(d, 14, 1)::int;
end $_$;


ALTER FUNCTION "public"."cnpj_valido"("p" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."cobertura_das_bases"() RETURNS TABLE("autos_com_geo" bigint, "autos_ibama" bigint, "autos_secretaria" bigint, "autos_sem_geo" bigint, "embargos" bigint, "embargos_ibama" bigint, "embargos_secretaria" bigint, "desembargos" bigint, "autorizacoes" bigint, "imoveis_car" bigint, "alertas" bigint, "calculado_em" timestamp with time zone)
    LANGUAGE "sql" STABLE
    SET "search_path" TO 'public', 'extensions'
    AS $$
  select autos_com_geo, autos_ibama, autos_secretaria, autos_sem_geo,
         embargos, embargos_ibama, embargos_secretaria, desembargos,
         autorizacoes, imoveis_car, alertas, calculado_em
  from cobertura_base;
$$;


ALTER FUNCTION "public"."cobertura_das_bases"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."conta_tem_registro"("p_id" "uuid") RETURNS boolean
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $_$
declare
  r      record;
  achou  boolean;
begin
  for r in
    select c.conrelid::regclass as tabela, a.attname as coluna
      from pg_constraint c
      join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
     where c.contype = 'f'
       and c.confrelid = 'public.perfil'::regclass
       and c.confdeltype <> 'c'
       and c.conrelid <> 'public.evento_uso'::regclass
       and c.conrelid <> 'public.auditoria'::regclass
  loop
    execute format('select exists (select 1 from %s where %I = $1)', r.tabela, r.coluna)
      into achou using p_id;
    if achou then
      return true;
    end if;
  end loop;
  return exists (
    select 1 from auditoria
     where autor_id = p_id
       and not (entidade = 'usuario' and entidade_id = p_id::text));
end;
$_$;


ALTER FUNCTION "public"."conta_tem_registro"("p_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."contexto_do_alerta"("p_alerta_id" bigint) RETURNS "jsonb"
    LANGUAGE "sql" STABLE
    SET "search_path" TO 'public', 'extensions'
    AS $$
  with a as (
    select al.id, al.geom, ap.cod_imovel
    from alerta al
    left join alerta_prioritario ap on ap.alerta_id = al.id
    where al.id = p_alerta_id
  ),
  imovel as (
    select i.* from imovel_car i join a on i.cod_imovel = a.cod_imovel
  ),
  pecas as (
    select 'imovel' as camada, i.cod_imovel as rotulo, null::text as fonte,
           null::date as data, i.geom
    from imovel i
    union all
    select 'embargo', coalesce(e.num_tad, e.num_auto, 'sem numero'), e.fonte,
           e.data_embargo::date, e.geom
    from embargo_area e, a
    where extensions.st_intersects(e.geom, a.geom)
       or exists (select 1 from imovel i where extensions.st_intersects(e.geom, i.geom))
    union all
    select 'desembargo', coalesce(d.num_desembargo, 'sem numero'), d.fonte,
           d.data_lavratura::date, d.geom
    from desembargo_area d, a
    where extensions.st_intersects(d.geom, a.geom)
       or exists (select 1 from imovel i where extensions.st_intersects(d.geom, i.geom))
  )
  select jsonb_build_object(
    'type', 'FeatureCollection',
    'features', coalesce((
      select jsonb_agg(jsonb_build_object(
        'type', 'Feature',
        'geometry', extensions.st_asgeojson(extensions.st_simplifypreservetopology(p.geom, 0.0001))::jsonb,
        'properties', jsonb_build_object(
          'camada', p.camada,
          'rotulo', p.rotulo,
          'fonte', p.fonte,
          'data', p.data
        )
      )) from (select * from pecas limit 200) p
    ), '[]'::jsonb)
  );
$$;


ALTER FUNCTION "public"."contexto_do_alerta"("p_alerta_id" bigint) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."cpf_cnpj_valido"("p" "text") RETURNS boolean
    LANGUAGE "sql" IMMUTABLE
    AS $$
  select case
    when nullif(regexp_replace(coalesce(p, ''), '\D', '', 'g'), '') is null then null
    when length(regexp_replace(p, '\D', '', 'g')) = 11 then cpf_valido(p)
    when length(regexp_replace(p, '\D', '', 'g')) = 14 then cnpj_valido(p)
    else false
  end
$$;


ALTER FUNCTION "public"."cpf_cnpj_valido"("p" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."cpf_valido"("p" "text") RETURNS boolean
    LANGUAGE "plpgsql" IMMUTABLE
    AS $_$
declare
  d text := regexp_replace(coalesce(p, ''), '\D', '', 'g');
  soma int; dv1 int; dv2 int; i int;
begin
  if length(d) <> 11 or d ~ '^(\d)\1{10}$' then return false; end if;
  soma := 0;
  for i in 1..9 loop soma := soma + substr(d, i, 1)::int * (11 - i); end loop;
  dv1 := (soma * 10) % 11; if dv1 = 10 then dv1 := 0; end if;
  soma := 0;
  for i in 1..10 loop soma := soma + substr(d, i, 1)::int * (12 - i); end loop;
  dv2 := (soma * 10) % 11; if dv2 = 10 then dv2 := 0; end if;
  return dv1 = substr(d, 10, 1)::int and dv2 = substr(d, 11, 1)::int;
end $_$;


ALTER FUNCTION "public"."cpf_valido"("p" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."desfazer_juncao"("p_principal" "uuid") RETURNS "uuid"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions'
    AS $$
declare
  meu_id  uuid := auth.uid();
  meu_tnt uuid := meu_tenant();
  j       interno.juncao_ocorrencia%rowtype;
  a       jsonb;
begin
  if meu_id is null or meu_tnt is null then
    raise exception 'sem sessao ou sem perfil neste orgao';
  end if;
  if not sou_coordenador() then
    raise exception 'so a coordenacao desfaz juncao';
  end if;

  perform 1 from ocorrencia where id = p_principal and tenant_id = meu_tnt for update;
  select * into j from interno.juncao_ocorrencia
   where principal_id = p_principal and tenant_id = meu_tnt and desfeita_em is null
   order by feita_em desc limit 1
   for update;
  if not found then
    raise exception 'nao ha juncao para desfazer nesta ocorrencia';
  end if;
  a := j.cabecalho_antes;

  -- as notas que a junção criou saem antes de as provas voltarem: a nota
  -- original continua na ficha da ocorrência de onde veio
  delete from registro where id = any (j.notas_criadas);

  update registro set ocorrencia_id = ocorrencia_origem_id, ocorrencia_origem_id = null
   where ocorrencia_id = p_principal and ocorrencia_origem_id = any (j.outras);
  update trilha set ocorrencia_id = ocorrencia_origem_id, ocorrencia_origem_id = null
   where ocorrencia_id = p_principal and ocorrencia_origem_id = any (j.outras);
  update autuado set ocorrencia_id = ocorrencia_origem_id, ocorrencia_origem_id = null
   where ocorrencia_id = p_principal and ocorrencia_origem_id = any (j.outras);

  update ocorrencia set incorporada_a = null, incorporada_em = null, incorporada_por = null
   where id = any (j.outras) and incorporada_a = p_principal;

  if j.constatacao_criada is not null then
    delete from constatacao where id = j.constatacao_criada;
  elsif a ->> 'constatacao_id' is not null then
    update constatacao set
      tipo_dano = case when j.cabecalho_escolhido ? 'tipo'
                       then (a ->> 'tipo_dano')::tipo_dano else tipo_dano end,
      campos_extras = case
        when not j.cabecalho_escolhido ? 'tipo' then campos_extras
        when jsonb_typeof(a -> 'tipo_outro') is distinct from 'null' and a ? 'tipo_outro'
          then coalesce(campos_extras, '{}'::jsonb) || jsonb_build_object('tipo_outro', a -> 'tipo_outro')
        else campos_extras - 'tipo_outro' end,
      area_estimada_ha = case when j.cabecalho_escolhido ? 'area'
                              then (a ->> 'area_estimada_ha')::numeric else area_estimada_ha end,
      descricao = case when j.cabecalho_escolhido ->> 'nota' is not null
                            and j.cabecalho_escolhido ->> 'nota' <> 'todas'
                       then a ->> 'descricao' else descricao end,
      atualizado_em_dispositivo = now()
     where id = (a ->> 'constatacao_id')::uuid;
  end if;

  update ocorrencia set
    cod_imovel = case when j.cabecalho_escolhido ? 'car' then a ->> 'cod_imovel' else cod_imovel end,
    status = a ->> 'status',
    atualizado_em_dispositivo = now()
   where id = p_principal;

  update interno.juncao_ocorrencia set desfeita_por = meu_id, desfeita_em = now() where id = j.id;

  perform registrar_auditoria('edicao', 'ocorrencia', p_principal::text, jsonb_build_object(
    'operacao', 'juncao_desfeita', 'juncao', j.id, 'outras', to_jsonb(j.outras)));

  return j.id;
end;
$$;


ALTER FUNCTION "public"."desfazer_juncao"("p_principal" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."destorcer"("p_texto" "text") RETURNS "text"
    LANGUAGE "plpgsql" IMMUTABLE
    SET "search_path" TO 'public', 'extensions'
    AS $$
begin
  if p_texto is null or p_texto !~ '[ÃÂ]' then
    return p_texto;
  end if;
  return convert_from(convert_to(p_texto, 'LATIN1'), 'UTF8');
exception when others then
  return p_texto;
end;
$$;


ALTER FUNCTION "public"."destorcer"("p_texto" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."diligencias_do_tenant"("p_desde" "date" DEFAULT NULL::"date", "p_ate" "date" DEFAULT NULL::"date", "p_autor" "uuid" DEFAULT NULL::"uuid", "p_so_pendentes" boolean DEFAULT true, "p_classe" "text" DEFAULT NULL::"text", "p_incluir_arquivadas" boolean DEFAULT false) RETURNS TABLE("ocorrencia_id" "uuid", "titulo" "text", "categoria" "text", "status" "text", "arquivada_em" timestamp with time zone, "motivo_pendencia" "text", "alerta_id" bigint, "classe_alerta" "text", "cod_imovel" "text", "autor_id" "uuid", "autor" "text", "criado_em" timestamp with time zone, "registros" bigint, "com_arquivo" bigint, "autores" "text"[])
    LANGUAGE "sql" STABLE
    SET "search_path" TO 'public', 'extensions'
    AS $$
  with contagem as (
    select r.ocorrencia_id,
           count(*) as registros,
           count(r.caminho_armazenamento) as com_arquivo
    from registro r group by r.ocorrencia_id
  ),
  -- quem registrou nela além de quem abriu (aviso de ocorrência perto ou
  -- junção), na ordem em que cada um chegou
  coautores as (
    select x.ocorrencia_id, array_agg(x.nome order by x.primeiro) as nomes,
           array_agg(x.autor_id) as ids
    from (
      select r.ocorrencia_id, r.autor_id, p.nome, min(r.capturado_em) as primeiro
      from registro r join perfil p on p.id = r.autor_id
      join ocorrencia o on o.id = r.ocorrencia_id
      where r.autor_id <> o.autor_id
      group by r.ocorrencia_id, r.autor_id, p.nome
    ) x group by x.ocorrencia_id
  ),
  base as (
    select
      o.id,
      o.titulo,
      -- a categoria como o fiscal a vê no aparelho: o que ele escreveu ganha do
      -- rótulo do enum, e é ela que identifica a ocorrência na lista
      coalesce(nullif(c.campos_extras ->> 'tipo_outro', ''), c.tipo_dano::text) as categoria,
      o.status,
      o.arquivada_em,
      o.alerta_id,
      al.classe as classe_alerta,
      o.cod_imovel,
      o.autor_id,
      p.nome as autor,
      o.criado_em_dispositivo as criado_em,
      coalesce(ct.registros, 0) as registros,
      coalesce(ct.com_arquivo, 0) as com_arquivo,
      array_remove(array[p.nome], null) || coalesce(ca.nomes, '{}') as autores,
      coalesce(ca.ids, '{}') as coautores_ids
    from ocorrencia o
    left join perfil p       on p.id = o.autor_id
    left join alerta al      on al.id = o.alerta_id
    left join constatacao c  on c.ocorrencia_id = o.id
    left join contagem ct    on ct.ocorrencia_id = o.id
    left join coautores ca   on ca.ocorrencia_id = o.id
  )
  select
    b.id,
    b.titulo,
    b.categoria,
    b.status,
    b.arquivada_em,
    case
      when b.registros = 0    then 'sem_evidencia'
      when b.categoria is null then 'sem_categoria'
      else null
    end as motivo_pendencia,
    b.alerta_id,
    b.classe_alerta,
    b.cod_imovel,
    b.autor_id,
    b.autor,
    b.criado_em,
    b.registros,
    b.com_arquivo,
    b.autores
  from base b
  -- O dia é o de Belém (0132): `p_desde`/`p_ate` vêm do calendário da tela, e
  -- comparar com o timestamp em UTC cortava o dia às 21h do Pará.
  where (p_desde is null or b.criado_em >= (p_desde::timestamp at time zone 'America/Belem'))
    and (p_ate is null or b.criado_em < ((p_ate + 1)::timestamp at time zone 'America/Belem'))
    and (p_autor is null or b.autor_id = p_autor or p_autor = any (b.coautores_ids))
    and (p_classe is null or p_classe = '' or b.classe_alerta = p_classe)
    -- arquivar tira da lista de trabalho dos DOIS lados. Fora do padrão só a
    -- pedido, para a coordenadora poder conferir o que o fiscal tirou da frente.
    and (coalesce(p_incluir_arquivadas, false) or b.arquivada_em is null)
    and (
      not coalesce(p_so_pendentes, true)
      or b.registros = 0
      or b.categoria is null
    )
  order by b.criado_em desc;
$$;


ALTER FUNCTION "public"."diligencias_do_tenant"("p_desde" "date", "p_ate" "date", "p_autor" "uuid", "p_so_pendentes" boolean, "p_classe" "text", "p_incluir_arquivadas" boolean) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."embargo_areas_geojson"() RETURNS "jsonb"
    LANGUAGE "sql" STABLE
    SET "search_path" TO 'public', 'extensions'
    AS $$
  select jsonb_build_object(
    'type', 'FeatureCollection',
    'features', coalesce(jsonb_agg(jsonb_build_object(
      'type', 'Feature',
      'geometry', extensions.st_asgeojson(extensions.st_simplifypreservetopology(ea.geom, 0.00005))::jsonb,
      'properties', jsonb_build_object(
        'id', ea.id,
        'num_tad', ea.num_tad,
        'nome_embargado', ea.nome_embargado,
        'tipo_area', ea.tipo_area,
        'area_embargada_ha', round(ea.area_embargada_ha, 1),
        'data_embargo', ea.data_embargo,
        'fonte', ea.fonte,
        'orgao', case when ea.fonte = 'SEMMA' then 'Secretaria do município' else 'IBAMA' end,
        'motivo', coalesce(nullif(ea.des_infracao, ''), nullif(ea.des_tad, ''))
      )
    )), '[]'::jsonb)
  )
  from embargo_area ea
  where not exists (
    select 1 from desembargo_area d
    where d.cod_municipio_ibge = ea.cod_municipio_ibge
      and d.cod_car is not null and d.cod_car = ea.cod_car
      and (d.data_lavratura is null or ea.data_embargo is null
           or d.data_lavratura >= ea.data_embargo)
  );
$$;


ALTER FUNCTION "public"."embargo_areas_geojson"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."embargos_geojson"() RETURNS "jsonb"
    LANGUAGE "sql" STABLE
    SET "search_path" TO 'public', 'extensions'
    AS $$
  select jsonb_build_object(
    'type', 'FeatureCollection',
    'features', coalesce(jsonb_agg(jsonb_build_object(
      'type', 'Feature',
      'geometry', extensions.st_asgeojson(e.geom)::jsonb,
      'properties', jsonb_build_object(
        'num_auto', e.num_auto,
        'nome_imovel', e.nome_imovel,
        'data_embargo', e.data_embargo,
        'des_infracao', e.des_infracao,
        'tem_area', exists (
          select 1 from embargo_area a
          where a.cod_municipio_ibge = e.cod_municipio_ibge
            and extensions.st_intersects(a.geom, e.geom)
        )
      )
    )), '[]'::jsonb)
  )
  from embargo e;
$$;


ALTER FUNCTION "public"."embargos_geojson"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."escolher_tenant"("p_tenant_id" "uuid") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
begin
  if not exists (
    select 1 from perfil_tenant
    where perfil_id = auth.uid() and tenant_id = p_tenant_id
  ) then
    raise exception 'sem acesso a este tenant' using errcode = '42501';
  end if;

  insert into tenant_ativo (perfil_id, cliente, tenant_id, escolhido_em)
  values (auth.uid(), cliente_da_requisicao(), p_tenant_id, now())
  on conflict (perfil_id, cliente) do update
    set tenant_id = excluded.tenant_id, escolhido_em = excluded.escolhido_em;
end;
$$;


ALTER FUNCTION "public"."escolher_tenant"("p_tenant_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."evidencias_no_mapa"("p_teto" integer DEFAULT 2000) RETURNS "jsonb"
    LANGUAGE "sql" STABLE
    SET "search_path" TO 'public', 'extensions'
    AS $$
  with teto as (select greatest(100, least(coalesce(p_teto, 2000), 5000)) as n),
  todas as (
    select r.id, r.geom, r.tipo, r.texto, r.caminho_armazenamento, r.capturado_em,
           r.precisao_m, o.id as ocorrencia_id, o.alerta_id, o.titulo, pf.nome as autor
    from registro r
    join ocorrencia o on o.id = r.ocorrencia_id
    left join perfil pf on pf.id = r.autor_id
    where r.geom is not null
  ),
  quantas as (select count(*) as n from todas),
  pagina as (select t.* from todas t, teto order by t.capturado_em desc limit (select n from teto))
  select jsonb_build_object(
    'type', 'FeatureCollection',
    'recorte', jsonb_build_object(
      'desenhados', (select count(*) from pagina),
      'no_acervo', (select n from quantas),
      'truncado', (select n from quantas) > (select count(*) from pagina)
    ),
    'features', coalesce((
      select jsonb_agg(jsonb_build_object(
        'type', 'Feature',
        'geometry', extensions.st_asgeojson(p.geom)::jsonb,
        'properties', jsonb_build_object(
          'registro_id', p.id,
          'ocorrencia_id', p.ocorrencia_id,
          'alerta_id', p.alerta_id,
          'tipo', p.tipo,
          'texto', p.texto,
          'caminho', p.caminho_armazenamento,
          'capturado_em', p.capturado_em,
          'precisao_m', p.precisao_m,
          'autor', p.autor,
          'titulo', p.titulo
        )
      )) from pagina p
    ), '[]'::jsonb)
  );
$$;


ALTER FUNCTION "public"."evidencias_no_mapa"("p_teto" integer) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."fechar_vertices"("p_tabela" "text") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions'
    AS $$
begin
  if to_regclass('public.' || p_tabela) is null then
    return;
  end if;
  execute format('alter table public.%I enable row level security', p_tabela);
  execute format('revoke all on public.%I from anon', p_tabela);
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = p_tabela
      and policyname = 'territorio legivel por autenticado'
  ) then
    execute format(
      'create policy "territorio legivel por autenticado" on public.%I for select to authenticated using (true)',
      p_tabela);
  end if;
end;
$$;


ALTER FUNCTION "public"."fechar_vertices"("p_tabela" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."fundir_previsia"("p_cod" "text") RETURNS integer
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions'
    AS $$
begin
  update previsia_carga
     set geojson = (
       select jsonb_build_object('type', 'FeatureCollection', 'features', coalesce(jsonb_agg(
                jsonb_build_object('type', 'Feature',
                                   'properties', jsonb_build_object('classe', u.classe),
                                   'geometry', st_asgeojson(u.geom, 6)::jsonb)
                order by u.classe), '[]'::jsonb))
       from (
         select classe, st_union(geom) as geom
         from (
           select classe, st_makeenvelope(min(x0), min(y0), max(x1), max(y1), 4326) as geom
           from (
             select f.*, linha - row_number() over (partition by classe, c0, c1 order by linha) as bloco
             from (
               select classe, linha, min(coluna) as c0, max(coluna) as c1,
                      min(st_xmin(geom)) as x0, max(st_xmax(geom)) as x1,
                      min(st_ymin(geom)) as y0, max(st_ymax(geom)) as y1
               from (
                 select classe, linha, coluna, geom,
                        coluna - row_number() over (partition by classe, linha order by coluna) as faixa
                 from previsia_celula where cod_municipio_ibge = p_cod
               ) s
               group by classe, linha, faixa
             ) f
           ) r
           group by classe, c0, c1, bloco
         ) retangulo
         group by classe) u)
   where cod_municipio_ibge = p_cod;
  return (select count(*) from previsia_celula where cod_municipio_ibge = p_cod);
end;
$$;


ALTER FUNCTION "public"."fundir_previsia"("p_cod" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."grounding_do_alerta"("p_alerta_id" bigint) RETURNS "jsonb"
    LANGUAGE "sql" STABLE
    SET "search_path" TO 'public', 'extensions'
    AS $$
with a as (
  select al.id, al.geom, al.fonte, al.id_fonte, al.classe, al.data_alerta,
         al.area_ha, al.sensor, al.satelite, ap.cod_imovel
  from alerta al
  left join alerta_prioritario ap on ap.alerta_id = al.id
  where al.id = p_alerta_id
),
imovel as (
  select i.* from imovel_car i join a on i.cod_imovel = a.cod_imovel
),
embargos as (
  select e.*, st_intersects(e.geom, a.geom) as dentro_do_alerta,
         not st_intersects(e.geom, a.geom) as apenas_no_imovel
  from embargo_area e
  join a on st_intersects(e.geom, a.geom)
     or (a.cod_imovel is not null and e.cod_car_norm = normalizar_car(a.cod_imovel))
     or exists (select 1 from imovel i where st_intersects(e.geom, i.geom))
  limit 50
),
desembargos as (
  select d.* from desembargo_area d
  where d.num_embargo_norm in (select num_tad_norm from embargos)
     or d.cod_car_norm in (select normalizar_car(cod_imovel) from a where cod_imovel is not null)
  limit 50
),
autos as (
  select au.* from auto_infracao au
  join a on true
  left join imovel i on true
  where au.geom is not null
    and (st_intersects(au.geom, a.geom) or (i.geom is not null and st_intersects(au.geom, i.geom)))
  limit 50
),
autorizacoes as (
  select s.* from autorizacao_supressao s
  join a on (a.cod_imovel is not null and s.cod_car_norm = normalizar_car(a.cod_imovel))
     or (s.geom is not null and st_intersects(s.geom, a.geom))
  limit 50
)
select jsonb_build_object(
  'alerta', (select to_jsonb(a) - 'geom' from a),
  'imovel', (select to_jsonb(imovel) - 'geom' from imovel),
  'embargos', coalesce((select jsonb_agg(to_jsonb(embargos) - 'geom' - 'cod_car_norm' - 'num_tad_norm') from embargos), '[]'::jsonb),
  'desembargos', coalesce((select jsonb_agg(to_jsonb(desembargos) - 'geom' - 'cod_car_norm' - 'num_embargo_norm') from desembargos), '[]'::jsonb),
  'autos', coalesce((select jsonb_agg(to_jsonb(autos) - 'geom') from autos), '[]'::jsonb),
  'autorizacoes', coalesce((select jsonb_agg(to_jsonb(autorizacoes) - 'geom' - 'cod_car_norm') from autorizacoes), '[]'::jsonb)
)
$$;


ALTER FUNCTION "public"."grounding_do_alerta"("p_alerta_id" bigint) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."ia_liberada"() RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  select (select count(*) from perfil_tenant where perfil_id = auth.uid()) > 1
$$;


ALTER FUNCTION "public"."ia_liberada"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."imoveis_do_municipio"("p_busca" "text" DEFAULT NULL::"text", "p_limite" integer DEFAULT 200, "p_pagina" integer DEFAULT 0) RETURNS TABLE("cod_imovel" "text", "condicao" "text", "tipo_imovel" "text", "area_ha" double precision, "alertas" bigint, "alerta_mais_recente" "date", "autos" bigint, "embargos" bigint, "total_no_municipio" bigint)
    LANGUAGE "sql" STABLE
    SET "search_path" TO 'public', 'extensions'
    AS $$
  with parametros as (
    select greatest(1, least(coalesce(p_limite, 200), 500)) as lim,
           greatest(0, coalesce(p_pagina, 0)) as pag
  ),
  filtrado as (
    select i.cod_imovel, i.condicao, i.tipo_imovel, i.area_ha, i.geom
    from imovel_car i
    where p_busca is null or p_busca = '' or i.cod_imovel ilike '%' || p_busca || '%'
  ),
  total as (select count(*) as n from filtrado),
  -- A página sai daqui, ANTES das quatro subconsultas espaciais. Cruzar antes
  -- de paginar fazia o custo crescer com `offset + limit` em vez de `limit`.
  pagina as (
    select f.* from filtrado f
    order by f.cod_imovel
    limit (select lim from parametros)
    offset (select pag * lim from parametros)
  )
  select
    g.cod_imovel,
    g.condicao,
    g.tipo_imovel,
    g.area_ha,
    (select count(*) from alerta a where st_intersects(a.geom, g.geom)),
    (select max(a.data_alerta) from alerta a where st_intersects(a.geom, g.geom)),
    (select count(*) from auto_infracao ai
      where ai.geom is not null and st_intersects(ai.geom, g.geom)),
    (select count(*) from embargo_area e where st_intersects(e.geom, g.geom)),
    (select n from total)
  from pagina g
  order by g.cod_imovel;
$$;


ALTER FUNCTION "public"."imoveis_do_municipio"("p_busca" "text", "p_limite" integer, "p_pagina" integer) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."imovel_geojson"("p_cod_imovel" "text") RETURNS "jsonb"
    LANGUAGE "sql" STABLE
    SET "search_path" TO 'public', 'extensions'
    AS $$
  select jsonb_build_object(
    'type', 'Feature',
    'geometry', extensions.st_asgeojson(extensions.st_simplifypreservetopology(geom, 0.0001))::jsonb,
    'properties', jsonb_build_object(
      'cod_imovel', cod_imovel,
      'condicao', condicao,
      'area_ha', area_ha,
      'status_imovel', status_imovel
    )
  )
  from imovel_car where cod_imovel = p_cod_imovel;
$$;


ALTER FUNCTION "public"."imovel_geojson"("p_cod_imovel" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."ingerir_alerta"("p_dados" "jsonb") RETURNS integer
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions'
    AS $$
declare v_total integer;
begin
  insert into alerta (fonte, id_fonte, classe, data_alerta, area_ha, sensor, satelite,
                      unidade_conservacao, cod_municipio_ibge, municipio, uf, geom)
  select fonte, id_fonte, classe, data_alerta, area_ha, sensor, satelite,
         unidade_conservacao, cod_municipio_ibge, municipio, uf, geom
  from (
    select r.fonte, r.id_fonte, r.classe, r.data_alerta, r.area_ha, r.sensor, r.satelite,
           r.unidade_conservacao, r.cod_municipio_ibge, r.municipio, r.uf,
           extensions.st_multi(extensions.st_collectionextract(
             extensions.st_makevalid(extensions.st_force2d(
               extensions.st_geomfromgeojson(r.geom::text))), 3)) as geom
    from jsonb_to_recordset(p_dados) as r(
      fonte text, id_fonte text, classe text, data_alerta date, area_ha numeric,
      sensor text, satelite text, unidade_conservacao text,
      cod_municipio_ibge text, municipio text, uf text, geom jsonb)
  ) v
  where v.geom is not null and not extensions.st_isempty(v.geom)
    -- mesmo alerta com gid novo: já está no banco, não entra de novo
    and not exists (
      select 1 from alerta a
      where a.fonte = v.fonte
        and a.assinatura = assinatura_de_alerta(v.geom, v.data_alerta, v.classe)
        and a.id_fonte <> v.id_fonte
    )
  on conflict (fonte, id_fonte) do update set
    classe = excluded.classe,
    data_alerta = excluded.data_alerta,
    area_ha = excluded.area_ha,
    geom = excluded.geom;
  get diagnostics v_total = row_count;
  return v_total;
end;
$$;


ALTER FUNCTION "public"."ingerir_alerta"("p_dados" "jsonb") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."ingerir_auto_infracao"("p_dados" "jsonb") RETURNS integer
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions'
    AS $$
declare v_total integer;
begin
  insert into auto_infracao (num_auto, serie, tipo_auto, des_infracao, tipo_infracao, gravidade,
                             valor, area_ha, data_auto, nome_infrator, cpf_cnpj_infrator,
                             num_processo, cod_municipio_ibge, municipio, uf, geom,
                             fonte, enquadramento, agente, nome_imovel)
  select r.num_auto, r.serie, r.tipo_auto, r.des_infracao, r.tipo_infracao, r.gravidade,
         r.valor, r.area_ha, r.data_auto, r.nome_infrator, r.cpf_cnpj_infrator,
         r.num_processo, r.cod_municipio_ibge, r.municipio, r.uf,
         case when r.latitude is null or r.longitude is null then null
              else extensions.st_setsrid(extensions.st_makepoint(r.longitude, r.latitude), 4326) end,
         coalesce(r.fonte, 'IBAMA'), r.enquadramento, r.agente, r.nome_imovel
  from jsonb_to_recordset(p_dados) as r(
    num_auto text, serie text, tipo_auto text, des_infracao text, tipo_infracao text,
    gravidade text, valor numeric, area_ha numeric, data_auto timestamptz,
    nome_infrator text, cpf_cnpj_infrator text, num_processo text,
    cod_municipio_ibge text, municipio text, uf text,
    latitude double precision, longitude double precision,
    fonte text, enquadramento text, agente text, nome_imovel text);
  get diagnostics v_total = row_count;
  return v_total;
end;
$$;


ALTER FUNCTION "public"."ingerir_auto_infracao"("p_dados" "jsonb") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."ingerir_autorizacao_supressao"("p_dados" "jsonb") RETURNS integer
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions'
    AS $$
declare v_total integer;
begin
  insert into autorizacao_supressao (nro_autorizacao, data_emissao, data_validade, situacao,
                                     detentor, cod_car, area_ha, finalidade,
                                     cod_municipio_ibge, municipio, uf, geom)
  select r.nro_autorizacao, r.data_emissao, r.data_validade, r.situacao,
         r.detentor, r.cod_car, r.area_ha, r.finalidade,
         r.cod_municipio_ibge, r.municipio, r.uf,
         case when r.latitude is null or r.longitude is null then null
              else extensions.st_setsrid(extensions.st_makepoint(r.longitude, r.latitude), 4326) end
  from jsonb_to_recordset(p_dados) as r(
    nro_autorizacao text, data_emissao date, data_validade date, situacao text,
    detentor text, cod_car text, area_ha numeric, finalidade text,
    cod_municipio_ibge text, municipio text, uf text,
    latitude double precision, longitude double precision);
  get diagnostics v_total = row_count;
  return v_total;
end;
$$;


ALTER FUNCTION "public"."ingerir_autorizacao_supressao"("p_dados" "jsonb") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."ingerir_desembargo_area"("p_dados" "jsonb") RETURNS integer
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions'
    AS $$
declare v_total integer;
begin
  insert into desembargo_area (num_desembargo, num_embargo, interessado, nome_imovel, cpf_cnpj,
                               cod_car, motivo, data_lavratura, area_ha, observacao, fonte,
                               cod_municipio_ibge, municipio, uf, geom)
  select num_desembargo, num_embargo, interessado, nome_imovel, cpf_cnpj,
         cod_car, motivo, data_lavratura, area_ha, observacao, fonte,
         cod_municipio_ibge, municipio, uf, geom
  from (
    select r.num_desembargo, r.num_embargo, r.interessado, r.nome_imovel, r.cpf_cnpj,
           r.cod_car, r.motivo, r.data_lavratura, r.area_ha, r.observacao, r.fonte,
           r.cod_municipio_ibge, r.municipio, r.uf,
           extensions.st_multi(extensions.st_collectionextract(
             extensions.st_makevalid(extensions.st_force2d(
               extensions.st_geomfromgeojson(r.geom::text))), 3)) as geom
    from jsonb_to_recordset(p_dados) as r(
      num_desembargo text, num_embargo text, interessado text, nome_imovel text, cpf_cnpj text,
      cod_car text, motivo text, data_lavratura date, area_ha numeric, observacao text,
      fonte text, cod_municipio_ibge text, municipio text, uf text, geom jsonb)
  ) v
  where v.geom is not null and not extensions.st_isempty(v.geom);
  get diagnostics v_total = row_count;
  return v_total;
end;
$$;


ALTER FUNCTION "public"."ingerir_desembargo_area"("p_dados" "jsonb") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."ingerir_embargo"("p_dados" "jsonb") RETURNS integer
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions'
    AS $$
declare v_total integer;
begin
  insert into embargo (num_auto, des_infracao, nome_imovel, cpf_cnpj, data_embargo,
                       cod_municipio_ibge, municipio, uf, geom)
  select r.num_auto, r.des_infracao, r.nome_imovel, r.cpf_cnpj, r.data_embargo,
         r.cod_municipio_ibge, r.municipio, r.uf,
         extensions.st_setsrid(extensions.st_makepoint(r.longitude, r.latitude), 4326)
  from jsonb_to_recordset(p_dados) as r(
    num_auto text, des_infracao text, nome_imovel text, cpf_cnpj text, data_embargo date,
    cod_municipio_ibge text, municipio text, uf text, latitude double precision,
    longitude double precision)
  where r.latitude is not null and r.longitude is not null;
  get diagnostics v_total = row_count;
  return v_total;
end;
$$;


ALTER FUNCTION "public"."ingerir_embargo"("p_dados" "jsonb") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."ingerir_embargo_area"("p_dados" "jsonb") RETURNS integer
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions'
    AS $$
declare v_total integer;
begin
  insert into embargo_area (num_tad, serie_tad, nome_embargado, cpf_cnpj, nome_imovel, tipo_area,
                            des_tad, des_infracao, num_processo, area_embargada_ha, data_embargo,
                            unidade_controle, cod_municipio_ibge, municipio, uf, geom,
                            fonte, cod_car, num_auto, agente)
  select num_tad, serie_tad, nome_embargado, cpf_cnpj, nome_imovel, tipo_area,
         des_tad, des_infracao, num_processo, area_embargada_ha, data_embargo,
         unidade_controle, cod_municipio_ibge, municipio, uf, geom,
         fonte, cod_car, num_auto, agente
  from (
    select r.num_tad, r.serie_tad, r.nome_embargado, r.cpf_cnpj, r.nome_imovel, r.tipo_area,
           r.des_tad, r.des_infracao, r.num_processo, r.area_embargada_ha, r.data_embargo,
           r.unidade_controle, r.cod_municipio_ibge, r.municipio, r.uf,
           coalesce(r.fonte, 'IBAMA') as fonte, r.cod_car, r.num_auto, r.agente,
           extensions.st_multi(extensions.st_collectionextract(
             extensions.st_makevalid(extensions.st_force2d(
               extensions.st_geomfromgeojson(r.geom::text))), 3)) as geom
    from jsonb_to_recordset(p_dados) as r(
      num_tad text, serie_tad text, nome_embargado text, cpf_cnpj text, nome_imovel text,
      tipo_area text, des_tad text, des_infracao text, num_processo text,
      area_embargada_ha numeric, data_embargo date, unidade_controle text,
      cod_municipio_ibge text, municipio text, uf text, geom jsonb,
      fonte text, cod_car text, num_auto text, agente text)
  ) v
  where v.geom is not null and not extensions.st_isempty(v.geom);
  get diagnostics v_total = row_count;
  return v_total;
end;
$$;


ALTER FUNCTION "public"."ingerir_embargo_area"("p_dados" "jsonb") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."ingerir_estrada"("p_dados" "jsonb") RETURNS integer
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions'
    AS $$
declare v_total integer;
begin
  insert into estrada (fonte, id_fonte, classe, nome, confianca, cod_municipio_ibge, geom, custo_m)
  select r.fonte, r.id_fonte, r.classe, r.nome, r.confianca, r.cod_municipio_ibge,
         extensions.st_force2d(extensions.st_geomfromgeojson(r.geom::text)),
         extensions.st_length(extensions.st_force2d(extensions.st_geomfromgeojson(r.geom::text))::extensions.geography)
  from jsonb_to_recordset(p_dados) as r(
    fonte text, id_fonte text, classe text, nome text, confianca numeric,
    cod_municipio_ibge text, geom jsonb)
  where extensions.st_geometrytype(extensions.st_geomfromgeojson(r.geom::text)) = 'ST_LineString';
  get diagnostics v_total = row_count;
  return v_total;
end;
$$;


ALTER FUNCTION "public"."ingerir_estrada"("p_dados" "jsonb") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."ingerir_imovel_car"("p_dados" "jsonb") RETURNS integer
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions'
    AS $$
declare v_total integer;
begin
  insert into imovel_car (cod_imovel, status_imovel, condicao, tipo_imovel, area_ha,
                          dat_criacao, dat_atualizacao, cod_municipio_ibge, municipio, uf, geom)
  select cod_imovel, status_imovel, condicao, tipo_imovel, area_ha,
         dat_criacao, dat_atualizacao, cod_municipio_ibge, municipio, uf, geom
  from (
    select r.cod_imovel, r.status_imovel, r.condicao, r.tipo_imovel, r.area_ha,
           r.dat_criacao, r.dat_atualizacao, r.cod_municipio_ibge, r.municipio, r.uf,
           extensions.st_multi(extensions.st_collectionextract(
             extensions.st_makevalid(extensions.st_force2d(
               extensions.st_geomfromgeojson(r.geom::text))), 3)) as geom
    from jsonb_to_recordset(p_dados) as r(
      cod_imovel text, status_imovel text, condicao text, tipo_imovel text, area_ha numeric,
      dat_criacao date, dat_atualizacao date, cod_municipio_ibge text, municipio text, uf text,
      geom jsonb)
  ) v
  where v.geom is not null and not extensions.st_isempty(v.geom)
  on conflict (cod_imovel) do update set
    status_imovel = excluded.status_imovel,
    condicao = excluded.condicao,
    area_ha = excluded.area_ha,
    dat_atualizacao = excluded.dat_atualizacao,
    geom = excluded.geom;
  get diagnostics v_total = row_count;
  return v_total;
end;
$$;


ALTER FUNCTION "public"."ingerir_imovel_car"("p_dados" "jsonb") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."ingerir_limite_municipal"("p_cod" "text", "p_geom" "jsonb") RETURNS integer
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions'
    AS $$
declare v_geom extensions.geometry;
begin
  v_geom := extensions.st_multi(extensions.st_collectionextract(
    extensions.st_makevalid(extensions.st_force2d(
      extensions.st_setsrid(extensions.st_geomfromgeojson(p_geom::text), 4326))), 3));
  insert into limite_municipal (cod_municipio_ibge, geom, geom_simples, atualizado_em)
  values (p_cod, v_geom,
          extensions.st_simplifypreservetopology(v_geom, 0.0001), now())
  on conflict (cod_municipio_ibge) do update
    set geom = excluded.geom,
        geom_simples = excluded.geom_simples,
        atualizado_em = excluded.atualizado_em;
  return 1;
end;
$$;


ALTER FUNCTION "public"."ingerir_limite_municipal"("p_cod" "text", "p_geom" "jsonb") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."ingerir_previsia_celulas"("p_cod" "text", "p_origem_lon" double precision, "p_origem_lat" double precision, "p_passo_lon" double precision, "p_passo_lat" double precision, "p_celulas" "jsonb") RETURNS integer
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions'
    AS $$
declare
  v_total integer;
begin
  insert into previsia_celula (cod_municipio_ibge, linha, coluna, valor, classe, geom)
  select p_cod, (c->>0)::int, (c->>1)::int, (c->>2)::real, (c->>3)::smallint,
         st_makeenvelope(
           p_origem_lon + (c->>1)::int * p_passo_lon,
           p_origem_lat - ((c->>0)::int + 1) * p_passo_lat,
           p_origem_lon + ((c->>1)::int + 1) * p_passo_lon,
           p_origem_lat - (c->>0)::int * p_passo_lat,
           4326)
  from jsonb_array_elements(p_celulas) c
  on conflict (cod_municipio_ibge, linha, coluna) do update
    set valor = excluded.valor, classe = excluded.classe, geom = excluded.geom;
  get diagnostics v_total = row_count;
  return v_total;
end;
$$;


ALTER FUNCTION "public"."ingerir_previsia_celulas"("p_cod" "text", "p_origem_lon" double precision, "p_origem_lat" double precision, "p_passo_lon" double precision, "p_passo_lat" double precision, "p_celulas" "jsonb") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."iniciar_carga"("p_origem" "text" DEFAULT NULL::"text") RETURNS bigint
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'interno', 'extensions'
    AS $$
declare
  v_id bigint;
begin
  -- Carga órfã de execução que morreu sem fechar. Fecha com a hora de agora
  -- para não inventar duração.
  update interno.carga_etl
     set terminada_em = now()
   where terminada_em is null
     and iniciada_em < now() - interval '30 minutes';

  -- Trava de TRANSAÇÃO, não de sessão: vale até o commit desta função, que é
  -- quando o carimbo abaixo passa a existir para todo mundo.
  if not pg_try_advisory_xact_lock(20260815) then
    return null;
  end if;

  insert into interno.carga_etl (origem) values (p_origem) returning id into v_id;
  return v_id;
end;
$$;


ALTER FUNCTION "public"."iniciar_carga"("p_origem" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."intervalo_tipico_do_deter"("p_dias" integer DEFAULT 365) RETURNS TABLE("cod_municipio_ibge" "text", "intervalos" bigint, "p90_dias" numeric, "maior_dias" integer)
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions'
    AS $$
  with dias as (
    select distinct a.cod_municipio_ibge, a.data_alerta
      from alerta a
     where a.fonte = 'DETER'
       and a.data_alerta >= current_date - p_dias
  ),
  vaos as (
    select d.cod_municipio_ibge,
           d.data_alerta - lag(d.data_alerta) over (
             partition by d.cod_municipio_ibge order by d.data_alerta
           ) as vao
      from dias d
  )
  select v.cod_municipio_ibge,
         count(v.vao)                                                  as intervalos,
         round(percentile_cont(0.9) within group (order by v.vao)::numeric, 1) as p90_dias,
         max(v.vao)                                                    as maior_dias
    from vaos v
   where v.vao is not null
   group by v.cod_municipio_ibge;
$$;


ALTER FUNCTION "public"."intervalo_tipico_do_deter"("p_dias" integer) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."inventario_das_evidencias"() RETURNS TABLE("caminho" "text", "tamanho" bigint, "criado_em" timestamp with time zone, "etag" "text")
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'storage', 'extensions'
    AS $$
  select o.name,
         (o.metadata->>'size')::bigint,
         o.created_at,
         o.metadata->>'eTag'
    from storage.objects o
   where o.bucket_id = 'evidencias'
   order by o.name;
$$;


ALTER FUNCTION "public"."inventario_das_evidencias"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."juntar_ocorrencias"("p_principal" "uuid", "p_outras" "uuid"[], "p_cabecalho" "jsonb" DEFAULT '{}'::"jsonb") RETURNS "uuid"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions'
    AS $$
declare
  meu_id   uuid := auth.uid();
  meu_tnt  uuid := meu_tenant();
  cab      jsonb := coalesce(p_cabecalho, '{}'::jsonb);
  todas    uuid[];
  princ    ocorrencia%rowtype;
  c_princ  constatacao%rowtype;
  c_fonte  constatacao%rowtype;
  antes    jsonb;
  criada   uuid;
  juncao   uuid;
  movidos  integer;
  notas    uuid[] := '{}';
  k        text;
begin
  if meu_id is null or meu_tnt is null then
    raise exception 'sem sessao ou sem perfil neste orgao';
  end if;
  if not sou_coordenador() then
    raise exception 'so a coordenacao junta ocorrencias';
  end if;
  if p_principal is null or p_outras is null or cardinality(p_outras) = 0 then
    raise exception 'escolha a principal e ao menos uma ocorrencia para juntar';
  end if;
  if p_principal = any (p_outras) then
    raise exception 'a principal nao entra na lista das outras';
  end if;
  if (select count(distinct x) from unnest(p_outras) x) <> cardinality(p_outras) then
    raise exception 'ocorrencia repetida na lista';
  end if;
  todas := p_principal || p_outras;

  -- trava as linhas: duas junções ao mesmo tempo não cruzam
  perform 1 from ocorrencia where id = any (todas) order by id for update;

  select * into princ from ocorrencia where id = p_principal and tenant_id = meu_tnt;
  if not found then
    raise exception 'ocorrencia principal nao encontrada neste orgao';
  end if;
  if princ.incorporada_a is not null then
    raise exception 'a principal ja foi juntada a outra';
  end if;
  if (select count(*) from ocorrencia where id = any (p_outras) and tenant_id = meu_tnt)
     <> cardinality(p_outras) then
    raise exception 'ocorrencia nao encontrada neste orgao';
  end if;
  if exists (select 1 from ocorrencia where id = any (p_outras) and incorporada_a is not null) then
    raise exception 'ocorrencia ja juntada a outra';
  end if;
  -- um nível só: quem já recebeu outras só entra como principal
  if exists (select 1 from ocorrencia where incorporada_a = any (p_outras)) then
    raise exception 'ocorrencia que recebeu outras so entra como principal';
  end if;

  for k in select jsonb_object_keys(cab) loop
    if k not in ('tipo', 'area', 'nota', 'car') then
      raise exception 'campo de cabecalho desconhecido: %', k;
    end if;
    -- nota aceita 'todas': a da principal fica, cada outra vira nota separada
    continue when k = 'nota' and cab ->> k = 'todas';
    if not ((cab ->> k)::uuid = any (todas)) then
      raise exception 'o valor de % precisa vir de uma das ocorrencias juntadas', k;
    end if;
  end loop;

  select * into c_princ from constatacao
   where ocorrencia_id = p_principal order by atualizado_em_dispositivo desc limit 1;
  antes := jsonb_build_object(
    'constatacao_id',   c_princ.id,
    'tipo_dano',        c_princ.tipo_dano,
    'tipo_outro',       c_princ.campos_extras -> 'tipo_outro',
    'area_estimada_ha', c_princ.area_estimada_ha,
    'descricao',        c_princ.descricao,
    'cod_imovel',       princ.cod_imovel,
    'status',           princ.status);

  if cab ?| array['tipo', 'area', 'nota'] then
    -- ficha nova só se algum campo vai para ela ('todas' cria registros)
    if c_princ.id is null and (cab ?| array['tipo', 'area'] or cab ->> 'nota' <> 'todas') then
      criada := gen_random_uuid();
      insert into constatacao (
        id, tenant_id, ocorrencia_id, autor_id, criado_em_dispositivo, atualizado_em_dispositivo)
      values (criada, meu_tnt, p_principal, meu_id, now(), now());
      c_princ.id := criada;
    end if;
    foreach k in array array['tipo', 'area', 'nota'] loop
      continue when not cab ? k;
      -- 'todas': a nota da principal fica na ficha dela, e a de cada outra
      -- vira um registro de nota separado, com a hora em que foi escrita, para
      -- a linha do tempo e o relatório ordenarem. Sem nome de autor no texto:
      -- quem assina é um só (o autor_id do registro guarda quem escreveu).
      if k = 'nota' and cab ->> k = 'todas' then
        with criados as (
          insert into registro (
            id, ocorrencia_id, ocorrencia_origem_id, tenant_id, autor_id, tipo, texto,
            geom, precisao_m, capturado_em, criado_em_dispositivo, atualizado_em_dispositivo)
          select gen_random_uuid(), p_principal, o.id, meu_tnt, n.autor_id, 'nota', n.descricao,
                 n.geom, n.precisao_m, coalesce(n.criado_em_dispositivo, o.criado_em_dispositivo),
                 coalesce(n.criado_em_dispositivo, o.criado_em_dispositivo), now()
            from unnest(p_outras) as x(id)
            join ocorrencia o on o.id = x.id
            cross join lateral (
              select c.descricao, c.autor_id, c.geom, c.precisao_m, c.criado_em_dispositivo
                from constatacao c where c.ocorrencia_id = o.id
               order by c.atualizado_em_dispositivo desc limit 1) n
           where nullif(btrim(n.descricao), '') is not null
          returning id)
        select coalesce(array_agg(id), '{}') into notas from criados;
        continue;
      end if;
      select * into c_fonte from constatacao
       where ocorrencia_id = (cab ->> k)::uuid order by atualizado_em_dispositivo desc limit 1;
      if k = 'tipo' then
        update constatacao set
          tipo_dano = c_fonte.tipo_dano,
          campos_extras = case
            when c_fonte.campos_extras ? 'tipo_outro'
              then coalesce(campos_extras, '{}'::jsonb)
                   || jsonb_build_object('tipo_outro', c_fonte.campos_extras -> 'tipo_outro')
            else campos_extras - 'tipo_outro' end
         where id = c_princ.id;
      elsif k = 'area' then
        update constatacao set area_estimada_ha = c_fonte.area_estimada_ha where id = c_princ.id;
      else
        update constatacao set descricao = c_fonte.descricao where id = c_princ.id;
      end if;
    end loop;
    -- relógio novo: edição antiga que ainda esteja na fila de um aparelho perde
    update constatacao set atualizado_em_dispositivo = now() where id = c_princ.id;
  end if;

  update ocorrencia set
    cod_imovel = case when cab ? 'car'
                      then (select o.cod_imovel from ocorrencia o where o.id = (cab ->> 'car')::uuid)
                      else cod_imovel end,
    -- recebeu prova nova: volta a estar aberta
    status = 'aberta',
    atualizado_em_dispositivo = now()
   where id = p_principal;

  update registro set ocorrencia_origem_id = coalesce(ocorrencia_origem_id, ocorrencia_id),
                      ocorrencia_id = p_principal
   where ocorrencia_id = any (p_outras);
  get diagnostics movidos = row_count;
  update trilha set ocorrencia_origem_id = coalesce(ocorrencia_origem_id, ocorrencia_id),
                    ocorrencia_id = p_principal
   where ocorrencia_id = any (p_outras);
  update autuado set ocorrencia_origem_id = coalesce(ocorrencia_origem_id, ocorrencia_id),
                     ocorrencia_id = p_principal
   where ocorrencia_id = any (p_outras);

  update ocorrencia set incorporada_a = p_principal, incorporada_em = now(), incorporada_por = meu_id
   where id = any (p_outras);

  insert into interno.juncao_ocorrencia (
    tenant_id, principal_id, outras, cabecalho_antes, cabecalho_escolhido, constatacao_criada,
    notas_criadas, feita_por)
  values (meu_tnt, p_principal, p_outras, antes, cab, criada, notas, meu_id)
  returning id into juncao;

  perform registrar_auditoria('edicao', 'ocorrencia', p_principal::text, jsonb_build_object(
    'operacao', 'juncao', 'juncao', juncao, 'outras', to_jsonb(p_outras),
    'registros_movidos', movidos, 'cabecalho', cab));

  return juncao;
end;
$$;


ALTER FUNCTION "public"."juntar_ocorrencias"("p_principal" "uuid", "p_outras" "uuid"[], "p_cabecalho" "jsonb") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."limpar_camada"("p_tabela" "text", "p_cod_municipio" "text", "p_fonte" "text" DEFAULT NULL::"text") RETURNS integer
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions'
    AS $_$
declare v_total integer;
begin
  if p_tabela not in ('auto_infracao', 'embargo', 'embargo_area', 'autorizacao_supressao',
                      'estrada', 'desembargo_area') then
    raise exception 'camada não permitida: %', p_tabela;
  end if;
  if p_fonte is null then
    execute format('delete from %I where cod_municipio_ibge = $1', p_tabela) using p_cod_municipio;
  else
    execute format('delete from %I where cod_municipio_ibge = $1 and fonte = $2', p_tabela)
      using p_cod_municipio, p_fonte;
  end if;
  get diagnostics v_total = row_count;
  return v_total;
end;
$_$;


ALTER FUNCTION "public"."limpar_camada"("p_tabela" "text", "p_cod_municipio" "text", "p_fonte" "text") OWNER TO "postgres";

SET default_tablespace = '';

SET default_table_access_method = "heap";


CREATE TABLE IF NOT EXISTS "public"."alerta_feedback" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "tenant_id" "uuid" NOT NULL,
    "alerta_gid" bigint NOT NULL,
    "autor_id" "uuid" NOT NULL,
    "categoria" "text" NOT NULL,
    "texto" "text",
    "criado_em" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "alerta_feedback_categoria_check" CHECK (("categoria" = ANY (ARRAY['lugar_errado'::"text", 'area_nao_confere'::"text", 'ja_verificado'::"text", 'imovel_errado'::"text", 'outro'::"text"])))
);

ALTER TABLE ONLY "public"."alerta_feedback" FORCE ROW LEVEL SECURITY;


ALTER TABLE "public"."alerta_feedback" OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."listar_feedback_alertas"() RETURNS SETOF "public"."alerta_feedback"
    LANGUAGE "sql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  select f.* from alerta_feedback f
  where f.tenant_id = meu_tenant()
  order by f.criado_em desc;
$$;


ALTER FUNCTION "public"."listar_feedback_alertas"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."meu_municipio"() RETURNS "text"
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  select t.cod_municipio_ibge from tenant t where t.id = meu_tenant()
$$;


ALTER FUNCTION "public"."meu_municipio"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."meu_tenant"() RETURNS "uuid"
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  select case
    when coalesce((auth.jwt() -> 'app_metadata' ->> 'senha_provisoria')::boolean, false) then null
    when exists (select 1 from perfil where id = auth.uid() and not ativo) then null
    else coalesce(
      (select ta.tenant_id
         from tenant_ativo ta
         join perfil_tenant pt on pt.perfil_id = ta.perfil_id and pt.tenant_id = ta.tenant_id
        where ta.perfil_id = auth.uid()
          and ta.cliente = cliente_da_requisicao()),
      (select tenant_id from perfil where id = auth.uid())
    )
  end
$$;


ALTER FUNCTION "public"."meu_tenant"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."meus_tenants"() RETURNS TABLE("id" "uuid", "nome" "text", "slug" "text", "cod_municipio_ibge" "text", "ativo" boolean)
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  select t.id, t.nome, t.slug, t.cod_municipio_ibge, t.id = meu_tenant() as ativo
  from perfil_tenant pt
  join tenant t on t.id = pt.tenant_id
  where pt.perfil_id = auth.uid()
  order by t.nome
$$;


ALTER FUNCTION "public"."meus_tenants"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."montar_resumo"("p_fonte_alerta" "text", "p_classe" "text", "p_area_ha" numeric, "p_data" "date", "p_dias" integer, "p_cod_imovel" "text", "p_condicao" "text", "p_qtd_imoveis" integer, "p_embargo_no_alerta" boolean, "p_fonte_embargo" "text", "p_motivo_embargo" "text", "p_tem_embargo" boolean, "p_embargo_apos" boolean, "p_qtd_autos" integer, "p_qtd_autos_apos" integer, "p_autos_ibama" integer, "p_autos_semma" integer, "p_embargos_ibama" integer, "p_embargos_semma" integer, "p_tem_autorizacao" boolean, "p_qtd_sinaflor" integer) RETURNS "text"
    LANGUAGE "sql" IMMUTABLE
    SET "search_path" TO 'public', 'extensions'
    AS $$
  select concat(
    'Alerta de ', classe_legivel(p_classe), ' com ', round(p_area_ha, 1), ' ha, detectado pelo ',
    coalesce(p_fonte_alerta, 'DETER'), ' em ', to_char(p_data, 'DD/MM/YYYY'), ', ',
    case when p_dias = 0 then 'hoje. ' when p_dias = 1 then 'ontem. ' else 'há ' || p_dias || ' dias. ' end,
    case
      when p_cod_imovel is null then
        'O polígono não cai dentro de nenhum imóvel com CAR cadastrado, então não há proprietário declarado para cruzar. '
      else
        'Cai dentro do imóvel ' || p_cod_imovel || ', que no CAR está como "'
        || lower(coalesce(p_condicao, 'situação não informada')) || '". '
        || case when p_qtd_imoveis > 1
                then '(O polígono cruza ' || p_qtd_imoveis || ' imóveis com CAR; a análise cobre o de maior sobreposição.) '
                else '' end
    end,
    case
      when p_embargo_no_alerta then
        'O polígono do alerta cai dentro de área embargada '
        || case when p_fonte_embargo = 'SEMMA' then 'pela própria secretaria (SEMMA)' else 'pelo IBAMA' end
        || '. Motivo registrado no embargo: '
        || coalesce(nullif(trim(p_motivo_embargo), ''), 'não informado no cadastro') || '. '
        || 'Desmatar de novo em área já embargada agrava o caso. '
      when p_tem_embargo then
        'O alerta em si não cai em área embargada, mas o imóvel tem embargo registrado. '
      when (p_embargos_ibama + p_embargos_semma) = 0 then
        'Não há área embargada carregada para este município, então o embargo não foi conferido. '
      else
        'Conferi as ' || (p_embargos_ibama + p_embargos_semma) || ' áreas embargadas do município ('
        || p_embargos_ibama || ' do IBAMA'
        || case when p_embargos_semma > 0 then ', ' || p_embargos_semma || ' da secretaria' else '' end
        || '): '
        || case when p_cod_imovel is null then 'o alerta não cai em nenhuma delas. '
                else 'nem o alerta nem o imóvel aparecem. ' end
    end,
    case when p_embargo_apos then
      'Há embargo lavrado neste local depois da data do alerta: a ocorrência pode já ter sido fiscalizada. '
    else '' end,
    case
      when p_cod_imovel is null then
        'Sem imóvel de referência não dá para conferir autuação anterior nem licença: a checagem em campo é a única saída. '
      else
        case when (p_autos_ibama + p_autos_semma) = 0 then
          'Não há auto de infração com coordenada carregado para este município, então a reincidência não foi conferida. '
        else
          'Conferi os ' || (p_autos_ibama + p_autos_semma) || ' autos de infração com coordenada ('
          || p_autos_ibama || ' federais do PAMGIA'
          || case when p_autos_semma > 0 then ', ' || p_autos_semma || ' da secretaria' else '' end
          || '): '
          || case when p_qtd_autos = 1 then '1 anterior ao alerta incide neste imóvel, ou seja, é reincidência. '
                  when p_qtd_autos > 1 then p_qtd_autos || ' anteriores ao alerta incidem neste imóvel, ou seja, é reincidência. '
                  else 'nenhum anterior ao alerta incide neste imóvel. ' end
          || case when p_qtd_autos_apos = 1 then 'Depois do alerta houve 1 autuação no imóvel: o alerta pode já ter sido trabalhado. '
                  when p_qtd_autos_apos > 1 then 'Depois do alerta houve ' || p_qtd_autos_apos || ' autuações no imóvel: o alerta pode já ter sido trabalhado. '
                  else '' end
          || '(As bases são parciais: ausência aqui não prova que nunca houve autuação.) '
        end
        -- A licença só pode ser afirmada quando existe base para afirmar. Zero
        -- autorização carregada não é "não há licença", é "não foi conferido".
        || case
             when p_tem_autorizacao then
               'Atenção: o SINAFLOR mostra autorização de supressão emitida antes do alerta e vigente na data, então o corte pode ser legal. '
             when coalesce(p_qtd_sinaflor, 0) = 0 then
               'Não há autorização do SINAFLOR carregada para este município: a licença de supressão NÃO foi conferida. '
             else
               'Conferi as ' || p_qtd_sinaflor || ' autorizações do SINAFLOR carregadas para o município: nenhuma vigente na data do alerta incide neste imóvel. '
           end
        -- Ressalva que faltava: o buraco de licença que causa o falso positivo
        -- descrito pela fiscalização é o municipal, e ele não está em base nenhuma.
        || 'O SINAFLOR cobre supressão federal; a licença municipal e a estadual não estão nesta checagem. '
    end
  );
$$;


ALTER FUNCTION "public"."montar_resumo"("p_fonte_alerta" "text", "p_classe" "text", "p_area_ha" numeric, "p_data" "date", "p_dias" integer, "p_cod_imovel" "text", "p_condicao" "text", "p_qtd_imoveis" integer, "p_embargo_no_alerta" boolean, "p_fonte_embargo" "text", "p_motivo_embargo" "text", "p_tem_embargo" boolean, "p_embargo_apos" boolean, "p_qtd_autos" integer, "p_qtd_autos_apos" integer, "p_autos_ibama" integer, "p_autos_semma" integer, "p_embargos_ibama" integer, "p_embargos_semma" integer, "p_tem_autorizacao" boolean, "p_qtd_sinaflor" integer) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."montar_topologia"("p_cod_municipio" "text", "p_tolerancia" double precision DEFAULT 0.00005) RETURNS integer
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions'
    SET "statement_timeout" TO '600s'
    AS $$
declare v_total integer;
begin
  perform extensions.pgr_createTopology(
    'public.estrada', p_tolerancia, 'geom', 'id', 'source', 'target',
    rows_where := format('cod_municipio_ibge = %L', p_cod_municipio)
  );
  perform fechar_vertices('estrada_vertices_pgr');
  select count(*) into v_total from estrada
  where cod_municipio_ibge = p_cod_municipio and source is not null;
  return v_total;
end;
$$;


ALTER FUNCTION "public"."montar_topologia"("p_cod_municipio" "text", "p_tolerancia" double precision) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."montar_topologia_nodada"("p_cod_municipio" "text") RETURNS integer
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions'
    SET "statement_timeout" TO '600s'
    AS $$
declare
  v_base bigint;
  v_total integer;
  v_principal bigint;
begin
  select coalesce(max(id), 0) into v_base from estrada_nodada_vertices_pgr;

  insert into estrada_nodada_vertices_pgr (id, the_geom, chave)
  select v_base + row_number() over (), p.geom, p.chave
  from (
    select distinct on (chave_do_ponto(p)) chave_do_ponto(p) as chave, p as geom
    from (
      select extensions.st_startpoint(geom) as p from estrada_nodada
       where cod_municipio_ibge = p_cod_municipio
      union all
      select extensions.st_endpoint(geom) from estrada_nodada
       where cod_municipio_ibge = p_cod_municipio
    ) t
  ) p
  where not exists (
    select 1 from estrada_nodada_vertices_pgr v where v.chave = p.chave
  );

  update estrada_nodada e
     set source = vs.id, target = vt.id
    from estrada_nodada_vertices_pgr vs, estrada_nodada_vertices_pgr vt
   where e.cod_municipio_ibge = p_cod_municipio
     and vs.chave = chave_do_ponto(extensions.st_startpoint(e.geom))
     and vt.chave = chave_do_ponto(extensions.st_endpoint(e.geom));

  -- pgr_connectedComponents numera o componente pelo menor id de nó dentro
  -- dele, e os ids de vértice são globais, então não há colisão entre
  -- municípios mesmo com a tabela de vértices sendo compartilhada.
  create temporary table if not exists componente_tmp (node bigint, component bigint) on commit drop;
  delete from componente_tmp where true;  -- o "where true" é exigência do guard do banco contra delete sem filtro
  insert into componente_tmp
  select node, component from extensions.pgr_connectedComponents(
    format('select id, source, target, peso as cost, peso as reverse_cost
            from estrada_nodada where cod_municipio_ibge = %L and source is not null',
           p_cod_municipio));

  update estrada_nodada_vertices_pgr v
     set componente = c.component, principal = false
    from componente_tmp c where c.node = v.id;

  select component into v_principal
  from componente_tmp group by component order by count(*) desc limit 1;

  update estrada_nodada_vertices_pgr
     set principal = true
   where componente = v_principal;

  perform fechar_vertices('estrada_nodada_vertices_pgr');

  select count(*) into v_total from estrada_nodada
   where cod_municipio_ibge = p_cod_municipio and source is not null;
  return v_total;
end;
$$;


ALTER FUNCTION "public"."montar_topologia_nodada"("p_cod_municipio" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."nodar_bloco"("p_cod_municipio" "text", "p_indice" integer, "p_lado" integer) RETURNS integer
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions'
    SET "statement_timeout" TO '300s'
    AS $$
declare
  v_caixa extensions.geometry;
  v_x0 double precision; v_y0 double precision;
  v_x1 double precision; v_y1 double precision;
  v_dx double precision; v_dy double precision;
  v_base bigint;
  v_total integer;
begin
  select extensions.st_xmin(c), extensions.st_ymin(c), extensions.st_xmax(c), extensions.st_ymax(c)
    into v_x0, v_y0, v_x1, v_y1
  from (select extensions.st_extent(geom)::extensions.geometry as c
        from estrada where cod_municipio_ibge = p_cod_municipio) e;
  if v_x0 is null then
    return 0;
  end if;

  -- Folga de um décimo de célula na borda externa da grade: sem ela, uma linha
  -- que encosta no extremo do envelope fica de fora por arredondamento.
  v_dx := (v_x1 - v_x0) / p_lado;
  v_dy := (v_y1 - v_y0) / p_lado;
  v_caixa := extensions.st_setsrid(extensions.st_makeenvelope(
      v_x0 + (p_indice % p_lado) * v_dx - v_dx / 10,
      v_y0 + (p_indice / p_lado) * v_dy - v_dy / 10,
      v_x0 + (p_indice % p_lado + 1) * v_dx + v_dx / 10,
      v_y0 + (p_indice / p_lado + 1) * v_dy + v_dy / 10
    ), 4326);

  select coalesce(max(id), 0) into v_base from estrada_nodada;

  insert into estrada_nodada (id, cod_municipio_ibge, geom, custo_m, fonte, peso)
  select v_base + row_number() over (),
         p_cod_municipio,
         n.geom,
         extensions.st_length(n.geom::extensions.geography),
         o.fonte,
         extensions.st_length(n.geom::extensions.geography) * penalidade_da_fonte(o.fonte)
  from (
    select (extensions.st_dump(extensions.st_node(extensions.st_collect(c.geom)))).geom as geom
    from (
      select (extensions.st_dump(extensions.st_intersection(e.geom, v_caixa))).geom as geom
      from estrada e
      where e.cod_municipio_ibge = p_cod_municipio
        and e.geom && v_caixa
    ) c
    where extensions.st_geometrytype(c.geom) = 'ST_LineString'
      and extensions.st_numpoints(c.geom) > 1
  ) n
  -- ST_Node devolve geometria sem atributo: depois de nodar não se sabe de qual
  -- linha cada segmento veio. Como ST_Node só PARTE, nunca move, o segmento
  -- está em cima da linha que o originou e o dono se recupera pelo vizinho mais
  -- próximo do ponto médio.
  cross join lateral (
    select e.fonte
    from estrada e
    where e.cod_municipio_ibge = p_cod_municipio
    order by e.geom <-> extensions.st_lineinterpolatepoint(n.geom, 0.5)
    limit 1
  ) o
  -- Linha em cima da borda entra nas duas células vizinhas. Aresta paralela
  -- repetida não atrapalha o Dijkstra, mas duplicar quilometragem atrapalha o
  -- número que o fiscal lê, então o que já existe idêntico fica de fora.
  where not exists (
    select 1 from estrada_nodada x
    where x.cod_municipio_ibge = p_cod_municipio
      and x.geom operator(extensions.&&) n.geom
      and extensions.st_equals(x.geom, n.geom)
  );
  get diagnostics v_total = row_count;
  return v_total;
end;
$$;


ALTER FUNCTION "public"."nodar_bloco"("p_cod_municipio" "text", "p_indice" integer, "p_lado" integer) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."normalizar_car"("p_texto" "text") RETURNS "text"
    LANGUAGE "sql" IMMUTABLE
    SET "search_path" TO 'public'
    AS $_$
  select case
    when upper(replace(trim(p_texto), '.', '')) ~ '^[A-Z]{2}-[0-9]{7}-[0-9A-F]{32}$'
      then upper(replace(trim(p_texto), '.', ''))
    else null
  end;
$_$;


ALTER FUNCTION "public"."normalizar_car"("p_texto" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."normalizar_termo"("p_texto" "text") RETURNS "text"
    LANGUAGE "sql" IMMUTABLE
    SET "search_path" TO 'public'
    AS $_$
  select m[1] || '/' || m[2] || m[3]
  from (
    select regexp_match(
      upper(translate(coalesce(p_texto, ''), 'ÉÈ :-', 'EE')),
      '^0*(\d+)/(\d{4}).*?([A-Z]\d+)$'
    ) as m
  ) t
  where m is not null;
$_$;


ALTER FUNCTION "public"."normalizar_termo"("p_texto" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."ocorrencias_abertas_perto"("p_lat" double precision, "p_lon" double precision, "p_raio_m" integer DEFAULT 300, "p_horas" integer DEFAULT 12) RETURNS TABLE("id" "uuid", "titulo" "text", "autor_nome" "text", "tipo_dano" "public"."tipo_dano", "tipo_outro" "text", "cod_imovel" "text", "criada_em" timestamp with time zone, "distancia_m" integer, "registros" "jsonb")
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions'
    AS $$
  with aqui as (
    select st_setsrid(st_makepoint(p_lon, p_lat), 4326)::geography as g
  ), oc as (
    select o.*, interno.ponto_da_ocorrencia(o.id)::geography as lugar
      from ocorrencia o
     where o.tenant_id = meu_tenant()
       and o.autor_id <> auth.uid()
       and o.status = 'aberta'
       and o.arquivada_em is null
       and o.incorporada_a is null
       and o.criado_em_dispositivo >= now() - make_interval(hours => least(greatest(p_horas, 1), 48))
  )
  select oc.id, oc.titulo, p.nome, c.tipo_dano, c.campos_extras ->> 'tipo_outro',
         oc.cod_imovel, oc.criado_em_dispositivo,
         round(st_distance(oc.lugar, aqui.g))::integer,
         -- quantos registros de cada tipo ela já tem: o aparelho não baixa a
         -- ocorrência do colega, e sem isso ela aparece vazia para quem chega
         coalesce((select jsonb_object_agg(r.tipo, r.n)
                     from (select r.tipo, count(*) as n from registro r
                            where r.ocorrencia_id = oc.id group by r.tipo) r), '{}'::jsonb)
    from oc
    cross join aqui
    join perfil p on p.id = oc.autor_id
    left join lateral (
      select c.tipo_dano, c.campos_extras from constatacao c
       where c.ocorrencia_id = oc.id order by c.atualizado_em_dispositivo desc limit 1) c on true
   where auth.uid() is not null
     and st_dwithin(oc.lugar, aqui.g, least(greatest(p_raio_m, 10), 2000))
   order by 8
   limit 5
$$;


ALTER FUNCTION "public"."ocorrencias_abertas_perto"("p_lat" double precision, "p_lon" double precision, "p_raio_m" integer, "p_horas" integer) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."pacote_de_alertas"("p_meses" integer DEFAULT 6) RETURNS "jsonb"
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions'
    AS $$
  with eu as (
    select meu_municipio() as m
  ),
  corte as (
    select (select max(data_alerta) from alerta_prioritario, eu
             where cod_municipio_ibge = eu.m) as ate,
           greatest(1, least(coalesce(p_meses, 6), 24)) as meses
  ),
  janela as (
    select p.*, a.geom
    from alerta_prioritario p
    join alerta a on a.id = p.alerta_id, corte, eu
    where p.cod_municipio_ibge = eu.m
      and p.data_alerta is not null
      and p.data_alerta >= corte.ate - (corte.meses * interval '1 month')
  ),
  imoveis as (
    select i.cod_imovel, i.geom, x.alerta_ids,
           jsonb_strip_nulls(jsonb_build_object(
             'status', i.status_imovel,
             'condicao', i.condicao,
             'tipo', i.tipo_imovel,
             'area_ha', round(i.area_ha, 2),
             'atualizado_em', i.dat_atualizacao
           )) as detalhe
    from (select cod_imovel, array_agg(distinct alerta_id) as alerta_ids
          from janela where cod_imovel is not null group by cod_imovel) x
    join imovel_car i on i.cod_imovel = x.cod_imovel
  ),
  -- Embargo entra pelo alerta (cruza o polígono) ou pelo imóvel dele. Duas
  -- junções separadas, cada uma com índice espacial: com `or exists` o
  -- planejador fazia produto cartesiano e Paragominas estourava o timeout.
  embargo_alerta as (
    select e.id, j.alerta_id
    from embargo_area e, eu, janela j
    where e.cod_municipio_ibge = eu.m and extensions.st_intersects(e.geom, j.geom)
    union
    select e.id, unnest(i.alerta_ids)
    from embargo_area e, eu, imoveis i
    where e.cod_municipio_ibge = eu.m and extensions.st_intersects(e.geom, i.geom)
  ),
  embargos as (
    select e.id, coalesce(e.num_tad, e.num_auto, 'sem numero') as rotulo, e.fonte,
           e.data_embargo::date as data, e.geom,
           array_agg(distinct x.alerta_id) as alerta_ids
    from embargo_alerta x join embargo_area e on e.id = x.id
    group by e.id, e.num_tad, e.num_auto, e.fonte, e.data_embargo, e.geom
  ),
  desembargo_alerta as (
    select d.id, j.alerta_id
    from desembargo_area d, eu, janela j
    where d.cod_municipio_ibge = eu.m and extensions.st_intersects(d.geom, j.geom)
    union
    select d.id, unnest(i.alerta_ids)
    from desembargo_area d, eu, imoveis i
    where d.cod_municipio_ibge = eu.m and extensions.st_intersects(d.geom, i.geom)
  ),
  desembargos as (
    select d.id, coalesce(d.num_desembargo, 'sem numero') as rotulo, d.fonte,
           d.data_lavratura::date as data, d.geom,
           array_agg(distinct x.alerta_id) as alerta_ids
    from desembargo_alerta x join desembargo_area d on d.id = x.id
    group by d.id, d.num_desembargo, d.fonte, d.data_lavratura, d.geom
  ),
  pecas as (
    select 'imovel' as camada, cod_imovel as rotulo, null::text as fonte,
           null::date as data, geom, alerta_ids, detalhe from imoveis
    union all
    select 'embargo', rotulo, fonte, data, geom, alerta_ids, null::jsonb from embargos
    union all
    select 'desembargo', rotulo, fonte, data, geom, alerta_ids, null::jsonb from desembargos
  )
  select jsonb_build_object(
    'gerado_em', now(),
    'carregado_em', (select max(f.executado_em) from fonte_atualizacao f, eu
                     where f.fonte = 'deter' and f.cod_municipio_ibge = eu.m),
    'meses', (select meses from corte),
    'ate', (select ate from corte),
    'total', (select count(*) from janela),
    'no_acervo', (select count(*) from alerta_prioritario, eu where cod_municipio_ibge = eu.m),
    'alertas', jsonb_build_object(
      'type', 'FeatureCollection',
      'features', coalesce((
        select jsonb_agg(jsonb_build_object(
          'type', 'Feature',
          'id', j.alerta_id,
          'geometry', extensions.st_asgeojson(j.geom)::jsonb,
          'properties', jsonb_build_object(
            'alerta_id', j.alerta_id,
            'classe', j.classe,
            'data_alerta', j.data_alerta,
            'area_ha', round(j.area_ha, 2),
            'motivos', to_jsonb(j.motivos),
            'cod_imovel', j.cod_imovel,
            'lon', round(extensions.st_x(j.geom_centro)::numeric, 5),
            'lat', round(extensions.st_y(j.geom_centro)::numeric, 5)
          )
        ) order by j.data_alerta desc)
        from janela j
      ), '[]'::jsonb)
    ),
    'contexto', jsonb_build_object(
      'type', 'FeatureCollection',
      'features', coalesce((
        select jsonb_agg(jsonb_build_object(
          'type', 'Feature',
          'geometry', extensions.st_asgeojson(extensions.st_simplifypreservetopology(p.geom, 0.0001))::jsonb,
          'properties', jsonb_build_object(
            'camada', p.camada,
            'rotulo', p.rotulo,
            'fonte', p.fonte,
            'data', p.data,
            'alerta_ids', to_jsonb(p.alerta_ids),
            'detalhe', p.detalhe
          )
        ))
        from pecas p
      ), '[]'::jsonb)
    )
  );
$$;


ALTER FUNCTION "public"."pacote_de_alertas"("p_meses" integer) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."penalidade_da_fonte"("p_fonte" "text") RETURNS double precision
    LANGUAGE "sql" IMMUTABLE
    SET "search_path" TO 'public'
    AS $$ select case when p_fonte = 'PONTE' then 10.0 else 1.0 end $$;


ALTER FUNCTION "public"."penalidade_da_fonte"("p_fonte" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."perfil_tenant_do_proprio_perfil"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
begin
  insert into perfil_tenant (perfil_id, tenant_id)
  values (new.id, new.tenant_id)
  on conflict do nothing;
  return new;
end;
$$;


ALTER FUNCTION "public"."perfil_tenant_do_proprio_perfil"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."ponto"("dados" "jsonb") RETURNS "extensions"."geometry"
    LANGUAGE "sql" IMMUTABLE
    SET "search_path" TO 'public', 'extensions'
    AS $$
  select case
    when dados ->> 'lon' is null or dados ->> 'lat' is null then null
    else extensions.st_setsrid(
      extensions.st_makepoint((dados ->> 'lon')::float8, (dados ->> 'lat')::float8), 4326)
  end
$$;


ALTER FUNCTION "public"."ponto"("dados" "jsonb") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."preparar_malha_nodada"("p_cod_municipio" "text") RETURNS integer
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions'
    SET "statement_timeout" TO '300s'
    AS $$
declare v_total integer;
begin
  delete from estrada_nodada where cod_municipio_ibge = p_cod_municipio;
  get diagnostics v_total = row_count;

  delete from estrada_nodada_vertices_pgr v
   where not exists (
     select 1 from estrada_nodada e where e.source = v.id or e.target = v.id
   );
  return v_total;
end;
$$;


ALTER FUNCTION "public"."preparar_malha_nodada"("p_cod_municipio" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."previsia_classes_de"("p_cod" "text", "p_ids" bigint[]) RETURNS TABLE("alerta_id" bigint, "classe" smallint)
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions'
    AS $$
  select distinct on (x.id) x.id, x.classe
  from (
    select a.id, c.classe, sum(st_area(st_intersection(c.geom, a.geom)::geography)) as m2
    from alerta a
    join previsia_celula c on c.cod_municipio_ibge = p_cod and st_intersects(c.geom, a.geom)
    where a.id = any (p_ids)
    group by a.id, c.classe
  ) x
  order by x.id, x.m2 desc, x.classe desc
$$;


ALTER FUNCTION "public"."previsia_classes_de"("p_cod" "text", "p_ids" bigint[]) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."previsia_distribuicao"("p_geom" "extensions"."geometry", "p_cod" "text") RETURNS "jsonb"
    LANGUAGE "sql" STABLE
    SET "search_path" TO 'public', 'extensions'
    AS $$
  with total as (select st_area(p_geom::geography) as m2),
  por_classe as (
    select c.classe, sum(st_area(st_intersection(c.geom, p_geom)::geography)) as m2
    from previsia_celula c
    where c.cod_municipio_ibge = p_cod and st_intersects(c.geom, p_geom)
    group by c.classe
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'classe', p.classe,
           'ha', round((p.m2 / 10000.0)::numeric, 2),
           'fracao', round((p.m2 / nullif(t.m2, 0))::numeric, 4))
         order by p.m2 desc, p.classe desc), '[]'::jsonb)
  from por_classe p, total t;
$$;


ALTER FUNCTION "public"."previsia_distribuicao"("p_geom" "extensions"."geometry", "p_cod" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."previsia_do_alerta"("p_alerta_id" bigint) RETURNS "jsonb"
    LANGUAGE "sql" STABLE
    SET "search_path" TO 'public', 'extensions'
    AS $$
  with a as (
    select al.geom, al.cod_municipio_ibge, ap.cod_imovel
    from alerta al left join alerta_prioritario ap on ap.alerta_id = al.id
    where al.id = p_alerta_id
  ),
  carga as (
    select pc.* from previsia_carga pc join a on a.cod_municipio_ibge = pc.cod_municipio_ibge
  ),
  dist_alerta as (select previsia_distribuicao(a.geom, a.cod_municipio_ibge) as d from a),
  im as (
    select i.cod_imovel, previsia_distribuicao(i.geom, a.cod_municipio_ibge) as d
    from a join imovel_car i on i.cod_imovel = a.cod_imovel
  )
  select jsonb_build_object(
    'ano', carga.ano,
    'classes', carga.classes,
    'classes_provisorias', carga.classes_provisorias,
    'classe_aviso', carga.classe_aviso,
    'alerta', jsonb_build_object(
      'dominante', (dist_alerta.d -> 0 ->> 'classe')::int,
      'fracao', (dist_alerta.d -> 0 ->> 'fracao')::numeric,
      'aviso', coalesce((dist_alerta.d -> 0 ->> 'classe')::int >= carga.classe_aviso, false),
      'distribuicao', dist_alerta.d),
    'imovel', (select jsonb_build_object(
      'cod_imovel', im.cod_imovel,
      'dominante', (im.d -> 0 ->> 'classe')::int,
      'aviso', coalesce((im.d -> 0 ->> 'classe')::int >= carga.classe_aviso, false),
      'distribuicao', im.d) from im))
  from carga, dist_alerta;
$$;


ALTER FUNCTION "public"."previsia_do_alerta"("p_alerta_id" bigint) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."previsia_do_municipio"() RETURNS "jsonb"
    LANGUAGE "sql" STABLE
    SET "search_path" TO 'public'
    AS $$
  select jsonb_build_object('ano', ano, 'classes', classes, 'classes_provisorias', classes_provisorias,
                            'classe_aviso', classe_aviso, 'fonte', fonte, 'geojson', geojson)
  from previsia_carga where cod_municipio_ibge = meu_municipio();
$$;


ALTER FUNCTION "public"."previsia_do_municipio"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."previsia_dos_alertas"() RETURNS "jsonb"
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions'
    AS $$
declare
  v_cod text := meu_municipio();
begin
  return (
  select jsonb_build_object(
    'classes', (select classes from previsia_carga where cod_municipio_ibge = v_cod),
    'alertas', coalesce(jsonb_object_agg(d.id, d.classe), '{}'::jsonb))
  from (
    select pa.alerta_id as id, pa.classe
    from previsia_alerta pa
    where pa.cod_municipio_ibge = v_cod and pa.classe is not null
    union all
    -- Alertas que chegaram depois da carga: poucos, calculados na hora.
    select c.alerta_id, c.classe
    from previsia_classes_de(v_cod, array(
      select a.id from alerta a
      where a.cod_municipio_ibge = v_cod
        and not exists (select 1 from previsia_alerta pa where pa.alerta_id = a.id))) c
  ) d);
end;
$$;


ALTER FUNCTION "public"."previsia_dos_alertas"() OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."alerta_prioritario" (
    "alerta_id" bigint NOT NULL,
    "cod_municipio_ibge" "text" NOT NULL,
    "classe" "text",
    "data_alerta" "date",
    "dias_desde_alerta" integer,
    "area_ha" numeric,
    "cod_imovel" "text",
    "condicao_imovel" "text",
    "tem_embargo" boolean DEFAULT false NOT NULL,
    "qtd_autos" integer DEFAULT 0 NOT NULL,
    "tem_autorizacao_vigente" boolean DEFAULT false NOT NULL,
    "score" integer NOT NULL,
    "motivos" "text"[] DEFAULT '{}'::"text"[] NOT NULL,
    "geom_centro" "extensions"."geometry"(Point,4326),
    "calculado_em" timestamp with time zone DEFAULT "now"() NOT NULL,
    "lat" double precision,
    "lon" double precision,
    "resumo" "text",
    "embargo_no_alerta" boolean DEFAULT false NOT NULL,
    "motivo_embargo" "text",
    "qtd_autos_apos" integer DEFAULT 0 NOT NULL,
    "qtd_imoveis" integer DEFAULT 0 NOT NULL,
    "embargo_apos" boolean DEFAULT false NOT NULL,
    "qtd_cruzamentos" integer DEFAULT 0 NOT NULL
);


ALTER TABLE "public"."alerta_prioritario" OWNER TO "postgres";


COMMENT ON COLUMN "public"."alerta_prioritario"."qtd_cruzamentos" IS 'Tipos de registro oficial que AGRAVAM e cruzam com este alerta: embargo vigente e autuação anterior ao alerta. 0, 1 ou 2. Autorização do SINAFLOR não entra aqui porque não agrava.';



CREATE OR REPLACE FUNCTION "public"."prioritarios_no_recorte"("p_meses" integer DEFAULT 2, "p_ordem" "text" DEFAULT 'data'::"text", "p_teto" integer DEFAULT 2000) RETURNS TABLE("dados" "public"."alerta_prioritario", "no_recorte" bigint)
    LANGUAGE "sql" STABLE
    SET "search_path" TO 'public', 'extensions'
    AS $$
  with corte as (
    select (select max(data_alerta) from alerta_prioritario) as ate,
           greatest(100, least(coalesce(p_teto, 2000), 5000)) as teto
  ),
  no_recorte as (
    select p.* from alerta_prioritario p, corte
    where p.data_alerta is not null
      and (p_meses is null
           or p.data_alerta >= corte.ate - (greatest(1, p_meses) * interval '1 month'))
  ),
  quantos as (select count(*) as n from no_recorte)
  select r::alerta_prioritario, (select n from quantos)
  from no_recorte r, corte
  order by
    case when p_ordem = 'area' then r.area_ha end desc nulls last,
    r.data_alerta desc nulls last,
    r.area_ha desc nulls last
  limit (select teto from corte);
$$;


ALTER FUNCTION "public"."prioritarios_no_recorte"("p_meses" integer, "p_ordem" "text", "p_teto" integer) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."recalcular_centro"("p_cod_municipio" "text") RETURNS "void"
    LANGUAGE "sql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions'
    AS $$
  update tenant t set
    centro_lat = c.lat,
    centro_lon = c.lon
  from (
    select
      extensions.st_y(extensions.st_centroid(extensions.st_collect(geom))) as lat,
      extensions.st_x(extensions.st_centroid(extensions.st_collect(geom))) as lon
    from alerta where cod_municipio_ibge = p_cod_municipio
  ) c
  where t.cod_municipio_ibge = p_cod_municipio and c.lat is not null;
$$;


ALTER FUNCTION "public"."recalcular_centro"("p_cod_municipio" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."recalcular_prioridade"("p_cod_municipio" "text") RETURNS integer
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions'
    SET "statement_timeout" TO '1800s'
    AS $$
declare
  v_total integer;
  v_autos_ibama integer;
  v_autos_semma integer;
  v_embargos_ibama integer;
  v_embargos_semma integer;
  v_sinaflor integer;
begin
  select count(*) filter (where fonte = 'IBAMA'), count(*) filter (where fonte = 'SEMMA')
    into v_autos_ibama, v_autos_semma
  from auto_infracao where cod_municipio_ibge = p_cod_municipio and geom is not null;

  select count(*) filter (where fonte = 'IBAMA'), count(*) filter (where fonte = 'SEMMA')
    into v_embargos_ibama, v_embargos_semma
  from embargo_area where cod_municipio_ibge = p_cod_municipio;

  select count(*) into v_sinaflor
  from autorizacao_supressao where cod_municipio_ibge = p_cod_municipio;

  delete from alerta_prioritario where cod_municipio_ibge = p_cod_municipio;

  insert into alerta_prioritario (
    alerta_id, cod_municipio_ibge, classe, data_alerta, dias_desde_alerta, area_ha,
    cod_imovel, condicao_imovel, qtd_imoveis, tem_embargo, embargo_no_alerta, embargo_apos,
    motivo_embargo, qtd_autos, qtd_autos_apos, tem_autorizacao_vigente, score, qtd_cruzamentos,
    motivos, resumo, geom_centro, lat, lon
  )
  with embargo_ativo as not materialized (
    -- NOT MATERIALIZED importa: o CTE é citado quatro vezes e materializado perde
    -- o índice gist de embargo_area no st_intersects.
    select ea.*
    from embargo_area ea
    where ea.cod_municipio_ibge = p_cod_municipio
      and not exists (
        select 1 from desembargo_area d
        where d.cod_municipio_ibge = ea.cod_municipio_ibge
          and ((d.num_embargo_norm is not null and ea.num_tad_norm is not null
                  and d.num_embargo_norm = ea.num_tad_norm)
            or ((d.num_embargo_norm is null or ea.num_tad_norm is null)
                  and d.cod_car_norm is not null and d.cod_car_norm = ea.cod_car_norm
                  and (d.data_lavratura is null or ea.data_embargo is null
                       or d.data_lavratura >= ea.data_embargo)))
      )
  ),
  base as (
    select
      a.id as alerta_id, a.cod_municipio_ibge, a.fonte as fonte_alerta, a.classe, a.data_alerta,
      (current_date - a.data_alerta)::integer as dias,
      coalesce(a.area_ha, (extensions.st_area(a.geom::extensions.geography) / 10000.0)::numeric) as area_ha,
      i.cod_imovel, i.condicao as condicao_imovel, coalesce(i.qtd, 0) as qtd_imoveis,
      e.motivo as motivo_embargo,
      e.fonte as fonte_embargo,
      coalesce(e.achou, false) as embargo_no_alerta,
      exists (
        select 1 from embargo_ativo ea2
        where extensions.st_intersects(ea2.geom, a.geom)
          and ea2.data_embargo is not null and ea2.data_embargo > a.data_alerta
      ) as embargo_apos,
      extensions.st_pointonsurface(a.geom) as geom_centro
    from alerta a
    left join lateral (
      select count(*)::integer as qtd,
             (array_agg(c.cod_imovel order by extensions.st_area(extensions.st_intersection(c.geom, a.geom)) desc))[1] as cod_imovel,
             (array_agg(c.condicao order by extensions.st_area(extensions.st_intersection(c.geom, a.geom)) desc))[1] as condicao
      from imovel_car c
      where c.cod_municipio_ibge = a.cod_municipio_ibge
        and extensions.st_intersects(c.geom, a.geom)
    ) i on true
    left join lateral (
      select true as achou,
             coalesce(nullif(trim(ea.des_infracao), ''), nullif(trim(ea.des_tad), '')) as motivo,
             ea.fonte
      from embargo_ativo ea
      where extensions.st_intersects(ea.geom, a.geom)
        and (ea.data_embargo is null or ea.data_embargo <= a.data_alerta)
      order by ea.data_embargo desc nulls last
      limit 1
    ) e on true
    where a.cod_municipio_ibge = p_cod_municipio
      -- recorte_car_e4: alerta fora da extensao do CAR do municipio nao entra.
      -- Provisorio, sem declaracao na tela, por decisao de 19/08/2026.
      and coalesce(
            extensions.st_intersects(
              a.geom,
              (select extensions.st_buffer(
                        extensions.st_envelope(extensions.st_collect(ce4.geom)), 0.05)
                 from imovel_car ce4
                where ce4.cod_municipio_ibge = p_cod_municipio)
            ),
            true
          )
  ),
  imovel_cruz as (
    select k.cod_imovel,
      array(select em.data_embargo from embargo em join imovel_car c on c.cod_imovel = k.cod_imovel
             where extensions.st_intersects(c.geom, em.geom)) as emb_datas,
      array(select ai.data_auto::date from auto_infracao ai join imovel_car c on c.cod_imovel = k.cod_imovel
             where extensions.st_intersects(c.geom, ai.geom) and ai.data_auto is not null) as auto_datas
    from (select distinct cod_imovel from base where cod_imovel is not null) k
  ),
  agregado as (
    select b.*,
      (
        coalesce(cardinality(ic.emb_datas), 0) > 0
        or exists (
          select 1 from embargo_ativo ea
          where ea.cod_car_norm is not null and ea.cod_car_norm = b.cod_imovel
        )
      ) as tem_embargo,
      (
        exists (select 1 from unnest(ic.emb_datas) x(dt) where x.dt is null or x.dt <= b.data_alerta)
        or exists (
          select 1 from embargo_ativo ea
          where ea.cod_car_norm is not null and ea.cod_car_norm = b.cod_imovel
            and (ea.data_embargo is null or ea.data_embargo <= b.data_alerta)
        )
      ) as tem_embargo_anterior,
      coalesce((select count(*) from unnest(ic.auto_datas) x(dt) where x.dt <= b.data_alerta), 0)::integer as qtd_autos,
      coalesce((select count(*) from unnest(ic.auto_datas) x(dt) where x.dt > b.data_alerta), 0)::integer as qtd_autos_apos,
      exists (
        select 1 from autorizacao_supressao s
        where s.cod_car_norm = b.cod_imovel
          and (s.data_emissao is null or s.data_emissao <= b.data_alerta)
          and (s.data_validade is null or s.data_validade >= b.data_alerta)
          and (s.situacao is null or s.situacao !~* 'cancel|suspen|anula|indefer')
      ) as tem_autorizacao_vigente
    from base b
    left join imovel_cruz ic on ic.cod_imovel = b.cod_imovel
  ),
  pontuado as (
    select a.*,
      greatest(0,
          case when dias <= 30 then 40 when dias <= 90 then 25 when dias <= 180 then 15 else 5 end
        + case when area_ha >= 50 then 25 when area_ha >= 10 then 15 when area_ha >= 1 then 8 else 3 end
        + case when embargo_no_alerta then 25 when tem_embargo then 20 else 0 end
        + case when embargo_apos then -20 else 0 end
        + case when qtd_autos >= 3 then 15 when qtd_autos >= 1 then 10 else 0 end
        + case when qtd_autos_apos >= 1 then -20 else 0 end
        + case when cod_imovel is null then 5 else 0 end
        + case when tem_autorizacao_vigente then -25 else 0 end
      ) as score,
      -- Só o que é ANTERIOR ao alerta agrava. Registro posterior é sinal de
      -- "já trabalhado", e o resumo já o trata como tal.
      ((case when embargo_no_alerta or tem_embargo_anterior then 1 else 0 end)
       + (case when qtd_autos >= 1 then 1 else 0 end))::integer as qtd_cruzamentos
    from agregado a
  )
  select
    alerta_id, cod_municipio_ibge, classe, data_alerta, dias, area_ha,
    cod_imovel, condicao_imovel, qtd_imoveis, tem_embargo, embargo_no_alerta, embargo_apos,
    motivo_embargo, qtd_autos, qtd_autos_apos, tem_autorizacao_vigente, score, qtd_cruzamentos,
    array_remove(array[
      case when dias <= 30 then 'alerta recente: ' || dias || ' dias'
           when dias <= 90 then 'alerta de ' || dias || ' dias'
           else 'alerta antigo: ' || dias || ' dias' end,
      case when area_ha >= 50 then 'área grande: ' || round(area_ha) || ' ha'
           when area_ha >= 10 then 'área de ' || round(area_ha) || ' ha' else null end,
      case when embargo_no_alerta then
             'o alerta está dentro de área embargada '
             || case when fonte_embargo = 'SEMMA' then 'pela secretaria do município' else 'pelo IBAMA' end
           when tem_embargo then 'o imóvel tem embargo registrado' else null end,
      case when embargo_apos then 'embargo lavrado depois do alerta: pode já ter sido trabalhado' else null end,
      case when qtd_autos >= 1 then 'imóvel já autuado ' || qtd_autos || ' vez(es) antes deste alerta' else null end,
      case when qtd_autos_apos >= 1 then
             'houve ' || qtd_autos_apos || ' autuação(ões) no imóvel depois deste alerta: pode já ter sido trabalhado'
           else null end,
      case when qtd_imoveis > 1 then 'cruza ' || qtd_imoveis || ' imóveis com CAR; análise cobre o de maior sobreposição' else null end,
      case when cod_imovel is null then 'fora de imóvel com CAR' else null end,
      case when tem_autorizacao_vigente then 'atenção: há autorização de supressão vigente (SINAFLOR)' else null end
    ], null),
    montar_resumo(fonte_alerta, classe, area_ha, data_alerta, dias, cod_imovel, condicao_imovel,
                  qtd_imoveis, embargo_no_alerta, fonte_embargo, motivo_embargo, tem_embargo,
                  embargo_apos, qtd_autos, qtd_autos_apos, v_autos_ibama, v_autos_semma,
                  v_embargos_ibama, v_embargos_semma, tem_autorizacao_vigente, v_sinaflor),
    geom_centro, extensions.st_y(geom_centro), extensions.st_x(geom_centro)
  from pontuado;

  get diagnostics v_total = row_count;
  return v_total;
end;
$$;


ALTER FUNCTION "public"."recalcular_prioridade"("p_cod_municipio" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."recalcular_se_houve_carga"() RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'interno', 'extensions'
    AS $_$
declare
  v_cods   text[];
  v_cod    text;
  v_faltam integer;
begin
  -- Sem a trava, uma rodada longa ainda estaria correndo quando a próxima
  -- dispara, e as duas escreveriam a mesma tabela. Sem a trava, sai calado.
  if not pg_try_advisory_lock(20260815) then
    return;
  end if;

  -- Carga em andamento: a próxima rodada é em 15 min.
  if interno.carga_em_andamento() then
    perform pg_advisory_unlock(20260815);
    return;
  end if;

  -- 0123: só o município com carga nova de fonte que entra na prioridade.
  -- ibge_limite (contorno do município) não muda nenhum alerta.
  select array_agg(t.cod_municipio_ibge order by t.cod_municipio_ibge) into v_cods
  from (select distinct cod_municipio_ibge from tenant) t
  left join cobertura_base cb on cb.cod_municipio_ibge = t.cod_municipio_ibge
  where exists (
    select 1 from fonte_atualizacao f
    where f.cod_municipio_ibge = t.cod_municipio_ibge
      and f.fonte <> all (array['ibge_limite'])
      and (cb.calculado_em is null or f.executado_em > cb.calculado_em)
  );

  if v_cods is not null then
    foreach v_cod in array v_cods loop
      perform recalcular_prioridade(v_cod);
    end loop;
    -- Conta os quatro e grava calculado_em = início da rodada para todos: os
    -- que não entraram não tinham carga nova depois do último recálculo.
    perform atualizar_cobertura();

    -- 0118: alerta que chegou nesta carga ganha a classe do PrevisIA aqui, e
    -- não a cada abertura do Mapa. Bloco próprio: falha do PrevisIA nunca
    -- derruba o recálculo de prioridade, que já terminou acima.
    if to_regprocedure('public.classificar_previsia(text, integer)') is not null then
      begin
        for v_cod in execute 'select cod_municipio_ibge from previsia_carga where cod_municipio_ibge = any($1)' using v_cods loop
          loop
            execute 'select classificar_previsia($1, 2000)' into v_faltam using v_cod;
            exit when coalesce(v_faltam, 0) = 0;
          end loop;
        end loop;
      exception
        when others then
          raise warning 'classificar_previsia falhou (%): %', v_cod, sqlerrm;
      end;
    end if;
  end if;

  perform pg_advisory_unlock(20260815);
exception
  when others then
    perform pg_advisory_unlock(20260815);
    raise;
end;
$_$;


ALTER FUNCTION "public"."recalcular_se_houve_carga"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."recorte_do_municipio"() RETURNS "jsonb"
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions'
    AS $$
  with eu as (
    select t.cod_municipio_ibge as m, t.nome, t.centro_lat, t.centro_lon
    from tenant t where t.id = meu_tenant()
  ),
  limite as (
    select l.geom, coalesce(l.geom_simples, l.geom) as geom_desenho
    from limite_municipal l, eu where l.cod_municipio_ibge = eu.m
  ),
  centros as (
    select extensions.st_x(c) as x, extensions.st_y(c) as y
    from (select extensions.st_centroid(i.geom) as c
          from imovel_car i, eu where i.cod_municipio_ibge = eu.m and i.geom is not null) q
  ),
  extensao as (
    select percentile_cont(0.005) within group (order by x) as xmin,
           percentile_cont(0.005) within group (order by y) as ymin,
           percentile_cont(0.995) within group (order by x) as xmax,
           percentile_cont(0.995) within group (order by y) as ymax
    from centros
  )
  select jsonb_build_object(
    'gerado_em', now(),
    'municipio', (select nome from eu),
    'cod_municipio_ibge', (select m from eu),
    'centro', jsonb_build_array((select centro_lon from eu), (select centro_lat from eu)),
    'bbox', coalesce(
      (select jsonb_build_array(extensions.st_xmin(geom), extensions.st_ymin(geom),
                                extensions.st_xmax(geom), extensions.st_ymax(geom))
       from limite),
      (select case when xmin is null then null
              else jsonb_build_array(xmin, ymin, xmax, ymax) end from extensao)),
    'limite', jsonb_build_object(
      'type', 'FeatureCollection',
      'features', coalesce((
        select jsonb_agg(jsonb_build_object(
          'type', 'Feature',
          'geometry', extensions.st_asgeojson(geom_desenho, 5)::jsonb,
          'properties', '{}'::jsonb
        ))
        from limite
      ), '[]'::jsonb)
    ),
    'embargos', jsonb_build_object(
      'type', 'FeatureCollection',
      'features', coalesce((
        select jsonb_agg(jsonb_build_object(
          'type', 'Feature',
          'geometry', extensions.st_asgeojson(e.geom_simples)::jsonb,
          'properties', jsonb_build_object(
            'rotulo', coalesce(e.num_tad, e.num_auto, 'sem numero'),
            'fonte', e.fonte,
            'data', e.data_embargo::date,
            'cod_car', e.cod_car
          )
        ))
        from embargo_area e, eu where e.cod_municipio_ibge = eu.m and e.geom_simples is not null
      ), '[]'::jsonb)
    )
  );
$$;


ALTER FUNCTION "public"."recorte_do_municipio"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."registrar_atualizacao"("p_fonte" "text", "p_cod_municipio" "text", "p_registros" integer) RETURNS "void"
    LANGUAGE "sql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  insert into fonte_atualizacao (fonte, cod_municipio_ibge, executado_em, dado_ate, registros)
  values (
    p_fonte,
    p_cod_municipio,
    now(),
    case when p_fonte = 'deter'
      then (select max(data_alerta) from alerta where cod_municipio_ibge = p_cod_municipio)
    end,
    p_registros
  )
  on conflict (fonte, cod_municipio_ibge) do update
    set executado_em = excluded.executado_em,
        dado_ate = excluded.dado_ate,
        registros = excluded.registros
$$;


ALTER FUNCTION "public"."registrar_atualizacao"("p_fonte" "text", "p_cod_municipio" "text", "p_registros" integer) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."registrar_auditoria"("p_acao" "text", "p_entidade" "text", "p_entidade_id" "text" DEFAULT NULL::"text", "p_detalhe" "jsonb" DEFAULT NULL::"jsonb") RETURNS "uuid"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions'
    AS $$
declare
  novo uuid;
begin
  if p_acao not in ('criacao', 'edicao', 'exportacao', 'exclusao') then
    raise exception 'acao invalida: %', p_acao;
  end if;

  insert into auditoria (tenant_id, autor_id, acao, entidade, entidade_id, detalhe)
  values (meu_tenant(), auth.uid(), p_acao, p_entidade, p_entidade_id, p_detalhe)
  returning id into novo;

  return novo;
end;
$$;


ALTER FUNCTION "public"."registrar_auditoria"("p_acao" "text", "p_entidade" "text", "p_entidade_id" "text", "p_detalhe" "jsonb") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."registrar_custo_ia"("p_id" "uuid", "p_custo" numeric, "p_modelo" "text") RETURNS "void"
    LANGUAGE "sql" SECURITY DEFINER
    SET "search_path" TO 'public', 'interno'
    AS $$
  update interno.uso_ia
     set custo_centavos = greatest(coalesce(p_custo, 0), 0), modelo = left(p_modelo, 60)
   where id = p_id and perfil_id = auth.uid() and custo_centavos is null
$$;


ALTER FUNCTION "public"."registrar_custo_ia"("p_id" "uuid", "p_custo" numeric, "p_modelo" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."registrar_feedback_alerta"("p_alerta_gid" bigint, "p_categoria" "text", "p_texto" "text" DEFAULT NULL::"text") RETURNS "uuid"
    LANGUAGE "sql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  insert into alerta_feedback (tenant_id, alerta_gid, autor_id, categoria, texto)
  values (meu_tenant(), p_alerta_gid, auth.uid(), p_categoria, nullif(trim(p_texto), ''))
  returning id;
$$;


ALTER FUNCTION "public"."registrar_feedback_alerta"("p_alerta_gid" bigint, "p_categoria" "text", "p_texto" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."registrar_leitura_ia"("p_relatorio_id" "uuid", "p_tipo" "text", "p_registro_id" "uuid", "p_provedor" "text", "p_modelo" "text", "p_versao_prompt" "text", "p_bruto" "jsonb", "p_custo" numeric, "p_candidatos" "jsonb") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions'
    AS $$
declare
  meu_tnt   uuid := meu_tenant();
  dono      uuid;
  cand      jsonb;
  v_chave   text;
  v_lista   jsonb;
  achou     boolean;
  i         integer;
begin
  if auth.uid() is null or meu_tnt is null then
    raise exception 'sem sessao ou sem perfil neste orgao';
  end if;

  -- O corte por tenant acontece AQUI, e é o que a chave de serviço pulava.
  select tenant_id into dono from relatorio where id = p_relatorio_id;
  if dono is null or dono <> meu_tnt then
    raise exception 'relatorio nao e deste orgao';
  end if;

  -- (FN-03, 0125) o registro lido também precisa ser deste órgão: sem isto,
  -- quem chamasse a função direto penduraria leitura em registro alheio.
  if p_registro_id is not null
     and not exists (select 1 from registro r where r.id = p_registro_id and r.tenant_id = meu_tnt) then
    raise exception 'registro nao e deste orgao';
  end if;

  insert into relatorio_leitura (relatorio_id, tipo, registro_id, provedor, modelo,
                                 versao_prompt, bruto, custo_centavos)
  values (p_relatorio_id, p_tipo, p_registro_id, p_provedor, p_modelo,
          p_versao_prompt, p_bruto, p_custo);

  -- Cada candidato entra na lista do campo. ⚠ NUNCA sobrescreve escolha de
  -- gente: `escolhido` e `valor_manual` não são tocados aqui.
  for cand in select * from jsonb_array_elements(coalesce(p_candidatos, '[]'::jsonb))
  loop
    v_chave := cand ->> 'chave';
    continue when v_chave is null;

    select rc.candidatos into v_lista from relatorio_campo rc
     where rc.relatorio_id = p_relatorio_id and rc.chave = v_chave;
    v_lista := coalesce(v_lista, '[]'::jsonb);

    -- Dois papéis que dizem a mesma coisa viram UM candidato, com as duas
    -- fontes somadas: escolher entre dois valores idênticos é pergunta sem
    -- conteúdo na tela de conferência.
    achou := false;
    for i in 0 .. jsonb_array_length(v_lista) - 1 loop
      if v_lista -> i ->> 'valor' = cand ->> 'valor' then
        v_lista := jsonb_set(v_lista, array[i::text, 'de'],
          to_jsonb((v_lista -> i ->> 'de') || '; ' || coalesce(cand ->> 'de', '')));
        achou := true;
        exit;
      end if;
    end loop;

    if not achou then
      v_lista := v_lista || jsonb_build_array(
        cand - 'chave' || jsonb_build_object('fonte_tipo', p_tipo, 'fonte_id', p_registro_id));
    end if;

    insert into relatorio_campo (relatorio_id, chave, candidatos, atualizado_em)
    values (p_relatorio_id, v_chave, v_lista, now())
    on conflict (relatorio_id, chave)
      do update set candidatos = excluded.candidatos, atualizado_em = now();
  end loop;

  return jsonb_build_object('ok', true);
end;
$$;


ALTER FUNCTION "public"."registrar_leitura_ia"("p_relatorio_id" "uuid", "p_tipo" "text", "p_registro_id" "uuid", "p_provedor" "text", "p_modelo" "text", "p_versao_prompt" "text", "p_bruto" "jsonb", "p_custo" numeric, "p_candidatos" "jsonb") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."registros_para_pacote"("p_alerta_id" bigint) RETURNS TABLE("ocorrencia_id" "uuid", "ocorrencia_titulo" "text", "ocorrencia_criada_em" timestamp with time zone, "registro_id" "uuid", "tipo" "text", "texto" "text", "caminho_armazenamento" "text", "hash_sha256" "text", "lat" double precision, "lon" double precision, "precisao_m" double precision, "capturado_em" timestamp with time zone, "autor" "text", "matricula" "text")
    LANGUAGE "sql" STABLE
    SET "search_path" TO 'public', 'extensions'
    AS $$
  select
    o.id,
    o.titulo,
    o.criado_em_dispositivo,
    r.id,
    r.tipo,
    r.texto,
    r.caminho_armazenamento,
    r.hash_sha256,
    case when r.geom is null then null else st_y(r.geom::geometry) end,
    case when r.geom is null then null else st_x(r.geom::geometry) end,
    r.precisao_m,
    r.capturado_em,
    p.nome,
    p.matricula
  from ocorrencia o
  join registro r on r.ocorrencia_id = o.id
  left join perfil p on p.id = o.autor_id
  where o.alerta_id = p_alerta_id
  order by o.criado_em_dispositivo, r.capturado_em;
$$;


ALTER FUNCTION "public"."registros_para_pacote"("p_alerta_id" bigint) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."registros_para_pacote_ocorrencia"("p_ocorrencia_id" "uuid") RETURNS TABLE("ocorrencia_id" "uuid", "ocorrencia_titulo" "text", "ocorrencia_criada_em" timestamp with time zone, "registro_id" "uuid", "tipo" "text", "texto" "text", "caminho_armazenamento" "text", "hash_sha256" "text", "lat" double precision, "lon" double precision, "precisao_m" double precision, "capturado_em" timestamp with time zone, "autor" "text", "matricula" "text")
    LANGUAGE "sql" STABLE
    SET "search_path" TO 'public', 'extensions'
    AS $$
  select
    o.id,
    o.titulo,
    o.criado_em_dispositivo,
    r.id,
    r.tipo,
    r.texto,
    r.caminho_armazenamento,
    r.hash_sha256,
    case when r.geom is null then null else st_y(r.geom::geometry) end,
    case when r.geom is null then null else st_x(r.geom::geometry) end,
    r.precisao_m,
    r.capturado_em,
    p.nome,
    p.matricula
  from ocorrencia o
  join registro r on r.ocorrencia_id = o.id
  left join perfil p on p.id = o.autor_id
  where o.id = p_ocorrencia_id
  order by r.capturado_em;
$$;


ALTER FUNCTION "public"."registros_para_pacote_ocorrencia"("p_ocorrencia_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."remover_conta_sem_registro"("p_id" "uuid") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
begin
  if conta_tem_registro(p_id) then
    raise exception 'esta pessoa já registrou trabalho no sistema: desative a conta em vez de remover';
  end if;
  delete from evento_uso where usuario_id = p_id;
  -- Apagar no Auth leva o perfil, os acessos e a escolha de órgão em cascata.
  delete from auth.users where id = p_id;
end;
$$;


ALTER FUNCTION "public"."remover_conta_sem_registro"("p_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."reservar_uso_ia"("p_acao" "text") RETURNS "uuid"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'interno'
    AS $$
declare
  meu_id   uuid := auth.uid();
  meu_tnt  uuid := meu_tenant();
  inicio   timestamptz := date_trunc('day', now() at time zone 'America/Belem') at time zone 'America/Belem';
  n_min    integer;
  n_dia    integer;
  usd_dia  numeric;
  n_org    integer;
  usd_org  numeric;
  novo     uuid;
begin
  if meu_id is null or meu_tnt is null then
    raise exception 'sem sessao ou sem perfil neste orgao';
  end if;

  select count(*) into n_min from interno.uso_ia
   where perfil_id = meu_id and criado_em > now() - interval '1 minute';
  if n_min >= 60 then
    raise exception 'limite da IA: muitas chamadas em um minuto; espere um pouco';
  end if;

  select count(*), coalesce(sum(custo_centavos), 0) into n_dia, usd_dia from interno.uso_ia
   where perfil_id = meu_id and criado_em >= inicio;
  if n_dia >= 500 or usd_dia >= 1500 then
    raise exception 'limite diario da IA desta conta atingido; volta amanha';
  end if;

  select count(*), coalesce(sum(custo_centavos), 0) into n_org, usd_org from interno.uso_ia
   where tenant_id = meu_tnt and criado_em >= inicio;
  if n_org >= 1500 or usd_org >= 4000 then
    raise exception 'limite diario da IA deste orgao atingido; volta amanha';
  end if;

  insert into interno.uso_ia (perfil_id, tenant_id, acao)
  values (meu_id, meu_tnt, left(coalesce(p_acao, '?'), 40))
  returning id into novo;
  return novo;
end;
$$;


ALTER FUNCTION "public"."reservar_uso_ia"("p_acao" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."rota_ate"("p_lat" double precision, "p_lon" double precision, "p_alerta_id" bigint) RETURNS "jsonb"
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions'
    AS $$
declare
  v_origem extensions.geometry;
  v_destino extensions.geometry;
  v_no_origem bigint;
  v_no_destino bigint;
  v_municipio text;
  v_linha extensions.geometry;
  v_metros double precision;
  v_nao_confirmados double precision;
  v_reta double precision;
  v_ate_estrada double precision;
  v_da_estrada double precision;
begin
  select cod_municipio_ibge, geom_centro into v_municipio, v_destino
  from alerta_prioritario where alerta_id = p_alerta_id;
  if v_destino is null then
    return jsonb_build_object('erro', 'alerta não encontrado');
  end if;

  v_origem := extensions.st_setsrid(extensions.st_makepoint(p_lon, p_lat), 4326);
  v_reta := extensions.st_distance(v_origem::extensions.geography, v_destino::extensions.geography);

  select id, extensions.st_distance(the_geom::extensions.geography, v_origem::extensions.geography)
    into v_no_origem, v_ate_estrada
  from estrada_nodada_vertices_pgr where principal
  order by the_geom <-> v_origem limit 1;

  select id, extensions.st_distance(the_geom::extensions.geography, v_destino::extensions.geography)
    into v_no_destino, v_da_estrada
  from estrada_nodada_vertices_pgr where principal
  order by the_geom <-> v_destino limit 1;

  if v_no_origem is null or v_no_destino is null then
    return jsonb_build_object('erro', 'malha viária não carregada para este município');
  end if;

  select extensions.st_linemerge(extensions.st_union(e.geom)),
         sum(e.custo_m),
         coalesce(sum(e.custo_m) filter (where e.fonte = 'PONTE'), 0)
    into v_linha, v_metros, v_nao_confirmados
  from extensions.pgr_dijkstra(
         'select id, source, target,
                 coalesce(peso, custo_m) as cost,
                 coalesce(peso, custo_m) as reverse_cost
          from estrada_nodada where source is not null',
         v_no_origem, v_no_destino, directed := false) d
  join estrada_nodada e on e.id = d.edge
  where d.edge > 0;

  if v_linha is null then
    return jsonb_build_object(
      'erro', 'sem caminho conectado na malha',
      'distancia_reta_m', round(v_reta),
      'a_pe_ate_a_estrada_m', round(v_ate_estrada),
      'a_pe_da_estrada_ao_alvo_m', round(v_da_estrada)
    );
  end if;

  return jsonb_build_object(
    -- A malha nodada tem segmento curto, e a linha traçada saía com 34 a 106 kB
    -- de GeoJSON: peso demais para rede rural. Tolerância de 5 m corta 84% do
    -- payload e mexe 112 m em 164 km (0,07%). A distância que o fiscal lê não é
    -- afetada de jeito nenhum: ela vem da soma dos custo_m das arestas, não
    -- desta geometria, que serve só para desenhar.
    'rota', extensions.st_asgeojson(extensions.st_simplifypreservetopology(v_linha, 0.00005))::jsonb,
    'por_estrada_m', round(v_metros),
    'metros_nao_confirmados', round(v_nao_confirmados),
    'distancia_reta_m', round(v_reta),
    'a_pe_ate_a_estrada_m', round(v_ate_estrada),
    'a_pe_da_estrada_ao_alvo_m', round(v_da_estrada),
    -- PONTE fica de fora: a tela usa isto para dizer de onde veio a malha, e
    -- o conector é remendo nosso, não fonte de dado. O que ele tem a dizer já
    -- está em metros_nao_confirmados.
    'fonte_da_malha', (select string_agg(distinct fonte, ', ' order by fonte)
                       from estrada where cod_municipio_ibge = v_municipio and fonte <> 'PONTE')
  );
end;
$$;


ALTER FUNCTION "public"."rota_ate"("p_lat" double precision, "p_lon" double precision, "p_alerta_id" bigint) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."sou_coordenador"() RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  select exists (
    select 1 from perfil
    where id = auth.uid() and papel = 'coordenador' and ativo
  )
$$;


ALTER FUNCTION "public"."sou_coordenador"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."sugestoes_de_juncao"("p_dias" integer DEFAULT 30, "p_raio_m" integer DEFAULT 300) RETURNS TABLE("a" "uuid", "b" "uuid", "motivos" "text"[], "distancia_m" integer)
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions'
    AS $$
begin
  if not sou_coordenador() then
    return;
  end if;
  return query
  with oc as (
    select o.id, o.alerta_id, o.cod_imovel,
           (o.criado_em_dispositivo at time zone 'America/Belem')::date as dia,
           interno.ponto_da_ocorrencia(o.id)::geography as lugar
      from ocorrencia o
     where o.tenant_id = meu_tenant()
       and o.incorporada_a is null
       and o.arquivada_em is null
       and o.criado_em_dispositivo >= now() - make_interval(days => least(greatest(p_dias, 1), 365))
  ), par as (
    select x.id as a, y.id as b,
           array_remove(array[
             case when x.alerta_id is not null and x.alerta_id = y.alerta_id then 'mesmo alerta' end,
             case when nullif(x.cod_imovel, '') is not null and x.cod_imovel = y.cod_imovel then 'mesmo CAR' end,
             case when st_dwithin(x.lugar, y.lugar, least(greatest(p_raio_m, 10), 5000))
                  then 'perto' end], null) as motivos,
           round(st_distance(x.lugar, y.lugar))::integer as distancia_m
      from oc x
      join oc y on x.id < y.id and x.dia = y.dia
  )
  select par.a, par.b, par.motivos, par.distancia_m
    from par
   where cardinality(par.motivos) > 0
   order by par.distancia_m nulls last;
end;
$$;


ALTER FUNCTION "public"."sugestoes_de_juncao"("p_dias" integer, "p_raio_m" integer) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."tabelas_sem_protecao"() RETURNS TABLE("tabela" "text", "motivo" "text")
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  select c.relname::text, 'RLS desligada'
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity
  union all
  select c.relname::text, 'RLS sem politica e com SELECT de cliente'
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind = 'r' and c.relrowsecurity
    and not exists (select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = c.relname)
    and (has_table_privilege('anon', c.oid, 'SELECT')
      or has_table_privilege('authenticated', c.oid, 'SELECT'))
$$;


ALTER FUNCTION "public"."tabelas_sem_protecao"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."telemetria_atividade"("p_dias" integer DEFAULT 14) RETURNS "jsonb"
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions'
    AS $$
begin
  if not telemetria_liberada() then
    raise exception 'telemetria restrita';
  end if;
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
      'nome', nome, 'dia', dia, 'ocorrencias', ocorrencias, 'capturas', capturas
    ) order by nome, dia), '[]'::jsonb)
    from (
      -- dia de Belém, não de UTC: o que o fiscal fez às 22h conta no dia dele
      select interno.pessoa_sem_nome(e.usuario_id, e.tenant_id) as nome,
             date(e.criado_em at time zone 'America/Belem') as dia,
             count(*) filter (where e.evento = 'ocorrencia_criada') as ocorrencias,
             count(*) filter (where e.evento in ('foto_capturada','audio_gravado','documento_capturado')) as capturas
      from evento_uso e
      where e.criado_em >= now() - make_interval(days => least(coalesce(p_dias, 14), 60))
      group by 1, 2
    ) t
  );
end;
$$;


ALTER FUNCTION "public"."telemetria_atividade"("p_dias" integer) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."telemetria_download_por_usuario"("p_dias" integer DEFAULT 30) RETURNS "jsonb"
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions'
    AS $$
begin
  if not telemetria_liberada() then
    raise exception 'telemetria restrita';
  end if;
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
      'municipio', municipio,
      'nome', nome,
      'vezes', vezes,
      'ultimo', ultimo,
      'kb_ultimo', kb_ultimo,
      'seg_medio', seg_medio
    ) order by ultimo desc nulls last), '[]'::jsonb)
    from (
      select
        coalesce(t.nome, 'sem tenant') as municipio,
        interno.pessoa_sem_nome(e.usuario_id, e.tenant_id) as nome,
        count(*) as vezes,
        max(e.criado_em) as ultimo,
        round(
          (array_agg((e.propriedades->>'bytes')::numeric order by e.criado_em desc))[1] / 1024.0
        ) as kb_ultimo,
        round(avg((e.propriedades->>'duracao_ms')::numeric) / 1000.0, 1) as seg_medio
      from evento_uso e
      left join tenant t on t.id = e.tenant_id
      where e.evento = 'download_recorte'
        and e.criado_em >= now() - make_interval(days => least(coalesce(p_dias, 30), 90))
      group by 1, 2
    ) x
  );
end;
$$;


ALTER FUNCTION "public"."telemetria_download_por_usuario"("p_dias" integer) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."telemetria_downloads"("p_dias" integer DEFAULT 30) RETURNS "jsonb"
    LANGUAGE "plpgsql" STABLE
    SET "search_path" TO 'public', 'extensions'
    AS $$
begin
  if not telemetria_liberada() then
    raise exception 'telemetria restrita';
  end if;
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
      'evento', evento, 'vezes', vezes,
      'mediana_s', mediana_s, 'media_mb', media_mb
    ) order by evento), '[]'::jsonb)
    from (
      select evento, count(*) as vezes,
             round((percentile_cont(0.5) within group (
               order by (propriedades->>'duracao_ms')::numeric) / 1000)::numeric, 1) as mediana_s,
             round(avg(coalesce(
               (propriedades->>'mb_estimado')::numeric,
               (propriedades->>'bytes')::numeric / 1048576))::numeric, 1) as media_mb
      from evento_uso
      where evento in ('download_recorte','download_satelite')
        and criado_em >= now() - make_interval(days => least(coalesce(p_dias, 30), 90))
      group by evento
    ) t
  );
end;
$$;


ALTER FUNCTION "public"."telemetria_downloads"("p_dias" integer) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."telemetria_funil"("p_dias" integer DEFAULT 30) RETURNS "jsonb"
    LANGUAGE "plpgsql" STABLE
    SET "search_path" TO 'public', 'extensions'
    AS $$
begin
  if not telemetria_liberada() then
    raise exception 'telemetria restrita';
  end if;
  return (
    with eu as (select meu_municipio() as m),
    corte as (select make_interval(days => least(coalesce(p_dias, 30), 90)) as janela)
    select jsonb_build_object(
      'no_recorte', (select count(*) from alerta_prioritario, eu where cod_municipio_ibge = eu.m),
      'abertos', (select count(*) from evento_uso, corte
                  where evento = 'alerta_aberto' and criado_em >= now() - corte.janela),
      'registrar', (select count(*) from evento_uso, corte
                    where evento = 'registro_via_alerta' and criado_em >= now() - corte.janela),
      'ocorrencias', (select count(*) from ocorrencia, corte
                      where alerta_id is not null and recebido_em >= now() - corte.janela)
    )
  );
end;
$$;


ALTER FUNCTION "public"."telemetria_funil"("p_dias" integer) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."telemetria_integridade"() RETURNS "jsonb"
    LANGUAGE "plpgsql" STABLE
    SET "search_path" TO 'public', 'extensions'
    AS $$
begin
  if not telemetria_liberada() then
    raise exception 'telemetria restrita';
  end if;
  return (
    select jsonb_build_object(
      'origem_coordenada', (
        select coalesce(jsonb_object_agg(coalesce(origem_coordenada, 'ausente'), n), '{}'::jsonb)
        from (select origem_coordenada, count(*) as n from registro group by 1) t
      ),
      'concluidas_sem_evidencia', (
        select count(*) from ocorrencia o
        where o.status = 'concluida'
          and not exists (select 1 from registro r where r.ocorrencia_id = o.id)
      ),
      'concluidas', (select count(*) from ocorrencia where status = 'concluida'),
      'conflitos_30d', (
        select count(*) from auditoria_conflito
        where recebido_em >= now() - interval '30 days'
      )
    )
  );
end;
$$;


ALTER FUNCTION "public"."telemetria_integridade"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."telemetria_liberada"() RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  select exists (select 1 from interno.acesso_telemetria where perfil_id = auth.uid())
$$;


ALTER FUNCTION "public"."telemetria_liberada"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."telemetria_ocorrencias_por_dia"("p_dias" integer DEFAULT 30) RETURNS "jsonb"
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions'
    AS $$
begin
  if not telemetria_liberada() then
    raise exception 'telemetria restrita';
  end if;
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
      'dia', dia,
      'municipio', municipio,
      'criadas', criadas
    ) order by dia, municipio), '[]'::jsonb)
    from (
      -- Fuso de Belem de proposito: "criadas hoje" tem que bater com o dia do
      -- fiscal, nao com UTC. E criado_em_dispositivo, nao recebido_em: o que
      -- interessa e quando o trabalho aconteceu, nao quando a fila subiu.
      select
        (o.criado_em_dispositivo at time zone 'America/Belem')::date as dia,
        coalesce(t.nome, 'sem tenant') as municipio,
        count(*) as criadas
      from ocorrencia o
      left join tenant t on t.id = o.tenant_id
      where o.criado_em_dispositivo >= now() - make_interval(days => least(coalesce(p_dias, 30), 90))
      group by 1, 2
    ) x
  );
end;
$$;


ALTER FUNCTION "public"."telemetria_ocorrencias_por_dia"("p_dias" integer) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."telemetria_sync"("p_dias" integer DEFAULT 30) RETURNS "jsonb"
    LANGUAGE "plpgsql" STABLE
    SET "search_path" TO 'public', 'extensions'
    AS $$
begin
  if not telemetria_liberada() then
    raise exception 'telemetria restrita';
  end if;
  return (
    with regs as (
      select date(recebido_em) as dia,
             extract(epoch from (recebido_em - criado_em_dispositivo)) / 60 as lag_min
      from registro
      where recebido_em >= now() - make_interval(days => least(coalesce(p_dias, 30), 90))
        and criado_em_dispositivo is not null
        and recebido_em >= criado_em_dispositivo
    ),
    eventos as (
      select date(criado_em) as dia,
             count(*) filter (where evento = 'sync_falhou') as falhas,
             count(*) filter (where evento = 'sessao_expirada') as sessoes_expiradas
      from evento_uso
      where criado_em >= now() - make_interval(days => least(coalesce(p_dias, 30), 90))
      group by 1
    )
    select coalesce(jsonb_agg(jsonb_build_object(
      'dia', d.dia,
      'p50_min', round(d.p50::numeric, 1),
      'p90_min', round(d.p90::numeric, 1),
      'registros', d.registros,
      'falhas', coalesce(e.falhas, 0),
      'sessoes_expiradas', coalesce(e.sessoes_expiradas, 0)
    ) order by d.dia), '[]'::jsonb)
    from (
      select dia, count(*) as registros,
             percentile_cont(0.5) within group (order by lag_min) as p50,
             percentile_cont(0.9) within group (order by lag_min) as p90
      from regs group by dia
    ) d
    left join eventos e on e.dia = d.dia
  );
end;
$$;


ALTER FUNCTION "public"."telemetria_sync"("p_dias" integer) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."telemetria_web"("p_dias" integer DEFAULT 30) RETURNS "jsonb"
    LANGUAGE "plpgsql" STABLE
    SET "search_path" TO 'public', 'extensions'
    AS $$
begin
  if not telemetria_liberada() then
    raise exception 'telemetria restrita';
  end if;
  return (
    select coalesce(jsonb_agg(jsonb_build_object('evento', evento, 'vezes', vezes) order by vezes desc), '[]'::jsonb)
    from (
      select evento, count(*) as vezes
      from evento_uso
      where origem = 'web'
        and criado_em >= now() - make_interval(days => least(coalesce(p_dias, 30), 90))
      group by evento
    ) t
  );
end;
$$;


ALTER FUNCTION "public"."telemetria_web"("p_dias" integer) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."terminar_carga"("p_id" bigint) RETURNS "void"
    LANGUAGE "sql" SECURITY DEFINER
    SET "search_path" TO 'public', 'interno', 'extensions'
    AS $$
  update interno.carga_etl set terminada_em = now()
   where id = p_id and terminada_em is null;
$$;


ALTER FUNCTION "public"."terminar_carga"("p_id" bigint) OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "interno"."acesso_telemetria" (
    "perfil_id" "uuid" NOT NULL,
    "criado_em" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "interno"."acesso_telemetria" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "interno"."carga_etl" (
    "id" bigint NOT NULL,
    "iniciada_em" timestamp with time zone DEFAULT "now"() NOT NULL,
    "terminada_em" timestamp with time zone,
    "origem" "text"
);


ALTER TABLE "interno"."carga_etl" OWNER TO "postgres";


COMMENT ON TABLE "interno"."carga_etl" IS 'Janela de carga do ETL. Linha aberta (terminada_em nulo) faz o recálculo de prioridade sair calado. Serve também de histórico de duração da carga.';



CREATE SEQUENCE IF NOT EXISTS "interno"."carga_etl_id_seq"
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE "interno"."carga_etl_id_seq" OWNER TO "postgres";


ALTER SEQUENCE "interno"."carga_etl_id_seq" OWNED BY "interno"."carga_etl"."id";



CREATE TABLE IF NOT EXISTS "interno"."dominio_restrito" (
    "dominio" "text" NOT NULL,
    "tenant_id" "uuid" NOT NULL,
    CONSTRAINT "dominio_restrito_dominio_check" CHECK ((("dominio" = "lower"("dominio")) AND ("dominio" !~~ '%@%'::"text")))
);


ALTER TABLE "interno"."dominio_restrito" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "interno"."juncao_ocorrencia" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "tenant_id" "uuid" NOT NULL,
    "principal_id" "uuid" NOT NULL,
    "outras" "uuid"[] NOT NULL,
    "cabecalho_antes" "jsonb" NOT NULL,
    "cabecalho_escolhido" "jsonb" NOT NULL,
    "constatacao_criada" "uuid",
    "notas_criadas" "uuid"[] DEFAULT '{}'::"uuid"[] NOT NULL,
    "feita_por" "uuid" NOT NULL,
    "feita_em" timestamp with time zone DEFAULT "now"() NOT NULL,
    "desfeita_por" "uuid",
    "desfeita_em" timestamp with time zone
);

ALTER TABLE ONLY "interno"."juncao_ocorrencia" FORCE ROW LEVEL SECURITY;


ALTER TABLE "interno"."juncao_ocorrencia" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "interno"."perfil_tenant_removido_0129" (
    "perfil_id" "uuid" NOT NULL,
    "tenant_id" "uuid" NOT NULL,
    "removido_em" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "interno"."perfil_tenant_removido_0129" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "interno"."uso_ia" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "perfil_id" "uuid" NOT NULL,
    "tenant_id" "uuid" NOT NULL,
    "acao" "text" NOT NULL,
    "modelo" "text",
    "custo_centavos" numeric,
    "criado_em" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "interno"."uso_ia" OWNER TO "postgres";


COMMENT ON TABLE "interno"."uso_ia" IS 'Uma linha por chamada paga da relatorio-ia (0125). Quem escreve: reservar_uso_ia e registrar_custo_ia.';



CREATE TABLE IF NOT EXISTS "public"."alerta" (
    "id" bigint NOT NULL,
    "fonte" "text" NOT NULL,
    "id_fonte" "text" NOT NULL,
    "classe" "text",
    "data_alerta" "date",
    "area_ha" numeric,
    "sensor" "text",
    "satelite" "text",
    "unidade_conservacao" "text",
    "cod_municipio_ibge" "text" NOT NULL,
    "municipio" "text",
    "uf" "text",
    "geom" "extensions"."geometry"(MultiPolygon,4326) NOT NULL,
    "assinatura" "text" GENERATED ALWAYS AS ("public"."assinatura_de_alerta"("geom", "data_alerta", "classe")) STORED
);


ALTER TABLE "public"."alerta" OWNER TO "postgres";


ALTER TABLE "public"."alerta" ALTER COLUMN "id" ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME "public"."alerta_id_seq"
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);



CREATE TABLE IF NOT EXISTS "public"."auditoria" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "tenant_id" "uuid" NOT NULL,
    "autor_id" "uuid",
    "acao" "text" NOT NULL,
    "entidade" "text" NOT NULL,
    "entidade_id" "text",
    "detalhe" "jsonb",
    "criado_em" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "auditoria_acao_check" CHECK (("acao" = ANY (ARRAY['criacao'::"text", 'edicao'::"text", 'exportacao'::"text", 'exclusao'::"text"])))
);

ALTER TABLE ONLY "public"."auditoria" FORCE ROW LEVEL SECURITY;


ALTER TABLE "public"."auditoria" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."auditoria_conflito" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "tenant_id" "uuid" NOT NULL,
    "entidade" "text" NOT NULL,
    "entidade_id" "uuid" NOT NULL,
    "versao_perdedora" "jsonb" NOT NULL,
    "timestamp_perdedor" timestamp with time zone NOT NULL,
    "timestamp_vencedor" timestamp with time zone NOT NULL,
    "recebido_em" timestamp with time zone DEFAULT "now"() NOT NULL,
    "motivo" "text"
);

ALTER TABLE ONLY "public"."auditoria_conflito" FORCE ROW LEVEL SECURITY;


ALTER TABLE "public"."auditoria_conflito" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."auto_infracao" (
    "id" bigint NOT NULL,
    "num_auto" "text",
    "serie" "text",
    "tipo_auto" "text",
    "des_infracao" "text",
    "tipo_infracao" "text",
    "gravidade" "text",
    "valor" numeric,
    "area_ha" numeric,
    "data_auto" timestamp with time zone,
    "nome_infrator" "text",
    "cpf_cnpj_infrator" "text",
    "num_processo" "text",
    "cod_municipio_ibge" "text" NOT NULL,
    "municipio" "text",
    "uf" "text",
    "geom" "extensions"."geometry"(Point,4326),
    "fonte" "text" DEFAULT 'IBAMA'::"text" NOT NULL,
    "enquadramento" "text",
    "agente" "text",
    "nome_imovel" "text"
);


ALTER TABLE "public"."auto_infracao" OWNER TO "postgres";


ALTER TABLE "public"."auto_infracao" ALTER COLUMN "id" ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME "public"."auto_infracao_id_seq"
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);



CREATE TABLE IF NOT EXISTS "public"."autorizacao_supressao" (
    "id" bigint NOT NULL,
    "nro_autorizacao" "text",
    "data_emissao" "date",
    "data_validade" "date",
    "situacao" "text",
    "detentor" "text",
    "cod_car" "text",
    "area_ha" numeric,
    "finalidade" "text",
    "cod_municipio_ibge" "text" NOT NULL,
    "municipio" "text",
    "uf" "text",
    "geom" "extensions"."geometry"(Point,4326),
    "cod_car_norm" "text" GENERATED ALWAYS AS ("public"."normalizar_car"("cod_car")) STORED
);


ALTER TABLE "public"."autorizacao_supressao" OWNER TO "postgres";


ALTER TABLE "public"."autorizacao_supressao" ALTER COLUMN "id" ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME "public"."autorizacao_supressao_id_seq"
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);



CREATE TABLE IF NOT EXISTS "public"."autuado" (
    "id" "uuid" NOT NULL,
    "tenant_id" "uuid" NOT NULL,
    "ocorrencia_id" "uuid" NOT NULL,
    "autor_id" "uuid" NOT NULL,
    "nome" "text",
    "cpf_cnpj" "text",
    "logradouro" "text",
    "cep" "text",
    "atividade" "text",
    "telefone" "text",
    "bairro" "text",
    "municipio" "text",
    "uf" "text",
    "numero" "text",
    "rg" "text",
    "complemento" "text",
    "apelido" "text",
    "inscricao_estadual" "text",
    "representante" "text",
    "naturalidade" "text",
    "estado_civil" "text",
    "email" "text",
    "criado_em_dispositivo" timestamp with time zone NOT NULL,
    "atualizado_em_dispositivo" timestamp with time zone NOT NULL,
    "recebido_em" timestamp with time zone DEFAULT "now"() NOT NULL,
    "ocorrencia_origem_id" "uuid"
);

ALTER TABLE ONLY "public"."autuado" FORCE ROW LEVEL SECURITY;


ALTER TABLE "public"."autuado" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."desembargo_area" (
    "id" bigint NOT NULL,
    "num_desembargo" "text",
    "num_embargo" "text",
    "interessado" "text",
    "nome_imovel" "text",
    "cpf_cnpj" "text",
    "cod_car" "text",
    "motivo" "text",
    "data_lavratura" "date",
    "area_ha" numeric,
    "observacao" "text",
    "fonte" "text" DEFAULT 'SEMMA'::"text" NOT NULL,
    "cod_municipio_ibge" "text" NOT NULL,
    "municipio" "text",
    "uf" "text",
    "geom" "extensions"."geometry"(MultiPolygon,4326),
    "cod_car_norm" "text" GENERATED ALWAYS AS ("public"."normalizar_car"("cod_car")) STORED,
    "num_embargo_norm" "text" GENERATED ALWAYS AS ("public"."normalizar_termo"("num_embargo")) STORED
);


ALTER TABLE "public"."desembargo_area" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."embargo_area" (
    "id" bigint NOT NULL,
    "num_tad" "text",
    "serie_tad" "text",
    "nome_embargado" "text",
    "cpf_cnpj" "text",
    "nome_imovel" "text",
    "tipo_area" "text",
    "des_tad" "text",
    "des_infracao" "text",
    "num_processo" "text",
    "area_embargada_ha" numeric,
    "data_embargo" "date",
    "unidade_controle" "text",
    "cod_municipio_ibge" "text" NOT NULL,
    "municipio" "text",
    "uf" "text",
    "geom" "extensions"."geometry"(MultiPolygon,4326) NOT NULL,
    "fonte" "text" DEFAULT 'IBAMA'::"text" NOT NULL,
    "cod_car" "text",
    "num_auto" "text",
    "agente" "text",
    "cod_car_norm" "text" GENERATED ALWAYS AS ("public"."normalizar_car"("cod_car")) STORED,
    "num_tad_norm" "text" GENERATED ALWAYS AS ("public"."normalizar_termo"("num_tad")) STORED,
    "geom_simples" "extensions"."geometry" GENERATED ALWAYS AS ("extensions"."st_simplifypreservetopology"("geom", (0.0001)::double precision)) STORED
);


ALTER TABLE "public"."embargo_area" OWNER TO "postgres";


COMMENT ON COLUMN "public"."embargo_area"."cod_car" IS 'Código do CAR do imóvel embargado. Só a base municipal traz; a do IBAMA não.';



CREATE TABLE IF NOT EXISTS "public"."imovel_car" (
    "cod_imovel" "text" NOT NULL,
    "status_imovel" "text",
    "condicao" "text",
    "tipo_imovel" "text",
    "area_ha" numeric,
    "dat_criacao" "date",
    "dat_atualizacao" "date",
    "cod_municipio_ibge" "text" NOT NULL,
    "municipio" "text",
    "uf" "text",
    "geom" "extensions"."geometry"(MultiPolygon,4326) NOT NULL,
    "geom_simples" "extensions"."geometry" GENERATED ALWAYS AS ("extensions"."st_simplifypreservetopology"("geom", (0.0001)::double precision)) STORED
);


ALTER TABLE "public"."imovel_car" OWNER TO "postgres";


CREATE OR REPLACE VIEW "public"."chave_sem_match" WITH ("security_invoker"='on') AS
 SELECT 'embargo_area'::"text" AS "tabela",
    ("ea"."id")::"text" AS "registro",
    "ea"."cod_car" AS "chave",
    'cod_car sem imovel_car correspondente'::"text" AS "problema",
    "ea"."cod_municipio_ibge",
    "ea"."fonte"
   FROM "public"."embargo_area" "ea"
  WHERE (("ea"."cod_car" IS NOT NULL) AND (("ea"."cod_car_norm" IS NULL) OR (NOT (EXISTS ( SELECT 1
           FROM "public"."imovel_car" "c"
          WHERE ("c"."cod_imovel" = "ea"."cod_car_norm"))))))
UNION ALL
 SELECT 'desembargo_area'::"text" AS "tabela",
    ("d"."id")::"text" AS "registro",
    COALESCE("d"."num_embargo", "d"."cod_car") AS "chave",
    'não casa com nenhum embargo'::"text" AS "problema",
    "d"."cod_municipio_ibge",
    "d"."fonte"
   FROM "public"."desembargo_area" "d"
  WHERE (NOT (EXISTS ( SELECT 1
           FROM "public"."embargo_area" "ea"
          WHERE (("ea"."cod_municipio_ibge" = "d"."cod_municipio_ibge") AND ((("d"."num_embargo_norm" IS NOT NULL) AND ("ea"."num_tad_norm" IS NOT NULL) AND ("d"."num_embargo_norm" = "ea"."num_tad_norm")) OR (("d"."cod_car_norm" IS NOT NULL) AND ("d"."cod_car_norm" = "ea"."cod_car_norm")))))))
UNION ALL
 SELECT 'autorizacao_supressao'::"text" AS "tabela",
    ("s"."id")::"text" AS "registro",
    "s"."cod_car" AS "chave",
    'cod_car sem imovel_car correspondente'::"text" AS "problema",
    "s"."cod_municipio_ibge",
    'SINAFLOR'::"text" AS "fonte"
   FROM "public"."autorizacao_supressao" "s"
  WHERE (("s"."cod_car" IS NOT NULL) AND (("s"."cod_car_norm" IS NULL) OR (NOT (EXISTS ( SELECT 1
           FROM "public"."imovel_car" "c"
          WHERE ("c"."cod_imovel" = "s"."cod_car_norm"))))));


ALTER VIEW "public"."chave_sem_match" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."cobertura_base" (
    "cod_municipio_ibge" "text" NOT NULL,
    "autos_com_geo" bigint NOT NULL,
    "autos_ibama" bigint NOT NULL,
    "autos_secretaria" bigint NOT NULL,
    "autos_sem_geo" bigint NOT NULL,
    "embargos" bigint NOT NULL,
    "embargos_ibama" bigint NOT NULL,
    "embargos_secretaria" bigint NOT NULL,
    "desembargos" bigint NOT NULL,
    "autorizacoes" bigint NOT NULL,
    "imoveis_car" bigint NOT NULL,
    "alertas" bigint NOT NULL,
    "calculado_em" timestamp with time zone DEFAULT "now"() NOT NULL
);

ALTER TABLE ONLY "public"."cobertura_base" FORCE ROW LEVEL SECURITY;


ALTER TABLE "public"."cobertura_base" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."constatacao" (
    "id" "uuid" NOT NULL,
    "tenant_id" "uuid" NOT NULL,
    "ocorrencia_id" "uuid" NOT NULL,
    "autor_id" "uuid" NOT NULL,
    "tipo_dano" "public"."tipo_dano",
    "descricao" "text",
    "area_estimada_ha" numeric(12,2),
    "geom" "extensions"."geometry"(Point,4326),
    "precisao_m" numeric(8,1),
    "campos_extras" "jsonb",
    "criado_em_dispositivo" timestamp with time zone NOT NULL,
    "atualizado_em_dispositivo" timestamp with time zone NOT NULL,
    "recebido_em" timestamp with time zone DEFAULT "now"() NOT NULL,
    "endereco" "text",
    "bairro" "text",
    "cep" "text"
);

ALTER TABLE ONLY "public"."constatacao" FORCE ROW LEVEL SECURITY;


ALTER TABLE "public"."constatacao" OWNER TO "postgres";


CREATE SEQUENCE IF NOT EXISTS "public"."desembargo_area_id_seq"
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE "public"."desembargo_area_id_seq" OWNER TO "postgres";


ALTER SEQUENCE "public"."desembargo_area_id_seq" OWNED BY "public"."desembargo_area"."id";



CREATE TABLE IF NOT EXISTS "public"."embargo" (
    "id" bigint NOT NULL,
    "num_auto" "text",
    "des_infracao" "text",
    "nome_imovel" "text",
    "cpf_cnpj" "text",
    "data_embargo" "date",
    "cod_municipio_ibge" "text" NOT NULL,
    "municipio" "text",
    "uf" "text",
    "geom" "extensions"."geometry"(Point,4326) NOT NULL
);


ALTER TABLE "public"."embargo" OWNER TO "postgres";


ALTER TABLE "public"."embargo_area" ALTER COLUMN "id" ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME "public"."embargo_area_id_seq"
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);



ALTER TABLE "public"."embargo" ALTER COLUMN "id" ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME "public"."embargo_id_seq"
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);



CREATE TABLE IF NOT EXISTS "public"."estrada" (
    "id" bigint NOT NULL,
    "fonte" "text" NOT NULL,
    "id_fonte" "text",
    "classe" "text",
    "nome" "text",
    "confianca" numeric,
    "cod_municipio_ibge" "text" NOT NULL,
    "source" bigint,
    "target" bigint,
    "custo_m" double precision,
    "geom" "extensions"."geometry"(LineString,4326) NOT NULL
);


ALTER TABLE "public"."estrada" OWNER TO "postgres";


ALTER TABLE "public"."estrada" ALTER COLUMN "id" ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME "public"."estrada_id_seq"
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);



CREATE TABLE IF NOT EXISTS "public"."estrada_nodada" (
    "id" bigint NOT NULL,
    "cod_municipio_ibge" "text",
    "geom" "extensions"."geometry",
    "custo_m" double precision,
    "source" bigint,
    "target" bigint,
    "fonte" "text",
    "peso" double precision
);


ALTER TABLE "public"."estrada_nodada" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."evento_uso" (
    "id" "uuid" NOT NULL,
    "tenant_id" "uuid" NOT NULL,
    "usuario_id" "uuid" NOT NULL,
    "evento" "text" NOT NULL,
    "dispositivo" "text",
    "criado_em" timestamp with time zone NOT NULL,
    "recebido_em" timestamp with time zone DEFAULT "now"() NOT NULL,
    "propriedades" "jsonb",
    "origem" "text" DEFAULT 'app'::"text" NOT NULL,
    CONSTRAINT "evento_uso_origem_check" CHECK (("origem" = ANY (ARRAY['app'::"text", 'web'::"text"])))
);

ALTER TABLE ONLY "public"."evento_uso" FORCE ROW LEVEL SECURITY;


ALTER TABLE "public"."evento_uso" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."fonte_atualizacao" (
    "fonte" "text" NOT NULL,
    "cod_municipio_ibge" "text" NOT NULL,
    "executado_em" timestamp with time zone DEFAULT "now"() NOT NULL,
    "dado_ate" "date",
    "registros" integer
);

ALTER TABLE ONLY "public"."fonte_atualizacao" FORCE ROW LEVEL SECURITY;


ALTER TABLE "public"."fonte_atualizacao" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."limite_municipal" (
    "cod_municipio_ibge" "text" NOT NULL,
    "geom" "extensions"."geometry"(MultiPolygon,4326) NOT NULL,
    "geom_simples" "extensions"."geometry",
    "atualizado_em" timestamp with time zone DEFAULT "now"() NOT NULL
);

ALTER TABLE ONLY "public"."limite_municipal" FORCE ROW LEVEL SECURITY;


ALTER TABLE "public"."limite_municipal" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."modelo_relatorio" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "tenant_id" "uuid" NOT NULL,
    "nome" "text" NOT NULL,
    "formato" "text" NOT NULL,
    "caminho_arquivo" "text",
    "hash_sha256" "text",
    "estrutura" "jsonb" DEFAULT '{"secoes": [], "lacunas": []}'::"jsonb" NOT NULL,
    "versao" integer DEFAULT 1 NOT NULL,
    "criado_por" "uuid",
    "criado_em" timestamp with time zone DEFAULT "now"() NOT NULL,
    "atualizado_em" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "modelo_relatorio_formato_check" CHECK (("formato" = ANY (ARRAY['docx'::"text", 'pdf'::"text", 'imagem'::"text"])))
);

ALTER TABLE ONLY "public"."modelo_relatorio" FORCE ROW LEVEL SECURITY;


ALTER TABLE "public"."modelo_relatorio" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."mutacao_processada" (
    "id" "uuid" NOT NULL,
    "tenant_id" "uuid" NOT NULL,
    "recebido_em" timestamp with time zone DEFAULT "now"() NOT NULL
);

ALTER TABLE ONLY "public"."mutacao_processada" FORCE ROW LEVEL SECURITY;


ALTER TABLE "public"."mutacao_processada" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."ocorrencia" (
    "id" "uuid" NOT NULL,
    "tenant_id" "uuid" NOT NULL,
    "autor_id" "uuid" NOT NULL,
    "titulo" "text",
    "alerta_id" bigint,
    "cod_imovel" "text",
    "status" "text" DEFAULT 'aberta'::"text" NOT NULL,
    "criado_em_dispositivo" timestamp with time zone NOT NULL,
    "atualizado_em_dispositivo" timestamp with time zone NOT NULL,
    "recebido_em" timestamp with time zone DEFAULT "now"() NOT NULL,
    "ordem_fiscalizacao" "text",
    "arquivada_em" timestamp with time zone,
    "incorporada_a" "uuid",
    "incorporada_em" timestamp with time zone,
    "incorporada_por" "uuid",
    CONSTRAINT "ocorrencia_status_check" CHECK (("status" = ANY (ARRAY['aberta'::"text", 'concluida'::"text"])))
);

ALTER TABLE ONLY "public"."ocorrencia" FORCE ROW LEVEL SECURITY;


ALTER TABLE "public"."ocorrencia" OWNER TO "postgres";


COMMENT ON COLUMN "public"."ocorrencia"."arquivada_em" IS 'Quando a ocorrência foi arquivada pelo fiscal. Null = ativa. Arquivar tira da lista de trabalho do aplicativo; nada é apagado e o status original fica.';



CREATE TABLE IF NOT EXISTS "public"."perfil" (
    "id" "uuid" NOT NULL,
    "tenant_id" "uuid" NOT NULL,
    "nome" "text" NOT NULL,
    "papel" "text" NOT NULL,
    "ativo" boolean DEFAULT true NOT NULL,
    "criado_em" timestamp with time zone DEFAULT "now"() NOT NULL,
    "matricula" "text",
    CONSTRAINT "perfil_papel_check" CHECK (("papel" = ANY (ARRAY['fiscal'::"text", 'coordenador'::"text"])))
);

ALTER TABLE ONLY "public"."perfil" FORCE ROW LEVEL SECURITY;


ALTER TABLE "public"."perfil" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."perfil_tenant" (
    "perfil_id" "uuid" NOT NULL,
    "tenant_id" "uuid" NOT NULL,
    "criado_em" timestamp with time zone DEFAULT "now"() NOT NULL
);

ALTER TABLE ONLY "public"."perfil_tenant" FORCE ROW LEVEL SECURITY;


ALTER TABLE "public"."perfil_tenant" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."previsia_alerta" (
    "alerta_id" bigint NOT NULL,
    "cod_municipio_ibge" "text" NOT NULL,
    "classe" smallint
);

ALTER TABLE ONLY "public"."previsia_alerta" FORCE ROW LEVEL SECURITY;


ALTER TABLE "public"."previsia_alerta" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."previsia_carga" (
    "cod_municipio_ibge" "text" NOT NULL,
    "ano" integer NOT NULL,
    "classes" "jsonb" NOT NULL,
    "classes_provisorias" boolean DEFAULT true NOT NULL,
    "classe_aviso" smallint DEFAULT 3 NOT NULL,
    "fonte" "text" NOT NULL,
    "sha256_origem" "text" NOT NULL,
    "geojson" "jsonb" NOT NULL,
    "atualizado_em" timestamp with time zone DEFAULT "now"() NOT NULL
);

ALTER TABLE ONLY "public"."previsia_carga" FORCE ROW LEVEL SECURITY;


ALTER TABLE "public"."previsia_carga" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."previsia_celula" (
    "cod_municipio_ibge" "text" NOT NULL,
    "linha" integer NOT NULL,
    "coluna" integer NOT NULL,
    "valor" real NOT NULL,
    "classe" smallint NOT NULL,
    "geom" "extensions"."geometry"(Polygon,4326) NOT NULL
);

ALTER TABLE ONLY "public"."previsia_celula" FORCE ROW LEVEL SECURITY;


ALTER TABLE "public"."previsia_celula" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."registro" (
    "id" "uuid" NOT NULL,
    "ocorrencia_id" "uuid" NOT NULL,
    "tenant_id" "uuid" NOT NULL,
    "autor_id" "uuid" NOT NULL,
    "tipo" "text" NOT NULL,
    "texto" "text",
    "caminho_armazenamento" "text",
    "hash_sha256" "text",
    "geom" "extensions"."geometry"(Point,4326),
    "precisao_m" numeric,
    "capturado_em" timestamp with time zone NOT NULL,
    "recebido_em" timestamp with time zone DEFAULT "now"() NOT NULL,
    "tipo_documento" "public"."tipo_documento",
    "numero_documento" "text",
    "serie" "text",
    "pagina" integer,
    "status_midia" "public"."status_midia" DEFAULT 'aguardando'::"public"."status_midia" NOT NULL,
    "tamanho_bytes" bigint,
    "mime" "text",
    "hash_conferido" boolean,
    "criado_em_dispositivo" timestamp with time zone,
    "atualizado_em_dispositivo" timestamp with time zone,
    "origem_coordenada" "text",
    "documento_id" "uuid",
    "ocorrencia_origem_id" "uuid",
    CONSTRAINT "registro_origem_coordenada_check" CHECK (("origem_coordenada" = ANY (ARRAY['camera'::"text", 'exif'::"text", 'registro'::"text", 'ausente'::"text"]))),
    CONSTRAINT "registro_tipo_check" CHECK (("tipo" = ANY (ARRAY['foto'::"text", 'audio'::"text", 'ponto'::"text", 'nota'::"text", 'documento'::"text"])))
);

ALTER TABLE ONLY "public"."registro" FORCE ROW LEVEL SECURITY;


ALTER TABLE "public"."registro" OWNER TO "postgres";


COMMENT ON COLUMN "public"."registro"."atualizado_em_dispositivo" IS 'Carimbo do aparelho. É por ele que aplicar_mutacoes resolve conflito: quem chega com carimbo mais velho que o gravado é descartado e vai para auditoria_conflito.';



COMMENT ON COLUMN "public"."registro"."origem_coordenada" IS 'camera: disparo no aplicativo. exif: veio no arquivo importado. registro: posição do aparelho quando o fiscal importou a foto. ausente: sem coordenada.';



COMMENT ON COLUMN "public"."registro"."documento_id" IS 'Documento lavrado a que esta página pertence. Nulo em página capturada antes de 25/08 e em todo registro que não seja documento.';



CREATE TABLE IF NOT EXISTS "public"."relatorio" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "tenant_id" "uuid" NOT NULL,
    "nome" "text" NOT NULL,
    "modelo_id" "uuid",
    "modelo_versao" integer,
    "estado" "text" DEFAULT 'rascunho'::"text" NOT NULL,
    "criado_por" "uuid",
    "criado_em" timestamp with time zone DEFAULT "now"() NOT NULL,
    "atualizado_em" timestamp with time zone DEFAULT "now"() NOT NULL,
    "processado_em" timestamp with time zone,
    CONSTRAINT "relatorio_estado_check" CHECK (("estado" = ANY (ARRAY['rascunho'::"text", 'exportado'::"text"])))
);

ALTER TABLE ONLY "public"."relatorio" FORCE ROW LEVEL SECURITY;


ALTER TABLE "public"."relatorio" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."relatorio_campo" (
    "relatorio_id" "uuid" NOT NULL,
    "chave" "text" NOT NULL,
    "candidatos" "jsonb" DEFAULT '[]'::"jsonb" NOT NULL,
    "escolhido" integer,
    "valor_manual" "text",
    "aprovado" boolean DEFAULT false NOT NULL,
    "atualizado_em" timestamp with time zone DEFAULT "now"() NOT NULL
);

ALTER TABLE ONLY "public"."relatorio_campo" FORCE ROW LEVEL SECURITY;


ALTER TABLE "public"."relatorio_campo" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."relatorio_leitura" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "relatorio_id" "uuid" NOT NULL,
    "tipo" "text" NOT NULL,
    "registro_id" "uuid",
    "provedor" "text",
    "modelo" "text",
    "versao_prompt" "text",
    "bruto" "jsonb",
    "erro" "text",
    "custo_centavos" numeric(10,4),
    "criado_em" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "relatorio_leitura_tipo_check" CHECK (("tipo" = ANY (ARRAY['documento'::"text", 'audio'::"text", 'redacao'::"text", 'estrutura'::"text"])))
);

ALTER TABLE ONLY "public"."relatorio_leitura" FORCE ROW LEVEL SECURITY;


ALTER TABLE "public"."relatorio_leitura" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."relatorio_ocorrencia" (
    "relatorio_id" "uuid" NOT NULL,
    "ocorrencia_id" "uuid" NOT NULL
);

ALTER TABLE ONLY "public"."relatorio_ocorrencia" FORCE ROW LEVEL SECURITY;


ALTER TABLE "public"."relatorio_ocorrencia" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."tenant" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "slug" "text" NOT NULL,
    "nome" "text" NOT NULL,
    "cod_municipio_ibge" "text" NOT NULL,
    "uf" "text" NOT NULL,
    "criado_em" timestamp with time zone DEFAULT "now"() NOT NULL,
    "centro_lat" double precision,
    "centro_lon" double precision,
    "tem_modelo_documento" boolean DEFAULT false NOT NULL,
    "de_teste" boolean DEFAULT false NOT NULL
);

ALTER TABLE ONLY "public"."tenant" FORCE ROW LEVEL SECURITY;


ALTER TABLE "public"."tenant" OWNER TO "postgres";


COMMENT ON COLUMN "public"."tenant"."de_teste" IS 'Órgão de teste (sem dado real de secretaria): pode ser acrescentado a qualquer conta. Órgão real só é visto por quem tem ele como casa (0129).';



CREATE TABLE IF NOT EXISTS "public"."tenant_ativo" (
    "perfil_id" "uuid" NOT NULL,
    "tenant_id" "uuid" NOT NULL,
    "escolhido_em" timestamp with time zone DEFAULT "now"() NOT NULL,
    "cliente" "text" DEFAULT 'web'::"text" NOT NULL,
    CONSTRAINT "tenant_ativo_cliente_valido" CHECK (("cliente" = ANY (ARRAY['web'::"text", 'app'::"text"])))
);

ALTER TABLE ONLY "public"."tenant_ativo" FORCE ROW LEVEL SECURITY;


ALTER TABLE "public"."tenant_ativo" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."trilha" (
    "id" "uuid" NOT NULL,
    "tenant_id" "uuid" NOT NULL,
    "ocorrencia_id" "uuid" NOT NULL,
    "autor_id" "uuid" NOT NULL,
    "pontos" "jsonb" NOT NULL,
    "iniciada_em" timestamp with time zone,
    "encerrada_em" timestamp with time zone,
    "criado_em_dispositivo" timestamp with time zone NOT NULL,
    "atualizado_em_dispositivo" timestamp with time zone NOT NULL,
    "recebido_em" timestamp with time zone DEFAULT "now"() NOT NULL,
    "ocorrencia_origem_id" "uuid"
);

ALTER TABLE ONLY "public"."trilha" FORCE ROW LEVEL SECURITY;


ALTER TABLE "public"."trilha" OWNER TO "postgres";


ALTER TABLE ONLY "interno"."carga_etl" ALTER COLUMN "id" SET DEFAULT "nextval"('"interno"."carga_etl_id_seq"'::"regclass");



ALTER TABLE ONLY "public"."desembargo_area" ALTER COLUMN "id" SET DEFAULT "nextval"('"public"."desembargo_area_id_seq"'::"regclass");



ALTER TABLE ONLY "interno"."acesso_telemetria"
    ADD CONSTRAINT "acesso_telemetria_pkey" PRIMARY KEY ("perfil_id");



ALTER TABLE ONLY "interno"."carga_etl"
    ADD CONSTRAINT "carga_etl_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "interno"."dominio_restrito"
    ADD CONSTRAINT "dominio_restrito_pkey" PRIMARY KEY ("dominio");



ALTER TABLE ONLY "interno"."juncao_ocorrencia"
    ADD CONSTRAINT "juncao_ocorrencia_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "interno"."uso_ia"
    ADD CONSTRAINT "uso_ia_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."alerta_feedback"
    ADD CONSTRAINT "alerta_feedback_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."alerta"
    ADD CONSTRAINT "alerta_fonte_id_fonte_key" UNIQUE ("fonte", "id_fonte");



ALTER TABLE ONLY "public"."alerta"
    ADD CONSTRAINT "alerta_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."alerta_prioritario"
    ADD CONSTRAINT "alerta_prioritario_pkey" PRIMARY KEY ("alerta_id");



ALTER TABLE ONLY "public"."auditoria_conflito"
    ADD CONSTRAINT "auditoria_conflito_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."auditoria"
    ADD CONSTRAINT "auditoria_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."auto_infracao"
    ADD CONSTRAINT "auto_infracao_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."autorizacao_supressao"
    ADD CONSTRAINT "autorizacao_supressao_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."autuado"
    ADD CONSTRAINT "autuado_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."cobertura_base"
    ADD CONSTRAINT "cobertura_base_pkey" PRIMARY KEY ("cod_municipio_ibge");



ALTER TABLE ONLY "public"."constatacao"
    ADD CONSTRAINT "constatacao_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."desembargo_area"
    ADD CONSTRAINT "desembargo_area_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."embargo_area"
    ADD CONSTRAINT "embargo_area_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."embargo"
    ADD CONSTRAINT "embargo_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."estrada_nodada"
    ADD CONSTRAINT "estrada_nodada_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."estrada"
    ADD CONSTRAINT "estrada_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."evento_uso"
    ADD CONSTRAINT "evento_uso_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."fonte_atualizacao"
    ADD CONSTRAINT "fonte_atualizacao_pkey" PRIMARY KEY ("fonte", "cod_municipio_ibge");



ALTER TABLE ONLY "public"."imovel_car"
    ADD CONSTRAINT "imovel_car_pkey" PRIMARY KEY ("cod_imovel");



ALTER TABLE ONLY "public"."limite_municipal"
    ADD CONSTRAINT "limite_municipal_pkey" PRIMARY KEY ("cod_municipio_ibge");



ALTER TABLE ONLY "public"."modelo_relatorio"
    ADD CONSTRAINT "modelo_relatorio_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."mutacao_processada"
    ADD CONSTRAINT "mutacao_processada_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."ocorrencia"
    ADD CONSTRAINT "ocorrencia_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."perfil"
    ADD CONSTRAINT "perfil_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."perfil_tenant"
    ADD CONSTRAINT "perfil_tenant_pkey" PRIMARY KEY ("perfil_id", "tenant_id");



ALTER TABLE ONLY "public"."previsia_alerta"
    ADD CONSTRAINT "previsia_alerta_pkey" PRIMARY KEY ("alerta_id");



ALTER TABLE ONLY "public"."previsia_carga"
    ADD CONSTRAINT "previsia_carga_pkey" PRIMARY KEY ("cod_municipio_ibge");



ALTER TABLE ONLY "public"."previsia_celula"
    ADD CONSTRAINT "previsia_celula_pkey" PRIMARY KEY ("cod_municipio_ibge", "linha", "coluna");



ALTER TABLE ONLY "public"."registro"
    ADD CONSTRAINT "registro_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."relatorio_campo"
    ADD CONSTRAINT "relatorio_campo_pkey" PRIMARY KEY ("relatorio_id", "chave");



ALTER TABLE ONLY "public"."relatorio_leitura"
    ADD CONSTRAINT "relatorio_leitura_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."relatorio_ocorrencia"
    ADD CONSTRAINT "relatorio_ocorrencia_pkey" PRIMARY KEY ("relatorio_id", "ocorrencia_id");



ALTER TABLE ONLY "public"."relatorio"
    ADD CONSTRAINT "relatorio_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."tenant_ativo"
    ADD CONSTRAINT "tenant_ativo_pkey" PRIMARY KEY ("perfil_id", "cliente");



ALTER TABLE ONLY "public"."tenant"
    ADD CONSTRAINT "tenant_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."tenant"
    ADD CONSTRAINT "tenant_slug_key" UNIQUE ("slug");



ALTER TABLE ONLY "public"."trilha"
    ADD CONSTRAINT "trilha_pkey" PRIMARY KEY ("id");



CREATE INDEX "carga_etl_aberta" ON "interno"."carga_etl" USING "btree" ("iniciada_em") WHERE ("terminada_em" IS NULL);



CREATE INDEX "juncao_principal_idx" ON "interno"."juncao_ocorrencia" USING "btree" ("principal_id");



CREATE INDEX "uso_ia_perfil_idx" ON "interno"."uso_ia" USING "btree" ("perfil_id", "criado_em" DESC);



CREATE INDEX "uso_ia_tenant_idx" ON "interno"."uso_ia" USING "btree" ("tenant_id", "criado_em" DESC);



CREATE INDEX "alerta_feedback_alerta_idx" ON "public"."alerta_feedback" USING "btree" ("alerta_gid");



CREATE INDEX "alerta_feedback_tenant_idx" ON "public"."alerta_feedback" USING "btree" ("tenant_id");



CREATE UNIQUE INDEX "alerta_fonte_assinatura_idx" ON "public"."alerta" USING "btree" ("fonte", "assinatura");



CREATE INDEX "alerta_geom_idx" ON "public"."alerta" USING "gist" ("geom");



CREATE INDEX "alerta_municipio_data_idx" ON "public"."alerta" USING "btree" ("cod_municipio_ibge", "data_alerta" DESC);



CREATE INDEX "alerta_prioritario_geom_idx" ON "public"."alerta_prioritario" USING "gist" ("geom_centro");



CREATE INDEX "alerta_prioritario_municipio_data_idx" ON "public"."alerta_prioritario" USING "btree" ("cod_municipio_ibge", "data_alerta" DESC NULLS LAST);



CREATE INDEX "alerta_prioritario_municipio_score_idx" ON "public"."alerta_prioritario" USING "btree" ("cod_municipio_ibge", "score" DESC, "data_alerta" DESC);



CREATE INDEX "auditoria_conflito_entidade_idx" ON "public"."auditoria_conflito" USING "btree" ("entidade", "entidade_id");



CREATE INDEX "auditoria_conflito_tenant_idx" ON "public"."auditoria_conflito" USING "btree" ("tenant_id", "recebido_em" DESC);



CREATE INDEX "auditoria_entidade_idx" ON "public"."auditoria" USING "btree" ("entidade", "entidade_id");



CREATE INDEX "auditoria_tenant_idx" ON "public"."auditoria" USING "btree" ("tenant_id", "criado_em" DESC);



CREATE INDEX "auto_infracao_fonte_idx" ON "public"."auto_infracao" USING "btree" ("cod_municipio_ibge", "fonte");



CREATE INDEX "auto_infracao_geom_idx" ON "public"."auto_infracao" USING "gist" ("geom");



CREATE INDEX "auto_infracao_municipio_idx" ON "public"."auto_infracao" USING "btree" ("cod_municipio_ibge");



CREATE INDEX "autorizacao_supressao_car_idx" ON "public"."autorizacao_supressao" USING "btree" ("cod_car");



CREATE INDEX "autorizacao_supressao_cod_car_norm_idx" ON "public"."autorizacao_supressao" USING "btree" ("cod_car_norm");



CREATE INDEX "autorizacao_supressao_geom_idx" ON "public"."autorizacao_supressao" USING "gist" ("geom");



CREATE INDEX "autuado_ocorrencia_idx" ON "public"."autuado" USING "btree" ("ocorrencia_id");



CREATE INDEX "autuado_tenant_idx" ON "public"."autuado" USING "btree" ("tenant_id");



CREATE INDEX "constatacao_geom_idx" ON "public"."constatacao" USING "gist" ("geom");



CREATE INDEX "constatacao_ocorrencia_idx" ON "public"."constatacao" USING "btree" ("ocorrencia_id");



CREATE UNIQUE INDEX "constatacao_ocorrencia_unico" ON "public"."constatacao" USING "btree" ("ocorrencia_id");



CREATE INDEX "constatacao_tenant_idx" ON "public"."constatacao" USING "btree" ("tenant_id");



CREATE INDEX "desembargo_area_cod_car_norm_idx" ON "public"."desembargo_area" USING "btree" ("cod_municipio_ibge", "cod_car_norm");



CREATE INDEX "desembargo_area_geom_idx" ON "public"."desembargo_area" USING "gist" ("geom");



CREATE INDEX "desembargo_area_mun_idx" ON "public"."desembargo_area" USING "btree" ("cod_municipio_ibge");



CREATE INDEX "desembargo_area_num_idx" ON "public"."desembargo_area" USING "btree" ("cod_municipio_ibge", "num_embargo");



CREATE INDEX "embargo_area_cod_car_norm_idx" ON "public"."embargo_area" USING "btree" ("cod_municipio_ibge", "cod_car_norm");



CREATE INDEX "embargo_area_fonte_idx" ON "public"."embargo_area" USING "btree" ("cod_municipio_ibge", "fonte");



CREATE INDEX "embargo_area_geom_idx" ON "public"."embargo_area" USING "gist" ("geom");



CREATE INDEX "embargo_area_municipio_idx" ON "public"."embargo_area" USING "btree" ("cod_municipio_ibge");



CREATE INDEX "embargo_geom_idx" ON "public"."embargo" USING "gist" ("geom");



CREATE INDEX "embargo_municipio_idx" ON "public"."embargo" USING "btree" ("cod_municipio_ibge");



CREATE INDEX "estrada_geom_idx" ON "public"."estrada" USING "gist" ("geom");



CREATE INDEX "estrada_municipio_idx" ON "public"."estrada" USING "btree" ("cod_municipio_ibge");



CREATE INDEX "estrada_nodada_fonte_idx" ON "public"."estrada_nodada" USING "btree" ("fonte");



CREATE INDEX "estrada_nodada_geom_idx" ON "public"."estrada_nodada" USING "gist" ("geom");



CREATE INDEX "estrada_nodada_source_idx" ON "public"."estrada_nodada" USING "btree" ("source");



CREATE INDEX "estrada_nodada_target_idx" ON "public"."estrada_nodada" USING "btree" ("target");



CREATE INDEX "estrada_source_idx" ON "public"."estrada" USING "btree" ("source");



CREATE INDEX "estrada_target_idx" ON "public"."estrada" USING "btree" ("target");



CREATE INDEX "evento_uso_tenant_idx" ON "public"."evento_uso" USING "btree" ("tenant_id", "criado_em" DESC);



CREATE INDEX "imovel_car_geom_idx" ON "public"."imovel_car" USING "gist" ("geom");



CREATE INDEX "imovel_car_municipio_idx" ON "public"."imovel_car" USING "btree" ("cod_municipio_ibge");



CREATE INDEX "modelo_relatorio_tenant_idx" ON "public"."modelo_relatorio" USING "btree" ("tenant_id");



CREATE INDEX "mutacao_processada_tenant_idx" ON "public"."mutacao_processada" USING "btree" ("tenant_id");



CREATE INDEX "ocorrencia_alerta_idx" ON "public"."ocorrencia" USING "btree" ("alerta_id");



CREATE INDEX "ocorrencia_arquivada_idx" ON "public"."ocorrencia" USING "btree" ("tenant_id", "arquivada_em");



CREATE INDEX "ocorrencia_incorporada_a_idx" ON "public"."ocorrencia" USING "btree" ("incorporada_a") WHERE ("incorporada_a" IS NOT NULL);



CREATE INDEX "ocorrencia_tenant_idx" ON "public"."ocorrencia" USING "btree" ("tenant_id", "recebido_em" DESC);



CREATE INDEX "perfil_tenant_idx" ON "public"."perfil" USING "btree" ("tenant_id");



CREATE INDEX "previsia_alerta_municipio_idx" ON "public"."previsia_alerta" USING "btree" ("cod_municipio_ibge");



CREATE INDEX "previsia_celula_geom_idx" ON "public"."previsia_celula" USING "gist" ("geom");



CREATE INDEX "registro_documento_idx" ON "public"."registro" USING "btree" ("documento_id") WHERE ("documento_id" IS NOT NULL);



CREATE INDEX "registro_ocorrencia_idx" ON "public"."registro" USING "btree" ("ocorrencia_id");



CREATE INDEX "registro_origem_idx" ON "public"."registro" USING "btree" ("ocorrencia_origem_id") WHERE ("ocorrencia_origem_id" IS NOT NULL);



CREATE INDEX "registro_tenant_idx" ON "public"."registro" USING "btree" ("tenant_id");



CREATE INDEX "relatorio_leitura_rel_idx" ON "public"."relatorio_leitura" USING "btree" ("relatorio_id");



CREATE INDEX "relatorio_ocorrencia_oc_idx" ON "public"."relatorio_ocorrencia" USING "btree" ("ocorrencia_id");



CREATE INDEX "relatorio_tenant_idx" ON "public"."relatorio" USING "btree" ("tenant_id");



CREATE INDEX "trilha_ocorrencia_idx" ON "public"."trilha" USING "btree" ("ocorrencia_id");



CREATE INDEX "trilha_tenant_idx" ON "public"."trilha" USING "btree" ("tenant_id");



CREATE OR REPLACE TRIGGER "acesso_so_ao_proprio_municipio" BEFORE INSERT OR UPDATE ON "public"."perfil_tenant" FOR EACH ROW EXECUTE FUNCTION "interno"."acesso_so_ao_proprio_municipio"();



CREATE OR REPLACE TRIGGER "alerta_que_sumiu_nao_prende" BEFORE INSERT OR UPDATE OF "alerta_id" ON "public"."ocorrencia" FOR EACH ROW EXECUTE FUNCTION "interno"."alerta_que_sumiu_nao_prende"();



CREATE OR REPLACE TRIGGER "casa_nao_deixa_secretaria_antiga" BEFORE UPDATE OF "tenant_id" ON "public"."perfil" FOR EACH ROW EXECUTE FUNCTION "interno"."acesso_so_ao_proprio_municipio"();



CREATE OR REPLACE TRIGGER "perfil_tenant_do_proprio_perfil" AFTER INSERT ON "public"."perfil" FOR EACH ROW EXECUTE FUNCTION "public"."perfil_tenant_do_proprio_perfil"();



CREATE OR REPLACE TRIGGER "portao_imazon" BEFORE INSERT OR UPDATE ON "public"."constatacao" FOR EACH ROW EXECUTE FUNCTION "interno"."portao_imazon"();



CREATE OR REPLACE TRIGGER "portao_imazon" BEFORE INSERT OR UPDATE ON "public"."ocorrencia" FOR EACH ROW EXECUTE FUNCTION "interno"."portao_imazon"();



CREATE OR REPLACE TRIGGER "portao_imazon" BEFORE INSERT OR UPDATE ON "public"."registro" FOR EACH ROW EXECUTE FUNCTION "interno"."portao_imazon"();



CREATE OR REPLACE TRIGGER "portao_imazon" BEFORE INSERT OR UPDATE ON "public"."trilha" FOR EACH ROW EXECUTE FUNCTION "interno"."portao_imazon"();



CREATE OR REPLACE TRIGGER "prova_nao_muda" BEFORE UPDATE ON "public"."registro" FOR EACH ROW EXECUTE FUNCTION "interno"."prova_nao_muda"();



ALTER TABLE ONLY "interno"."acesso_telemetria"
    ADD CONSTRAINT "acesso_telemetria_perfil_id_fkey" FOREIGN KEY ("perfil_id") REFERENCES "public"."perfil"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "interno"."dominio_restrito"
    ADD CONSTRAINT "dominio_restrito_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "interno"."juncao_ocorrencia"
    ADD CONSTRAINT "juncao_ocorrencia_desfeita_por_fkey" FOREIGN KEY ("desfeita_por") REFERENCES "public"."perfil"("id");



ALTER TABLE ONLY "interno"."juncao_ocorrencia"
    ADD CONSTRAINT "juncao_ocorrencia_feita_por_fkey" FOREIGN KEY ("feita_por") REFERENCES "public"."perfil"("id");



ALTER TABLE ONLY "interno"."juncao_ocorrencia"
    ADD CONSTRAINT "juncao_ocorrencia_principal_id_fkey" FOREIGN KEY ("principal_id") REFERENCES "public"."ocorrencia"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "interno"."juncao_ocorrencia"
    ADD CONSTRAINT "juncao_ocorrencia_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id");



ALTER TABLE ONLY "public"."alerta_feedback"
    ADD CONSTRAINT "alerta_feedback_autor_id_fkey" FOREIGN KEY ("autor_id") REFERENCES "public"."perfil"("id");



ALTER TABLE ONLY "public"."alerta_feedback"
    ADD CONSTRAINT "alerta_feedback_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id");



ALTER TABLE ONLY "public"."alerta_prioritario"
    ADD CONSTRAINT "alerta_prioritario_alerta_id_fkey" FOREIGN KEY ("alerta_id") REFERENCES "public"."alerta"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."auditoria"
    ADD CONSTRAINT "auditoria_autor_id_fkey" FOREIGN KEY ("autor_id") REFERENCES "public"."perfil"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."auditoria_conflito"
    ADD CONSTRAINT "auditoria_conflito_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id");



ALTER TABLE ONLY "public"."auditoria"
    ADD CONSTRAINT "auditoria_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id");



ALTER TABLE ONLY "public"."autuado"
    ADD CONSTRAINT "autuado_autor_id_fkey" FOREIGN KEY ("autor_id") REFERENCES "public"."perfil"("id");



ALTER TABLE ONLY "public"."autuado"
    ADD CONSTRAINT "autuado_ocorrencia_id_fkey" FOREIGN KEY ("ocorrencia_id") REFERENCES "public"."ocorrencia"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."autuado"
    ADD CONSTRAINT "autuado_ocorrencia_origem_id_fkey" FOREIGN KEY ("ocorrencia_origem_id") REFERENCES "public"."ocorrencia"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."autuado"
    ADD CONSTRAINT "autuado_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id");



ALTER TABLE ONLY "public"."constatacao"
    ADD CONSTRAINT "constatacao_autor_id_fkey" FOREIGN KEY ("autor_id") REFERENCES "public"."perfil"("id");



ALTER TABLE ONLY "public"."constatacao"
    ADD CONSTRAINT "constatacao_ocorrencia_id_fkey" FOREIGN KEY ("ocorrencia_id") REFERENCES "public"."ocorrencia"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."constatacao"
    ADD CONSTRAINT "constatacao_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id");



ALTER TABLE ONLY "public"."evento_uso"
    ADD CONSTRAINT "evento_uso_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id");



ALTER TABLE ONLY "public"."evento_uso"
    ADD CONSTRAINT "evento_uso_usuario_id_fkey" FOREIGN KEY ("usuario_id") REFERENCES "public"."perfil"("id");



ALTER TABLE ONLY "public"."modelo_relatorio"
    ADD CONSTRAINT "modelo_relatorio_criado_por_fkey" FOREIGN KEY ("criado_por") REFERENCES "public"."perfil"("id");



ALTER TABLE ONLY "public"."modelo_relatorio"
    ADD CONSTRAINT "modelo_relatorio_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id");



ALTER TABLE ONLY "public"."mutacao_processada"
    ADD CONSTRAINT "mutacao_processada_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id");



ALTER TABLE ONLY "public"."ocorrencia"
    ADD CONSTRAINT "ocorrencia_alerta_id_fkey" FOREIGN KEY ("alerta_id") REFERENCES "public"."alerta"("id");



ALTER TABLE ONLY "public"."ocorrencia"
    ADD CONSTRAINT "ocorrencia_autor_id_fkey" FOREIGN KEY ("autor_id") REFERENCES "public"."perfil"("id");



ALTER TABLE ONLY "public"."ocorrencia"
    ADD CONSTRAINT "ocorrencia_incorporada_a_fkey" FOREIGN KEY ("incorporada_a") REFERENCES "public"."ocorrencia"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."ocorrencia"
    ADD CONSTRAINT "ocorrencia_incorporada_por_fkey" FOREIGN KEY ("incorporada_por") REFERENCES "public"."perfil"("id");



ALTER TABLE ONLY "public"."ocorrencia"
    ADD CONSTRAINT "ocorrencia_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id");



ALTER TABLE ONLY "public"."perfil"
    ADD CONSTRAINT "perfil_id_fkey" FOREIGN KEY ("id") REFERENCES "auth"."users"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."perfil"
    ADD CONSTRAINT "perfil_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id");



ALTER TABLE ONLY "public"."perfil_tenant"
    ADD CONSTRAINT "perfil_tenant_perfil_id_fkey" FOREIGN KEY ("perfil_id") REFERENCES "public"."perfil"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."perfil_tenant"
    ADD CONSTRAINT "perfil_tenant_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id");



ALTER TABLE ONLY "public"."previsia_alerta"
    ADD CONSTRAINT "previsia_alerta_alerta_id_fkey" FOREIGN KEY ("alerta_id") REFERENCES "public"."alerta"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."previsia_alerta"
    ADD CONSTRAINT "previsia_alerta_cod_municipio_ibge_fkey" FOREIGN KEY ("cod_municipio_ibge") REFERENCES "public"."previsia_carga"("cod_municipio_ibge") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."previsia_celula"
    ADD CONSTRAINT "previsia_celula_cod_municipio_ibge_fkey" FOREIGN KEY ("cod_municipio_ibge") REFERENCES "public"."previsia_carga"("cod_municipio_ibge") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."registro"
    ADD CONSTRAINT "registro_autor_id_fkey" FOREIGN KEY ("autor_id") REFERENCES "public"."perfil"("id");



ALTER TABLE ONLY "public"."registro"
    ADD CONSTRAINT "registro_ocorrencia_id_fkey" FOREIGN KEY ("ocorrencia_id") REFERENCES "public"."ocorrencia"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."registro"
    ADD CONSTRAINT "registro_ocorrencia_origem_id_fkey" FOREIGN KEY ("ocorrencia_origem_id") REFERENCES "public"."ocorrencia"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."registro"
    ADD CONSTRAINT "registro_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id");



ALTER TABLE ONLY "public"."relatorio_campo"
    ADD CONSTRAINT "relatorio_campo_relatorio_id_fkey" FOREIGN KEY ("relatorio_id") REFERENCES "public"."relatorio"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."relatorio"
    ADD CONSTRAINT "relatorio_criado_por_fkey" FOREIGN KEY ("criado_por") REFERENCES "public"."perfil"("id");



ALTER TABLE ONLY "public"."relatorio_leitura"
    ADD CONSTRAINT "relatorio_leitura_registro_id_fkey" FOREIGN KEY ("registro_id") REFERENCES "public"."registro"("id");



ALTER TABLE ONLY "public"."relatorio_leitura"
    ADD CONSTRAINT "relatorio_leitura_relatorio_id_fkey" FOREIGN KEY ("relatorio_id") REFERENCES "public"."relatorio"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."relatorio"
    ADD CONSTRAINT "relatorio_modelo_id_fkey" FOREIGN KEY ("modelo_id") REFERENCES "public"."modelo_relatorio"("id");



ALTER TABLE ONLY "public"."relatorio_ocorrencia"
    ADD CONSTRAINT "relatorio_ocorrencia_ocorrencia_id_fkey" FOREIGN KEY ("ocorrencia_id") REFERENCES "public"."ocorrencia"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."relatorio_ocorrencia"
    ADD CONSTRAINT "relatorio_ocorrencia_relatorio_id_fkey" FOREIGN KEY ("relatorio_id") REFERENCES "public"."relatorio"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."relatorio"
    ADD CONSTRAINT "relatorio_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id");



ALTER TABLE ONLY "public"."tenant_ativo"
    ADD CONSTRAINT "tenant_ativo_perfil_id_fkey" FOREIGN KEY ("perfil_id") REFERENCES "public"."perfil"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."tenant_ativo"
    ADD CONSTRAINT "tenant_ativo_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id");



ALTER TABLE ONLY "public"."trilha"
    ADD CONSTRAINT "trilha_autor_id_fkey" FOREIGN KEY ("autor_id") REFERENCES "public"."perfil"("id");



ALTER TABLE ONLY "public"."trilha"
    ADD CONSTRAINT "trilha_ocorrencia_id_fkey" FOREIGN KEY ("ocorrencia_id") REFERENCES "public"."ocorrencia"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."trilha"
    ADD CONSTRAINT "trilha_ocorrencia_origem_id_fkey" FOREIGN KEY ("ocorrencia_origem_id") REFERENCES "public"."ocorrencia"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."trilha"
    ADD CONSTRAINT "trilha_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id");



ALTER TABLE "interno"."juncao_ocorrencia" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."alerta" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."alerta_feedback" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "alerta_feedback_por_tenant" ON "public"."alerta_feedback" TO "authenticated" USING (("tenant_id" = ( SELECT "public"."meu_tenant"() AS "meu_tenant"))) WITH CHECK (("tenant_id" = ( SELECT "public"."meu_tenant"() AS "meu_tenant")));



ALTER TABLE "public"."alerta_prioritario" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "apagar relatorio do meu tenant" ON "public"."relatorio" FOR DELETE TO "authenticated" USING (("tenant_id" = ( SELECT "public"."meu_tenant"() AS "meu_tenant")));



CREATE POLICY "atualizacao do meu municipio" ON "public"."fonte_atualizacao" FOR SELECT TO "authenticated" USING (("cod_municipio_ibge" = ( SELECT "public"."meu_municipio"() AS "meu_municipio")));



ALTER TABLE "public"."auditoria" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."auditoria_conflito" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."auto_infracao" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."autorizacao_supressao" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."autuado" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "autuados do meu tenant" ON "public"."autuado" FOR SELECT TO "authenticated" USING (("tenant_id" = ( SELECT "public"."meu_tenant"() AS "meu_tenant")));



CREATE POLICY "campos do meu relatorio" ON "public"."relatorio_campo" TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."relatorio" "r"
  WHERE (("r"."id" = "relatorio_campo"."relatorio_id") AND ("r"."tenant_id" = ( SELECT "public"."meu_tenant"() AS "meu_tenant")))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM "public"."relatorio" "r"
  WHERE (("r"."id" = "relatorio_campo"."relatorio_id") AND ("r"."tenant_id" = ( SELECT "public"."meu_tenant"() AS "meu_tenant"))))));



CREATE POLICY "cobertura do meu municipio" ON "public"."cobertura_base" FOR SELECT TO "authenticated" USING (("cod_municipio_ibge" = ( SELECT "public"."meu_municipio"() AS "meu_municipio")));



ALTER TABLE "public"."cobertura_base" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "conflitos do meu tenant" ON "public"."auditoria_conflito" FOR SELECT TO "authenticated" USING (("tenant_id" = ( SELECT "public"."meu_tenant"() AS "meu_tenant")));



ALTER TABLE "public"."constatacao" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "constatacoes do meu tenant" ON "public"."constatacao" FOR SELECT TO "authenticated" USING (("tenant_id" = ( SELECT "public"."meu_tenant"() AS "meu_tenant")));



CREATE POLICY "coordenacao le o log do proprio orgao" ON "public"."auditoria" FOR SELECT TO "authenticated" USING ((("tenant_id" = ( SELECT "public"."meu_tenant"() AS "meu_tenant")) AND ( SELECT "public"."sou_coordenador"() AS "sou_coordenador")));



CREATE POLICY "corrigir modelo do meu tenant" ON "public"."modelo_relatorio" FOR UPDATE TO "authenticated" USING (("tenant_id" = ( SELECT "public"."meu_tenant"() AS "meu_tenant"))) WITH CHECK (("tenant_id" = ( SELECT "public"."meu_tenant"() AS "meu_tenant")));



CREATE POLICY "criar modelo no meu tenant" ON "public"."modelo_relatorio" FOR INSERT TO "authenticated" WITH CHECK (("tenant_id" = ( SELECT "public"."meu_tenant"() AS "meu_tenant")));



CREATE POLICY "criar relatorio no meu tenant" ON "public"."relatorio" FOR INSERT TO "authenticated" WITH CHECK (("tenant_id" = ( SELECT "public"."meu_tenant"() AS "meu_tenant")));



ALTER TABLE "public"."desembargo_area" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "editar registro proprio ou como coordenador" ON "public"."registro" FOR UPDATE TO "authenticated" USING ((("tenant_id" = ( SELECT "public"."meu_tenant"() AS "meu_tenant")) AND (("autor_id" = ( SELECT "auth"."uid"() AS "uid")) OR ( SELECT "public"."sou_coordenador"() AS "sou_coordenador")))) WITH CHECK ((("tenant_id" = ( SELECT "public"."meu_tenant"() AS "meu_tenant")) AND (("autor_id" = ( SELECT "auth"."uid"() AS "uid")) OR ( SELECT "public"."sou_coordenador"() AS "sou_coordenador"))));



CREATE POLICY "editar relatorio do meu tenant" ON "public"."relatorio" FOR UPDATE TO "authenticated" USING (("tenant_id" = ( SELECT "public"."meu_tenant"() AS "meu_tenant"))) WITH CHECK (("tenant_id" = ( SELECT "public"."meu_tenant"() AS "meu_tenant")));



ALTER TABLE "public"."embargo" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."embargo_area" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "escolher entre os meus" ON "public"."tenant_ativo" FOR INSERT TO "authenticated" WITH CHECK ((("perfil_id" = ( SELECT "auth"."uid"() AS "uid")) AND (EXISTS ( SELECT 1
   FROM "public"."perfil_tenant" "pt"
  WHERE (("pt"."perfil_id" = ( SELECT "auth"."uid"() AS "uid")) AND ("pt"."tenant_id" = "tenant_ativo"."tenant_id"))))));



ALTER TABLE "public"."estrada" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."estrada_nodada" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."evento_uso" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "eventos do meu tenant" ON "public"."evento_uso" FOR SELECT TO "authenticated" USING (("tenant_id" = ( SELECT "public"."meu_tenant"() AS "meu_tenant")));



ALTER TABLE "public"."fonte_atualizacao" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."imovel_car" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "leituras do meu relatorio" ON "public"."relatorio_leitura" FOR SELECT TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."relatorio" "r"
  WHERE (("r"."id" = "relatorio_leitura"."relatorio_id") AND ("r"."tenant_id" = ( SELECT "public"."meu_tenant"() AS "meu_tenant"))))));



ALTER TABLE "public"."limite_municipal" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "meu tenant" ON "public"."tenant" FOR SELECT TO "authenticated" USING (("id" = ( SELECT "public"."meu_tenant"() AS "meu_tenant")));



CREATE POLICY "meus tenants" ON "public"."perfil_tenant" FOR SELECT TO "authenticated" USING (("perfil_id" = ( SELECT "auth"."uid"() AS "uid")));



CREATE POLICY "minha escolha" ON "public"."tenant_ativo" FOR SELECT TO "authenticated" USING (("perfil_id" = ( SELECT "auth"."uid"() AS "uid")));



ALTER TABLE "public"."modelo_relatorio" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "modelos do meu tenant" ON "public"."modelo_relatorio" FOR SELECT TO "authenticated" USING (("tenant_id" = ( SELECT "public"."meu_tenant"() AS "meu_tenant")));



ALTER TABLE "public"."mutacao_processada" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "mutacoes do meu tenant" ON "public"."mutacao_processada" FOR SELECT TO "authenticated" USING (("tenant_id" = ( SELECT "public"."meu_tenant"() AS "meu_tenant")));



ALTER TABLE "public"."ocorrencia" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "ocorrencias do meu tenant" ON "public"."ocorrencia" FOR SELECT TO "authenticated" USING (("tenant_id" = ( SELECT "public"."meu_tenant"() AS "meu_tenant")));



ALTER TABLE "public"."perfil" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."perfil_tenant" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "perfis do meu tenant" ON "public"."perfil" FOR SELECT TO "authenticated" USING ((("tenant_id" = ( SELECT "public"."meu_tenant"() AS "meu_tenant")) OR ("id" = ( SELECT "auth"."uid"() AS "uid"))));



CREATE POLICY "preencher minha matricula" ON "public"."perfil" FOR UPDATE TO "authenticated" USING (("id" = ( SELECT "auth"."uid"() AS "uid"))) WITH CHECK (("id" = ( SELECT "auth"."uid"() AS "uid")));



CREATE POLICY "previsia do meu municipio" ON "public"."previsia_carga" FOR SELECT TO "authenticated" USING (("cod_municipio_ibge" = ( SELECT "public"."meu_municipio"() AS "meu_municipio")));



CREATE POLICY "previsia do meu municipio" ON "public"."previsia_celula" FOR SELECT TO "authenticated" USING (("cod_municipio_ibge" = ( SELECT "public"."meu_municipio"() AS "meu_municipio")));



ALTER TABLE "public"."previsia_alerta" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."previsia_carga" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."previsia_celula" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "prioridade do meu municipio" ON "public"."alerta_prioritario" FOR SELECT TO "authenticated" USING (("cod_municipio_ibge" = ( SELECT "public"."meu_municipio"() AS "meu_municipio")));



CREATE POLICY "registrar evento no meu tenant" ON "public"."evento_uso" FOR INSERT TO "authenticated" WITH CHECK ((("tenant_id" = ( SELECT "public"."meu_tenant"() AS "meu_tenant")) AND ("usuario_id" = ( SELECT "auth"."uid"() AS "uid"))));



ALTER TABLE "public"."registro" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "registros do meu tenant" ON "public"."registro" FOR SELECT TO "authenticated" USING (("tenant_id" = ( SELECT "public"."meu_tenant"() AS "meu_tenant")));



ALTER TABLE "public"."relatorio" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."relatorio_campo" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."relatorio_leitura" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."relatorio_ocorrencia" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "relatorios do meu tenant" ON "public"."relatorio" FOR SELECT TO "authenticated" USING (("tenant_id" = ( SELECT "public"."meu_tenant"() AS "meu_tenant")));



ALTER TABLE "public"."tenant" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."tenant_ativo" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "territorio do meu municipio" ON "public"."alerta" FOR SELECT TO "authenticated" USING (("cod_municipio_ibge" = ( SELECT "public"."meu_municipio"() AS "meu_municipio")));



CREATE POLICY "territorio do meu municipio" ON "public"."auto_infracao" FOR SELECT TO "authenticated" USING (("cod_municipio_ibge" = ( SELECT "public"."meu_municipio"() AS "meu_municipio")));



CREATE POLICY "territorio do meu municipio" ON "public"."autorizacao_supressao" FOR SELECT TO "authenticated" USING (("cod_municipio_ibge" = ( SELECT "public"."meu_municipio"() AS "meu_municipio")));



CREATE POLICY "territorio do meu municipio" ON "public"."desembargo_area" FOR SELECT TO "authenticated" USING (("cod_municipio_ibge" = ( SELECT "public"."meu_municipio"() AS "meu_municipio")));



CREATE POLICY "territorio do meu municipio" ON "public"."embargo" FOR SELECT TO "authenticated" USING (("cod_municipio_ibge" = ( SELECT "public"."meu_municipio"() AS "meu_municipio")));



CREATE POLICY "territorio do meu municipio" ON "public"."embargo_area" FOR SELECT TO "authenticated" USING (("cod_municipio_ibge" = ( SELECT "public"."meu_municipio"() AS "meu_municipio")));



CREATE POLICY "territorio do meu municipio" ON "public"."estrada" FOR SELECT TO "authenticated" USING (("cod_municipio_ibge" = ( SELECT "public"."meu_municipio"() AS "meu_municipio")));



CREATE POLICY "territorio do meu municipio" ON "public"."estrada_nodada" FOR SELECT TO "authenticated" USING (("cod_municipio_ibge" = ( SELECT "public"."meu_municipio"() AS "meu_municipio")));



CREATE POLICY "territorio do meu municipio" ON "public"."imovel_car" FOR SELECT TO "authenticated" USING (("cod_municipio_ibge" = ( SELECT "public"."meu_municipio"() AS "meu_municipio")));



CREATE POLICY "territorio do meu municipio" ON "public"."limite_municipal" FOR SELECT TO "authenticated" USING (("cod_municipio_ibge" = ( SELECT "public"."meu_municipio"() AS "meu_municipio")));



ALTER TABLE "public"."trilha" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "trilhas do meu tenant" ON "public"."trilha" FOR SELECT TO "authenticated" USING (("tenant_id" = ( SELECT "public"."meu_tenant"() AS "meu_tenant")));



CREATE POLICY "trocar entre os meus" ON "public"."tenant_ativo" FOR UPDATE TO "authenticated" USING (("perfil_id" = ( SELECT "auth"."uid"() AS "uid"))) WITH CHECK ((("perfil_id" = ( SELECT "auth"."uid"() AS "uid")) AND (EXISTS ( SELECT 1
   FROM "public"."perfil_tenant" "pt"
  WHERE (("pt"."perfil_id" = ( SELECT "auth"."uid"() AS "uid")) AND ("pt"."tenant_id" = "tenant_ativo"."tenant_id"))))));



CREATE POLICY "vinculos do meu relatorio" ON "public"."relatorio_ocorrencia" TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."relatorio" "r"
  WHERE (("r"."id" = "relatorio_ocorrencia"."relatorio_id") AND ("r"."tenant_id" = ( SELECT "public"."meu_tenant"() AS "meu_tenant")))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM "public"."relatorio" "r"
  WHERE (("r"."id" = "relatorio_ocorrencia"."relatorio_id") AND ("r"."tenant_id" = ( SELECT "public"."meu_tenant"() AS "meu_tenant"))))));





ALTER PUBLICATION "supabase_realtime" OWNER TO "postgres";








GRANT USAGE ON SCHEMA "public" TO "postgres";
GRANT USAGE ON SCHEMA "public" TO "anon";
GRANT USAGE ON SCHEMA "public" TO "authenticated";
GRANT USAGE ON SCHEMA "public" TO "service_role";







































































































































































































































































































































































































































































































































































































































































































































































































































































































































































































































































































































































































































































































































































































































































































































































































































































































































































































































































































































































































































































































































































































































































































































































































































































































































































































































































































































































































































































































































































































































































































































































































































































































































































































































REVOKE ALL ON FUNCTION "interno"."acesso_so_ao_proprio_municipio"() FROM PUBLIC;



REVOKE ALL ON FUNCTION "interno"."alerta_que_sumiu_nao_prende"() FROM PUBLIC;



REVOKE ALL ON FUNCTION "interno"."carga_em_andamento"() FROM PUBLIC;



REVOKE ALL ON FUNCTION "interno"."dominio_restrito_da_sessao"() FROM PUBLIC;



REVOKE ALL ON FUNCTION "interno"."pessoa_sem_nome"("p_usuario" "uuid", "p_tenant" "uuid") FROM PUBLIC;



REVOKE ALL ON FUNCTION "interno"."ponto_da_ocorrencia"("p_id" "uuid") FROM PUBLIC;









REVOKE ALL ON FUNCTION "public"."abrir_previsia"("p_cod" "text", "p_ano" integer, "p_classes" "jsonb", "p_classes_provisorias" boolean, "p_fonte" "text", "p_sha256_origem" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."abrir_previsia"("p_cod" "text", "p_ano" integer, "p_classes" "jsonb", "p_classes_provisorias" boolean, "p_fonte" "text", "p_sha256_origem" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."alerta_geojson"("p_alerta_id" bigint) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."alerta_geojson"("p_alerta_id" bigint) TO "authenticated";
GRANT ALL ON FUNCTION "public"."alerta_geojson"("p_alerta_id" bigint) TO "service_role";



REVOKE ALL ON FUNCTION "public"."alertas_geojson"("p_limite" integer) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."alertas_geojson"("p_limite" integer) TO "authenticated";
GRANT ALL ON FUNCTION "public"."alertas_geojson"("p_limite" integer) TO "service_role";



REVOKE ALL ON FUNCTION "public"."alertas_no_recorte"("p_meses" integer, "p_teto" integer) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."alertas_no_recorte"("p_meses" integer, "p_teto" integer) TO "authenticated";
GRANT ALL ON FUNCTION "public"."alertas_no_recorte"("p_meses" integer, "p_teto" integer) TO "service_role";



REVOKE ALL ON FUNCTION "public"."ancora_do_recorte"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."ancora_do_recorte"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."ancora_do_recorte"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."apagar_entidade"("p_entidade" "text", "p_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."apagar_entidade"("p_entidade" "text", "p_id" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."apagar_entidade"("p_entidade" "text", "p_id" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."aplicar_mutacoes"("mutacoes" "jsonb") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."aplicar_mutacoes"("mutacoes" "jsonb") TO "authenticated";
GRANT ALL ON FUNCTION "public"."aplicar_mutacoes"("mutacoes" "jsonb") TO "service_role";






REVOKE ALL ON FUNCTION "public"."atualizar_cobertura"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."atualizar_cobertura"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."car_do_municipio"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."car_do_municipio"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."car_do_municipio"() TO "service_role";






REVOKE ALL ON FUNCTION "public"."checar_consistencia"("p_ocorrencias" "uuid"[]) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."checar_consistencia"("p_ocorrencias" "uuid"[]) TO "authenticated";
GRANT ALL ON FUNCTION "public"."checar_consistencia"("p_ocorrencias" "uuid"[]) TO "service_role";



REVOKE ALL ON FUNCTION "public"."classe_legivel"("p_classe" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."classe_legivel"("p_classe" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."classes_de_alerta"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."classes_de_alerta"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."classes_de_alerta"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."classificar_previsia"("p_cod" "text", "p_lote" integer) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."classificar_previsia"("p_cod" "text", "p_lote" integer) TO "service_role";



REVOKE ALL ON FUNCTION "public"."cliente_da_requisicao"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."cliente_da_requisicao"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."cliente_da_requisicao"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."cnpj_valido"("p" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."cnpj_valido"("p" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."cnpj_valido"("p" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."cobertura_das_bases"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."cobertura_das_bases"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."cobertura_das_bases"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."conta_tem_registro"("p_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."conta_tem_registro"("p_id" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."contexto_do_alerta"("p_alerta_id" bigint) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."contexto_do_alerta"("p_alerta_id" bigint) TO "authenticated";
GRANT ALL ON FUNCTION "public"."contexto_do_alerta"("p_alerta_id" bigint) TO "service_role";



REVOKE ALL ON FUNCTION "public"."cpf_cnpj_valido"("p" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."cpf_cnpj_valido"("p" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."cpf_cnpj_valido"("p" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."cpf_valido"("p" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."cpf_valido"("p" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."cpf_valido"("p" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."desfazer_juncao"("p_principal" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."desfazer_juncao"("p_principal" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."desfazer_juncao"("p_principal" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."destorcer"("p_texto" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."destorcer"("p_texto" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."diligencias_do_tenant"("p_desde" "date", "p_ate" "date", "p_autor" "uuid", "p_so_pendentes" boolean, "p_classe" "text", "p_incluir_arquivadas" boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."diligencias_do_tenant"("p_desde" "date", "p_ate" "date", "p_autor" "uuid", "p_so_pendentes" boolean, "p_classe" "text", "p_incluir_arquivadas" boolean) TO "authenticated";
GRANT ALL ON FUNCTION "public"."diligencias_do_tenant"("p_desde" "date", "p_ate" "date", "p_autor" "uuid", "p_so_pendentes" boolean, "p_classe" "text", "p_incluir_arquivadas" boolean) TO "service_role";



REVOKE ALL ON FUNCTION "public"."embargo_areas_geojson"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."embargo_areas_geojson"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."embargo_areas_geojson"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."embargos_geojson"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."embargos_geojson"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."embargos_geojson"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."escolher_tenant"("p_tenant_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."escolher_tenant"("p_tenant_id" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."escolher_tenant"("p_tenant_id" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."evidencias_no_mapa"("p_teto" integer) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."evidencias_no_mapa"("p_teto" integer) TO "authenticated";
GRANT ALL ON FUNCTION "public"."evidencias_no_mapa"("p_teto" integer) TO "service_role";



REVOKE ALL ON FUNCTION "public"."fechar_vertices"("p_tabela" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."fechar_vertices"("p_tabela" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."fundir_previsia"("p_cod" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."fundir_previsia"("p_cod" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."grounding_do_alerta"("p_alerta_id" bigint) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."grounding_do_alerta"("p_alerta_id" bigint) TO "authenticated";
GRANT ALL ON FUNCTION "public"."grounding_do_alerta"("p_alerta_id" bigint) TO "service_role";



REVOKE ALL ON FUNCTION "public"."ia_liberada"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."ia_liberada"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."ia_liberada"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."imoveis_do_municipio"("p_busca" "text", "p_limite" integer, "p_pagina" integer) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."imoveis_do_municipio"("p_busca" "text", "p_limite" integer, "p_pagina" integer) TO "authenticated";
GRANT ALL ON FUNCTION "public"."imoveis_do_municipio"("p_busca" "text", "p_limite" integer, "p_pagina" integer) TO "service_role";



REVOKE ALL ON FUNCTION "public"."imovel_geojson"("p_cod_imovel" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."imovel_geojson"("p_cod_imovel" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."imovel_geojson"("p_cod_imovel" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."ingerir_alerta"("p_dados" "jsonb") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."ingerir_alerta"("p_dados" "jsonb") TO "service_role";



REVOKE ALL ON FUNCTION "public"."ingerir_auto_infracao"("p_dados" "jsonb") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."ingerir_auto_infracao"("p_dados" "jsonb") TO "service_role";



REVOKE ALL ON FUNCTION "public"."ingerir_autorizacao_supressao"("p_dados" "jsonb") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."ingerir_autorizacao_supressao"("p_dados" "jsonb") TO "service_role";



REVOKE ALL ON FUNCTION "public"."ingerir_desembargo_area"("p_dados" "jsonb") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."ingerir_desembargo_area"("p_dados" "jsonb") TO "service_role";



REVOKE ALL ON FUNCTION "public"."ingerir_embargo"("p_dados" "jsonb") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."ingerir_embargo"("p_dados" "jsonb") TO "service_role";



REVOKE ALL ON FUNCTION "public"."ingerir_embargo_area"("p_dados" "jsonb") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."ingerir_embargo_area"("p_dados" "jsonb") TO "service_role";



REVOKE ALL ON FUNCTION "public"."ingerir_estrada"("p_dados" "jsonb") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."ingerir_estrada"("p_dados" "jsonb") TO "service_role";



REVOKE ALL ON FUNCTION "public"."ingerir_imovel_car"("p_dados" "jsonb") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."ingerir_imovel_car"("p_dados" "jsonb") TO "service_role";



REVOKE ALL ON FUNCTION "public"."ingerir_limite_municipal"("p_cod" "text", "p_geom" "jsonb") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."ingerir_limite_municipal"("p_cod" "text", "p_geom" "jsonb") TO "service_role";



REVOKE ALL ON FUNCTION "public"."ingerir_previsia_celulas"("p_cod" "text", "p_origem_lon" double precision, "p_origem_lat" double precision, "p_passo_lon" double precision, "p_passo_lat" double precision, "p_celulas" "jsonb") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."ingerir_previsia_celulas"("p_cod" "text", "p_origem_lon" double precision, "p_origem_lat" double precision, "p_passo_lon" double precision, "p_passo_lat" double precision, "p_celulas" "jsonb") TO "service_role";



REVOKE ALL ON FUNCTION "public"."iniciar_carga"("p_origem" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."iniciar_carga"("p_origem" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."intervalo_tipico_do_deter"("p_dias" integer) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."intervalo_tipico_do_deter"("p_dias" integer) TO "service_role";



REVOKE ALL ON FUNCTION "public"."inventario_das_evidencias"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."inventario_das_evidencias"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."juntar_ocorrencias"("p_principal" "uuid", "p_outras" "uuid"[], "p_cabecalho" "jsonb") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."juntar_ocorrencias"("p_principal" "uuid", "p_outras" "uuid"[], "p_cabecalho" "jsonb") TO "authenticated";
GRANT ALL ON FUNCTION "public"."juntar_ocorrencias"("p_principal" "uuid", "p_outras" "uuid"[], "p_cabecalho" "jsonb") TO "service_role";



REVOKE ALL ON FUNCTION "public"."limpar_camada"("p_tabela" "text", "p_cod_municipio" "text", "p_fonte" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."limpar_camada"("p_tabela" "text", "p_cod_municipio" "text", "p_fonte" "text") TO "service_role";



GRANT SELECT,REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE "public"."alerta_feedback" TO "anon";
GRANT ALL ON TABLE "public"."alerta_feedback" TO "authenticated";
GRANT ALL ON TABLE "public"."alerta_feedback" TO "service_role";



REVOKE ALL ON FUNCTION "public"."listar_feedback_alertas"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."listar_feedback_alertas"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."listar_feedback_alertas"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."meu_municipio"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."meu_municipio"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."meu_municipio"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."meu_tenant"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."meu_tenant"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."meu_tenant"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."meus_tenants"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."meus_tenants"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."meus_tenants"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."montar_resumo"("p_fonte_alerta" "text", "p_classe" "text", "p_area_ha" numeric, "p_data" "date", "p_dias" integer, "p_cod_imovel" "text", "p_condicao" "text", "p_qtd_imoveis" integer, "p_embargo_no_alerta" boolean, "p_fonte_embargo" "text", "p_motivo_embargo" "text", "p_tem_embargo" boolean, "p_embargo_apos" boolean, "p_qtd_autos" integer, "p_qtd_autos_apos" integer, "p_autos_ibama" integer, "p_autos_semma" integer, "p_embargos_ibama" integer, "p_embargos_semma" integer, "p_tem_autorizacao" boolean, "p_qtd_sinaflor" integer) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."montar_resumo"("p_fonte_alerta" "text", "p_classe" "text", "p_area_ha" numeric, "p_data" "date", "p_dias" integer, "p_cod_imovel" "text", "p_condicao" "text", "p_qtd_imoveis" integer, "p_embargo_no_alerta" boolean, "p_fonte_embargo" "text", "p_motivo_embargo" "text", "p_tem_embargo" boolean, "p_embargo_apos" boolean, "p_qtd_autos" integer, "p_qtd_autos_apos" integer, "p_autos_ibama" integer, "p_autos_semma" integer, "p_embargos_ibama" integer, "p_embargos_semma" integer, "p_tem_autorizacao" boolean, "p_qtd_sinaflor" integer) TO "service_role";



REVOKE ALL ON FUNCTION "public"."montar_topologia"("p_cod_municipio" "text", "p_tolerancia" double precision) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."montar_topologia"("p_cod_municipio" "text", "p_tolerancia" double precision) TO "service_role";



REVOKE ALL ON FUNCTION "public"."montar_topologia_nodada"("p_cod_municipio" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."montar_topologia_nodada"("p_cod_municipio" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."nodar_bloco"("p_cod_municipio" "text", "p_indice" integer, "p_lado" integer) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."nodar_bloco"("p_cod_municipio" "text", "p_indice" integer, "p_lado" integer) TO "service_role";



REVOKE ALL ON FUNCTION "public"."normalizar_car"("p_texto" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."normalizar_car"("p_texto" "text") TO "service_role";
GRANT ALL ON FUNCTION "public"."normalizar_car"("p_texto" "text") TO "authenticated";



REVOKE ALL ON FUNCTION "public"."normalizar_termo"("p_texto" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."normalizar_termo"("p_texto" "text") TO "service_role";
GRANT ALL ON FUNCTION "public"."normalizar_termo"("p_texto" "text") TO "authenticated";



REVOKE ALL ON FUNCTION "public"."ocorrencias_abertas_perto"("p_lat" double precision, "p_lon" double precision, "p_raio_m" integer, "p_horas" integer) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."ocorrencias_abertas_perto"("p_lat" double precision, "p_lon" double precision, "p_raio_m" integer, "p_horas" integer) TO "authenticated";
GRANT ALL ON FUNCTION "public"."ocorrencias_abertas_perto"("p_lat" double precision, "p_lon" double precision, "p_raio_m" integer, "p_horas" integer) TO "service_role";



REVOKE ALL ON FUNCTION "public"."pacote_de_alertas"("p_meses" integer) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."pacote_de_alertas"("p_meses" integer) TO "authenticated";
GRANT ALL ON FUNCTION "public"."pacote_de_alertas"("p_meses" integer) TO "service_role";



REVOKE ALL ON FUNCTION "public"."penalidade_da_fonte"("p_fonte" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."penalidade_da_fonte"("p_fonte" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."perfil_tenant_do_proprio_perfil"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."perfil_tenant_do_proprio_perfil"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."perfil_tenant_do_proprio_perfil"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."ponto"("dados" "jsonb") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."ponto"("dados" "jsonb") TO "authenticated";
GRANT ALL ON FUNCTION "public"."ponto"("dados" "jsonb") TO "service_role";



REVOKE ALL ON FUNCTION "public"."preparar_malha_nodada"("p_cod_municipio" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."preparar_malha_nodada"("p_cod_municipio" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."previsia_classes_de"("p_cod" "text", "p_ids" bigint[]) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."previsia_classes_de"("p_cod" "text", "p_ids" bigint[]) TO "service_role";






REVOKE ALL ON FUNCTION "public"."previsia_do_alerta"("p_alerta_id" bigint) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."previsia_do_alerta"("p_alerta_id" bigint) TO "authenticated";
GRANT ALL ON FUNCTION "public"."previsia_do_alerta"("p_alerta_id" bigint) TO "service_role";



REVOKE ALL ON FUNCTION "public"."previsia_do_municipio"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."previsia_do_municipio"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."previsia_do_municipio"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."previsia_dos_alertas"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."previsia_dos_alertas"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."previsia_dos_alertas"() TO "service_role";



GRANT SELECT,REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE "public"."alerta_prioritario" TO "anon";
GRANT ALL ON TABLE "public"."alerta_prioritario" TO "authenticated";
GRANT ALL ON TABLE "public"."alerta_prioritario" TO "service_role";



REVOKE ALL ON FUNCTION "public"."prioritarios_no_recorte"("p_meses" integer, "p_ordem" "text", "p_teto" integer) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."prioritarios_no_recorte"("p_meses" integer, "p_ordem" "text", "p_teto" integer) TO "authenticated";
GRANT ALL ON FUNCTION "public"."prioritarios_no_recorte"("p_meses" integer, "p_ordem" "text", "p_teto" integer) TO "service_role";



REVOKE ALL ON FUNCTION "public"."recalcular_centro"("p_cod_municipio" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."recalcular_centro"("p_cod_municipio" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."recalcular_prioridade"("p_cod_municipio" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."recalcular_prioridade"("p_cod_municipio" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."recalcular_se_houve_carga"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."recalcular_se_houve_carga"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."recorte_do_municipio"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."recorte_do_municipio"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."recorte_do_municipio"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."registrar_atualizacao"("p_fonte" "text", "p_cod_municipio" "text", "p_registros" integer) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."registrar_atualizacao"("p_fonte" "text", "p_cod_municipio" "text", "p_registros" integer) TO "service_role";



REVOKE ALL ON FUNCTION "public"."registrar_auditoria"("p_acao" "text", "p_entidade" "text", "p_entidade_id" "text", "p_detalhe" "jsonb") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."registrar_auditoria"("p_acao" "text", "p_entidade" "text", "p_entidade_id" "text", "p_detalhe" "jsonb") TO "authenticated";
GRANT ALL ON FUNCTION "public"."registrar_auditoria"("p_acao" "text", "p_entidade" "text", "p_entidade_id" "text", "p_detalhe" "jsonb") TO "service_role";



REVOKE ALL ON FUNCTION "public"."registrar_custo_ia"("p_id" "uuid", "p_custo" numeric, "p_modelo" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."registrar_custo_ia"("p_id" "uuid", "p_custo" numeric, "p_modelo" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."registrar_custo_ia"("p_id" "uuid", "p_custo" numeric, "p_modelo" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."registrar_feedback_alerta"("p_alerta_gid" bigint, "p_categoria" "text", "p_texto" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."registrar_feedback_alerta"("p_alerta_gid" bigint, "p_categoria" "text", "p_texto" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."registrar_feedback_alerta"("p_alerta_gid" bigint, "p_categoria" "text", "p_texto" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."registrar_leitura_ia"("p_relatorio_id" "uuid", "p_tipo" "text", "p_registro_id" "uuid", "p_provedor" "text", "p_modelo" "text", "p_versao_prompt" "text", "p_bruto" "jsonb", "p_custo" numeric, "p_candidatos" "jsonb") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."registrar_leitura_ia"("p_relatorio_id" "uuid", "p_tipo" "text", "p_registro_id" "uuid", "p_provedor" "text", "p_modelo" "text", "p_versao_prompt" "text", "p_bruto" "jsonb", "p_custo" numeric, "p_candidatos" "jsonb") TO "authenticated";
GRANT ALL ON FUNCTION "public"."registrar_leitura_ia"("p_relatorio_id" "uuid", "p_tipo" "text", "p_registro_id" "uuid", "p_provedor" "text", "p_modelo" "text", "p_versao_prompt" "text", "p_bruto" "jsonb", "p_custo" numeric, "p_candidatos" "jsonb") TO "service_role";



REVOKE ALL ON FUNCTION "public"."registros_para_pacote"("p_alerta_id" bigint) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."registros_para_pacote"("p_alerta_id" bigint) TO "authenticated";
GRANT ALL ON FUNCTION "public"."registros_para_pacote"("p_alerta_id" bigint) TO "service_role";



REVOKE ALL ON FUNCTION "public"."registros_para_pacote_ocorrencia"("p_ocorrencia_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."registros_para_pacote_ocorrencia"("p_ocorrencia_id" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."registros_para_pacote_ocorrencia"("p_ocorrencia_id" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."remover_conta_sem_registro"("p_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."remover_conta_sem_registro"("p_id" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."reservar_uso_ia"("p_acao" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."reservar_uso_ia"("p_acao" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."reservar_uso_ia"("p_acao" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."rota_ate"("p_lat" double precision, "p_lon" double precision, "p_alerta_id" bigint) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."rota_ate"("p_lat" double precision, "p_lon" double precision, "p_alerta_id" bigint) TO "authenticated";
GRANT ALL ON FUNCTION "public"."rota_ate"("p_lat" double precision, "p_lon" double precision, "p_alerta_id" bigint) TO "service_role";



REVOKE ALL ON FUNCTION "public"."sou_coordenador"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."sou_coordenador"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."sou_coordenador"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."sugestoes_de_juncao"("p_dias" integer, "p_raio_m" integer) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."sugestoes_de_juncao"("p_dias" integer, "p_raio_m" integer) TO "authenticated";
GRANT ALL ON FUNCTION "public"."sugestoes_de_juncao"("p_dias" integer, "p_raio_m" integer) TO "service_role";



REVOKE ALL ON FUNCTION "public"."tabelas_sem_protecao"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."tabelas_sem_protecao"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."telemetria_atividade"("p_dias" integer) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."telemetria_atividade"("p_dias" integer) TO "authenticated";
GRANT ALL ON FUNCTION "public"."telemetria_atividade"("p_dias" integer) TO "service_role";



REVOKE ALL ON FUNCTION "public"."telemetria_download_por_usuario"("p_dias" integer) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."telemetria_download_por_usuario"("p_dias" integer) TO "authenticated";
GRANT ALL ON FUNCTION "public"."telemetria_download_por_usuario"("p_dias" integer) TO "service_role";



REVOKE ALL ON FUNCTION "public"."telemetria_downloads"("p_dias" integer) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."telemetria_downloads"("p_dias" integer) TO "authenticated";
GRANT ALL ON FUNCTION "public"."telemetria_downloads"("p_dias" integer) TO "service_role";



REVOKE ALL ON FUNCTION "public"."telemetria_funil"("p_dias" integer) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."telemetria_funil"("p_dias" integer) TO "authenticated";
GRANT ALL ON FUNCTION "public"."telemetria_funil"("p_dias" integer) TO "service_role";



REVOKE ALL ON FUNCTION "public"."telemetria_integridade"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."telemetria_integridade"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."telemetria_integridade"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."telemetria_liberada"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."telemetria_liberada"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."telemetria_liberada"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."telemetria_ocorrencias_por_dia"("p_dias" integer) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."telemetria_ocorrencias_por_dia"("p_dias" integer) TO "authenticated";
GRANT ALL ON FUNCTION "public"."telemetria_ocorrencias_por_dia"("p_dias" integer) TO "service_role";



REVOKE ALL ON FUNCTION "public"."telemetria_sync"("p_dias" integer) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."telemetria_sync"("p_dias" integer) TO "authenticated";
GRANT ALL ON FUNCTION "public"."telemetria_sync"("p_dias" integer) TO "service_role";



REVOKE ALL ON FUNCTION "public"."telemetria_web"("p_dias" integer) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."telemetria_web"("p_dias" integer) TO "authenticated";
GRANT ALL ON FUNCTION "public"."telemetria_web"("p_dias" integer) TO "service_role";



REVOKE ALL ON FUNCTION "public"."terminar_carga"("p_id" bigint) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."terminar_carga"("p_id" bigint) TO "service_role";























































































GRANT SELECT,REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE "public"."alerta" TO "anon";
GRANT ALL ON TABLE "public"."alerta" TO "authenticated";
GRANT ALL ON TABLE "public"."alerta" TO "service_role";



GRANT ALL ON SEQUENCE "public"."alerta_id_seq" TO "anon";
GRANT ALL ON SEQUENCE "public"."alerta_id_seq" TO "authenticated";
GRANT ALL ON SEQUENCE "public"."alerta_id_seq" TO "service_role";



GRANT SELECT,REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE "public"."auditoria" TO "anon";
GRANT ALL ON TABLE "public"."auditoria" TO "authenticated";
GRANT ALL ON TABLE "public"."auditoria" TO "service_role";



GRANT SELECT,REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE "public"."auditoria_conflito" TO "anon";
GRANT ALL ON TABLE "public"."auditoria_conflito" TO "authenticated";
GRANT ALL ON TABLE "public"."auditoria_conflito" TO "service_role";



GRANT SELECT,REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE "public"."auto_infracao" TO "anon";
GRANT ALL ON TABLE "public"."auto_infracao" TO "authenticated";
GRANT ALL ON TABLE "public"."auto_infracao" TO "service_role";



GRANT ALL ON SEQUENCE "public"."auto_infracao_id_seq" TO "anon";
GRANT ALL ON SEQUENCE "public"."auto_infracao_id_seq" TO "authenticated";
GRANT ALL ON SEQUENCE "public"."auto_infracao_id_seq" TO "service_role";



GRANT SELECT,REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE "public"."autorizacao_supressao" TO "anon";
GRANT ALL ON TABLE "public"."autorizacao_supressao" TO "authenticated";
GRANT ALL ON TABLE "public"."autorizacao_supressao" TO "service_role";



GRANT ALL ON SEQUENCE "public"."autorizacao_supressao_id_seq" TO "anon";
GRANT ALL ON SEQUENCE "public"."autorizacao_supressao_id_seq" TO "authenticated";
GRANT ALL ON SEQUENCE "public"."autorizacao_supressao_id_seq" TO "service_role";



GRANT ALL ON TABLE "public"."autuado" TO "authenticated";
GRANT ALL ON TABLE "public"."autuado" TO "service_role";



GRANT SELECT,REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE "public"."desembargo_area" TO "anon";
GRANT ALL ON TABLE "public"."desembargo_area" TO "authenticated";
GRANT ALL ON TABLE "public"."desembargo_area" TO "service_role";



GRANT SELECT,REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE "public"."embargo_area" TO "anon";
GRANT ALL ON TABLE "public"."embargo_area" TO "authenticated";
GRANT ALL ON TABLE "public"."embargo_area" TO "service_role";



GRANT SELECT,REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE "public"."imovel_car" TO "anon";
GRANT ALL ON TABLE "public"."imovel_car" TO "authenticated";
GRANT ALL ON TABLE "public"."imovel_car" TO "service_role";



GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE "public"."chave_sem_match" TO "anon";
GRANT INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,MAINTAIN,UPDATE ON TABLE "public"."chave_sem_match" TO "authenticated";
GRANT ALL ON TABLE "public"."chave_sem_match" TO "service_role";



GRANT SELECT,REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE "public"."cobertura_base" TO "anon";
GRANT ALL ON TABLE "public"."cobertura_base" TO "authenticated";
GRANT ALL ON TABLE "public"."cobertura_base" TO "service_role";



GRANT SELECT,REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE "public"."constatacao" TO "anon";
GRANT SELECT,REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE "public"."constatacao" TO "authenticated";
GRANT ALL ON TABLE "public"."constatacao" TO "service_role";



GRANT ALL ON SEQUENCE "public"."desembargo_area_id_seq" TO "anon";
GRANT ALL ON SEQUENCE "public"."desembargo_area_id_seq" TO "authenticated";
GRANT ALL ON SEQUENCE "public"."desembargo_area_id_seq" TO "service_role";



GRANT SELECT,REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE "public"."embargo" TO "anon";
GRANT ALL ON TABLE "public"."embargo" TO "authenticated";
GRANT ALL ON TABLE "public"."embargo" TO "service_role";



GRANT ALL ON SEQUENCE "public"."embargo_area_id_seq" TO "anon";
GRANT ALL ON SEQUENCE "public"."embargo_area_id_seq" TO "authenticated";
GRANT ALL ON SEQUENCE "public"."embargo_area_id_seq" TO "service_role";



GRANT ALL ON SEQUENCE "public"."embargo_id_seq" TO "anon";
GRANT ALL ON SEQUENCE "public"."embargo_id_seq" TO "authenticated";
GRANT ALL ON SEQUENCE "public"."embargo_id_seq" TO "service_role";



GRANT SELECT,REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE "public"."estrada" TO "anon";
GRANT ALL ON TABLE "public"."estrada" TO "authenticated";
GRANT ALL ON TABLE "public"."estrada" TO "service_role";



GRANT ALL ON SEQUENCE "public"."estrada_id_seq" TO "anon";
GRANT ALL ON SEQUENCE "public"."estrada_id_seq" TO "authenticated";
GRANT ALL ON SEQUENCE "public"."estrada_id_seq" TO "service_role";



GRANT SELECT,REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE "public"."estrada_nodada" TO "anon";
GRANT ALL ON TABLE "public"."estrada_nodada" TO "authenticated";
GRANT ALL ON TABLE "public"."estrada_nodada" TO "service_role";



GRANT MAINTAIN ON TABLE "public"."evento_uso" TO "anon";
GRANT SELECT,INSERT,MAINTAIN ON TABLE "public"."evento_uso" TO "authenticated";
GRANT ALL ON TABLE "public"."evento_uso" TO "service_role";



GRANT SELECT,REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE "public"."fonte_atualizacao" TO "anon";
GRANT ALL ON TABLE "public"."fonte_atualizacao" TO "authenticated";
GRANT ALL ON TABLE "public"."fonte_atualizacao" TO "service_role";



GRANT ALL ON TABLE "public"."limite_municipal" TO "authenticated";
GRANT ALL ON TABLE "public"."limite_municipal" TO "service_role";



GRANT ALL ON TABLE "public"."modelo_relatorio" TO "authenticated";
GRANT ALL ON TABLE "public"."modelo_relatorio" TO "service_role";



GRANT SELECT,REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE "public"."mutacao_processada" TO "anon";
GRANT SELECT,REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE "public"."mutacao_processada" TO "authenticated";
GRANT ALL ON TABLE "public"."mutacao_processada" TO "service_role";



GRANT SELECT,REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE "public"."ocorrencia" TO "anon";
GRANT SELECT,REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE "public"."ocorrencia" TO "authenticated";
GRANT ALL ON TABLE "public"."ocorrencia" TO "service_role";



GRANT SELECT,REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE "public"."perfil" TO "anon";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,MAINTAIN ON TABLE "public"."perfil" TO "authenticated";
GRANT ALL ON TABLE "public"."perfil" TO "service_role";



GRANT UPDATE("matricula") ON TABLE "public"."perfil" TO "authenticated";



GRANT SELECT,REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE "public"."perfil_tenant" TO "anon";
GRANT ALL ON TABLE "public"."perfil_tenant" TO "authenticated";
GRANT ALL ON TABLE "public"."perfil_tenant" TO "service_role";



GRANT ALL ON TABLE "public"."previsia_alerta" TO "service_role";



GRANT ALL ON TABLE "public"."previsia_carga" TO "authenticated";
GRANT ALL ON TABLE "public"."previsia_carga" TO "service_role";



GRANT ALL ON TABLE "public"."previsia_celula" TO "authenticated";
GRANT ALL ON TABLE "public"."previsia_celula" TO "service_role";



GRANT SELECT,REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE "public"."registro" TO "anon";
GRANT SELECT,REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE "public"."registro" TO "authenticated";
GRANT ALL ON TABLE "public"."registro" TO "service_role";



GRANT UPDATE("caminho_armazenamento") ON TABLE "public"."registro" TO "authenticated";



GRANT UPDATE("status_midia") ON TABLE "public"."registro" TO "authenticated";



GRANT ALL ON TABLE "public"."relatorio" TO "authenticated";
GRANT ALL ON TABLE "public"."relatorio" TO "service_role";



GRANT ALL ON TABLE "public"."relatorio_campo" TO "authenticated";
GRANT ALL ON TABLE "public"."relatorio_campo" TO "service_role";



GRANT ALL ON TABLE "public"."relatorio_leitura" TO "authenticated";
GRANT ALL ON TABLE "public"."relatorio_leitura" TO "service_role";



GRANT ALL ON TABLE "public"."relatorio_ocorrencia" TO "authenticated";
GRANT ALL ON TABLE "public"."relatorio_ocorrencia" TO "service_role";



GRANT SELECT,REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE "public"."tenant" TO "anon";
GRANT ALL ON TABLE "public"."tenant" TO "authenticated";
GRANT ALL ON TABLE "public"."tenant" TO "service_role";



GRANT SELECT,REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE "public"."tenant_ativo" TO "anon";
GRANT ALL ON TABLE "public"."tenant_ativo" TO "authenticated";
GRANT ALL ON TABLE "public"."tenant_ativo" TO "service_role";



GRANT SELECT,REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE "public"."trilha" TO "anon";
GRANT SELECT,REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE "public"."trilha" TO "authenticated";
GRANT ALL ON TABLE "public"."trilha" TO "service_role";









ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON SEQUENCES TO "postgres";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON SEQUENCES TO "anon";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON SEQUENCES TO "authenticated";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON SEQUENCES TO "service_role";






ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON FUNCTIONS TO "postgres";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON FUNCTIONS TO "anon";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON FUNCTIONS TO "authenticated";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON FUNCTIONS TO "service_role";






ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON TABLES TO "postgres";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT SELECT,REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLES TO "anon";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON TABLES TO "authenticated";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON TABLES TO "service_role";

































-- Buckets do Storage.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values ('bases', 'bases', 'f', 52428800, null) on conflict (id) do nothing;
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values ('evidencias', 'evidencias', 'f', 52428800, null) on conflict (id) do nothing;
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values ('mapa', 'mapa', 'f', 209715200, null) on conflict (id) do nothing;
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values ('modelos', 'modelos', 'f', 26214400, null) on conflict (id) do nothing;

-- Políticas do Storage (RLS de storage.objects).
create policy "apagar evidencia do meu tenant" on storage.objects as PERMISSIVE for DELETE to authenticated
  using (((bucket_id = 'evidencias'::text) AND ((storage.foldername(name))[1] = (( SELECT public.meu_tenant() AS meu_tenant))::text) AND (NOT (EXISTS ( SELECT 1
   FROM public.registro r
  WHERE (r.caminho_armazenamento = objects.name))))));
create policy "base legivel pelo meu tenant" on storage.objects as PERMISSIVE for SELECT to authenticated
  using (((bucket_id = 'bases'::text) AND ((storage.foldername(name))[1] = (public.meu_tenant())::text)));
create policy "enviar base do meu tenant" on storage.objects as PERMISSIVE for INSERT to authenticated
  with check (((bucket_id = 'bases'::text) AND ((storage.foldername(name))[1] = (public.meu_tenant())::text) AND public.sou_coordenador()));
create policy "enviar evidencia no meu tenant" on storage.objects as PERMISSIVE for INSERT to authenticated
  with check (((bucket_id = 'evidencias'::text) AND ((storage.foldername(name))[1] = (public.meu_tenant())::text)));
create policy "evidencia legivel pelo meu tenant" on storage.objects as PERMISSIVE for SELECT to authenticated
  using (((bucket_id = 'evidencias'::text) AND ((storage.foldername(name))[1] = (public.meu_tenant())::text)));
create policy "modelos: ler os do meu tenant" on storage.objects as PERMISSIVE for SELECT to authenticated
  using (((bucket_id = 'modelos'::text) AND ((storage.foldername(name))[1] = (public.meu_tenant())::text)));
create policy "modelos: subir no meu tenant" on storage.objects as PERMISSIVE for INSERT to authenticated
  with check (((bucket_id = 'modelos'::text) AND ((storage.foldername(name))[1] = (public.meu_tenant())::text)));
create policy "modelos: trocar os do meu tenant" on storage.objects as PERMISSIVE for UPDATE to authenticated
  using (((bucket_id = 'modelos'::text) AND ((storage.foldername(name))[1] = (public.meu_tenant())::text)));
create policy "recorte legivel pelo meu tenant" on storage.objects as PERMISSIVE for SELECT to authenticated
  using (((bucket_id = 'mapa'::text) AND ((storage.foldername(name))[1] = (public.meu_tenant())::text)));

-- Grants de função com tipo do PostGIS no argumento: o dump do CLI descarta.
revoke all on function public.assinatura_de_alerta(extensions.geometry,date,text) from public, anon, authenticated, service_role;
grant execute on function public.assinatura_de_alerta(extensions.geometry,date,text) to authenticated;
grant execute on function public.assinatura_de_alerta(extensions.geometry,date,text) to service_role;
revoke all on function public.chave_do_ponto(extensions.geometry) from public, anon, authenticated, service_role;
grant execute on function public.chave_do_ponto(extensions.geometry) to service_role;
revoke all on function public.previsia_distribuicao(extensions.geometry,text) from public, anon, authenticated, service_role;
grant execute on function public.previsia_distribuicao(extensions.geometry,text) to authenticated;
grant execute on function public.previsia_distribuicao(extensions.geometry,text) to service_role;

-- Agendamentos (pg_cron).
select cron.schedule('recalculo-apos-carga', '*/15 * * * *', 'set statement_timeout = ''6min''; select recalcular_se_houve_carga()');
