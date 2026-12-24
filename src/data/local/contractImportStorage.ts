import { createStore, get, promisifyRequest, type UseStore } from "idb-keyval";
import { openLocalValue, openLocalValues, sealLocalValues, type SealedValue } from "./deviceVault";
import { withBrowserLock } from "../../lib/browserLock";

// Separate from the query cache: invalidating that cache must never erase a resume journal.
let openedStore: UseStore | undefined;
export const contractImportStore: UseStore = (mode, callback) => (openedStore ??= createStore("contribution-contract-imports-v1", "records"))(mode, callback);
const prefixes = ["contract_import_draft:", "contract_import_batch:", "contract_import_request:", "contract_import_dossier:", "contract_import_mapping:"];
export const importRowKey = (key: string, id: string) => `${key}:row:${encodeURIComponent(id)}`;
export const importDraftIdentityKey = (key: string) => `${key}:identity`;
export type ImportRecord = { key: string; value: unknown };

export class ImportStorageError extends Error {
  constructor(readonly original: unknown) {
    const quota = original instanceof DOMException && original.name === "QuotaExceededError";
    super(quota
      ? "Import interrompu : l’espace de stockage du navigateur est insuffisant. Les informations de reprise ont été conservées."
      : "Import interrompu : impossible d’accéder à la sauvegarde locale. Les informations de reprise ont été conservées. Réessayez.");
    this.name = "ImportStorageError";
  }
}

export class ImportStorageConflictError extends ImportStorageError {
  constructor() {
    super(new Error("Modification concurrente du brouillon."));
    this.message = "Import interrompu : la sauvegarde a été modifiée dans un autre onglet. Rouvrez le brouillon avant de reprendre.";
  }
}

async function read<T>(key: string): Promise<T | undefined> {
  const value = await get<SealedValue>(key, contractImportStore);
  return value === undefined ? undefined : openLocalValue<T>(value);
}
async function readMany<T>(keys: string[]): Promise<(T | undefined)[]> {
  const values = await contractImportStore("readonly", store =>
    Promise.all(keys.map(key => promisifyRequest<SealedValue | undefined>(store.get(key)))));
  return openLocalValues<T | undefined>(values);
}
async function listKeys(prefix: string): Promise<string[]> {
  const range = IDBKeyRange.bound(prefix, `${prefix}\uffff`);
  const keys = await contractImportStore("readonly", store => promisifyRequest(store.getAllKeys(range)));
  return keys.map(String);
}
async function list<T>(prefix: string): Promise<{ key: string; value: T }[]> {
  const range = IDBKeyRange.bound(prefix, `${prefix}\uffff`);
  const [names, sealed] = await contractImportStore("readonly", store => Promise.all([
    promisifyRequest<IDBValidKey[]>(store.getAllKeys(range)), promisifyRequest<SealedValue[]>(store.getAll(range))
  ]));
  const values = await openLocalValues<T>(sealed);
  return names.map((key, index) => ({ key: String(key), value: values[index] }));
}
const revisionKey = "revision";
async function write(records: ImportRecord[], removed: string[], revision: number) {
  const values = records.length ? await sealLocalValues(records.map(record => record.value)) : [];
  let failure: unknown;
  await contractImportStore("readwrite", store => {
    const completed = promisifyRequest(store.transaction);
    const request = store.get(revisionKey);
    request.onsuccess = () => {
      try {
        // Also protects browsers without navigator.locks from lost cross-tab writes.
        if ((request.result ?? 0) !== revision) throw new ImportStorageConflictError();
        for (const key of removed) store.delete(key);
        records.forEach(({ key }, index) => store.put(values[index], key));
        store.put(revision + 1, revisionKey);
      } catch (error) {
        failure = error;
        store.transaction.abort();
      }
    };
    return completed.catch(error => { throw failure ?? error; });
  });
}

export type ImportStorage = { read: typeof read; readMany: typeof readMany; list: typeof list; listKeys: typeof listKeys; write: (records: ImportRecord[], removed?: string[]) => Promise<void> };

/** One legacy item is migrated atomically, read back and verified before removing its source. */
async function migrate(storage: ImportStorage) {
  for (const key of Object.keys(localStorage).filter(key => prefixes.some(prefix => key.startsWith(prefix)))) {
    const raw = localStorage.getItem(key);
    if (raw === null) continue;
    let value;
    try { value = key.startsWith("contract_import_dossier:") ? raw : JSON.parse(raw); }
    catch (error) {
      // A column preference is optional. Unreadable drafts/journals must instead
      // stop the import and stay intact; silently replacing them could lose work.
      if (key.startsWith("contract_import_mapping:")) continue;
      throw error;
    }
    let records: ImportRecord[] = [{ key, value }];
    if (key.startsWith("contract_import_batch:")) {
      if (!Array.isArray(value.entries)) throw new Error("Historique d’import illisible.");
      const { entries, ...metadata } = value;
      records = [{ key, value: { ...metadata, recordType: "batch", nextSequence: entries.length } }, ...entries.map((entry: { rowId?: string; after?: { id: string } }, index: number) => {
        const rowId = entry.rowId ?? entry.after?.id ?? String(index);
        return { key: importRowKey(key, rowId), value: { ...entry, rowId, sequence: index } };
      })];
    } else if (key.startsWith("contract_import_draft:")) {
      if (!Array.isArray(value.editableRows)) throw new Error("Brouillon d’import illisible.");
      const { editableRows, ...metadata } = value;
      records = [{ key, value: { ...metadata, rowIds: editableRows.map((row: { id: string }) => row.id), recordType: "draft" } },
        ...editableRows.map((row: { id: string }) => ({ key: importRowKey(key, row.id), value: row })),
        { key: importDraftIdentityKey(key), value: { batchId: metadata.batchId } }];
    }
    // The source may remain after a crash between commit and removal. Never replace
    // records that have since advanced in IndexedDB with those stale legacy copies.
    const existing = await read(key);
    if (existing === undefined) await storage.write(records);
    const verified = new Map((await list<unknown>(key)).map(item => [item.key, item.value]));
    for (const record of records) {
      const restored = verified.get(record.key);
      if (restored === undefined || (existing === undefined && JSON.stringify(restored) !== JSON.stringify(record.value))) throw new Error("Migration d’import non vérifiée.");
    }
    if (localStorage.getItem(key) === raw) localStorage.removeItem(key);
  }
}

/** All reads and read/modify/write operations share the same lock across tabs. */
export async function withImportStorage<T>(operation: (store: ImportStorage) => Promise<T>): Promise<T> {
  return withBrowserLock("contract-import-storage", async () => {
    try {
      let revision = await get<number>(revisionKey, contractImportStore) ?? 0;
      const storage: ImportStorage = { read, readMany, list, listKeys, write: async (records, removed = []) => {
        await write(records, removed, revision);
        revision++;
        window.dispatchEvent(new Event("contribution-backup-changed"));
      } };
      await migrate(storage);
      return await operation(storage);
    } catch (error) {
      if (error instanceof ImportStorageError) throw error;
      throw new ImportStorageError(error);
    }
  });
}

export async function hasImportRequest(workspaceId: string, id: string) {
  return withImportStorage(async store => (await store.read(`contract_import_request:${workspaceId}:${id}`)) !== undefined);
}

export function importStorageFailure(error: unknown): ImportStorageError | undefined {
  if (error instanceof ImportStorageError) return error;
  if (error instanceof DOMException && ["QuotaExceededError", "UnknownError", "AbortError", "InvalidStateError"].includes(error.name)) return new ImportStorageError(error);
  return undefined;
}
