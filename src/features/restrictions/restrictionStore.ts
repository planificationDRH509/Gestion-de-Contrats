import { createStore, delMany, get, getMany, keys as storeKeys, set, setMany } from "idb-keyval";
import { openLocalValue, sealLocalValue, type SealedValue } from "../../data/local/deviceVault";
import { sqliteApiRequest } from "../../data/local/sqliteApiClient";
import { fetchAllPages } from "../../data/supabase/fetchAllPages";
import { getSupabaseClient } from "../../data/supabase/supabaseClient";
import { withBrowserLock } from "../../lib/browserLock";
import { createId } from "../../lib/uuid";
import { restrictionKey, type RestrictionEntry } from "./restrictionImport";

const remote = import.meta.env.VITE_DATA_PROVIDER === "supabase";
const scope = remote ? import.meta.env.VITE_SUPABASE_URL : "sqlite";
const store = createStore(`contribution-restrictions:${scope}`, "registry");
export const restrictionChangeKey = `restriction-change:${scope}`;

export function notifyRestrictionChange() {
  window.dispatchEvent(new Event(restrictionChangeKey));
  try { localStorage.setItem(restrictionChangeKey, createId()); } catch { /* IndexedDB already contains the update. */ }
}

async function pendingBatches(actorId: string) {
  const prefix = `pending:${actorId}:`;
  const keys = (await storeKeys<string>(store)).filter(key => key.startsWith(prefix));
  const values = await getMany<SealedValue>(keys, store);
  return Promise.all(keys.flatMap((key, index) => values[index] ? [openLocalValue<RestrictionEntry[]>(values[index]!)
    .then(rows => ({ key, rows }))] : []));
}

export async function readRestrictionCache(actorId: string) {
  const [snapshot, batches] = await Promise.all([get<SealedValue>("snapshot", store), pendingBatches(actorId)]);
  const confirmed = snapshot ? await openLocalValue<RestrictionEntry[]>(snapshot) : [];
  const unique = new Map(confirmed.map(row => [restrictionKey(row), row]));
  for (const batch of batches) for (const row of batch.rows) {
    const key = restrictionKey(row);
    if (!unique.has(key)) unique.set(key, row);
  }
  return { rows: [...unique.values()], downloaded: Boolean(snapshot), pending: batches.length };
}

export async function queueRestrictions(actorId: string, rows: RestrictionEntry[]) {
  await set(`pending:${actorId}:${createId()}`, await sealLocalValue(rows), store);
  notifyRestrictionChange();
}

async function getCount() {
  if (!remote) return sqliteApiRequest<number>("/restrictions?count");
  const { count, error } = await getSupabaseClient().from("restriction_entries").select("nif", { head: true, count: "exact" });
  if (error) throw error;
  return count;
}

async function download() {
  if (!remote) return sqliteApiRequest<RestrictionEntry[]>("/restrictions");
  return fetchAllPages<RestrictionEntry>(async (from, to) => {
    const { data, count, error } = await getSupabaseClient().from("restriction_entries")
      .select("nif,lastName:nom,firstName:prenom,category:categorie", { count: "exact" })
      .order("nif").order("category_key").range(from, to);
    if (error) throw error;
    return { items: data, total: count };
  });
}

async function upload(rows: RestrictionEntry[]) {
  if (!remote) return sqliteApiRequest<number>("/restrictions", { method: "POST", body: { rows } });
  const { error } = await getSupabaseClient().from("restriction_entries").upsert(rows.map(row => ({
    nif: row.nif, nom: row.lastName, prenom: row.firstName, categorie: row.category
  })), { onConflict: "nif,category_key", ignoreDuplicates: true });
  if (error) throw error;
}

export async function synchronizeRestrictions(actorId: string) {
  return withBrowserLock(restrictionChangeKey, async () => {
    const actor = () => JSON.parse(localStorage.getItem("contribution_auth") ?? "null");
    if (!navigator.onLine || actor()?.id !== actorId) return;
    const batches = await pendingBatches(actorId);
    const uploaded: typeof batches = [];
    let uploadError: unknown;
    for (const batch of batches) {
      if (actor()?.id !== actorId) return;
      try {
        await upload(batch.rows);
        uploaded.push(batch);
      } catch (error) {
        uploadError = error;
        break;
      }
    }
    // Entries are append-only. A matching count means the cached list is current.
    const cachedCount = await get<number>("count", store);
    if (!uploaded.length && cachedCount === await getCount()) {
      if (uploadError) throw uploadError;
      return;
    }
    const rows = await download();
    if (actor()?.id !== actorId) return;
    const keys = new Set(rows.map(restrictionKey));
    if (rows.length < (cachedCount ?? 0) || keys.size !== rows.length || uploaded.some(batch => batch.rows.some(row => !keys.has(restrictionKey(row))))) {
      throw new Error("Téléchargement incomplet de la liste de restriction.");
    }
    await setMany([["snapshot", await sealLocalValue(rows)], ["count", rows.length]], store);
    await delMany(uploaded.map(batch => batch.key), store);
    notifyRestrictionChange();
    if (uploadError) throw uploadError;
  });
}
