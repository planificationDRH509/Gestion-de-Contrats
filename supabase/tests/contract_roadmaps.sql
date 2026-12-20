begin;
set local plpgsql.check_asserts=on;
do $test$
declare
  w text := 'crm-' || gen_random_uuid();
  a uuid := gen_random_uuid();
  b uuid := gen_random_uuid();
  token_a text := gen_random_uuid()::text;
  token_b text := gen_random_uuid()::text;
  targets text[] := array[w||'1',w||'2'];
begin
  insert into public.workspaces(id,name,created_at,updated_at) values(w,'Test',now(),now()),(w||'x','Other',now(),now());
  insert into public.app_users(id,username,password,full_name,role,workspaces) values
    (a,w||'a',gen_random_uuid()::text,'Test','agent',array[w]),(b,w||'b',gen_random_uuid()::text,'Test','reader',array[w]);
  insert into public.app_task_sessions(user_id,token_hash) values
    (a,extensions.digest(token_a,'sha256')),(b,extensions.digest(token_b,'sha256'));
  insert into public.identification(nif,workspace_id,prenom,nom,sexe,adresse)
    select w||i,case when i=4 then w||'x' else w end,'Test','Test','Homme','Test' from generate_series(1,4) i;
  insert into public.contrat(id_contrat,nif,workspace_id,duree_contrat,annee_fiscale,salaire_en_chiffre,titre,lieu_affectation)
    select w||i,w||i,case when i=4 then w||'x' else w end,6,'2026-2027',100,'Test','Test' from generate_series(1,4) i;
  set local role anon;
  perform set_config('request.headers',jsonb_build_object('x-app-session',token_a)::text,true);
  insert into public.contract_roadmaps values(w,'p1',targets,'/9j/4P/Z');
  insert into public.contract_roadmaps values(w,'p1',targets,'/9j/4P/Z') on conflict(workspace_id,id) do nothing;
  assert not found;
  begin
    insert into public.contract_roadmaps values(w,'wrong',array[w||'1',w||'4'],'/9j/4P/Z');
    raise exception 'cross workspace allowed';
  exception when insufficient_privilege then null; end;
  perform set_config('request.headers',jsonb_build_object('x-app-session',token_b)::text,true);
  assert (select count(*) from public.contract_roadmaps where workspace_id=w)=1;
  assert (select count(*) from public.contrat c join public.contract_roadmaps r on c.id_contrat=any(r.contract_ids)
    where r.workspace_id=w and c.dossier_id is null and r.image='/9j/4P/Z')=2;
  assert not exists(select from public.contract_roadmaps where w||'3'=any(contract_ids));
  begin
    insert into public.contract_roadmaps values(w,'wrong',targets,'/9j/4P/Z');
    raise exception 'reader write allowed';
  exception when insufficient_privilege then null; end;
  perform set_config('request.headers','{}',true);
  assert not exists(select from public.contract_roadmaps where workspace_id=w);
  reset role;
end;
$test$;
rollback;
