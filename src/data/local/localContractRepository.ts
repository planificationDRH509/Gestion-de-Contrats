import { migrateLegacyDraft } from "../../lib/drafts";
import { bindContractDraft, readDraftsCache } from "../../features/settings/draftsCache";
import { newEditTimestamp } from "../latestEdit";
import { resolveDossierId } from "./dossierAliases";
import { repairContractOutboxInDb } from "./repairContractOutbox";
import { institutionAssignmentProjector } from './referenceOverlay';
import { sameImportContract } from "../../features/contracts/contractImportBatch";
import { assertContractDuration } from "../../lib/contractDuration";
import { bindContractMinister, migrateLegacyContract, readMinistersCache } from "../../features/settings/ministersCache";
import { numberToFrenchWords } from "../../lib/numberToFrenchWords";
import { assertNoFiscalYearDuplicate, identityDigits } from "../contractIdentity";
import { needsPrintCorrection } from "../contractPrintStatus";
import { genderedTitle, type SalaryGridEntry } from "../../features/salary-grid/salaryGrid";
import { getStoredFiscalYear } from "../../features/settings/settingsApi";
import { ContractRepository, type ContractCommentEdit, type ImportCreation, type ImportedCreation } from "../repositories/ContractRepository";
import {
  Contract,
  ContractListParams,
  ContractListResult,
  ContractStatus,
  CreateContractInput,
  Tag,
  UpdateContractInput,
  UpsertApplicantInput
} from "../types";
import { createId } from "../../lib/uuid";
import { loadDb, saveDb, selectDb, flushLocalDbWrites, type LocalDb } from "./localDb";
import { appendOutbox, createContractBatch, notifyOutboxQueued } from "./localOutbox";
import { applyApplicantOffline, recordApplicantIdentityEdit, recordIdentityBatch, getPendingContractIds, removeCachedContract } from "./offlineStore";
import { getContractFiscalYear, matchesContractDateFilter } from "../../lib/contractDateFilters";
import { formatFirstName, formatLastName } from "../../lib/format";
import { matchesContractSearch, prepareSearchQuery } from "../../lib/personSearch";
import {
  appendContractAuditEntry,
  buildContractAuditChanges,
  createContractAuditHistory,
  inferAuditAction
} from "../../lib/contractAudit";
import { sortContracts } from "../../lib/contractSorting";
import { assertListStatus, updateListedContract } from "./localListRepository";

function now() {
  return newEditTimestamp();
}

function withTags(contracts: Contract[], db: LocalDb, project?: (contract: Contract) => Contract): Contract[] {
  if (!contracts.length) return [];
  const projectAssignment = project ?? institutionAssignmentProjector(contracts[0].workspaceId);
  const linkedTags = new Map<string, Tag[]>();
  if (db.contractTags.length) {
    const wantedIds = new Set(contracts.map(contract => contract.id));
    const activeTags = new Map<string, Tag>();
    for (const tag of db.tags) {
      if (!tag.deletedAt && !activeTags.has(tag.id)) activeTags.set(tag.id, tag);
    }
    for (const link of db.contractTags) {
      if (!wantedIds.has(link.contractId)) continue;
      const tag = activeTags.get(link.tagId);
      if (!tag) continue;
      const tags = linkedTags.get(link.contractId);
      if (tags) tags.push(tag);
      else linkedTags.set(link.contractId, [tag]);
    }
  }
  return contracts.map(contract => ({
    ...projectAssignment(contract),
    tags: linkedTags.get(contract.id) ?? contract.tags ?? []
  }));
}

