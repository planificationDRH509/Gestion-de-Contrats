import "../../test/importStorage";
import { beforeEach, expect, it, vi } from "vitest";
import { cacheMinisters } from "../../features/settings/ministersCache";
import { LEGACY_MINISTER } from "../../lib/ministers";
import { cacheDrafts } from "../../features/settings/draftsCache";
import { LEGACY_DRAFT } from "../../lib/drafts";
import { loadImportBatch, undoContractImport } from "../../features/contracts/contractImportBatch";
import { confirmImportReceipt, loadImportRequests, runContractImport, type ImportRunInput } from "../../features/contracts/contractImportRun";
import { importRowKey } from "../local/contractImportStorage";
import { cacheContractLists, readCachedContractLists } from "../local/localListRepository";
import { buildImportEditableRows, inferImportMapping, parsePastedContractTable } from "../../features/contracts/contractImport";
import { importDraftKey, loadContractImportDraft, saveContractImportDraft, saveContractImportRows } from "../../features/contracts/contractImportDraft";
import { getPendingOutbox, replaceWorkspaceCache, setWorkspaceSyncMetadata, upsertApplicantOffline } from "../local/offlineStore";
import { flushLocalDbWrites, loadDb, refreshLocalDb } from "../local/localDb";
import { createSupabaseProvider, recoverSupabaseWorkspace, syncSupabaseOutbox, syncSupabaseWorkspace } from "./supabaseProvider";

const mock = vi.hoisted(() => ({ from: vi.fn(), rpc: vi.fn() }));
vi.mock("./supabaseClient", () => ({ getSupabaseClient: () => mock }));
const workspaceId = "w", userId = "user", batchId = "batch";
const stamp = "2026-12-01T00:00:00.000Z";
const provider = createSupabaseProvider();
const online = (value: boolean) => Object.defineProperty(navigator, "onLine", { configurable: true, value });
const input = (n: number): ImportRunInput => ({
  workspaceId, userId, batchId, responsibleUserId: userId, fiscalYear: "2026-2027", dossierId: "folder",
  rows: Array.from({ length: n }, (_, i) => ({
    contractId: "c" + i, nif: "200-000-" + String(i).padStart(3, "0") + "-0", ninu: null,
    gender: "Homme", firstName: "Jean", lastName: "Louis", address: "Test", phone: null, position: "Agent",
    assignment: "Test", durationMonths: 6, salaryNumber: 30000, salaryText: "", commentaire: null
  })),
  onRowResult: async result => { if (result.contract) await confirmImportReceipt(workspaceId, result.contractId); }
});
function ack(rows: any[]) {
  return { error: null, data: rows.map(row => ({ ...row,
    applicant: { ...row.applicant, created_at: stamp }, contract: { ...row.contract, created_at: stamp }
  })) };
}
beforeEach(async () => {
  localStorage.clear();
  mock.from.mockReset().mockImplementation(() => { throw new Error("Unexpected HTTP call"); });
  mock.rpc.mockReset();
  online(false);
  localStorage.setItem("contribution_auth", JSON.stringify({ workspaceId, id: userId, taskSessionToken: "fixture" }));
  cacheDrafts({ drafts: [LEGACY_DRAFT], currentDraftId: LEGACY_DRAFT.id });
  cacheMinisters({ ministers: [LEGACY_MINISTER], currentMinisterId: LEGACY_MINISTER.id });
  setWorkspaceSyncMetadata(workspaceId, { snapshotVersion: 1, lastFullSyncedAt: stamp, lastTrashSyncedAt: stamp, remoteRevision: "v2:abc:1" });
  await flushLocalDbWrites();
});

