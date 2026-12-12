import { getSupabaseClient } from "./supabaseClient";
import type { Json } from "./database.types";

const tables = ["applicants", "contracts", "dossiers", "tags"] as const;
type Table = typeof tables[number];
type Patch = Record<Table, Map<string, Json>>;

export function isChangeCursor(cursor?: string | null): cursor is string {
  return Boolean(cursor && /^v2:[a-z0-9-]+:\d+$/.test(cursor));
}

/** Read the entire change set before advancing the local cursor, even across pages. */
export async function downloadChanges(workspaceId: string, cursor: string | null) {
  const patch: Patch = { applicants: new Map(), contracts: new Map(), dossiers: new Map(), tags: new Map() };
  const suggestions = new Set<string>();
  let lists = false;
  const invalid = () => new Error("Réponse de synchronisation incomplète.");
  for (;;) {
    const { data, error } = await getSupabaseClient().rpc("offline_workspace_changes", {
      p_workspace_id: workspaceId, p_cursor: cursor
    });
    if (error) {
      if (error.code === "PGRST202" || error.code === "42883") return null;
      throw error;
    }
    if (!data || typeof data !== "object" || Array.isArray(data)) return null;
    const next = data.cursor;
    if (typeof next !== "string" || !isChangeCursor(next)) throw invalid();
    if (data.reset === true) return { cursor: next, reset: true as const };
    if (!cursor || !Array.isArray(data.changes) || typeof data.more !== "boolean" ||
      next.split(":")[1] !== cursor.split(":")[1] || (data.more && !data.changes.length) ||
      BigInt(next.split(":")[2]) < BigInt(cursor.split(":")[2]) ||
      (next === cursor && data.changes.length)) throw invalid();
    for (const change of data.changes) {
      if (!Array.isArray(change) || change.length !== 3) throw invalid();
      const [entity, key, value] = change;
      if (typeof key !== "string" || typeof entity !== "string") throw invalid();
      if (entity === "lists") { lists = true; continue; }
      if (entity === "suggestions") { suggestions.add(key); continue; }
      if (!tables.includes(entity as Table)) throw invalid();
      const id = entity === "contracts" ? "id_contrat" : entity === "applicants" ? "nif" : "id";
      if (value !== null && (typeof value !== "object" || Array.isArray(value) ||
        value.workspace_id !== workspaceId || value[id] !== key)) throw invalid();
      patch[entity as Table].set(key, value);
    }
    if (!data.more) return { cursor: next, reset: false as const, patch, suggestions, lists };
    cursor = next;
  }
}

export function mergeChanges<T extends { id: string; workspaceId: string }>(
  workspaceId: string, local: T[], changes: Map<string, Json>, map: (value: Json) => T
) {
  const records = local.filter(item => item.workspaceId === workspaceId && !changes.has(item.id));
  for (const value of changes.values()) if (value !== null) records.push(map(value));
  return records;
}
