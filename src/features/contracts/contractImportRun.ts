import { parseCommentArray, readComments, userComment, systemComment, writeComments } from "../../lib/comments";
import { ImportStorageError, importStorageFailure, withImportStorage, type ImportRecord } from "../../data/local/contractImportStorage";
import { withBrowserLock } from "../../lib/browserLock";
import { migrateLegacyDraft } from "../../lib/drafts";
import { creationDraftId, readDraftsCache } from "../settings/draftsCache";
import { readSalaryGridCache } from "../salary-grid/salaryGridCache";
import { loadImportEntry, recordImportEntries, recordImportEntry } from "./contractImportBatch";
import type { DataProvider } from "../../data/dataProvider";
import type { Contract, CreateContractInput, UpdateContractInput, UpsertApplicantInput } from "../../data/types";
import { identityDigits, FiscalYearDuplicateError } from "../../data/contractIdentity";
import { readSkippedContractIds } from "../../data/local/skipDuplicateContract";
import { getContractFiscalYear } from "../../lib/contractDateFilters";
import { formatFirstName, formatLastName } from "../../lib/format";
import { createId } from "../../lib/uuid";
import { migrateLegacyContract, readMinistersCache } from "../settings/ministersCache";
import { getContractImportIdentityIssues, indexImportDuplicates, type ContractImportDraft } from "./contractImport";

export type ContractImportProgress = { phase: "applicants" | "contracts"; completed: number; total: number };
export type ImportRowResult = { contractId: string; contract?: Contract; error?: string; skipped?: boolean };
export type ImportRunInput = {
  workspaceId: string;
  batchId?: string;
  userId?: string;
  userName?: string;
  dossierId: string | null;
  responsibleUserId: string;
  fiscalYear: string;
  rows: ContractImportDraft[];
  onProgress?: (progress: ContractImportProgress) => void;
  onDossierCreated?: (dossierId: string) => void | Promise<void>;
  onGroupResult?: (results: ImportRowResult[]) => Promise<void>;
  onRowResult?: (result: ImportRowResult) => void | Promise<void>;
};

type ImportProvider = Pick<DataProvider, "applicants" | "contracts" | "dossiers">;

export async function loadImportContracts(provider: Pick<DataProvider, "contracts">, workspaceId: string) {
  return (await provider.contracts.list({ workspaceId, all: true, dateFilterMode: "all", sort: "createdAt_desc" })).items;
}

// Persist the exact request before sending it. A retry after an unknown outcome
// reuses both the same ID and payload, even if the response was lost.
function journalKey(workspaceId: string, id: string) { return `contract_import_request:${workspaceId}:${id}`; }
type ImportRequest = CreateContractInput & { duplicateUpdate?: UpdateContractInput; applicantUpdate?: UpsertApplicantInput };
export async function readImportRequest(workspaceId: string, id: string): Promise<ImportRequest | null> {
  return withImportStorage(async store => {
    const request = await store.read<ImportRequest>(journalKey(workspaceId, id));
    return request ? migrateLegacyDraft(migrateLegacyContract(request)) : null;
  });
}
export async function loadImportRequests(workspaceId: string): Promise<Map<string, ImportRequest>> {
  return withImportStorage(async store => new Map<string, ImportRequest>((await store.list<ImportRequest>(`contract_import_request:${workspaceId}:`))
    .map(({ value }) => [value.id!, migrateLegacyDraft(migrateLegacyContract(value))])));
}
export async function confirmImportReceipt(workspaceId: string, id: string) {
  await withImportStorage(store => store.write([], [journalKey(workspaceId, id)]));
}

async function saveRequest(input: ImportRequest) {
  await withImportStorage(store => store.write([{ key: journalKey(input.workspaceId, input.id!), value: input }]));
}

// The system entry is part of the journaled request. Its ID identifies this
// replacement even if another comment was posted before the retry.
function replacementNote(request: ImportRequest) {
  const entries = parseCommentArray(request.duplicateUpdate?.commentaire ?? "");
  const note = entries?.[entries.length - 1];
  return note?.kind === "system" ? note : undefined;
}

