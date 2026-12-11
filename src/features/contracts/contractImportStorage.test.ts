import "../../test/importStorage";
import { beforeEach, expect, it, vi } from "vitest";
import { get, keys } from "idb-keyval";
import { contractImportStore, importRowKey, ImportStorageError, withImportStorage } from "../../data/local/contractImportStorage";
import { loadContractImportDraft, saveContractImportDraft, saveContractImportRow, type ContractImportDraftState } from "./contractImportDraft";
import { loadImportBatch, loadImportBatches, recordImportEntry, undoContractImport } from "./contractImportBatch";
import { readImportRequest, runContractImport } from "./contractImportRun";
import { listImportReports, loadReportSource, saveImportReport } from "./contractImportReport";
import { validateImportEditableRows, buildImportEditableRows, inferImportMapping, parsePastedContractTable, type ContractImportDraft } from "./contractImport";
import type { Applicant, Contract, CreateContractInput, UpsertApplicantInput } from "../../data/types";

beforeEach(() => localStorage.clear());
function draft(count: number, batchId = "batch"): ContractImportDraftState {
  const clipboardText = "NIF\tNom\tPrénom\tSexe\tSalaire\tPoste\tAffectation\n" + Array.from({ length: count }, (_, i) => `${String(1000000000 + i)}\tLouis\tJean\tHomme\t30000\tAgent\tMSPP`).join("\n");
  const table = parsePastedContractTable(clipboardText);
  const mapping = inferImportMapping(table.headers);
  const editableRows = buildImportEditableRows(table, mapping);
  return { clipboardText, mapping, editableRows, selectedRowIds: editableRows.map(row => row.id), bulkField: "assignment", bulkValue: "", selectedDossierId: "folder", responsibleUserId: "u", fiscalYear: "2026-2027", batchId, updatedAt: "2026-12-08" };
}
function fixture() {
  const contracts = new Map<string, Contract>();
  const applicants = new Map<string, Applicant>();
  const provider = {
    applicants: {
      findManyByNifOrNinu: async () => [...applicants.values()],
      upsert: vi.fn(async (input: UpsertApplicantInput) => {
        const result = { ...input, id: input.id || input.nif!, createdAt: "2026-12-08", updatedAt: "2026-12-08" } as Applicant;
        applicants.set(result.id, result); return result;
      }),
      getById: async (id: string) => applicants.get(id) ?? null
    },
    contracts: {
      list: async () => ({ items: [...contracts.values()], total: contracts.size }),
      getByIds: async (ids: string[]) => ids.flatMap(id => contracts.has(id) ? [contracts.get(id)!] : []),
      getById: async (id: string) => contracts.get(id) ?? null,
      create: vi.fn(async (input: CreateContractInput) => {
        if (contracts.has(input.id!)) throw new Error("Duplicate creation");
        const contract = { ...input, id: input.id!, salaryText: input.salaryText ?? "", createdAt: "2026-12-08", updatedAt: "2026-12-08" } as Contract;
        contracts.set(contract.id, contract); return contract;
      }),
      softDelete: vi.fn(async (id: string) => { contracts.delete(id); })
    },
    dossiers: { getById: async (id: string) => ({ id, workspaceId: "w" }) }
  } as unknown as Parameters<typeof runContractImport>[0];
  return { provider, contracts, applicants };
}
const values = (state: ContractImportDraftState): ContractImportDraft[] => state.editableRows.map(row => ({
  ...row, gender: "Homme", salaryNumber: 30000, salaryText: "", durationMonths: 12, phone: null, ninu: null, commentaire: null
}));

