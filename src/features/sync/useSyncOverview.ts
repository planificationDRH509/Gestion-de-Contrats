import { useSupabaseRestriction } from "../../data/supabase/serviceRestriction";
import { SYNC_INTERVAL_MS } from "../../lib/syncInterval";
import { useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { SupabaseSyncState } from "../../data/supabase/supabaseProvider";
import { useAuth } from "../auth/auth";
import { pendingImportReports } from "../contracts/contractImportReportSync";
import { useImportReportSync } from "../contracts/useImportReportSync";
import { useRestrictions } from "../restrictions/RestrictionRegistry";
import { readPrivateTaskOfflineState } from "../tasks/privateTaskOffline";
import { flushPrivateTaskOutbox } from "../tasks/privateTaskSync";

/** Include private queues in the display, never in the shared workspace database. */
export function useSyncOverview(main: SupabaseSyncState) {
  const { user, isLocked } = useAuth();
  const client = useQueryClient();
  const userId = user?.id ?? "";
  const workspaceId = user?.workspaceId ?? "";
  const token = user?.taskSessionToken ?? "";
  const enabled = import.meta.env.VITE_DATA_PROVIDER === "supabase" && Boolean(token && !isLocked);
  const restricted = useSupabaseRestriction();
  const restrictions = useRestrictions();
  const reports = useImportReportSync();
  const tasks = useQuery({
    queryKey: ["private_tasks", userId, "upload"],
    enabled: enabled && !restricted, networkMode: "online", retry: false,
    refetchInterval: SYNC_INTERVAL_MS, refetchIntervalInBackground: true,
    refetchOnReconnect: "always", refetchOnMount: "always",
    queryFn: async () => {
      const sent = await flushPrivateTaskOutbox({ id: userId, taskSessionToken: token });
      if (sent) await client.invalidateQueries({ queryKey: ["private_tasks", userId], exact: true });
      return sent;
    }
  });
  const counts = useQuery({
    queryKey: ["private_tasks", userId, "pending", workspaceId],
    enabled, networkMode: "always", retry: false, refetchOnMount: "always",
    queryFn: async () => {
      const [local, pendingReports] = await Promise.all([
        readPrivateTaskOfflineState(userId, token), pendingImportReports({ userId, workspaceId })
      ]);
      return { tasks: local.outbox.length, reports: pendingReports };
    }
  });

  const refreshCounts = counts.refetch;
  useEffect(() => {
    if (!enabled) return;
    let taskTimer: number | undefined, reportTimer: number | undefined;
    const refresh = () => { void refreshCounts(); };
    const queued = () => {
      window.clearTimeout(taskTimer);
      taskTimer = window.setTimeout(() => {
        void client.invalidateQueries({ queryKey: ["private_tasks", userId, "upload"] }, { cancelRefetch: false });
      }, 300);
    };
    const changed = () => {
      refresh();
      window.clearTimeout(reportTimer);
      reportTimer = window.setTimeout(() => {
        void client.invalidateQueries({ queryKey: ["import-report-sync", workspaceId, userId] }, { cancelRefetch: false });
      }, 500);
    };
    window.addEventListener("private-task-count-changed", refresh);
    window.addEventListener("contribution-private-task-queued", queued);
    window.addEventListener("import-report-changed", changed);
    return () => {
      window.clearTimeout(taskTimer);
      window.clearTimeout(reportTimer);
      window.removeEventListener("private-task-count-changed", refresh);
      window.removeEventListener("contribution-private-task-queued", queued);
      window.removeEventListener("import-report-changed", changed);
    };
  }, [enabled, client, refreshCounts, userId, workspaceId]);

  useEffect(() => {
    if (enabled) void refreshCounts();
  }, [enabled, refreshCounts, reports.dataUpdatedAt, reports.errorUpdatedAt, tasks.dataUpdatedAt, tasks.errorUpdatedAt]);

  const refresh = async () => {
    if (!enabled || restricted || !navigator.onLine) return;
    await Promise.all([
      tasks.refetch({ cancelRefetch: false }).then(result => {
        // A successful upload already refreshed the open task list.
        if (!result.data) return client.invalidateQueries({ queryKey: ["private_tasks", userId], exact: true }, { cancelRefetch: false });
      }),
      reports.refetch({ cancelRefetch: false }),
      client.invalidateQueries({ queryKey: ["restrictions-sync", userId] }, { cancelRefetch: false })
    ]);
    await refreshCounts();
  };
  if (!enabled) return { state: main, refresh };

  const errors = [
    counts.isError && "Lecture des modifications en attente impossible.",
    !restricted && tasks.isError && "Synchronisation des tâches impossible.",
    !restricted && reports.isError && "Synchronisation des rapports d’import impossible.",
    restrictions.error
  ].filter((message): message is string => Boolean(message));
  const state: SupabaseSyncState = {
    ...main,
    checkingPending: counts.isPending || restrictions.loading,
    isSyncing: main.isSyncing || tasks.isFetching || reports.isFetching || restrictions.syncing,
    pendingCount: main.pendingCount + (counts.data?.tasks ?? 0) + (counts.data?.reports ?? 0) + restrictions.pending,
    lastError: main.lastError || errors[0] || null,
    additionalErrors: errors
  };
  return { state, refresh };
}
