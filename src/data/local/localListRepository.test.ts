import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AuthUser } from "../../features/auth/auth";
import type { Contract } from "../types";
import { loadDb, saveDb } from "./localDb";
import { cacheContractLists, mutateContractListOffline, readCachedContractLists } from "./localListRepository";
import { LocalContractRepository } from "./localContractRepository";
import { LocalDossierRepository } from "./localDossierRepository";
import { LocalTagRepository } from "./localTagRepository";
import { getPendingOutbox, upsertApplicantOffline } from "./offlineStore";
import { syncSupabaseOutbox } from "../supabase/supabaseProvider";
import { getFiscalYearForDate } from "../../lib/contractFiscalYear";

const sync = vi.hoisted(() => ({ replay: vi.fn() }));
vi.mock("../supabase/listSync", () => ({ syncQueuedList: sync.replay, downloadContractLists: vi.fn() }));
const user: AuthUser = { id: "u", name: "Admin", username: "admin", workspaceId: "w", role: "admin" };
const contract: Contract = { id: "c1", workspaceId: "w", applicantId: "n1", nif: "n1", firstName: "Ana", lastName: "LOUIS",
  gender: "Femme", address: "Test", position: "Poste", assignment: "Lieu", salaryNumber: 100, salaryText: "Cent",
  durationMonths: 6, status: "saisie", createdAt: "2026-01-01", updatedAt: "2026-01-01" };
const get = (id: string) => readCachedContractLists("w").find(list => list.id === id)!;
const create = () => mutateContractListOffline(user, { action: "create", durationMonths: 6 });
beforeEach(() => {
  localStorage.clear();
  localStorage.setItem("contribution_auth", JSON.stringify(user));
  sync.replay.mockReset().mockResolvedValue(undefined);
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
  const db = loadDb();
  const current = { ...contract, annee_fiscale: getFiscalYearForDate(new Date()) };
  db.contracts = [current, { ...current, id: "c2", nif: "n2", applicantId: "n2" }, { ...current, id: "other", nif: "n3", applicantId: "n3", durationMonths: 12 }];
  db.applicants = [{ id: "n1", workspaceId: "w", nif: "n1", firstName: "Ana", lastName: "LOUIS", gender: "Femme", address: "Test", createdAt: "2026-01-01", updatedAt: "2026-01-01" }];
  saveDb(db);
});