it("migrates edits, ordered undo entries, mappings, requests and folder references without losing originals on failure", async () => {
  const state = draft(2);
  const draftKey = "contract_import_draft:w:u";
  const batchKey = "contract_import_batch:w:u:old";
  localStorage.setItem(draftKey, JSON.stringify(state));
  localStorage.setItem(batchKey, JSON.stringify({ id: "old", workspaceId: "w", userId: "u", createdAt: "2026-12-01", entries: [{ rowId: "z", before: null }, { rowId: "a", before: null }] }));
  localStorage.setItem("contract_import_request:w:request", JSON.stringify({ id: "request", workspaceId: "w", nif: "1234567890" }));
  localStorage.setItem("contract_import_dossier:w:request", "folder");
  const put = IDBObjectStore.prototype.put;
  const fail = vi.spyOn(IDBObjectStore.prototype, "put").mockImplementation(function(this: IDBObjectStore, value, key) {
    if (key === importRowKey(draftKey, state.editableRows[1].id)) throw new DOMException("quota", "QuotaExceededError");
    return put.call(this, value, key);
  });
  await expect(loadContractImportDraft("w", "u")).rejects.toThrow("insuffisant");
  expect(localStorage.getItem(draftKey)).toBe(JSON.stringify(state));
  expect(await get(draftKey, contractImportStore)).toBeUndefined(); // No partial transaction.
  fail.mockRestore();
  expect(await loadContractImportDraft("w", "u")).toEqual(state);
  expect((await loadImportBatch("w", "u", "old"))?.entries.map(entry => entry.rowId)).toEqual(["z", "a"]);
  expect((await readImportRequest("w", "request"))?.id).toBe("request");
  expect(await withImportStorage(store => store.read("contract_import_dossier:w:request"))).toBe("folder");
  expect(Object.keys(localStorage).filter(key => key.startsWith("contract_import_"))).toEqual([]);
  const encrypted = await get(draftKey, contractImportStore);
  expect(encrypted.encrypted).toBe(1);
  expect(JSON.stringify(encrypted)).not.toContain("Louis");
});

it("preserves unreadable legacy data and does not overwrite it with an empty draft", async () => {
  localStorage.setItem("contract_import_draft:w:u", "{broken");
  await expect(saveContractImportDraft("w", "u", draft(0))).rejects.toBeInstanceOf(ImportStorageError);
  expect(localStorage.getItem("contract_import_draft:w:u")).toBe("{broken");
});

it("separates users, keeps undo history when a pasted table is replaced, and deletes obsolete draft rows only", async () => {
  const state = draft(3);
  await saveContractImportDraft("w", "u", state);
  await saveContractImportDraft("w", "other", state);
  await recordImportEntry("w", "u", "batch", "receipt", { after: { id: "saved" } as Contract });
  await saveContractImportDraft("w", "u", { ...draft(1, "new-batch"), editableRows: [state.editableRows[0]] });
  expect((await loadContractImportDraft("w", "u"))?.editableRows).toHaveLength(1);
  expect((await loadContractImportDraft("w", "other"))?.editableRows).toHaveLength(3);
  expect(await loadContractImportDraft("other", "u")).toBeNull();
  expect((await loadImportBatches("w", "u"))[0].entries[0].after?.id).toBe("saved");
  const names = await keys<string>(contractImportStore);
  expect(names).not.toContain(importRowKey("contract_import_draft:w:u", state.editableRows[2].id));
});

