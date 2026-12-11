import { withImportStorage } from "../../data/local/contractImportStorage";
import { createExcelClipboardText } from "../../lib/excelExport";
import { parsePastedContractTable, type ContractImportValidatedEditableRow } from "./contractImport";
import type { ContractImportDraftState } from "./contractImportDraft";

export type ReportDraft = Omit<ContractImportDraftState, "updatedAt" | "revision">;
export type ImportReport = {
  id: string;
  savedAt: string;
  dossier: string;
  fiscalYear: string;
  issues: { rowNumber: number; name: string; messages: string[] }[];
};

export function reportPrefix(workspaceId: string, userId: string) {
  return `contract_import_report:${workspaceId}:${userId}:`;
}

export async function saveImportReport(workspaceId: string, userId: string, draft: ReportDraft,
  validatedRows: ContractImportValidatedEditableRow[], dossier: string) {
  const validation = new Map(validatedRows.map(row => [row.id, row]));
  const issues: ImportReport["issues"] = [];
  const table = parsePastedContractTable(draft.clipboardText);
  const source = [table.headers];
  const editableRows = draft.editableRows.filter((row, index) => {
    const result = validation.get(row.id);
    if (!result || row.excluded || row.importedContractId || result.skipped) return false;
    const messages = [...new Set([...result.errors, ...(row.importError ? [row.importError] : [])])];
    if (!messages.length) return false;
    issues.push({ rowNumber: row.sourceRowNumber, name: [row.firstName, row.lastName].filter(Boolean).join(" "), messages });
    source.push(table.rows[index]);
    return true;
  });
  if (!issues.length) throw new Error("Aucune ligne en erreur à enregistrer.");
  const snapshot: ReportDraft = { ...draft, editableRows, clipboardText: createExcelClipboardText(source),
    selectedRowIds: editableRows.map(row => row.id), bulkField: "assignment", bulkValue: "" };
  // Identical saves reopen the same report without replacing its working copy.
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify([snapshot, issues])));
  const id = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
  const key = reportPrefix(workspaceId, userId) + id;
  await withImportStorage(async store => {
    if (await store.read(key)) return;
    const savedAt = new Date().toISOString();
    const report: ImportReport = { id, savedAt, dossier, fiscalYear: draft.fiscalYear ?? "", issues };
    await store.write([{ key, value: report }, { key: `source:${key}`, value: { ...snapshot, updatedAt: savedAt } }]);
  });
  notifyReportChange();
}

export function notifyReportChange() {
  window.dispatchEvent(new Event("import-report-changed"));
}

export function listImportReports(workspaceId: string, userId: string) {
  return withImportStorage(async store => (await store.list<ImportReport>(reportPrefix(workspaceId, userId)))
    .map(item => item.value).sort((a, b) => b.savedAt.localeCompare(a.savedAt)));
}

export function loadReportSource(workspaceId: string, userId: string, id: string) {
  return withImportStorage(store => store.read<ContractImportDraftState>(`source:${reportPrefix(workspaceId, userId)}${id}`));
}
