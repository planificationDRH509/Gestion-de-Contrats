-- Synthetic fixtures and catalogue / contract writes are all rolled back.
begin;

do $$
declare admin_id uuid := gen_random_uuid(); reader_id uuid := gen_random_uuid();
  admin_token text := gen_random_uuid()::text; reader_token text := gen_random_uuid()::text;
begin
  insert into public.app_users(id,username,full_name,password,role,workspaces) values
    (admin_id,'fusion-'||admin_id,'Test','test-assignments','admin',array['workspace_default']),
    (reader_id,'fusion-'||reader_id,'Test','test-assignments','reader',array['workspace_default']);
  insert into public.app_task_sessions(user_id,token_hash,expires_at) values
    (admin_id,extensions.digest(admin_token,'sha256'),now()+interval '5 minutes'),
    (reader_id,extensions.digest(reader_token,'sha256'),now()+interval '5 minutes');
  perform set_config('test.merge_admin',admin_token,true);
  perform set_config('test.merge_reader',reader_token,true);
end $$;
insert into public.identification(nif,nom,prenom,sexe,adresse,workspace_id)
values ('merge-nif','Test','Test','Homme','Test','workspace_default'),
  ('merge-nif-other','Test','Test','Homme','Test','workspace_avantages');
insert into public.contrat(id_contrat,nif,duree_contrat,annee_fiscale,salaire_en_chiffre,titre,lieu_affectation,workspace_id,deleted_at)
values ('merge-contract-a','merge-nif',6,'2025-2026',100,'Test',' Hôpital Fusions ','workspace_default',null),
  ('merge-contract-b','merge-nif',6,'2025-2026',100,'Test','Hôp Fusion','workspace_default',now()),
  ('merge-contract-c','merge-nif',6,'2025-2026',100,'Test','Hôpital Fusion','workspace_default',null),
  ('merge-contract-d','merge-nif',6,'2025-2026',100,'Test','Fusion à protéger','workspace_default',null),
  ('merge-contract-f','merge-nif',6,'2025-2026',100,'Test','Fusion libre','workspace_default',null),
  ('merge-contract-other','merge-nif-other',6,'2025-2026',100,'Test',' Hôpital Fusions ','workspace_avantages',null);
insert into public.autocompletion(id,type,label,workspace_id,prefix,department,commune,institution_type,address_keywords) values
  ('merge-ref-a','institution','Hôpital Fusion','workspace_default','au','Ouest','Delmas','Hôpital','["Fusion"]'),
  ('merge-ref-b','institution','Hôp Fusion','workspace_default',null,null,null,null,'[]'),
  ('merge-ref-c','institution','Fusion, isolée','workspace_default',null,null,null,null,'[]'),
  ('merge-ref-d','institution','Fusion à protéger','workspace_default',null,null,null,null,'[]'),
  ('merge-position','position','Hôp Fusion','workspace_default',null,null,null,null,'[]');
-- Never persist a change to a sealed contract.
with created as (insert into public.contract_lists(workspace_id,duration_months,sealed_at)
  values('workspace_default',6,now()) returning id)
insert into public.contract_list_members(contract_id,list_id) select 'merge-contract-d',id from created;

set local role anon;
do $$
declare token text := current_setting('test.merge_admin'); reader text := current_setting('test.merge_reader');
  ws text := 'workspace_default'; entries jsonb; src jsonb; rev text; res jsonb; upd jsonb; locked jsonb; before_revision text;
