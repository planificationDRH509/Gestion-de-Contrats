import { outboxKeys } from "./outboxDependencies";
import { legacyPartialStatus, normalizePrintStatus } from "../contractPrintStatus";
import { migrateLegacyDraft } from "../../lib/drafts";
import { withBrowserLock } from "../../lib/browserLock";
import { migrateLegacyContract } from "../../features/settings/ministersCache";
import {
  Applicant,
  Contract,
  ContractPrintJob,
  Dossier,
  OutboxItem,
  Tag,
  Workspace
} from "../types";
import { createId } from "../../lib/uuid";
import { numberToFrenchWords } from "../../lib/numberToFrenchWords";
import {
  normalizeDossierStatus,
  normalizeNonNegativeInteger,
  normalizeOptionalDate,
  normalizeOptionalText
} from "../../lib/dossier";
import { get, del } from "idb-keyval";
import { readRecords, restoreRecords, writeRecords, flattenDatabase, inflateDatabase, mergeDatabaseRecord, equalRecords, LocalRecordConflictError } from "./recordStore";
import type { ContractList } from "../../features/lists/listModel";
import { resolveDossierId, resolveOutboxDossier, type DossierAlias } from "./dossierAliases";

export type LocalSyncMetadata = {
  snapshotVersion?: number;
  remoteRevision?: string | null;
  lastSyncedAt?: string | null;
  lastCheckedAt?: string;
  lastFullSyncedAt?: string | null;
  lastTrashSyncedAt?: string | null;
  lastError?: string | null;
};

export type LocalDb = {
  contractLists: ContractList[];
  cachedListWorkspaces: string[];
  workspaces: Workspace[];
  applicants: Applicant[];
  dossiers: Dossier[];
  dossierAliases?: DossierAlias[];
  contracts: Contract[];
  tags: Tag[];
  contractTags: Array<{ contractId: string; tagId: string; createdAt: string }>;
  printJobs: ContractPrintJob[];
  outbox: OutboxItem[];
  syncMetadata: Record<string, LocalSyncMetadata>;
};

const DB_KEY = "contribution_local_db";
const IDB_KEY = "contribution_offline_database_v2";
const INIT_MARKER_KEY = "contribution_offline_database_ready";
export const DEFAULT_WORKSPACE_ID = "workspace_default";

let memoryDb: LocalDb | null = null;
let persistenceQueue: Promise<void> = Promise.resolve();
let pendingPersistenceSnapshot: LocalDb | null = null;
let pendingPersistenceBase: LocalDb | null = null;
let pendingCacheOnly = true;
let pendingUserKeys = new Set<string>();
let activePersistenceSnapshot: LocalDb | null = null;
let persistenceDrainScheduled = false;
let persistedDb: LocalDb | null = null;
let persistenceError: Error | null = null;
let channel: BroadcastChannel | undefined;
let memoryRevision = 0;
const snapshotBases = new WeakMap<LocalDb, LocalDb>();
export function getLocalStorageError() { return persistenceError?.message ?? null; }

function notifyStorage(external = false) {
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent("contribution-offline-sync", {
    detail: { external }
  }));
}

export async function refreshLocalDb(): Promise<void> {
  await flushLocalDbWrites();
  if (typeof indexedDB === "undefined") return;
  const revision = memoryRevision;
  const stored = await readRecords();
  if (!stored) return;
  // Never replace a new edit made while the IndexedDB read was in flight.
  if (revision !== memoryRevision || pendingPersistenceSnapshot || persistenceDrainScheduled) return;
  memoryDb = normalizeDb(stored);
  persistedDb = stored;
}

/** A failed restore must never leave speculative rows queued for later writes. */
export async function restoreLocalDb(edit: (current: LocalDb) => LocalDb) {
  await flushLocalDbWrites();
  const revision = memoryRevision;
  const restored = await restoreRecords(db => normalizeDb(edit(normalizeDb(db))), () => revision === memoryRevision);
  if (revision === memoryRevision) {
    memoryRevision++;
    persistedDb = restored;
    memoryDb = normalizeDb(restored);
  } else {
    await refreshLocalDb();
  }
  channel?.postMessage("changed");
  notifyStorage(true);
}


function now() {
  return new Date().toISOString();
}

