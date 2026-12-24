import { act, cleanup, render, fireEvent, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
const sync = vi.hoisted(() => ({ outbox: vi.fn(), workspace: vi.fn(), pending: 1, incremental: false, checkedAt: "" }));
vi.mock("../../data/supabase/supabaseProvider", () => ({
  syncSupabaseOutbox: sync.outbox, syncSupabaseWorkspace: sync.workspace,
  getSupabaseSyncState: () => ({ pendingCount: sync.pending, isSyncing: false, incremental: sync.incremental, lastCheckedAt: sync.checkedAt })
}));
vi.mock("../../features/auth/auth", () => ({ useAuth: () => ({ user: { id: "u", workspaceId: "w", name: "Agent" }, isLocked: false }) }));
vi.mock("./Sidebar", () => ({ Sidebar: ({ onSync, onResizeStart }: { onSync: () => void; onResizeStart: () => void }) => <>
  <button onClick={onSync}>Actualiser maintenant</button>
  <button onMouseDown={onResizeStart}>Redimensionner</button>
</> }));
vi.mock("../../features/lists/PendingListNifs", () => ({ PendingNifNotifications: () => null }));
vi.mock("../../features/contracts/contractsApi", () => ({ useChangeContractsStatus: vi.fn() }));
vi.mock("../components/GlobalContractSearch", () => ({ GlobalContractSearch: () => null }));
vi.mock("../../features/auth/SessionLockScreen", () => ({ SessionLockScreen: () => null }));
import { AppLayout } from "./AppLayout";
beforeEach(() => {
  sync.checkedAt = "";
  sync.pending = 1;
  sync.incremental = false;
  sync.outbox.mockReset().mockResolvedValue(undefined);
  sync.workspace.mockReset().mockResolvedValue(false);
  Object.defineProperty(HTMLElement.prototype, "scrollTo", { configurable: true, value: vi.fn() });
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllEnvs(); Object.defineProperty(navigator, "onLine", { configurable: true, value: true }); });
const interval = 30 * 60 * 1000;

it("checks every 30 minutes after startup, including with a healthy incremental cursor", async () => {
  vi.useFakeTimers(); vi.stubEnv("VITE_DATA_PROVIDER", "supabase");
  sync.pending = 0;
  sync.incremental = true;
  const view = render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><AppLayout /></MemoryRouter></QueryClientProvider>);
  await act(async () => { await vi.advanceTimersByTimeAsync(750); });
  await act(async () => { await vi.advanceTimersByTimeAsync(interval - 1); });
  expect(sync.workspace).toHaveBeenCalledTimes(1);
  await act(async () => { await vi.advanceTimersByTimeAsync(1); });
  expect(sync.workspace).toHaveBeenCalledTimes(2);
  expect(sync.workspace).toHaveBeenLastCalledWith("w", { force: false, verify: true });
  await act(async () => { await vi.advanceTimersByTimeAsync(interval - 1); });
  expect(sync.workspace).toHaveBeenCalledTimes(2);
  await act(async () => { await vi.advanceTimersByTimeAsync(1); });
  expect(sync.workspace).toHaveBeenCalledTimes(3);
  expect(sync.outbox).not.toHaveBeenCalled();
  view.unmount();
});

it("retries pending uploads after the first reconnection request fails", async () => {
  Object.defineProperty(HTMLElement.prototype, "scrollTo", { configurable: true, value: vi.fn() });
  vi.useFakeTimers(); vi.stubEnv("VITE_DATA_PROVIDER", "supabase");
  Object.defineProperty(navigator, "onLine", { configurable: true, value: false });
  sync.outbox.mockRejectedValueOnce(new Error("Network still unavailable")).mockResolvedValue(undefined);
  sync.workspace.mockResolvedValue(false);
  const view = render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><AppLayout /></MemoryRouter></QueryClientProvider>);
  await act(async () => {
    Object.defineProperty(navigator, "onLine", { configurable: true, value: true });
    window.dispatchEvent(new Event("online"));
  });
  expect(sync.outbox).toHaveBeenCalledTimes(1);
  await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
  expect(sync.outbox).toHaveBeenCalledTimes(2);
  sync.pending = 0;
  await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
  expect(sync.outbox).toHaveBeenCalledTimes(2);
  expect(sync.workspace).toHaveBeenLastCalledWith("w", { force: false, verify: true });
  view.unmount();
});

