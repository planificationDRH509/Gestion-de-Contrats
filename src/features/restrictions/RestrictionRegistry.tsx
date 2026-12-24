import { isSupabaseRestricted, useSupabaseRestriction } from "../../data/supabase/serviceRestriction";
import { SYNC_INTERVAL_MS } from "../../lib/syncInterval";
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "../auth/auth";
import { normalizeNif } from "../contracts/contractImport";
import { readRestrictionCache, restrictionChangeKey, synchronizeRestrictions } from "./restrictionStore";
import type { RestrictionEntry } from "./restrictionImport";

type Registry = {
  rows: RestrictionEntry[];
  byNif: Map<string, string[]>;
  downloaded: boolean;
  pending: number;
  loading: boolean;
  syncing: boolean;
  notice?: string;
  unavailable: boolean;
  error: string;
  refresh: () => void;
};
const emptyRows: RestrictionEntry[] = [];
const RegistryContext = createContext<Registry>({
  rows: emptyRows, byNif: new Map(), downloaded: false, pending: 0, loading: false, syncing: false, unavailable: false, error: "", refresh: () => {}
});

export function RestrictionRegistry({ children }: { children: ReactNode }) {
  const { user, isLocked } = useAuth();
  const remote = import.meta.env.VITE_DATA_PROVIDER === "supabase";
  const actorId = user?.id ?? "";
  const enabled = Boolean(actorId) && !isLocked;
  const restricted = useSupabaseRestriction();
  const [connected, setOnline] = useState(navigator.onLine);
  const online = connected && !(remote && restricted);
  const client = useQueryClient();
  const local = useQuery({
    queryKey: ["restrictions-device", actorId], queryFn: () => readRestrictionCache(actorId),
    enabled, networkMode: "always", staleTime: Infinity, refetchOnMount: "always"
  });
  const shared = useQuery({
    queryKey: ["restrictions-sync", actorId], queryFn: async () => { await synchronizeRestrictions(actorId); return true; },
    enabled: enabled && online, staleTime: remote ? SYNC_INTERVAL_MS : 0, refetchOnMount: remote ? true : "always", refetchOnReconnect: false,
    refetchOnWindowFocus: remote ? true : "always", refetchInterval: remote ? SYNC_INTERVAL_MS : 30_000, retry: false
  });
  useEffect(() => {
    const refresh = async () => {
      const key = { queryKey: ["restrictions-device", actorId] };
      await client.cancelQueries(key);
      await client.invalidateQueries(key);
    };
    const storage = (event: StorageEvent) => { if (event.key === restrictionChangeKey) refresh(); };
    const connection = () => {
      // After an offline reload the query manager may never have seen the
      // offline event. Flush edits even when the last snapshot is still fresh.
      if (navigator.onLine) void client.invalidateQueries({ queryKey: ["restrictions-sync", actorId] }, { cancelRefetch: false });
      setOnline(navigator.onLine);
    };
    window.addEventListener("online", connection);
    window.addEventListener("offline", connection);
    window.addEventListener(restrictionChangeKey, refresh);
    window.addEventListener("storage", storage);
    return () => {
      window.removeEventListener(restrictionChangeKey, refresh); window.removeEventListener("storage", storage);
      window.removeEventListener("online", connection); window.removeEventListener("offline", connection);
    };
  }, [actorId, client]);
  const rows = local.data?.rows ?? emptyRows;
  const byNif = useMemo(() => {
    const result = new Map<string, string[]>();
    for (const row of rows) {
      const categories = result.get(row.nif);
      if (categories) categories.push(row.category);
      else result.set(row.nif, [row.category]);
    }
    return result;
  }, [rows]);
  const error = local.isError ? "Lecture de la copie hors ligne impossible." :
    online && shared.isError ? "Synchronisation de la liste de restriction impossible." : "";
  return <RegistryContext.Provider value={{
    loading: local.isPending, syncing: shared.isFetching,
    rows, byNif, downloaded: Boolean(local.data?.downloaded), pending: local.data?.pending ?? 0, notice: local.data?.notice,
    unavailable: Boolean(error || (!local.data?.downloaded && !online)), error,
    refresh: () => { void local.refetch(); if (navigator.onLine && !(remote && isSupabaseRestricted())) void shared.refetch({ cancelRefetch: false }); }
  }}>{children}</RegistryContext.Provider>;
}

export function useRestrictions() { return useContext(RegistryContext); }

export function restrictionWarning(byNif: Registry["byNif"], nif?: string | null) {
  const categories = byNif.get(normalizeNif(nif ?? "") ?? "");
  return categories ? `NIF sur la liste de restriction · ${categories.join(" · ")}` : "";
}

export function RestrictionWarning({ nif }: { nif?: string | null }) {
  const { byNif, unavailable, downloaded } = useRestrictions();
  if (!normalizeNif(nif ?? "")) return null;
  const warning = restrictionWarning(byNif, nif) || (!downloaded && unavailable ? "Liste de restriction indisponible." : "");
  return warning ? <div className="contract-mandate-warning no-print" role="status">
    <span className="material-symbols-rounded" aria-hidden="true">warning</span>{warning}
  </div> : null;
}
