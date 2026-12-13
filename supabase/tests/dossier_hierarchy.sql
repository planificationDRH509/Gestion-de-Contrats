-- Run after the migration. All rows belong to a disposable workspace.
begin;
do $test$
declare
  w public.dossiers.workspace_id%type := gen_random_uuid();
  person text := 'dossiers-' || w::text;
  folder public.dossiers;
  deal public.contrat;
  parent public.dossiers.id%type := gen_random_uuid();
  child public.dossiers.id%type := gen_random_uuid();
begin
  insert into public.workspaces(id,name,created_at,updated_at) values(w,'Test dossiers',now(),now());
  insert into public.identification(nif,workspace_id,prenom,nom,sexe,adresse)
    values(person,w,'Exemple','Test','Homme','Test');
  insert into public.dossiers(id,workspace_id,name)
    values(parent,w,'Existant') returning * into folder;
  insert into public.contrat(id_contrat,nif,workspace_id,duree_contrat,annee_fiscale,salaire_en_chiffre,titre,lieu_affectation,dossier_id)
    values(person,person,w,6,'2025-2026',100,'Exemple','Exemple',folder.id) returning * into deal;
  if folder.parent_id is not null or folder.color is not null then raise exception 'Unexpected backfill'; end if;
  insert into public.dossiers(id,workspace_id,name,parent_id,color)
  values (child,w,'Enfant',folder.id,'#4059ce');
  insert into public.dossiers(id,workspace_id,name,parent_id)
  values ('22222222-2222-4222-8222-222222222222',w,'Petit-enfant',child);
  begin
    update public.dossiers set deleted_at=now() where id=folder.id;
    raise exception 'Parent incorrectly deleted';
  exception when raise_exception then
    if sqlerrm <> 'Ce dossier contient des sous-dossiers.' then raise; end if;
  end;
  begin
    update public.dossiers set parent_id=child where id=folder.id;
    raise exception 'Cycle accepted';
  exception when raise_exception then
    if sqlerrm not like 'Le dossier parent et son espace%' then raise; end if;
  end;
  begin
    insert into public.dossiers(id, workspace_id, name, parent_id)
    values ('33333333-3333-4333-8333-333333333333','55555555-5555-4555-8555-555555555555','Hors espace',folder.id);
    raise exception 'Cross-workspace parent accepted';
  exception when raise_exception then
    if sqlerrm <> 'Dossier parent introuvable.' then raise; end if;
  end;
  if (select to_jsonb(d) from public.dossiers d where d.id=folder.id) is distinct from to_jsonb(folder)
      or (select to_jsonb(c) from public.contrat c where c.dossier_id=folder.id) is distinct from to_jsonb(deal)
  then raise exception 'Existing record altered'; end if;
end;
$test$;
rollback;
