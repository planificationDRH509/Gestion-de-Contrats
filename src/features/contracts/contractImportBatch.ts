import { ImportStorageError, importRowKey, withImportStorage, type ImportRecord } from "../../data/local/contractImportStorage";
import { withBrowserLock } from "../../lib/browserLock";
import { LEGACY_DRAFT } from "../../lib/drafts";
import type { DataProvider } from "../../data/dataProvider";
import type { Applicant, Contract, UpdateContractInput } from "../../data/types";
import { readSkippedContractIds } from "../../data/local/skipDuplicateContract";

export type ImportBatchEntry = {
  rowId: string;
  sequence?: number;
  before: Contract | null;
  beforeApplicant?: Applicant;
  after?: Contract;
  afterApplicant?: Applicant;
  undoStarted?: boolean;
  restored?: Contract;
  undone?: boolean;
};
export type ImportBatch = { id: string; workspaceId: string; userId: string; createdAt: string; entries: ImportBatchEntry[] };
function key(workspaceId: string, userId: string, batchId: string) { return `contract_import_batch:${workspaceId}:${userId}:${batchId}`; }
type BatchMetadata = Omit<ImportBatch, "entries"> & { recordType: "batch"; nextSequence: number };
export async function loadImportBatch(workspaceId: string, userId: string, batchId: string): Promise<ImportBatch | null> {
  const batchKey = key(workspaceId, userId, batchId);
  return withImportStorage(async store => {
    const metadata = await store.read<BatchMetadata>(batchKey);
    if (!metadata) return null;
    const { recordType: _type, ...batch } = metadata;
    return { ...batch, entries: (await store.list<ImportBatchEntry>(`${batchKey}:row:`)).map(item => item.value).sort((a, b) => (a.sequence ?? 0) - (b.sequence ?? 0)) };
  });
}
export async function loadImportBatches(workspaceId: string, userId: string): Promise<ImportBatch[]> {
  const prefix = `contract_import_batch:${workspaceId}:${userId}:`;
  return withImportStorage(async store => {
    const records = await store.list<BatchMetadata | ImportBatchEntry>(prefix);
    return records.flatMap(({ key: batchKey, value }) => {
      if (!("recordType" in value) || value.recordType !== "batch") return [];
      const { recordType: _type, ...metadata } = value;
      return [{ ...metadata, entries: records.filter(item => item.key.startsWith(`${batchKey}:row:`)).map(item => item.value as ImportBatchEntry).sort((a, b) => (a.sequence ?? 0) - (b.sequence ?? 0)) }];
    }).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  });
}
export async function loadImportEntry(workspaceId: string, userId: string, batchId: string, rowId: string) {
  return withImportStorage(store => store.read<ImportBatchEntry>(importRowKey(key(workspaceId, userId, batchId), rowId)));
}
export async function recordImportEntry(workspaceId: string, userId: string, batchId: string, rowId: string, values: Partial<ImportBatchEntry>, additional: ImportRecord[] = []) {
  return recordImportEntries(workspaceId, userId, batchId, [{ rowId, values }], additional);
}

/** Journal the whole group before saving any of its contracts. On replay the first snapshots win. */
export async function recordImportEntries(workspaceId: string, userId: string, batchId: string,
  rows: { rowId: string; values: Partial<ImportBatchEntry> }[], additional: ImportRecord[] = []) {
  const batchKey = key(workspaceId, userId, batchId);
  await withImportStorage(async store => {
    const keys = rows.map(row => importRowKey(batchKey, row.rowId));
    const entries = keys.length === 1 ? [await store.read<ImportBatchEntry>(keys[0])] : await store.readMany<ImportBatchEntry>(keys);
    const records = [...additional];
    const metadata = entries.some(entry => !entry)
      ? await store.read<BatchMetadata>(batchKey) ?? { id: batchId, workspaceId, userId, createdAt: new Date().toISOString(), recordType: "batch", nextSequence: 0 }
      : undefined;
    rows.forEach(({ rowId, values }, index) => {
      const entry = entries[index];
      const next = { ...values };
      if (entry) {
        delete next.before;
        delete next.beforeApplicant;
      }
      records.push({ key: keys[index], value: entry ? { ...entry, ...next, sequence: entry.sequence }
        : { rowId, before: null, ...next, sequence: metadata!.nextSequence++ } });
    });
    if (metadata) records.push({ key: batchKey, value: metadata });
    await store.write(records);
  });
}

