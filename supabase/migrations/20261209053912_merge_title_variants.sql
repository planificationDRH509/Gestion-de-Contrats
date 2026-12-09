begin;

create function salary_private.title_rows(p_workspace text, p_labels text[])
returns table(label text, contracts bigint, sealed bigint, trashed bigint, "inCatalogue" boolean,
  "referenceCount" bigint, "inSalaryGrid" boolean, masculine text, feminine text,
  "labelFeminine" text, ambiguous boolean, revision text)
language sql stable security invoker set search_path = '' as $$
  with usage as (
    select c.titre as label, count(*) contracts, count(l.sealed_at) sealed, count(c.deleted_at) trashed,
      md5(jsonb_agg(jsonb_build_array(c.id_contrat, i.sexe, l.sealed_at is not null, c.deleted_at is not null)
        order by c.id_contrat)::text) as members
    from public.contrat c
    left join public.identification i on i.nif = c.nif and i.workspace_id = c.workspace_id
    left join public.contract_list_members m on m.contract_id = c.id_contrat
    left join public.contract_lists l on l.id = m.list_id
    where c.workspace_id = p_workspace and nullif(btrim(c.titre),'') is not null
      and (p_labels is null or c.titre = any(p_labels))
    group by c.titre
  ), catalogue as (
    select a.label, count(*) refs,
      min(nullif(btrim(a.label_feminine),'')) as feminine,
      count(distinct nullif(btrim(a.label_feminine),'')) as pairs,
      md5(jsonb_agg(to_jsonb(a) order by a.id)::text) as fingerprint
    from public.autocompletion a
    where a.workspace_id = p_workspace and a.type = 'position' and nullif(btrim(a.label),'') is not null
      and (p_labels is null or a.label = any(p_labels)) group by a.label
  ), grid as (
    select t.label, min(g.masculine) masculine, min(g.feminine) feminine,
      count(distinct (g.masculine,g.feminine)) as pairs,
      md5(jsonb_agg(jsonb_build_array(g.id,g.masculine,g.feminine) order by g.id)::text) as fingerprint
    from public.salary_grid g
    cross join lateral (select distinct x as label from unnest(array[g.masculine,g.feminine]) x) t
    where g.active and (p_labels is null or t.label = any(p_labels))
    group by t.label
  ), names as (
    select u.label from usage u union select c.label from catalogue c union select g.label from grid g
  )
  select n.label, coalesce(u.contracts,0), coalesce(u.sealed,0), coalesce(u.trashed,0),
    c.refs is not null, coalesce(c.refs,0), g.pairs is not null,
    case when g.pairs = 1 then g.masculine when g.pairs is null then n.label end,
    case when g.pairs = 1 then g.feminine when g.pairs is null and coalesce(c.pairs,0) <= 1
      then coalesce(nullif(btrim(c.feminine),''),n.label) end,
    c.feminine, coalesce(g.pairs,c.pairs,0) > 1,
    md5(jsonb_build_array(n.label,u.members,c.fingerprint,g.fingerprint)::text)
  from names n left join usage u using(label) left join catalogue c using(label) left join grid g using(label);
$$;

-- Arabic and Roman levels and Junior/Senior spellings used by salaryTitleGrade in the app.
create function salary_private.title_grade(p_title text) returns text
language sql immutable security invoker set search_path = '' as $$
  select case when m[1] like 's%' then 'S' when m[1] like 'j%' then 'J' else '' end ||
    case m[2] when 'i' then '1' when 'ii' then '2' when 'iii' then '3' when 'iv' then '4' else m[2] end
  from regexp_match(lower(btrim(p_title)),
    '[[:space:]]+(?:(senior|junior|[sj])(?:[.][[:space:]]*|[[:space:]]+|(?=[1-4])))?[(]?(iv|iii|ii|i|[1-4])[)]?$') m;
$$;

