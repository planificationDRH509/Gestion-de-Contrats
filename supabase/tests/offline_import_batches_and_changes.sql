-- Disposable sessions, real request headers, RLS and transaction rollback.
begin;
do $$
declare
  w text := 'batch-'||gen_random_uuid(); actor uuid := gen_random_uuid();
  token text := encode(extensions.gen_random_bytes(32),'hex');
  nif1 text := '991-000-001-0'; nif2 text := '991-000-002-0';
  c text := gen_random_uuid()::text; pair jsonb; bad jsonb; res jsonb; previous text; stamp text;
  label_id public.tags.id%type := gen_random_uuid();
  denied boolean := false;
begin
  insert into public.workspaces(id,name,created_at,updated_at) values(w,w,now(),now());
  insert into public.app_users(id,username,password,full_name,role,workspaces)
    values(actor,w,'test-only',w,'agent',array[w]);
  insert into public.app_task_sessions(user_id,token_hash) values(actor,extensions.digest(token,'sha256'));
  -- Initialize one key so this new workspace has an epoch.
  insert into public.identification(nif,workspace_id,nom,prenom,sexe,adresse) values(nif2,w,'Test','Marie','Femme','Test');
  pair := jsonb_build_object('applicantOp','a1','contractOp','c1',
    'applicant',jsonb_build_object('nif',nif1,'workspace_id',w,'prenom','Louis','nom','TEST','sexe','Homme',
      'adresse','Test','created_by',actor,'modified_at',now()),
    'contract',jsonb_build_object('id_contrat',c,'nif',nif1,'workspace_id',w,'duree_contrat',6,'titre','Agent',
      'lieu_affectation','Test','salaire_en_chiffre',30000,'annee_fiscale','2026-2027','status','saisie',
      'ministre_id','bertrand-sinal','draft_id','contract-reference-v1','created_by',actor,'modified_at',now(),
      'historique_saisie','{"version":2,"entries":[]}'));
  set local role anon;
  perform set_config('request.headers','{}',true);
  begin perform public.sync_import_creations(w,actor,jsonb_build_array(pair));
    exception when insufficient_privilege then denied:=true; end;
  assert denied,'missing session';
  perform set_config('request.headers',jsonb_build_object('x-app-session',token)::text,true);
  denied:=false;
  begin perform public.offline_workspace_changes('forbidden',null);
    exception when insufficient_privilege then denied:=true; end;
  assert denied,'workspace enforced';
  denied:=false;
  begin perform public.sync_import_creations(w,gen_random_uuid(),jsonb_build_array(pair));
    exception when insufficient_privilege then denied:=true; end;
  assert denied,'wrong actor';
  assert not has_table_privilege('anon','app_security.offline_keys','insert');
  previous:=public.offline_workspace_changes(w,null)->>'cursor';
  assert previous like 'v2:%';
  bad := jsonb_set(pair,'{contract,id_contrat}',to_jsonb(gen_random_uuid()::text));
  res:=public.sync_import_creations(w,actor,jsonb_build_array(pair,bad));
  assert jsonb_array_length(res)=1 and res#>>'{0,contractOp}'='c1','only valid prefix committed';
  assert res#>>'{0,contract,id_contrat}'=c and res#>>'{0,applicant,nif}'=nif1;
  assert public.sync_import_creations(w,actor,jsonb_build_array(pair))='[]'::jsonb,'replay keeps UUID';
  assert (select count(*) from public.contrat where workspace_id=w)=1;
  res:=public.offline_workspace_changes(w,previous);
  assert not (res->>'more')::boolean and jsonb_array_length(res->'changes')=2,'one pair';
  assert exists(select from jsonb_array_elements(res->'changes') e where e->>0='contracts'
    and e#>>'{2,identification,prenom}'='Louis'),'joined identity';
  stamp:=res->>'cursor';
  assert public.offline_workspace_changes(w,stamp)->'changes'='[]'::jsonb,'unchanged';
  assert public.offline_workspace_changes(w,'v2:old:6')->'reset'='true'::jsonb,'new epoch resets';
  insert into public.tags(id,workspace_id,name) values(label_id,w,'Test '||w);
  insert into public.contract_tags(contract_id,tag_id) values(c,label_id);
  res:=public.offline_workspace_changes(w,stamp);
  assert exists(select from jsonb_array_elements(res->'changes') e where e->>0='contracts'
    and e#>>'{2,contract_tags,0,tags,id}'=label_id::text),'tag assignment';
  stamp:=res->>'cursor';
  update public.tags set name='Renamed '||w where id=label_id;
  res:=public.offline_workspace_changes(w,stamp);
  assert exists(select from jsonb_array_elements(res->'changes') e where e->>0='contracts'
    and e#>>'{2,contract_tags,0,tags,name}'='Renamed '||w),'tag edit updates joined contract';
  stamp:=res->>'cursor';
  delete from public.contract_tags where contract_id=c and tag_id=label_id;
  res:=public.offline_workspace_changes(w,stamp);
  assert res#>'{changes,0,2,contract_tags}'='[]'::jsonb,'tag removal';
  stamp:=res->>'cursor';
  reset role;
  update public.identification set prenom='Edited' where nif=nif1;
  set local role anon;
  res:=public.offline_workspace_changes(w,stamp);
  assert exists(select from jsonb_array_elements(res->'changes') e where e#>>'{2,identification,prenom}'='Edited'),
    'identity edits refresh related contracts';
  stamp:=res->>'cursor';
  reset role;
  update public.contrat set deleted_at=now() where id_contrat=c;
  set local role anon;
  res:=public.offline_workspace_changes(w,stamp);
  assert res#>>'{changes,0,2,deleted_at}' is not null,'trash retained';
  stamp:=res->>'cursor';
  reset role;
  delete from public.contrat where id_contrat=c;
  set local role anon;
  res:=public.offline_workspace_changes(w,stamp);
  assert res#>'{changes,0,2}'='null'::jsonb and res#>>'{changes,0,1}'=c,'hard deletion';
  -- Existing identity on an earlier fiscal year. Only the validated patch may change it.
  select jsonb_set(jsonb_set(pair,'{applicant,nif}',to_jsonb(nif2)),'{contract,nif}',to_jsonb(nif2)) ||
    jsonb_build_object('base',jsonb_build_object('created_at',i.created_at,'updated_at',i.updated_at,
      'changes',jsonb_build_object('adresse','Updated')))
    into pair from public.identification i where i.nif=nif2;
  -- The stored base matches even when this device's clock is behind.
  pair:=jsonb_set(pair,'{applicant,modified_at}',to_jsonb(now()-interval '1 day'));
  bad:=jsonb_set(pair,'{contract,identifier_alerts}','["invalid"]'::jsonb);
  assert public.sync_import_creations(w,actor,jsonb_build_array(bad))='[]'::jsonb,'invalid contract rolled back';
  assert (select adresse from public.identification where nif=nif2)='Test','no partial identity';
  res:=public.sync_import_creations(w,actor,jsonb_build_array(pair));
  assert res#>>'{0,applicant,adresse}'='Updated' and res#>>'{0,applicant,prenom}'='Marie','selective patch';
  stamp:=public.offline_workspace_changes(w,null)->>'cursor';
  reset role;
  insert into public.identification(nif,workspace_id,nom,prenom,sexe,adresse)
    select w||'-'||i,w,'TEST','Test','Homme','Test' from generate_series(1,501) i;
  set local role anon;
  res:=public.offline_workspace_changes(w,stamp);
  assert (res->>'more')::boolean and jsonb_array_length(res->'changes')=500,'first page';
  res:=public.offline_workspace_changes(w,res->>'cursor');
  assert not (res->>'more')::boolean and jsonb_array_length(res->'changes')=1,'last page';
  reset role;
end;
$$;
rollback;
