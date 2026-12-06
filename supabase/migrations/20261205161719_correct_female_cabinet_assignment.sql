begin;

alter table public.contract_drafts disable trigger draft_content_immutable;
update public.contract_drafts
set html = replace(html, 'au sein de Ministère de la Santé Publique et de la Population',
                         'au sein du Ministère de la Santé Publique et de la Population')
where id = 'contract-membre-cabinet-2026-v1'
  and md5(html) = '4c5ba7387768ae061ac7af9d31d649c3';
alter table public.contract_drafts enable trigger draft_content_immutable;

commit;