it("stops after a failed progress receipt, retains the exact request across reload, resumes once and still undoes the batch", async () => {
  const state = draft(3);
  await saveContractImportDraft("w", "u", state);
  const { provider, contracts } = fixture();
  const input = { workspaceId: "w", userId: "u", batchId: "batch", dossierId: "folder", responsibleUserId: "u", fiscalYear: "2026-2027", rows: values(state) };
  const put = IDBObjectStore.prototype.put;
  const fail = vi.spyOn(IDBObjectStore.prototype, "put").mockImplementation(function(this: IDBObjectStore, value, key) {
    if (key === importRowKey("contract_import_draft:w:u", state.editableRows[0].id)) throw new DOMException("quota", "QuotaExceededError");
    return put.call(this, value, key);
  });
  const receipt = async ({ contractId, contract }: { contractId: string; contract?: Contract }) => {
    if (!contract) return;
    const row = state.editableRows.find(row => row.contractId === contractId)!;
    await saveContractImportRow("w", "u", "batch", { ...row, importedContractId: contract.id }, { confirmContractId: contractId });
  };
  const first = await runContractImport(provider, { ...input, onRowResult: receipt });
  expect(first.interrupted).toContain("insuffisant");
  expect(contracts.size).toBe(1);
  expect(first.failures).toEqual([]); // The saved contract is not presented as a rejected row.
  fail.mockRestore();
  vi.resetModules();
  const reloaded = await import("./contractImportRun");
  expect((await reloaded.readImportRequest("w", state.editableRows[0].contractId!))?.id).toBe(state.editableRows[0].contractId);
  const retry = await reloaded.runContractImport(provider, { ...input, onRowResult: receipt });
  expect(retry.failures).toEqual([]);
  expect(contracts.size).toBe(3);
  expect(provider.contracts.create).toHaveBeenCalledTimes(3);
  expect((await reloaded.readImportRequest("w", state.editableRows[0].contractId!))).toBeNull();
  expect((await undoContractImport(provider, "w", "u", "batch")).errors).toEqual([]);
  expect(contracts.size).toBe(0);
});

it("serializes simultaneous imports of the same IDs instead of submitting them twice", async () => {
  const state = draft(2);
  const { provider } = fixture();
  const input = { workspaceId: "w", userId: "u", batchId: "batch", dossierId: "folder", responsibleUserId: "u", fiscalYear: "2026-2027", rows: values(state) };
  const runs = await Promise.all([runContractImport(provider, input), runContractImport(provider, input)]);
  expect(runs.every(run => !run.failures.length)).toBe(true);
  expect(provider.contracts.create).toHaveBeenCalledTimes(2);
});

it("rejects a stale tab without losing a committed receipt or changing its IDs", async () => {
  const state = draft(2);
  const revision = await saveContractImportDraft("w", "u", state, null);
  await saveContractImportRow("w", "u", "batch", { ...state.editableRows[0], importedContractId: "saved" }, { revision });
  // Progress cannot be cleared by an older snapshot with the same editing revision.
  const newer = await saveContractImportDraft("w", "u", state, revision);
  expect((await loadContractImportDraft("w", "u"))?.editableRows[0].importedContractId).toBe("saved");
  await expect(saveContractImportDraft("w", "u", draft(2), revision)).rejects.toBeInstanceOf(ImportStorageError);
  await expect(saveContractImportRow("w", "u", "batch", state.editableRows[1], { revision })).rejects.toBeInstanceOf(ImportStorageError);
  expect((await loadContractImportDraft("w", "u"))?.revision).toBe(newer);
});

it("aborts conflicting cross-tab writes even when Web Locks are unavailable", async () => {
  let release!: () => void;
  let entered!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const started = new Promise<void>(resolve => { entered = resolve; });
  const stale = withImportStorage(async store => {
    entered(); await gate;
    await store.write([{ key: "concurrency-test", value: "stale" }]);
  });
  // Observe the rejection immediately so it cannot become an unhandled rejection.
  const rejected = expect(stale).rejects.toBeInstanceOf(ImportStorageError);
  await started;
  vi.resetModules();
  const otherTab = await import("../../data/local/contractImportStorage");
  await otherTab.withImportStorage(store => store.write([{ key: "concurrency-test", value: "newer" }]));
  release(); await rejected;
  expect(await withImportStorage(store => store.read("concurrency-test"))).toBe("newer");
});

