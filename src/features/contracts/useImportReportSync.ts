import { useQuery } from "@tanstack/react-query";
import { useAuth } from "../auth/auth";
import { synchronizeImportReports } from "./contractImportReportSync";

export function useImportReportSync() {
  const { user, isLocked } = useAuth();
  const enabled = import.meta.env.VITE_DATA_PROVIDER === "supabase" && Boolean(user?.taskSessionToken && !isLocked);
  return useQuery({
    queryKey: ["import-report-sync", user?.workspaceId, user?.id],
    enabled,
    networkMode: "online",
    staleTime: 0,
    queryFn: async () => {
      await synchronizeImportReports({ workspaceId: user!.workspaceId, userId: user!.id });
      return Date.now();
    },
    refetchInterval: enabled ? 60_000 : false,
    refetchOnMount: "always",
    refetchOnReconnect: "always",
    refetchOnWindowFocus: true,
    retry: 1
  });
}
