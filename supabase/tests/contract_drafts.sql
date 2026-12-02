-- Draft history, authorization and replay; all fixtures are rolled back.
begin;
do $$
declare
  w text := 'draft-test-'||gen_random_uuid();
  admin_id uuid := gen_random_uuid();
  reader_id uuid := gen_random_uuid();
  admin_token text := encode(extensions.gen_random_bytes(32),'hex');
  reader_token text := encode(extensions.gen_random_bytes(32),'hex');
  successor text := gen_random_uuid()::text;
  payload jsonb;
  original_id text;
  failed boolean;
  before_contracts jsonb;
begin
  select draft_id into original_id from public.current_contract_draft;
  select jsonb_agg(to_jsonb(c) order by c.id_contrat) into before_contracts from public.contrat c;
  insert into public.workspaces(id,name,created_at,updated_at) values(w,'Temporary draft tests',now(),now());
  insert into public.app_users(id,username,password,full_name,role,workspaces) values
    (admin_id,w||'-admin','test-only','Test Admin','admin',array[w]),
    (reader_id,w||'-reader','test-only','Test Reader','reader',array[w]);
  insert into public.app_task_sessions(user_id,token_hash) values
    (admin_id,extensions.digest(admin_token,'sha256')),
    (reader_id,extensions.digest(reader_token,'sha256'));
  payload := jsonb_build_object('action','add','draft',jsonb_build_object('id',successor,'name','Draft suivant','html','<p>Nouveau contrat</p>','css','p { color: black; }'));
  set local role anon;
  failed := false;
  begin perform 1 from public.contract_drafts; exception when insufficient_privilege then failed := true; end;
  assert failed, 'No direct draft API access';
  failed := false;
  begin perform public.read_contract_drafts('invalid'); exception when others then failed := true; end;
  assert failed, 'Invalid session rejected';
  assert public.read_contract_drafts(reader_token)->>'currentDraftId'=original_id, 'Reader resolves drafts';
  failed := false;
  begin perform public.manage_contract_drafts(reader_token,payload); exception when others then failed := true; end;
  assert failed, 'Reader cannot add';
  perform public.manage_contract_drafts(admin_token,payload);
  perform public.manage_contract_drafts(admin_token,payload);
  assert (select count(*) from jsonb_array_elements(public.read_contract_drafts(reader_token)->'drafts') d where d->>'id'=successor)=1, 'Replay is idempotent';
  assert public.read_contract_drafts(admin_token)->>'currentDraftId'=original_id, 'Adding preserves selection';
  failed := false;
  begin perform public.manage_contract_drafts(admin_token,jsonb_set(payload,'{draft,html}','"Changed"')); exception when others then failed := true; end;
  assert failed, 'An existing draft cannot be overwritten';
  failed := false;
  begin perform public.manage_contract_drafts(admin_token,jsonb_build_object('action','select','draftId',successor,'expectedDraftId','stale')); exception when others then failed := true; end;
  assert failed, 'Concurrent selection protected';
  failed := false;
  begin perform public.manage_contract_drafts(reader_token,jsonb_build_object('action','select','draftId',successor,'expectedDraftId',original_id)); exception when others then failed := true; end;
  assert failed, 'Reader cannot select';
  perform public.manage_contract_drafts(admin_token,jsonb_build_object('action','select','draftId',successor,'expectedDraftId',original_id));
  perform public.manage_contract_drafts(admin_token,jsonb_build_object('action','select','draftId',successor,'expectedDraftId',original_id));
  assert public.read_contract_drafts(admin_token)->>'currentDraftId'=successor, 'Selection persisted and replayed';
  reset role;
  assert (select jsonb_agg(to_jsonb(c) order by c.id_contrat) from public.contrat c) is not distinct from before_contracts, 'Existing contracts unchanged';
  insert into public.identification(nif,nom,prenom,sexe,adresse,workspace_id) values(w,'TEST','Draft','Homme','Test',w);
  insert into public.contrat(id_contrat,nif,duree_contrat,annee_fiscale,salaire_en_chiffre,titre,lieu_affectation,workspace_id)
    values(w||'-new',w,6,'2026-2027',100,'Test','Test',w);
  insert into public.contrat(id_contrat,nif,duree_contrat,annee_fiscale,salaire_en_chiffre,titre,lieu_affectation,workspace_id,draft_id)
    values(w||'-offline',w,6,'2025-2026',100,'Test','Test',w,original_id);
  assert (select draft_id from public.contrat where id_contrat=w||'-new')=successor, 'New contracts get current draft';
  assert (select draft_id from public.contrat where id_contrat=w||'-offline')=original_id, 'Offline replay retains captured draft';
  failed := false;
  begin update public.contrat set draft_id=successor where id_contrat=w||'-offline'; exception when others then failed := true; end;
  assert failed, 'Contract draft cannot change';
  failed := false;
  begin update public.contract_drafts set html='changed' where id=original_id; exception when others then failed := true; end;
  assert failed, 'Saved draft content cannot change';
  failed := false;
  begin delete from public.contract_drafts where id=original_id; exception when foreign_key_violation then failed := true; end;
  assert failed, 'Referenced draft cannot be deleted';
  failed := false;
  begin insert into public.contrat(id_contrat,nif,duree_contrat,annee_fiscale,salaire_en_chiffre,titre,lieu_affectation,workspace_id,draft_id)
    values(w||'-missing',w,6,'2024-2025',100,'Test','Test',w,'missing'); exception when foreign_key_violation then failed := true; end;
  assert failed, 'Unknown draft rejected';
  set local role authenticated;
  failed := false;
  begin update public.current_contract_draft set draft_id=original_id; exception when insufficient_privilege then failed := true; end;
  assert failed, 'Authenticated role cannot bypass session checks';
  assert public.read_contract_drafts(reader_token)->>'currentDraftId'=successor;
end;
$$;
rollback;
