import { isSupabaseRestricted } from "../../data/supabase/serviceRestriction";
import { SYNC_INTERVAL_MS } from "../../lib/syncInterval";
import { useCallback, useEffect, useRef } from "react";
import { z } from "zod";
import { sqliteApiRequest } from "../../data/local/sqliteApiClient";
import { getSupabaseClient } from "../../data/supabase/supabaseClient";
import { withBrowserLock } from "../../lib/browserLock";
import { parseFiscalYear } from "../../lib/contractFiscalYear";
import { createId } from "../../lib/uuid";
import { layoutSchema } from "./useListOrder";

type Scope = { userId: string; workspaceId: string };
type Layout = z.infer<typeof layoutSchema>;
const recordSchema = z.object({
  fiscal_year: z.string().refine(year => Boolean(parseFiscalYear(year))),
  revision: z.string().min(1), document: layoutSchema
});
type LayoutRecord = z.infer<typeof recordSchema>;
type Store = { list(): Promise<unknown>; put(row: LayoutRecord, previous?: string): Promise<boolean> };

function storeFor(scope: Scope): Store {
  if (import.meta.env.VITE_DATA_PROVIDER !== "supabase") {
    const path = "/lot-magnets?" + new URLSearchParams(scope);
    return {
      list: () => sqliteApiRequest(path),
      put: (row, previous) => sqliteApiRequest(path, { method: "POST", body: { ...row, previous } })
    };
  }
  const owner = { workspace_id: scope.workspaceId, owner_id: scope.userId };
  const table = getSupabaseClient().from("private_lot_magnets");
  return {
    async list() {
      const { data, error } = await table.select("fiscal_year,revision,document").match(owner);
      if (error) throw error;
      return data;
    },
    async put({ fiscal_year, revision, document }, previous) {
      const target = { ...owner, fiscal_year };
      const result = previous
        ? await table.update({ revision, document }).match(target).eq("revision", previous).select("revision")
        : await table.insert({ ...target, revision, document }).select("revision");
      if (result.error?.code === "23505") return false;
      if (result.error) throw result.error;
      return result.data.length === 1;
    }
  };
}

function localLayout(key: string): Layout {
  return layoutSchema.parse({
    ids: JSON.parse(localStorage.getItem("lot-order:" + key) ?? "[]"),
    magnets: JSON.parse(localStorage.getItem("lot-magnets:" + key) ?? "[]")
  });
}
const equal = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

// Apply only the local membership and name changes to the latest remote layout.
// A device with an older cache cannot restore a lot detached on another device.
function merge(base: Layout | undefined, local: Layout, remote: Layout): Layout {
  if (equal(local, base) || (!base && !local.magnets.length)) return remote;
  if (equal(base, remote) || equal(local, remote)) return local;
  const previous = new Map(base?.magnets.map(m => [m.id, m]));
  const before = new Map(base?.magnets.flatMap(m => m.ids.map(id => [id, m.id] as const)));
  const after = new Map(local.magnets.flatMap(m => m.ids.map(id => [id, m.id] as const)));
  const groups = remote.magnets.map(m => ({
    ...m, ids: m.ids.filter(id => before.get(id) === after.get(id))
  }));
  for (const m of local.magnets) {
    const old = previous.get(m.id);
    const target = groups.find(item => item.id === m.id);
    const added = m.ids.filter(id => before.get(id) !== m.id);
    if (target) {
      if (old && old.name !== m.name) target.name = m.name;
      target.ids.push(...added);
    } else if (added.length) groups.push({ ...m, ids: added });
  }
  return {
    ids: equal(local.ids, base?.ids ?? []) ? remote.ids : local.ids,
    magnets: groups.filter(m => m.ids.length)
  };
}

export async function syncLotMagnets(scope: Scope, store = storeFor(scope)) {
  const prefix = JSON.stringify([scope.workspaceId, scope.userId]).slice(0, -1) + ",";
  return withBrowserLock("lot-magnets:" + prefix, async () => {
    const rows = recordSchema.array().parse(await store.list());
    const remote = new Map(rows.map(row => [row.fiscal_year, row]));
    const years = new Set(remote.keys());
    // Include pre-sync magnets and offline changes, even after switching years.
    for (const storageKey of Object.keys(localStorage)) {
      if (!storageKey.startsWith("lot-magnets:" + prefix)) continue;
      const year = JSON.parse(storageKey.slice("lot-magnets:".length))[2];
      if (typeof year === "string" && parseFiscalYear(year)) years.add(year);
    }
    for (const year of years) {
      const key = JSON.stringify([scope.workspaceId, scope.userId, year]);
      const baseKey = "lot-synced:" + key;
      const saved = localStorage.getItem(baseKey);
      const base = saved ? layoutSchema.parse(JSON.parse(saved)) : undefined;
      const row = remote.get(year);
      const local = localLayout(key);
      if (!row && (!local.magnets.length || base)) continue;
      if (!local.magnets.length && !base?.magnets.length && !row?.document.magnets.length) continue;
      const document = row ? merge(base, local, row.document) : local;
      if (!equal(document, row?.document)) {
        const ok = await store.put({ fiscal_year: year, document, revision: createId() }, row?.revision);
        if (!ok) throw new Error("Les aimants ont changé sur un autre appareil.");
      }
      // Rebase any edits made while the request was in flight.
      const latest = localLayout(key);
      const next = equal(latest, local) ? document : merge(local, latest, document);
      if (!equal(latest, next)) {
        localStorage.setItem("lot-order:" + key, JSON.stringify(next.ids));
        localStorage.setItem("lot-magnets:" + key, JSON.stringify(next.magnets));
        window.dispatchEvent(new CustomEvent("lot-magnets-downloaded", { detail: key }));
      }
      if (!equal(base, document)) localStorage.setItem(baseKey, JSON.stringify(document));
    }
  });
}

export function useLotMagnetSync(workspaceId: string, userId: string, viewingLots: boolean) {
  const retry = useRef(false);
  const lastCheck = useRef(0);
  const run = useCallback(async () => {
    if (!workspaceId || !userId) return;
    if (!navigator.onLine || (import.meta.env.VITE_DATA_PROVIDER === "supabase" && isSupabaseRestricted())) { retry.current = true; return; }
    try {
      lastCheck.current = Date.now();
      await syncLotMagnets({ workspaceId, userId });
      retry.current = false;
    } catch (error) {
      retry.current = true;
      console.warn("Synchronisation des aimants en attente.", error);
    }
  }, [workspaceId, userId]);
  useEffect(() => {
    if (!workspaceId || !userId) return;
    let timer: number | undefined;
    const remote = import.meta.env.VITE_DATA_PROVIDER === "supabase";
    const refresh = () => {
      if (document.visibilityState !== "visible") return;
      if (retry.current || (viewingLots && (!remote || Date.now() - lastCheck.current >= SYNC_INTERVAL_MS))) void run();
    };
    const edited = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(run, 250);
    };
    void run();
    const interval = window.setInterval(refresh, remote ? SYNC_INTERVAL_MS : 30_000);
    window.addEventListener("lot-magnets-edited", edited);
    window.addEventListener("online", run);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearTimeout(timer);
      window.clearInterval(interval);
      window.removeEventListener("lot-magnets-edited", edited);
      window.removeEventListener("online", run);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [workspaceId, userId, viewingLots, run]);
  return run;
}
