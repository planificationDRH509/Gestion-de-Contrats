import "../../test/importStorage";
import { beforeEach, expect, it, vi } from "vitest";
import { flushLocalDbWrites, loadDb, refreshLocalDb, saveDb, type LocalDb } from "../../data/local/localDb";
import { LocalDossierRepository } from "../../data/local/localDossierRepository";
import { LocalContractRepository } from "../../data/local/localContractRepository";
import { LocalRecordConflictError, readRecords } from "../../data/local/recordStore";
import type { AuthUser } from "../auth/auth";
import { captureWorkspace, restoreWorkspace, validateWorkspace } from "./workspace";

const user: AuthUser = { id: "u", name: "Agent", username: "agent", workspaceId: "w", role: "agent", taskSessionToken: "secret" };
const empty = (): LocalDb => ({
  workspaces: [], applicants: [], contracts: [], dossiers: [], dossierAliases: [], tags: [], contractTags: [],
  contractLists: [], cachedListWorkspaces: [], printJobs: [], outbox: [], syncMetadata: {}
});
const replace = async (db = empty()) => { saveDb(db); await flushLocalDbWrites(); };

beforeEach(async () => {
  localStorage.clear();
  localStorage.setItem("contribution_local_db", JSON.stringify(empty()));
  loadDb();
  await replace();
});

async function fixture() {
  const dossier = await new LocalDossierRepository().create({ workspaceId: "w", name: "Import" });
  const contract = await new LocalContractRepository().create({ workspaceId: "w", dossierId: dossier.id,
    applicantId: "123-456-789-0", nif: "123-456-789-0", gender: "Homme", firstName: "Jean", lastName: "Louis",
    address: "Delmas", status: "saisie", position: "Agent", assignment: "Centre", salaryNumber: 30000,
    salaryText: "TRENTE MILLE", durationMonths: 12, annee_fiscale: "2026-2027" });
  const db = loadDb();
  db.syncMetadata.w = { lastFullSyncedAt: "2026-10-10", remoteRevision: "old" };
  db.cachedListWorkspaces.push("w");
  await replace(db);
  const file: Awaited<ReturnType<typeof captureWorkspace>> = JSON.parse(JSON.stringify(await captureWorkspace(user)));
  return { dossier, contract, file };
}

it("restores folders, their contracts, cursor and original operation IDs once after browser deletion", async () => {
  const { dossier, contract, file } = await fixture();
  await replace();
  await validateWorkspace(user, file);
  expect(loadDb().outbox).toHaveLength(0);
  await restoreWorkspace(user, file);
  await restoreWorkspace(user, file);
  await refreshLocalDb();
  const db = loadDb();
  expect(db.outbox).toEqual(file.database.outbox);
  expect(db.dossiers).toMatchObject([{ id: dossier.id }]);
  expect(db.contracts).toMatchObject([{ id: contract.id, dossierId: dossier.id, salaryNumber: 30000 }]);
  expect(db.syncMetadata.w.remoteRevision).toBe("old");
  expect(db.cachedListWorkspaces).toEqual(["w"]);
});

it("keeps the latest server version and skips creations already in its snapshot", async () => {
  const { file } = await fixture();
  const synced = loadDb();
  synced.dossiers[0].name = "Server version";
  synced.contracts[0].salaryNumber = 42000;
  synced.syncMetadata.w = { lastFullSyncedAt: "2026-11-10", remoteRevision: "new" };
  synced.outbox = [];
  await replace(synced);
  await restoreWorkspace(user, file);
  const db = loadDb();
  expect(db.outbox).toEqual([]);
  expect(db.dossiers).toMatchObject([{ name: "Server version" }]);
  expect(db.contracts).toMatchObject([{ salaryNumber: 42000 }]);
  expect(db.syncMetadata.w.remoteRevision).toBe("new");
});

it("restores missing pending creations after a full download, excluding deleted synced records", async () => {
  const { file, contract } = await fixture();
  file.database.contracts.push({ ...contract, id: "already-deleted" });
  await replace({ ...empty(), syncMetadata: { w: { lastFullSyncedAt: "2026-12-12" } } });
  await restoreWorkspace(user, file);
  expect(loadDb().contracts.map(row => row.id)).toEqual([contract.id]);
  expect(loadDb().outbox).toEqual(file.database.outbox);
});