it("retries a failed snapshot even after all uploads have been acknowledged", async () => {
  vi.useFakeTimers(); vi.stubEnv("VITE_DATA_PROVIDER", "supabase");
  Object.defineProperty(navigator, "onLine", { configurable: true, value: false });
  sync.outbox.mockImplementation(async () => { sync.pending = 0; });
  sync.workspace.mockRejectedValueOnce(new TypeError("Failed to fetch")).mockResolvedValue(false);
  const view = render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><AppLayout /></MemoryRouter></QueryClientProvider>);
  await act(async () => {
    Object.defineProperty(navigator, "onLine", { configurable: true, value: true });
    window.dispatchEvent(new Event("online"));
  });
  expect(sync.workspace).toHaveBeenCalledTimes(1);
  await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
  expect(sync.workspace).toHaveBeenCalledTimes(2);
  expect(sync.workspace).toHaveBeenLastCalledWith("w", { force: false, verify: true });
  await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
  expect(sync.workspace).toHaveBeenCalledTimes(2);
  view.unmount();
});

it("spaces out repeated download failures without holding up local edits or a manual check", async () => {
  vi.useFakeTimers(); vi.stubEnv("VITE_DATA_PROVIDER", "supabase");
  sync.incremental = true;
  sync.pending = 0;
  sync.workspace.mockRejectedValueOnce(new TypeError("offline")).mockRejectedValueOnce(new TypeError("offline"));
  sync.outbox.mockImplementation(async () => { sync.pending = 0; });
  render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><AppLayout /></MemoryRouter></QueryClientProvider>);
  await act(async () => { await vi.advanceTimersByTimeAsync(750 + 30_000); });
  expect(sync.workspace).toHaveBeenCalledTimes(2);
  sync.pending = 1;
  await act(async () => {
    window.dispatchEvent(new CustomEvent("contribution-offline-sync", { detail: { queued: true } }));
    await vi.advanceTimersByTimeAsync(30_000);
  });
  expect(sync.outbox).toHaveBeenCalledOnce();
  expect(sync.workspace).toHaveBeenCalledTimes(2);
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Actualiser maintenant" })); });
  expect(sync.workspace).toHaveBeenCalledTimes(3);
  await act(async () => { await vi.advanceTimersByTimeAsync(interval - 1); });
  expect(sync.workspace).toHaveBeenCalledTimes(3);
});

it("does not overlap synchronization when repeated online events arrive", async () => {
  vi.useFakeTimers(); vi.stubEnv("VITE_DATA_PROVIDER", "supabase");
  Object.defineProperty(navigator, "onLine", { configurable: true, value: false });
  let finish!: () => void;
  sync.outbox.mockReturnValue(new Promise<void>(resolve => { finish = resolve; }));
  const view = render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><AppLayout /></MemoryRouter></QueryClientProvider>);
  await act(async () => {
    Object.defineProperty(navigator, "onLine", { configurable: true, value: true });
    window.dispatchEvent(new Event("online"));
    window.dispatchEvent(new Event("online"));
    await vi.advanceTimersByTimeAsync(30_000);
  });
  expect(sync.outbox).toHaveBeenCalledTimes(1);
  await act(async () => { finish(); });
  expect(sync.workspace).toHaveBeenCalledTimes(1);
  view.unmount();
});


it("invalidates displayed contracts after another tab refreshes the local cache", async () => {
  vi.stubEnv("VITE_DATA_PROVIDER", "supabase");
  const client = new QueryClient();
  const listKey = ["contracts", { workspaceId: "w" }];
  client.setQueryData(listKey, { items: [], total: 0 });
  client.setQueryData(["contract", "c"], { id: "c" });
  const view = render(<QueryClientProvider client={client}><MemoryRouter><AppLayout /></MemoryRouter></QueryClientProvider>);
  await act(async () => {
    window.dispatchEvent(new CustomEvent("contribution-offline-sync"));
  });
  expect(client.getQueryState(listKey)?.isInvalidated).toBe(false);
  await act(async () => {
    window.dispatchEvent(new CustomEvent("contribution-offline-sync", { detail: { external: true } }));
  });
  expect(client.getQueryState(listKey)?.isInvalidated).toBe(true);
  expect(client.getQueryState(["contract", "c"])?.isInvalidated).toBe(true);
  expect(sync.workspace).not.toHaveBeenCalled();
  view.unmount();
});

it("checks remote changes when the browser window regains focus", async () => {
  vi.useFakeTimers(); vi.stubEnv("VITE_DATA_PROVIDER", "supabase");
  const view = render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><AppLayout /></MemoryRouter></QueryClientProvider>);
  await act(async () => { window.dispatchEvent(new Event("focus")); });
  expect(sync.workspace).toHaveBeenCalledWith("w", { force: false, verify: true });
  view.unmount();
  sync.workspace.mockClear();
  await act(async () => { window.dispatchEvent(new Event("focus")); });
  expect(sync.workspace).not.toHaveBeenCalled();
});