async function duplicateUpdateApplied(provider: ImportProvider, contract: Contract | null | undefined, request: ImportRequest) {
  const patch = request.duplicateUpdate;
  if (!contract || contract.deletedAt || !patch || contract.workspaceId !== request.workspaceId ||
    Date.parse(contract.createdAt) !== Date.parse(patch.createdAt!)) return false;
  if (patch.commentaire !== undefined && contract.commentaire !== patch.commentaire) {
    const note = replacementNote(request);
    if (!note || !readComments(contract.commentaire).some(entry => entry.id === note.id)) return false;
  }
  if (contract.dossierId === patch.dossierId) return true;
  if (!patch.dossierId) return false;
  const dossier = await provider.dossiers.getById(patch.dossierId);
  return dossier?.workspaceId === request.workspaceId && dossier.id === contract.dossierId;
}

function previousContractNote(contract: Contract) {
  const values = [
    ["Contrat", contract.id], ["Nom", contract.lastName], ["Prénom", contract.firstName],
    ["Sexe", contract.gender], ["NIF", contract.nif || contract.applicantId], ["NINU", contract.ninu],
    ["Adresse", contract.address], ["Poste", contract.position], ["Affectation", contract.assignment],
    ["Salaire", contract.salaryNumber], ["Durée (mois)", contract.durationMonths],
    ["Année fiscale", getContractFiscalYear(contract)], ["Étape", contract.status],
    ["Dossier", contract.dossierId], ["Créé le", contract.createdAt], ["Modifié le", contract.updatedAt],
    ["Responsable", contract.createdBy], ["Ministre", contract.minister?.fullName || contract.ministerId]
  ];
  return ["Ancien contrat remplacé à l’import", ...values.map(([label, value]) => `${label} : ${value ?? "—"}`)].join("\n");
}

export async function runContractImport(provider: ImportProvider, input: ImportRunInput) {
  return withBrowserLock(`contract-import-run:${input.workspaceId}`, () => runImport(provider, input));
}

