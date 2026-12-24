import "fake-indexeddb/auto";
import { beforeEach, expect, it, vi } from "vitest";
import { clear, createStore, setMany } from "idb-keyval";
import { sealLocalValue } from "../../data/local/deviceVault";
import { buildImportEditableRows, parsePastedContractTable, validateImportEditableRows } from "../contracts/contractImport";
import { listImportReports, loadReportSource, saveImportReport, type ReportDraft } from "../contracts/contractImportReport";
import { pendingImportReports, synchronizeImportReports } from "../contracts/contractImportReportSync";
import { contractImportStore, withImportStorage } from "../../data/local/contractImportStorage";
import { saveContractImportDraft, loadContractImportDraft, saveImportMapping } from "../contracts/contractImportDraft";
import { recordImportEntry, loadImportBatch } from "../contracts/contractImportBatch";
import { queueOfflineTaskCreation, queueOfflineTaskEdit, queueOfflineTaskStatus, readPrivateTaskOfflineState, claimPrivateTaskOperation,
  replaceCachedPrivateTasks, completePrivateTaskOfflineOperation } from "../tasks/privateTaskOffline";
import { queueRestrictions, readRestrictionCache, queueRestrictionChanges } from "../restrictions/restrictionStore";
import { assertAuxiliaryShape, captureAuxiliary, restoreAuxiliary, validateAuxiliary } from "./auxiliary";

const user = { id: "agent", workspaceId: "w", name: "Test", username: "account", role: "agent" as const, taskSessionToken: "not-portable" };
const registry = createStore("contribution-restrictions:" + (import.meta.env.VITE_DATA_PROVIDER === "supabase"
  ? import.meta.env.VITE_SUPABASE_URL : "sqlite"), "registry");
const restriction = { nif: "012-345-678-9", lastName: "Test", firstName: "Fixture", category: "A" };
const task = { userId: "agent", userName: "Test", username: "account", content: "Note", notes: "Corps", kind: "note" as const, assigneeId: null };
async function wipe() {
  localStorage.clear();
  await Promise.all([clear(), clear(registry), clear(contractImportStore)]);
  localStorage.setItem("contribution_auth", JSON.stringify(user));
}
beforeEach(wipe);

it("restores notes, restriction operations and import receipts with their original identifiers on a fresh device", async () => {
  const changed = vi.fn();
  window.addEventListener("contribution-backup-changed", changed);
  try {
    await queueOfflineTaskCreation(user.taskSessionToken, task);
    await claimPrivateTaskOperation(user.id, user.taskSessionToken);
    await queueRestrictions(user.id, [restriction]);
    await queueRestrictionChanges(user.id, [{ before: restriction, after: { ...restriction, category: "B" } }]);
    await saveImportMapping("w", user.id, ["NIF"], ["nif"]);
    await saveContractImportDraft("w", user.id, {
      clipboardText: "NIF", batchId: "batch", mapping: ["nif"], editableRows: [], selectedRowIds: [],
      bulkField: "assignment", bulkValue: "", selectedDossierId: "folder", responsibleUserId: user.id
    });
    await recordImportEntry("w", user.id, "batch", "contract", { before: null }, [
      { key: "contract_import_request:w:contract", value: { id: "contract", workspaceId: "w", createdBy: "delegate" } },
      { key: "contract_import_dossier:w:contract", value: "folder" }
    ]);
    await recordImportEntry("w", "agent2", "batch", "private-row", { before: null }, [
      { key: "contract_import_request:w:private-row", value: { id: "private-row", workspaceId: "w", createdBy: user.id } }
    ]);
    await queueRestrictions("agent2", [{ ...restriction, category: "private-row" }]);
    await queueOfflineTaskCreation("other-token", { ...task, userId: "agent2", content: "private-row" });
    expect(changed).toHaveBeenCalled();
    changed.mockClear();
    const saved = await captureAuxiliary(user);
    expect(changed).not.toHaveBeenCalled();
    const portable = JSON.stringify(saved);
    expect(portable).not.toMatch(/not-portable|other-token|private-row/);
    expect(portable).toContain("contract_import_dossier:w:contract");
    await wipe();
    await validateAuxiliary(user, JSON.parse(portable));
    await restoreAuxiliary(user, JSON.parse(portable));
    await restoreAuxiliary(user, JSON.parse(portable));
    expect(await captureAuxiliary(user)).toEqual(saved);
    expect((await readRestrictionCache(user.id)).rows).toEqual([{ ...restriction, category: "B" }]);
    expect(await loadContractImportDraft("w", user.id)).toMatchObject({ batchId: "batch" });
    expect((await loadImportBatch("w", user.id, "batch"))?.entries).toHaveLength(1);
    expect((await readPrivateTaskOfflineState(user.id, "rotated")).tasks).toMatchObject([{ kind: "note", notes: "Corps" }]);
  } finally { window.removeEventListener("contribution-backup-changed", changed); }
});

