begin;

-- Extend the admin directory without changing the RPC signatures or their grants.
-- assignment_rows already includes the catalogue version in each revision.
create or replace function institution_private.read_assignment_variants(p_session_token text, p_workspace_id text)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform institution_private.assignment_admin(p_session_token, p_workspace_id);
  return (select coalesce(jsonb_agg(to_jsonb(r) || jsonb_build_object('institutionType', a.institution_type)
      order by r.label), '[]'::jsonb)
    from institution_private.assignment_rows(p_workspace_id, null) r
    left join public.autocompletion a on a.workspace_id = p_workspace_id
      and a.type = 'institution' and a.label = r.label);
end;
$$;

create or replace function institution_private.correct_assignment_variants(
  p_session_token text, p_workspace_id text, p_sources jsonb, p_target text,
  p_target_revision text, p_operation_id text, p_location jsonb
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  -- IHSI 2024, tableaux 1–2. Identical spellings to the Site’s locations.js.
  geography constant jsonb := $geography${
  "Artibonite": [
    "Anse-Rouge", "Desdunes", "Dessalines", "Ennery", "Gonaïves", "Grande-Saline",
    "Gros-Morne", "La Chapelle", "Liancourt", "L’Estère", "Marmelade", "Montrouis",
    "Petite-Rivière-de-l’Artibonite", "Saint-Marc", "Saint-Michel-de-l’Attalaye", "Terre-Neuve", "Verrettes"
  ],
  "Centre": [
    "Baptiste", "Belladère", "Boucan-Carré", "Cerca-Carvajal", "Cerca-la-Source", "Hinche",
    "Lascahobas", "Maïssade", "Mirebalais", "Saut-d’Eau", "Savanette", "Thomassique", "Thomonde"
  ],
  "Grand’Anse": [
    "Abricots", "Anse-d’Hainault", "Beaumont", "Bonbon", "Chambellan", "Corail",
    "Dame-Marie", "Îles Cayémites", "Jérémie", "Les Irois", "Marfranc", "Moron", "Pestel", "Roseaux"
  ],
  "Nippes": [
    "Anse-à-Veau", "Arnaud", "Baradères", "Fonds-des-Nègres", "Grand-Boucan",
    "L’Asile", "Miragoâne", "Paillant", "Petite-Rivière-de-Nippes", "Petit-Trou-de-Nippes", "Plaisance-du-Sud"
  ],
  "Nord": [
    "Acul-du-Nord", "Bahon", "Bas-Limbé", "Borgne", "Cap-Haïtien", "Dondon",
    "Grande-Rivière-du-Nord", "La Victoire", "Limbé", "Limonade", "Milot", "Pignon",
    "Pilate", "Plaine-du-Nord", "Plaisance", "Port-Margot", "Quartier-Morin", "Ranquitte", "Saint-Raphaël"
  ],
  "Nord-Est": [
    "Capotille", "Caracol", "Carice", "Ferrier", "Fort-Liberté", "Grand-Bassin", "Mombin-Crochu",
    "Mont-Organisé", "Ouanaminthe", "Perches", "Sainte-Suzanne", "Terrier-Rouge", "Trou-du-Nord", "Vallières"
  ],
  "Nord-Ouest": [
    "Anse-à-Foleur", "Baie-de-Henne", "Bassin-Bleu", "Bombardopolis", "Chansolme", "Jean-Rabel",
    "La Pointe", "La Tortue", "Môle-Saint-Nicolas", "Port-de-Paix", "Saint-Louis-du-Nord"
  ],
  "Ouest": [
    "Anse-à-Galets", "Arcahaie", "Cabaret", "Carrefour", "Cité Soleil", "Cornillon", "Croix-des-Bouquets",
    "Delmas", "Fonds-Verrettes", "Ganthier", "Grand-Goâve", "Gressier", "Kenscoff", "Léogâne",
    "Petit-Goâve", "Pétion-Ville", "Pointe-à-Raquette", "Port-au-Prince", "Tabarre", "Thomazeau"
  ],
  "Sud": [
    "Aquin", "Arniquet", "Camp-Perrin", "Cavaillon", "Chantal", "Chardonnières", "Côteaux",
    "Ducis", "Fond-des-Blancs", "Île-à-Vache", "Les Anglais", "Les Cayes", "Maniche", "Port-à-Piment",
    "Port-Salut", "Roche-à-Bateau", "Saint-Jean-du-Sud", "Saint-Louis-du-Sud", "Tiburon", "Torbeck"
  ],
  "Sud-Est": [
    "Anse-à-Pitres", "Bainet", "Belle-Anse", "Cayes-Jacmel", "Côtes-de-Fer", "Grand-Gosier",
    "Jacmel", "La Vallée-de-Jacmel", "Marigot", "Thiotte"
  ]
}$geography$::jsonb;
  actor uuid := institution_private.assignment_admin(p_session_token, p_workspace_id);
  target text := p_target;
  dept text; town text; kind text; changed boolean := false;
  central constant boolean := p_location = '{"institutionType":"Bureau Central","department":null,"commune":null}'::jsonb;
  request jsonb; receipt reference_private.receipts; merged boolean; outcome jsonb;
  row_revision text; winner public.autocompletion;
begin
  if nullif(btrim(p_operation_id), '') is null or length(p_operation_id) > 150 then raise exception 'Opération invalide.'; end if;
  if jsonb_typeof(p_sources) is distinct from 'array' then raise exception 'Sélection invalide.'; end if;
  if nullif(btrim(target), '') is null or length(btrim(target)) > 250 or institution_private.normalized_name(target) = '' then
    raise exception 'Nom d’affectation invalide.';
  end if;
  if central then
    kind := 'Bureau Central';
  elsif p_location is not null then
    if jsonb_typeof(p_location) is distinct from 'object' or not (p_location ?& array['department','commune'])
      or p_location - array['department','commune'] <> '{}'::jsonb
      or jsonb_typeof(p_location->'department') not in ('string','null')
      or jsonb_typeof(p_location->'commune') not in ('string','null') then raise exception 'Localisation invalide.'; end if;
    dept := nullif(btrim(p_location->>'department'), '');
    town := nullif(btrim(p_location->>'commune'), '');
    if dept is null or not (geography ? dept) then
      raise exception 'Département invalide.';
    end if;
    if town is not null and not ((geography->dept) ? town) then raise exception 'Commune invalide pour ce département.'; end if;
  end if;
  merged := jsonb_array_length(p_sources) > 0;
  if not merged and p_location is null then raise exception 'Choisissez la localisation à corriger.'; end if;

  perform pg_advisory_xact_lock(739214809);
  request := jsonb_build_object('scope','correctAssignments','sources',p_sources,'target',target,
    'targetRevision',p_target_revision,'location',p_location);
  select * into receipt from reference_private.receipts where actor_id = actor and operation_id = p_operation_id;
  if found then
    if receipt.workspace_id <> p_workspace_id or receipt.input is distinct from request then
      raise exception 'Opération réutilisée avec des données différentes.';
    end if;
    return receipt.result;
  end if;

  if merged then
    -- The existing RPC locks the catalogue and contracts, validates all revisions,
    -- rejects sealed renames and produces the operation's initial receipt.
    outcome := institution_private.merge_assignment_variants(p_session_token, p_workspace_id, p_sources,
      target, p_target_revision, p_operation_id);
    target := outcome->>'target';
  else
    perform pg_advisory_xact_lock(739214805);
    perform pg_advisory_xact_lock(739214801);
    select r.revision into row_revision from institution_private.assignment_rows(p_workspace_id, array[target]) r;
    if row_revision is null or row_revision is distinct from p_target_revision then
      raise exception 'Les affectations ont changé. Rechargez la liste avant de confirmer.';
    end if;
    outcome := jsonb_build_object('target',target,'updatedContracts',0,'removedReferences',0);
  end if;

  select * into winner from public.autocompletion
    where workspace_id = p_workspace_id and type = 'institution' and label = target for update;
  if p_location is not null then
    if not central then
      -- A geographical correction keeps any other institution type. Explicitly
      -- override name-based central classification when moving back to a locality.
      if winner.institution_type is null or winner.institution_type = 'Bureau Central' then
        if institution_private.normalized_name(target) ~ '^(bureau central( |$)|bureau du ministre$)' then
          kind := 'Autre';
        end if;
      else
        kind := winner.institution_type;
      end if;
    end if;
    if winner.id is null then
      if exists(select from public.autocompletion a where a.workspace_id = p_workspace_id and a.type = 'institution'
        and institution_private.normalized_name(a.label) = institution_private.normalized_name(target)) then
        raise exception 'Sélectionnez aussi l’écriture équivalente qui figure déjà au catalogue.';
      end if;
      -- This exact spelling exists only in contracts. Add a catalogue reference
      -- for its location without rewriting any contract, even one in a sealed lot.
      insert into public.autocompletion(id,type,label,workspace_id,department,commune,institution_type,address_keywords,created_by,order_index)
        values(gen_random_uuid()::text,'institution',target,p_workspace_id,dept,town,kind,'[]',actor,
          (select coalesce(max(order_index),-1)+1 from public.autocompletion where workspace_id=p_workspace_id and type='institution'))
        returning * into winner;
      changed := true;
    elsif (winner.department, winner.commune, winner.institution_type) is distinct from (dept,town,kind) then
      update public.autocompletion set department = dept, commune = town, institution_type = kind, updated_at = clock_timestamp()
        where id = winner.id returning * into winner;
      changed := true;
    end if;
  end if;
  outcome := outcome || jsonb_build_object('department',winner.department,'commune',winner.commune,
    'institutionType',winner.institution_type,'locationChanged',changed);
  if merged then
    update reference_private.receipts set input = request, result = outcome
      where actor_id = actor and operation_id = p_operation_id;
  else
    insert into reference_private.receipts(actor_id,operation_id,workspace_id,input,result)
      values(actor,p_operation_id,p_workspace_id,request,outcome);
  end if;
  return outcome;
end;
$$;

commit;