begin
  begin perform public.read_assignment_variants('invalid',ws); raise exception 'Invalid session accepted';
    exception when others then if sqlerrm <> 'TASK_SESSION_INVALID' then raise; end if; end;
  begin perform public.read_assignment_variants(reader,ws); raise exception 'Reader accepted';
    exception when insufficient_privilege then null; end;
  begin perform public.read_assignment_variants(token,'workspace_avantages'); raise exception 'Foreign workspace accepted';
    exception when insufficient_privilege then null; end;
  begin perform public.merge_assignment_variants(reader,ws,'[]','X',null,'attempt'); raise exception 'Reader write accepted';
    exception when insufficient_privilege then null; end;
  assert not has_function_privilege('anon','institution_private.assignment_rows(text,text[])','execute');
  assert not has_function_privilege('authenticated','institution_private.assignment_admin(text,text)','execute');

  select jsonb_object_agg(v->>'label',v) into entries from jsonb_array_elements(public.read_assignment_variants(token,ws)) v;
  assert entries->' Hôpital Fusions '->>'contracts'='1' and entries->' Hôpital Fusions '->>'inCatalogue'='false';
  assert entries->'Hôp Fusion'->>'trashed'='1' and entries->'Hôpital Fusion'->>'commune'='Delmas';
  assert entries->'Fusion à protéger'->>'sealed'='1' and entries->'Fusion, isolée'->>'contracts'='0';
  rev := entries->'Hôpital Fusion'->>'revision';
  select jsonb_agg(jsonb_build_object('label',e->>'label','revision',e->>'revision')) into src
    from jsonb_each(entries) as x(k,e) where k in ('Hôp Fusion',' Hôpital Fusions ');
  begin perform public.merge_assignment_variants(token,ws,src,'Hôpital Fusion',null,'stale-target'); raise exception 'Changed target accepted';
    exception when others then if sqlerrm not like 'Les affectations ont changé%' then raise; end if; end;
  begin perform public.merge_assignment_variants(token,ws,src,'HOPITAL FUSION',null,'outside'); raise exception 'Unselected equivalent reference consumed';
    exception when others then if sqlerrm not like 'Sélectionnez aussi%' then raise; end if; end;
  locked := src || jsonb_build_array(entries->'Fusion à protéger');
  begin perform public.merge_assignment_variants(token,ws,locked,'Hôpital Fusion',rev,'locked'); raise exception 'Sealed update accepted';
    exception when others then if sqlerrm not like '%lot scellé%' then raise; end if; end;
  before_revision := public.get_offline_workspace_revision(token,ws);
  res := public.merge_assignment_variants(token,ws,src,'Hôpital Fusion',rev,'test-assignments-success');
  assert public.get_offline_workspace_revision(token,ws) is distinct from before_revision;
  assert res = '{"target":"Hôpital Fusion","updatedContracts":2,"removedReferences":1}'::jsonb;
  assert public.merge_assignment_variants(token,ws,src,'Hôpital Fusion',rev,'test-assignments-success') = res;
  begin perform public.merge_assignment_variants(token,ws,src,'Autre',null,'test-assignments-success'); raise exception 'Reused receipt accepted';
    exception when others then if sqlerrm not like 'Opération réutilisée%' then raise; end if; end;
  begin perform public.merge_assignment_variants(token,ws,src,'Autre',null,'stale-source'); raise exception 'Stale source accepted';
    exception when others then if sqlerrm not like 'Les affectations ont changé%' then raise; end if; end;
  -- Correct a catalogue-only entry, retaining the same reference ID through a normalized collision.
  upd := public.merge_assignment_variants(token,ws,jsonb_build_array(entries->'Fusion, isolée'),'Fusion isolée',null,'new-spelling');
  assert upd->>'updatedContracts'='0';
  -- Contract-only corrected to a new name creates a learnable suggestion.
  upd := public.merge_assignment_variants(token,ws,jsonb_build_array(entries->'Fusion libre'),'Fusion corrigée',null,'new-reference');
  assert upd->>'updatedContracts'='1';
end $$;
reset role;
do $$ begin
  assert (select count(*)=3 from public.contrat where workspace_id='workspace_default' and lieu_affectation='Hôpital Fusion');
  assert (select deleted_at is not null and salaire_en_chiffre=100 and modified_at is not null from public.contrat where id_contrat='merge-contract-b');
  assert (select historique_saisie::jsonb->'entries'->-1->'changes' @>
    '[{"field":"assignment","previousValue":" Hôpital Fusions ","newValue":"Hôpital Fusion"}]'::jsonb
    from public.contrat where id_contrat='merge-contract-a');
  assert (select lieu_affectation=' Hôpital Fusions ' from public.contrat where id_contrat='merge-contract-other');
  assert (select lieu_affectation='Fusion à protéger' from public.contrat where id_contrat='merge-contract-d');
  assert (select prefix='au' and department='Ouest' and commune='Delmas' and address_keywords::jsonb='["Fusion"]'::jsonb and version=1
    from public.autocompletion where id='merge-ref-a');
  assert not exists(select from public.autocompletion where id='merge-ref-b');
  assert exists(select from public.autocompletion where id='merge-position');
  assert exists(select from public.autocompletion where id='merge-ref-c' and label='Fusion isolée' and version=2);
  assert exists(select from public.autocompletion where workspace_id='workspace_default' and type='institution' and label='Fusion corrigée');
end $$;
-- Location-only corrections do not rewrite sealed contracts or normalize raw labels.
insert into public.contrat(id_contrat,nif,duree_contrat,annee_fiscale,salaire_en_chiffre,titre,lieu_affectation,workspace_id)
values ('merge-geo-contract','merge-nif',6,'2025-2026',100,'Test',' Fusion sans fiche ','workspace_default'),
  ('merge-geo-collision','merge-nif',6,'2025-2026',100,'Test','HOPITAL FUSION','workspace_default');
