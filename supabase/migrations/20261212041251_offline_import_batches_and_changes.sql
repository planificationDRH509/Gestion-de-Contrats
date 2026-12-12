begin;

-- Return only a committed prefix. The first non-standard pair and all its dependants
-- remain in the existing ordered replay, including a retry after an unknown outcome.
create or replace function public.sync_import_creations(p_workspace_id text, p_actor uuid, p_rows jsonb)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  pair jsonb;
  person public.identification;
  existing public.identification;
  deal public.contrat;
  receipts jsonb := '[]'::jsonb;
  base jsonb;
begin
  if p_actor is null or app_security.request_user_id() is distinct from p_actor
    or not coalesce(p_workspace_id = any(app_security.request_workspaces()), false)
    or not coalesce(app_security.request_role() in ('admin','agent'), false) then
    raise exception 'Session ou accès invalide' using errcode = '42501';
  end if;
  if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) not between 1 and 50 then
    raise exception 'Groupe invalide';
  end if;
  -- Same lock order as the identity and lot guards. Direct table writes retain RLS.
  perform pg_catalog.pg_advisory_xact_lock(739214801);
  for pair in select value from jsonb_array_elements(p_rows) loop
    begin
      person := jsonb_populate_record(null::public.identification, pair->'applicant');
      deal := jsonb_populate_record(null::public.contrat, pair->'contract');
      base := nullif(pair->'base','null'::jsonb);
      if person.workspace_id is distinct from p_workspace_id or deal.workspace_id is distinct from p_workspace_id
        or person.nif is distinct from deal.nif or person.nif is null or deal.id_contrat is null
        or person.modified_at is null or deal.modified_at is null or deal.status is distinct from 'saisie'
        or deal.annee_fiscale is null or deal.duree_contrat not between 1 and 12 then exit; end if;
      if exists(select from public.contrat where id_contrat = deal.id_contrat)
        or exists(select from public.contrat c where c.workspace_id=p_workspace_id and c.nif=person.nif
          and c.deleted_at is null and (btrim(c.annee_fiscale)=deal.annee_fiscale
            or coalesce(btrim(c.annee_fiscale),'') !~ '^[0-9]{4}-[0-9]{4}$'
            or right(btrim(c.annee_fiscale),4)::int <> left(btrim(c.annee_fiscale),4)::int+1))
        or exists(select from public.identification i where i.ninu = nullif(person.ninu,'') and i.nif <> person.nif)
        then exit; end if;

      select * into existing from public.identification i where i.nif=person.nif for update;
      if found then
        -- Never guess a merge when a remote identity has changed since local validation.
        if existing.workspace_id is distinct from p_workspace_id or base is null or existing.deleted_at is not null
          or existing.updated_at is distinct from (base->>'updated_at')::timestamptz
          or existing.created_at is distinct from (base->>'created_at')::timestamptz then exit; end if;
        if base->'changes' <> '{}'::jsonb then
          -- The version above still matches the reviewed base. A slow device
          -- clock must not acknowledge an identity patch that was never saved.
          person.modified_at := greatest(person.modified_at,
            coalesce(existing.modified_at, existing.updated_at, existing.created_at) + interval '1 millisecond');
          existing := jsonb_populate_record(existing, base->'changes');
          update public.identification set nom=existing.nom, prenom=existing.prenom, sexe=existing.sexe,
            adresse=existing.adresse, telephone=existing.telephone, ninu=existing.ninu, modified_at=person.modified_at
            where nif=person.nif and workspace_id=p_workspace_id returning * into strict person;
        else
          person := existing;
        end if;
      else
        if base is not null then exit; end if;
        insert into public.identification(nif,workspace_id,nom,prenom,sexe,ninu,telephone,adresse,created_by,modified_at)
        values(person.nif,p_workspace_id,person.nom,person.prenom,person.sexe,person.ninu,person.telephone,
          person.adresse,person.created_by,person.modified_at) returning * into strict person;
      end if;
      insert into public.contrat(id_contrat,workspace_id,nif,dossier_id,status,titre,lieu_affectation,salaire_en_chiffre,
        duree_contrat,annee_fiscale,commentaire,historique_saisie,created_by,ministre_id,draft_id,modified_at,
        document_alerts,identifier_alerts)
      values(deal.id_contrat,p_workspace_id,person.nif,deal.dossier_id,deal.status,deal.titre,deal.lieu_affectation,
        deal.salaire_en_chiffre,deal.duree_contrat,deal.annee_fiscale,deal.commentaire,deal.historique_saisie,
        deal.created_by,deal.ministre_id,deal.draft_id,deal.modified_at,
        coalesce(deal.document_alerts,'[]'::jsonb),coalesce(deal.identifier_alerts,'{}'::text[])) returning * into strict deal;
      receipts := receipts || jsonb_build_array(jsonb_build_object('applicantOp',pair->>'applicantOp',
        'contractOp',pair->>'contractOp','applicant',to_jsonb(person),'contract',to_jsonb(deal)));
    exception when integrity_constraint_violation or data_exception or raise_exception or no_data_found then
      -- Subtransaction rolls back the identity too, before switching to individual replay.
      exit;
    end;
  end loop;
  return receipts;
