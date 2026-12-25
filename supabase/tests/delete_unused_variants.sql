-- Use synthetic records only, including a title with multiple catalogue rows.
begin;
do $$
declare uid uuid := gen_random_uuid(); rid uuid := gen_random_uuid();
  token text := gen_random_uuid()::text; reader text := gen_random_uuid()::text;
begin
  insert into public.app_users(id,username,full_name,password,role,workspaces) values
    (uid,'unused-'||uid,'Test','test-unused','admin',array['workspace_default']),
    (rid,'unused-'||rid,'Test','test-unused','reader',array['workspace_default']);
  insert into public.app_task_sessions(user_id,token_hash,expires_at) values
    (uid,extensions.digest(token,'sha256'),now()+interval '5 minutes'),
    (rid,extensions.digest(reader,'sha256'),now()+interval '5 minutes');
  perform set_config('test.unused_admin',token,true);
  perform set_config('test.unused_reader',reader,true);
end $$;
insert into public.identification(nif,nom,prenom,sexe,adresse,workspace_id)
  values ('unused-nif','Test','Test','Homme','Test','workspace_default');
insert into public.contrat(id_contrat,nif,duree_contrat,annee_fiscale,salaire_en_chiffre,titre,lieu_affectation,workspace_id,deleted_at)
  values ('unused-trash','unused-nif',6,'2025-2026',125,'Test titre utilisé','Test lieu utilisé','workspace_default',now());
insert into public.autocompletion(id,workspace_id,type,label) values
  ('unused-1','workspace_default','institution','Test zéro A'),
  ('unused-2','workspace_default','institution','Test zéro B'),
  ('unused-3','workspace_default','institution','Test lieu utilisé'),
  ('unused-4','workspace_default','position','Test titre utilisé'),
  ('unused-5','workspace_default','position','Test zéro A'),
  ('unused-6','workspace_default','position','Test zéro A'),
  ('unused-7','workspace_default','address','Test zéro A'),
  ('unused-8','workspace_avantages','institution','Test zéro A'),
  ('unused-9','workspace_default','institution','Test lieu repris');
insert into public.salary_grid(id,category,masculine,feminine,salaries)
  values ('unused-grid','Tests','Test zéro A','Test grille seule',array[100]);

set local role anon;
do $$
declare token text := current_setting('test.unused_admin'); ws text := 'workspace_default';
  places jsonb; titles jsonb; src jsonb; result jsonb;
begin
  select jsonb_object_agg(v->>'label',v) into places from jsonb_array_elements(public.read_assignment_variants(token,ws)) v;
  select jsonb_object_agg(v->>'label',v) into titles from jsonb_array_elements(public.read_title_variants(token,ws)) v;
  src := jsonb_build_array(places->'Test zéro A',places->'Test zéro B');
  perform set_config('test.unused_old',jsonb_build_array(places->'Test lieu repris')::text,true);
  begin perform public.delete_unused_variants('invalid',ws,'institution',src,'invalid'); raise exception 'Invalid session accepted';
    exception when others then if sqlerrm <> 'TASK_SESSION_INVALID' then raise; end if; end;
  begin perform public.delete_unused_variants(current_setting('test.unused_reader'),ws,'institution',src,'reader'); raise exception 'Reader accepted';
    exception when insufficient_privilege then null; end;
  begin perform public.delete_unused_variants(token,'workspace_avantages','institution',src,'wrong-space'); raise exception 'Other workspace accepted';
    exception when insufficient_privilege then null; end;
  begin perform public.delete_unused_variants(token,ws,'address',src,'wrong-type'); raise exception 'Address accepted';
    exception when others then if sqlerrm <> 'Opération invalide.' then raise; end if; end;
  begin perform public.delete_unused_variants(token,ws,'institution',src||src,'duplicates'); raise exception 'Duplicate accepted';
    exception when others then if sqlerrm <> 'Sélection invalide.' then raise; end if; end;
  begin perform public.delete_unused_variants(token,ws,'institution',jsonb_set(src,'{0,revision}','"stale"'),'stale'); raise exception 'Outdated revision accepted';
    exception when serialization_failure then null; end;
  begin perform public.delete_unused_variants(token,ws,'institution',src||jsonb_build_array(places->'Test lieu utilisé'),'mixed');
    raise exception 'Used place accepted'; exception when serialization_failure then null; end;
  begin perform public.delete_unused_variants(token,ws,'position',jsonb_build_array(titles->'Test titre utilisé'),'trash');
    raise exception 'Trashed title accepted'; exception when serialization_failure then null; end;
  begin perform public.delete_unused_variants(token,ws,'position',jsonb_build_array(titles->'Test grille seule'),'grid');
    raise exception 'Salary grid accepted'; exception when serialization_failure then null; end;
  result := public.delete_unused_variants(token,ws,'institution',src,'removed-places');
  assert result = '{"removedLabels":2,"removedReferences":2}'::jsonb;
  assert public.delete_unused_variants(token,ws,'institution',src,'removed-places') = result;
  begin perform public.delete_unused_variants(token,ws,'position',src,'removed-places'); raise exception 'Operation reused';
    exception when others then if sqlerrm not like 'Opération réutilisée%' then raise; end if; end;
  result := public.delete_unused_variants(token,ws,'position',jsonb_build_array(titles->'Test zéro A'),'removed-title');
  assert result = '{"removedLabels":1,"removedReferences":2}'::jsonb;
  assert exists(select from jsonb_array_elements(public.read_title_variants(token,ws)) v
    where v->>'label'='Test zéro A' and v->>'inCatalogue'='false' and v->>'inSalaryGrid'='true');
end $$;
reset role;
insert into public.contrat(id_contrat,nif,duree_contrat,annee_fiscale,salaire_en_chiffre,titre,lieu_affectation,workspace_id)
  values ('unused-new','unused-nif',6,'2025-2026',225,'Test titre utilisé','Test lieu repris','workspace_default');
set local role anon;
do $$ begin
  perform public.delete_unused_variants(current_setting('test.unused_admin'),'workspace_default',
    'institution',current_setting('test.unused_old')::jsonb,'reused');
  raise exception 'New contract ignored';
exception when serialization_failure then null; end $$;
reset role;
do $$ begin
  assert not exists(select from public.autocompletion where id in ('unused-1','unused-2','unused-5','unused-6'));
  assert (select count(*)=5 from public.autocompletion where id in ('unused-3','unused-4','unused-7','unused-8','unused-9'));
  assert exists(select from public.contrat where id_contrat='unused-trash' and deleted_at is not null and salaire_en_chiffre=125);
  assert exists(select from public.contrat where id_contrat='unused-new' and lieu_affectation='Test lieu repris');
  assert exists(select from public.salary_grid where id='unused-grid' and salaries=array[100]::numeric[]);
end $$;
rollback;
