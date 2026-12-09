import "fake-indexeddb/auto";
import { beforeEach, expect, it, vi } from "vitest";
import { clear } from "idb-keyval";
import { readRecords, writeRecords, mergeRecord, mergeDatabaseRecord } from "./recordStore";
import type { LocalDb } from "./localDb";
import { openLocalValue, sealLocalValue } from "./deviceVault";

const empty = (): LocalDb => ({ applicants: [], contracts: [], dossiers: [], tags: [], contractTags: [],
  contractLists: [], cachedListWorkspaces: [], workspaces: [], printJobs: [], outbox: [], syncMetadata: {} });

async function rawDatabase() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("contribution_records_v1", 1);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

beforeEach(async () => {
  vi.restoreAllMocks();
  // Initialize the object store before the test-side connection is opened.
  await writeRecords(null, empty());
  const db = await rawDatabase();
  await new Promise<void>((resolve, reject) => {
    const transaction = db.transaction("records", "readwrite");
    transaction.objectStore("records").clear();
    transaction.oncomplete = () => resolve(); transaction.onerror = () => reject(transaction.error);
  });
  db.close();
  await clear();
});

it("preserves independent writes from two stale tabs, including their outboxes", async () => {
  const initial = empty();
  await writeRecords(null, initial);
  const first = structuredClone(initial), second = structuredClone(initial);
  first.workspaces.push({ id: "a", name: "Secret A", createdAt: "1", updatedAt: "1" });
  second.workspaces.push({ id: "b", name: "Secret B", createdAt: "1", updatedAt: "1" });
  first.outbox.push({ id: "a", workspaceId: "a", type: "contract.delete", payload: { id: "c1" }, createdAt: "1" });
  second.outbox.push({ id: "b", workspaceId: "b", type: "contract.delete", payload: { id: "c2" }, createdAt: "1" });
  await Promise.all([writeRecords(initial, first), writeRecords(initial, second)]);
  const restored = await readRecords();
  expect(restored?.workspaces.map(w => w.id)).toEqual(["a", "b"]);
  expect(restored?.outbox).toHaveLength(2);
  const db = await rawDatabase();
  const raw = await new Promise<unknown>(resolve => {
    const request = db.transaction("records").objectStore("records").get("workspaces:a");
    request.onsuccess = () => resolve(request.result);
  });
  expect(JSON.stringify(raw)).not.toContain("Secret A");
  expect(raw).toMatchObject({ value: { encrypted: 1 } });
  db.close();
});

it("rejects a conflicting tab without committing its associated outbox", async () => {
  const initial = empty();
  initial.workspaces.push({ id: "a", name: "Original", createdAt: "1", updatedAt: "1" });
  await writeRecords(null, initial);
  const first = structuredClone(initial), second = structuredClone(initial);
  first.workspaces[0].name = "First";
  second.workspaces[0].name = "Second";
  second.outbox.push({ id: "q", workspaceId: "a", type: "contract.delete", payload: { id: "c" }, createdAt: "1" });
  await writeRecords(initial, first);
  await expect(writeRecords(initial, second)).rejects.toThrow(/modifications concurrentes/);
  const restored = await readRecords();
  expect(restored?.workspaces[0].name).toBe("First");
  expect(restored?.outbox).toEqual([]);
});

it("aborts data and outbox together when storage rejects a write", async () => {
  const initial = empty();
  await writeRecords(null, initial);
  const next = structuredClone(initial);
  next.workspaces.push({ id: "a", name: "New", createdAt: "1", updatedAt: "1" });
  next.outbox.push({ id: "q", workspaceId: "a", type: "contract.delete", payload: {}, createdAt: "1" });
  const original = IDBObjectStore.prototype.put;
  vi.spyOn(IDBObjectStore.prototype, "put").mockImplementation(function(this: IDBObjectStore, value, key) {
    if (value?.key === "workspaces:a") throw new DOMException("Full", "QuotaExceededError");
    return original.call(this, value, key);
  });
  await expect(writeRecords(initial, next)).rejects.toThrow();
  expect((await readRecords())?.outbox).toEqual([]);
  expect((await readRecords())?.workspaces).toEqual([]);
});

it("migrates legacy salaries and queued base versions without losing amounts or audit history", async () => {
  const connection = await rawDatabase();
  const legacy = { id: "c", salaryNumber: 45000.25, salaryText: "ancien texte",
    auditHistory: { entries: [{ changes: [{ field: "salaryText", previousValue: "historique" }] }] } };
  const rows = [
    { key: "ready", value: true },
    { key: "contracts:c", value: await sealLocalValue(legacy) },
    { key: "outbox:q", value: await sealLocalValue({ id: "q", createdAt: "1", type: "contract.update",
      payload: { id: "c", salaryNumber: 50000, salaryText: "cinquante mille", baseContract: legacy } }) }
  ];
  await new Promise<void>((resolve, reject) => {
    const tx = connection.transaction("records", "readwrite");
    rows.forEach(row => tx.objectStore("records").put(row));
    tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error);
  });
  const migrated = await readRecords();
  expect(migrated?.contracts[0]).toMatchObject({ salaryNumber: 45000.25, auditHistory: legacy.auditHistory });
  expect(migrated?.contracts[0]).not.toHaveProperty("salaryText");
  expect(migrated?.outbox[0].payload).not.toHaveProperty("salaryText");
  expect(migrated?.outbox[0].payload.baseContract).not.toHaveProperty("salaryText");
  const raw = await new Promise<any>(resolve => {
    const request = connection.transaction("records").objectStore("records").get("contracts:c");
    request.onsuccess = () => resolve(request.result);
  });
  expect(await openLocalValue(raw.value)).not.toHaveProperty("salaryText");
  expect(await readRecords()).toEqual(migrated);
  connection.close();
});