end;
$$;
revoke all on function public.sync_import_creations(text,uuid,jsonb) from public;
grant execute on function public.sync_import_creations(text,uuid,jsonb) to anon,authenticated;

-- A workspace clock is locked until COMMIT. A reader can never advance past a
-- change in an uncommitted transaction (unlike a sequence or updated_at cursor).
create table app_security.offline_clocks (
  workspace_id text primary key,
  epoch uuid not null default gen_random_uuid(),
  revision bigint not null default 0
);
create table app_security.offline_keys (
  workspace_id text not null,
  entity text not null,
  row_key text not null,
  revision bigint not null,
  primary key (workspace_id,entity,row_key)
);
create unique index offline_keys_download on app_security.offline_keys(workspace_id,revision);
create index if not exists offline_contracts_by_nif on public.contrat(workspace_id,nif);
create index if not exists offline_contracts_by_tag on public.contract_tags((tag_id::text),contract_id);
insert into app_security.offline_clocks(workspace_id) select id from public.workspaces;

alter table app_security.offline_clocks enable row level security;
alter table app_security.offline_keys enable row level security;
revoke all on app_security.offline_clocks, app_security.offline_keys from public, anon, authenticated;
grant select on app_security.offline_clocks, app_security.offline_keys to anon,authenticated;
create policy offline_clock_read on app_security.offline_clocks for select to anon,authenticated
  using (workspace_id = any((select app_security.request_workspaces())::text[]));
create policy offline_keys_read on app_security.offline_keys for select to anon,authenticated
  using (workspace_id = any((select app_security.request_workspaces())::text[]));

-- Only the most recent revision per key is needed. Deletions leave a tombstone.
create function app_security.note_offline_key(w text, kind text, k text)
returns void language plpgsql security invoker set search_path = '' as $$
declare v bigint;
begin
  if w is null then return; end if;
  insert into app_security.offline_clocks as c(workspace_id,revision) values(w,1)
    on conflict(workspace_id) do update set revision=c.revision+1 returning revision into v;
  insert into app_security.offline_keys(workspace_id,entity,row_key,revision) values(w,kind,k,v)
    on conflict(workspace_id,entity,row_key) do update set revision=excluded.revision;
end;
$$;
revoke all on function app_security.note_offline_key(text,text,text) from public,anon,authenticated;

-- This trigger alone can write private revision metadata. It stores no row contents.
create function app_security.track_offline_change()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  before_row jsonb; after_row jsonb; prev_w text; next_w text; prev_k text; next_k text;
  kind text := tg_argv[0]; column_name text := tg_argv[1];
begin
  if tg_op <> 'INSERT' then before_row := to_jsonb(old); end if;
  if tg_op <> 'DELETE' then after_row := to_jsonb(new); end if;
  prev_w := before_row->>'workspace_id'; next_w := after_row->>'workspace_id';
  prev_k := coalesce(before_row->>column_name,'*'); next_k := coalesce(after_row->>column_name,'*');
  if tg_table_name='contract_tags' then
    select workspace_id into prev_w from public.contrat where id_contrat=prev_k;
    select workspace_id into next_w from public.contrat where id_contrat=next_k;
  elsif tg_table_name='contract_list_members' then
    select workspace_id into prev_w from public.contract_lists where id=(before_row->>'list_id')::uuid;
    select workspace_id into next_w from public.contract_lists where id=(after_row->>'list_id')::uuid;
  end if;
  if tg_op <> 'INSERT' and (tg_op='DELETE' or (prev_w,prev_k) is distinct from (next_w,next_k)) then
    perform app_security.note_offline_key(prev_w,kind,prev_k);
  end if;
  if tg_op <> 'DELETE' then perform app_security.note_offline_key(next_w,kind,next_k); end if;
  return null;