/** Returns the immediately available offline page without touching the network. */
export function readCachedContracts(params: ContractListParams, exactNifDigits?: string): ContractListResult {
  return selectDb((db) => {
    const page = params.page ?? 1;
    const pageSize = params.pageSize ?? 10;
    const projectAssignment = institutionAssignmentProjector(params.workspaceId);

    let items = db.contracts.filter((contract) =>
      contract.workspaceId === params.workspaceId &&
      (params.deletionState === "deleted" ? Boolean(contract.deletedAt) : !contract.deletedAt) &&
      (exactNifDigits === undefined || identityDigits(contract.nif || contract.applicantId) === exactNifDigits)
    ).map(projectAssignment);

    if (params.includeIds) {
      const included = new Set(params.includeIds);
      items = items.filter((contract) => included.has(contract.id));
    }
    if (params.excludeIds?.length) {
      const excluded = new Set(params.excludeIds);
      items = items.filter((contract) => !excluded.has(contract.id));
    }

    if (params.onlyMine && params.userId) {
      items = items.filter((contract) => contract.createdBy === params.userId);
    }

    if (params.createdByIds?.length) {
      const creators = new Set(params.createdByIds);
      items = items.filter((contract) => Boolean(contract.createdBy && creators.has(contract.createdBy)));
    }

    if (params.query) {
      const query = prepareSearchQuery(params.query);
      items = items.filter((contract) => matchesContractSearch(contract, query));
    }

    if (params.status?.length) {
      const statuses = new Set(Array.isArray(params.status) ? params.status : [params.status]);
      items = items.filter((contract) => statuses.has(contract.status));
    }

    if (params.dossierId !== undefined) {
      const dossierId = resolveDossierId(db, params.workspaceId, params.dossierId);
      items = items.filter((contract) => (contract.dossierId ?? null) === dossierId);
    }

    if (params.dossierIds === "any") {
      items = items.filter((contract) => contract.dossierId != null);
    } else if (params.dossierIds) {
      const dossierIds = new Set(params.dossierIds.map(id => resolveDossierId(db, params.workspaceId, id)));
      items = items.filter((contract) => contract.dossierId != null && dossierIds.has(contract.dossierId));
    }

    const tagIds = new Set(params.tagId ? [params.tagId] : params.tagIds);
    if (tagIds.size) {
      const linkedContractIds = new Set(
        db.contractTags
          .filter((link) => tagIds.has(link.tagId))
          .map((link) => link.contractId)
      );
      items = items.filter((contract) =>
        linkedContractIds.has(contract.id) ||
        (contract.tags ?? []).some((tag) => tagIds.has(tag.id))
      );
    }

    if (params.assignments && params.assignments.length > 0) {
      items = items.filter((contract) => params.assignments!.includes(contract.assignment));
    }

    if (params.positions && params.positions.length > 0) {
      items = items.filter((contract) => params.positions!.includes(contract.position));
    }

    if (params.durations?.length) {
      items = items.filter((contract) => params.durations!.includes(contract.durationMonths));
    }

    if (params.fiscalYear) {
      items = items.filter(contract => getContractFiscalYear(contract) === params.fiscalYear);
    }

    if (params.dateFilterMode && params.dateFilterMode !== "all") {
      items = items.filter((contract) =>
        matchesContractDateFilter(contract, params.dateFilterMode, {
          dayDateInput: params.dateFilterDate,
          rangeStartInput: params.dateFilterStart,
          rangeEndInput: params.dateFilterEnd
        })
      );
    }

    const total = items.length;
    items = sortContracts(items, params.sort);
    const start = params.offset ?? (page - 1) * pageSize;

    return {
      items: withTags(params.all ? items : items.slice(start, start + pageSize), db, projectAssignment),
      total,
      page,
      pageSize
    };
  });
}

export function readCachedContract(id: string): Contract | null {
  return selectDb((db) => {
    const contract = db.contracts.find((item) => item.id === id && !item.deletedAt);
    return contract ? withTags([contract], db)[0] : null;
  });
}

export function readCachedContractsByIds(ids: string[], workspaceId: string): Contract[] {
  const idSet = new Set(ids);
  return selectDb((db) => {
    const contracts = db.contracts.filter(
      (contract) =>
        contract.workspaceId === workspaceId &&
        !contract.deletedAt &&
        idSet.has(contract.id)
    );
    return withTags(contracts, db);
  });
}

