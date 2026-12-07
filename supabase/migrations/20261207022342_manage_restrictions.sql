-- A revision also changes when older clients import directly into the table.
create table app_security.restriction_revision (
  singleton boolean primary key check (singleton),
  revision uuid not null default gen_random_uuid()
);
insert into app_security.restriction_revision (singleton) values (true);

create function app_security.refresh_restriction_revision()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update app_security.restriction_revision set revision = gen_random_uuid() where singleton;
  return null;
end;
$$;
revoke all on function app_security.refresh_restriction_revision() from public, anon, authenticated;
create trigger refresh_restriction_revision after insert or update or delete on public.restriction_entries
for each statement execute function app_security.refresh_restriction_revision();

create function app_security.read_restriction_snapshot(p_revision uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare current_revision uuid;
begin
  if app_security.request_user_id() is null then raise insufficient_privilege; end if;
  select revision into current_revision from app_security.restriction_revision where singleton;
  if current_revision = p_revision then return jsonb_build_object('revision', current_revision); end if;
  return jsonb_build_object('revision', current_revision, 'rows', (
    select coalesce(jsonb_agg(jsonb_build_object('nif', nif, 'lastName', nom, 'firstName', prenom, 'category', categorie)
      order by nif, category_key), '[]'::jsonb) from public.restriction_entries
  ));
end;
$$;

-- Store only the replay receipt, without personal information from the batch.
create table app_security.restriction_operations (
  actor_id uuid not null,
  operation_id text not null,
  result text not null,
  primary key (actor_id, operation_id)
);
revoke all on app_security.restriction_operations, app_security.restriction_revision from public, anon, authenticated;

create function app_security.apply_restriction_change(p_id text, p_kind text, p_items jsonb)
returns text language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := app_security.request_user_id();
  actor_role text := app_security.request_role();
  outcome text;
  removed integer;
begin
  if actor is null then raise insufficient_privilege; end if;
  if p_kind is null or p_kind not in ('import','change') or nullif(btrim(p_id),'') is null or length(p_id) > 150
    or jsonb_typeof(p_items) is distinct from 'array' then raise invalid_parameter_value; end if;
  if jsonb_array_length(p_items) = 0 then raise invalid_parameter_value; end if;
  if actor_role is distinct from 'admin' and (p_kind = 'change' or actor_role is distinct from 'agent') then
    return 'denied';
  end if;
  lock table public.restriction_entries in share row exclusive mode;
  select result into outcome from app_security.restriction_operations where actor_id = actor and operation_id = p_id;
  if found then return outcome; end if;
  outcome := 'ok';
  begin
    if p_kind = 'import' then
      insert into public.restriction_entries (nif, nom, prenom, categorie)
        select r.nif, r."lastName", r."firstName", r.category from jsonb_to_recordset(p_items)
        as r(nif text, "lastName" text, "firstName" text, category text)
        on conflict (nif, category_key) do nothing;
    else
      -- Compare the original values before replacing only the selected entries.
      if exists (select from jsonb_array_elements(p_items) item where not (item ? 'after')) then
        raise invalid_parameter_value;
      end if;
      delete from public.restriction_entries e using jsonb_array_elements(p_items) p
        where e.nif = p->'before'->>'nif' and e.category_key = lower(btrim(p->'before'->>'category'))
        and e.categorie = p->'before'->>'category' and e.nom = p->'before'->>'lastName' and e.prenom = p->'before'->>'firstName';
      get diagnostics removed = row_count;
      if removed <> jsonb_array_length(p_items) then raise no_data_found; end if;
      insert into public.restriction_entries (nif, nom, prenom, categorie)
        select r->>'nif', r->>'lastName', r->>'firstName', r->>'category'
        from (select item->'after' as r from jsonb_array_elements(p_items) item) replacements
        where r <> 'null'::jsonb;
    end if;
  exception when unique_violation or no_data_found then
    outcome := 'conflict';
  end;
  insert into app_security.restriction_operations values (actor, p_id, outcome);
  return outcome;
end;
$$;

create function public.read_restriction_snapshot(p_revision uuid default null)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select app_security.read_restriction_snapshot(p_revision);
$$;
create function public.apply_restriction_change(p_id text, p_kind text, p_items jsonb)
returns text language sql security invoker set search_path = '' as $$
  select app_security.apply_restriction_change(p_id, p_kind, p_items);
$$;
revoke all on function public.read_restriction_snapshot(uuid), public.apply_restriction_change(text,text,jsonb),
  app_security.read_restriction_snapshot(uuid), app_security.apply_restriction_change(text,text,jsonb) from public;
grant execute on function public.read_restriction_snapshot(uuid), public.apply_restriction_change(text,text,jsonb),
  app_security.read_restriction_snapshot(uuid), app_security.apply_restriction_change(text,text,jsonb) to anon, authenticated;
