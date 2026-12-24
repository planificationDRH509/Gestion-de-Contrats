import type { AuthUser } from "../auth/auth";
import { flushLocalDbWrites, loadDb, restoreLocalDb, selectDb, type LocalDb } from "../../data/local/localDb";
import { equalRecords, LocalRecordConflictError, mergeDatabaseRecord } from "../../data/local/recordStore";
import { outboxWriteKeys } from "../../data/local/outboxDependencies";
import { listSnapshot, type QueuedListOperation } from "../../data/local/localListRepository";
import { editTime } from "../../data/latestEdit";
import type { Applicant, Contract, OutboxItem } from "../../data/types";

const entities = ["applicants", "contracts", "dossiers", "tags", "printJobs", "contractLists", "dossierAliases"] as const;
const types: OutboxItem["type"][] = [
  "contract.create", "contract.update", "contract.delete", "contract.restore", "applicant.upsert", "applicant.delete",
  "dossier.create", "dossier.update", "dossier.delete", "tag.create", "tag.assign", "tag.remove", "list.operation",
  "print.create", "pin.set", "reference.change"
];

function cacheKeys(user: AuthUser) {
  const provider = import.meta.env.VITE_DATA_PROVIDER ?? "local";
  const mode = provider === "supabase" ? "remote" : "local";
  return [
    "contribution_ministers_v1:" + provider, "contribution_drafts_v1:" + provider,
    "contribution_salary_grid_v1:" + mode, "contribution_institution_prepositions_v1:" + mode,
    "contribution_pinned_contracts:" + user.id,
    ...["addresses", "institutions", "positions"].map(scope => "contribution_suggestions_db:" + user.workspaceId + ":" + scope)
  ];
}

function belongs(item: OutboxItem, user: AuthUser) {
  return item.workspaceId === user.workspaceId && (!item.actorId || item.actorId === user.id) &&
    (!item.payload.workspaceId || item.payload.workspaceId === user.workspaceId) &&
    (item.type !== "pin.set" || item.payload.userId === user.id) &&
    (item.type !== "list.operation" || item.payload.actorId === user.id);
}

export async function captureWorkspace(user: AuthUser) {
  await flushLocalDbWrites();
  const w = user.workspaceId;
  const database = selectDb(db => {
    const inScope = (row: { workspaceId: string }) => row.workspaceId === w;
    const contracts = db.contracts.filter(inScope);
    const contractIds = new Set(contracts.map(row => row.id));
    return {
      workspaces: db.workspaces.filter(row => row.id === w), contracts,
      applicants: db.applicants.filter(inScope), dossiers: db.dossiers.filter(inScope),
      dossierAliases: (db.dossierAliases ?? []).filter(inScope), tags: db.tags.filter(inScope),
      contractTags: db.contractTags.filter(link => contractIds.has(link.contractId)),
      printJobs: db.printJobs.filter(inScope), contractLists: db.contractLists.filter(inScope),
      cachedListWorkspaces: db.cachedListWorkspaces.filter(id => id === w),
      outbox: db.outbox.filter(item => belongs(item, user)),
      syncMetadata: db.syncMetadata[w] ? { [w]: db.syncMetadata[w] } : {}
    } satisfies LocalDb;
  });
  // Only explicit data caches can leave the browser. Never enumerate storage
  // or include credentials, keys, navigation state or another account's pins.
  const caches: Record<string, unknown> = {};
  for (const key of cacheKeys(user)) {
    const stored = localStorage.getItem(key);
    if (stored) caches[key] = JSON.parse(stored);
  }
  return { database, caches };
}