function seedDatabase(): LocalDb {
  const workspace: Workspace = {
    id: DEFAULT_WORKSPACE_ID,
    name: "Planification",
    createdAt: now(),
    updatedAt: now()
  };

  const workspaceMouvement: Workspace = {
    id: "workspace_mouvement",
    name: "Mouvement",
    createdAt: now(),
    updatedAt: now()
  };

  const workspaceAvantages: Workspace = {
    id: "workspace_avantages",
    name: "Avantages Sociaux",
    createdAt: now(),
    updatedAt: now()
  };

  const applicantId = createId();
  const applicant: Applicant = {
    id: applicantId,
    workspaceId: workspace.id,
    gender: "Femme",
    firstName: "Nadine",
    lastName: "Pierre",
    nif: "",
    ninu: "",
    address: "12, Rue des Palmes, Port-au-Prince",
    createdAt: now(),
    updatedAt: now()
  };

  const contract: Contract = {
    id: createId(),
    workspaceId: workspace.id,
    dossierId: null,
    applicantId,
    status: "final",
    gender: applicant.gender,
    firstName: applicant.firstName,
    lastName: applicant.lastName,
    nif: applicant.nif,
    ninu: applicant.ninu,
    address: applicant.address,
    position: "Assistante administrative",
    assignment: "Direction générale",
    salaryNumber: 45000,
    salaryText: numberToFrenchWords(45000),
    durationMonths: 12,
    createdAt: now(),
    updatedAt: now()
  };

  return {
    workspaces: [workspace, workspaceMouvement, workspaceAvantages],
    contractLists: [],
    cachedListWorkspaces: [],
    applicants: [applicant],
    dossiers: [],
    dossierAliases: [],
    contracts: [contract],
    tags: [],
    contractTags: [],
    printJobs: [],
    outbox: [],
    syncMetadata: {}
  };
}

function normalizeDb(value: LocalDb): LocalDb {
  return {
    ...value,
    dossierAliases: Array.isArray(value.dossierAliases) ? value.dossierAliases : [],
    contractLists: Array.isArray(value.contractLists) ? value.contractLists : [],
    cachedListWorkspaces: Array.isArray(value.cachedListWorkspaces) ? value.cachedListWorkspaces : [],
    workspaces: Array.isArray(value.workspaces) ? value.workspaces : [],
    applicants: Array.isArray(value.applicants)
      ? value.applicants.map((applicant) => ({
          ...applicant,
          phone: applicant.phone ?? null
        }))
      : [],
    dossiers: Array.isArray(value.dossiers)
        ? value.dossiers.map((dossier) => ({
          ...dossier,
          ...(dossier.parentId ? { parentId: resolveDossierId(value, dossier.workspaceId, dossier.parentId) } : {}),
          status: normalizeDossierStatus(dossier.status),
          isEphemeral: dossier.isEphemeral ?? false,
          priority: dossier.priority ?? "normal",
          contractTargetCount: normalizeNonNegativeInteger(dossier.contractTargetCount),
          comment: normalizeOptionalText(dossier.comment),
          deadlineDate: normalizeOptionalDate(dossier.deadlineDate),
          focalPoint: normalizeOptionalText(dossier.focalPoint),
          roadmapSheetNumber: normalizeOptionalText(dossier.roadmapSheetNumber),
          defaultDurationMonths: dossier.defaultDurationMonths ?? null,
          createdBy: dossier.createdBy ?? null
        }))
      : [],
    contracts: Array.isArray(value.contracts)
      ? value.contracts.map((contract) => ({
          ...migrateLegacyDraft(migrateLegacyContract(contract)),
          status: normalizePrintStatus(contract.status),
          salaryText: numberToFrenchWords(contract.salaryNumber),
          dossierId: resolveDossierId(value, contract.workspaceId, contract.dossierId),
          durationMonths: contract.durationMonths ?? 12,
          tags: Array.isArray(contract.tags)
            ? contract.tags.map((tag) => ({
                ...tag,
                workspaceId: tag.workspaceId ?? contract.workspaceId,
                color: tag.color || "#64748b",
                createdAt: tag.createdAt ?? contract.createdAt ?? now(),
                updatedAt: tag.updatedAt ?? contract.updatedAt ?? now()
              }))
            : undefined
        }))
      : [],
    tags: Array.isArray(value.tags)
      ? value.tags.map((tag) => ({
          ...tag,
          workspaceId: tag.workspaceId ?? DEFAULT_WORKSPACE_ID,
          color: tag.color || "#64748b",
          updatedAt: tag.updatedAt ?? tag.createdAt ?? now(),
          createdAt: tag.createdAt ?? now()
        }))
      : [],
    contractTags: Array.isArray(value.contractTags) ? value.contractTags : [],
    printJobs: Array.isArray(value.printJobs) ? value.printJobs : [],
    outbox: Array.isArray(value.outbox) ? value.outbox.flatMap((item, index) => {
      item = { ...item, sequence: item.sequence ?? index };
      if (item.type === "contract.create" || item.type === "contract.update") {
        const base = item.payload.baseContract as Record<string, unknown> | undefined;
        for (const field of ["status", "previousStatus"]) {
          if (item.payload[field] === legacyPartialStatus) item.payload = { ...item.payload, [field]: "imprime" };
        }
        if (base?.status === legacyPartialStatus) {
          item.payload = { ...item.payload, baseContract: { ...base, status: "imprime" } };
        }
      }
      const p = item.payload;
      if (item.type === "contract.create") item = { ...item, payload: migrateLegacyDraft(migrateLegacyContract(p)) };
      // Legacy bulk edits did not capture base versions. Split them so each can
      // be compared and resolved independently instead of blindly replayed.
      if (item.type === "contract.update" && !p.id && !p.status && Array.isArray(p.contractIds)) {
        return p.contractIds.map((id, index) => ({ ...item, id: `${item.id}:${id}`,
          sequence: (item.sequence ?? 0) + index / (p.contractIds as unknown[]).length,
          payload: { id, ...(typeof p.durationMonths === "number" ? { durationMonths: p.durationMonths } : { dossierId: p.dossierId }) }
        }));
      }
      return [item];
    }).map(item => resolveOutboxDossier(value, item)) : [],
    syncMetadata:
      value.syncMetadata && typeof value.syncMetadata === "object"
        ? value.syncMetadata
        : {}
  };
}

