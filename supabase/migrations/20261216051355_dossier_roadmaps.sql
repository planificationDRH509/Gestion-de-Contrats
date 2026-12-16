-- Keep the images out of dossier lists and offline contract snapshots.
-- Older installations use UUIDs for dossier IDs, newer ones use text.
do $migration$
declare
  key_type regtype;
begin
  select atttypid::regtype into strict key_type
    from pg_attribute where attrelid = 'public.dossiers'::regclass and attname = 'id' and not attisdropped;
  execute format($ddl$
    create table public.dossier_roadmaps (
      dossier_id %s not null references public.dossiers(id) on delete cascade,
      workspace_id text not null,
      id text not null check (length(id) between 1 and 100),
      image text not null check (
        octet_length(image) between 8 and 8388608 and left(image,4) = '/9j/'
        and right(encode(decode(image,'base64'),'hex'), 4) = 'ffd9'
      ),
      primary key (dossier_id, id)
    )
  $ddl$, key_type);
end;
$migration$;
create index dossier_roadmaps_workspace_idx on public.dossier_roadmaps(workspace_id, dossier_id, id);
alter table public.dossier_roadmaps enable row level security;
revoke all on public.dossier_roadmaps from public, anon, authenticated;

create policy roadmap_read on public.dossier_roadmaps for select to anon, authenticated
using (
  workspace_id = any((select app_security.request_workspaces())::text[])
  and exists (select 1 from public.dossiers d where d.id = dossier_roadmaps.dossier_id
    and d.workspace_id = dossier_roadmaps.workspace_id and d.deleted_at is null)
);
create policy roadmap_add on public.dossier_roadmaps for insert to anon, authenticated
with check (
  (select app_security.request_role()) in ('admin','agent')
  and workspace_id = any((select app_security.request_workspaces())::text[])
  and exists (select 1 from public.dossiers d where d.id = dossier_roadmaps.dossier_id
    and d.workspace_id = dossier_roadmaps.workspace_id and d.deleted_at is null)
);
grant select, insert on public.dossier_roadmaps to anon, authenticated;