export function applyContractUpdate(db: LocalDb, input: UpdateContractInput, expected?: Contract, queueBase?: Contract,
  source: "edit" | "bulk-spelling" = "edit"): Contract {
  const contractIndex = db.contracts.findIndex((contract) => contract.id === input.id);
  return updateContractAt(db, contractIndex, input, { expected, queueBase, source });
}

function updateContractAt(db: LocalDb, contractIndex: number, input: UpdateContractInput,
  { expected, queueBase, source, visible, candidates = db.contracts, enqueue }: {
    expected?: Contract;
    queueBase?: Contract;
    source?: "edit" | "bulk-spelling";
    visible?: Contract;
    candidates?: Contract[];
    enqueue?: ReturnType<typeof createContractBatch>;
  }): Contract {
  if (input.durationMonths !== undefined) assertContractDuration(input.durationMonths);
  if (contractIndex === -1) {
    throw new Error("Contrat introuvable");
  }
  const previous = db.contracts[contractIndex];
  if (input.dossierId !== undefined) input = { ...input, dossierId: resolveDossierId(db, previous.workspaceId, input.dossierId) };
  if (expected && (previous.workspaceId !== expected.workspaceId || previous.updatedAt !== expected.updatedAt ||
      !sameImportContract(visible ?? withTags([previous], db)[0], expected))) throw new Error("Le contrat a changé. Actualisez le lot avant de réessayer.");
  if (input.ministerId !== undefined && input.ministerId !== previous.ministerId) throw new Error("Le ministre d’un contrat existant ne peut pas être remplacé.");
  if (input.draftId !== undefined && input.draftId !== previous.draftId) throw new Error("Le draft d’un contrat existant ne peut pas être remplacé.");
  const timestamp = now();
  const nextValues: Partial<Contract> = {
    ...input,
    salaryText: numberToFrenchWords(input.salaryNumber ?? previous.salaryNumber),
    firstName: input.firstName ? formatFirstName(input.firstName) : previous.firstName,
    lastName: input.lastName ? formatLastName(input.lastName) : previous.lastName,
    dossierId:
      input.dossierId !== undefined
        ? input.dossierId
        : previous.dossierId ?? null
  };
  // Identity fields may already have been propagated by applyApplicantOffline.
  const original = queueBase ?? previous;
  if (source !== "bulk-spelling" && needsPrintCorrection(original, nextValues)) {
    nextValues.status = "correction";
    input = { ...input, status: "correction" };
  }
  const changes = buildContractAuditChanges(original, nextValues);
  const updated: Contract = {
    ...previous,
    ...input,
    ...nextValues,
    draftId: previous.draftId,
    ministerId: previous.ministerId,
    minister: previous.minister,
    modifiedAt: timestamp, updatedAt: timestamp,
    auditHistory: appendContractAuditEntry(previous.auditHistory, {
      action: inferAuditAction(changes),
      previous,
      changes,
      at: timestamp
    })
  };
  assertNoFiscalYearDuplicate(updated, candidates);
  updateListedContract(db, previous, updated);
  db.contracts[contractIndex] = updated;
  if (!repairContractOutboxInDb(db, updated.workspaceId, input)) {
    const payload = { ...input, baseContract: original };
    if (enqueue) enqueue("contract.update", payload);
    else appendOutbox(db, updated.workspaceId, "contract.update", payload);
  }
  return updated;
}

