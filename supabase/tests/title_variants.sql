-- Synthetic fixtures only. All changes are rolled back.
begin;
do $$
declare uid uuid:=gen_random_uuid(); rid uuid:=gen_random_uuid();
  token text:=gen_random_uuid()::text; reader text:=gen_random_uuid()::text;
begin
  insert into public.app_users(id,username,full_name,password,role,workspaces) values
    (uid,'titres-'||uid,'Test','test-titre','admin',array['workspace_default']),
    (rid,'titres-'||rid,'Test','test-titre','reader',array['workspace_default']);
  insert into public.app_task_sessions(user_id,token_hash,expires_at) values
    (uid,extensions.digest(token,'sha256'),now()+interval '5 minutes'),(rid,extensions.digest(reader,'sha256'),now()+interval '5 minutes');
  perform set_config('test.titre_token',token,true);
  perform set_config('test.titre_reader',reader,true);
end $$;
insert into public.identification(nif,nom,prenom,sexe,adresse,workspace_id) values
  ('titr-test-m','Tests','H','Homme','Test','workspace_default'),('titr-test-f','Tests','F','Femme','Test','workspace_default'),
  ('titr-test-other','Tests','H','Homme','Test','workspace_avantages');
insert into public.contrat(id_contrat,nif,duree_contrat,annee_fiscale,salaire_en_chiffre,titre,lieu_affectation,workspace_id,deleted_at) values
  ('titr-test-m','titr-test-m',6,'2025-2026',100,'Écr. Poste II','Zone','workspace_default',null),
  ('titr-test-f','titr-test-f',6,'2025-2026',125,'Écr. Poste II','Zone','workspace_default',now()),
  ('titr-test-other','titr-test-other',6,'2025-2026',175,'Écr. Poste II','Zone','workspace_avantages',null),
  ('titr-test-locked','titr-test-m',6,'2025-2026',100,'Poste verrouillé','Zone','workspace_default',null),
  ('titr-test-right','titr-test-f',6,'2025-2026',100,'Testeuse 2','Zone','workspace_default',null),
  ('titr-test-free','titr-test-f',6,'2025-2026',100,'Choix libre','Zone','workspace_default',null);
insert into public.autocompletion(id,workspace_id,type,label,prefix,label_feminine,salaries,order_index) values
  ('titr-test-keep','workspace_default','position','Testeur 2','de','Faute féminine',array[111],3),
  ('titr-test-src','workspace_default','position','Écr. Poste II',null,'Ancienne forme',array[111,120],4),
  ('titr-test-dup','workspace_default','position','Écr. Poste II',null,null,array[140],6),
  ('titr-test-free','workspace_default','position','Choix libre','de','Autre métier',array[500],5),
  ('titr-test-pair-a','workspace_default','position','Porteur local',null,null,array[90],1),
  ('titr-test-pair-b','workspace_default','position','Porteur local',null,'Porteuse locale',array[90],2),
  ('titr-test-pair-src','workspace_default','position','Ancien porteur local',null,null,array[90],7),
  ('titr-test-other','workspace_avantages','position','Écr. Poste II',null,null,array[912],2),
  ('titr-test-scope','workspace_default','address','Écr. Poste II',null,null,null,5);
insert into public.salary_grid(id,category,masculine,feminine,salaries,aliases) values
  ('titr-test-grid','Tests','Testeur 2','Testeuse 2',array[130],array['Alias de test']),
  ('titr-test-grid-1','Tests','Testeur 1','Testeuse 1',array[90],'{}'),
  ('titr-test-amb-a','Tests','Test ambigu','Première forme',array[90],'{}'),
  ('titr-test-amb-b','Autre groupe de tests','Test ambigu','Autre forme',array[95],'{}');
with l as (insert into public.contract_lists(workspace_id,duration_months,sealed_at)
  values('workspace_default',6,now()) returning id)
insert into public.contract_list_members(contract_id,list_id) select t,id from l cross join unnest(array['titr-test-locked','titr-test-right']) t;
set local role anon;
do $$
declare token text:=current_setting('test.titre_token'); reader text:=current_setting('test.titre_reader');
  ws text:='workspace_default'; entries jsonb; src jsonb; keep jsonb; expected jsonb; res jsonb; pre text; locked jsonb;