async function runImport(provider: ImportProvider, input: ImportRunInput) {
  const drafts = readDraftsCache();
  const salaryGrid = readSalaryGridCache() ?? [];
  const registry = readMinistersCache();
  const minister = registry?.ministers.find(m => m.id === registry.currentMinisterId);
  const { workspaceId, responsibleUserId, fiscalYear, onRowResult, onProgress } = input;
  const preparedIds = new Set<string>();
  const record = async (rowId: string, values: Parameters<typeof recordImportEntry>[4], additional: ImportRecord[] = []) => {
    if (input.batchId && input.userId) {
      await recordImportEntry(workspaceId, input.userId, input.batchId, rowId, values, additional);
      preparedIds.add(rowId);
    }
  };
  const receipt = async (rowId: string, contract: Contract, plannedComments?: string | null) => {
    const previous = !preparedIds.has(rowId) && input.batchId && input.userId
      ? await loadImportEntry(workspaceId, input.userId, input.batchId, rowId) : undefined;
    if (preparedIds.has(rowId) || previous) {
      // On recovery do not turn an intervening edit into our own undo snapshot.
      const person = requests.get(rowId)?.applicantUpdate;
      const before = previous?.beforeApplicant;
      const expected = before && person && !previous?.afterApplicant ? {
        ...before, ...person, id: person.nif || before.id, firstName: formatFirstName(person.firstName),
        lastName: formatLastName(person.lastName), phone: person.phone?.trim() || null,
        ninu: person.ninu?.trim() || null, deletedAt: null
      } : undefined;
      const after = plannedComments === undefined ? contract : { ...contract, commentaire: plannedComments };
      await record(rowId, { after: previous?.after ?? after, ...(expected ? { afterApplicant: expected } : {}) });
    }
    await onRowResult?.({ contractId: rowId, contract });
    onProgress?.({ phase: "contracts", completed: contracts.length + skipped.length, total: rows.length });
  };
  const rows = input.rows.map(row => ({ ...row, contractId: row.contractId || createId() }));
  const contracts: Contract[] = [];
  const failures: ImportRowResult[] = [];
  const skipped: ImportRowResult[] = [];
  const ignore = async (contractId: string) => {
    const result = { contractId, skipped: true };
    skipped.push(result);
    await onRowResult?.(result);
    await confirmImportReceipt(workspaceId, contractId);
  };
  if (!rows.length) return { contracts, failures, skipped, interrupted: undefined };
  const [applicants, previousContracts] = await Promise.all([
    provider.applicants.findManyByNifOrNinu(workspaceId, rows.map(row => row.nif), rows.flatMap(row => row.ninu ? [row.ninu] : [])),
    loadImportContracts(provider, workspaceId)
  ]);
  const recovered = new Map(previousContracts.map(contract => [contract.id, contract]));
  // getByIds also finds a saved request that was omitted by a stale list.
  const requests = await loadImportRequests(workspaceId);
  const attemptedIds = rows.filter(row => requests.has(row.contractId)).map(row => row.contractId);
  if (attemptedIds.length) {
    for (const contract of await provider.contracts.getByIds(attemptedIds, workspaceId)) recovered.set(contract.id, contract);
  }
  const skippedContractIds = readSkippedContractIds(workspaceId);
  const pending: typeof rows = [];
  for (const row of rows) {
    if (skippedContractIds.has(row.contractId)) { await ignore(row.contractId); continue; }
    const request = requests.get(row.contractId);
    if (request?.duplicateUpdate) { pending.push(row); continue; } // An existing ID alone is never an update receipt.
    const contract = recovered.get(row.contractId);
    if (!contract) { pending.push(row); continue; }
    if (contract.deletedAt || contract.workspaceId !== workspaceId || identityDigits(contract.nif || contract.applicantId) !== identityDigits(row.nif) || getContractFiscalYear(contract) !== fiscalYear) {
      const failure = { contractId: row.contractId, error: `Ligne ${row.sourceRowNumber ?? ""} : la référence de reprise correspond à un autre contrat.` };
      failures.push(failure);
      await onRowResult?.(failure);
      continue;
    }
    contracts.push(contract);
    await receipt(row.contractId, contract);
  }
  const issues = getContractImportIdentityIssues(pending.map(row => row.duplicateResolution?.action === "keep" ? { nif: "", ninu: null } : row), applicants);
  const seenNifs = new Set<string>();
  const blockedIds = new Set<string>();
  const applicantsByNif = new Map<string, typeof applicants[number]>();
  for (const applicant of applicants) {
    const key = identityDigits(applicant.nif || applicant.id);
    if (!applicantsByNif.has(key)) applicantsByNif.set(key, applicant);
  }
  const duplicateFor = indexImportDuplicates(previousContracts, fiscalYear);
  for (const [index, row] of pending.entries()) {
    const key = identityDigits(row.nif);
    const errors = [...issues[index].errors];
    const duplicate = duplicateFor(row);
    if ((duplicate && !row.duplicateResolution) || (key && seenNifs.has(key))) {
      blockedIds.add(row.contractId);
      await ignore(row.contractId);
      continue;
    }
    if (key) seenNifs.add(key);
    if (row.duplicateResolution && (!duplicate || duplicate.id !== row.duplicateResolution.contractId)) errors.push("Le contrat en doublon a changé. Choisissez à nouveau le contrat à conserver.");
    const request = requests.get(row.contractId);
    if (request && (request.annee_fiscale !== fiscalYear || identityDigits(request.nif) !== key)) errors.push("Les références de cette ligne ne correspondent plus à la tentative précédente.");
    if (errors.length) {
      blockedIds.add(row.contractId);
      const failure = { contractId: row.contractId, error: `Ligne ${row.sourceRowNumber ?? index + 1} : ${errors.join(" ")}` };
      failures.push(failure);
      await onRowResult?.(failure);
    }
  }
  let dossierId = input.dossierId;
  let createdDossierId: string | null = null;
  const dossierJournalKey = `contract_import_dossier:${workspaceId}:${rows[0].contractId}`;
  let uncertainOutcome = false;
  let interrupted: string | undefined;
  const ready = pending.filter(row => !blockedIds.has(row.contractId));
  type Row = typeof ready[number];
  const buildRequest = (row: Row): CreateContractInput => {
    const draftId = creationDraftId({ ...row, annee_fiscale: fiscalYear }, drafts, salaryGrid);
    return {
      ...(draftId ? { draftId } : {}),
      ...(minister ? { ministerId: minister.id, minister } : {}),
      id: row.contractId, workspaceId, annee_fiscale: fiscalYear, applicantId: row.nif, dossierId,
      status: "saisie", gender: row.gender, firstName: row.firstName, lastName: row.lastName,
      nif: row.nif, ninu: row.ninu, address: row.address, position: row.position, assignment: row.assignment,
      salaryNumber: row.salaryNumber, salaryText: row.salaryText, durationMonths: row.durationMonths,
      commentaire: row.commentaire?.trim() && row.duplicateResolution?.action !== "keep"
        ? writeComments([input.userId ? userComment(row.commentaire, { id: input.userId, name: input.userName }) : systemComment(row.commentaire)])
        : null,
      createdBy: responsibleUserId
    };
  };
  const buildApplicant = (row: Row): UpsertApplicantInput | undefined => {
    if (row.duplicateResolution?.action === "keep") return;
    const existing = applicantsByNif.get(identityDigits(row.nif));
    return {
      id: existing?.id, workspaceId, gender: row.gender, firstName: row.firstName, lastName: row.lastName,
      nif: row.nif, ninu: row.ninu, address: row.address, phone: row.phone,
      createdBy: existing ? existing.createdBy : responsibleUserId
    };
  };
  // The local journal can commit several server batches together. The outbox
  // still sends and acknowledges at most 50 pairs per request.
  let localGroupSize = 200;
  for (let index = 0; index < ready.length; index++) {
    const row = ready[index];
    let request = requests.get(row.contractId);
    try {
      // Recover a lost acknowledgement before writing anything again.
      if (request && !preparedIds.has(row.contractId)) {
        let saved: Contract | null;
        try { saved = await provider.contracts.getById(request.duplicateUpdate?.id ?? row.contractId); }
        catch (error) { uncertainOutcome = true; throw error; }
        if (saved && (!request.duplicateUpdate || await duplicateUpdateApplied(provider, saved, request))) {
          contracts.push(saved);
          await receipt(row.contractId, saved, request.duplicateUpdate?.commentaire);
          continue;
        }
        dossierId = request.dossierId ?? dossierId;
      }
      const existing = applicantsByNif.get(identityDigits(row.nif));
      if (!request) {
        const duplicate = row.duplicateResolution ? duplicateFor(row) : undefined;
        // Keep a snapshot before the shared applicant record is updated.
        const oldNote = duplicate && row.duplicateResolution?.action === "replace" ? previousContractNote(duplicate) : "";
        onProgress?.({ phase: "applicants", completed: contracts.length, total: rows.length });
        if (!dossierId) {
          const baseName = `${rows[0].lastName} ${rows[0].firstName}`.trim();
          const names = new Set((await provider.dossiers.list(workspaceId)).filter(dossier => !dossier.deletedAt).map(dossier => dossier.name.toLocaleLowerCase()));
          let name = baseName;
          for (let suffix = 2; names.has(name.toLocaleLowerCase()); suffix++) name = `${baseName} (${suffix})`;
          const requestedId = await withImportStorage(async store => {
            const id = await store.read<string>(dossierJournalKey) || createId();
            await store.write([{ key: dossierJournalKey, value: id }]);
            return id;
          });
          const previous = await provider.dossiers.getById(requestedId);
          const dossierInput = { id: requestedId, workspaceId, name, createdBy: responsibleUserId };
          const dossier = previous && !previous.deletedAt ? previous : await provider.dossiers.create(dossierInput);
          dossierId = dossier.id;
          // Some providers reuse an existing same-name folder. Never delete it.
          if (dossier.id === requestedId) createdDossierId = dossier.id;
          await input.onDossierCreated?.(dossier.id);
        }
        if (!duplicate && input.batchId && input.userId && provider.contracts.importCreations) {
          const group: Row[] = [];
          for (const next of ready.slice(index, index + localGroupSize)) {
            if (next.duplicateResolution || requests.has(next.contractId)) break;
            group.push(next);
          }
          if (group.length) {
            const creations = group.map(next => ({ contract: buildRequest(next), applicant: buildApplicant(next)! }));
            await recordImportEntries(workspaceId, input.userId, input.batchId, group.map(next => ({
              rowId: next.contractId, values: { before: null, beforeApplicant: applicantsByNif.get(identityDigits(next.nif)) }
            })), creations.map(({ contract, applicant }) => ({
              key: journalKey(workspaceId, contract.id!), value: { ...contract, applicantUpdate: applicant }
            })));
            let saved;
            try {
              saved = await provider.contracts.importCreations(creations.map(({ contract, applicant }) => ({
                contract: { ...contract, skipFiscalYearDuplicate: true }, applicant: { ...applicant, importContractId: contract.id }
              })));
            } catch (error) {
              // A failed commit has an unknown outcome. Retain every request for recovery.
              throw new ImportStorageError(error);
            }
            if (saved) {
              await recordImportEntries(workspaceId, input.userId, input.batchId, saved.map(({ applicant, contract }) => ({
                rowId: contract.id, values: { after: contract, afterApplicant: applicant }
              })));
              const ignored = readSkippedContractIds(workspaceId);
              const results: ImportRowResult[] = [];
              for (const { contract } of saved) {
                if (ignored.has(contract.id)) await ignore(contract.id);
                else {
                  contracts.push(contract);
                  results.push({ contractId: contract.id, contract });
                }
              }
              if (input.onGroupResult && results.length) await input.onGroupResult(results);
              else for (const result of results) await onRowResult?.(result);
              index += group.length - 1;
              onProgress?.({ phase: "contracts", completed: contracts.length + skipped.length, total: rows.length });
              continue;
            }
            // A rejected snapshot has published no rows. Narrow the group
            // before falling back so one conflict cannot slow 200 creations.
            if (group.length > 50) {
              localGroupSize = 50;
              index--;
              continue;
            }
            // Preflight rejected the snapshot. Reuse the exact journal for the individual retries.
            for (const { contract, applicant } of creations) {
              requests.set(contract.id!, { ...contract, applicantUpdate: applicant });
              preparedIds.add(contract.id!);
            }
            index--;
            continue;
          }
        }
        request = buildRequest(row);
        if (duplicate) {
          const refreshedAt = new Date().toISOString();
          request.duplicateUpdate = row.duplicateResolution?.action === "keep"
            ? { id: duplicate.id, workspaceId, dossierId, annee_fiscale: fiscalYear, createdAt: refreshedAt }
            : {
                id: duplicate.id, workspaceId, dossierId, annee_fiscale: fiscalYear, createdAt: refreshedAt, status: "saisie",
                gender: row.gender, firstName: row.firstName, lastName: row.lastName,
                nif: row.nif, ninu: row.ninu, address: row.address, position: row.position,
                assignment: row.assignment, salaryNumber: row.salaryNumber, durationMonths: row.durationMonths,
                commentaire: writeComments([
                  ...readComments(duplicate.commentaire, duplicate.auditHistory),
                  ...readComments(request.commentaire),
                  systemComment(oldNote)
                ])
              };
        }
        request.applicantUpdate = buildApplicant(row);
        if (input.batchId && input.userId) {
          await record(row.contractId, { before: duplicate ?? null, beforeApplicant: request.applicantUpdate ? existing : undefined }, [{ key: journalKey(workspaceId, row.contractId), value: request }]);
        } else await saveRequest(request);
      }
      if (request.applicantUpdate) {
        try {
          const savedApplicant = await provider.applicants.upsert({ ...request.applicantUpdate,
            ...(!request.duplicateUpdate ? { importContractId: row.contractId } : {}) });
          await record(row.contractId, { afterApplicant: savedApplicant });
        }
        catch (error) {
          throw error;
        }
      }
      let contract: Contract;
      try {
        if (request.duplicateUpdate) {
          const current = await provider.contracts.getById(request.duplicateUpdate.id);
          if (!current || current.deletedAt || current.workspaceId !== workspaceId ||
            identityDigits(current.nif || current.applicantId) !== identityDigits(row.nif) || getContractFiscalYear(current) !== fiscalYear) {
            throw new Error("Le contrat en doublon n’est plus disponible pour cet import.");
          }
          const patch = { ...request.duplicateUpdate };
          const note = replacementNote(request);
          if (note) {
            const existing = readComments(current.commentaire, current.auditHistory);
            const ids = new Set(existing.map(entry => entry.id));
            const additions = [...readComments(request.commentaire), note].filter(entry => !ids.has(entry.id));
            patch.commentaire = writeComments([...existing, ...additions]);
          }
          contract = await provider.contracts.update(patch, current);
        } else {
          const { applicantUpdate: _applicant, duplicateUpdate: _duplicate, ...createInput } = request;
          contract = await provider.contracts.create({ ...createInput, skipFiscalYearDuplicate: true });
        }
      }
      catch (error) {
        const storageError = importStorageFailure(error);
        if (storageError) throw storageError;
        let saved: Contract | null;
        try { saved = await provider.contracts.getById(request.duplicateUpdate?.id ?? row.contractId); }
        catch {
          uncertainOutcome = true;
          throw error;
        }
        if (!saved || (request.duplicateUpdate && !await duplicateUpdateApplied(provider, saved, request))) {
          if (!request.duplicateUpdate) await confirmImportReceipt(workspaceId, row.contractId);
          throw error;
        }
        contract = saved;
      }
      if (readSkippedContractIds(workspaceId).has(contract.id)) {
        await ignore(row.contractId);
        continue;
      }
      contracts.push(contract);
      await receipt(row.contractId, contract, request.duplicateUpdate?.commentaire);
    } catch (error) {
      const storageError = importStorageFailure(error);
      if (storageError) { interrupted = storageError.message; uncertainOutcome = true; break; }
      if (error instanceof FiscalYearDuplicateError && !request?.duplicateUpdate) {
        await ignore(row.contractId);
        onProgress?.({ phase: "contracts", completed: contracts.length + skipped.length, total: rows.length });
        continue;
      }
      const failure = { contractId: row.contractId, error: `Ligne ${row.sourceRowNumber ?? ""} — ${error instanceof Error ? error.message : "Échec de l’enregistrement."}` };
      if (request?.duplicateUpdate) uncertainOutcome = true;
      failures.push(failure);
      try { await onRowResult?.(failure); }
      catch (storageError) {
        if (!(storageError instanceof ImportStorageError)) throw storageError;
        interrupted = storageError.message; uncertainOutcome = true; break;
      }
    }
    onProgress?.({ phase: "contracts", completed: contracts.length, total: rows.length });
  }
  if (createdDossierId && contracts.length === 0 && !uncertainOutcome) {
    try {
      const contents = await provider.contracts.list({ workspaceId, dossierId: createdDossierId, all: true, dateFilterMode: "all" });
      const createdDossier = await provider.dossiers.getById(createdDossierId);
      if (createdDossier?.id === createdDossierId && contents.total === 0 && contents.items.length === 0) {
        await provider.dossiers.delete(createdDossierId, workspaceId);
        await withImportStorage(store => store.write([], [dossierJournalKey]));
        await input.onDossierCreated?.("");
      }
    } catch { /* Keep the dossier when emptiness cannot be established. */ }
  }
  if (!interrupted && !uncertainOutcome && !failures.length) {
    await withImportStorage(store => store.write([], [dossierJournalKey]));
  }
  return { contracts, failures, skipped, interrupted };
}
