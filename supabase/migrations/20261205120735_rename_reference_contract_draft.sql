begin;

alter table public.contract_drafts disable trigger draft_content_immutable;
update public.contract_drafts
set name = 'Ancien'
where id = 'contract-reference-v1' and name = 'Contrat de service — référence';
alter table public.contract_drafts enable trigger draft_content_immutable;

commit;
