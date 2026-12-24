import { z } from "zod";
import type { AuthUser } from "../auth/auth";
import { readAccountLockout } from "../auth/accountLockout";
import { equalRecords } from "../../data/local/recordStore";
import { withBrowserLock } from "../../lib/browserLock";
import { withImportStorage, importRowKey, type ImportRecord, type ImportStorage } from "../../data/local/contractImportStorage";
import { importDraftKey } from "../contracts/contractImportDraft";
import { reportPrefix } from "../contracts/contractImportReport";
import { applyPendingTaskEdits, readPrivateTaskOfflineState, privateTaskOperationTarget, restorePrivateTaskState,
  type PrivateTaskOfflineState } from "../tasks/privateTaskOffline";
import { addRestrictionBackup, captureRestrictionBackup, restrictionChangeKey, restrictionSequence,
  type RestrictionBackup } from "../restrictions/restrictionStore";

const id = z.string().min(1);
const status = z.enum(["todo", "in_progress", "done"]);
const kind = z.enum(["task", "note"]).optional();
const notes = z.string().optional();
const operation = { id, createdAt: id, sent: z.boolean().optional(), missing: z.boolean().optional() };
const row = z.object({ nif: id, firstName: z.string(), lastName: z.string(), category: id }).strict();
const schema = z.object({
  userId: id, workspaceId: id,
  tasks: z.object({
    version: z.literal(1), cachedAt: z.string().nullable(),
    recipients: z.array(z.object({ id, username: z.string(), fullName: z.string() }).strict()),
    tasks: z.array(z.object({ id, kind, notes, status, content: z.string(), completed: z.boolean(),
      completedAt: z.string().nullable(), createdAt: id, updatedAt: id, createdBy: id,
      createdByUsername: z.string(), createdByName: z.string() }).strict()),
    outbox: z.array(z.discriminatedUnion("type", [
      z.object({ ...operation, type: z.literal("create"), kind, notes, status, content: z.string(),
        tempTaskId: id.nullable(), assigneeId: id.nullable() }).strict(),
      z.object({ ...operation, type: z.literal("edit"), taskId: id, content: z.string(), notes: z.string() }).strict(),
      z.object({ ...operation, type: z.literal("status"), taskId: id, status }).strict(),
      z.object({ ...operation, type: z.literal("delete"), taskId: id }).strict()
    ]))
  }).strict(),
  restrictions: z.object({
    snapshot: z.object({ revision: z.string().nullable(), rows: z.array(row) }).strict().nullable(),
    notice: z.string().nullable(),
    batches: z.array(z.object({ id: z.string().min(1).max(150).regex(/^[^:]+$/), change: z.discriminatedUnion("kind", [
      z.object({ kind: z.literal("import"), items: z.array(row).min(1) }).strict(),
      z.object({ kind: z.literal("change"), items: z.array(z.object({ before: row, after: row.nullable() }).strict()).min(1) }).strict()
    ]) }).strict())
  }).strict(),
  imports: z.array(z.object({ key: id, value: z.unknown() }).strict())
}).strict();

function check(condition: unknown): asserts condition {
  if (!condition) throw new Error("Sauvegarde privée incomplète ou incompatible avec ce compte.");
}
function compatible(condition: boolean) {
  if (!condition) throw new Error("Des modifications locales sont différentes. Restauration interrompue pour les préserver.");
}
function scope(user: AuthUser) {
  const suffix = user.workspaceId + ":" + user.id + ":";
  const report = reportPrefix(user.workspaceId, user.id);
  return { draft: importDraftKey(user.workspaceId, user.id), report, source: "source:" + report,
    sync: "sync:" + report, working: "contract_import_report_draft:" + suffix,
    mapping: "contract_import_mapping:" + suffix, batch: "contract_import_batch:" + suffix };
}

// Request and dossier journals predate account-specific keys. Only take the
// journals whose stable row IDs belong to this user's own drafts or batches.
function journalKeys(user: AuthUser, records: ImportRecord[]) {
  const keys = new Map<string, string>();
  const remember = (id: unknown) => {
    if (typeof id !== "string" || !id) return;
    for (const type of ["request", "dossier"]) keys.set("contract_import_" + type + ":" + user.workspaceId + ":" + id, id);
  };
  for (const { value } of records) {
    const item = value as { rowId?: string; contractId?: string; editableRows?: { contractId?: string }[] };
    remember(item.rowId);
    remember(item.contractId);
    if (Array.isArray(item.editableRows)) item.editableRows.forEach(row => remember(row.contractId));
  }
  return keys;
}

