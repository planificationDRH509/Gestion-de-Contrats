-- A single immutable image per page, even when attached to several contracts.
create table public.contract_roadmaps (
  workspace_id text not null references public.workspaces(id) on delete cascade,
  id text not null check (length(id) between 1 and 100),
  contract_ids text[] not null check (cardinality(contract_ids)>0 and array_ndims(contract_ids)=1),
  image text not null check (octet_length(image) between 8 and 8388608 and left(image,4)='/9j/'
    and right(encode(decode(image,'base64'),'hex'),4)='ffd9'),
  primary key (workspace_id,id)
);
alter table public.contract_roadmaps enable row level security;
revoke all on public.contract_roadmaps from public, anon, authenticated;
create policy contract_roadmap_read on public.contract_roadmaps for select to anon, authenticated
using (
  workspace_id = any((select app_security.request_workspaces())::text[])
  and exists (select 1 from public.contrat c where c.id_contrat = any(contract_ids)
    and c.workspace_id=contract_roadmaps.workspace_id and c.deleted_at is null)
);
create policy contract_roadmap_add on public.contract_roadmaps for insert to anon, authenticated
with check (
  (select app_security.request_role()) in ('admin','agent','controller')
  and workspace_id = any((select app_security.request_workspaces())::text[])
  and cardinality(contract_ids) = (select count(*) from public.contrat c where c.id_contrat = any(contract_ids)
    and c.workspace_id=contract_roadmaps.workspace_id and c.deleted_at is null)
);
grant select, insert on public.contract_roadmaps to anon, authenticated;