it("checks the local fiscal year first, commits 200 locally and uploads ordered groups of 50 on reconnect", async () => {
  const data = input(202);
  const previous = { ...data.rows[0], id: "old", workspaceId, applicantId: data.rows[0].nif, status: "saisie" as const,
    annee_fiscale: data.fiscalYear, createdAt: stamp, updatedAt: stamp };
  replaceWorkspaceCache(workspaceId, { contracts: [previous], applicants: [], dossiers: [], tags: [] });
  await flushLocalDbWrites();
  const queued = vi.fn();
  window.addEventListener("contribution-offline-sync", queued);
  const result = await runContractImport(provider, data);
  window.removeEventListener("contribution-offline-sync", queued);
  expect(result.skipped.map(row => row.contractId)).toEqual(["c0"]);
  expect(result.contracts).toHaveLength(201);
  expect(queued).toHaveBeenCalledTimes(2);
  await refreshLocalDb();
  expect(getPendingOutbox()).toHaveLength(402);
  expect((await loadImportBatch(workspaceId, userId, batchId))?.entries.map(row => row.after?.id))
    .toEqual(data.rows.slice(1).map(row => row.contractId));
  expect(mock.from).not.toHaveBeenCalled();
  expect(mock.rpc).not.toHaveBeenCalled();
  online(true);
  mock.rpc.mockImplementation(async (_, body) => ack(body.p_rows));
  await syncSupabaseOutbox();
  expect(mock.rpc.mock.calls.map(([name, body]) => [name, body.p_rows.length])).toEqual([
    ["sync_import_creations", 50], ["sync_import_creations", 50],
    ["sync_import_creations", 50], ["sync_import_creations", 50], ["sync_import_creations", 1]
  ]);
  await refreshLocalDb();
  expect(getPendingOutbox()).toEqual([]);
  expect(loadDb().contracts.filter(c => c.workspaceId === workspaceId)).toHaveLength(202);
});

it("narrows a rejected group without losing IDs or duplicating the journal", async () => {
  const data = input(65);
  const fixture = createSupabaseProvider();
  const save = vi.fn(fixture.contracts.importCreations!).mockResolvedValueOnce(null);
  fixture.contracts.importCreations = save;
  const result = await runContractImport(fixture, data);
  expect(save.mock.calls.map(([group]) => group.length)).toEqual([65, 50, 15]);
  expect(result.contracts.map(row => row.id)).toEqual(data.rows.map(row => row.contractId));
  expect((await loadImportBatch(workspaceId, userId, batchId))?.entries.map(row => row.after?.id))
    .toEqual(data.rows.map(row => row.contractId));
  expect((await loadImportRequests(workspaceId)).size).toBe(0);
  expect(getPendingOutbox()).toHaveLength(130);
});

it("recovers every saved ID after a receipt failure and preserves the complete undo history", async () => {
  const data = input(3);
  const clipboardText = "NIF\tNom\tPrénom\tSexe\tSalaire\tPoste\tAffectation\tDurée\n" +
    data.rows.map(row => row.nif + "\tLouis\tJean\tHomme\t30000\tAgent\tTest\t6").join("\n");
  const table = parsePastedContractTable(clipboardText);
  const mapping = inferImportMapping(table.headers);
  const editableRows = buildImportEditableRows(table, mapping).map((row, i) => ({ ...row, contractId: "c" + i }));
  const revision = await saveContractImportDraft(workspaceId, userId, { clipboardText, mapping, editableRows,
    selectedRowIds: editableRows.map(row => row.id), bulkField: "assignment", bulkValue: "", selectedDossierId: "folder",
    responsibleUserId: userId, batchId });
  const put = IDBObjectStore.prototype.put;
  const fail = vi.spyOn(IDBObjectStore.prototype, "put").mockImplementation(function(this: IDBObjectStore, value, key) {
    if (key === importRowKey(importDraftKey(workspaceId, userId), editableRows[1].id)) {
      throw new DOMException("quota", "QuotaExceededError");
    }
    return put.call(this, value, key);
  });
  const first = await runContractImport(provider, { ...data, onGroupResult: rows =>
    saveContractImportRows(workspaceId, userId, batchId, rows.map(({ contractId }, i) => ({
      row: { ...editableRows[i], importedContractId: contractId }, confirmContractId: contractId
    })), { revision }) });
  expect(first.interrupted).toContain("insuffisant");
  fail.mockRestore();
  const draft = await loadContractImportDraft(workspaceId, userId);
  expect(draft?.editableRows.every(row => !row.importedContractId)).toBe(true);
  await refreshLocalDb();
  expect((await loadImportRequests(workspaceId)).size).toBe(3);
  const retry = await runContractImport(provider, data);
  expect(retry.contracts.map(c => c.id)).toEqual(["c0", "c1", "c2"]);
  expect(getPendingOutbox()).toHaveLength(6);
  expect((await loadImportRequests(workspaceId)).size).toBe(0);
  expect((await undoContractImport(provider, workspaceId, userId, batchId)).errors).toEqual([]);
  expect(loadDb().contracts.filter(c => c.workspaceId === workspaceId && !c.deletedAt)).toEqual([]);
});

