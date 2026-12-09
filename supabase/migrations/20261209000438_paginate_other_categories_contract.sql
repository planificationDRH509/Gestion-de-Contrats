begin;

alter table public.contract_drafts disable trigger draft_content_immutable;

with original as (
  select id, html from public.contract_drafts
  where id = 'contract-autres-categories-2026-v1' and md5(html) = '61b3f0887650442f94cbbc642ff303c7'
), first_page as (
  select id, regexp_replace(html,
$old$data-page="1" style="--contract-leading: 14pt"$old$,
$new$data-page="1" style="--contract-leading: 15.25pt"$new$, 'g') as html
  from original
), article_3 as (
  select id, regexp_replace(html,
$old$(    <p class="contract-article"><strong>Article 3\.-[^\n]+
    <p>[^\n]+
    <ul>
      <li>[^\n]+)
    </ul>
(    <span class="contract-page-number" aria-hidden="true">1</span>
  </section>)
  <section class="contract-sheet" data-page="2" style="--contract-leading: (?:16\.5|15\.75)pt">
    <ul>$old$,
$new$\2
  <section class="contract-sheet" data-page="2" style="--contract-leading: 14.75pt">
\1$new$, 'g') as html
  from first_page
), article_11 as (
  select id, regexp_replace(html,
$old$(    <p>Il engage sa responsabilité[^\n]+)
(    <span class="contract-page-number" aria-hidden="true">2</span>
  </section>
  <section class="contract-sheet" data-page="3"[^\n]+)$old$,
$new$\2
\1$new$, 'g') as html
  from article_3
), article_18 as (
  select id, regexp_replace(html,
$old$(    <p class="contract-article"><strong>Article 18-[^\n]+
    <p>[^\n]+)
(    <span class="contract-page-number" aria-hidden="true">3</span>
  </section>)
  <section class="contract-sheet" data-page="4" style="--contract-leading: 17pt">$old$,
$new$\2
  <section class="contract-sheet" data-page="4" style="--contract-leading: 15.5pt">
\1$new$, 'g') as html
  from article_11
)
update public.contract_drafts as draft
set html = article_18.html from article_18
where draft.id = article_18.id;

alter table public.contract_drafts enable trigger draft_content_immutable;

commit;
