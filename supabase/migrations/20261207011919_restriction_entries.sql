create table public.restriction_entries (
  nif text not null check (nif ~ '^[0-9]{3}-[0-9]{3}-[0-9]{3}-[0-9]$'),
  nom text not null check (btrim(nom) <> ''),
  prenom text not null check (btrim(prenom) <> ''),
  categorie text not null check (btrim(categorie) <> ''),
  category_key text generated always as (lower(btrim(categorie))) stored,
  primary key (nif, category_key)
);

alter table public.restriction_entries enable row level security;
revoke all on public.restriction_entries from public, anon, authenticated;
grant select, insert on public.restriction_entries to anon, authenticated;

create policy restrictions_read on public.restriction_entries for select to anon, authenticated
using ((select app_security.request_user_id()) is not null);

create policy restrictions_import on public.restriction_entries for insert to anon, authenticated
with check (
  (select app_security.request_role()) in ('admin', 'agent')
);