type Payload = Awaited<ReturnType<typeof captureWorkspace>>;
function check(value: unknown): asserts value {
  if (!value) throw new Error("La sauvegarde de cet espace est invalide ou incompatible.");
}
const id = (value: unknown): value is string => typeof value === "string" && value.length > 0;
export function assertWorkspaceShape(user: AuthUser, payload: unknown): Payload {
  const data = payload as Payload;
  const db = data?.database;
  check(db && data.caches && typeof data.caches === "object" && !Array.isArray(data.caches));
  const allowed = new Set(cacheKeys(user));
  for (const [key, value] of Object.entries(data.caches)) {
    check(allowed.has(key) && value && typeof value === "object");
    if (key.startsWith("contribution_drafts_v1:")) check("drafts" in value && Array.isArray(value.drafts));
    else if (key.startsWith("contribution_ministers_v1:")) check("ministers" in value && Array.isArray(value.ministers));
    else check(Array.isArray(value));
  }
  const w = user.workspaceId;
  check(Array.isArray(db.workspaces) && db.workspaces.every(row => row?.id === w));
  check(Array.isArray(db.cachedListWorkspaces) && db.cachedListWorkspaces.every(key => key === w));
  check(db.syncMetadata && typeof db.syncMetadata === "object" && !Array.isArray(db.syncMetadata) &&
    Object.keys(db.syncMetadata).every(key => key === w && typeof db.syncMetadata[key] === "object"));
  for (const table of [...entities, "outbox"] as const) {
    const seen = new Set<string>();
    check(Array.isArray(db[table]));
    for (const row of db[table]) {
      check(row?.workspaceId === w && id(row.id) && !seen.has(row.id));
      seen.add(row.id);
    }
  }
  const contractIds = new Set(db.contracts.map(row => row.id));
  check(Array.isArray(db.contractTags) && db.contractTags.every(row => contractIds.has(row?.contractId) && id(row.tagId)));
  check(db.contracts.every(row => Number.isFinite(row.salaryNumber) && (!row.tags || row.tags.every(tag => tag.workspaceId === w))));
  check(db.contractLists.every(row => Array.isArray(row.members)));
  for (const item of db.outbox) {
    check(item.payload && typeof item.payload === "object" && !Array.isArray(item.payload) && id(item.createdAt) &&
      (item.sequence === undefined || Number.isFinite(item.sequence)) && types.includes(item.type) && belongs(item, user));
    for (const field of ["baseContract", "baseApplicant", "baseDossier"]) {
      const base = item.payload[field] as { workspaceId?: string } | undefined;
      check(!base?.workspaceId || base.workspaceId === w);
    }
    if (item.type === "reference.change") {
      check(["addresses", "positions", "institutions", "salary", "prepositions", "ministers"].includes(String(item.payload.scope)));
      check(Array.isArray(item.payload.patches) && item.payload.patches.every(patch => id(patch?.id)));
    }
    if (item.type === "list.operation") {
      const { operation, expectedLists, expectedMemberships, contractIds, applicantIds } = item.payload as QueuedListOperation;
      check(id(operation?.action) && Array.isArray(contractIds) && Array.isArray(applicantIds));
      check(expectedLists && typeof expectedLists === "object" && expectedMemberships && typeof expectedMemberships === "object");
      check(Object.values(expectedLists).every(base => !base || base.workspaceId === w));
    }
  }
  return data;
}

/** A changed NIF changes the local primary key. Move the original, together
 * with its contract references, without rewriting those contracts' salaries. */