it("imports successive batches using bounded row writes and keeps both undo histories", async () => {
  const { provider, contracts } = fixture();
  const put = IDBObjectStore.prototype.put;
  let maxProgressWrite = 0;
  let bytes = 0;
  IDBObjectStore.prototype.put = function(value, key) {
    if (this.name === "records" && typeof key === "string" && value?.ciphertext) {
      maxProgressWrite = Math.max(maxProgressWrite, value.ciphertext.byteLength);
      bytes += value.ciphertext.byteLength;
    }
    return put.call(this, value, key);
  };
  try {
    for (const count of [51, 100]) {
      const state = draft(count, `batch-${count}`);
      // Use independent identities and long fields in both batches.
      state.editableRows = state.editableRows.map((row, index) => ({ ...row, nif: String(2000000000 + contracts.size + index), commentaire: "Observation ".repeat(50) }));
      await saveContractImportDraft("w", "u", state);
      maxProgressWrite = 0;
      const started = performance.now();
      const rowsById = new Map(state.editableRows.map(row => [row.contractId, row]));
      const result = await runContractImport(provider, {
        workspaceId: "w", userId: "u", batchId: state.batchId, dossierId: "folder", responsibleUserId: "u", fiscalYear: "2026-2027",
        rows: values(state),
        onRowResult: async ({ contractId, contract }) => {
          await saveContractImportRow("w", "u", state.batchId!, { ...rowsById.get(contractId)!, importedContractId: contract?.id }, { confirmContractId: contractId });
        }
      });
      console.info(`Import fixture ${count}: ${Math.round(performance.now() - started)} ms`);
      expect(result.failures).toEqual([]);
      expect(result.interrupted).toBeUndefined();
      expect(result.contracts).toHaveLength(count);
      expect(maxProgressWrite).toBeLessThan(10_000); // No full draft/history write per row.
      expect((await loadContractImportDraft("w", "u"))?.editableRows.every(row => row.importedContractId)).toBe(true);
    }
    expect(contracts.size).toBe(151);
    expect((await loadImportBatches("w", "u")).map(batch => batch.entries.length).sort((a, b) => a - b)).toEqual([51, 100]);
    expect(Object.keys(localStorage).some(key => key.startsWith("contract_import_"))).toBe(false);
    console.info(`Import fixture encrypted writes: ${bytes} bytes`);
  } finally { IDBObjectStore.prototype.put = put; }
}, 15_000);

it("archives only failed rows and their original errors, independently of other users and drafts", async () => {
  const { updatedAt: _timestamp, ...state } = draft(6);
  const [invalid, rejected, excluded, imported, skipped] = state.editableRows;
  invalid.nif = "123";
  rejected.importError = "Échec de l’enregistrement.";
  excluded.nif = "12";
  excluded.excluded = true;
  imported.importedContractId = "saved";
  skipped.nif = rejected.nif;
  const validated = validateImportEditableRows(state.editableRows);
  await saveImportReport("w", "u", state, validated, "Lot A");
  await saveImportReport("w", "u", state, validated, "Lot A");
  const reports = await listImportReports("w", "u");
  expect(reports).toHaveLength(1);
  expect(reports[0].issues.map(issue => [issue.rowNumber, issue.messages])).toEqual([
    [2, ["Le NIF doit contenir 10 chiffres."]], [3, [rejected.importError]]
  ]);
  const source = await loadReportSource("w", "u", reports[0].id);
  expect(source?.editableRows).toEqual([invalid, rejected]);
  expect(parsePastedContractTable(source!.clipboardText).rows).toHaveLength(2);
  expect(await listImportReports("other", "u")).toEqual([]);
  expect(await loadReportSource("w", "other", reports[0].id)).toBeUndefined();
  expect(await loadContractImportDraft("w", "u")).toBeNull();

  const other = draft(2, "second-batch");
  other.editableRows[1].nif = "321";
  await saveImportReport("w", "u", other, validateImportEditableRows(other.editableRows), "Lot B");
  expect((await listImportReports("w", "u")).map(report => report.dossier)).toEqual(["Lot B", "Lot A"]);
});
