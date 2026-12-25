begin;

-- Only catalogue records can be removed. The directory also lists free-text
-- contract values and official salary grid entries, neither of which is a record to delete.
create function reference_private.delete_unused_variants(
  p_session_token text, p_workspace_id text, p_type text, p_sources jsonb, p_operation_id text
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := institution_private.assignment_admin(p_session_token, p_workspace_id);
  request jsonb; receipt reference_private.receipts; result jsonb;
  labels text[]; matched bigint; expected bigint; removed bigint;
begin
  if p_type is null or p_type not in ('institution', 'position')
    or nullif(btrim(p_operation_id), '') is null or length(p_operation_id) > 150
    or jsonb_typeof(p_sources) is distinct from 'array' then
    raise exception 'Opération invalide.';
  end if;
  if exists (select from jsonb_array_elements(p_sources) v
      where jsonb_typeof(v->'label') is distinct from 'string' or nullif(btrim(v->>'label'), '') is null
        or jsonb_typeof(v->'revision') is distinct from 'string') then
    raise exception 'Sélection invalide.';
  end if;
  select array_agg(distinct v->>'label') into labels from jsonb_array_elements(p_sources) v;
  if labels is null or cardinality(labels) <> jsonb_array_length(p_sources) then
    raise exception 'Sélection invalide.';
  end if;

  perform pg_advisory_xact_lock(739214809);
  request := jsonb_build_object('scope','deleteUnusedVariants','type',p_type,'sources',p_sources);
  select * into receipt from reference_private.receipts where actor_id = actor and operation_id = p_operation_id;
  if found then
    if receipt.workspace_id <> p_workspace_id or request is distinct from receipt.input then
      raise exception 'Opération réutilisée avec des données différentes.';
    end if;
    return receipt.result;
  end if;

  -- Keep direct writers out between the usage check and deletion, without
  -- waiting on a writer that may itself be waiting for an advisory lock.
  perform pg_advisory_xact_lock(case p_type when 'institution' then 739214805 else 739214804 end);
  perform pg_advisory_xact_lock(739214801);
  begin
    lock table public.contrat in share mode nowait;
    lock table public.autocompletion in share row exclusive mode nowait;
    if p_type = 'position' then lock table public.salary_grid in share mode nowait; end if;
  exception when lock_not_available then
    raise exception 'Une modification est en cours. Actualisez le répertoire.' using errcode = '40001';
  end;

  -- Use the same exact spellings, revisions and counts as the two directories.
  -- Counts include sealed contracts and contracts in the trash.
  if p_type = 'institution' then
    select count(*), count(*) into matched, expected
    from institution_private.assignment_rows(p_workspace_id, labels) r
    join jsonb_to_recordset(p_sources) s(label text, revision text) using (label, revision)
    where r."inCatalogue" and r.contracts = 0;
  else
    select count(*), sum(r."referenceCount") into matched, expected
    from salary_private.title_rows(p_workspace_id, labels) r
    join jsonb_to_recordset(p_sources) s(label text, revision text) using (label, revision)
    where r."inCatalogue" and r.contracts = 0;
  end if;
  if matched <> cardinality(labels) then
    raise exception 'Une fiche a changé ou est utilisée par un contrat.' using errcode = '40001';
  end if;

  delete from public.autocompletion a where a.workspace_id = p_workspace_id
    and a.type = p_type and a.label = any(labels);
  get diagnostics removed = row_count;
  if removed is distinct from expected or removed = 0 then
    raise exception 'Le répertoire a changé.' using errcode = '40001';
  end if;
  result := jsonb_build_object('removedReferences', removed, 'removedLabels', matched);
  insert into reference_private.receipts(actor_id, operation_id, workspace_id, input, result)
    values(actor, p_operation_id, p_workspace_id, request, result);
  return result;
end;
$$;

create function public.delete_unused_variants(
  p_session_token text, p_workspace_id text, p_type text, p_sources jsonb, p_operation_id text
) returns jsonb language sql security invoker set search_path = '' as $$
  select reference_private.delete_unused_variants(p_session_token, p_workspace_id, p_type, p_sources, p_operation_id);
$$;
revoke all on function reference_private.delete_unused_variants(text,text,text,jsonb,text),
  public.delete_unused_variants(text,text,text,jsonb,text) from public, anon, authenticated;
grant execute on function reference_private.delete_unused_variants(text,text,text,jsonb,text),
  public.delete_unused_variants(text,text,text,jsonb,text) to anon, authenticated;
notify pgrst, 'reload schema';
commit;