it.each([{ message: "Failed to fetch" }, { status: 402, code: "exceed_egress_quota" }])(
  "only retries unconfirmed import pairs with the same IDs after an interruption: %j", async error => {
  await runContractImport(provider, input(4));
  online(true);
  mock.rpc.mockImplementationOnce(async (_, body) => ack(body.p_rows.slice(0, 2)))
    .mockResolvedValueOnce({ error })
    .mockImplementationOnce(async (_, body) => ack(body.p_rows));
  await expect(syncSupabaseOutbox()).rejects.toThrow();
  await refreshLocalDb();
  expect(getPendingOutbox().map(op => op.payload.importContractId ?? op.payload.id)).toEqual(["c2","c2","c3","c3"]);
  expect(getPendingOutbox().every(op => !op.lastError)).toBe(true);
  await syncSupabaseOutbox();
  expect(mock.rpc.mock.calls[2][1]).toEqual(mock.rpc.mock.calls[1][1]);
  expect(getPendingOutbox()).toEqual([]);
});

it("retains replacements made while a batch is in flight", async () => {
  const data = input(2);
  online(true);
  await runContractImport(provider, data);
  expect(mock.rpc).not.toHaveBeenCalled();
  expect(mock.from).not.toHaveBeenCalled();
  mock.rpc.mockImplementationOnce(async (_, body) => {
    upsertApplicantOffline({ ...data.rows[0], workspaceId, firstName: "Nouvelle" });
    return ack(body.p_rows);
  });
  await syncSupabaseOutbox();
  await refreshLocalDb();
  expect(getPendingOutbox().map(item => item.type)).toEqual(["applicant.upsert", "contract.create"]);
  expect(loadDb().contracts.find(c => c.id === "c0")?.firstName).toBe("Nouvelle");
});

it("rejects mismatched acknowledgements without losing either operation", async () => {
  await runContractImport(provider, input(2));
  online(true);
  mock.rpc.mockImplementationOnce(async (_, body) => ack([...body.p_rows].reverse()));
  await expect(syncSupabaseOutbox()).rejects.toThrow(/incorrecte/);
  expect(getPendingOutbox()).toHaveLength(4);
});

it("falls back once per sync on an older server, preserving contract IDs and fiscal checks", async () => {
  const data = input(2);
  await runContractImport(provider, data);
  online(true);
  mock.rpc.mockResolvedValue({ error: { code: "PGRST202" } });
  const inserted: string[] = [];
  const checked: string[] = [];
  mock.from.mockImplementation((table: string) => {
    let rows: any[] = [];
    const query = {
      select: () => query, in: () => query, is: () => query,
      eq: (key: string, value: string) => {
        if (table === "contrat" && key === "nif") checked.push(value);
        return query;
      },
      insert: (payload: any) => {
        rows = (Array.isArray(payload) ? payload : [payload]).map(row => ({ ...row, created_at: stamp }));
        if (table === "contrat") inserted.push(rows[0].id_contrat);
        return query;
      },
      maybeSingle: async () => ({ data: rows[0] ?? null, error: null }),
      single: async () => ({ data: rows[0], error: null }),
      then: (resolve: (result: unknown) => void) => resolve({ data: rows, error: null })
    };
    return query;
  });
  await syncSupabaseOutbox();
  expect(mock.rpc).toHaveBeenCalledTimes(1);
  expect(checked).toEqual(data.rows.flatMap(row => [row.nif, row.nif]));
  expect(inserted).toEqual(["c0", "c1"]);
  expect(getPendingOutbox()).toEqual([]);
});