function recoverIdentities(db: LocalDb, edits: OutboxItem[], w: string, protectedKeys: Set<string>) {
  const people = new Map(db.applicants.map(person => [person.id, person]));
  const aliases = new Map<string, Applicant>();
  for (const { type, payload } of edits) {
    if (type !== "applicant.upsert") continue;
    const target = people.get(String(payload.nif || payload.id));
    if (!target || target.workspaceId !== w) continue;
    aliases.set(target.id, target);
    if (!id(payload.id) || target.id === payload.id) continue;
    const old = people.get(payload.id);
    const base = payload.baseApplicant as Applicant | undefined;
    if (old) {
      if (old.workspaceId !== w || !base || !equalRecords(old, base)) throw new LocalRecordConflictError();
      people.delete(old.id);
    }
    aliases.set(payload.id, target);
  }
  if (!aliases.size) return;
  db.applicants = [...people.values()];
  const changed = new Map<string, Contract>();
  db.contracts = db.contracts.map(row => {
    if (row.workspaceId !== w) return row;
    const person = aliases.get(row.applicantId || "") ?? aliases.get(row.nif || "");
    if (!person) return row;
    const { firstName, lastName, address, gender, nif, ninu } = person;
    const next = { ...row, applicantId: person.id, firstName, lastName, address, gender, nif, ninu };
    if (equalRecords(row, next)) return row;
    if (protectedKeys.has(w + ":contract:" + row.id)) throw new LocalRecordConflictError();
    changed.set(row.id, next);
    return next;
  });
  db.contractLists = db.contractLists.map(list => list.workspaceId !== w ? list : { ...list,
    members: list.members.map(member => {
      const row = changed.get(member.id);
      if (!row) return member;
      if (list.sealedAt || protectedKeys.has(w + ":list:" + list.id)) throw new LocalRecordConflictError();
      return { ...member, nif: row.nif || row.applicantId || "", firstName: row.firstName, lastName: row.lastName };
    })
  });
}

function restoreKeys(item: OutboxItem) {
  const keys = outboxWriteKeys(item);
  if (item.type === "dossier.update" || item.type === "dossier.delete") {
    return keys.filter(key => key === item.workspaceId + ":dossier:" + item.payload.id ||
      key.startsWith(item.workspaceId + ":contract:"));
  }
  if (item.type === "list.operation") {
    // contractIds also names untouched members for dependency checking.
    const moved = (item.payload as QueuedListOperation).expectedMemberships;
    return keys.filter(key => key.startsWith(item.workspaceId + ":list:") ||
      Object.prototype.hasOwnProperty.call(moved ?? {}, key.slice((item.workspaceId + ":contract:").length)));
  }
  return keys;
}

/** A list file stores the final view of each lot. Only project it when the
 * downloaded version still matches the first pending operation's preconditions.
 * Divergent requests keep their original UUIDs for the server receipt check. */
function listConflicts(db: LocalDb, edits: OutboxItem[], w: string) {
  const blocked = new Set<string>();
  if (!edits.some(item => item.type === "list.operation") || !db.cachedListWorkspaces.includes(w)) return blocked;
  const lists = new Map(db.contractLists.filter(list => list.workspaceId === w).map(list => [list.id, list]));
  const memberships = new Map<string, string>();
  for (const list of lists.values()) for (const member of list.members) memberships.set(member.id, list.id);
  const checkedLists = new Set<string>(), checkedMembers = new Set<string>();
  const byKey = new Map<string, OutboxItem[]>();
  const conflicts: OutboxItem[] = [];
  for (const item of edits) {
    if (item.type !== "list.operation") continue;
    const { expectedLists, expectedMemberships } = item.payload as QueuedListOperation;
    for (const key of restoreKeys(item)) {
      if (!byKey.has(key)) byKey.set(key, []);
      byKey.get(key)!.push(item);
    }
    for (const [key, before] of Object.entries(expectedLists)) {
      if (checkedLists.has(key)) continue;
      checkedLists.add(key);
      const live = lists.get(key);
      if (!equalRecords(live ? listSnapshot(live) : null, before) ||
          editTime(live?.createdAt) > editTime(item.createdAt) ||
          editTime(live?.sealedAt) > editTime(item.createdAt) ||
          live?.history?.some(event => editTime(event.at) > editTime(item.createdAt)) ||
          !live && !before && editTime(db.syncMetadata[w]?.lastFullSyncedAt) > editTime(item.createdAt)) {
        conflicts.push(item);
      }
    }
    for (const [key, before] of Object.entries(expectedMemberships)) {
      if (checkedMembers.has(key)) continue;
      checkedMembers.add(key);
      if ((memberships.get(key) ?? null) !== before) conflicts.push(item);
    }
  }
  // A transfer must never place the same member in both its old and new lot.
  for (const item of conflicts) {
    if (blocked.has(item.id)) continue;
    blocked.add(item.id);
    for (const key of restoreKeys(item)) {
      for (const related of byKey.get(key) ?? []) conflicts.push(related);
      byKey.delete(key);
    }
  }
  return blocked;
}

