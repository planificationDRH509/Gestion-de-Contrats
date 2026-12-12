import "../../test/importStorage";
import { expect, it, vi } from "vitest";
import { buildImportEditableRows, inferImportMapping, parsePastedContractTable, validateImportEditableRows } from "./contractImport";
import { saveContractImportDraft } from "./contractImportDraft";
import { listImportReports, loadReportSource, saveImportReport } from "./contractImportReport";
import { holdReportEditor, pendingImportReports, synchronizeImportReports } from "./contractImportReportSync";

type Remote = NonNullable<Parameters<typeof synchronizeImportReports>[1]>;
type Record = Awaited<ReturnType<Remote["get"]>>;

it("backfills existing reports, retries a lost acknowledgement and preserves both concurrent edits", async () => {
  const server = new Map<string, Record>();
  let loseAck = true;
  const remote: Remote = {
    list: async () => new Map([...server].map(([id, row]) => [id, row.revision])),
    get: async id => structuredClone(server.get(id)!),
    put: vi.fn(async (document, revision, previous) => {
      const id = document.report.id;
      if (server.get(id)?.revision !== previous) return false;
      server.set(id, { document, revision });
      if (loseAck) { loseAck = false; throw new Error("connection lost"); }
      return true;
    })
  };
  const first = { workspaceId: "first-device", userId: "owner" };
  const second = { workspaceId: "second-device", userId: "owner" };
  const clipboardText = "NIF\tNom\tPrénom\tSexe\tSalaire\tPoste\tAffectation\n123\tPierre\tAnne\tFemme\t30000\tAgent\tMSPP";
  const table = parsePastedContractTable(clipboardText);
  const mapping = inferImportMapping(table.headers);
  const rows = buildImportEditableRows(table, mapping);
  await saveImportReport(first.workspaceId, first.userId, { clipboardText, mapping, editableRows: rows,
    selectedRowIds: [], bulkField: "assignment", bulkValue: "", selectedDossierId: "", responsibleUserId: "owner",
    batchId: "batch", fiscalYear: "2026-2027" }, validateImportEditableRows(rows), "Lot");
  expect(await pendingImportReports(first)).toBe(1);
  expect(await pendingImportReports(second)).toBe(0);
  await expect(synchronizeImportReports(first, remote)).rejects.toThrow("connection lost");
  expect(await pendingImportReports(first)).toBe(1);
  await synchronizeImportReports(first, remote);
  expect(await pendingImportReports(first)).toBe(0);
  expect(remote.put).toHaveBeenCalledTimes(1);
  await synchronizeImportReports(second, remote);
  const [report] = await listImportReports(second.workspaceId, second.userId);
  const source = (await loadReportSource(second.workspaceId, second.userId, report.id))!;
  const edit = (scope: typeof first, address: string) => saveContractImportDraft(scope.workspaceId, scope.userId, {
    ...source, editableRows: source.editableRows.map(row => ({ ...row, address }))
  }, null, report.id);
  await edit(first, "Jacmel");
  await edit(second, "Delmas");
  expect(await pendingImportReports(second)).toBe(1);
  await synchronizeImportReports(first, remote);
  const release = holdReportEditor(second, report.id);
  await synchronizeImportReports(second, remote);
  expect(await listImportReports(second.workspaceId, second.userId)).toHaveLength(1);
  release();
  await synchronizeImportReports(second, remote);
  await synchronizeImportReports(second, remote);
  await synchronizeImportReports(first, remote);
  expect([...server.values()].map(item => item.document.draft.editableRows[0].address).sort()).toEqual(["Delmas", "Jacmel"]);
  expect(await pendingImportReports(second)).toBe(0);
  expect(await listImportReports(first.workspaceId, first.userId)).toHaveLength(2);
  expect((await loadReportSource(second.workspaceId, second.userId, report.id))?.editableRows[0].address).toBe("Jacmel");
  expect((await listImportReports(first.workspaceId, first.userId)).some(item => item.dossier.includes("copie en conflit"))).toBe(true);
});