it("keeps a denied group pending without bypassing access checks or blaming a row", async () => {
  await runContractImport(provider, input(2));
  online(true);
  mock.rpc.mockResolvedValueOnce({ error: { code: "42501", message: "Session ou accès invalide" } });
  await expect(syncSupabaseOutbox()).rejects.toThrow();
  await refreshLocalDb();
  expect(mock.from).not.toHaveBeenCalled();
  expect(loadDb().syncMetadata[workspaceId].lastError).toContain("accès invalide");
  expect(getPendingOutbox()).toHaveLength(4);
  expect(getPendingOutbox().every(op => !op.lastError)).toBe(true);
  mock.rpc.mockImplementationOnce(async (_, body) => ack(body.p_rows));
  await syncSupabaseOutbox();
  expect(getPendingOutbox()).toEqual([]);
  expect(loadDb().syncMetadata[workspaceId].lastError).toBeNull();
});

const changed = (cursor: string, changes: unknown[], more = false) => ({ error: null, data: { cursor, more, changes } });
const person = { workspace_id: workspaceId, nif: "id1", prenom: "Jean", nom: "LOUIS", created_at: stamp };
const deal = { id_contrat: "c", workspace_id: workspaceId, nif: person.nif, identification: person, titre: "Agent",
  salaire_en_chiffre: 123, duree_contrat: 6, created_at: stamp, status: "saisie", annee_fiscale: "2026-2027" };
it("checks an idle cursor without rewriting recently saved records", async () => {
  online(true);
  const recent = new Date(Date.now() - 5_000).toISOString();
  setWorkspaceSyncMetadata(workspaceId, { lastSyncedAt: recent });
  await flushLocalDbWrites();
  mock.rpc.mockResolvedValueOnce(changed("v2:abc:1", []));
  const writes = vi.spyOn(IDBObjectStore.prototype, "put");
  try {
    await expect(syncSupabaseWorkspace(workspaceId, { verify: true })).resolves.toBe(false);
    expect(mock.rpc).toHaveBeenCalledTimes(1);
    expect(loadDb().syncMetadata[workspaceId].lastSyncedAt).toBe(recent);
    expect(writes).not.toHaveBeenCalled();
  } finally { writes.mockRestore(); }
});

it("shares a completed recovery across concurrent tabs without applying a delta twice", async () => {
  online(true);
  mock.rpc.mockResolvedValueOnce(changed("v2:abc:2", [["contracts", "c", deal]]));
  await Promise.all([recoverSupabaseWorkspace(workspaceId), recoverSupabaseWorkspace(workspaceId)]);
  await refreshLocalDb();
  expect(mock.rpc).toHaveBeenCalledTimes(1);
  expect(loadDb().contracts.filter(c => c.id === "c")).toHaveLength(1);
  expect(loadDb().syncMetadata[workspaceId]).toMatchObject({ remoteRevision: "v2:abc:2", lastError: null });
});