async function readImports(user: AuthUser, store: ImportStorage) {
  const { draft, ...prefixes } = scope(user);
  const [metadata, ...groups] = await Promise.all([
    store.read(draft), ...[draft + ":", ...Object.values(prefixes)].map(prefix => store.list<unknown>(prefix))
  ] as const);
  const records = groups.flat();
  if (metadata !== undefined) records.unshift({ key: draft, value: metadata });
  const candidates = journalKeys(user, records);
  if (candidates.size) {
    const keys = (await Promise.all(["request", "dossier"].map(type =>
      store.listKeys("contract_import_" + type + ":" + user.workspaceId + ":")))).flat().filter(key => candidates.has(key));
    const values = await store.readMany(keys);
    keys.forEach((key, i) => records.push({ key, value: values[i] }));
  }
  return records;
}

export async function captureAuxiliary(user: AuthUser) {
  check(user.taskSessionToken);
  const [tasks, restrictions, imports] = await Promise.all([
    readPrivateTaskOfflineState(user.id, user.taskSessionToken), captureRestrictionBackup(user.id),
    withImportStorage(store => readImports(user, store))
  ]);
  return { userId: user.id, workspaceId: user.workspaceId, tasks, restrictions, imports };
}

type Auxiliary = Awaited<ReturnType<typeof captureAuxiliary>>;

export function assertAuxiliaryShape(user: AuthUser, payload: unknown): Auxiliary {
  const parsed = schema.safeParse(payload);
  check(parsed.success && user.taskSessionToken && parsed.data.userId === user.id && parsed.data.workspaceId === user.workspaceId);
  const data = parsed.data as Auxiliary;
  for (const rows of [data.tasks.tasks, data.tasks.outbox, data.restrictions.batches]) {
    check(new Set(rows.map(item => item.id)).size === rows.length);
  }
  const p = scope(user);
  const all = new Map(data.imports.map(r => [r.key, r.value]));
  check(all.size === data.imports.length);
  const journals = journalKeys(user, data.imports);
  for (const { key, value } of data.imports) {
    check(value !== undefined && value !== null);
    if (journals.has(key)) {
      const request = value as { id: string; workspaceId: string };
      check(key.startsWith("contract_import_dossier:") ? typeof value === "string" :
        request.id === journals.get(key) && request.workspaceId === user.workspaceId);
      continue;
    }
    if (key.startsWith(p.mapping)) { check(Array.isArray(value)); continue; }
    if (key.startsWith(p.report)) {
      check((value as { id: string }).id === key.slice(p.report.length) && all.has("source:" + key));
      continue;
    }
    if (key.startsWith(p.source) || key.startsWith(p.sync)) {
      check(all.has(key.slice(key.indexOf(":") + 1)));
      continue;
    }
    const base = key.split(":row:")[0].replace(/:(identity|change)$/, "");
    check(base === p.draft || base.startsWith(p.working) || base.startsWith(p.batch));
    check(all.has(base));
    const item = value as { id: string; rowId: string; rowIds: string[]; workspaceId: string; userId: string; recordType: string };
    if (key === base && base.startsWith(p.batch)) {
      check(item.recordType === "batch" && item.workspaceId === user.workspaceId && item.userId === user.id && base === p.batch + item.id);
    } else if (key === base) {
      check(item.recordType === "draft" && Array.isArray(item.rowIds) && item.rowIds.every(id => all.has(importRowKey(key, id))));
    } else if (key.includes(":row:")) {
      check(key === importRowKey(base, base.startsWith(p.batch) ? item.rowId : item.id));
    }
  }
  return data;
}

function mergeTasks(local: PrivateTaskOfflineState, saved: PrivateTaskOfflineState): PrivateTaskOfflineState {
  const current = new Map(local.outbox.map(op => [op.id, op]));
  const busy = new Set(local.outbox.map(privateTaskOperationTarget));
  const targets = new Set<string>();
  const additional = saved.outbox.filter(op => {
    const existing = current.get(op.id);
    if (existing) {
      compatible(equalRecords({ ...op, sent: existing.sent, missing: existing.missing }, existing));
      return false;
    }
    const target = privateTaskOperationTarget(op);
    compatible(!busy.has(target));
    targets.add(target);
    return true;
  });
  const fresh = !local.cachedAt && !local.tasks.length && !local.outbox.length;
  // Local confirmed rows win over older cached fields. Restore the edits
  // themselves, retaining a missing task if it still has unsent changes.
  const tasks = fresh ? saved.tasks : applyPendingTaskEdits([
    ...saved.tasks.filter(task => targets.has(task.id)), ...local.tasks
  ], additional);
  return { version: 1, tasks, recipients: local.recipients.length ? local.recipients : saved.recipients,
    outbox: [...local.outbox, ...additional], cachedAt: fresh ? saved.cachedAt : local.cachedAt };
}

