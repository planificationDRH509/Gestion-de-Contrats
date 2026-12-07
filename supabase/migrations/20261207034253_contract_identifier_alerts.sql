alter table public.contrat
  add column identifier_alerts text[] not null default '{}'
  check (identifier_alerts <@ array['nif_invalid', 'nif_name_mismatch', 'ninu_invalid', 'ninu_name_mismatch']::text[]
    and coalesce(array_ndims(identifier_alerts), 1) = 1
    and array_position(identifier_alerts, null) is null);