describe("durable offline lists", () => {
  it("keeps stale comments and sealed members out of partial selection changes", async () => {
    const contracts = new LocalContractRepository();
    const id = (await mutateContractListOffline(user, { action: "create", durationMonths: 6, contractIds: ["c1"] }))!;
    await mutateContractListOffline(user, { action: "seal", listId: id, version: get(id).version });
    const edits = (await contracts.getByIds(["c1", "c2"], "w")).map(expected => ({ expected, commentaire: "Note" }));
    await contracts.update({ id: "c2", commentaire: "Autre note" });
    const queued = vi.fn();
    window.addEventListener("contribution-offline-sync", queued);
    try {
      expect(await contracts.updateComments("w", edits)).toEqual(new Set(["c1"]));
      expect((await contracts.getById("c2"))?.commentaire).toBe("Autre note");
      expect(await contracts.softDeleteMany("w", ["c1", "c2", "c2"])).toEqual(new Set(["c2"]));
      expect((await contracts.getById("c1"))?.commentaire).toBe("Note");
      expect(await contracts.getById("c2")).toBeNull();
      expect(get(id).members.map(member => member.id)).toEqual(["c1"]);
      expect(await contracts.assignToDossier("w", ["c1", "c2", "other"], null)).toBe(2);
      expect(queued).toHaveBeenCalledTimes(3);
      expect(getPendingOutbox().slice(-3)).toMatchObject([
        { type: "contract.delete", payload: { id: "c2", baseContract: { commentaire: "Autre note" } } },
        { type: "contract.update", payload: { id: "c1", baseContract: { commentaire: "Note" } } },
        { type: "contract.update", payload: { id: "other" } }
      ]);
    } finally {
      window.removeEventListener("contribution-offline-sync", queued);
    }
  });

  it("keeps the edit order through lot, dossier, Post-it, comment and status changes until a content edit", async () => {
    const db = loadDb();
    db.contracts.forEach((row, index) => { row.updatedAt = `2026-01-02T10:0${index}:00Z`; });
    saveDb(db);
    const contracts = new LocalContractRepository();
    const dossiers = new LocalDossierRepository();
    const tags = new LocalTagRepository();
    const order = async () => (await contracts.list({ workspaceId: "w", sort: "modifiedAt_desc" })).items.map(c => c.id);
    const expected = ["other", "c2", "c1"];
    expect(await order()).toEqual(expected);
    for (const commentaire of ["À vérifier", "Vérifié", null]) {
      await contracts.update({ id: "c2", commentaire });
      expect(await order()).toEqual(expected);
    }
    const tag = await tags.create({ workspaceId: "w", name: "Urgent" });
    await tags.assignToContract("w", "c1", tag.id);
    expect(await order()).toEqual(expected);
    await tags.removeFromContract("w", "c1", tag.id);
    const folder = await dossiers.create({ workspaceId: "w", name: "Direction" });
    await contracts.assignToDossier("w", ["c2"], folder.id);
    expect(await order()).toEqual(expected);
    await dossiers.delete(folder.id, "w");
    const lot = await create();
    await mutateContractListOffline(user, { action: "assign", listId: lot, contractIds: ["c1"] });
    expect(await order()).toEqual(expected);
    await mutateContractListOffline(user, { action: "assign", listId: null, contractIds: ["c1"] });
    await contracts.updateStatus("w", ["c1", "c2"], "imprime");
    expect(await order()).toEqual(expected);
    await contracts.update({ id: "c1", assignment: "Autre lieu" });
    await contracts.assignToDossier("w", ["c1", "c2"], null);
    expect(await order()).toEqual(["c1", "other", "c2"]);
  });

  it("persists En lot across assignment, moves and reloads, and resets after removal", async () => {
    const a = (await create())!, b = (await create())!;
    await mutateContractListOffline(user, { action: "assign", listId: a, contractIds: ["c1"] });
    expect(loadDb().contracts.find(c => c.id === "c1")?.status).toBe("liste");
    expect(JSON.parse(localStorage.getItem("contribution_local_db")!).contracts.find((c: Contract) => c.id === "c1").status).toBe("liste");
    await mutateContractListOffline(user, { action: "assign", listId: b, contractIds: ["c1"] });
    expect(loadDb().contracts.find(c => c.id === "c1")?.status).toBe("liste");
    await mutateContractListOffline(user, { action: "assign", listId: null, contractIds: ["c1"] });
    expect(loadDb().contracts.find(c => c.id === "c1")?.status).toBe("saisie");
    await expect(new LocalContractRepository().updateStatus("w", ["c1"], "liste")).rejects.toThrow(/Ajoutez/);
  });

  it("creates, assigns, moves, sets a visa, seals, reopens and deletes", async () => {
    const a = (await create())!, b = (await create())!;
    await mutateContractListOffline(user, { action: "assign", listId: a, contractIds: ["c1", "c2"] });
    await mutateContractListOffline(user, { action: "assign", listId: b, contractIds: ["c2"] });
    expect(get(a).members.map(m => m.id)).toEqual(["c1"]);
    await mutateContractListOffline(user, { action: "visa", listId: b, version: get(b).version, visaNumber: " V-1 " });
    await mutateContractListOffline(user, { action: "seal", listId: b, version: get(b).version });
    expect(get(b).sealedAt).toBeTruthy(); expect(get(b).visaNumber).toBe("V-1");
    await mutateContractListOffline(user, { action: "reopen", listId: b, version: get(b).version, reason: "Corriger" });
    await mutateContractListOffline(user, { action: "assign", listId: null, contractIds: ["c2"] });
    await mutateContractListOffline(user, { action: "delete", listId: b, version: get(b).version });
    expect(get(b)).toBeUndefined();
    expect(getPendingOutbox()).toHaveLength(9);
    // Load fresh modules to simulate closing and reopening the app offline.
    vi.resetModules();
    const restored = await import("./localListRepository");
    expect(restored.readCachedContractLists("w")).toEqual([get(a)]);
    expect(JSON.parse(localStorage.getItem("contribution_local_db")!).outbox).toHaveLength(9);
  });

  it("rolls back a whole selection when one contract is incompatible", async () => {
    await expect(mutateContractListOffline(user, { action: "create", durationMonths: 6, contractIds: ["c1", "other"] })).rejects.toThrow(/même durée/);
    expect(readCachedContractLists("w")).toEqual([]); expect(getPendingOutbox()).toEqual([]);
  });

  it("preserves lots, statuses and the outbox when a pasted contract has since joined another lot", async () => {
    const source = await create();
    const target = await create();
    const selection = { contractIds: ["c2", "c1"], onlyUnassigned: true };
    await mutateContractListOffline(user, { action: "assign", listId: source, contractIds: ["c1"] });
    const before = loadDb();

    await expect(mutateContractListOffline(user, { action: "create", durationMonths: 6, ...selection })).rejects.toThrow(/déjà à un autre lot/);
    await expect(mutateContractListOffline(user, { action: "assign", listId: target, ...selection })).rejects.toThrow(/déjà à un autre lot/);
    expect(loadDb()).toEqual(before);

    await mutateContractListOffline(user, { action: "assign", listId: source, ...selection });
    expect(getPendingOutbox().at(-1)?.payload.expectedMemberships).toEqual({ c1: source, c2: null });
  });

  it("rechecks the fiscal year of pasted contracts and reads legacy years from creation dates", async () => {
    const target = await create();
    const data = loadDb();
    const legacy = data.contracts.find(item => item.id === "c2")!;
    legacy.annee_fiscale = null;
    legacy.createdAt = "2018-12-08";
    saveDb(data);
    const before = loadDb();
    const selection = { contractIds: ["c1", "c2"], onlyUnassigned: true };
    await expect(mutateContractListOffline(user, { action: "assign", listId: target, ...selection })).rejects.toThrow(/autre exercice fiscal/);
    await expect(mutateContractListOffline(user, { action: "create", durationMonths: 6, ...selection })).rejects.toThrow(/autre exercice fiscal/);
    expect(loadDb()).toEqual(before);

    before.contractLists.find(item => item.id === target)!.createdAt = "2019-03-15";
    saveDb(before);
    await mutateContractListOffline(user, { action: "assign", listId: target, contractIds: ["c2"], onlyUnassigned: true });
    expect(get(target!).members.map(member => member.id)).toEqual(["c2"]);
  });

  it("enforces sealed lists, admin reopening, workspace and stale confirmations", async () => {
    const id = (await mutateContractListOffline(user, { action: "create", durationMonths: 6, contractIds: ["c1"] }))!;
    const version = get(id).version;
    await mutateContractListOffline(user, { action: "seal", listId: id, version });
    await expect(mutateContractListOffline(user, { action: "assign", listId: null, contractIds: ["c1"] })).rejects.toThrow(/scellé/);
    await expect(mutateContractListOffline({ ...user, role: "agent" }, { action: "reopen", listId: id, version: get(id).version, reason: "Test" })).rejects.toThrow(/administrateur/);
    await expect(mutateContractListOffline(user, { action: "reopen", listId: id, version, reason: "Test" })).rejects.toThrow(/changé/);
    await expect(mutateContractListOffline({ ...user, workspaceId: "other" }, { action: "assign", listId: id, contractIds: ["c1"] })).rejects.toThrow(/introuvable/);
    const contracts = new LocalContractRepository();
    await expect(contracts.update({ id: "c1", salaryNumber: 200 })).rejects.toThrow(/scellé/);
    await expect(contracts.softDelete("c1", "w")).rejects.toThrow(/scellé/);
    expect(() => upsertApplicantOffline({ workspaceId: "w", id: "n1", nif: "n1", firstName: "Autre", lastName: "LOUIS", gender: "Femme", address: "Test" })).toThrow(/scellé/);
    await expect(contracts.updateStatus("w", ["c1"], "signe")).rejects.toThrow(/Retirez/);
  });

  it("does not overwrite local changes when downloading a server snapshot", async () => {
    const id = (await create())!;
    cacheContractLists("w", []);
    expect(get(id)).toBeDefined();
  });

  it("keeps identity edits on either side of sealing in their original order", async () => {
    const id = (await mutateContractListOffline(user, { action: "create", durationMonths: 6, contractIds: ["c1"] }))!;
    const edit = (firstName: string) => upsertApplicantOffline({ workspaceId: "w", id: "n1", nif: "n1", firstName, lastName: "LOUIS", gender: "Femme", address: "Test" });
    edit("Marie");
    await mutateContractListOffline(user, { action: "seal", listId: id, version: get(id).version });
    await mutateContractListOffline(user, { action: "reopen", listId: id, version: get(id).version, reason: "Corriger" });
    edit("Jeanne");
    expect(getPendingOutbox().map(item => item.type)).toEqual(["list.operation", "applicant.upsert", "list.operation", "list.operation", "applicant.upsert"]);
    const edits = getPendingOutbox().filter(item => item.type === "applicant.upsert");
    expect(edits.map(item => item.payload.firstName)).toEqual(["Marie", "Jeanne"]);
    expect(edits[1].payload.baseApplicant).toMatchObject({ firstName: "Marie" });
  });

  it("retries the same operation after a network interruption and only removes acknowledged items", async () => {
    await create(); const original = getPendingOutbox()[0];
    sync.replay.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await expect(syncSupabaseOutbox()).rejects.toThrow("Failed to fetch");
    expect(getPendingOutbox()).toHaveLength(1);
    expect(getPendingOutbox()[0].lastError).toBeFalsy();
    await syncSupabaseOutbox();
    expect(sync.replay.mock.calls.map(([item]) => item.id)).toEqual([original.id, original.id]);
    expect(getPendingOutbox()).toHaveLength(0);
  });

  it("retains conflicts and blocks only dependent list changes", async () => {
    const id = (await create())!;
    await mutateContractListOffline(user, { action: "visa", listId: id, version: get(id).version, visaNumber: "V-1" });
    await create();
    sync.replay.mockRejectedValueOnce(new Error("Conflit de lot"));
    await syncSupabaseOutbox();
    expect(sync.replay).toHaveBeenCalledTimes(2);
    expect(getPendingOutbox()).toHaveLength(2);
    expect(getPendingOutbox()[0].lastError).toBe("Conflit de lot");
    expect(getPendingOutbox()[1]).toMatchObject({ payload: { operation: { action: "visa", listId: id } }, failureKind: "dependency" });
  });
});