function mergeRestrictions(local: RestrictionBackup, saved: RestrictionBackup): RestrictionBackup {
  const current = new Map(local.batches.map(batch => [batch.id, batch.change]));
  const batches = saved.batches.filter(batch => {
    const existing = current.get(batch.id);
    if (existing) compatible(equalRecords(batch.change, existing));
    return !existing;
  });
  compatible(!batches.length || !current.size);
  return { snapshot: local.snapshot ? null : saved.snapshot, batches, notice: local.notice ? null : saved.notice };
}

// An author keeps the initial source alongside an editable draft. Another
// browser downloads that same draft as its source, with no local revision.
function reportDraft(values: Map<string, unknown>, report: string, working: string) {
  const metadata = values.get(working) as { rowIds: string[]; recordType: string } | undefined;
  let effective = values.get("source:" + report);
  if (metadata) {
    const { rowIds, recordType: _type, ...draft } = metadata;
    effective = { ...draft, editableRows: rowIds.map(id => values.get(importRowKey(working, id))) };
  }
  if (!effective) return;
  const { revision: _revision, updatedAt: _updatedAt, ...portable } = effective as Record<string, unknown>;
  return portable;
}

async function missingImports(user: AuthUser, store: ImportStorage, records: ImportRecord[]) {
  const p = scope(user);
  const saved = new Map(records.map(r => [r.key, r.value]));
  const keys = [...saved.keys()].filter(key => !key.startsWith(p.working));
  const [values, working] = await Promise.all([store.readMany(keys), store.list(p.working)]);
  const local = new Map(keys.map((key, i) => [key, values[i]]));
  for (const { key, value } of working) local.set(key, value);

  const confirmed = new Set<string>();
  for (const key of keys) {
    if (!key.startsWith(p.report) || !equalRecords(saved.get(key), local.get(key))) continue;
    const receipt = "sync:" + key;
    const revision = (saved.get(receipt) as { revision?: string } | undefined)?.revision;
    if (!revision || revision !== (local.get(receipt) as { revision?: string } | undefined)?.revision) continue;
    const reportId = key.slice(p.report.length);
    const draft = p.working + reportId;
    if (equalRecords(reportDraft(saved, key, draft), reportDraft(local, key, draft))) confirmed.add(reportId);
  }
  return records.filter(({ key, value }) => {
    // Keep the local source and change token together. Reintroducing an
    // already uploaded working copy would mark the report pending again.
    if (key.startsWith(p.source) && confirmed.has(key.slice(p.source.length))) return false;
    if (key.startsWith(p.working) && confirmed.has(key.slice(p.working.length).split(":")[0])) return false;
    const existing = local.get(key);
    if (existing === undefined) return true;
    // Keep this device's column preferences and confirmed sync receipts.
    if (!key.startsWith(p.mapping) && !key.startsWith(p.sync)) compatible(equalRecords(existing, value));
    return false;
  });
}

export async function validateAuxiliary(user: AuthUser, payload: unknown) {
  const saved = assertAuxiliaryShape(user, payload);
  const [tasks, restrictions] = await Promise.all([
    readPrivateTaskOfflineState(user.id, user.taskSessionToken!), captureRestrictionBackup(user.id),
    withImportStorage(store => missingImports(user, store, saved.imports))
  ]);
  mergeTasks(tasks, saved.tasks);
  mergeRestrictions(restrictions, saved.restrictions);
}

export async function restoreAuxiliary(user: AuthUser, payload: unknown) {
  const saved = assertAuxiliaryShape(user, payload);
  const active = () => {
    const auth = JSON.parse(localStorage.getItem("contribution_auth") ?? "null");
    check(auth?.id === user.id && auth.workspaceId === user.workspaceId && auth.taskSessionToken === user.taskSessionToken &&
      auth.role === user.role && !readAccountLockout(user.id).suspended && localStorage.getItem("contribution_manual_lock") !== user.id);
  };
  // The archive holds contract-import-run before taking the outbox lock.
  await withBrowserLock("report-sync:" + user.workspaceId + ":" + user.id, () =>
      withBrowserLock("private-task-sync:" + user.id, () =>
        withBrowserLock(restrictionChangeKey, async () => {
          active();
          const sequence = await restrictionSequence();
          const restrictions = mergeRestrictions(await captureRestrictionBackup(user.id), saved.restrictions);
          mergeTasks(await readPrivateTaskOfflineState(user.id, user.taskSessionToken!), saved.tasks);
          await withImportStorage(async store => {
            const records = await missingImports(user, store, saved.imports);
            active();
            if (records.length) await store.write(records);
          });
          active();
          await addRestrictionBackup(user.id, restrictions, sequence);
          active();
          await restorePrivateTaskState(user.id, user.taskSessionToken!, current => mergeTasks(current, saved.tasks));
        })));
}
