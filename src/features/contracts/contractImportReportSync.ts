import { getSupabaseClient } from "../../data/supabase/supabaseClient";
import type { Json } from "../../data/supabase/database.types";
import { importDraftIdentityKey, withImportStorage, type ImportRecord } from "../../data/local/contractImportStorage";
import { withBrowserLock } from "../../lib/browserLock";
import { importDraftKey, readStoredDraft, type ContractImportDraftState } from "./contractImportDraft";
import { notifyReportChange, reportPrefix, type ImportReport, type ReportDraft } from "./contractImportReport";

type Document = { version: 1; report: ImportReport; draft: ReportDraft };
type RemoteRecord = { revision: string; document: Document };
type SyncState = { revision: string; change: string | null };
type Scope = { workspaceId: string; userId: string };
const openEditors = new Set<string>();

/** Inspect the revision tokens only. Report drafts may contain thousands of rows. */
export function pendingImportReports({ workspaceId, userId }: Scope) {
  return withImportStorage(async store => {
    const prefix = reportPrefix(workspaceId, userId);
    const keys = await store.listKeys(prefix);
    if (!keys.length) return 0;
    const [bases, changes] = await Promise.all([
      store.readMany<SyncState>(keys.map(key => `sync:${key}`)),
      store.readMany<string>(keys.map(key => `${importDraftKey(workspaceId, userId, key.slice(prefix.length))}:change`))
    ]);
    return bases.filter((base, i) => !base || base.change !== (changes[i] ?? null)).length;
  });
}

// A download may advance the draft revision. Defer it while an editor holds the report.
export function holdReportEditor(scope: Scope, id: string) {
  const key = importDraftKey(scope.workspaceId, scope.userId, id);
  openEditors.add(key);
  let release!: () => void;
  const closed = new Promise<void>(resolve => { release = resolve; });
  if (navigator.locks) void navigator.locks.request(key, { mode: "shared" }, () => closed);
  return () => { openEditors.delete(key); release(); notifyReportChange(); };
}

function portableDraft({ revision: _revision, updatedAt: _updatedAt, ...draft }: ContractImportDraftState): ReportDraft {
  return draft;
}

// JSONB can return object keys in a different order from IndexedDB.
async function digest(value: unknown) {
  const json = JSON.stringify(value, (_key, item) => item && typeof item === "object" && !Array.isArray(item)
    ? Object.fromEntries(Object.keys(item).sort().map(key => [key, item[key]])) : item);
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(json));
  return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, "0")).join("");
}

function remoteStore({ workspaceId, userId }: Scope) {
  const table = getSupabaseClient().from("private_import_reports");
  const owner = { owner_id: userId, workspace_id: workspaceId };
  return {
    async list() {
      const heads = new Map<string, string>();
      let after = "";
      for (;;) {
        const { data, error } = await table.select("report_id,revision").match(owner)
          .gt("report_id", after).order("report_id").limit(100);
        if (error) throw error;
        for (const row of data) heads.set(row.report_id, row.revision);
        if (data.length < 100) return heads;
        after = data[data.length - 1].report_id;
      }
    },
    async get(id: string): Promise<RemoteRecord> {
      const { data, error } = await table.select("revision,document").match(owner).eq("report_id", id).single();
      if (error) throw error;
      const document = data.document as unknown as Document;
      if (document?.version !== 1 || document.report?.id !== id || !Array.isArray(document.report.issues)
        || !Array.isArray(document.draft?.editableRows) || !Array.isArray(document.draft.mapping)
        || !Array.isArray(document.draft.selectedRowIds) || typeof document.draft.clipboardText !== "string") {
        throw new Error("Format de rapport en ligne non reconnu.");
      }
      return { document, revision: data.revision };
    },
    async put(document: Document, revision: string, previous?: string) {
      const values = { document: document as unknown as Json, revision };
      const target = { ...owner, report_id: document.report.id };
      const result = previous
        ? await table.update(values).match(target).eq("revision", previous).select("report_id").maybeSingle()
        : await table.insert({ ...target, ...values }).select("report_id").single();
      if (result.error?.code === "23505") return false;
      if (result.error) throw result.error;
      return Boolean(result.data);
    }
  };
}

export async function synchronizeImportReports(scope: Scope, remote = remoteStore(scope)) {
  const { workspaceId, userId } = scope;
  return withBrowserLock(`report-sync:${workspaceId}:${userId}`, async () => {
    const heads = await remote.list();
    const prefix = reportPrefix(workspaceId, userId);
    const localKeys = await withImportStorage(store => store.listKeys(prefix));
    let anotherPass = false;
    for (const id of new Set([...localKeys.map(key => key.slice(prefix.length)), ...heads.keys()])) {
      const key = prefix + id;
      const draftKey = importDraftKey(workspaceId, userId, id);
      const head = heads.get(id);
      const local = await withImportStorage(async store => {
        const base = await store.read<SyncState>(`sync:${key}`);
        const change = await store.read<string>(`${draftKey}:change`) ?? null;
        if (base && base.revision === head && base.change === change) return null;
        const report = await store.read<ImportReport>(key);
        const source = await store.read<ContractImportDraftState>(`source:${key}`);
        const working = await readStoredDraft(store, draftKey);
        return { report, base, change, source, draft: working ?? source };
      });
      if (!local) continue;
      const { report } = local;
      if (report && !local.draft) throw new Error("Source du rapport local introuvable.");
      const draft = local.draft && portableDraft(local.draft);
      const revision = draft && await digest(draft);
      const baseRevision = local.base?.revision ?? (local.source && await digest(portableDraft(local.source)));
      if (report && draft && revision && (!head || head === revision || head === baseRevision)) {
        if (head !== revision && !await remote.put({ version: 1, report, draft }, revision, head)) {
          anotherPass = true;
          continue;
        }
        // A concurrent edit has a new change token and is sent on the next pass.
        await withImportStorage(store => store.write([{ key: `sync:${key}`, value: { revision, change: local.change } }]));
        continue;
      }

      const incoming = await remote.get(id);
      const forkId = revision && revision !== baseRevision && revision !== incoming.revision
        ? await digest([id, revision]) : null;
      const apply = async () => {
        await withImportStorage(async store => {
          if ((await store.read<string>(`${draftKey}:change`) ?? null) !== local.change) {
            anotherPass = true;
            return;
          }
          const { document } = incoming;
          const records: ImportRecord[] = [
            { key, value: document.report },
            { key: `source:${key}`, value: { ...document.draft, updatedAt: document.report.savedAt } },
            { key: `sync:${key}`, value: { revision: incoming.revision, change: null } }
          ];
          if (forkId && report && draft) {
            const forkKey = reportPrefix(workspaceId, userId) + forkId;
            if (!await store.read(forkKey)) {
              records.push({ key: forkKey, value: { ...report, id: forkId, dossier: `${report.dossier || "Import Excel"} (copie en conflit)` } },
                { key: `source:${forkKey}`, value: { ...draft, updatedAt: local.draft!.updatedAt } });
            }
            anotherPass = true;
          }
          const rows = await store.listKeys(`${draftKey}:row:`);
          await store.write(records, [draftKey, importDraftIdentityKey(draftKey), `${draftKey}:change`, ...rows]);
        });
      };
      if (openEditors.has(draftKey)) continue;
      if (navigator.locks) await navigator.locks.request(draftKey, { ifAvailable: true }, lock => lock ? apply() : undefined);
      else await apply();
    }
    if (anotherPass) notifyReportChange();
  });
}
