begin;

alter table public.contract_drafts disable trigger draft_content_immutable;
update public.contract_drafts
set html = replace(
  replace(html, 'qu’il/elle produit', 'qu’il produit'),
  'dont il/elle a connaissance', 'dont il a connaissance'
)
where id = 'contract-membre-cabinet-2026-v1'
  and md5(html) = '49f4576bca0f8515d5108af00cbcc1a5';
alter table public.contract_drafts enable trigger draft_content_immutable;

commit;
