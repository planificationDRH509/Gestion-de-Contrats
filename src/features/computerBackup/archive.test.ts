import "../../test/importStorage";
import { beforeEach, expect, it } from "vitest";
import { clear } from "idb-keyval";
import { flushLocalDbWrites, loadDb, saveDb } from "../../data/local/localDb";
import { LocalDossierRepository } from "../../data/local/localDossierRepository";
import { captureData, owner, restoreData } from "./archive";
import { readSettings, recoveryCode } from "./manager";

const user = { id: "agent", workspaceId: "w", name: "Test", username: "account", role: "agent" as const, taskSessionToken: "not-portable" };
const order = 'lot-order:["w","agent","2026-2027"]';
const empty = async () => {
  saveDb({ workspaces: [], applicants: [], contracts: [], dossiers: [], tags: [], contractTags: [], contractLists: [],
    cachedListWorkspaces: [], printJobs: [], outbox: [], syncMetadata: {} });
  await flushLocalDbWrites();
};
beforeEach(async () => {
  localStorage.clear();
  await clear();
  localStorage.setItem("contribution_auth", JSON.stringify(user));
  await empty();
});

async function snapshot() {
  await new LocalDossierRepository().create({ workspaceId: "w", name: "Exemple" });
  localStorage.setItem(order, '["a","b"]');
  localStorage.setItem('lot-order:["w","other","2026-2027"]', '["other-draft"]');
  const data = await captureData(user);
  const archive = { format: 1 as const, owner: owner(user), role: user.role, group: crypto.randomUUID(),
    sequence: 2, createdAt: new Date().toISOString(), ...data };
  await empty();
  localStorage.removeItem(order);
  return archive;
}

it("keeps the key encrypted on this device, rejects locked sessions and excludes session details from the file", async () => {
  const code = await recoveryCode(user);
  expect(JSON.stringify(await readSettings(user)).includes(code)).toBe(false);
  expect(await recoveryCode(user) === code).toBe(true);
  const archive = await snapshot();
  expect(JSON.stringify(archive)).not.toContain(user.taskSessionToken);
  expect(JSON.stringify(archive)).not.toContain("other-draft");
  localStorage.setItem("contribution_manual_lock", user.id);
  await expect(recoveryCode(user)).rejects.toThrow(/Session/);
  await expect(restoreData(user, archive)).rejects.toThrow(/Session/);
  expect(loadDb().dossiers).toHaveLength(0);
});

it("checks all sections before importing, allows a retry, and protects newer work after a successful restore", async () => {
  const archive = await snapshot();
  await expect(restoreData(user, { ...archive, auxiliary: null })).rejects.toThrow();
  await expect(restoreData(user, { ...archive, role: "admin" })).rejects.toThrow();
  localStorage.setItem(order, '["b"]');
  await expect(restoreData(user, archive)).rejects.toThrow(/aimants/);
  expect(loadDb().dossiers).toHaveLength(0);
  expect(loadDb().outbox).toHaveLength(0);
  expect(localStorage.getItem(order)).toBe('["b"]');
  localStorage.removeItem(order);
  const results = await Promise.all([restoreData(user, archive), restoreData(user, archive)]);
  expect(results.sort()).toEqual([false, true]);
  expect(localStorage.getItem(order)).toBe('["a","b"]');
  expect(loadDb().dossiers).toHaveLength(1);
  expect(loadDb().outbox).toHaveLength(1);
  await empty();
  await expect(restoreData(user, archive)).resolves.toBe(false);
  await expect(restoreData(user, { ...archive, sequence: 1 })).rejects.toThrow(/plus récente/);
  expect(loadDb().outbox).toHaveLength(0);
});
