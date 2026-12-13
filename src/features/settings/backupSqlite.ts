type Row = Record<string, unknown>;

// Fixed columns keep empty tables usable and prevent response keys from becoming SQL.
const text = "TEXT";
const integer = "INTEGER";
const key = "TEXT PRIMARY KEY";
const workspace = "TEXT REFERENCES workspaces(id)";
const contract = "TEXT REFERENCES contrat(id_contrat) ON DELETE CASCADE";
const timestamps = { created_at: text, updated_at: text, deleted_at: text };
const schema = {
  workspaces: { id: key, name: text, ...timestamps },
  identification: {
    nif: key, nom: text, prenom: text, sexe: text, ninu: text, telephone: text, adresse: text,
    workspace_id: workspace, created_by: text, ...timestamps, modified_at: text
  },
  dossiers: {
    id: key, workspace_id: workspace, id_contrat: text, name: text, status: text, is_ephemeral: integer,
    priority: text, contract_target_count: integer, accent_color: text, comment: text, deadline_date: text, focal_point: text,
    roadmap_sheet_number: text, default_duration_months: integer, created_by: text, ...timestamps, modified_at: text,
    // Supabase paginates by id, so a child can be restored before its parent.
    parent_id: "TEXT REFERENCES dossiers(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED", color: text
  },
  contrat: {
    id_contrat: key, nif: "TEXT REFERENCES identification(nif) ON UPDATE CASCADE", duree_contrat: integer,
    annee_fiscale: text, salaire_en_chiffre: "REAL", titre: text, lieu_affectation: text,
    historique_saisie: text, commentaire: text, created_by: text, workspace_id: workspace,
    dossier_id: "TEXT REFERENCES dossiers(id) ON DELETE SET NULL", status: text, ...timestamps, modified_at: text,
    identifier_alerts: "TEXT DEFAULT '[]'", document_alerts: "TEXT DEFAULT '[]'",
    ministre_id: "TEXT REFERENCES ministres(id)", draft_id: "TEXT REFERENCES contract_drafts(id)"
  },
  tags: { id: key, workspace_id: workspace, name: text, color: text, ...timestamps, created_by: text },
  contract_tags: { contract_id: contract, tag_id: "TEXT REFERENCES tags(id) ON DELETE CASCADE", created_at: text },
  contract_print_jobs: { id: key, workspace_id: workspace, contract_ids_json: text, created_at: text, printed_at: text },
  autocompletion: {
    id: key, type: text, label: text, label_feminine: text, salaries: text, default_salary: "REAL",
    address_keywords: text, department: text, commune: text, order_index: integer, workspace_id: workspace,
    created_by: text, created_at: text, updated_at: text, institution_type: text, prefix: text, source_url: text, version: "INTEGER DEFAULT 1"
  },
  contract_lists: {
    id: key, workspace_id: workspace, duration_months: integer, visa_number: text, sealed_at: text,
    version: "INTEGER DEFAULT 1", created_at: text, history: text, pending_nifs: "TEXT DEFAULT '[]'"
  },
  contract_list_members: { contract_id: `${contract} PRIMARY KEY`, list_id: "TEXT REFERENCES contract_lists(id)" },
  ministres: {
    id: key, nom_complet: text, sexe: text, nif: text, ninu: text, debut_mandat: text, fin_mandat: text,
    created_at: text
  },
  ministre_actuel: { singleton: "INTEGER PRIMARY KEY", ministre_id: "TEXT REFERENCES ministres(id)" },
  contract_drafts: { id: key, name: text, html: text, css: text, created_at: text },
  current_contract_draft: { singleton: "INTEGER PRIMARY KEY", draft_id: "TEXT REFERENCES contract_drafts(id)" },
  restriction_entries: { nif: text, nom: text, prenom: text, categorie: text, category_key: text },
  institution_preposition_rules: { family: key, prefix: text, version: integer },
  salary_grid: {
    id: key, masculine: text, feminine: text, category: text, job_type: text, draft_id: text,
    show_level_in_contract: integer, salaries: text, aliases: text, source: text, source_rows: text,
    notes: text, active: integer, version: integer
  }
};

function literal(value: unknown): string {
  if (value == null) return "NULL";
  if (typeof value === "boolean") return value ? "1" : "0";
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  const content = typeof value === "string" ? value : JSON.stringify(value);
  return `'${content.replace(/'/g, "''")}'`;
}

export function sqliteTable(name: keyof typeof schema, rows: Row[]): Blob {
  const columns = Object.keys(schema[name]);
  const definitions = Object.entries(schema[name]).map(([column, type]) => `"${column}" ${type}`);
  if (name === "contract_tags") definitions.push("PRIMARY KEY (contract_id, tag_id)");
  if (name === "restriction_entries") definitions.push("PRIMARY KEY (nif, category_key)");
  const parts = [`CREATE TABLE "${name}" (${definitions.join(", ")});\n`];
  for (const row of rows) {
    parts.push(`INSERT INTO "${name}" VALUES (${columns.map(column => literal(row[column])).join(", ")});\n`);
  }
  return new Blob(parts);
}