set local role anon;
do $$
declare token text := current_setting('test.merge_admin'); ws text := 'workspace_default';
  snapshot jsonb; rev text; res jsonb; sources jsonb; geo jsonb := '{"department":"Ouest","commune":"Tabarre"}';
begin
  select jsonb_object_agg(v->>'label',v) into snapshot from jsonb_array_elements(public.read_assignment_variants(token,ws)) v;
  rev := snapshot->'Fusion à protéger'->>'revision';
  begin perform public.correct_assignment_variants(current_setting('test.merge_reader'),ws,'[]','Fusion à protéger',rev,'geo-denied',geo);
    raise exception 'Reader wrote location'; exception when insufficient_privilege then null; end;
  begin perform public.correct_assignment_variants(token,'workspace_avantages','[]','Fusion à protéger',rev,'geo-denied',geo);
    raise exception 'Foreign location write'; exception when insufficient_privilege then null; end;
  begin perform public.correct_assignment_variants(token,ws,'[]','Fusion à protéger',rev,'geo-dept','{"department":null,"commune":null}');
    raise exception 'Empty location accepted'; exception when others then if sqlerrm <> 'Département invalide.' then raise; end if; end;
  begin perform public.correct_assignment_variants(token,ws,'[]','Fusion à protéger',rev,'geo-town','{"department":"Ouest","commune":"Jacmel"}');
    raise exception 'Foreign town accepted'; exception when others then if sqlerrm not like 'Commune invalide%' then raise; end if; end;
  res := public.correct_assignment_variants(token,ws,'[]','Fusion à protéger',rev,'geo-sealed',geo);
  assert res @> '{"locationChanged":true,"updatedContracts":0,"department":"Ouest","commune":"Tabarre"}'::jsonb;
  assert public.correct_assignment_variants(token,ws,'[]','Fusion à protéger',rev,'geo-sealed',geo) = res;
  begin perform public.correct_assignment_variants(token,ws,'[]','Fusion à protéger',rev,'geo-sealed','{"department":"Sud","commune":null}');
    raise exception 'Conflicting location receipt'; exception when others then if sqlerrm not like 'Opération réutilisée%' then raise; end if; end;
  begin perform public.correct_assignment_variants(token,ws,'[]','Fusion à protéger',rev,'geo-stale',geo);
    raise exception 'Stale location accepted'; exception when others then if sqlerrm not like 'Les affectations ont changé%' then raise; end if; end;
  res := public.correct_assignment_variants(token,ws,'[]',' Fusion sans fiche ',snapshot->' Fusion sans fiche '->>'revision','geo-contract',geo);
  assert res->>'updatedContracts'='0' and res->>'target'=' Fusion sans fiche ';
  begin perform public.correct_assignment_variants(token,ws,'[]','HOPITAL FUSION',snapshot->'HOPITAL FUSION'->>'revision','geo-collision',geo);
    raise exception 'Unselected spelling changed'; exception when others then if sqlerrm not like 'Sélectionnez aussi%' then raise; end if; end;
  res := public.correct_assignment_variants(token,ws,'[]','Hôpital Fusion',snapshot->'Hôpital Fusion'->>'revision','geo-noop','{"department":"Ouest","commune":"Delmas"}');
  assert res->>'locationChanged'='false';
  sources := jsonb_build_array(snapshot->'Fusion corrigée');
  rev := snapshot->'Hôpital Fusion'->>'revision';
  begin perform public.correct_assignment_variants(token,ws,sources,'Hôpital Fusion',rev,'geo-invalid-merge','{"department":"Ouest","commune":"Jacmel"}');
    raise exception 'Invalid merge was accepted'; exception when others then if sqlerrm not like 'Commune invalide%' then raise; end if; end;
  res := public.correct_assignment_variants(token,ws,sources,'Hôpital Fusion',rev,'geo-merge',geo);
  assert res @> '{"removedReferences":1,"updatedContracts":1,"locationChanged":true,"department":"Ouest","commune":"Tabarre"}'::jsonb;
  assert public.correct_assignment_variants(token,ws,sources,'Hôpital Fusion',rev,'geo-merge',geo)=res;
  select jsonb_object_agg(v->>'label',v) into snapshot from jsonb_array_elements(public.read_assignment_variants(token,ws)) v;
  res := public.correct_assignment_variants(token,ws,jsonb_build_array(snapshot->'Fusion isolée'),'Fusion isolée finale',null,'geo-keep',null);
  assert res->>'updatedContracts'='0' and res->>'locationChanged'='false';
