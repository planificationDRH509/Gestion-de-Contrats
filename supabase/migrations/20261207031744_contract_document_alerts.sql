alter table public.contrat
  add column document_alerts jsonb not null default '[]'::jsonb
  check (jsonb_typeof(document_alerts) = 'array'
    and not jsonb_path_exists(document_alerts, '$[*] ? (
      @.type() != "object" || !(exists(@.document)) || @.document.type() != "string" ||
      !(@.document like_regex "[^[:space:]]") || !(exists(@.status)) || @.status.type() != "string" ||
      (@.status != "missing" && @.status != "illegible")
    )'));