it("does not download again on a recent cache, focus or visibility change; manual refresh resets the deadline", async () => {
  vi.useFakeTimers(); vi.stubEnv("VITE_DATA_PROVIDER", "supabase");
  sync.checkedAt = new Date(Date.now() - 20 * 60_000).toISOString();
  sync.pending = 0;
  sync.incremental = true;
  const client = new QueryClient();
  client.setQueryData(["contract-drafts", "u"], []);
  client.setQueryData(["contract-roadmaps", "w", "u"], []);
  render(<QueryClientProvider client={client}><MemoryRouter><AppLayout /></MemoryRouter></QueryClientProvider>);
  await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
  await act(async () => {
    window.dispatchEvent(new Event("focus"));
    document.dispatchEvent(new Event("visibilitychange"));
  });
  expect(sync.workspace).not.toHaveBeenCalled();
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Actualiser maintenant" })); });
  expect(sync.workspace).toHaveBeenCalledWith("w", { force: true, verify: false });
  expect(client.getQueryState(["contract-drafts", "u"])?.isInvalidated).toBe(true);
  expect(client.getQueryState(["contract-roadmaps", "w", "u"])?.isInvalidated).toBe(true);
  await act(async () => { await vi.advanceTimersByTimeAsync(interval - 1); });
  expect(sync.workspace).toHaveBeenCalledTimes(1);
  await act(async () => { await vi.advanceTimersByTimeAsync(1); });
  expect(sync.workspace).toHaveBeenCalledTimes(2);
});

it("sends queued writes immediately without polling or delaying the scheduled download", async () => {
  vi.useFakeTimers(); vi.stubEnv("VITE_DATA_PROVIDER", "supabase");
  sync.pending = 0;
  sync.incremental = true;
  sync.outbox.mockImplementation(async () => { sync.pending = 0; });
  render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><AppLayout /></MemoryRouter></QueryClientProvider>);
  await act(async () => { await vi.advanceTimersByTimeAsync(750); });
  sync.pending = 1;
  await act(async () => {
    window.dispatchEvent(new CustomEvent("contribution-offline-sync", { detail: { queued: true } }));
    await vi.advanceTimersByTimeAsync(1000);
  });
  expect(sync.outbox).toHaveBeenCalledOnce();
  expect(sync.workspace).toHaveBeenCalledOnce();
  await act(async () => { await vi.advanceTimersByTimeAsync(interval - 1000); });
  expect(sync.workspace).toHaveBeenCalledTimes(2);
});

it("keeps a forced refresh requested while a focus check is running", async () => {
  vi.useFakeTimers(); vi.stubEnv("VITE_DATA_PROVIDER", "supabase");
  let finish!: () => void;
  sync.workspace.mockReturnValueOnce(new Promise<boolean>(resolve => { finish = () => resolve(false); }));
  render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><AppLayout /></MemoryRouter></QueryClientProvider>);
  await act(async () => { window.dispatchEvent(new Event("focus")); });
  fireEvent.click(screen.getByRole("button", { name: "Actualiser maintenant" }));
  expect(sync.workspace).toHaveBeenCalledTimes(1);
  await act(async () => { finish(); });
  expect(sync.workspace).toHaveBeenCalledTimes(2);
  expect(sync.workspace).toHaveBeenLastCalledWith("w", { force: true, verify: false });
});


it("keeps the last valid sidebar width when the mouse is released before the next frame", () => {
  vi.useFakeTimers();
  localStorage.setItem("sidebar-width", "280");
  const view = render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><AppLayout /></MemoryRouter></QueryClientProvider>);
  const shell = view.container.querySelector<HTMLElement>(".app-shell")!;
  fireEvent.mouseDown(screen.getByText("Redimensionner"));
  fireEvent.mouseMove(window, { clientX: 375 });
  act(() => vi.advanceTimersByTime(30));
  expect(shell.style.getPropertyValue("--sidebar-w")).toBe("375px");
  fireEvent.mouseMove(window, { clientX: 280 });
  fireEvent.mouseMove(window, { clientX: 600 });
  fireEvent.mouseUp(window);
  expect(shell.style.getPropertyValue("--sidebar-w")).toBe("280px");
  expect(localStorage.getItem("sidebar-width")).toBe("280");
});
