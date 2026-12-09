begin;
do $$
declare admin_id uuid := gen_random_uuid(); reader_id uuid := gen_random_uuid();
  admin_token text := gen_random_uuid()::text; reader_token text := gen_random_uuid()::text;
begin
  insert into public.app_users(id,username,full_name,password,role,workspaces) values
    (admin_id,'salary-test-'||admin_id,'Salary test','unused','admin',array['workspace_default']),
    (reader_id,'salary-test-'||reader_id,'Salary test','unused','reader',array['workspace_default']);
  insert into public.app_task_sessions(user_id,token_hash,expires_at) values
    (admin_id,extensions.digest(admin_token,'sha256'),now()+interval '5 minutes'),
    (reader_id,extensions.digest(reader_token,'sha256'),now()+interval '5 minutes');
  perform set_config('test.salary_admin',admin_token,true);
  perform set_config('test.salary_reader',reader_token,true);
end $$;
set local role anon;
do $$
declare payload jsonb; result jsonb; rejected boolean := false;
  saved jsonb; change jsonb; operation_id text := gen_random_uuid()::text;
begin
  begin perform public.read_salary_grid('bad'); exception when others then rejected := sqlerrm='TASK_SESSION_INVALID'; end;
  if not rejected then raise exception 'Invalid session accepted'; end if;
  result := public.read_salary_grid(current_setting('test.salary_reader'));
  if jsonb_array_length(result) <> 141 then raise exception 'Unexpected seed count'; end if;
  if exists(select 1 from jsonb_array_elements(result) e where e->'showLevelInContract' is distinct from 'false'::jsonb) then raise exception 'Existing level settings should default to hidden'; end if;
  if exists(select 1 from jsonb_array_elements(result) e where e ? 'effectiveDate') then raise exception 'Effective date still returned'; end if;
  if exists(select 1 from jsonb_array_elements(result) e where e->>'jobType' not in ('Universitaire','Technique')) then raise exception 'Invalid job type returned'; end if;
  if not exists(select 1 from jsonb_array_elements(result) e where e->>'masculine'='Médecin Généraliste' and e->>'jobType'='Universitaire') then raise exception 'Doctor classification missing'; end if;
  if not exists(select 1 from jsonb_array_elements(result) e where e->>'masculine'='Messager 1' and e->>'draftId'='contract-personnel-soutien-2026-v1') then raise exception 'Support draft missing'; end if;
  if not exists(select 1 from jsonb_array_elements(result) e where e->>'masculine'='Technicien en Maintenance Informatique 1' and e->>'jobType'='Technique') then raise exception 'Technician classification missing'; end if;
  if exists(select 1 from jsonb_array_elements(result) e where e->>'category' in ('Personnel policier','Personnel enseignant')) then raise exception 'Excluded category imported'; end if;
  payload := jsonb_build_object('id','salary-grid-test','masculine','Test infirmier','feminine','Test infirmière','category','Personnel médical','jobType','Universitaire','salaries',jsonb_build_array(37200),'aliases','[]'::jsonb,'source','test','sourceRows','[]'::jsonb,'notes','','active',true,'version',0);
  rejected := false;
  begin perform public.save_salary_grid_entry(current_setting('test.salary_reader'),payload); exception when others then rejected := sqlerrm like 'Modification réservée%'; end;
  if not rejected then raise exception 'Reader write accepted'; end if;
  result := public.save_salary_grid_entry(current_setting('test.salary_admin'),payload);
  if not exists(select 1 from jsonb_array_elements(result) e where e->>'id'='salary-grid-test' and e->>'version'='1' and e->>'jobType'='Universitaire') then raise exception 'Admin insert failed'; end if;
  payload := payload || '{"version":1,"salaries":[40000],"jobType":"Technique","draftId":"contract-membre-cabinet-2026-v1","showLevelInContract":true}'::jsonb;
  result := public.save_salary_grid_entry(current_setting('test.salary_admin'),payload);
  if not exists(select 1 from jsonb_array_elements(result) e where e->>'id'='salary-grid-test' and e->>'version'='2' and e->>'jobType'='Technique' and e->'salaries'='[40000]'::jsonb) then raise exception 'Admin update failed'; end if;
  rejected := false;
  begin perform public.save_salary_grid_entry(current_setting('test.salary_admin'),payload); exception when others then rejected := sqlerrm like 'Cette ligne a changé%'; end;
  if not rejected then raise exception 'Concurrent update accepted'; end if;
  rejected := false;
  begin perform public.save_salary_grid_entry(current_setting('test.salary_admin'),payload || '{"version":2,"salaries":[-1]}'::jsonb); exception when others then rejected := sqlerrm='Salaires invalides.'; end;
  if not rejected then raise exception 'Negative salary accepted'; end if;
  rejected := false;
  begin perform public.save_salary_grid_entry(current_setting('test.salary_admin'),payload || '{"version":2,"jobType":"Inconnu"}'::jsonb); exception when others then rejected := sqlerrm='Type de poste invalide.'; end;
  if not rejected then raise exception 'Unknown job type accepted'; end if;
  rejected := false;
  begin perform public.save_salary_grid_entry(current_setting('test.salary_admin'),payload || '{"version":2,"draftId":"contract-reference-v1"}'::jsonb); exception when others then rejected := sqlerrm='Modèle de contrat invalide.'; end;
  if not rejected then raise exception 'Unexpected draft accepted'; end if;
  perform public.save_salary_grid_entry(current_setting('test.salary_admin'),(payload - 'draftId' - 'showLevelInContract') || '{"version":2}'::jsonb);
  result := public.read_salary_grid(current_setting('test.salary_reader'));
  if not exists(select 1 from jsonb_array_elements(result) e where e->>'id'='salary-grid-test' and e->>'version'='3' and e->>'draftId'='contract-membre-cabinet-2026-v1') then raise exception 'Shared draft missing after an older client update'; end if;
  if not exists(select 1 from jsonb_array_elements(result) e where e->>'id'='salary-grid-test' and e->'showLevelInContract'='true'::jsonb) then raise exception 'Shared level setting missing after an older client update'; end if;
  rejected := false;
  begin perform public.save_salary_grid_entry(current_setting('test.salary_admin'),payload || '{"version":3,"showLevelInContract":"true"}'::jsonb); exception when others then rejected := sqlerrm='Option d’affichage du niveau invalide.'; end;
  if not rejected then raise exception 'Invalid showLevelInContract accepted'; end if;
  result := public.save_salary_grid_entry(current_setting('test.salary_admin'),payload || '{"version":3,"showLevelInContract":false}'::jsonb);
  if not exists(select 1 from jsonb_array_elements(result) e where e->>'id'='salary-grid-test' and e->'showLevelInContract'='false'::jsonb) then raise exception 'Could not disable level setting'; end if;
  select e into saved from jsonb_array_elements(result) e where e->>'id'='salary-grid-test';
  change := jsonb_build_object('scope','salary','patches',jsonb_build_array(jsonb_build_object(
    'id','salary-grid-test','before',saved,'after',saved || '{"version":5,"showLevelInContract":true}')));
  result := public.sync_reference_change(current_setting('test.salary_admin'),operation_id,'workspace_default',change);
  assert exists(select 1 from jsonb_array_elements(result) e where e->>'id'='salary-grid-test' and e->'showLevelInContract'='true'::jsonb and e->>'version'='5'), 'Offline level change missing';
  assert public.sync_reference_change(current_setting('test.salary_admin'),operation_id,'workspace_default',change)=result, 'Offline level replay changed the result';
  rejected := false;
  begin perform * from public.salary_grid; exception when insufficient_privilege then rejected := true; end;
  if not rejected then raise exception 'Direct anon access accepted'; end if;
end $$;
set local role authenticated;
do $$
declare rejected boolean := false;
begin
  begin perform * from public.salary_grid; exception when insufficient_privilege then rejected := true; end;
  if not rejected then raise exception 'Direct authenticated access accepted'; end if;
  perform public.read_salary_grid(current_setting('test.salary_reader'));
end $$;
rollback;