it("round-trips a populated report with a working copy, a confirmed restriction and a pending deletion", async () => {
  await setMany([["snapshot", await sealLocalValue([restriction])], ["revision", "rev-1"]], registry);
  await queueRestrictionChanges(user.id, [{ before: restriction, after: null }]);
  const clipboardText = "NIF\tNom\ninvalid\tTest";
  const editableRows = buildImportEditableRows(parsePastedContractTable(clipboardText), ["nif", "lastName"]);
  const draft: ReportDraft = { clipboardText, editableRows, selectedRowIds: editableRows.map(row => row.id),
    mapping: ["nif", "lastName"], bulkField: "assignment", bulkValue: "", selectedDossierId: "", responsibleUserId: user.id };
  await saveImportReport("w", user.id, draft, validateImportEditableRows(editableRows), "");
  const [{ id: report }] = await listImportReports("w", user.id);
  await saveContractImportDraft("w", user.id, { ...draft, bulkValue: "Correction" }, null, report);
  const saved = await captureAuxiliary(user);
  assertAuxiliaryShape(user, saved);
  await wipe();
  await restoreAuxiliary(user, JSON.parse(JSON.stringify(saved)));
  expect(await captureAuxiliary(user)).toEqual(saved);
  expect(await readRestrictionCache(user.id)).toMatchObject({ downloaded: true, pending: 1, rows: [] });
  expect(await loadContractImportDraft("w", user.id, report)).toMatchObject({ bulkValue: "Correction", editableRows });
});

it("does not write over a different pending note or import an unrelated account's keys", async () => {
  const { id } = await queueOfflineTaskCreation(user.taskSessionToken, task);
  const saved = await captureAuxiliary(user);
  await queueOfflineTaskEdit(user.id, user.taskSessionToken, id, "Nouvelle note", "Corps");
  const before = await captureAuxiliary(user);
  await restoreAuxiliary(user, saved);
  expect(await captureAuxiliary(user)).toEqual(before);
  await queueOfflineTaskStatus(user.id, user.taskSessionToken, id, "done");
  const current = await captureAuxiliary(user);
  await expect(validateAuxiliary(user, saved)).rejects.toThrow();
  await expect(restoreAuxiliary(user, saved)).rejects.toThrow();
  await expect(validateAuxiliary(user, { ...saved, userId: "another" })).rejects.toThrow();
  await expect(validateAuxiliary(user, { ...current, imports: [{ key: "contract_import_batch:w:another:x", value: {} }] })).rejects.toThrow();
  expect(await captureAuxiliary(user)).toEqual(current);
});

