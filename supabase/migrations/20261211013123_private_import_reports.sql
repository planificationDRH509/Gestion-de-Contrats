create table public.private_import_reports (
  owner_id uuid not null references public.app_users(id) on delete cascade,
  workspace_id text not null,
  report_id text not null check (report_id ~ '^[a-f0-9]{64}$'),
  revision text not null check (revision ~ '^[a-f0-9]{64}$'),
  document jsonb not null check (
    (document ->> 'version' = '1' and document #>> '{report,id}' = report_id
     and jsonb_typeof(document #> '{report,issues}') = 'array'
     and jsonb_typeof(document #> '{draft,editableRows}') = 'array') is true
  ),
  primary key (owner_id, workspace_id, report_id)
);

alter table public.private_import_reports enable row level security;
revoke all on public.private_import_reports from public, anon, authenticated;
grant select, insert on public.private_import_reports to anon, authenticated;
grant update (revision, document) on public.private_import_reports to anon, authenticated;

create policy own_import_reports on public.private_import_reports for all to anon, authenticated
using (owner_id = (select app_security.request_user_id())
       and workspace_id = any ((select app_security.request_workspaces())::text[]))
with check (owner_id = (select app_security.request_user_id())
            and workspace_id = any ((select app_security.request_workspaces())::text[]));