function cloneValue<T>(value: T): T {
  if (value === undefined || value === null) {
    return value;
  }
  if (typeof structuredClone === "function") {
    return structuredClone(value);
  }
  return JSON.parse(JSON.stringify(value)) as T;
}

function cloneDb(db: LocalDb): LocalDb {
  return cloneValue(db);
}

function loadLegacyDb(): LocalDb | null {
  try {
    const raw = localStorage.getItem(DB_KEY);
    return raw ? normalizeDb(JSON.parse(raw) as LocalDb) : null;
  } catch {
    return null;
  }
}

function queueIndexedDbWrite(db: LocalDb, cacheOnly = false, userKeys?: Set<string>): Promise<void> {
  if (!pendingPersistenceSnapshot) {
    pendingPersistenceBase = activePersistenceSnapshot ?? persistedDb;
    pendingCacheOnly = cacheOnly;
    pendingUserKeys = cacheOnly ? new Set() : userKeys ?? new Set(flattenDatabase(db).keys());
  } else pendingCacheOnly = pendingCacheOnly && cacheOnly;
  if (!cacheOnly) userKeys?.forEach(key => pendingUserKeys.add(key));
  pendingPersistenceSnapshot = db;
  if (persistenceDrainScheduled) return persistenceQueue;
  persistenceDrainScheduled = true;
  persistenceQueue = persistenceQueue.catch(() => undefined).then(async () => {
    while (pendingPersistenceSnapshot) {
      const snapshot = pendingPersistenceSnapshot;
      const base = pendingPersistenceBase;
      const cacheOnly = pendingCacheOnly;
      const userKeys = pendingUserKeys;
      pendingPersistenceSnapshot = null;
      pendingUserKeys = new Set();
      activePersistenceSnapshot = snapshot;
      try {
        let changed = false;
        if (typeof indexedDB === "undefined") {
          if (import.meta.env.MODE !== "test") throw new Error("Le stockage sécurisé de cet appareil est indisponible.");
          localStorage.setItem(DB_KEY, JSON.stringify(inflateDatabase(flattenDatabase(snapshot))));
        } else {
          let merged: Map<string, unknown>;
          try {
            const cacheKeys = cacheOnly ? undefined : new Set([...flattenDatabase(base ?? snapshot).keys(), ...flattenDatabase(snapshot).keys()]
              .filter(key => !userKeys.has(key)));
            merged = await writeRecords(base, snapshot, cacheKeys);
          } catch (error) {
            if (!cacheOnly || !(error instanceof LocalRecordConflictError)) throw error;
            // Only explicitly downloaded cache snapshots may be discarded. User
            // edits and their outbox are never retried against an invented base.
            const stored = await readRecords();
            if (!stored) throw error;
            persistedDb = stored;
            if (memoryDb === snapshot) memoryDb = normalizeDb(stored);
            persistenceError = null;
            continue;
          }
          const rows = flattenDatabase(persistedDb ?? snapshot);
          merged.forEach((value, key) => value === undefined ? rows.delete(key) : rows.set(key, value));
          // The merge base must describe the actual stored rows. Defaults added
          // for display are not persisted edits and otherwise create conflicts.
          persistedDb = inflateDatabase(rows);
          changed = Array.from(merged.keys()).some(key => !key.startsWith("syncMetadata:"));
          if (memoryDb === snapshot) memoryDb = normalizeDb(persistedDb);
          // A newer snapshot keeps its original base. Merging it directly
          // against IndexedDB preserves concurrent fields without replaying a
          // batch that has already committed (notably outbox removals).
        }
        persistenceError = null;
        channel?.postMessage("changed");
        if (changed && typeof window !== "undefined") window.dispatchEvent(new Event("contribution-backup-changed"));
      } catch (error) {
        pendingPersistenceSnapshot = pendingPersistenceSnapshot ?? snapshot;
        pendingPersistenceBase = base;
        pendingCacheOnly = cacheOnly && pendingCacheOnly;
        userKeys.forEach(key => pendingUserKeys.add(key));
        persistenceError = error instanceof Error ? error : new Error("Enregistrement local impossible.");
        notifyStorage();
        throw persistenceError;
      } finally {
        activePersistenceSnapshot = null;
      }
    }
  }).finally(() => {
    persistenceDrainScheduled = false;
    if (pendingPersistenceSnapshot && !persistenceError) void queueIndexedDbWrite(pendingPersistenceSnapshot, pendingCacheOnly);
  });
  // Background cache writes have no caller; mutations observe the same error via flush.
  void persistenceQueue.catch(() => undefined);
  return persistenceQueue;
}