it("retains offline waits across reads and resolves the chosen lot atomically", async () => {
  const nif = "0012345678";
  const createWaiting = () => mutateContractListOffline(user, { action:"create", durationMonths:6, pendingNifs:[nif] });
  const a = (await createWaiting())!, b = (await createWaiting())!;
  const db = loadDb();
  db.contracts[0].nif = "001-234-567-8";
  saveDb(db);
  const accept = { action:"assign" as const, listId:a, resolveNif:nif, contractIds:["c1"] };
  await expect(mutateContractListOffline(user, {...accept, contractIds:["c2"]})).rejects.toThrow(/NIF/);
  expect(get(a)).toMatchObject({pendingNifs:[nif], members:[]});
  await mutateContractListOffline(user, accept);
  await expect(mutateContractListOffline(user, {...accept, listId:b})).rejects.toThrow(/autre lot/);
  expect(get(a)).toMatchObject({pendingNifs:[], members:[{id:"c1"}]});
  expect(get(b).pendingNifs).toEqual([nif]);
  await mutateContractListOffline(user, {action:"assign",listId:b,resolveNif:nif});
  expect(get(b)).toMatchObject({pendingNifs:[],members:[]});
  expect(loadDb().contracts.find(c => c.id==="c1")?.status).toBe("liste");
});
