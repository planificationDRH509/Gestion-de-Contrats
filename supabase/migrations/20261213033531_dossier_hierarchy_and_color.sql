-- Existing dossiers remain roots. No data backfill or contract updates.
do $migration$
declare
  key_type regtype;
begin
  select atttypid::regtype into strict key_type
  from pg_attribute where attrelid = 'public.dossiers'::regclass and attname = 'id' and not attisdropped;
  -- Support both the historical UUID schema and installations with text IDs.
  execute format('alter table public.dossiers add column if not exists parent_id %s references public.dossiers(id) on delete restrict', key_type);
end;
$migration$;

alter table public.dossiers add column if not exists color text
  check (color is null or color ~ '^#[0-9a-fA-F]{6}$');

create index if not exists dossiers_parent_idx on public.dossiers(parent_id) where parent_id is not null;

create or replace function app_security.check_dossier_hierarchy()
returns trigger language plpgsql security invoker set search_path = '' as $fn$
begin
  -- A newly created leaf can only reference an existing parent. Neither
  -- endpoint of this relationship may be reassigned by an edit.
  if tg_op = 'UPDATE' then
    if new.parent_id is distinct from old.parent_id or new.id is distinct from old.id
       or new.workspace_id is distinct from old.workspace_id then
      raise exception 'Le dossier parent et son espace ne peuvent pas être modifiés.';
    end if;
    if new.deleted_at is not null and old.deleted_at is null and exists (
      select 1 from public.dossiers where parent_id = old.id and deleted_at is null
    ) then
      raise exception 'Ce dossier contient des sous-dossiers.';
    end if;
  end if;
  if new.parent_id is not null and new.deleted_at is null then
    perform 1 from public.dossiers p where p.id = new.parent_id and p.id <> new.id
      and p.workspace_id = new.workspace_id and p.deleted_at is null for share;
    if not found then raise exception 'Dossier parent introuvable.'; end if;
  end if;
  return new;
end;
$fn$;
revoke all on function app_security.check_dossier_hierarchy() from public;
drop trigger if exists check_dossier_hierarchy on public.dossiers;
create trigger check_dossier_hierarchy
  before insert or update of parent_id, workspace_id, id, deleted_at on public.dossiers
  for each row execute function app_security.check_dossier_hierarchy();