it("isolates accounts and workspaces and never exports credentials or unrelated browser data", async () => {
  const db = empty();
  db.outbox = [
    { id: "legacy", type: "dossier.create", workspaceId: "w", createdAt: "1", payload: { id: "d" } },
    { id: "foreign", type: "pin.set", workspaceId: "w", createdAt: "1", payload: { userId: "other" } },
    { id: "foreign2", type: "dossier.create", actorId: "other", workspaceId: "w", createdAt: "1", payload: {} },
    { id: "foreign3", type: "dossier.create", workspaceId: "other", createdAt: "1", payload: {} }
  ];
  await replace(db);
  localStorage.setItem("contribution_auth", JSON.stringify(user));
  localStorage.setItem("contribution_pinned_contracts:u", '["c"]');
  localStorage.setItem("contribution_pinned_contracts:other", '["secret"]');
  const changed = vi.fn();
  window.addEventListener("contribution-backup-changed", changed);
  const file = await captureWorkspace(user);
  window.removeEventListener("contribution-backup-changed", changed);
  expect(changed).not.toHaveBeenCalled();
  expect(file.database.outbox.map(row => row.id)).toEqual(["legacy"]);
  expect(JSON.stringify(file)).not.toContain("secret");
  await expect(validateWorkspace({ ...user, id: "other" }, file)).rejects.toThrow();
  file.caches.contribution_auth = user;
  await expect(restoreWorkspace(user, file)).rejects.toThrow();
});

it("rejects competing pending operations without making a partial restore", async () => {
  const { file } = await fixture();
  const local = loadDb();
  local.outbox = [{ ...local.outbox[0], id: "other-edit" }];
  await replace(local);
  const before = loadDb();
  await expect(validateWorkspace(user, file)).rejects.toBeInstanceOf(LocalRecordConflictError);
  await expect(restoreWorkspace(user, file)).rejects.toBeInstanceOf(LocalRecordConflictError);
  expect(loadDb()).toEqual(before);
});

it("rolls back every durable row and does not queue speculative writes on storage failure", async () => {
  const { file } = await fixture();
  await replace();
  const put = IDBObjectStore.prototype.put;
  const fail = vi.spyOn(IDBObjectStore.prototype, "put").mockImplementation(function (this: IDBObjectStore, value, key) {
    if (value?.key?.startsWith("outbox:")) throw new DOMException("Full", "QuotaExceededError");
    return put.call(this, value, key);
  });
  await expect(restoreWorkspace(user, file)).rejects.toThrow();
  fail.mockRestore();
  await flushLocalDbWrites();
  expect(loadDb().contracts).toHaveLength(0);
  expect((await readRecords())?.dossiers).toHaveLength(0);
  await restoreWorkspace(user, file);
  expect(loadDb().outbox).toEqual(file.database.outbox);
});

it("moves a corrected NIF and the linked contract without reverting a newly downloaded salary", async () => {
  const { upsertApplicantOffline } = await import("../../data/local/offlineStore");
  await fixture();
  const server = structuredClone(loadDb());
  server.outbox = [];
  const contract = server.contracts[0];
  const source = { workspaceId: "w", gender: contract.gender, firstName: contract.firstName, lastName: contract.lastName,
    address: contract.address, nif: contract.nif, id: contract.applicantId!, phone: null, createdAt: "2026-01-01", updatedAt: "2026-01-01" };
  server.applicants = [source];
  await replace(server);
  const next = upsertApplicantOffline({ ...source, nif: "987-654-321-0" });
  const file = await captureWorkspace(user);
  server.contracts[0].salaryNumber = 52000;
  await replace(server);
  await restoreWorkspace(user, file);
  await restoreWorkspace(user, file);
  const restored = loadDb();
  expect(restored.applicants.map(row => row.id)).toEqual([next.id]);
  expect(restored.contracts).toMatchObject([{ salaryNumber: 52000, applicantId: next.id, nif: next.id }]);
  expect(restored.outbox).toMatchObject([{ payload: { baseApplicant: source } }]);
});

it("restores a tag assignment independently from subsequent contract changes", async () => {
  const { LocalTagRepository } = await import("../../data/local/localTagRepository");
  const { contract } = await fixture();
  const server = structuredClone(loadDb());
  server.outbox = [];
  await replace(server);
  const tags = new LocalTagRepository();
  const tag = await tags.create({ workspaceId: "w", name: "En cours" });
  await tags.assignToContract("w", contract.id, tag.id);
  const file = await captureWorkspace(user);
  server.contracts[0].position = "Comptable";
  await replace(server);
  await restoreWorkspace(user, file);
  await restoreWorkspace(user, file);
  expect(loadDb().contracts).toMatchObject([{ position: "Comptable", tags: [tag] }]);
  expect(loadDb().contractTags).toMatchObject([{ contractId: contract.id, tagId: tag.id }]);
});

it("keeps the original operation ID for a lot and preserves newer contract details", async () => {
  const { mutateContractListOffline } = await import("../../data/local/localListRepository");
  const { contract } = await fixture();
  const server = structuredClone(loadDb());
  server.outbox = [];
  await replace(server);
  const listId = await mutateContractListOffline(user, { action: "create", durationMonths: 12, contractIds: [contract.id] });
  const file = await captureWorkspace(user);
  server.contracts[0].commentaire = "Précision";
  await replace(server);
  await restoreWorkspace(user, file);
  await restoreWorkspace(user, file);
  const restored = loadDb();
  expect(restored.contracts).toMatchObject([{ status: "liste", commentaire: "Précision" }]);
  expect(restored.contractLists).toMatchObject([{ id: listId, members: [{ id: contract.id }] }]);
  expect(restored.outbox).toEqual(file.database.outbox);
});

