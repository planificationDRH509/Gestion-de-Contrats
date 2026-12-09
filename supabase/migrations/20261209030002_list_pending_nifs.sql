-- Waiting identifiers are stored on the lot, separately from contract membership.
alter table public.contract_lists add column pending_nifs text[] not null default '{}';

create or replace function app_security.read_contract_lists(p_session_token text, p_workspace_id text)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform list_private.authorize(p_session_token, p_workspace_id);
  return coalesce((select jsonb_agg(jsonb_build_object(
    'id',l.id, 'workspaceId',l.workspace_id, 'durationMonths',l.duration_months,
    'visaNumber',l.visa_number, 'sealedAt',l.sealed_at, 'version',l.version,
    'createdAt',l.created_at, 'history',l.history, 'pendingNifs',to_jsonb(l.pending_nifs),
    'members',coalesce((select jsonb_agg(jsonb_build_object(
      'id',c.id_contrat, 'firstName',i.prenom, 'lastName',i.nom, 'nif',c.nif,
      'position',c.titre, 'salaryNumber',c.salaire_en_chiffre, 'durationMonths',c.duree_contrat
    )) from public.contract_list_members m join public.contrat c on c.id_contrat=m.contract_id
      join public.identification i on i.nif=c.nif where m.list_id=l.id and c.deleted_at is null), '[]'::jsonb)
  ) order by l.created_at desc, l.id) from public.contract_lists l where l.workspace_id=p_workspace_id), '[]'::jsonb);
end;
$$;

-- Assignments from previous clients also satisfy a wait in their destination lot.
create function list_private.clear_assigned_nif() returns trigger language plpgsql
security definer set search_path = '' as $$
declare digits text;
begin
  select regexp_replace(c.nif, '[.[:space:]-]', '', 'g') into digits
    from public.contrat c where c.id_contrat=new.contract_id;
  update public.contract_lists set pending_nifs=array_remove(pending_nifs,digits)
    where id=new.list_id and digits=any(pending_nifs);
  return new;
end;
$$;
revoke all on function list_private.clear_assigned_nif() from public, anon, authenticated;
create trigger clear_assigned_nif after insert on public.contract_list_members
for each row execute function list_private.clear_assigned_nif();

create function list_private.guard_pending_lot_delete() returns trigger language plpgsql set search_path = '' as $$
begin
  if cardinality(old.pending_nifs)>0 then raise exception 'Retirez les NIF en attente avant de supprimer le lot.'; end if;
  return old;
end;
$$;
revoke all on function list_private.guard_pending_lot_delete() from public, anon, authenticated;
create trigger guard_pending_lot_delete before delete on public.contract_lists
for each row execute function list_private.guard_pending_lot_delete();