-- Match the grammatical prefixes, punctuation, and equivalent levels accepted by the contract editor.
create function salary_private.title_key(p_title text) returns text
language sql immutable strict security invoker set search_path = '' as $$
  with cleaned as (
    select regexp_replace(lower(btrim(p_title)),
      '^(?:(?:à titre|au poste|en qualité)[[:space:]]+(?:de[[:space:]]+|d[''’])|comme[[:space:]]+|d[''’]|de[[:space:]]+(?:l[''’]|la[[:space:]]+|le[[:space:]]+)?|du[[:space:]]+|des[[:space:]]+)','') as title
  ), parsed as (
    select title, salary_private.title_grade(title) as grade from cleaned
  )
  select institution_private.normalized_name(replace(case when grade is null then title else
    regexp_replace(title,'[[:space:]]+(?:(senior|junior|[sj])(?:[.][[:space:]]*|[[:space:]]+|(?=[1-4])))?[(]?(iv|iii|ii|i|[1-4])[)]?$','')
    || ' ' || grade end,'.','')) from parsed;
$$;

create function salary_private.title_changes(p_workspace text, p_labels text[], p_target text, p_masculine text, p_feminine text)
returns table(id text, new_title text, gender text, sealed boolean, trashed boolean)
language sql stable security invoker set search_path = '' as $$
  select c.id_contrat, t.title, i.sexe, l.sealed_at is not null, c.deleted_at is not null
  from public.contrat c
  left join public.identification i on i.nif=c.nif and i.workspace_id=c.workspace_id
  left join public.contract_list_members m on m.contract_id=c.id_contrat
  left join public.contract_lists l on l.id=m.list_id
  cross join lateral (select case i.sexe when 'Homme' then p_masculine when 'Femme' then p_feminine else p_target end as title) t
  where c.workspace_id=p_workspace and c.titre=any(p_labels) and c.titre<>t.title;
$$;

create function salary_private.title_plan(p_workspace text,p_sources jsonb,p_target text,p_target_revision text)
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare
  labels text[]; reviewed jsonb; target text := btrim(p_target); masc text; fem text;
  winner public.autocompletion; refs integer; plan jsonb;
begin
  if target is null or length(target) not between 1 and 250 or institution_private.normalized_name(target)='' then
    raise exception 'Titre à conserver invalide.';
  end if;
  if jsonb_typeof(p_sources) is distinct from 'array' then raise exception 'Sélection invalide.'; end if;
  if exists(select from jsonb_array_elements(p_sources) v where jsonb_typeof(v->'label') is distinct from 'string'
    or nullif(btrim(v->>'label'),'') is null or jsonb_typeof(v->'revision') is distinct from 'string') then
    raise exception 'Sélection invalide.';
  end if;
  select array_agg(v->>'label' order by n) into labels from jsonb_array_elements(p_sources) with ordinality e(v,n);
  if labels is null or cardinality(labels) <> (select count(distinct s) from unnest(labels) s)
    or not exists(select from unnest(labels) s where s <> target) then
    raise exception 'Sélectionnez au moins une écriture à corriger.';
  end if;
  select coalesce(jsonb_object_agg(r.label,to_jsonb(r)),'{}'::jsonb) into reviewed
    from salary_private.title_rows(p_workspace,labels || array[target]) r;
  if reviewed->target->>'revision' is distinct from p_target_revision or exists(select from jsonb_array_elements(p_sources) v
    where reviewed->(v->>'label')->>'revision' is distinct from v->>'revision') then
    raise exception 'Les titres ont changé. Rechargez la liste avant de confirmer.';
  end if;
  if exists(select from unnest(labels) s where s<>target and (reviewed->s->>'contracts')::bigint=0
    and (reviewed->s->>'referenceCount')::bigint=0) then
    raise exception 'Ce titre figure uniquement dans la grille salariale.';
  end if;
  if (reviewed->target->>'ambiguous')::boolean then raise exception 'Plusieurs formes correspondent à ce titre. Choisissez un titre sans ambiguïté.'; end if;
  if not coalesce((reviewed->target->>'inSalaryGrid')::boolean,false) and exists (
    select from public.salary_grid g cross join lateral unnest(array[g.masculine,g.feminine] || g.aliases) x
    where g.active and salary_private.title_key(x)=salary_private.title_key(target)
  ) then raise exception 'Ce titre correspond à la grille salariale. Choisissez sa forme officielle dans la liste.'; end if;
  masc := coalesce(reviewed->target->>'masculine',target);
  fem := coalesce(reviewed->target->>'feminine',target);
  if exists(select from unnest(labels) s where salary_private.title_grade(s) is not null and
    (salary_private.title_grade(s) is distinct from salary_private.title_grade(masc) or
     salary_private.title_grade(s) is distinct from salary_private.title_grade(fem))) then
    raise exception 'Le niveau ou la qualification Junior/Senior diffère du titre à conserver.';
  end if;
  if exists(select from public.autocompletion a where a.workspace_id=p_workspace and a.type='position'
    and institution_private.normalized_name(a.label)=institution_private.normalized_name(target)
    and a.label<>target and not (a.label=any(labels))) then
    raise exception 'Sélectionnez aussi l’écriture équivalente qui figure déjà au catalogue.';
  end if;
  select a.* into winner from public.autocompletion a where a.workspace_id=p_workspace and a.type='position'
    and (a.label=any(labels) or a.label=target) order by (a.label=target) desc,
    (institution_private.normalized_name(a.label)=institution_private.normalized_name(target)) desc,
    array_position(labels,a.label),a.order_index nulls last,a.id limit 1;
  select coalesce(sum((r.value->>'referenceCount')::int),0) into refs from jsonb_each(reviewed) r;
  select jsonb_build_object('target',target,'masculine',masc,'feminine',fem,'updatedContracts',count(*),
    'masculineContracts',count(*) filter(where gender='Homme'),'feminineContracts',count(*) filter(where gender='Femme'),
    'otherContracts',count(*) filter(where gender is null or gender not in ('Homme','Femme')),
    'sealed',count(*) filter(where sealed),'trashed',count(*) filter(where trashed),
    'removedReferences',greatest(refs-1,0),'winner',winner.id,
    'storedFeminine',case when (reviewed->target->>'inSalaryGrid')::boolean then fem else reviewed->target->>'labelFeminine' end) into plan
    from salary_private.title_changes(p_workspace,array_remove(labels,target),target,masc,fem);
  if (plan->>'updatedContracts')::bigint=0 and greatest(refs-1,0)=0 and (winner.id is null or winner.label=target) then
    raise exception 'Aucun titre de contrat ni aucune suggestion à corriger.';
  end if;
  return plan;
