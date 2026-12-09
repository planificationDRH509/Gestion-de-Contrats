begin;

-- The Site uses the same opaque account sessions and catalogue permissions as the app.
create function institution_private.assignment_admin(p_token text, p_workspace text)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare actor public.app_users;
begin
  select * into actor from public.app_users where id = public.resolve_task_session(p_token);
  if actor.role is distinct from 'admin' then
    raise exception 'Modification réservée aux administrateurs.' using errcode = '42501';
  end if;
  if not coalesce(p_workspace = any(actor.workspaces), false) then
    raise exception 'Espace de travail inaccessible.' using errcode = '42501';
  end if;
  return actor.id;
end;
$$;

-- Exact spellings also include contracts whose free-text value was never learned.
create function institution_private.assignment_rows(p_workspace text, p_labels text[])
returns table (label text, contracts bigint, sealed bigint, trashed bigint, department text, commune text,
  "inCatalogue" boolean, revision text)
language sql stable security invoker set search_path = '' as $$
  with usage as (
    select c.lieu_affectation as label, count(*) as contracts,
      count(l.sealed_at) as sealed, count(c.deleted_at) as trashed,
      md5(jsonb_agg(jsonb_build_array(c.id_contrat, l.sealed_at is not null, c.deleted_at is not null)
        order by c.id_contrat)::text) as members
    from public.contrat c
    left join public.contract_list_members m on m.contract_id = c.id_contrat
    left join public.contract_lists l on l.id = m.list_id
    where c.workspace_id = p_workspace and nullif(btrim(c.lieu_affectation), '') is not null
      and (p_labels is null or c.lieu_affectation = any(p_labels))
    group by c.lieu_affectation
  ), catalogue as (
    select a.id, a.label, a.department, a.commune, a.version
    from public.autocompletion a
    where a.workspace_id = p_workspace and a.type = 'institution'
      and (p_labels is null or a.label = any(p_labels))
  )
  select coalesce(a.label, u.label), coalesce(u.contracts, 0), coalesce(u.sealed, 0), coalesce(u.trashed, 0),
    a.department, a.commune, a.id is not null,
    md5(jsonb_build_array(coalesce(a.label, u.label), a.id, a.version, u.members)::text)
  from usage u full join catalogue a on a.label = u.label;
$$;

create function institution_private.read_assignment_variants(p_session_token text, p_workspace_id text)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform institution_private.assignment_admin(p_session_token, p_workspace_id);
  return (select coalesce(jsonb_agg(to_jsonb(r) order by r.label), '[]'::jsonb)
    from institution_private.assignment_rows(p_workspace_id, null) r);
end;
$$;

