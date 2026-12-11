begin;
do $$
declare
  w text := 'report-' || gen_random_uuid();
  a uuid := gen_random_uuid();
  b uuid := gen_random_uuid();
  token_a text := gen_random_uuid()::text;
  token_b text := gen_random_uuid()::text;
  id text := repeat('a', 64);
  payload jsonb := jsonb_build_object('version',1,'report',jsonb_build_object('id',id,'issues','[]'::jsonb),
    'draft',jsonb_build_object('editableRows','[]'::jsonb));
begin
  insert into public.workspaces(id,name,created_at,updated_at) values(w,'Report test',now(),now());
  insert into public.app_users(id,username,password,full_name,role,workspaces) values
    (a,w||'-a','test-only','A','agent',array[w]), (b,w||'-b','test-only','B','agent',array[w]);
  insert into public.app_task_sessions(user_id,token_hash) values
    (a,extensions.digest(token_a,'sha256')), (b,extensions.digest(token_b,'sha256'));
  set local role anon;
  perform set_config('request.headers', jsonb_build_object('x-app-session',token_a)::text, true);
  insert into public.private_import_reports values(a,w,id,repeat('1',64),payload);
  update public.private_import_reports set revision=repeat('2',64) where owner_id=a and revision=repeat('1',64);
  assert found, 'owner can update a known revision';
  update public.private_import_reports set revision=repeat('3',64) where owner_id=a and revision=repeat('1',64);
  assert not found, 'stale revisions cannot overwrite newer edits';
  assert (select document=payload from public.private_import_reports where owner_id=a and report_id=id), 'JSON round trip';
  perform set_config('request.headers', jsonb_build_object('x-app-session',token_b)::text, true);
  assert not exists(select from public.private_import_reports where owner_id=a), 'other account cannot read';
  update public.private_import_reports set revision=repeat('4',64) where owner_id=a;
  assert not found, 'other account cannot edit';
  begin
    insert into public.private_import_reports values(a,w,repeat('b',64),repeat('1',64),
      jsonb_set(payload,'{report,id}',to_jsonb(repeat('b',64))));
    raise exception 'owner impersonation accepted';
  exception when insufficient_privilege then null; end;
  begin
    insert into public.private_import_reports values(b,w || '-other',id,repeat('1',64),payload);
    raise exception 'wrong workspace accepted';
  exception when insufficient_privilege then null; end;
  perform set_config('request.headers','{}',true);
  assert not exists(select from public.private_import_reports where owner_id=a), 'anonymous read denied';
  reset role;
end $$;
rollback;
