import { useSupabaseRestriction } from "../../data/supabase/serviceRestriction";
import { SYNC_INTERVAL_MS } from "../../lib/syncInterval";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "../auth/auth";
import { synchronizeImportReports } from "./contractImportReportSync";

export function useImportReportSync() {
  const { user, isLocked } = useAuth();
  const restricted = useSupabaseRestriction();
  const enabled = !restricted && import.meta.env.VITE_DATA_PROVIDER === "supabase" && Boolean(user?.taskSessionToken && !isLocked);
  return useQuery({
    queryKey: ["import-report-sync", user?.workspaceId, user?.id],
    enabled,
    networkMode: "online",
    staleTime: SYNC_INTERVAL_MS,
    queryFn: async () => {
      await synchronizeImportReports({ workspaceId: user!.workspaceId, userId: user!.id });
      return Date.now();
    },
    refetchInterval: enabled ? SYNC_INTERVAL_MS : false,
    refetchOnMount: true,
    refetchOnReconnect: "always",
    refetchOnWindowFocus: true,
    retry: 1
  });
}