it("keeps concurrent edits and deletions while compacting legacy rows on startup", async () => {
  const connection = await rawDatabase();
  const edit = { id: "edited", salaryNumber: 45000, salaryText: "ancienne valeur" };
  const removed = { ...edit, id: "removed" };
  const original = await sealLocalValue(edit);
  const other = await sealLocalValue(removed);
  const updated = await sealLocalValue({ ...edit, salaryNumber: 60000 });
  const seed = connection.transaction("records", "readwrite");
  const store = seed.objectStore("records");
  store.put({ key: "ready", value: true });
  store.put({ key: "contracts:edited", value: original });
  store.put({ key: "contracts:removed", value: other });
  await new Promise<void>((resolve, reject) => {
    seed.oncomplete = () => resolve();
    seed.onabort = () => reject(seed.error);
  });

  const getAll = IDBObjectStore.prototype.getAll;
  vi.spyOn(IDBObjectStore.prototype, "getAll").mockImplementationOnce(function (this: IDBObjectStore) {
    const request = getAll.call(this);
    request.onsuccess = () => {
      const concurrent = connection.transaction("records", "readwrite").objectStore("records");
      concurrent.put({ key: "contracts:edited", value: updated, revision: "newer" });
      concurrent.delete("contracts:removed");
    };
    return request;
  });
  const contracts = [{ id: "edited", salaryNumber: 60000 }];
  expect((await readRecords())?.contracts).toEqual(contracts);
  expect((await readRecords())?.contracts).toEqual(contracts);
  connection.close();
});

it("reads the encryption key once when restoring a populated database", async () => {
  const snapshot = empty();
  snapshot.workspaces = Array.from({ length: 100 }, (_, i) => ({
    id: String(i), name: "Test", createdAt: "1", updatedAt: "1"
  }));
  await writeRecords(null, snapshot);
  const reads = vi.spyOn(IDBObjectStore.prototype, "get");
  expect((await readRecords())?.workspaces).toHaveLength(100);
  expect(reads.mock.calls.filter(([key]) => key === "contribution-device-key-v1")).toHaveLength(1);
});

it("rejects an aborted readonly transaction so opening the vault can be retried", async () => {
  await writeRecords(null, empty());
  const getAll = IDBObjectStore.prototype.getAll;
  vi.spyOn(IDBObjectStore.prototype, "getAll").mockImplementationOnce(function (this: IDBObjectStore) {
    const request = getAll.call(this);
    request.onsuccess = () => this.transaction.abort();
    return request;
  });
  await expect(readRecords()).rejects.toThrow("Lecture du stockage local interrompue");
  expect((await readRecords())?.outbox).toEqual([]);
});


it("ignores object key order but preserves meaningful array order", () => {
  const base = { members: [{ id: "a", name: "A" }], version: 1 };
  const next = { members: [{ id: "a", name: "B" }], version: 2 };
  const current = { version: 1, members: [{ name: "A", id: "a" }] };
  expect(mergeRecord(base, next, current)).toEqual(next);
  expect(() => mergeRecord(["a", "b"], ["b", "a"], ["a", "c"]))
    .toThrow(/modifications concurrentes/);
});

it("converges dated edits from stale tabs in either persistence order", async () => {
  const initial = empty();
  initial.workspaces.push({ id: "dated", name: "Original", createdAt: "2026-01-01", updatedAt: "2026-01-01", modifiedAt: "2026-01-01" });
  await writeRecords(null, initial);
  const older = structuredClone(initial), newer = structuredClone(initial);
  Object.assign(older.workspaces[0], { name: "Older", modifiedAt: "2026-01-02" });
  Object.assign(newer.workspaces[0], { name: "Newest", modifiedAt: "2026-01-03" });
  older.outbox.push({ id: "old", workspaceId: "dated", type: "contract.update", payload: { id: "c" }, createdAt: "2026-01-02", modifiedAt: "2026-01-02" });
  newer.outbox.push({ id: "new", workspaceId: "dated", type: "contract.update", payload: { id: "c" }, createdAt: "2026-01-03", modifiedAt: "2026-01-03" });
  await writeRecords(initial, newer);
  await writeRecords(initial, older);
  expect((await readRecords())?.workspaces[0].name).toBe("Newest");
  expect((await readRecords())?.outbox).toHaveLength(2);
  expect(mergeRecord(initial.workspaces[0], newer.workspaces[0], older.workspaces[0])).toMatchObject({ name: "Newest" });
});

