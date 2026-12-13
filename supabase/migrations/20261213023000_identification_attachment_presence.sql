-- Return only the requested people with documents, never names, locations or file bodies.
create function attachment_private.identification_presence(
  p_session_token text, p_workspace_id text, p_person_ids text[]
) returns text[] language plpgsql security definer set search_path = '' as $$
declare
  present text[];
  missing boolean;
begin
  perform list_private.authorize(p_session_token, p_workspace_id);
  select bool_or(i.nif is null),
         array_agg(i.nif) filter (where exists (
           select 1 from attachment_private.documents d
           where d.workspace_id = p_workspace_id and d.person_id = i.nif
         ))
    into missing, present
    from (select distinct unnest(p_person_ids) as nif) requested
    left join public.identification i on i.nif = requested.nif
      and i.workspace_id = p_workspace_id and i.deleted_at is null;
  if missing then raise exception 'Identification introuvable.'; end if;
  return coalesce(present, array[]::text[]);
end;
$$;
revoke all on function attachment_private.identification_presence(text,text,text[]) from public, anon, authenticated;
grant execute on function attachment_private.identification_presence(text,text,text[]) to anon, authenticated;

create function public.identification_attachment_presence(
  p_session_token text, p_workspace_id text, p_person_ids text[]
) returns text[] language sql security invoker set search_path = '' as $$
  select attachment_private.identification_presence(p_session_token, p_workspace_id, p_person_ids);
$$;
revoke all on function public.identification_attachment_presence(text,text,text[]) from public, anon, authenticated;
grant execute on function public.identification_attachment_presence(text,text,text[]) to anon, authenticated;
