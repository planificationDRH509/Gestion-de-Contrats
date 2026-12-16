create table public.private_lot_magnets (
  owner_id uuid not null references public.app_users(id) on delete cascade,
  workspace_id text not null references public.workspaces(id) on delete cascade,
  fiscal_year text not null check (fiscal_year ~ '^[0-9]{4}-[0-9]{4}$'),
  revision text not null check (length(revision) between 1 and 64),
  document jsonb not null check (
    (jsonb_typeof(document->'ids') = 'array' and jsonb_typeof(document->'magnets') = 'array') is true
  ),
  primary key (owner_id, workspace_id, fiscal_year)
);
alter table public.private_lot_magnets enable row level security;
revoke all on public.private_lot_magnets from public, anon, authenticated;
grant select, insert on public.private_lot_magnets to anon, authenticated;
grant update (revision, document) on public.private_lot_magnets to anon, authenticated;
create policy own_lot_magnets on public.private_lot_magnets for all to anon, authenticated
using (owner_id = (select app_security.request_user_id())
       and workspace_id = any ((select app_security.request_workspaces())::text[]))
with check (owner_id = (select app_security.request_user_id())
            and workspace_id = any ((select app_security.request_workspaces())::text[]));
