begin;

alter table public.contract_drafts disable trigger draft_content_immutable;

-- Only revise the original support template. Each replacement covers both gender variants.
with original as (
  select id, html from public.contract_drafts
  where id = 'contract-personnel-soutien-2026-v1' and md5(html) = '52fcfd929489800d17b45a9c2d1e123b'
), article_3 as (
  select id, regexp_replace(html,
$old$(    <p class="contract-article"><strong>Article 3\.-[^\n]+
    <p>[^\n]+
    <ul>
      <li>[^\n]+)
    </ul>
(    <span class="contract-page-number" aria-hidden="true">1</span>
  </section>)
  <section class="contract-sheet" data-page="2" style="--contract-leading: 16.75pt">
    <ul>$old$,
$new$\2
  <section class="contract-sheet" data-page="2" style="--contract-leading: 15pt">
\1$new$, 'g') as html
  from original
), article_18 as (
  select id, regexp_replace(html,
$old$(    <span class="contract-page-number" aria-hidden="true">3</span>
  </section>)
  <section class="contract-sheet" data-page="4" style="--contract-leading: 17pt">
(    <p class="contract-article"><strong>Article 18\.-[^\n]+
    <p>[^\n]+
    <p>[^\n]+)$old$,
$new$\2
\1
  <section class="contract-sheet" data-page="4" style="--contract-leading: 19pt">$new$, 'g') as html
  from article_3
)
update public.contract_drafts as draft
set html = replace(replace(article_18.html,
  'data-page="1" style="--contract-leading: 14.25pt"', 'data-page="1" style="--contract-leading: 15.75pt"'),
  'data-page="3" style="--contract-leading: 16.75pt"', 'data-page="3" style="--contract-leading: 14.75pt"')
from article_18
where draft.id = article_18.id;

alter table public.contract_drafts enable trigger draft_content_immutable;

commit;