/**
 * Hydrates the synchronous repository snapshot from IndexedDB before React starts.
 * Existing localStorage data is migrated once, then only a tiny readiness marker
 * remains in localStorage so the offline database is not constrained by its quota.
 */
let initialization: Promise<void> | null = null;
export function initializeLocalDb(): Promise<void> {
  if (initialization) return initialization;
  if (memoryDb) return Promise.resolve();
  return initialization = initializeDatabase().finally(() => { initialization = null; });
}

async function loadReadyDatabase(): Promise<boolean> {
  if (typeof indexedDB === "undefined") return false;
  const stored = await readRecords();
  if (!stored) return false;
  memoryDb = normalizeDb(stored);
  persistedDb = stored;
  return true;
}

async function initializeDatabase(): Promise<void> {
  if (!await loadReadyDatabase()) {
    // Only first-time creation or import needs the lock. Limit the wait for
    // another tab, while allowing an acquired migration to run to completion.
    const waiting = new AbortController();
    const timer = setTimeout(() => waiting.abort(new Error(
      "Un autre onglet utilise le stockage local. Fermez les autres onglets du site, puis réessayez."
    )), 30_000);
    try {
      await withBrowserLock("local-db-init", async () => {
        clearTimeout(timer);
        if (await loadReadyDatabase()) return;
        const legacy = typeof indexedDB !== "undefined" ? await get<LocalDb>(IDB_KEY) : undefined;
        const initial = normalizeDb(legacy ?? loadLegacyDb() ?? seedDatabase());
        await queueIndexedDbWrite(initial);
        memoryDb = persistedDb ? normalizeDb(persistedDb) : initial;
        if (typeof indexedDB !== "undefined") await del(IDB_KEY);
      }, waiting.signal);
    } finally {
      clearTimeout(timer);
    }
  }
  if (typeof indexedDB !== "undefined") localStorage.removeItem(DB_KEY);
  localStorage.setItem(INIT_MARKER_KEY, "1");
  if (typeof BroadcastChannel !== "undefined") {
    channel = new BroadcastChannel("contribution-local-db");
    channel.onmessage = () => { void refreshLocalDb().then(() => notifyStorage(true)).catch(() => undefined); };
  }
  // Browser eviction is less likely once persistent storage has been granted.
  void navigator.storage?.persist?.().catch(() => false);
}