/** Save identity and contract changes atomically, including their queued writes. */
export async function updateContractWithApplicantOffline(input: UpdateContractInput, applicantInput: UpsertApplicantInput,
  card?: { expected: Contract; grid: SalaryGridEntry[] }): Promise<Contract> {
  const db = loadDb();
  const previous = db.contracts.find(contract => contract.id === input.id && contract.workspaceId === applicantInput.workspaceId);
  if (!previous || input.workspaceId && input.workspaceId !== previous.workspaceId) throw new Error("Contrat introuvable");
  if (applicantInput.id !== (previous.applicantId || previous.nif || undefined)) throw new Error("La fiche d’identification du contrat a changé. Actualisez le contrat.");
  if (card && (previous.updatedAt !== card.expected.updatedAt || !sameImportContract(withTags([previous], db)[0], card.expected))) {
    throw new Error("Le contrat a changé. Rouvrez le champ pour le modifier.");
  }
  const original = structuredClone(previous);
  // applyApplicantOffline replaces the projected identity on every linked row.
  // Keep the pre-edit versions for the audit, print status and offline replay.
  const linked = card && applicantInput.id ? db.contracts.filter(row =>
    row.workspaceId === previous.workspaceId && row.id !== previous.id && !row.deletedAt &&
    (row.applicantId === applicantInput.id || row.nif === applicantInput.id)) : [];
  const applicant = applyApplicantOffline(db, applicantInput);
  const identity = { applicantId: applicant.id, nif: applicant.nif, ninu: applicant.ninu,
    firstName: applicant.firstName, lastName: applicant.lastName, gender: applicant.gender, address: applicant.address };
  const updated = applyContractUpdate(db, { ...input, ...identity }, undefined, original);
  if (card) for (const row of linked) {
    const position = row.gender === applicant.gender ? row.position : genderedTitle(card.grid, row.position, applicant.gender);
    if (row.position === position && !needsPrintCorrection(row, identity)) continue;
    applyContractUpdate(db, { id: row.id, workspaceId: row.workspaceId, ...identity,
      ...(position !== row.position && { position }) }, undefined, row);
  }
  saveDb(db);
  recordApplicantIdentityEdit(applicantInput, applicant, db);
  notifyOutboxQueued();
  await flushLocalDbWrites();
  return updated;
}

function applyContractCreation(db: LocalDb, input: CreateContractInput): Contract {
  const { skipFiscalYearDuplicate, ...values } = input;
  input = values;
  assertContractDuration(input.durationMonths);
  input = readMinistersCache() || input.ministerId ? bindContractMinister(input) : migrateLegacyContract(input);
  input = readDraftsCache() || input.draftId ? bindContractDraft(input) : migrateLegacyDraft(input);
  input = { ...input, annee_fiscale: input.annee_fiscale || getStoredFiscalYear() };
  assertNoFiscalYearDuplicate(input, db.contracts);
  const timestamp = now();
  const contract: Contract = {
    ...input,
    salaryText: numberToFrenchWords(input.salaryNumber),
    firstName: formatFirstName(input.firstName),
    lastName: formatLastName(input.lastName),
    dossierId: resolveDossierId(db, input.workspaceId, input.dossierId),
    id: input.id ?? createId(),
    createdAt: timestamp,
    modifiedAt: timestamp, updatedAt: timestamp,
    auditHistory:
      input.auditHistory ?? createContractAuditHistory(undefined, timestamp)
  };
  assertListStatus(db, contract, contract.status);
  db.contracts.push(contract);
  appendOutbox(db, input.workspaceId, "contract.create", { ...contract, ...(skipFiscalYearDuplicate ? { skipFiscalYearDuplicate: true } : {}) });
  return contract;
}

/** Build on a private snapshot. A validation failure never publishes a partial group. */
export async function importCreationsOffline(inputs: ImportCreation[]): Promise<ImportedCreation[] | null> {
  const db = loadDb();
  const queued = new Set<unknown>();
  for (const item of db.outbox) {
    if (item.syncedAt || (item.type !== "applicant.upsert" && !item.correctionPending)) continue;
    queued.add(item.payload.nif);
    queued.add(item.payload.id);
    queued.add(item.payload.applicantId);
  }
  const saved: ImportedCreation[] = [];
  try {
    for (const { applicant: input, contract } of inputs) {
      const independent = Boolean(input.nif && !queued.has(input.nif) && (!input.id || !queued.has(input.id)));
      const applicant = applyApplicantOffline(db, input, independent);
      queued.add(applicant.id);
      queued.add(applicant.nif);
      saved.push({ applicant, contract: applyContractCreation(db, bindContractDraft(bindContractMinister(contract))) });
    }
  } catch {
    // The ordinary row path identifies the exact conflict and keeps the other rows.
    return null;
  }
  saveDb(db);
  const identities = new Map<string, (string | null | undefined)[]>();
  saved.forEach(({ applicant }, i) => {
    const input = inputs[i].applicant;
    const keys = identities.get(input.workspaceId) ?? [];
    keys.push(input.id, input.nif, applicant.id, applicant.nif);
    identities.set(input.workspaceId, keys);
  });
  identities.forEach((keys, workspaceId) => recordIdentityBatch(workspaceId, keys, db));
  await flushLocalDbWrites();
  notifyOutboxQueued();
  return saved;
}

