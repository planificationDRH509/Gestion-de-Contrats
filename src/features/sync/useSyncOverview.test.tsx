import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { PropsWithChildren } from "react";
import { useSyncOverview } from "./useSyncOverview";

const mocks = vi.hoisted(() => ({
  flush: vi.fn(), tasks: vi.fn(), reports: vi.fn(), sendReports: vi.fn(), locked: false
}));
vi.mock("../auth/auth", () => ({ useAuth: () => ({
  user: { id: "agent", workspaceId: "office", taskSessionToken: "session" }, isLocked: mocks.locked
}) }));
vi.mock("../restrictions/RestrictionRegistry", () => ({
  useRestrictions: () => ({ pending: 3, error: "", loading: false, syncing: false })
}));
vi.mock("../contracts/contractImportReportSync", () => ({
  pendingImportReports: mocks.reports, synchronizeImportReports: mocks.sendReports
}));
vi.mock("../tasks/privateTaskOffline", () => ({ readPrivateTaskOfflineState: mocks.tasks }));
vi.mock("../tasks/privateTaskSync", () => ({ flushPrivateTaskOutbox: mocks.flush }));

const main = {
  isOnline: true, isSyncing: false, pendingCount: 4, lastSyncedAt: null, lastError: null,
  cached: { contracts: 0, applicants: 0, dossiers: 0, tags: 0 }
};
function setup() {
  const client = new QueryClient();
  const wrapper = ({ children }: PropsWithChildren) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  return renderHook(() => useSyncOverview(main), { wrapper });
}
beforeEach(() => {
  vi.stubEnv("VITE_DATA_PROVIDER", "supabase");
  mocks.locked = false;
  mocks.tasks.mockResolvedValue({ outbox: [{}, {}] });
  mocks.reports.mockResolvedValue(1);
  mocks.flush.mockResolvedValue(0);
});
afterEach(() => { cleanup(); vi.unstubAllEnvs(); vi.resetAllMocks(); });

it("counts all queues, updates after local changes and clears private errors on manual retry", async () => {
  mocks.flush.mockRejectedValueOnce(new Error("network"));
  const { result } = setup();
  await waitFor(() => expect(result.current.state.pendingCount).toBe(10));
  await waitFor(() => expect(result.current.state.lastError).toBe("Synchronisation des tâches impossible."));
  expect(mocks.reports).toHaveBeenCalledWith({ userId: "agent", workspaceId: "office" });
  mocks.tasks.mockResolvedValue({ outbox: [] });
  act(() => { window.dispatchEvent(new Event("private-task-count-changed")); });
  await waitFor(() => expect(result.current.state.pendingCount).toBe(8));
  mocks.reports.mockResolvedValue(0);
  await act(async () => { await result.current.refresh(); });
  await waitFor(() => expect(result.current.state).toMatchObject({ lastError: null, pendingCount: 7, additionalErrors: [] }));
  expect(mocks.sendReports).toHaveBeenCalledTimes(2);
});

it("does not read or upload private data while locked", async () => {
  mocks.locked = true;
  const { result } = setup();
  await act(async () => { await result.current.refresh(); });
  expect(result.current.state).toBe(main);
  expect(mocks.tasks).not.toHaveBeenCalled();
  expect(mocks.reports).not.toHaveBeenCalled();
  expect(mocks.flush).not.toHaveBeenCalled();
  expect(mocks.sendReports).not.toHaveBeenCalled();
});

it("retains private counts during a restriction and waits for unlock to resume sending", async () => {
  const { checkServiceResponse, checkRestrictedService } = await import("../../data/supabase/serviceRestriction");
  const origin = "https://private-queue-test.supabase.co";
  vi.stubEnv("VITE_SUPABASE_URL", origin);
  await expect(checkServiceResponse(origin, new Response("", { status: 402 }))).rejects.toThrow();
  const { result, rerender } = setup();
  await waitFor(() => expect(result.current.state.pendingCount).toBe(10));
  await act(async () => { await result.current.refresh(); });
  expect(mocks.flush).not.toHaveBeenCalled();
  expect(mocks.sendReports).not.toHaveBeenCalled();
  mocks.locked = true;
  rerender();
  await act(async () => { await checkRestrictedService(async () => true, true); });
  expect(mocks.flush).not.toHaveBeenCalled();
  expect(mocks.sendReports).not.toHaveBeenCalled();
  mocks.locked = false;
  rerender();
  await waitFor(() => expect(mocks.flush).toHaveBeenCalledOnce());
  expect(mocks.sendReports).toHaveBeenCalledOnce();
});