it("preserves the sequence of a same-time identity and import, without resending acknowledged rows", async () => {
  const { file, contract } = await fixture();
  const create = file.database.outbox.find(item => item.type === "contract.create")!;
  create.id = "a-second";
  create.sequence = 4;
  file.database.outbox = [
    { type: "applicant.upsert", workspaceId: "w", id: "z-first", createdAt: create.createdAt, sequence: 3,
      payload: { nif: contract.nif, importContractId: contract.id } },
    create
  ];
  await replace();
  await restoreWorkspace(user, file);
  await refreshLocalDb();
  expect(loadDb().outbox.map(row => row.id)).toEqual(["z-first", "a-second"]);
  const synced = loadDb();
  synced.outbox = [];
  await replace(synced);
  await restoreWorkspace(user, file);
  expect(loadDb().outbox).toHaveLength(0);
  expect(loadDb().contracts).toHaveLength(1);
});

it("does not roll back a lot already created under the same UUID and since renamed and sealed", async () => {
  const { mutateContractListOffline } = await import("../../data/local/localListRepository");
  const { contract } = await fixture();
  const id = await mutateContractListOffline(user, { action: "create", durationMonths: 12, contractIds: [contract.id] });
  const file = await captureWorkspace(user);
  const live = loadDb();
  live.outbox = [];
  const changed = live.contractLists[0];
  changed.visaNumber = "Visa actualisé";
  changed.sealedAt = "2099-01-01";
  changed.version += 2;
  changed.history.push({ action: "seal", at: changed.sealedAt, actor: "Agent" });
  live.contracts[0].auditHistory = undefined;
  await replace(live);
  await restoreWorkspace(user, file);
  const restored = loadDb();
  expect(restored.outbox).toHaveLength(0);
  expect(restored.contractLists).toEqual([{ ...changed, id }]);
  expect(restored.contracts[0].auditHistory).toBeUndefined();
});

it.each(["renamed", "deleted"])("keeps a lot %s since a pending assignment and leaves its original request for receipt verification", async state => {
  const { mutateContractListOffline } = await import("../../data/local/localListRepository");
  const { contract } = await fixture();
  const listId = await mutateContractListOffline(user, { action: "create", durationMonths: 12 });
  const server = structuredClone(loadDb());
  server.outbox = [];
  await replace(server);
  await mutateContractListOffline(user, { action: "assign", listId, contractIds: [contract.id] });
  const file = await captureWorkspace(user);
  if (state === "deleted") server.contractLists = [];
  else server.contractLists[0].visaNumber = "Mis à jour";
  await replace(server);
  await restoreWorkspace(user, file);
  await restoreWorkspace(user, file);
  const restored = loadDb();
  expect(restored.contractLists).toEqual(server.contractLists);
  expect(restored.contracts[0].status).toBe("saisie");
  expect(restored.outbox).toEqual(file.database.outbox);
});

it("a folder deletion leaves the updated parent and contracts already moved elsewhere intact", async () => {
  const { dossier } = await fixture();
  const folders = new LocalDossierRepository();
  const child = await folders.create({ workspaceId: "w", name: "Sous-dossier", parentId: dossier.id });
  const server = structuredClone(loadDb());
  server.outbox = [];
  server.contracts[0].dossierId = child.id;
  server.contracts.push({ ...server.contracts[0], id: "moved" });
  await replace(server);
  await folders.delete(child.id, "w");
  const file = await captureWorkspace(user);
  server.dossiers.find(row => row.id === dossier.id)!.name = "Parent actualisé";
  server.contracts[1].dossierId = dossier.id;
  await replace(server);
  await restoreWorkspace(user, file);
  const restored = loadDb();
  expect(restored.dossiers.find(row => row.id === dossier.id)?.name).toBe("Parent actualisé");
  expect(restored.dossiers.find(row => row.id === child.id)?.deletedAt).toBeTruthy();
  expect(restored.contracts.find(row => row.id === "moved")?.dossierId).toBe(dossier.id);
  expect(restored.contracts.find(row => row.id !== "moved")?.dossierId).toBeNull();
  expect(restored.outbox).toEqual(file.database.outbox);
});

it("does not replay a sequence of tag changes confirmed by a later full download", async () => {
  const { LocalTagRepository } = await import("../../data/local/localTagRepository");
  const { contract } = await fixture();
  const tags = new LocalTagRepository();
  const tag = await tags.create({ workspaceId: "w", name: "Priorité" });
  await tags.assignToContract("w", contract.id, tag.id);
  await tags.removeFromContract("w", contract.id, tag.id);
  const file = await captureWorkspace(user);
  const live = loadDb();
  live.outbox = [];
  live.syncMetadata.w.lastFullSyncedAt = "2099-01-01";
  await replace(live);
  await restoreWorkspace(user, file);
  expect(loadDb().outbox).toEqual([]);
  expect(loadDb().contractTags).toEqual([]);
});