it("keeps a downloaded correction when the author's archive stores the same revision as a working copy", async () => {
  const scope = { workspaceId: "w", userId: user.id };
  type Remote = NonNullable<Parameters<typeof synchronizeImportReports>[1]>;
  const server = new Map<string, Awaited<ReturnType<Remote["get"]>>>();
  const remote: Remote = {
    list: async () => new Map([...server].map(([id, row]) => [id, row.revision])),
    get: async id => structuredClone(server.get(id)!),
    put: vi.fn(async (document, revision) => {
      server.set(document.report.id, { document, revision });
      return true;
    })
  };
  const clipboardText = "NIF\tNom\ninvalid\tTest";
  const editableRows = buildImportEditableRows(parsePastedContractTable(clipboardText), ["nif", "lastName"]);
  const draft: ReportDraft = { clipboardText, editableRows, selectedRowIds: editableRows.map(row => row.id),
    mapping: ["nif", "lastName"], bulkField: "assignment", bulkValue: "", selectedDossierId: "", responsibleUserId: user.id };
  await saveImportReport("w", user.id, draft, validateImportEditableRows(editableRows), "");
  await synchronizeImportReports(scope, remote);
  const [{ id }] = await listImportReports("w", user.id);
  const edit = (address: string) => saveContractImportDraft("w", user.id,
    { ...draft, editableRows: editableRows.map(row => ({ ...row, address })) }, null, id);
  await edit("Jacmel");
  await synchronizeImportReports(scope, remote);
  const saved = await captureAuxiliary(user);
  await wipe();
  await synchronizeImportReports(scope, remote);
  const downloaded = await captureAuxiliary(user);
  expect((await loadReportSource("w", user.id, id))?.editableRows[0].address).toBe("Jacmel");
  await validateAuxiliary(user, saved);
  await restoreAuxiliary(user, saved);
  await restoreAuxiliary(user, saved);
  expect(await captureAuxiliary(user)).toEqual(downloaded);
  expect(await pendingImportReports(scope)).toBe(0);
  await synchronizeImportReports(scope, remote);
  expect(remote.put).toHaveBeenCalledTimes(2);
  await edit("Delmas");
  const modified = await captureAuxiliary(user);
  await expect(validateAuxiliary(user, saved)).rejects.toThrow();
  await expect(restoreAuxiliary(user, saved)).rejects.toThrow();
  expect(await captureAuxiliary(user)).toEqual(modified);
  expect(await pendingImportReports(scope)).toBe(1);
});

it("keeps the newer draft on a conflicting restore and refuses a changed session", async () => {
  await withImportStorage(s => s.write([{ key: "contract_import_report:w:agent:report", value: { id: "report" } },
    { key: "source:contract_import_report:w:agent:report", value: { editableRows: [], clipboardText: "old" } }]));
  const saved = await captureAuxiliary(user);
  await withImportStorage(s => s.write([{ key: "source:contract_import_report:w:agent:report", value: { editableRows: [], clipboardText: "new" } }]));
  await expect(validateAuxiliary(user, saved)).rejects.toThrow();
  expect(JSON.stringify(await captureAuxiliary(user))).toContain("new");
  await wipe();
  localStorage.removeItem("contribution_auth");
  await expect(restoreAuxiliary(user, saved)).rejects.toThrow();
  expect((await captureAuxiliary(user)).imports).toHaveLength(0);
});

it("merges a replayed creation receipt with an already downloaded task", async () => {
  const item = await queueOfflineTaskCreation(user.taskSessionToken, task);
  const saved = await captureAuxiliary(user);
  await wipe();
  await replaceCachedPrivateTasks(user.id, user.taskSessionToken, [{ ...saved.tasks.tasks[0], id: "server-id", content: "Édition distante" }]);
  await restoreAuxiliary(user, saved);
  await completePrivateTaskOfflineOperation(user.id, user.taskSessionToken, saved.tasks.outbox[0].id, {
    tempTaskId: item.id, remoteTaskId: "server-id"
  });
  const state = await readPrivateTaskOfflineState(user.id, user.taskSessionToken);
  expect(state.tasks).toHaveLength(1);
  expect(state.tasks[0]).toMatchObject({ id: "server-id", content: "Édition distante" });
});

it("restores a pending status without reverting newer note text", async () => {
  const item = await queueOfflineTaskCreation(user.taskSessionToken, task);
  const created = await captureAuxiliary(user);
  await completePrivateTaskOfflineOperation(user.id, user.taskSessionToken, created.tasks.outbox[0].id,
    { tempTaskId: item.id, remoteTaskId: "server-id" });
  await queueOfflineTaskStatus(user.id, user.taskSessionToken, "server-id", "done");
  const saved = await captureAuxiliary(user);
  await wipe();
  await replaceCachedPrivateTasks(user.id, user.taskSessionToken,
    [{ ...created.tasks.tasks[0], id: "server-id", content: "Correction" }]);
  await restoreAuxiliary(user, saved);
  expect((await captureAuxiliary(user)).tasks.tasks).toMatchObject([
    { id: "server-id", content: "Correction", status: "done", completed: true }
  ]);
});
