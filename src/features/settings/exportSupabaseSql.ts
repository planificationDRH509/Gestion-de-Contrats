import { fetchAllPages } from "../../data/supabase/fetchAllPages";
import { getSupabaseClient } from "../../data/supabase/supabaseClient";
import type { DraftRegistry } from "../../lib/drafts";
import type { MinisterRegistry } from "../../lib/ministers";
import { loadStoredAuthSession, type AuthUser } from "../auth/auth";
import type { ContractList } from "../lists/listModel";
import type { SalaryGridEntry } from "../salary-grid/salaryGrid";
import { sqliteTable } from "./backupSqlite";

const workspaceTables = {
  workspaces: "id", identification: "nif", dossiers: "id", contrat: "id_contrat",
  tags: "id", contract_tags: "contract_id", contract_print_jobs: "id", autocompletion: "id"
} as const;
type WorkspaceTable = keyof typeof workspaceTables;

async function exportTable(table: WorkspaceTable, workspaceId: string) {
  const client = getSupabaseClient();
  // contract_tags has no workspace_id of its own. Restrict both the count and the rows via contrat.
  const query = table === "contract_tags"
    ? client.from(table).select("contract_id,tag_id,created_at,contrat!inner(workspace_id)", { count: "exact" })
        .eq("contrat.workspace_id", workspaceId).order("contract_id").order("tag_id")
    : client.from(table).select("*", { count: "exact" })
        .eq(table === "workspaces" ? "id" : "workspace_id", workspaceId).order(workspaceTables[table]);
  let total: number | undefined;
  const rows = await fetchAllPages<Record<string, unknown>>(async (from, to) => {
    const { data, error, count } = await query.range(from, to);
    if (error || !Array.isArray(data) || count === null || (total !== undefined && count !== total)
      || from + data.length > count) {
      throw new Error(`Téléchargement incomplet de la table « ${table} ». Réessayez l’export.`);
    }
    total = count;
    return { items: data, total: count };
  });
  if (table === "workspaces" && rows.length !== 1) throw new Error("Espace de travail inaccessible. Reconnectez-vous.");
  return sqliteTable(table, rows);
}

export async function exportSupabaseSql(user: AuthUser | null): Promise<Blob> {
  if (!user?.taskSessionToken || user.role !== "admin") throw new Error("Session administrateur requise. Reconnectez-vous.");
  if (!navigator.onLine) throw new Error("Connectez-vous à Internet pour exporter les données Supabase.");
  const client = getSupabaseClient();
  const session = { p_session_token: user.taskSessionToken };
  const workspace = { ...session, p_workspace_id: user.workspaceId };

  async function revision() {
    const current = loadStoredAuthSession();
    if (current?.taskSessionToken !== session.p_session_token || current.workspaceId !== workspace.p_workspace_id
      || current.role !== "admin") throw new Error("La session a changé. Relancez l’export.");
    const { data, error } = await client.rpc("get_offline_workspace_revision", workspace);
    if (error || !data) throw new Error("Impossible de vérifier les données Supabase. Vérifiez la connexion et la session.");
    return data;
  }

  const start = await revision();
  const parts: BlobPart[] = [
    `-- Contribution SQLite backup (Supabase)\n-- Generated at ${new Date().toISOString()}\n`,
    "PRAGMA foreign_keys=OFF;\nBEGIN TRANSACTION;\n"
  ];
  for (const table of Object.keys(workspaceTables) as WorkspaceTable[]) {
    parts.push(await exportTable(table, user.workspaceId));
  }

  // These catalogues are only accessible through the application's read RPCs.
  const [lots, ministers, drafts, restrictions, salaries, rules] = await Promise.all([
    client.rpc("read_contract_lists", workspace),
    client.rpc("read_ministers", session),
    client.rpc("read_contract_drafts", session),
    client.rpc("read_restriction_snapshot", { p_revision: null }),
    client.rpc("read_salary_grid", session),
    client.rpc("read_institution_prepositions", session)
  ]);
  const lists = lots.data as unknown as ContractList[];
  const signers = ministers.data as unknown as MinisterRegistry;
  const templates = drafts.data as unknown as DraftRegistry;
  if ([lots, ministers, drafts, restrictions, salaries, rules].some(result => result.error)
    || !Array.isArray(lists) || lists.some(list => list.workspaceId !== user.workspaceId || !Array.isArray(list.members))
    || !Array.isArray(signers?.ministers) || !signers.ministers.some(m => m.id === signers.currentMinisterId)
    || !Array.isArray(templates?.drafts) || !templates.drafts.some(d => d.id === templates.currentDraftId)
    || !Array.isArray(restrictions.data?.rows) || !Array.isArray(salaries.data) || !Array.isArray(rules.data)) {
    throw new Error("Téléchargement incomplet des lots ou des référentiels. Réessayez l’export.");
  }
  parts.push(
    sqliteTable("contract_lists", lists.map(list => ({
      id: list.id, workspace_id: list.workspaceId, duration_months: list.durationMonths, visa_number: list.visaNumber,
      sealed_at: list.sealedAt, version: list.version, created_at: list.createdAt, history: list.history,
      pending_nifs: list.pendingNifs ?? []
    }))),
    sqliteTable("contract_list_members", lists.flatMap(list =>
      list.members.map(member => ({ contract_id: member.id, list_id: list.id })))),
    sqliteTable("ministres", signers.ministers.map(m => ({
      id: m.id, nom_complet: m.fullName, sexe: m.gender, nif: m.nif, ninu: m.ninu,
      debut_mandat: m.mandateStartDate, fin_mandat: m.mandateEndDate
    }))),
    sqliteTable("ministre_actuel", [{ singleton: 1, ministre_id: signers.currentMinisterId }]),
    sqliteTable("contract_drafts", templates.drafts),
    sqliteTable("current_contract_draft", [{ singleton: 1, draft_id: templates.currentDraftId }]),
    sqliteTable("restriction_entries", restrictions.data.rows.map(row => ({
      nif: row.nif, nom: row.lastName, prenom: row.firstName, categorie: row.category, category_key: row.category.trim().toLowerCase()
    }))),
    sqliteTable("salary_grid", (salaries.data as unknown as SalaryGridEntry[]).map(entry => ({
      ...entry, job_type: entry.jobType, draft_id: entry.draftId, show_level_in_contract: entry.showLevelInContract,
      source_rows: entry.sourceRows
    }))),
    sqliteTable("institution_preposition_rules", rules.data as Record<string, unknown>[])
  );
  if (await revision() !== start) throw new Error("Les données ont changé pendant l’export. Relancez-le.");
  parts.push("COMMIT;\nPRAGMA foreign_keys=ON;\n");
  return new Blob(parts, { type: "application/sql;charset=utf-8" });
}