function getMemoryDb(): LocalDb {
  // Vitest clears localStorage between tests while retaining ES modules.
  if (import.meta.env.MODE === "test" && !localStorage.getItem(INIT_MARKER_KEY)) {
    memoryDb = null;
    persistedDb = null;
    pendingPersistenceSnapshot = null;
    pendingUserKeys = new Set();
    persistenceError = null;
  }

  if (!memoryDb) {
    memoryDb = loadLegacyDb() ?? seedDatabase();
    try {
      localStorage.setItem(INIT_MARKER_KEY, "1");
    } catch {
      // Ignore storage failures; callers can still use the in-memory snapshot.
    }
    void queueIndexedDbWrite(memoryDb);
  }
  return memoryDb;
}

export function loadDb(): LocalDb {
  const base = getMemoryDb();
  const copy = cloneDb(base);
  snapshotBases.set(copy, base);
  return copy;
}

/**
 * Reads and clones only the selected offline data instead of cloning the whole
 * database. Selectors must remain pure and must not mutate the supplied value.
 */
export function selectDb<T>(selector: (db: LocalDb) => T): T {
  return cloneValue(selector(getMemoryDb()));
}

function commitLocalSnapshot(snapshot: LocalDb, cacheOnly?: boolean, userKeys?: Set<string>) {
  memoryRevision += 1;
  memoryDb = snapshot;
  localStorage.setItem(INIT_MARKER_KEY, "1");
  void queueIndexedDbWrite(snapshot, cacheOnly, userKeys);
}

/** A sync check updates only the workspace metadata. Share the normalized rows
 * without mutating the snapshot used by pending writes or concurrent edits. */
export function setWorkspaceSyncMetadata(workspaceId: string, metadata: LocalSyncMetadata) {
  const current = getMemoryDb();
  const syncMetadata = {
    ...current.syncMetadata,
    [workspaceId]: { ...current.syncMetadata[workspaceId], ...metadata }
  };
  commitLocalSnapshot({ ...current, syncMetadata }, true);
}

/** A pin appends one outbox row and leaves the existing normalized data intact. */
export function appendLocalPin(item: OutboxItem & { type: "pin.set" }) {
  const current = getMemoryDb();
  const snapshot = { ...current, outbox: [...current.outbox, cloneValue(item)] };
  commitLocalSnapshot(snapshot, false, new Set([`outbox:${item.id}`]));
}

export type ImportReceipt = { applicantOp: string; contractOp: string; applicant: Applicant; contract: Contract };

/** Only replace the rows confirmed by the server. A newer operation can replace
 * either ID in flight. Keep the old snapshot immutable for IndexedDB merging. */
