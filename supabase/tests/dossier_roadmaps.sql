begin;
do $test$
declare
  w text := 'roadmaps-' || gen_random_uuid();
  folder public.dossiers.id%type := gen_random_uuid();
  other_folder public.dossiers.id%type := gen_random_uuid();
  before_save public.dossiers;
  writer uuid := gen_random_uuid();
  reader uuid := gen_random_uuid();
  writer_token text := gen_random_uuid()::text;
  reader_token text := gen_random_uuid()::text;
  photo text := '/9j/4P/Z';
begin
  insert into public.workspaces(id,name,created_at,updated_at) values
    (w,'Test',now(),now()), (w||'-other','Autre',now(),now());
  insert into public.dossiers(id,workspace_id,name,roadmap_sheet_number)
    values(folder,w,'Nord','FR-1') returning * into before_save;
  insert into public.dossiers(id,workspace_id,name) values(other_folder,w||'-other','Sud');
  insert into public.app_users(id,username,password,full_name,role,workspaces) values
    (writer,w||'-writer','test-only','A','agent',array[w]),
    (reader,w||'-reader','test-only','B','reader',array[w]);
  insert into public.app_task_sessions(user_id,token_hash) values
    (writer,extensions.digest(writer_token,'sha256')), (reader,extensions.digest(reader_token,'sha256'));
  set local role anon;
  perform set_config('request.headers',jsonb_build_object('x-app-session',writer_token)::text,true);
  insert into public.dossier_roadmaps values(folder,w,'a',photo),(folder,w,'b',photo);
  insert into public.dossier_roadmaps values(folder,w,'b',photo) on conflict (dossier_id,id) do nothing;
  assert not found, 'retries do not duplicate a page';
  begin
    insert into public.dossier_roadmaps values(folder,w,'bad','invalid!');
    raise exception 'invalid image accepted';
  exception when check_violation then null; end;
  begin
    insert into public.dossier_roadmaps values(other_folder,w,'a',photo);
    raise exception 'cross-workspace dossier accepted';
  exception when insufficient_privilege then null; end;
  begin
    insert into public.dossier_roadmaps values(other_folder,w||'-other','a',photo);
    raise exception 'cross-workspace write accepted';
  exception when insufficient_privilege then null; end;
  perform set_config('request.headers',jsonb_build_object('x-app-session',reader_token)::text,true);
  assert (select array_agg(image order by id) from public.dossier_roadmaps where dossier_id=folder)
    = array[photo,photo], 'same workspace reads both pages';
  begin
    insert into public.dossier_roadmaps values(folder,w,'c',photo);
    raise exception 'reader wrote a page';
  exception when insufficient_privilege then null; end;
  perform set_config('request.headers','{}',true);
  assert not exists(select from public.dossier_roadmaps), 'no anonymous reads';
  reset role;
  assert (select to_jsonb(d) from public.dossiers d where d.id=folder) = to_jsonb(before_save), 'unchanged dossier';
  update public.dossiers set deleted_at=now() where id=folder;
  set local role anon;
  perform set_config('request.headers',jsonb_build_object('x-app-session',writer_token)::text,true);
  assert not exists(select from public.dossier_roadmaps where dossier_id=folder), 'deleted dossier is hidden';
  begin
    insert into public.dossier_roadmaps values(folder,w,'c',photo);
    raise exception 'deleted dossier accepted';
  exception when insufficient_privilege then null; end;
  reset role;
end;
$test$;
rollback;
