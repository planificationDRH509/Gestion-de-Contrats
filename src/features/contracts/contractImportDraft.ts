import { notifyReportChange } from "./contractImportReport";
import { createId } from "../../lib/uuid";
import { ImportStorageConflictError, importDraftIdentityKey, importRowKey, withImportStorage, type ImportRecord, type ImportStorage } from "../../data/local/contractImportStorage";
import { CONTRACT_IMPORT_FIELDS } from "./contractImport";
import type {
  ContractImportEditableField,
  ContractImportEditableRow,
  ContractImportMapping
} from "./contractImport";

const PREFIX = "contract_import_draft";

export type ContractImportDraftState = {
  clipboardText: string;
  defaultDurationMonths?: string;
  mapping: ContractImportMapping;
  editableRows: ContractImportEditableRow[];
  selectedRowIds: string[];
  bulkField: ContractImportEditableField;
  bulkValue: string;
  selectedDossierId: string;
  responsibleUserId: string;
  fiscalYear?: string;
  batchId?: string;
  updatedAt: string;
  revision?: string;
};

export function importDraftKey(workspaceId: string, userId: string, reportId?: string) {
  if (reportId) return `contract_import_report_draft:${workspaceId}:${userId}:${reportId}`;
  return `${PREFIX}:${workspaceId}:${userId}`;
}

type DraftMetadata = Omit<ContractImportDraftState, "editableRows"> & { rowIds: string[]; recordType: "draft" };

export async function loadContractImportDraft(workspaceId: string, userId: string, reportId?: string): Promise<ContractImportDraftState | null> {
  const key = importDraftKey(workspaceId, userId, reportId);
  return withImportStorage(store => readStoredDraft(store, key));
}

export async function readStoredDraft(store: ImportStorage, key: string) {
  const metadata = await store.read<DraftMetadata>(key);
  if (!metadata) return null;
  const rows = new Map((await store.list<ContractImportEditableRow>(`${key}:row:`)).map(item => [item.value.id, item.value]));
  const { rowIds, recordType: _type, ...state } = metadata;
  const editableRows = rowIds.map(id => {
    const row = rows.get(id);
    if (!row) throw new Error("Une ligne du brouillon est introuvable.");
    return row;
  });
  return { ...state, editableRows };
}

export async function saveContractImportDraft(workspaceId: string, userId: string, state: Omit<ContractImportDraftState, "updatedAt">, expectedRevision?: string | null, reportId?: string) {
  const key = importDraftKey(workspaceId, userId, reportId);
  const { editableRows, ...metadata } = state;
  const revision = await withImportStorage(async store => {
    const metadataBefore = await store.read<DraftMetadata>(key);
    if (expectedRevision !== undefined && (metadataBefore?.revision ?? null) !== expectedRevision) throw new ImportStorageConflictError();
    const revision = createId();
    const previous = new Map((await store.list<ContractImportEditableRow>(`${key}:row:`)).map(item => [item.key, item.value]));
    const records: ImportRecord[] = [{ key, value: { ...metadata, rowIds: editableRows.map(row => row.id), recordType: "draft", updatedAt: new Date().toISOString(), revision } },
      { key: importDraftIdentityKey(key), value: { batchId: metadata.batchId, revision } }];
    for (const row of editableRows) {
      const rowKey = importRowKey(key, row.id);
      const saved = previous.get(rowKey);
      const value = saved?.contractId === row.contractId && saved?.importedContractId && !row.importedContractId && !row.excluded ? saved : row;
      if (JSON.stringify(saved) !== JSON.stringify(value)) records.push({ key: rowKey, value });
      previous.delete(rowKey);
    }
    if (reportId) records.push({ key: `${key}:change`, value: revision });
    await store.write(records, [...previous.keys()]);
    return revision;
  });
  if (reportId) notifyReportChange();
  return revision;
}

// Import progress changes one row; it never rewrites the pasted source or the other rows.
export async function saveContractImportRow(workspaceId: string, userId: string, batchId: string, row: ContractImportEditableRow, options: { revision?: string | null; confirmContractId?: string; reportId?: string } = {}) {
  return saveContractImportRows(workspaceId, userId, batchId, [{ row, confirmContractId: options.confirmContractId }], options);
}

export async function saveContractImportRows(workspaceId: string, userId: string, batchId: string,
  receipts: { row: ContractImportEditableRow; confirmContractId?: string }[],
  options: { revision?: string | null; reportId?: string } = {}) {
  const key = importDraftKey(workspaceId, userId, options.reportId);
  await withImportStorage(async store => {
    const keys = receipts.map(({ row }) => importRowKey(key, row.id));
    const [identity, previous] = await Promise.all([
      store.read<{ batchId: string; revision?: string }>(importDraftIdentityKey(key)),
      store.readMany<ContractImportEditableRow>(keys)
    ]);
    if (identity?.batchId !== batchId || (options.revision !== undefined && (identity.revision ?? null) !== options.revision)) {
      throw new ImportStorageConflictError();
    }
    const records: ImportRecord[] = receipts.map(({ row }, i) => {
      if (!previous[i] || previous[i]?.contractId !== row.contractId) throw new ImportStorageConflictError();
      return { key: keys[i], value: row };
    });
    if (options.reportId) records.push({ key: `${key}:change`, value: createId() });
    await store.write(records, receipts.flatMap(({ confirmContractId }) =>
      confirmContractId ? [`contract_import_request:${workspaceId}:${confirmContractId}`] : []));
  });
  if (options.reportId) notifyReportChange();
}

export async function saveContractImportDossier(workspaceId: string, userId: string, batchId: string, selectedDossierId: string, reportId?: string) {
  const key = importDraftKey(workspaceId, userId, reportId);
  await withImportStorage(async store => {
    const metadata = await store.read<DraftMetadata>(key);
    if (!metadata || metadata.batchId !== batchId) throw new ImportStorageConflictError();
    const records: ImportRecord[] = [{ key, value: { ...metadata, selectedDossierId } }];
    if (reportId) records.push({ key: `${key}:change`, value: createId() });
    await store.write(records);
  });
  if (reportId) notifyReportChange();
}

export async function clearContractImportDraft(workspaceId: string, userId: string) {
  const key = importDraftKey(workspaceId, userId);
  await withImportStorage(async store => store.write([], [key, importDraftIdentityKey(key), ...(await store.list(`${key}:row:`)).map(item => item.key)]));
}

function mappingKey(workspaceId: string, userId: string, headers: string[]) {
  return `contract_import_mapping:${workspaceId}:${userId}:${JSON.stringify(headers.map(header => header.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase().replace(/\s+/g, " ")))}`;
}
export async function loadImportMapping(workspaceId: string, userId: string, headers: string[]) {
  return withImportStorage(async store => {
    const value = await store.read<ContractImportMapping>(mappingKey(workspaceId, userId, headers));
    return Array.isArray(value) && value.length === headers.length && value.every(field => CONTRACT_IMPORT_FIELDS.some(item => item.id === field)) ? value : null;
  });
}
export async function saveImportMapping(workspaceId: string, userId: string, headers: string[], mapping: ContractImportMapping) {
  await withImportStorage(async store => store.write([{ key: mappingKey(workspaceId, userId, headers), value: mapping }]));
}