it("forces a fresh check without downloading all contracts, even when clicked again", async () => {
  online(true);
  const recent = new Date().toISOString();
  setWorkspaceSyncMetadata(workspaceId, { lastCheckedAt: recent });
  await flushLocalDbWrites();
  await expect(syncSupabaseWorkspace(workspaceId)).resolves.toBe(false);
  expect(mock.rpc).not.toHaveBeenCalled();
  mock.rpc.mockResolvedValueOnce(changed("v2:abc:2", [["contracts", "c", deal]]))
    .mockResolvedValueOnce(changed("v2:abc:2", []));
  await expect(syncSupabaseWorkspace(workspaceId, { force: true })).resolves.toBe(true);
  expect(loadDb().contracts.find(c => c.id === "c")?.firstName).toBe("Jean");
  await expect(syncSupabaseWorkspace(workspaceId, { force: true })).resolves.toBe(false);
  expect(mock.rpc.mock.calls.map(([, args]) => args.p_cursor)).toEqual(["v2:abc:1", "v2:abc:2"]);
  expect(mock.from).not.toHaveBeenCalled();
  expect(loadDb().syncMetadata[workspaceId].lastFullSyncedAt).toBe(stamp);
});

it.each([{ message: "Failed to fetch" }, { status: 402, message: "exceed_egress_quota" }])(
  "applies paginated changes only after the last page and handles trash and deletion after %j", async error => {
  online(true);
  const page1 = changed("v2:abc:2", [["applicants","id1",person]],true);
  mock.rpc.mockResolvedValueOnce(page1).mockResolvedValueOnce({ error });
  await expect(syncSupabaseWorkspace(workspaceId, { verify: true })).rejects.toBeTruthy();
  expect(loadDb().syncMetadata[workspaceId].remoteRevision).toBe("v2:abc:1");
  expect(loadDb().applicants.some(a => a.id === "id1")).toBe(false);
  mock.rpc.mockResolvedValueOnce(page1).mockResolvedValueOnce(changed("v2:abc:3", [["contracts","c",deal]]));
  await expect(syncSupabaseWorkspace(workspaceId, { verify: true })).resolves.toBe(true);
  await refreshLocalDb();
  expect(loadDb().syncMetadata[workspaceId].remoteRevision).toBe("v2:abc:3");
  expect(loadDb().contracts.find(c => c.id === "c")?.firstName).toBe("Jean");
  mock.rpc.mockResolvedValueOnce(changed("v2:abc:4", [["contracts","c",{ ...deal, deleted_at: stamp }]]));
  await syncSupabaseWorkspace(workspaceId, { verify: true });
  expect(loadDb().contracts.find(c => c.id === "c")?.deletedAt).toBe(stamp);
  mock.rpc.mockResolvedValueOnce(changed("v2:abc:5", [["contracts","c",null],["applicants","id1",null]]));
  await syncSupabaseWorkspace(workspaceId, { verify: true });
  expect(loadDb().contracts.some(c => c.id === "c")).toBe(false);
  expect(loadDb().applicants.some(a => a.id === "id1")).toBe(false);
  mock.rpc.mockResolvedValueOnce(changed("v2:abc:5", []));
  await expect(syncSupabaseWorkspace(workspaceId, { verify: true })).resolves.toBe(false);
  expect(mock.from).not.toHaveBeenCalled();
});

it("refreshes embedded lot members when a related identity or contract changes", async () => {
  const member = { id: deal.id_contrat, firstName: "Jean", lastName: "LOUIS", nif: person.nif, position: "Agent",
    salaryNumber: 123, durationMonths: 6 };
  const lot = { id: "lot", workspaceId, durationMonths: 6, visaNumber: null, sealedAt: null, version: 1,
    createdAt: stamp, members: [member], history: [] };
  cacheContractLists(workspaceId, [lot]);
  await flushLocalDbWrites();
  online(true);
  mock.rpc.mockResolvedValueOnce(changed("v2:abc:2", [["contracts", "c", { ...deal, salaire_en_chiffre: 456 }]]))
    .mockResolvedValueOnce({ data: [{ ...lot, members: [{ ...member, salaryNumber: 456 }] }], error: null });
  await syncSupabaseWorkspace(workspaceId, { verify: true });
  expect(mock.rpc.mock.calls.map(call => call[0])).toEqual(["offline_workspace_changes", "read_contract_lists"]);
  expect(readCachedContractLists(workspaceId)[0].members[0].salaryNumber).toBe(456);
});

