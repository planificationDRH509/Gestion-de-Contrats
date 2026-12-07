import { createStore, del, get, getMany, keys as storeKeys, promisifyRequest } from "idb-keyval";
import { openLocalValue, sealLocalValue, type SealedValue } from "../../data/local/deviceVault";
import { sqliteApiRequest } from "../../data/local/sqliteApiClient";
import { getSupabaseClient } from "../../data/supabase/supabaseClient";
import { withBrowserLock } from "../../lib/browserLock";
import { createId } from "../../lib/uuid";
import { restrictionKey, restrictionPatchError, type RestrictionEntry, type RestrictionPatch } from "./restrictionImport";

const remote = import.meta.env.VITE_DATA_PROVIDER === "supabase";
const scope = remote ? import.meta.env.VITE_SUPABASE_URL : "sqlite";
const store = createStore(`contribution-restrictions:${scope}`, "registry");
export const restrictionChangeKey = `restriction-change:${scope}`;
type Change = { kind: "import"; items: RestrictionEntry[] } | { kind: "change"; items: RestrictionPatch[] };
type Outcome = "ok" | "conflict" | "denied";
type Snapshot = { revision: string | null; rows?: RestrictionEntry[] };

export function notifyRestrictionChange() {
  window.dispatchEvent(new Event(restrictionChangeKey));
  try { localStorage.setItem(restrictionChangeKey, createId()); } catch { /* IndexedDB already contains the update. */ }
}

async function pendingBatches(actorId: string) {
  const keys = (await storeKeys<string>(store)).filter(key => key.startsWith(`pending:${actorId}:`) || key.startsWith(`queued:${actorId}:`));
  const values = await getMany<SealedValue>(keys, store);
  return Promise.all(keys.flatMap((key, index) => values[index] ? [openLocalValue<Change | RestrictionEntry[]>(values[index]!)
    .then(value => ({ key, id: key.split(":").pop()!, change: Array.isArray(value) ? { kind: "import" as const, items: value } : value }))] : []));
}

export async function readRestrictionCache(actorId: string) {
  const [snapshot, batches, notice] = await Promise.all([get<SealedValue>("snapshot", store), pendingBatches(actorId), get<string>(`notice:${actorId}`, store)]);
  const confirmed = snapshot ? await openLocalValue<RestrictionEntry[]>(snapshot) : [];
  const entries = new Map(confirmed.map(row => [restrictionKey(row), row]));
  for (const { change } of batches) {
    if (change.kind === "import") {
      for (const row of change.items) if (!entries.has(restrictionKey(row))) entries.set(restrictionKey(row), row);
    } else if (!restrictionPatchError(entries, change.items)) {
      for (const { before } of change.items) entries.delete(restrictionKey(before));
      for (const { after } of change.items) if (after) entries.set(restrictionKey(after), after);
    }
  }
  return { rows: [...entries.values()], downloaded: Boolean(snapshot), pending: batches.length, notice };
}

export async function dismissRestrictionNotice(actorId: string) {
  await del(`notice:${actorId}`, store);
  notifyRestrictionChange();
}

async function enqueue(actorId: string, change: Change) {
  const value = await sealLocalValue(change);
  const id = createId();
  await store("readwrite", db => {
    const request = db.get("sequence");
    request.onsuccess = () => {
      const sequence = Number(request.result ?? 0) + 1;
      db.put(sequence, "sequence");
      db.put(value, `queued:${actorId}:${String(sequence).padStart(16, "0")}:${id}`);
    };
    return promisifyRequest(db.transaction);
  });
  notifyRestrictionChange();
}

export function queueRestrictions(actorId: string, rows: RestrictionEntry[]) {
  return enqueue(actorId, { kind: "import", items: rows });
}

export function queueRestrictionChanges(actorId: string, items: RestrictionPatch[]) {
  return enqueue(actorId, { kind: "change", items });
}

async function download(revision: string | null): Promise<Snapshot> {
  if (!remote) return { revision: null, rows: await sqliteApiRequest<RestrictionEntry[]>("/restrictions") };
  const { data, error } = await getSupabaseClient().rpc("read_restriction_snapshot", { p_revision: revision });
  if (error) throw error;
  if (!data || typeof data.revision !== "string" || (data.revision !== revision && !Array.isArray(data.rows))) {
    throw new Error("Téléchargement incomplet de la liste de restriction.");
  }
  return data;
}

async function upload(id: string, change: Change): Promise<Outcome> {
  if (!remote) return sqliteApiRequest<Outcome>("/restrictions", { method: "POST", body: { id, ...change } });
  const { data, error } = await getSupabaseClient().rpc("apply_restriction_change", { p_id: id, p_kind: change.kind, p_items: change.items });
  if (error) throw error;
  if (data !== "ok" && data !== "conflict" && data !== "denied") throw new Error("Réponse de synchronisation invalide.");
  return data;
}

export async function synchronizeRestrictions(actorId: string) {
  return withBrowserLock(restrictionChangeKey, async () => {
    const active = () => JSON.parse(localStorage.getItem("contribution_auth") ?? "null")?.id === actorId;
    if (!navigator.onLine || !active()) return;
    const batches = await pendingBatches(actorId);
    const processed: string[] = [];
    const notices = new Set<string>();
    let uploadError: unknown;
    for (const batch of batches) {
      if (!active()) return;
      try {
        const outcome = await upload(batch.id, batch.change);
        if (outcome === "conflict") notices.add("Une action a été annulée. Une entrée a changé ou la catégorie existe déjà pour ce NIF.");
        if (outcome === "denied") notices.add("Une action a été annulée car votre compte ne dispose plus des droits nécessaires.");
        processed.push(batch.key);
      } catch (error) { uploadError = error; break; }
    }
    const revision = await get<string>("revision", store) ?? null;
    const snapshot = await download(revision);
    const sealed = snapshot.rows ? await sealLocalValue(snapshot.rows) : undefined;
    if (!active()) return;
    if (sealed || processed.length) {
      await store("readwrite", db => {
        if (sealed) {
          db.put(sealed, "snapshot");
          db.put(snapshot.revision, "revision");
          db.put(snapshot.rows!.length, "count");
        }
        for (const key of processed) db.delete(key);
        if (notices.size) db.put([...notices].join(" "), `notice:${actorId}`);
        return promisifyRequest(db.transaction);
      });
      notifyRestrictionChange();
    }
    if (uploadError) throw uploadError;
  });
}
