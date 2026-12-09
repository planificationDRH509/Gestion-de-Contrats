begin;
do $$
declare
  w text := 'pending-lots-'||gen_random_uuid();
  actor uuid := gen_random_uuid(); reader_id uuid := gen_random_uuid();
  token text := encode(extensions.gen_random_bytes(32),'hex'); reader_token text := encode(extensions.gen_random_bytes(32),'hex');
  n text := '0012345678'; other_n text := '0022345678';
  lot uuid := gen_random_uuid(); second_lot uuid := gen_random_uuid(); req uuid := gen_random_uuid(); op jsonb; result jsonb;
begin
  insert into public.workspaces(id,name,created_at,updated_at) values(w,'Test',now(),now());
  insert into public.app_users(id,username,password,full_name,role,workspaces) values
    (actor,w,'test','Agent','agent',array[w]),(reader_id,w||'reader','test','Reader','reader',array[w]);
  insert into public.app_task_sessions(user_id,token_hash) values
    (actor,extensions.digest(token,'sha256')),(reader_id,extensions.digest(reader_token,'sha256'));
  set local role anon;
  op:=jsonb_build_object('action','create','createId',lot,'durationMonths',6,'createdAt','2025-12-01T12:00:00Z','pendingNifs',array[n,n,other_n]);
  perform public.sync_pending_contract_list(token,w,req,op,jsonb_build_object(lot::text,null),'{}');
  perform public.sync_pending_contract_list(token,w,req,op,jsonb_build_object(lot::text,null),'{}');
  select l into result from jsonb_array_elements(public.read_contract_lists(token,w)) l where l->>'id'=lot::text;
  assert result->'pendingNifs'=to_jsonb(array[n,other_n]) and result->'members'='[]', 'waiting only, durable and deduplicated';
  perform public.sync_pending_contract_list(token,w,gen_random_uuid(),op||jsonb_build_object('createId',second_lot),'{}','{}');
  reset role;
  insert into public.identification(nif,nom,prenom,sexe,adresse,workspace_id) values('001-234-567-8','Test','Ana','Femme','Test',w);
  insert into public.contrat(id_contrat,nif,duree_contrat,annee_fiscale,salaire_en_chiffre,titre,lieu_affectation,workspace_id) values
    (w||'old','001-234-567-8',6,'2024-2025',100,'Test','Test',w),
    (w||'short','001-234-567-8',3,'2025-2026',100,'Test','Test',w),
    (w||'ok','001-234-567-8',6,'2025-2026',100,'Test','Test',w);
  set local role anon;
  op:=jsonb_build_object('action','assign','listId',lot,'resolveNif',n);
  begin
    perform public.sync_pending_contract_list(reader_token,w,gen_random_uuid(),op,'{}','{}');
    raise 'reader was able to discard wait'; exception when raise_exception then assert sqlerrm like '%droit%';
  end;
  begin
    perform public.sync_pending_contract_list(token,w,gen_random_uuid(),op||jsonb_build_object('contractIds',array[w||'old']),'{}','{}');
    raise 'wrong year accepted'; exception when raise_exception then assert sqlerrm like '%incompatible%';
  end;
  begin
    perform public.sync_pending_contract_list(token,w,gen_random_uuid(),op||jsonb_build_object('contractIds',array[w||'short']),'{}','{}');
    raise 'wrong duration accepted'; exception when raise_exception then assert sqlerrm like '%incompatible%';
  end;
  req:=gen_random_uuid(); op:=op||jsonb_build_object('contractIds',array[w||'ok']);
  perform public.sync_pending_contract_list(token,w,req,op,'{}','{}');
  perform public.sync_pending_contract_list(token,w,req,op,'{}','{}');
  select l into result from jsonb_array_elements(public.read_contract_lists(token,w)) l where l->>'id'=lot::text;
  assert result->'members'->0->>'id'=w||'ok' and result->'pendingNifs'=to_jsonb(array[other_n]), 'atomic acceptance';
  begin
    perform public.sync_pending_contract_list(token,w,gen_random_uuid(),op||jsonb_build_object('listId',second_lot),'{}','{}');
    raise 'another lot took the contract'; exception when raise_exception then assert sqlerrm like '%autre lot%';
  end;
  perform public.sync_pending_contract_list(token,w,gen_random_uuid(),jsonb_build_object('action','assign','listId',second_lot,'resolveNif',n),'{}','{}');
  select l into result from jsonb_array_elements(public.read_contract_lists(token,w)) l where l->>'id'=second_lot::text;
  assert result->'pendingNifs'=to_jsonb(array[other_n]), 'discard only the requested wait';
  reset role;
  assert exists(select 1 from public.contrat where id_contrat=w||'ok' and deleted_at is null), 'discard preserves the contract';
end;
$$;
rollback;