export class LocalContractRepository implements ContractRepository {
  async list(params: ContractListParams): Promise<ContractListResult> {
    return readCachedContracts(params);
  }

  async getById(id: string): Promise<Contract | null> {
    return readCachedContract(id);
  }

  async getByIds(ids: string[], workspaceId: string): Promise<Contract[]> {
    return readCachedContractsByIds(ids, workspaceId);
  }

  async create(input: CreateContractInput): Promise<Contract> {
    const db = loadDb();
    const contract = applyContractCreation(db, input);
    saveDb(db);
    notifyOutboxQueued();
    await flushLocalDbWrites();
    return contract;
  }

  async createMany(inputs: CreateContractInput[]): Promise<Contract[]> {
    inputs.forEach(input => assertContractDuration(input.durationMonths));
    const created: Contract[] = [];
    for (const input of inputs) {
      created.push(await this.create(input));
    }
    return created;
  }

  async update(input: UpdateContractInput, expected?: Contract): Promise<Contract> {
    const db = loadDb();
    const updated = applyContractUpdate(db, input, expected);
    saveDb(db);
    notifyOutboxQueued();
    await flushLocalDbWrites();
    return updated;
  }

  async updateComments(workspaceId: string, edits: ContractCommentEdit[]): Promise<Set<string>> {
    const db = loadDb();
    const saved = new Set<string>();
    const enqueue = createContractBatch(db, workspaceId);
    const byId = new Map(edits.map(edit => [edit.expected.id, edit]));
    const indices = new Map<string, number>();
    // Comments cannot change identities. Reuse the same NIF groups and tag
    // projection for all version and fiscal-year checks in this snapshot.
    const byNif = new Map<string, Contract[]>();
    for (const [index, contract] of db.contracts.entries()) {
      if (contract.workspaceId !== workspaceId || contract.deletedAt) continue;
      if (byId.has(contract.id)) indices.set(contract.id, index);
      const nif = identityDigits(contract.nif || contract.applicantId);
      const matches = byNif.get(nif);
      if (matches) matches.push(contract);
      else byNif.set(nif, [contract]);
    }
    for (const visible of withTags(Array.from(indices.values(), index => db.contracts[index]), db)) {
      const { expected, commentaire } = byId.get(visible.id)!;
      try {
        updateContractAt(db, indices.get(visible.id)!, { id: visible.id, workspaceId, commentaire }, {
          expected, visible, candidates: byNif.get(identityDigits(visible.nif || visible.applicantId)), enqueue
        });
        saved.add(expected.id);
      } catch (error) {
        console.error(error);
      }
    }
    if (saved.size) {
      saveDb(db);
      notifyOutboxQueued();
      await flushLocalDbWrites();
    }
    return saved;
  }

  async assignToDossier(
    workspaceId: string,
    contractIds: string[],
    dossierId: string | null
  ): Promise<number> {
    return this.applyAssignToDossier(workspaceId, contractIds, dossierId, true);
  }