function merge(db: LocalDb, saved: Payload["database"], w: string) {
  const current = new Map(db.outbox.map(item => [item.id, item]));
  const incoming = new Set(saved.outbox.map(item => item.id));
  const active = db.outbox.filter(item => !item.syncedAt && item.workspaceId === w);
  const protectedKeys = new Set(active.filter(item => !incoming.has(item.id)).flatMap(restoreKeys));
  const existing = new Set(active.flatMap(outboxWriteKeys));
  const creates = new Set<string>();
  for (const [kind, rows] of [["contract", db.contracts], ["dossier", db.dossiers], ["tag", db.tags], ["print", db.printJobs]] as const) {
    for (const row of rows) if (row.workspaceId === w) creates.add(kind + ":" + row.id);
  }
  for (const alias of db.dossierAliases ?? []) if (alias.workspaceId === w) creates.add("dossier:" + alias.id);
  const existingLists = new Set(db.contractLists.filter(list => list.workspaceId === w).map(list => list.id));
  const liveContracts = new Map(db.contracts.map(row => [row.id, row]));
  // Skip a whole sequence only when a later full download confirms its final
  // effect. A local optimistic tag projection is not an acknowledgement.
  const tagKey = (p: OutboxItem["payload"]) => p.contractId + ":" + p.tagId;
  const confirmedTags = new Set<string>();
  const downloaded = editTime(db.syncMetadata[w]?.lastFullSyncedAt);
  for (const item of saved.outbox) {
    if (item.syncedAt || (item.type !== "tag.assign" && item.type !== "tag.remove")) continue;
    const p = item.payload, key = tagKey(p);
    confirmedTags.delete(key);
    if (downloaded <= editTime(item.createdAt) || !id(p.contractId) || existing.has(w + ":contract:" + p.contractId)) continue;
    const tags = liveContracts.get(p.contractId)?.tags;
    if (tags && tags.some(tag => tag.id === p.tagId) === (item.type === "tag.assign")) confirmedTags.add(key);
  }
  const skipped = new Set(db.outbox.filter(item => item.workspaceId === w && item.syncedAt &&
    (item.ignoredAt || item.skippedDuplicateId)).map(item => item.payload.id));
  const additions: OutboxItem[] = [];
  for (const item of saved.outbox) {
    const old = current.get(item.id);
    if (old) {
      if (old.workspaceId !== w || old.type !== item.type || old.actorId !== item.actorId ||
        (!old.syncedAt && !equalRecords(old.payload, item.payload))) throw new LocalRecordConflictError();
      continue;
    }
    const p = item.payload;
    if (!item.syncedAt) {
      if ((item.type === "tag.assign" || item.type === "tag.remove") && confirmedTags.has(tagKey(p))) continue;
      if (item.type === "list.operation") {
        const op = (p as QueuedListOperation).operation;
        if (op.action === "create" && op.createId && existingLists.has(op.createId)) continue;
      }
      const writes = restoreKeys(item);
      if (writes.some(key => protectedKeys.has(key))) throw new LocalRecordConflictError();
      // A same-ID creation already in the server cache may have been accepted
      // after the backup. Corrections retain their own base and must still run.
      if (item.type.endsWith(".create") && !item.correctionPending && !p.baseContract &&
          creates.has(item.type.split(".")[0] + ":" + p.id)) continue;
      if (item.type === "contract.create" && skipped.has(p.id)) continue;
      if (item.type === "applicant.upsert" && id(p.importContractId) &&
          (skipped.has(p.importContractId) || creates.has("contract:" + p.importContractId)) &&
          !existing.has(w + ":contract:" + p.importContractId)) continue;
    }
    additions.push(item);
  }
  const pending = additions.filter(item => !item.syncedAt);
  const blocked = listConflicts(db, pending, w);
  const edits = pending.filter(item => !blocked.has(item.id));
  const tagChanges = edits.filter(item => item.type === "tag.assign" || item.type === "tag.remove");
  const moves = (item: OutboxItem) => item.type === "list.operation"
    ? Object.keys((item.payload as QueuedListOperation).expectedMemberships)
    : Array.isArray(item.payload.contractIds) ? item.payload.contractIds : [item.payload.id];
  const writes = new Set(edits.flatMap(item => {
    if (item.type === "tag.assign" || item.type === "tag.remove") return [];
    if (item.type === "dossier.delete") return [w + ":dossier:" + item.payload.id,
      ...moves(item).filter(key => liveContracts.get(key)?.dossierId === item.payload.id).map(key => w + ":contract:" + key)];
    return restoreKeys(item);
  }));
  const bases = new Map<string, unknown>();
  const patches = new Map<string, Set<keyof Contract>>();
  for (const item of edits) {
    const p = item.payload;
    const key = item.type.split(".")[0] + ":" + p.id;
    if (!bases.has(key)) bases.set(key, p.baseContract ?? p.baseDossier ?? p.baseApplicant);
    // Lot/status changes, folder removal and trash restoration do not carry a
    // full contract base. Limit their effect to the fields they actually own.
    const field = item.type === "list.operation" || item.type === "contract.update" && p.status ? "status"
      : item.type === "dossier.delete" ? "dossierId" : item.type === "contract.restore" ? "deletedAt" : undefined;
    if (field) for (const recordId of moves(item)) {
      if (!id(recordId)) continue;
      if (item.type === "dossier.delete" && liveContracts.get(recordId)?.dossierId !== p.id) continue;
      const fields = patches.get(recordId) ?? new Set<keyof Contract>();
      fields.add(field);
      patches.set(recordId, fields);
    }
  }
  const full = Boolean(db.syncMetadata[w]?.lastFullSyncedAt);
  const recoveredContracts = new Set<string>();
  function rows<T extends { id: string; workspaceId: string }>(table: string, kind: string, live: T[], source: T[], retainMissing = !full) {
    const result = new Map(live.map(row => [row.id, row]));
    for (const row of source) {
      const local = result.get(row.id);
      if (local && local.workspaceId !== w) throw new LocalRecordConflictError();
      const key = kind + ":" + row.id;
      const edited = writes.has(w + ":" + key);
      if (local && !edited || !local && !edited && !retainMissing) continue;
      if (kind === "contract" && skipped.has(row.id)) continue;
      if (kind === "dossier" && !edited && creates.has(key)) continue;
      const base = bases.get(key);
      const next = local && base ? mergeDatabaseRecord(table + ":" + row.id, base, row, local) as T : row;
      result.set(row.id, next);
      if (kind === "contract" && !local) recoveredContracts.add(row.id);
    }
    return [...result.values()];
  }
  db.applicants = rows("applicants", "applicant", db.applicants, saved.applicants);
  db.contracts = rows("contracts", "contract", db.contracts, saved.contracts);
  db.contracts = db.contracts.map(row => {
    const local = liveContracts.get(row.id);
    const fields = patches.get(row.id);
    if (!local || row === local || !fields || bases.get("contract:" + row.id)) return row;
    const projected = { ...local };
    for (const field of fields) Object.assign(projected, { [field]: row[field] });
    if (row.auditHistory) {
      const entries = new Map(local.auditHistory?.entries.map(entry => [entry.id, entry]));
      for (const entry of row.auditHistory.entries) if (!entries.has(entry.id)) entries.set(entry.id, entry);
      projected.auditHistory = { ...local.auditHistory ?? row.auditHistory, entries: [...entries.values()] };
    }
    return projected;
  });
  db.dossiers = rows("dossiers", "dossier", db.dossiers, saved.dossiers);
  db.tags = rows("tags", "tag", db.tags, saved.tags);
  db.dossierAliases = rows("dossierAliases", "alias", db.dossierAliases ?? [], saved.dossierAliases, true);
  db.printJobs = rows("printJobs", "print", db.printJobs, saved.printJobs, true);
  db.contractLists = rows("contractLists", "list", db.contractLists, saved.contractLists, !db.cachedListWorkspaces.includes(w));
  const deletedLists = new Set(edits.flatMap(item => {
    if (item.type !== "list.operation") return [];
    const op = item.payload.operation as { action: string; listId: string };
    return op.action === "delete" ? [op.listId] : [];
  }));
  db.contractLists = db.contractLists.filter(list => list.workspaceId !== w || !deletedLists.has(list.id));
  recoverIdentities(db, edits, w, protectedKeys);
  if (saved.cachedListWorkspaces.includes(w) && !db.cachedListWorkspaces.includes(w)) db.cachedListWorkspaces.push(w);
  const links = new Map(db.contractTags.filter(link => !recoveredContracts.has(link.contractId)).map(link => [link.contractId + ":" + link.tagId, link]));
  for (const link of saved.contractTags) if (recoveredContracts.has(link.contractId)) links.set(link.contractId + ":" + link.tagId, link);
  // A tag assignment has no contract base. Replaying the relation alone
  // preserves other tags and independent edits made since the backup.
  if (tagChanges.length) {
    const tags = new Map(db.tags.filter(tag => tag.workspaceId === w).map(tag => [tag.id, tag]));
    const contracts = new Map(db.contracts.filter(row => row.workspaceId === w).map(row => [row.id, row]));
    for (const { type, payload, createdAt } of tagChanges) {
      const { contractId, tagId } = payload;
      check(id(contractId) && id(tagId));
      const contract = contracts.get(contractId);
      if (!contract || recoveredContracts.has(contractId)) continue;
      const key = contractId + ":" + tagId;
      if (type === "tag.remove") {
        contract.tags = contract.tags?.filter(tag => tag.id !== tagId);
        links.delete(key);
      } else {
        const tag = tags.get(tagId);
        if (!tag) continue;
        if (!contract.tags?.some(tag => tag.id === tagId)) contract.tags = [...contract.tags ?? [], tag];
        if (!links.has(key)) links.set(key, { contractId, tagId, createdAt });
      }
    }
  }
  db.contractTags = [...links.values()];
  if (!db.workspaces.some(row => row.id === w) && saved.workspaces[0]) db.workspaces.push(saved.workspaces[0]);
  if (!full && !db.syncMetadata[w]?.remoteRevision && saved.syncMetadata[w]) db.syncMetadata[w] = saved.syncMetadata[w];
  db.outbox.push(...additions);
  return db;
}

export async function validateWorkspace(user: AuthUser, payload: unknown) {
  const { database } = assertWorkspaceShape(user, payload);
  await flushLocalDbWrites();
  merge(loadDb(), database, user.workspaceId);
}

export async function restoreWorkspace(user: AuthUser, payload: unknown) {
  const { database, caches } = assertWorkspaceShape(user, payload);
  // Never replace a fresher server cache. User edits are preserved independently
  // in the atomic outbox and projected over these values by the repositories.
  const inserted = new Map<string, string>();
  try {
    for (const [key, value] of Object.entries(caches)) {
      if (localStorage.getItem(key) !== null) continue;
      const raw = JSON.stringify(value);
      localStorage.setItem(key, raw);
      inserted.set(key, raw);
    }
    await restoreLocalDb(db => merge(db, database, user.workspaceId));
  } catch (error) {
    for (const [key, raw] of inserted) {
      if (localStorage.getItem(key) === raw) localStorage.removeItem(key);
    }
    throw error;
  }
}
