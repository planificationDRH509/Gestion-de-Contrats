import { isSupabaseRestricted } from "../../data/supabase/serviceRestriction";
import { fetchAllPages } from "../../data/supabase/fetchAllPages";
import { getSupabaseClient } from "../../data/supabase/supabaseClient";
import { downloadChanges } from "../../data/supabase/workspaceChanges";
import { isTransientSyncFailure } from "../../data/local/syncFailures";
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

function readFailure(source: string, error: unknown) {
  const code = error && typeof error === "object" && "code" in error ? String(error.code) : "";
  const message = error && typeof error === "object" && "message" in error ? String(error.message) : "";
  if (code === "42501" || /TASK_SESSION_INVALID|session ou accès invalide/i.test(message)) {
    return new Error("Session expirée ou accès refusé. Reconnectez-vous avant de relancer l’export.");
  }
  if (isTransientSyncFailure(error)) {
    return new Error(`Lecture interrompue pour « ${source} ». Réessayez l’export.`);
  }
  return new Error(`Lecture impossible pour « ${source} »${code ? ` (${code})` : ""}.`);
}

async function readWithRetry<T extends { error: unknown }>(read: () => PromiseLike<T>): Promise<T> {
  const result = await read();
  if (result.error && navigator.onLine && isTransientSyncFailure(result.error)) return read();
  return result;
}

async function workspaceCursor(workspaceId: string) {
  try {
    return (await downloadChanges(workspaceId, null))?.cursor ?? null;
  } catch (error) {
    if (isTransientSyncFailure(error)) return null;
    throw readFailure("synchronisation", error);
  }
}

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
    const { data, error, count } = await readWithRetry<Awaited<typeof query>>(() => query.range(from, to));
    if (error) throw readFailure(table, error);
    if (!Array.isArray(data) || count === null || (total !== undefined && count !== total)
      || from + data.length > count) {
      throw new Error(`Téléchargement incomplet de la table « ${table} ». Réessayez l’export.`);
    }
    total = count;
    return { items: data, total: count };
  });
  if (table === "workspaces" && rows.length !== 1) throw new Error("Espace de travail inaccessible. Reconnectez-vous.");
  return sqliteTable(table, rows);
}

async function exportCatalogues(workspaceId: string, token: string) {
  const client = getSupabaseClient();
  const session = { p_session_token: token };
  // These catalogues are only accessible through the application's read RPCs.
  const [lots, ministers, drafts, restrictions, salaries, rules] = await Promise.all([
    readWithRetry(() => client.rpc("read_contract_lists", { ...session, p_workspace_id: workspaceId })),
    readWithRetry(() => client.rpc("read_ministers", session)),
    readWithRetry(() => client.rpc("read_contract_drafts", session)),
    readWithRetry(() => client.rpc("read_restriction_snapshot", { p_revision: null })),
    readWithRetry(() => client.rpc("read_salary_grid", session)),
    readWithRetry(() => client.rpc("read_institution_prepositions", session))
  ]);
  for (const [source, result] of Object.entries({ lots, ministres: ministers, modèles: drafts, restrictions, salaires: salaries, prépositions: rules })) {
    if (result.error) throw readFailure(source, result.error);
  }
  const lists = lots.data as unknown as ContractList[];
  const signers = ministers.data as unknown as MinisterRegistry;
  const templates = drafts.data as unknown as DraftRegistry;
  if (!Array.isArray(lists) || lists.some(list => list.workspaceId !== workspaceId || !Array.isArray(list.members))
    || !Array.isArray(signers?.ministers) || !signers.ministers.some(m => m.id === signers.currentMinisterId)
    || !Array.isArray(templates?.drafts) || !templates.drafts.some(d => d.id === templates.currentDraftId)
    || !Array.isArray(restrictions.data?.rows) || !Array.isArray(salaries.data) || !Array.isArray(rules.data)) {
    throw new Error("Téléchargement incomplet des lots ou des référentiels. Réessayez l’export.");
  }
  return new Blob([
    sqliteTable("contract_lists", lists.map(list => ({
      id: list.id, workspace_id: list.workspaceId, duration_months: list.durationMonths, visa_number: list.visaNumber,
      sealed_at: list.sealedAt, version: list.version, created_at: list.createdAt, history: list.history,
      pending_nifs: list.pendingNifs ?? []
    }))),
    sqliteTable("contract_list_members", lists.flatMap(list =>
      list.members.map(member => ({ contract_id: member.id, list_id: list.id })))
      .sort((a, b) => a.contract_id.localeCompare(b.contract_id))),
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
  ]);
}

export async function exportSupabaseSql(user: AuthUser | null): Promise<Blob> {
  if (!user?.taskSessionToken || user.role !== "admin") throw new Error("Session administrateur requise. Reconnectez-vous.");
  if (!navigator.onLine || isSupabaseRestricted()) throw new Error("Connectez-vous à Internet pour exporter les données Supabase.");
  const { id, workspaceId, taskSessionToken } = user;
  function checkSession() {
    const current = loadStoredAuthSession();
    if (current?.id !== id || current.taskSessionToken !== taskSessionToken || current.workspaceId !== workspaceId
      || current.role !== "admin") throw new Error("La session a changé. Relancez l’export.");
  }

  checkSession();
  const start = await workspaceCursor(workspaceId);
  const readers = (Object.keys(workspaceTables) as WorkspaceTable[]).map(table => () => exportTable(table, workspaceId));
  readers.push(() => exportCatalogues(workspaceId, taskSessionToken));
  const tables: Blob[] = [];
  for (const read of readers) {
    checkSession();
    tables.push(await read());
  }

  // Older servers lack the change cursor. Compare the actual paginated export instead
  // of asking Postgres to aggregate the entire workspace into one JSON value.
  const changed = new Error("Les données ont changé pendant l’export. Relancez-le.");
  const end = start && await workspaceCursor(workspaceId);
  if (end && end !== start) throw changed;
  if (!end) {
    for (const [index, read] of readers.entries()) {
      checkSession();
      const before = tables[index];
      const after = await read();
      if (before.size !== after.size || await before.text() !== await after.text()) throw changed;
    }
  }
  checkSession();
  return new Blob([
    `-- Contribution SQLite backup (Supabase)\n-- Generated at ${new Date().toISOString()}\n`,
    "PRAGMA foreign_keys=OFF;\nBEGIN TRANSACTION;\n", ...tables, "COMMIT;\nPRAGMA foreign_keys=ON;\n"
  ], { type: "application/sql;charset=utf-8" });
}