it.each([true, false])("keeps membership and audit entries in either persistence order: relation first %s", relationFirst => {
  const history = { version: 2, createdAt: '2026-01-01', createdBy: { name: 'Test' }, entries: [] };
  const base = { id: 'c', status: 'saisie', salaryNumber: 30000, modifiedAt: '2026-01-01', updatedAt: '2026-01-01', auditHistory: history };
  const membership = { ...base, status: 'liste', updatedAt: '2026-01-02', auditHistory: { ...history, entries: [{ id: 'membership' }] } };
  const edit = { ...base, salaryNumber: 40000, modifiedAt: '2026-01-03', updatedAt: '2026-01-03',
    auditHistory: { ...history, entries: [{ id: 'salary' }] } };
  const next = relationFirst ? edit : membership, current = relationFirst ? membership : edit;
  const merged = mergeDatabaseRecord('contracts:c', base, next, current) as typeof membership;
  expect(merged).toMatchObject({ status: 'liste', salaryNumber: 40000, modifiedAt: '2026-01-03', updatedAt: '2026-01-03' });
  expect(merged.auditHistory.entries.map(entry => entry.id).sort()).toEqual(['membership', 'salary']);
  expect(mergeDatabaseRecord('contracts:c', base, next, merged)).toEqual(merged);
});

it("merges independent tag additions and removals without restoring a removed tag", () => {
  const base = { id: 'c', tags: [{ id: 'removed' }], modifiedAt: '2026-01-01', updatedAt: '2026-01-01' };
  const removal = { ...base, tags: [], updatedAt: '2026-01-02' };
  const addition = { ...base, tags: [...base.tags, { id: 'added' }], updatedAt: '2026-01-03' };
  for (const [next, current] of [[removal, addition], [addition, removal]]) {
    expect(mergeDatabaseRecord('contracts:c', base, next, current)).toMatchObject({ tags: [{ id: 'added' }] });
  }
});

it.each([{ durationMonths: 6 }, { deletedAt: '2026-01-03' }, { status: 'final' }])(
  "does not partially commit a list after an incompatible concurrent contract edit: %j", async change => {
    const initial = empty();
    initial.contracts = [{ id: 'c', workspaceId: 'w', status: 'saisie', durationMonths: 12,
      modifiedAt: '2026-01-01', updatedAt: '2026-01-01' } as LocalDb['contracts'][number]];
    await writeRecords(null, initial);
    const other = structuredClone(initial);
    Object.assign(other.contracts[0], change, { modifiedAt: '2026-01-03' });
    await writeRecords(initial, other);
    const next = structuredClone(initial);
    Object.assign(next.contracts[0], { status: 'liste', updatedAt: '2026-01-02' });
    next.contractLists.push({ id: 'list', workspaceId: 'w', durationMonths: 12, visaNumber: null,
      sealedAt: null, version: 1, createdAt: '2026-01-02', history: [], members: [
        { id: 'c', firstName: 'Jean', lastName: 'Louis', nif: '', position: 'Agent', salaryNumber: 30000, durationMonths: 12 }
      ] });
    next.outbox.push({ id: 'q', workspaceId: 'w', type: 'list.operation', payload: {}, createdAt: '2026-01-02' });
    await expect(writeRecords(initial, next)).rejects.toThrow(/modifications concurrentes/);
    const stored = (await readRecords())!;
    expect(stored.contractLists).toEqual([]);
    expect(stored.outbox).toEqual([]);
    expect(stored.contracts[0]).toMatchObject(change);
  }
);

it("keeps concurrent sync status conservative without accepting genuine data conflicts", () => {
  const before = { lastSyncedAt: "1", remoteRevision: "1", lastError: null };
  const after = { lastSyncedAt: "2", remoteRevision: "2", lastError: null };
  const current = { lastSyncedAt: "3", remoteRevision: "3", lastError: "Pending action" };
  expect(mergeDatabaseRecord("syncMetadata:w", before, after, current)).toEqual(current);
  expect(mergeDatabaseRecord("syncMetadata:w", undefined, after, current)).toEqual(current);
  expect(mergeDatabaseRecord("syncMetadata:w", before, after, undefined)).toBeUndefined();
  expect(mergeDatabaseRecord("syncMetadata:w", before, { ...before, lastError: "Local error" },
    { ...before, lastSyncedAt: "3" })).toEqual({ ...before, lastSyncedAt: "3", lastError: "Local error" });
  for (const key of ["contracts:c", "applicants:a", "outbox:q", "contractLists:l"]) {
    expect(() => mergeDatabaseRecord(key, { value: "original" }, { value: "local" }, { value: "other" }))
      .toThrow(/modifications concurrentes/);
  }
});