  async applyAssignToDossier(
    workspaceId: string,
    contractIds: string[],
    dossierId: string | null,
    shouldQueue = false
  ): Promise<number> {
    if (contractIds.length === 0) {
      return 0;
    }

    const db = loadDb();
    dossierId = resolveDossierId(db, workspaceId, dossierId);
    const idSet = new Set(contractIds);
    const enqueue = createContractBatch(db, workspaceId);
    let updatedCount = 0;

    const timestamp = now();
    db.contracts = db.contracts.map((contract) => {
      const shouldUpdate =
        contract.workspaceId === workspaceId &&
        !contract.deletedAt &&
        idSet.has(contract.id);
      if (!shouldUpdate) {
        return contract;
      }

      updatedCount += 1;
      if (shouldQueue) enqueue("contract.update", { id: contract.id, dossierId, baseContract: contract });
      const changes = buildContractAuditChanges(contract, { dossierId });
      return {
        ...contract,
        dossierId,
        modifiedAt: timestamp, updatedAt: timestamp,
        auditHistory: appendContractAuditEntry(contract.auditHistory, {
          action: "dossier",
          previous: contract,
          changes,
          at: timestamp
        })
      };
    });

    if (updatedCount > 0) {
      saveDb(db);
      if (shouldQueue) notifyOutboxQueued();
    }

    await flushLocalDbWrites();
    return updatedCount;
  }

  async updateStatus(
    workspaceId: string,
    contractIds: string[],
    status: ContractStatus
  ): Promise<number> {
    return this.applyUpdateStatus(workspaceId, contractIds, status, true);
  }

  async applyUpdateStatus(
    workspaceId: string,
    contractIds: string[],
    status: ContractStatus,
    shouldQueue = false
  ): Promise<number> {
    if (contractIds.length === 0) {
      return 0;
    }

    const db = loadDb();
    const idSet = new Set(contractIds);
    const enqueue = createContractBatch(db, workspaceId);
    let updatedCount = 0;

    const timestamp = now();
    db.contracts = db.contracts.map((contract) => {
      const shouldUpdate =
        contract.workspaceId === workspaceId &&
        !contract.deletedAt &&
        idSet.has(contract.id);
      if (!shouldUpdate || contract.status === status) {
        return contract;
      }

      if (shouldQueue) {
        assertListStatus(db, contract, status);
        // Save the whole print selection atomically, with one retryable operation per contract.
        enqueue("contract.update", {
          contractIds: [contract.id], status, previousStatus: contract.status, changedAt: timestamp
        });
      }
      updatedCount += 1;
      const changes = buildContractAuditChanges(contract, { status });
      return {
        ...contract,
        status,
        modifiedAt: timestamp, updatedAt: timestamp,
        auditHistory: appendContractAuditEntry(contract.auditHistory, {
          action: "status",
          previous: contract,
          changes,
          at: timestamp
        })
      };
    });

    if (updatedCount > 0) {
      saveDb(db);
      if (shouldQueue) notifyOutboxQueued();
    }

    await flushLocalDbWrites();
    return updatedCount;
  }

  async updateDuration(
    workspaceId: string,
    contractIds: string[],
    durationMonths: number
  ): Promise<number> {
    assertContractDuration(durationMonths);
    return this.applyUpdateDuration(workspaceId, contractIds, durationMonths, true);
  }

  async applyUpdateDuration(
    workspaceId: string,
    contractIds: string[],
    durationMonths: number,
    shouldQueue = false
  ): Promise<number> {
    assertContractDuration(durationMonths);
    if (contractIds.length === 0) {
      return 0;
    }

    const db = loadDb();
    const idSet = new Set(contractIds);
    const enqueue = createContractBatch(db, workspaceId);
    let updatedCount = 0;

    const timestamp = now();
    db.contracts = db.contracts.map((contract) => {
      const shouldUpdate =
        contract.workspaceId === workspaceId &&
        !contract.deletedAt &&
        idSet.has(contract.id);
      if (!shouldUpdate || contract.durationMonths === durationMonths) {
        return contract;
      }

      updatedCount += 1;
      const patch = needsPrintCorrection(contract, { durationMonths })
        ? { durationMonths, status: "correction" as const } : { durationMonths };
      const changes = buildContractAuditChanges(contract, patch);
      if (shouldQueue) {
        updateListedContract(db, contract, { ...contract, ...patch });
        enqueue("contract.update", { id: contract.id, ...patch, baseContract: contract });
      }
      return {
        ...contract,
        ...patch,
        modifiedAt: timestamp, updatedAt: timestamp,
        auditHistory: appendContractAuditEntry(contract.auditHistory, {
          action: "duration",
          changes,
          at: timestamp
        })
      };
    });

    if (updatedCount > 0) {
      saveDb(db);
      if (shouldQueue) notifyOutboxQueued();
    }

    await flushLocalDbWrites();
    return updatedCount;
  }

