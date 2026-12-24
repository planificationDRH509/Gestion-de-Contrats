import "fake-indexeddb/auto";
import { act, cleanup, renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { AuthProvider, useAuth } from "./auth";
import { readAccountLockout, recordServerSuspension } from "./accountLockout";
import { checkServiceResponse, isSupabaseRestricted } from "../../data/supabase/serviceRestriction";

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), clearTasks: vi.fn() }));
vi.mock("../../data/supabase/supabaseClient", () => ({
  getSupabaseClient: () => ({
    rpc: mocks.rpc,
    from: () => ({ select: () => ({ eq: () => ({
      maybeSingle: async () => ({ data: { role: "agent", is_suspended: false }, error: null })
    }) }) })
  })
}));
vi.mock("../tasks/privateTaskOffline", () => ({
  preparePrivateTaskSession: vi.fn(), clearPrivateTaskOfflineData: mocks.clearTasks
}));

const url = "https://offline-login.supabase.co";
const denied = { status: 0, error: { message: "TypeError: Network request temporarily unavailable (HTTP 402)." }, data: null };
const success = (username = "jean") => ({ data: {
  username, id: "id-" + username, full_name: "Compte " + username, role: "agent",
  workspaces: ["workspace_default"], taskSessionToken: "issued-token-" + username
}, error: null });

function mount() {
  const client = new QueryClient();
  const { result, unmount } = renderHook(() => useAuth(), {
    wrapper: ({ children }: { children: ReactNode }) =>
      <QueryClientProvider client={client}><AuthProvider>{children}</AuthProvider></QueryClientProvider>
  });
  return {
    result, unmount,
    async login(name = "jean", password = "test-password") {
      let ok = false;
      await act(async () => { ok = await result.current.login(name, password); });
      return ok;
    },
    async logout() { await act(() => result.current.logout()); }
  };
}

let online = true;
beforeEach(() => {
  online = true;
  vi.stubEnv("VITE_SUPABASE_URL", url);
  vi.spyOn(navigator, "onLine", "get").mockImplementation(() => online);
  mocks.clearTasks.mockReset();
  mocks.rpc.mockReset().mockResolvedValueOnce(success());
  localStorage.clear();
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

it("resumes only the last identity after a quota sign-out, reload and another offline sign-out", async () => {
  const first = mount();
  expect(await first.login()).toBe(true);
  await expect(checkServiceResponse(url, new Response("", { status: 402 }))).rejects.toThrow("402");
  await first.logout();
  expect(first.result.current.user).toBeNull();
  expect(localStorage.getItem("contribution_auth")).toBeNull();
  expect(JSON.stringify(localStorage)).not.toMatch(/issued-token-jean|test-password/);
  expect(mocks.clearTasks).not.toHaveBeenCalled();
  expect(mocks.rpc).toHaveBeenCalledTimes(1);
  first.unmount();
  const next = mount();
  mocks.rpc.mockResolvedValue(denied);
  expect(next.result.current.user).toBeNull();
  expect(await next.login("autre")).toBe(false);
  expect(await next.login("jean", "incorrect")).toBe(false);
  expect(readAccountLockout("id-jean").failures).toBe(1);
  expect(JSON.stringify(localStorage)).not.toContain("issued-token-jean");
  expect(await next.login()).toBe(true);
  expect(isSupabaseRestricted()).toBe(true);
  expect(next.result.current.user).toMatchObject({ id: "id-jean", role: "agent", taskSessionToken: "issued-token-jean" });
  expect(readAccountLockout("id-jean").failures).toBe(0);
  online = false;
  await next.logout();
  expect(await next.login()).toBe(true);
});

it("handles the first quota response arriving on the revoke request", async () => {
  const app = mount();
  await app.login();
  mocks.rpc.mockResolvedValue(denied);
  await app.logout();
  expect(mocks.rpc).toHaveBeenLastCalledWith("revoke_task_session", { p_session_token: "issued-token-jean" });
  expect(await app.login()).toBe(true);
});

it("never revives a normally revoked online session", async () => {
  const app = mount();
  await app.login();
  mocks.rpc.mockResolvedValueOnce({ data: true, error: null });
  await app.logout();
  online = false;
  await expect(app.login()).rejects.toThrow("connexion Internet");
  expect(app.result.current.user).toBeNull();
});

it("drops the previous identity when a different account signs in online", async () => {
  const app = mount();
  await app.login();
  online = false;
  await app.logout();
  online = true;
  mocks.rpc.mockResolvedValueOnce(success("lise"));
  expect(await app.login("lise")).toBe(true);
  online = false;
  await app.logout();
  expect(await app.login("jean")).toBe(false);
  expect(await app.login("lise")).toBe(true);
});

it.each([401, 403])("respects a server refusal (%s) even when the browser goes offline again", async status => {
  const app = mount();
  await app.login();
  online = false;
  await app.logout();
  online = true;
  mocks.rpc.mockResolvedValueOnce({ status, error: { message: "Unauthorized" }, data: null });
  expect(await app.login()).toBe(false);
  online = false;
  await expect(app.login()).rejects.toThrow("connexion Internet");
  expect(app.result.current.user).toBeNull();
});

it("keeps the eighth failure and suspension report even after a reload", async () => {
  const app = mount();
  await app.login();
  online = false;
  await app.logout();
  for (let i = 1; i <= 7; i++) expect(await app.login("jean", "incorrect")).toBe(false);
  await expect(app.login("jean", "incorrect")).rejects.toThrow("suspendu");
  app.unmount();
  const next = mount();
  await expect(next.login()).rejects.toThrow("suspendu");
  expect(readAccountLockout("id-jean")).toMatchObject({ failures: 8, pending: true, token: "issued-token-jean" });
  expect(next.result.current.user).toBeNull();
});

it("refuses a suspended account during local sign-in", async () => {
  const app = mount();
  await app.login();
  online = false;
  await app.logout();
  recordServerSuspension("id-jean");
  await expect(app.login()).rejects.toThrow("suspendu");
});

it.each([
  { data: { error: "APP_ACCOUNT_SUSPENDED" }, error: null, status: 200 },
  { data: null, error: { message: "APP_ACCOUNT_SUSPENDED" }, status: 400 }
])("discards access after the server reports suspension ($status)", async response => {
  const app = mount();
  await app.login();
  online = false;
  await app.logout();
  online = true;
  mocks.rpc.mockResolvedValueOnce(response);
  await expect(app.login()).rejects.toThrow("suspendu");
  online = false;
  await expect(app.login()).rejects.toThrow("connexion Internet");
  expect(app.result.current.user).toBeNull();
});

it("rejects a damaged offline session without activating the account", async () => {
  const app = mount();
  await app.login();
  online = false;
  await app.logout();
  const key = "contribution_offline_sign_in_v1";
  const sealed = JSON.parse(localStorage.getItem(key)!);
  sealed.ciphertext = sealed.ciphertext.slice(4);
  localStorage.setItem(key, JSON.stringify(sealed));
  await expect(app.login()).rejects.toThrow("connexion Internet");
  expect(app.result.current.user).toBeNull();
});

it("persists a manual lock independently of the inactivity timer", async () => {
  const app = mount();
  await app.login();
  act(() => app.result.current.lock());
  app.unmount();
  online = false;
  const next = mount();
  expect(next.result.current.isLocked).toBe(true);
  expect(next.result.current.manuallyLocked).toBe(true);
  await act(async () => { expect(await next.result.current.unlock("test-password")).toEqual({ success: true }); });
  expect(next.result.current.isLocked).toBe(false);
  expect(mocks.rpc).toHaveBeenCalledTimes(1);
});