end;
$$;

create function salary_private.read_title_variants(p_session_token text,p_workspace_id text)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform institution_private.assignment_admin(p_session_token,p_workspace_id);
  return (select coalesce(jsonb_agg(to_jsonb(r) order by r.label),'[]'::jsonb)
    from salary_private.title_rows(p_workspace_id,null) r);
end;
$$;

create function salary_private.preview_title_merge(p_session_token text,p_workspace_id text,p_sources jsonb,p_target text,p_target_revision text)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform institution_private.assignment_admin(p_session_token,p_workspace_id);
  return salary_private.title_plan(p_workspace_id,p_sources,p_target,p_target_revision) - array['winner','storedFeminine'];
end;
$$;

create function salary_private.merge_title_variants(p_session_token text,p_workspace_id text,p_sources jsonb,
  p_target text,p_target_revision text,p_operation_id text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare actor uuid := institution_private.assignment_admin(p_session_token,p_workspace_id);
  request jsonb; receipt reference_private.receipts; plan jsonb; labels text[]; target text := btrim(p_target);
  winner text; amounts numeric[]; affected integer;
begin
  if nullif(btrim(p_operation_id),'') is null or length(p_operation_id)>150 then raise exception 'Opération invalide.'; end if;
  request := jsonb_build_object('scope','mergeTitles','sources',p_sources,'target',target,'targetRevision',p_target_revision);
  perform pg_advisory_xact_lock(739214809);
  select * into receipt from reference_private.receipts where actor_id=actor and operation_id=p_operation_id;
  if found then
    if receipt.workspace_id<>p_workspace_id or receipt.input is distinct from request then
      raise exception 'Opération réutilisée avec des données différentes.';
    end if;
    return receipt.result;
  end if;
  perform pg_advisory_xact_lock(739214804);
  perform pg_advisory_xact_lock(739214801);
  -- Older clients can write directly, without taking the RPC advisory locks.
  -- A direct writer may have taken a table lock before its statement trigger waits
  -- on the contract advisory lock. Fail fast in that case instead of forming a deadlock.
  begin
    lock table public.identification,public.contrat,public.autocompletion in share row exclusive mode nowait;
    lock table public.salary_grid,public.contract_lists,public.contract_list_members in share mode nowait;
  exception when lock_not_available then
    raise exception 'Une modification est en cours. Réessayez la fusion.' using errcode='40001';
  end;
  plan := salary_private.title_plan(p_workspace_id,p_sources,target,p_target_revision);
  if (plan->>'sealed')::bigint>0 then raise exception 'Rouvrez le lot scellé avant de corriger ses titres.'; end if;
  winner := plan->>'winner';
  select array_agg(v->>'label') into labels from jsonb_array_elements(p_sources) v;
  update public.contrat c set titre=t.new_title,updated_at=clock_timestamp()
    from salary_private.title_changes(p_workspace_id,array_remove(labels,target),target,plan->>'masculine',plan->>'feminine') t
    where c.id_contrat=t.id;
  get diagnostics affected = row_count;
  if affected<>(plan->>'updatedContracts')::bigint then raise exception 'Les titres ont changé. Rechargez la liste avant de confirmer.'; end if;
  select array(select distinct s from public.autocompletion a cross join lateral unnest(a.salaries) s
    where a.workspace_id=p_workspace_id and a.type='position' and (a.label=target or a.label=any(labels))
    and s is not null order by s) into amounts;
  delete from public.autocompletion a where a.workspace_id=p_workspace_id and a.type='position'
    and (a.label=target or a.label=any(labels)) and a.id is distinct from winner;
  get diagnostics affected = row_count;
  if affected<>(plan->>'removedReferences')::bigint then raise exception 'Les suggestions ont changé. Rechargez la liste avant de confirmer.'; end if;
  if winner is null then
    insert into public.autocompletion(id,workspace_id,type,label,label_feminine,salaries,order_index,created_by)
      values(gen_random_uuid()::text,p_workspace_id,'position',target,plan->>'storedFeminine',amounts,
        coalesce((select max(order_index)+1 from public.autocompletion where workspace_id=p_workspace_id and type='position'),0),actor);
  else
    update public.autocompletion a set label=target,salaries=amounts,
      label_feminine=plan->>'storedFeminine',
      updated_at=clock_timestamp()
      where a.id=winner and (a.label<>target or a.salaries is distinct from amounts
        or a.label_feminine is distinct from plan->>'storedFeminine');
  end if;
  plan := plan - array['winner','storedFeminine'];
  insert into reference_private.receipts(actor_id,operation_id,workspace_id,input,result)
    values(actor,p_operation_id,p_workspace_id,request,plan);
  return plan;
end;
$$;

create function public.read_title_variants(p_session_token text,p_workspace_id text)
returns jsonb language sql security invoker set search_path = '' as $$
  select salary_private.read_title_variants(p_session_token,p_workspace_id);
$$;
create function public.preview_title_merge(p_session_token text,p_workspace_id text,p_sources jsonb,p_target text,p_target_revision text)
returns jsonb language sql security invoker set search_path = '' as $$
  select salary_private.preview_title_merge(p_session_token,p_workspace_id,p_sources,p_target,p_target_revision);
$$;
create function public.merge_title_variants(p_session_token text,p_workspace_id text,p_sources jsonb,p_target text,p_target_revision text,p_operation_id text)
returns jsonb language sql security invoker set search_path = '' as $$
  select salary_private.merge_title_variants(p_session_token,p_workspace_id,p_sources,p_target,p_target_revision,p_operation_id);
$$;
revoke all on function salary_private.title_rows(text,text[]),salary_private.title_grade(text),salary_private.title_key(text),
  salary_private.title_changes(text,text[],text,text,text),salary_private.title_plan(text,jsonb,text,text),
  salary_private.read_title_variants(text,text),salary_private.preview_title_merge(text,text,jsonb,text,text),
  salary_private.merge_title_variants(text,text,jsonb,text,text,text),public.read_title_variants(text,text),
  public.preview_title_merge(text,text,jsonb,text,text),public.merge_title_variants(text,text,jsonb,text,text,text)
  from public,anon,authenticated;
grant execute on function salary_private.read_title_variants(text,text),salary_private.preview_title_merge(text,text,jsonb,text,text),
  salary_private.merge_title_variants(text,text,jsonb,text,text,text),public.read_title_variants(text,text),
  public.preview_title_merge(text,text,jsonb,text,text),public.merge_title_variants(text,text,jsonb,text,text,text)
  to anon,authenticated;
notify pgrst,'reload schema';
commit;