begin
  begin perform public.read_title_variants('invalid',ws); raise exception 'Invalid session accepted';
    exception when others then if sqlerrm <> 'TASK_SESSION_INVALID' then raise; end if; end;
  begin perform public.preview_title_merge(reader,ws,'[]','X',null); raise exception 'Reader preview accepted';
    exception when insufficient_privilege then null; end;
  begin perform public.merge_title_variants(reader,ws,'[]','X',null,'test-rejected'); raise exception 'Reader write accepted';
    exception when insufficient_privilege then null; end;
  begin perform public.read_title_variants(token,'workspace_avantages'); raise exception 'Foreign workspace accepted';
    exception when insufficient_privilege then null; end;
  assert not has_function_privilege('anon','salary_private.title_rows(text,text[])','execute');
  assert not has_function_privilege('authenticated','salary_private.title_plan(text,jsonb,text,text)','execute');
  select jsonb_object_agg(r->>'label',r) into entries from jsonb_array_elements(public.read_title_variants(token,ws)) r;
  keep:=entries->'Testeur 2'; src:=jsonb_build_array(entries->'Écr. Poste II');
  assert entries->'Écr. Poste II'->>'contracts'='2' and entries->'Écr. Poste II'->>'referenceCount'='2';
  assert keep->>'inSalaryGrid'='true' and entries->'Test ambigu'->>'ambiguous'='true';
  assert entries->'Écr. Poste II'->>'inSalaryGrid'='false' and not entries ? 'Alias de test';
  expected:=public.preview_title_merge(token,ws,src,'Testeur 2',keep->>'revision');
  assert expected='{"target":"Testeur 2","masculine":"Testeur 2","feminine":"Testeuse 2","masculineContracts":1,"feminineContracts":1,"otherContracts":0,"updatedContracts":2,"sealed":0,"trashed":1,"removedReferences":2}'::jsonb;
  begin perform public.merge_title_variants(token,ws,src,'Testeur 2',null,'test-stale'); raise exception 'Accepted stale revision';
    exception when others then if sqlerrm not like 'Les titres ont changé%' then raise; end if; end;
  begin perform public.preview_title_merge(token,ws,src,'au poste de Alias de test',null); raise exception 'Accepted grid alias';
    exception when others then if sqlerrm not like 'Ce titre correspond à la grille%' then raise; end if; end;
  begin perform public.preview_title_merge(token,ws,src,'testeur II',null); raise exception 'Accepted unofficial grade spelling';
    exception when others then if sqlerrm not like 'Ce titre correspond à la grille%' then raise; end if; end;
  begin perform public.preview_title_merge(token,ws,src,'Testeur 1',entries->'Testeur 1'->>'revision'); raise exception 'Accepted downgrade';
    exception when others then if sqlerrm not like 'Le niveau%' then raise; end if; end;
  begin perform public.preview_title_merge(token,ws,src,'Test ambigu',entries->'Test ambigu'->>'revision'); raise exception 'Accepted ambiguous title';
    exception when others then if sqlerrm not like 'Plusieurs formes%' then raise; end if; end;
  begin perform public.preview_title_merge(token,ws,jsonb_build_array(entries->'Testeur 1'),'X',null); raise exception 'Accepted grid-only source';
    exception when others then if sqlerrm not like '%uniquement dans la grille%' then raise; end if; end;
  locked:=public.preview_title_merge(token,ws,jsonb_build_array(entries->'Poste verrouillé'),'Testeur 2',keep->>'revision');
  assert locked->>'sealed'='1';
  begin perform public.merge_title_variants(token,ws,src||jsonb_build_array(entries->'Poste verrouillé'),'Testeur 2',keep->>'revision','test-locked'); raise exception 'Sealed title updated';
    exception when others then if sqlerrm not like '%lot scellé%' then raise; end if; end;
  -- A sealed contract already carrying its correct feminine form needs no update.
  locked:=public.preview_title_merge(token,ws,src||jsonb_build_array(entries->'Testeuse 2'),'Testeur 2',keep->>'revision');
  assert locked->>'sealed'='0' and locked->>'updatedContracts'='2';
  pre:=public.get_offline_workspace_revision(token,ws);
  res:=public.merge_title_variants(token,ws,src,'Testeur 2',keep->>'revision','test-pos-merge');
  assert expected=res and public.get_offline_workspace_revision(token,ws)<>pre;
  assert public.merge_title_variants(token,ws,src,'Testeur 2',keep->>'revision','test-pos-merge')=res;
  begin perform public.merge_title_variants(token,ws,src,'Testeur 1',null,'test-pos-merge'); raise exception 'Accepted changed replay data';
    exception when others then if sqlerrm not like 'Opération réutilisée%' then raise; end if; end;
  begin perform public.merge_title_variants(token,ws,src,'Testeur 2',keep->>'revision','test-stale-again'); raise exception 'Accepted disappeared source';
    exception when others then if sqlerrm not like 'Les titres ont changé%' then raise; end if; end;
  res:=public.merge_title_variants(token,ws,jsonb_build_array(entries->'Ancien porteur local'),'Porteur local',
    entries->'Porteur local'->>'revision','test-legacy-pair');
  assert res->>'feminine'='Porteuse locale' and res->>'removedReferences'='2' and res->>'updatedContracts'='0';
  res:=public.merge_title_variants(token,ws,jsonb_build_array(entries->'Choix libre'),'Intitulé libre',null,'test-free');
  assert res->>'feminine'='Intitulé libre' and res->>'masculine'='Intitulé libre';
end $$;
reset role;
do $$ begin
  assert (select titre='Testeur 2' and salaire_en_chiffre=100 from public.contrat where id_contrat='titr-test-m');
  assert (select titre='Testeuse 2' and salaire_en_chiffre=125 and deleted_at is not null from public.contrat where id_contrat='titr-test-f');
  assert (select titre='Écr. Poste II' from public.contrat where id_contrat='titr-test-other');
  assert (select titre='Poste verrouillé' from public.contrat where id_contrat='titr-test-locked');
  assert (select titre='Intitulé libre' from public.contrat where id_contrat='titr-test-free');
  assert (select salaries=array[111,120,140]::numeric[] and prefix='de' and order_index=3 and label_feminine='Testeuse 2'
    from public.autocompletion where id='titr-test-keep');
  assert not exists(select from public.autocompletion where id in ('titr-test-src','titr-test-dup'));
  assert exists(select from public.autocompletion where id='titr-test-scope');
  assert exists(select from public.autocompletion where id='titr-test-pair-a' and label_feminine='Porteuse locale');
  assert exists(select from public.autocompletion where id='titr-test-other' and label='Écr. Poste II');
  assert exists(select from public.autocompletion where id='titr-test-free' and label='Intitulé libre' and label_feminine is null);
  assert exists(select from public.salary_grid where id='titr-test-grid' and salaries=array[130]::numeric[] and aliases=array['Alias de test'] and version=1);
  assert salary_private.title_grade('Test Senior (III)')=salary_private.title_grade('Test S.3');
  assert salary_private.title_grade('Test SI') is null;
end $$;
rollback;