end;
$$;
revoke all on function app_security.track_offline_change() from public,anon,authenticated;

create trigger offline_change after insert or update or delete on public.identification
  for each row execute function app_security.track_offline_change('applicants','nif');
create trigger offline_change after insert or update or delete on public.contrat
  for each row execute function app_security.track_offline_change('contracts','id_contrat');
create trigger offline_change after insert or update or delete on public.contract_tags
  for each row execute function app_security.track_offline_change('contracts','contract_id');
create trigger offline_change after insert or update or delete on public.dossiers
  for each row execute function app_security.track_offline_change('dossiers','id');
create trigger offline_change after insert or update or delete on public.tags
  for each row execute function app_security.track_offline_change('tags','id');
create trigger offline_change after insert or update or delete on public.autocompletion
  for each row execute function app_security.track_offline_change('suggestions','type');
create trigger offline_change after insert or update or delete on public.contract_lists
  for each row execute function app_security.track_offline_change('lists','');
create trigger offline_change after insert or update or delete on public.contract_list_members
  for each row execute function app_security.track_offline_change('lists','');

-- A stable snapshot covers both the cursor and the returned records. A missing
-- cursor is a request for the starting watermark BEFORE a full download.
create function public.offline_workspace_changes(p_workspace_id text, p_cursor text)
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare
  prefix text; high bigint; low bigint; result jsonb;
begin
  if app_security.request_user_id() is null or not coalesce(p_workspace_id = any(app_security.request_workspaces()),false)
    then raise exception 'Session ou accès invalide' using errcode='42501'; end if;
  select 'v2:'||epoch::text||':', revision into prefix,high
    from app_security.offline_clocks where workspace_id=p_workspace_id;
  if not found then prefix:='v2:empty:'; high:=0; end if;
  if p_cursor like prefix||'%' and split_part(p_cursor,':',3) ~ '^[0-9]{1,18}$' then
    low:=split_part(p_cursor,':',3)::bigint;
  end if;
  if low is null or low>high then return jsonb_build_object('reset',true,'cursor',prefix||high); end if;
  if low=high then return jsonb_build_object('cursor',prefix||high,'more',false,'changes','[]'::jsonb); end if;

  with page as materialized (
    select entity, row_key, revision from app_security.offline_keys where workspace_id=p_workspace_id and revision>low
      order by revision limit 500
  ), affected as (
    select entity,row_key from page
    union
    select 'contracts',c.id_contrat from page p join public.contrat c on c.nif=p.row_key
      where p.entity='applicants' and c.workspace_id=p_workspace_id
    union
    select 'contracts',ct.contract_id from page p join public.contract_tags ct on ct.tag_id::text=p.row_key
      where p.entity='tags'
  ), changed as (
    select entity, row_key, case entity
      when 'applicants' then (select to_jsonb(i) from public.identification i where i.nif=row_key
        and i.workspace_id=p_workspace_id and i.deleted_at is null)
      when 'contracts' then (
        select to_jsonb(c) || jsonb_build_object('identification',to_jsonb(i),'contract_tags',coalesce((
          select jsonb_agg(jsonb_build_object('tags',to_jsonb(t)) order by t.id)
          from public.contract_tags ct join public.tags t on t.id=ct.tag_id
          where ct.contract_id=c.id_contrat and t.workspace_id=p_workspace_id),'[]'::jsonb))
        from public.contrat c left join public.identification i on i.nif=c.nif and i.workspace_id=c.workspace_id
        where c.workspace_id=p_workspace_id and c.id_contrat=row_key)
      when 'dossiers' then (select to_jsonb(d) from public.dossiers d where d.workspace_id=p_workspace_id
        and d.id::text=row_key and d.deleted_at is null)
      when 'tags' then (select to_jsonb(t) from public.tags t where t.workspace_id=p_workspace_id
        and t.id::text=row_key and t.deleted_at is null)
      end as payload
    from affected
  )
  select jsonb_build_object('cursor',prefix||max(revision),'more',max(revision)<high,
    'changes',(select jsonb_agg(jsonb_build_array(entity,row_key,payload)) from changed))
    into result from page;
  return result;
end;
$$;
revoke all on function public.offline_workspace_changes(text,text) from public;
grant execute on function public.offline_workspace_changes(text,text) to anon,authenticated;
commit;