end $$;
reset role;
do $$ begin
  assert exists(select from public.autocompletion where id='merge-ref-a' and label='Hôpital Fusion' and version=2 and commune='Tabarre'
    and department='Ouest' and prefix='au' and institution_type='Hôpital' and address_keywords::jsonb='["Fusion"]'::jsonb);
  assert exists(select from public.autocompletion where id='merge-ref-d' and version=2 and commune='Tabarre');
  assert exists(select from public.contrat where id_contrat='merge-contract-d' and lieu_affectation='Fusion à protéger');
  assert exists(select from public.autocompletion where type='institution' and label=' Fusion sans fiche ' and commune='Tabarre');
  assert exists(select from public.contrat where id_contrat='merge-geo-collision' and lieu_affectation='HOPITAL FUSION');
  assert exists(select from public.contrat where id_contrat='merge-contract-f' and lieu_affectation='Hôpital Fusion');
end $$;
-- Moving an assignment to the central office is a catalogue edit, even for a sealed lot.
select set_config('test.sealed_before_central', to_jsonb(c)::text, true)
  from public.contrat c where c.id_contrat = 'merge-contract-d';
insert into public.contrat(id_contrat,nif,duree_contrat,annee_fiscale,salaire_en_chiffre,titre,lieu_affectation,workspace_id)
values ('central-only-contract','merge-nif',6,'2025-2026',100,'Test','Unité sans fiche','workspace_default');
set local role anon;
do $$
declare token text := current_setting('test.merge_admin'); ws text := 'workspace_default';
  snapshot jsonb; rev text; res jsonb; sources jsonb;
  central jsonb := '{"institutionType":"Bureau Central","department":null,"commune":null}';
begin
  select jsonb_object_agg(v->>'label',v) into snapshot from jsonb_array_elements(public.read_assignment_variants(token,ws)) v;
  assert snapshot->'Hôpital Fusion'->>'institutionType' = 'Hôpital';
  rev := snapshot->'Fusion à protéger'->>'revision';
  begin perform public.correct_assignment_variants(current_setting('test.merge_reader'),ws,'[]','Fusion à protéger',rev,'central-reader',central);
    raise exception 'Reader wrote central office'; exception when insufficient_privilege then null; end;
  begin perform public.correct_assignment_variants(token,ws,'[]','Fusion à protéger',rev,'central-invalid',central || '{"department":"Centre"}');
    raise exception 'Central office with department accepted'; exception when others then if sqlerrm <> 'Localisation invalide.' then raise; end if; end;
  res := public.correct_assignment_variants(token,ws,'[]','Fusion à protéger',rev,'central-sealed',central);
  assert res @> central and res @> '{"updatedContracts":0,"locationChanged":true}'::jsonb;
  assert public.correct_assignment_variants(token,ws,'[]','Fusion à protéger',rev,'central-sealed',central) = res;
  begin perform public.correct_assignment_variants(token,ws,'[]','Fusion à protéger',rev,'central-stale',central);
    raise exception 'Stale central correction accepted'; exception when others then if sqlerrm not like 'Les affectations ont changé%' then raise; end if; end;
  res := public.correct_assignment_variants(token,ws,'[]','Unité sans fiche',snapshot->'Unité sans fiche'->>'revision','central-new',central);
  assert res @> central and res->>'updatedContracts' = '0';
  select jsonb_object_agg(v->>'label',v) into snapshot from jsonb_array_elements(public.read_assignment_variants(token,ws)) v;
  assert snapshot->'Fusion à protéger' @> central and snapshot->'Unité sans fiche' @> central;
  res := public.correct_assignment_variants(token,ws,'[]','Unité sans fiche',snapshot->'Unité sans fiche'->>'revision',
    'central-return','{"department":"Centre","commune":"Hinche"}');
  assert res @> '{"department":"Centre","commune":"Hinche","institutionType":null,"updatedContracts":0}'::jsonb;
  sources := jsonb_build_array(snapshot->'Fusion isolée finale');
  res := public.correct_assignment_variants(token,ws,sources,'Hôpital Fusion',snapshot->'Hôpital Fusion'->>'revision','central-merge',central);
  assert res @> central and res->>'removedReferences' = '1';
  assert public.correct_assignment_variants(token,ws,sources,'Hôpital Fusion',snapshot->'Hôpital Fusion'->>'revision','central-merge',central) = res;
end $$;
reset role;
do $$ begin
  assert exists(select from public.autocompletion where id='merge-ref-d' and version=3
    and institution_type='Bureau Central' and department is null and commune is null);
  assert exists(select from public.autocompletion where id='merge-ref-a' and institution_type='Bureau Central'
    and department is null and commune is null and prefix='au' and address_keywords::jsonb='["Fusion"]'::jsonb);
  assert exists(select from public.contrat c where id_contrat='merge-contract-d'
    and to_jsonb(c) = current_setting('test.sealed_before_central')::jsonb);
end $$;
rollback;