const contractFields = ["id", "workspaceId", "applicantId", "dossierId", "status", "gender", "firstName", "lastName", "nif", "ninu", "address", "position", "assignment", "salaryNumber", "durationMonths", "annee_fiscale", "commentaire", "createdBy", "deletedAt"] as const;
const applicantFields = ["id", "workspaceId", "gender", "firstName", "lastName", "nif", "ninu", "address", "phone", "deletedAt"] as const;
const equalValue = (a: unknown, b: unknown) => (a ?? "") === (b ?? "");
export function sameImportContract(a: Contract, b: Contract, checkDate = true) {
  const dateChangedByUser = !checkDate && Date.parse(a.createdAt) !== Date.parse(b.createdAt) &&
    a.auditHistory?.entries.some(entry => entry.changes.some(change => change.field === "createdAt"));
  return JSON.stringify(a.identifierAlerts ?? []) === JSON.stringify(b.identifierAlerts ?? []) &&
    JSON.stringify(a.documentAlerts ?? []) === JSON.stringify(b.documentAlerts ?? []) && !dateChangedByUser && contractFields.every(field => equalValue(a[field], b[field])) &&
    (!checkDate || Date.parse(a.createdAt) === Date.parse(b.createdAt)) &&
    (a.draftId || LEGACY_DRAFT.id) === (b.draftId || LEGACY_DRAFT.id) &&
    (a.ministerId || "") === (b.ministerId || "") &&
    JSON.stringify((a.tags ?? []).map(tag => tag.id).sort()) === JSON.stringify((b.tags ?? []).map(tag => tag.id).sort());
}
function sameApplicant(a: Applicant, b: Applicant) { return applicantFields.every(field => equalValue(a[field], b[field])); }
function restoreValues(before: Contract): UpdateContractInput {
  return {
    id: before.id, workspaceId: before.workspaceId, applicantId: before.applicantId,
    dossierId: before.dossierId ?? null, status: before.status, gender: before.gender,
    firstName: before.firstName, lastName: before.lastName, nif: before.nif, ninu: before.ninu ?? null,
    address: before.address, position: before.position, assignment: before.assignment,
    salaryNumber: before.salaryNumber, durationMonths: before.durationMonths,
    annee_fiscale: before.annee_fiscale ?? null, createdAt: before.createdAt, commentaire: before.commentaire ?? null
  };
}

export async function undoContractImport(provider: Pick<DataProvider, "contracts" | "applicants" | "dossiers">, workspaceId: string, userId: string, batchId: string) {
  return withBrowserLock(`contract-import-run:${workspaceId}`, () => undoImport(provider, workspaceId, userId, batchId));
}
async function undoImport(provider: Pick<DataProvider, "contracts" | "applicants" | "dossiers">, workspaceId: string, userId: string, batchId: string) {
  const batch = await loadImportBatch(workspaceId, userId, batchId);
  if (!batch || batch.workspaceId !== workspaceId || batch.userId !== userId) throw new Error("Lot introuvable.");
  const undoneRowIds: string[] = [];
  const errors: string[] = [];
  for (const entry of [...batch.entries].reverse()) {
    if (!entry.after || entry.undone) continue;
    try {
      if (!entry.before && readSkippedContractIds(workspaceId).has(entry.after.id)) {
        entry.undone = true;
        await recordImportEntry(workspaceId, userId, batchId, entry.rowId, entry);
        undoneRowIds.push(entry.rowId);
        continue;
      }
      const current = await provider.contracts.getById(entry.after.id);
      const applicant = entry.beforeApplicant && entry.afterApplicant ? await provider.applicants.getById(entry.afterApplicant.id) : null;
      const applicantRestored = Boolean(applicant && entry.beforeApplicant && sameApplicant(applicant, entry.beforeApplicant));
      if (entry.beforeApplicant && entry.afterApplicant && (!applicant ||
        (!sameApplicant(applicant, entry.afterApplicant) && !(entry.undoStarted && applicantRestored)))) {
        throw new Error("La fiche d’identification a été modifiée après l’import.");
      }
      const alreadyRestored = entry.before && entry.undoStarted && current && (sameImportContract(current, entry.before) || Boolean(entry.restored && sameImportContract(current, entry.restored)));
      if (!alreadyRestored && current && !sameImportContract(current, entry.after, Boolean(entry.before))) {
        throw new Error("Le contrat a été modifié après l’import.");
      }
      if (!current && (entry.before || !entry.undoStarted)) throw new Error("Le contrat a été supprimé après l’import.");
      if (entry.before?.dossierId) {
        const folder = await provider.dossiers.getById(entry.before.dossierId);
        if (!folder || folder.deletedAt) throw new Error("Le dossier d’origine n’existe plus.");
      }
      entry.undoStarted = true;
      await recordImportEntry(workspaceId, userId, batchId, entry.rowId, entry); // Durable intent before either write, including a lost response.
      if (current && !alreadyRestored) {
        if (entry.before) {
          entry.restored = await provider.contracts.update(restoreValues(entry.before), current);
          await recordImportEntry(workspaceId, userId, batchId, entry.rowId, entry);
        } else await provider.contracts.softDelete(current.id, workspaceId, current);
      }
      if (applicant && entry.beforeApplicant && !applicantRestored) {
        const before = entry.beforeApplicant;
        await provider.applicants.upsert({ id: before.id, workspaceId, gender: before.gender, firstName: before.firstName,
          lastName: before.lastName, nif: before.nif, ninu: before.ninu ?? null, phone: before.phone ?? null,
          address: before.address, createdBy: before.createdBy, expectedUpdatedAt: applicant.updatedAt });
      }
      entry.undone = true;
      await recordImportEntry(workspaceId, userId, batchId, entry.rowId, entry);
      await withImportStorage(store => store.write([], [`contract_import_request:${workspaceId}:${entry.rowId}`]));
      undoneRowIds.push(entry.rowId);
    } catch (error) {
      errors.push(`${entry.after.firstName} ${entry.after.lastName} : ${error instanceof Error ? error.message : "Annulation impossible."}`);
      if (error instanceof ImportStorageError) break;
    }
  }
  return { undoneRowIds, errors };
}