it("keeps a pending local insertion even if an older page contains a tombstone", async () => {
  online(true);
  mock.rpc.mockImplementationOnce(async () => {
    await runContractImport(provider, input(2));
    return changed("v2:abc:2", [["contracts","c0",null]]);
  });
  await syncSupabaseWorkspace(workspaceId, { verify: true });
  await refreshLocalDb();
  expect(loadDb().contracts.find(c => c.id === "c0")?.nif).toBe(input(2).rows[0].nif);
  expect(getPendingOutbox()).toHaveLength(4);
  expect(loadDb().syncMetadata[workspaceId].remoteRevision).toBe("v2:abc:1");
});

it("falls back to the existing revision protocol on an older server", async () => {
  online(true);
  mock.rpc.mockResolvedValueOnce({ error: { code: "PGRST202" } }).mockResolvedValueOnce({ error: null, data: "v2:abc:1" });
  await expect(syncSupabaseWorkspace(workspaceId, { verify: true })).resolves.toBe(false);
  expect(mock.rpc.mock.calls.map(call => call[0])).toEqual(["offline_workspace_changes", "get_offline_workspace_revision"]);
});

it("verifies an encrypted recovery queue before sending, including after a storage failure and a second outage", async () => {
  const { checkServiceResponse, checkRestrictedService } = await import("./serviceRestriction");
  const { readRecoveryCheckpoint } = await import("../local/recoveryCheckpoint");
  const { get } = await import("idb-keyval");
  const origin = "https://recovery-test.supabase.co";
  const key = "contribution:recovery:v1:" + origin;
  vi.stubEnv("VITE_SUPABASE_URL", origin);
  const restore = async () => {
    await expect(checkServiceResponse(origin, new Response("", { status: 402 }))).rejects.toThrow("HTTP 402");
    await checkRestrictedService(async () => true, true);
  };
  try {
    await runContractImport(provider, input(4));
    await refreshLocalDb();
    const original = structuredClone(getPendingOutbox());
    expect(original).toHaveLength(8);
    online(true);
    await restore();
    const put = IDBObjectStore.prototype.put;
    const full = vi.spyOn(IDBObjectStore.prototype, "put").mockImplementation(function(this: IDBObjectStore, value, id) {
      if (id === key) throw new DOMException("quota", "QuotaExceededError");
      return put.call(this, value, id);
    });
    try {
      await expect(syncSupabaseOutbox()).rejects.toThrow("Copie de reprise impossible");
    } finally { full.mockRestore(); }
    await refreshLocalDb();
    expect(getPendingOutbox()).toEqual(original);
    expect(mock.rpc).not.toHaveBeenCalled();
    mock.rpc.mockImplementationOnce(async (_, body) => ack(body.p_rows.slice(0, 2)))
      .mockResolvedValueOnce({ error: { message: "HTTP 402" } })
      .mockImplementationOnce(async (_, body) => ack(body.p_rows));
    await expect(syncSupabaseOutbox()).rejects.toThrow();
    expect(getPendingOutbox()).toEqual(original.slice(4));
    const sealed = await get(key);
    expect(sealed).toMatchObject({ encrypted: 1 });
    expect(sealed).not.toHaveProperty("operations");
    expect((await readRecoveryCheckpoint(origin))?.operations).toEqual(original);
    await restore();
    await syncSupabaseOutbox();
    await refreshLocalDb();
    expect(getPendingOutbox()).toEqual([]);
    expect((await readRecoveryCheckpoint(origin))?.operations).toEqual(original);
    expect(mock.rpc.mock.calls[2][1]).toEqual(mock.rpc.mock.calls[1][1]);
    expect(loadDb().contracts.filter(c => c.workspaceId === workspaceId)).toHaveLength(4);
  } finally { vi.unstubAllEnvs(); }
});