  async softDelete(id: string, workspaceId: string, expected?: Contract): Promise<void> {
    const current = readCachedContract(id);
    if (expected && (!current || current.workspaceId !== workspaceId || current.updatedAt !== expected.updatedAt || !sameImportContract(current, expected))) throw new Error("Le contrat a changé. Actualisez le lot avant de réessayer.");
    await this.applySoftDelete(id, workspaceId, true);
  }

  async restore(id: string, workspaceId: string): Promise<void> {
    const db = loadDb();
    const contract = db.contracts.find(item => item.id === id && item.workspaceId === workspaceId);
    if (!contract?.deletedAt) throw new Error("Ce contrat n’est plus dans la corbeille. Actualisez la page.");
    assertNoFiscalYearDuplicate({ ...contract, annee_fiscale: getContractFiscalYear(contract) }, db.contracts, "restauration");
    const operation = appendOutbox(db, workspaceId, "contract.restore", { id });
    const timestamp = operation.modifiedAt ?? operation.createdAt;
    contract.auditHistory = appendContractAuditEntry(contract.auditHistory, {
      action: "restoration", changes: [{ field: "deletedAt", previousValue: contract.deletedAt, newValue: null }], at: timestamp
    });
    contract.deletedAt = null;
    contract.modifiedAt = timestamp;
    contract.updatedAt = timestamp;
    saveDb(db);
    await flushLocalDbWrites();
    notifyOutboxQueued();
  }

  async permanentlyDelete(id: string, workspaceId: string): Promise<void> {
    const contract = loadDb().contracts.find(item => item.id === id && item.workspaceId === workspaceId);
    if (!contract?.deletedAt) throw new Error("Ce contrat n’est plus dans la corbeille. Actualisez la page.");
    if (getPendingContractIds().has(id)) throw new Error("Synchronisez les modifications de ce contrat avant de le supprimer définitivement.");
    removeCachedContract(id, workspaceId);
    await flushLocalDbWrites();
  }

  async applySoftDelete(id: string, workspaceId: string, shouldQueue = false): Promise<void> {
    await this.softDeleteMany(workspaceId, [id], shouldQueue);
  }

  async softDeleteMany(workspaceId: string, ids: string[], shouldQueue = true): Promise<Set<string>> {
    const db = loadDb();
    const indices = new Map(db.contracts.map((contract, index) => [contract.id, index]));
    const deleted = new Set<string>();
    const enqueue = createContractBatch(db, workspaceId);
    for (const id of new Set(ids)) {
      const index = indices.get(id);
      if (index === undefined) continue;
      const previous = db.contracts[index];
      if (previous.workspaceId !== workspaceId || previous.deletedAt) continue;
      const timestamp = now();
      if (shouldQueue) {
        try {
          updateListedContract(db, previous, { ...previous, deletedAt: timestamp });
        } catch (error) {
          if (ids.length === 1) throw error;
          continue;
        }
        enqueue("contract.delete", { id, baseContract: previous });
      }
      db.contracts[index] = {
        ...previous,
        deletedAt: timestamp,
        status: previous.status === "liste" ? "saisie" : previous.status,
        modifiedAt: timestamp, updatedAt: timestamp,
        auditHistory: appendContractAuditEntry(previous.auditHistory, {
          action: "deletion",
          changes: [],
          at: timestamp
        })
      };
      deleted.add(id);
    }
    if (deleted.size) {
      saveDb(db);
      if (shouldQueue) notifyOutboxQueued();
      await flushLocalDbWrites();
    }
    return deleted;
  }
}