create function institution_private.merge_assignment_variants(
  p_session_token text, p_workspace_id text, p_sources jsonb, p_target text,
  p_target_revision text, p_operation_id text
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := institution_private.assignment_admin(p_session_token, p_workspace_id);
  target text := btrim(p_target);
  labels text[]; reviewed jsonb; expected_contracts bigint;
  winner_id text; removed integer; updated integer;
  request jsonb; receipt reference_private.receipts; result jsonb;
begin
  if target is null or length(target) not between 1 and 250 or institution_private.normalized_name(target) = '' then
    raise exception 'Nom d’affectation invalide.';
  end if;
  if nullif(btrim(p_operation_id), '') is null or length(p_operation_id) > 150 then raise exception 'Opération invalide.'; end if;
  if jsonb_typeof(p_sources) is distinct from 'array' then raise exception 'Sélection invalide.'; end if;
  if exists (select from jsonb_array_elements(p_sources) v
    where jsonb_typeof(v->'label') is distinct from 'string' or nullif(btrim(v->>'label'), '') is null
      or jsonb_typeof(v->'revision') is distinct from 'string') then raise exception 'Sélection invalide.'; end if;
  select array_agg(v->>'label' order by n) into labels from jsonb_array_elements(p_sources) with ordinality as e(v,n);
  if labels is null or not exists(select from unnest(labels) s where s <> target)
    or cardinality(labels) <> (select count(distinct s) from unnest(labels) s) then
    raise exception 'Sélectionnez au moins une écriture à corriger.';
  end if;

  -- Use the same lock order as offline reference edits, institution renames and list edits.
  perform pg_advisory_xact_lock(739214809);
  request := jsonb_build_object('scope', 'mergeAssignments', 'sources', p_sources, 'target', target, 'targetRevision', p_target_revision);
  select * into receipt from reference_private.receipts where actor_id = actor and operation_id = p_operation_id;
  if found then
    if receipt.workspace_id <> p_workspace_id or request is distinct from receipt.input then
      raise exception 'Opération réutilisée avec des données différentes.';
    end if;
    return receipt.result;
  end if;
  perform pg_advisory_xact_lock(739214805);
  perform pg_advisory_xact_lock(739214801);
  select coalesce(jsonb_object_agg(r.label, to_jsonb(r)), '{}'::jsonb) into reviewed
    from institution_private.assignment_rows(p_workspace_id, labels || array[target]) r;
  if reviewed->target->>'revision' is distinct from p_target_revision
    or exists(select from jsonb_array_elements(p_sources) v
      where reviewed->(v->>'label')->>'revision' is distinct from v->>'revision') then
    raise exception 'Les affectations ont changé. Rechargez la liste avant de confirmer.';
  end if;
  if exists(select from jsonb_each(reviewed) r where r.key <> target and (r.value->>'sealed')::bigint > 0) then
    raise exception 'Rouvrez le lot scellé avant de corriger ses affectations.';
  end if;

  -- A normalized collision must be explicitly selected, even for a casing-only edit.
  if exists(select from public.autocompletion a where a.workspace_id = p_workspace_id and a.type = 'institution'
    and institution_private.normalized_name(a.label) = institution_private.normalized_name(target)
    and a.label <> target and not (a.label = any(labels))) then
    raise exception 'Sélectionnez aussi l’écriture équivalente qui figure déjà au catalogue.';
  end if;
  -- Retain the canonical row and all its metadata. For a new spelling, retain the
  -- matching catalogue row or the first selected catalogue entry, including its ID.
  select a.id into winner_id from public.autocompletion a
    where a.workspace_id = p_workspace_id and a.type = 'institution' and (a.label = target or a.label = any(labels))
    order by (a.label = target) desc,
      (institution_private.normalized_name(a.label) = institution_private.normalized_name(target)) desc,
      array_position(labels, a.label) limit 1;

  select coalesce(sum((r.value->>'contracts')::bigint),0) into expected_contracts
    from jsonb_each(reviewed) r where r.key <> target;
  update public.contrat set lieu_affectation = target, updated_at = clock_timestamp()
    where workspace_id = p_workspace_id and lieu_affectation = any(labels) and lieu_affectation <> target;
  get diagnostics updated = row_count;
  -- An insert from an older client can run concurrently with this operation.
  if updated <> expected_contracts then
    raise exception 'Les affectations ont changé. Rechargez la liste avant de confirmer.';
  end if;

  delete from public.autocompletion a where a.workspace_id = p_workspace_id and a.type = 'institution'
    and a.label = any(labels) and a.id is distinct from winner_id;
  get diagnostics removed = row_count;
  if winner_id is null then
    perform public.learn_institution(p_session_token, p_workspace_id, jsonb_build_object('label', target));
  else
    update public.autocompletion set label = target, updated_at = clock_timestamp()
      where id = winner_id and label <> target;
  end if;

  result := jsonb_build_object('target', target, 'updatedContracts', updated, 'removedReferences', removed);
  insert into reference_private.receipts(actor_id, operation_id, workspace_id, input, result)
    values(actor, p_operation_id, p_workspace_id, request, result);
  return result;
end;
$$;

create function public.read_assignment_variants(p_session_token text, p_workspace_id text)
returns jsonb language sql security invoker set search_path = '' as $$
  select institution_private.read_assignment_variants(p_session_token, p_workspace_id);
$$;
create function public.merge_assignment_variants(p_session_token text, p_workspace_id text,
  p_sources jsonb, p_target text, p_target_revision text, p_operation_id text)
returns jsonb language sql security invoker set search_path = '' as $$
  select institution_private.merge_assignment_variants(p_session_token, p_workspace_id, p_sources,
    p_target, p_target_revision, p_operation_id);
$$;
revoke all on function institution_private.assignment_admin(text,text),
  institution_private.assignment_rows(text,text[]),
  institution_private.read_assignment_variants(text,text),
  institution_private.merge_assignment_variants(text,text,jsonb,text,text,text),
  public.read_assignment_variants(text,text),
  public.merge_assignment_variants(text,text,jsonb,text,text,text) from public,anon,authenticated;
grant execute on function institution_private.read_assignment_variants(text,text),
  institution_private.merge_assignment_variants(text,text,jsonb,text,text,text),
  public.read_assignment_variants(text,text),
  public.merge_assignment_variants(text,text,jsonb,text,text,text) to anon,authenticated;
notify pgrst, 'reload schema';
commit;