export function commitImportReceipts(workspaceId: string, receipts: ImportReceipt[], lastSyncedAt: string) {
  const db = getMemoryDb();
  const acknowledged = new Set(receipts.flatMap(row => [row.applicantOp, row.contractOp]));
  const present = new Set(db.outbox.map(item => item.id));
  const outbox = db.outbox.filter(item => !acknowledged.has(item.id));
  const pending = new Set<string>();
  const pendingIdentities = new Set<unknown>();
  for (const item of outbox) {
    if (item.syncedAt || item.workspaceId !== workspaceId) continue;
    if (item.type.startsWith("applicant.")) {
      pendingIdentities.add(item.payload.id);
      pendingIdentities.add(item.payload.nif);
    }
    for (const key of outboxKeys(item)) pending.add(key);
  }
  const applicants = new Map<string, Applicant>();
  const contracts = new Map<string, Contract>();
  for (const row of cloneValue(receipts)) {
    if (!present.has(row.applicantOp) || !present.has(row.contractOp)) continue;
    if (!pendingIdentities.has(row.applicant.id) && !pendingIdentities.has(row.applicant.nif)) applicants.set(row.applicant.id, row.applicant);
    if (applicants.has(row.applicant.id) && !pending.has(`${workspaceId}:contract:${row.contract.id}`)) {
      contracts.set(row.contract.id, row.contract);
    }
  }

  const affected = new Set([...acknowledged].map(id => `outbox:${id}`));
  affected.add(`syncMetadata:${workspaceId}`);
  const applicantIds = new Set(applicants.keys());
  const contractIds: string[] = [];
  const snapshot = {
    ...db, outbox,
    applicants: db.applicants.map(person => {
      const synced = applicants.get(person.id);
      if (person.workspaceId !== workspaceId || !synced) return person;
      affected.add(`applicants:${person.id}`);
      return synced;
    }),
    contracts: db.contracts.map(contract => {
      if (contract.workspaceId !== workspaceId) return contract;
      const person = applicants.get(contract.applicantId || contract.nif || "");
      const synced = contracts.get(contract.id);
      const updated = synced ?? (person && { ...contract, firstName: person.firstName, lastName: person.lastName,
        gender: person.gender, ninu: person.ninu, address: person.address });
      if (!updated) return contract;
      contractIds.push(contract.id);
      affected.add(`contracts:${contract.id}`);
      return updated;
    }),
    syncMetadata: { ...db.syncMetadata, [workspaceId]: {
      ...db.syncMetadata[workspaceId], lastSyncedAt,
      lastError: outbox.find(item => item.workspaceId === workspaceId && !item.syncedAt && item.lastError)?.lastError ?? null
    } }
  };
  commitLocalSnapshot(normalizeDb(snapshot), false, affected);
  return { applicantIds, contractIds };
}

export function saveDb(db: LocalDb, options: { cacheOnly?: boolean } = {}) {
  const base = snapshotBases.get(db);
  if (base && memoryDb && base !== memoryDb) {
    const before = flattenDatabase(base), after = flattenDatabase(db), current = flattenDatabase(memoryDb);
    for (const key of new Set([...before.keys(), ...after.keys()])) {
      if (equalRecords(before.get(key), after.get(key))) continue;
      const value = mergeDatabaseRecord(key, before.get(key), after.get(key), current.get(key));
      if (value === undefined) current.delete(key); else current.set(key, value);
    }
    db = inflateDatabase(current);
  }
  // Track the rows changed by the caller, before coalescing with downloads.
  // A cache conflict may discard downloads, but never a user row or its outbox.
  let userKeys: Set<string> | undefined;
  if (!options.cacheOnly) {
    const before = memoryDb ? flattenDatabase(memoryDb) : new Map<string, unknown>();
    const after = flattenDatabase(db);
    userKeys = new Set([...before.keys(), ...after.keys()].filter(key => !equalRecords(before.get(key), after.get(key))));
  }
  commitLocalSnapshot(normalizeDb(cloneDb(db)), options.cacheOnly, userKeys);
}

export async function flushLocalDbWrites(): Promise<void> {
  if (pendingPersistenceSnapshot && !persistenceDrainScheduled) void queueIndexedDbWrite(pendingPersistenceSnapshot, pendingCacheOnly);
  do { await persistenceQueue; } while (persistenceDrainScheduled || pendingPersistenceSnapshot);
}

export function listWorkspaces(): Workspace[] {
  ensureDefaultWorkspace();
  return loadDb().workspaces;
}

export function ensureDefaultWorkspace(): Workspace {
  const db = loadDb();
  
  const defaults = [
    { id: "workspace_default", name: "Planification" },
    { id: "workspace_mouvement", name: "Mouvement" },
    { id: "workspace_avantages", name: "Avantages Sociaux" },
  ];

  let changed = false;

  const initialLength = db.workspaces.length;
  
  // Ensure defaults exist and have correct names
  defaults.forEach(def => {
    const existing = db.workspaces.find(w => w.id === def.id);
    if (!existing) {
      db.workspaces.push({
        id: def.id,
        name: def.name,
        createdAt: now(),
        updatedAt: now()
      });
      changed = true;
    } else if (existing.name !== def.name) {
      existing.name = def.name;
      changed = true;
    }
  });

  // Remove my previous experimental ones if they exist
  const oldIds = ["workspace_reception", "workspace_compta", "workspace_gen"];
  db.workspaces = db.workspaces.filter(w => !oldIds.includes(w.id));
  if (db.workspaces.length !== initialLength) {
    changed = true;
  }

  if (changed) saveDb(db);
  
  return db.workspaces.find(w => w.id === DEFAULT_WORKSPACE_ID)!;
}
