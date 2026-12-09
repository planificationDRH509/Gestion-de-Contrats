begin;

alter table public.contract_drafts disable trigger draft_content_immutable;

update public.contract_drafts
set html = regexp_replace(html, 'QUARANTE HEURES \(40 HEURES\)', '<strong>QUARANTE HEURES (40 HEURES)</strong>', 'gi')
where (id, md5(html)) in (
  ('contract-personnel-soutien-2026-v1', 'b6b625e896e2a721099330eef0eda8ec'),
  ('contract-membre-cabinet-2026-v1', 'ae0b54bf8f0b802199fcaac669e6f4d7'),
  ('contract-autres-categories-2026-v1', '84b3c85711d28686356052ec775389b8')
);

alter table public.contract_drafts enable trigger draft_content_immutable;

commit;