-- A separate endpoint prevents an older server from acknowledging and discarding waits.
create function app_security.sync_pending_contract_list(
  p_session_token text, p_workspace_id text, p_request_id uuid,
  p_operation jsonb, p_expected_lists jsonb, p_expected_memberships jsonb
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  actor public.app_users;
  receipt list_private.operation_receipts;
  request jsonb := jsonb_build_object('operation',p_operation,'lists',p_expected_lists,'memberships',p_expected_memberships);
  current_lists jsonb; expected record; actual jsonb; target_id uuid; lot public.contract_lists; c public.contrat;
  op text := p_operation->>'action'; resolved text := p_operation->>'resolveNif';
  added text[]; ids text[]; cid text; incoming text; fy text; start_year integer;
begin
  -- This app authenticates with opaque sessions, as do the existing list RPCs.
  actor := list_private.authorize(p_session_token,p_workspace_id);
  if actor.role not in ('admin','agent','controller') then raise exception 'Vous n’avez pas le droit de modifier les listes.'; end if;
  if p_request_id is null or jsonb_typeof(p_expected_lists) is distinct from 'object'
    or jsonb_typeof(p_expected_memberships) is distinct from 'object' then
    raise exception 'Requête de synchronisation invalide.';
  end if;
  perform pg_advisory_xact_lock(739214801);
  select * into receipt from list_private.operation_receipts where request_id=p_request_id;
  if found then
    if receipt.actor_id <> actor.id or receipt.workspace_id <> p_workspace_id or receipt.request is distinct from request then
      raise exception 'Identifiant de synchronisation déjà utilisé.';
    end if;
    return receipt.result_id;
  end if;

  current_lists := public.read_contract_lists(p_session_token,p_workspace_id);
  for expected in select key,value from jsonb_each(p_expected_lists) loop
    select list_private.offline_snapshot(l) into actual from jsonb_array_elements(current_lists) l where l->>'id'=expected.key;
    if coalesce(actual,'null'::jsonb) is distinct from expected.value then
      raise exception 'Conflit de liste : le lot a été modifié sur un autre appareil. Vos modifications locales sont conservées.';
    end if;
  end loop;
  for expected in select key,value from jsonb_each(p_expected_memberships) loop
    select to_jsonb(m.list_id::text) into actual from public.contract_list_members m
      join public.contract_lists l on l.id=m.list_id
      where m.contract_id=expected.key and l.workspace_id=p_workspace_id;
    if coalesce(actual,'null'::jsonb) is distinct from expected.value then
      raise exception 'Conflit de liste : un contrat a changé de lot sur un autre appareil. Vos modifications locales sont conservées.';
    end if;
  end loop;


  if op is null or op not in ('create','assign') then raise exception 'Action de lot invalide.'; end if;
  select array(select distinct value from jsonb_array_elements_text(p_operation->'pendingNifs')) into added;
  select array(select distinct value from jsonb_array_elements_text(p_operation->'contractIds')) into ids;
  if exists(select 1 from unnest(added) n where n is null or n !~ '^[0-9]{9,10}$')
     or (resolved is not null and (resolved !~ '^[0-9]{9,10}$' or op<>'assign' or cardinality(ids)>1))
     or (cardinality(added)=0 and resolved is null) then raise exception 'NIF en attente invalide.'; end if;

  if op='create' then
    target_id := (p_operation->>'createId')::uuid;
    insert into public.contract_lists(id,workspace_id,duration_months,visa_number,created_at,history)
      values(target_id,p_workspace_id,(p_operation->>'durationMonths')::integer,nullif(btrim(p_operation->>'visaNumber'),''),
        coalesce((p_operation->>'createdAt')::timestamptz,now()),
        jsonb_build_array(jsonb_build_object('at',now(),'actor',actor.full_name,'action','create')));
  else
    target_id := (p_operation->>'listId')::uuid;
  end if;
  select * into strict lot from public.contract_lists where id=target_id and workspace_id=p_workspace_id for update;
  if lot.sealed_at is not null then raise exception 'Faites rouvrir le lot scellé avant de le modifier.'; end if;
  if resolved is not null and not (resolved=any(lot.pending_nifs)) then raise exception 'Cette attente a changé. Actualisez le lot.'; end if;
  start_year := extract(year from ((lot.created_at at time zone 'America/Port-au-Prince') - interval '9 months'));
  fy := start_year::text || '-' || (start_year+1)::text;
  foreach cid in array ids loop
    select * into strict c from public.contrat where id_contrat=cid and workspace_id=p_workspace_id and deleted_at is null;
    if exists(select 1 from public.contract_list_members where contract_id=cid and list_id<>target_id)
      then raise exception 'Un contrat sélectionné appartient déjà à un autre lot.'; end if;
    incoming := btrim(c.annee_fiscale);
    if incoming is null or incoming !~ '^[0-9]{4}-[0-9]{4}$' or
       (case when incoming ~ '^[0-9]{4}-[0-9]{4}$' then right(incoming,4)::int-left(incoming,4)::int else 0 end) <> 1 then
      start_year := extract(year from ((coalesce(c.created_at,now()) at time zone 'America/Port-au-Prince') - interval '9 months'));
      incoming := start_year::text || '-' || (start_year+1)::text;
    end if;
    if incoming<>fy or c.duree_contrat is distinct from lot.duration_months then raise exception 'Contrat incompatible avec le lot.'; end if;
    if resolved is not null and regexp_replace(c.nif,'[.[:space:]-]','','g') is distinct from resolved then raise exception 'Le NIF du contrat a changé.'; end if;
  end loop;
  if cardinality(ids)>0 then
    perform public.mutate_contract_list(p_session_token,p_workspace_id,jsonb_build_object('action','assign','listId',target_id,'contractIds',ids));
  end if;

  update public.contract_lists l set pending_nifs=array(
    select distinct n from unnest(l.pending_nifs || added) n
    where n is distinct from resolved
    except select regexp_replace(member.nif,'[.[:space:]-]','','g')
      from public.contract_list_members m join public.contrat member on member.id_contrat=m.contract_id where m.list_id=l.id
    order by 1), version=version+1,
    history=history||jsonb_build_array(jsonb_build_object('at',now(),'actor',actor.full_name,'action','assign','reason','NIF en attente mis à jour'))
    where l.id=target_id;
  insert into list_private.operation_receipts(request_id,actor_id,workspace_id,request,result_id)
    values(p_request_id,actor.id,p_workspace_id,request,target_id);
  return target_id;
end;
$$;
revoke all on function app_security.sync_pending_contract_list(text,text,uuid,jsonb,jsonb,jsonb) from public;
grant execute on function app_security.sync_pending_contract_list(text,text,uuid,jsonb,jsonb,jsonb) to anon, authenticated;

create function public.sync_pending_contract_list(
  p_session_token text, p_workspace_id text, p_request_id uuid,
  p_operation jsonb, p_expected_lists jsonb, p_expected_memberships jsonb
) returns uuid language sql security invoker set search_path = '' as $$
  select app_security.sync_pending_contract_list($1, $2, $3, $4, $5, $6);
$$;
revoke all on function public.sync_pending_contract_list(text,text,uuid,jsonb,jsonb,jsonb) from public;
grant execute on function public.sync_pending_contract_list(text,text,uuid,jsonb,jsonb,jsonb) to anon, authenticated;
