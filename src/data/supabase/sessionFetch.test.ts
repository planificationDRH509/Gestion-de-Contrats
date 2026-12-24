import { afterEach, describe, expect, it, vi } from "vitest";
import { recordPasswordFailure, readAccountLockout } from "../../features/auth/accountLockout";
import { createSessionFetch } from "./sessionFetch";

const fetchMock = vi.hoisted(() => vi.fn().mockResolvedValue(new Response("[]")));
vi.mock("../../lib/networkFetch", () => ({ networkFetch: fetchMock }));

afterEach(() => { localStorage.clear(); vi.clearAllMocks(); });

describe("application session transport", () => {
  const request = createSessionFetch("https://project.supabase.co");

  it("reads the latest token for each REST request and preserves Supabase headers", async () => {
    localStorage.setItem("contribution_auth", JSON.stringify({ taskSessionToken: "first-token" }));
    await request("https://project.supabase.co/rest/v1/contrat", { headers: { apikey: "publishable" } });
    let headers = fetchMock.mock.calls[0][1].headers as Headers;
    expect(headers.get("x-app-session")).toBe("first-token");
    expect(headers.get("apikey")).toBe("publishable");
    localStorage.setItem("contribution_auth", JSON.stringify({ taskSessionToken: "renewed-token" }));
    await request("https://project.supabase.co/rest/v1/contrat");
    headers = fetchMock.mock.calls[1][1].headers;
    expect(headers.get("x-app-session")).toBe("renewed-token");
    localStorage.removeItem("contribution_auth");
    await request("https://project.supabase.co/rest/v1/contrat");
    expect(fetchMock.mock.calls[2][1].headers.has("x-app-session")).toBe(false);
  });

  it("does not send the token to other origins or non-REST endpoints", async () => {
    localStorage.setItem("contribution_auth", JSON.stringify({ taskSessionToken: "secret-token" }));
    for (const url of ["https://other.example/rest/v1/contrat", "https://project.supabase.co/auth/v1/token"]) {
      await request(url, { headers: { "x-app-session": "stale" } });
      expect(fetchMock.mock.lastCall?.[1].headers.has("x-app-session")).toBe(false);
    }
  });

  it("reports suspension before queued requests and never sends the suspended session", async () => {
    for (let i=0;i<8;i++) recordPasswordFailure("u","token");
    localStorage.setItem("contribution_auth", JSON.stringify({ id: "u", taskSessionToken: "token" }));
    fetchMock.mockResolvedValueOnce(new Response("true")).mockResolvedValueOnce(new Response("[]"));
    await request("https://project.supabase.co/rest/v1/contrat", { headers: { apikey: "key" } });
    expect(fetchMock.mock.calls[0][0]).toContain("/rpc/report_offline_suspension");
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ p_session_token: "token" });
    expect(fetchMock.mock.calls[1][1].headers.has("x-app-session")).toBe(false);
    expect(readAccountLockout("u")).toMatchObject({ suspended: true, pending: false });
  });

  it("keeps pending suspension and prevents sync when reporting fails", async () => {
    for (let i=0;i<8;i++) recordPasswordFailure("u","token");
    fetchMock.mockResolvedValueOnce(new Response("unavailable", { status: 503 }));
    await expect(request("https://project.supabase.co/rest/v1/contrat")).rejects.toThrow("Suspension non synchronisée");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(readAccountLockout("u").pending).toBe(true);
  });

  it("does not trust a locally forged role or user ID as authentication", async () => {
    localStorage.setItem("contribution_auth", JSON.stringify({ id: "admin", role: "admin" }));
    await request("https://project.supabase.co/rest/v1/app_users");
    expect(fetchMock.mock.lastCall?.[1].headers.has("x-app-session")).toBe(false);
    localStorage.setItem("contribution_auth", "invalid-json");
    await request("https://project.supabase.co/rest/v1/app_users");
    expect(fetchMock.mock.lastCall?.[1].headers.has("x-app-session")).toBe(false);
  });
});

describe("Supabase service restrictions", () => {
  const url = "https://restricted.supabase.co";
  const rest = url + "/rest/v1/";
  const fetchProject = createSessionFetch(url);
  afterEach(() => { vi.unstubAllEnvs(); vi.useRealTimers(); });

  it("persists the pause, shares one scheduled probe and waits for a verified response", async () => {
    const { checkRestrictedService, isSupabaseRestricted, PROBE_HEADER } = await import("./serviceRestriction");
    vi.stubEnv("VITE_SUPABASE_URL", url);
    vi.useFakeTimers();
    const check = vi.fn(async () => (await fetchProject(rest + "app_users", { headers: { [PROBE_HEADER]: "1" } })).ok);
    fetchMock.mockResolvedValueOnce(new Response("exceed_egress_quota", { status: 402 }));
    await expect(fetchProject(rest + "contrat")).rejects.toThrow("HTTP 402");
    expect(isSupabaseRestricted()).toBe(true);
    expect(isSupabaseRestricted("https://other.supabase.co")).toBe(false);
    const reloaded = createSessionFetch(url);
    await expect(reloaded(rest + "dossiers", { method: "POST" })).rejects.toThrow("HTTP 402");
    await expect(reloaded(rest + "app_users", { method: "POST", headers: { [PROBE_HEADER]: "1" } })).rejects.toThrow("HTTP 402");
    await vi.advanceTimersByTimeAsync(30 * 60_000 - 1);
    await checkRestrictedService(check);
    expect(fetchMock).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(1);
    fetchMock.mockResolvedValueOnce(new Response("unavailable", { status: 503 }));
    await Promise.all([checkRestrictedService(check), checkRestrictedService(check)]);
    expect(check).toHaveBeenCalledOnce();
    expect(isSupabaseRestricted()).toBe(true);
    expect(fetchMock.mock.lastCall?.[1].headers.has(PROBE_HEADER)).toBe(false);
    await checkRestrictedService(check);
    expect(check).toHaveBeenCalledOnce();
    fetchMock.mockResolvedValueOnce(new Response("ok"));
    await checkRestrictedService(check, true);
    expect(isSupabaseRestricted()).toBe(false);
    await reloaded(rest + "dossiers");
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it("never treats a refusal, a business error or an unrelated origin as a project restriction", async () => {
    const { isSupabaseRestricted } = await import("./serviceRestriction");
    for (const status of [400, 401, 403, 409, 429]) {
      fetchMock.mockResolvedValueOnce(new Response("rejected", { status }));
      expect((await fetchProject(rest + "contrat")).status).toBe(status);
    }
    fetchMock.mockResolvedValueOnce(new Response("unrelated", { status: 402 }));
    expect((await fetchProject("https://example.org/test")).status).toBe(402);
    expect(isSupabaseRestricted(url)).toBe(false);
  });

  it("keeps the lockout report ahead of the recovery query even when its first upload was blocked", async () => {
    const { checkRestrictedService, PROBE_HEADER } = await import("./serviceRestriction");
    vi.stubEnv("VITE_SUPABASE_URL", url);
    for (let i=0;i<8;i++) recordPasswordFailure("u","token");
    fetchMock.mockResolvedValueOnce(new Response("quota", { status: 402 }));
    await expect(fetchProject(rest + "contrat")).rejects.toThrow("HTTP 402");
    expect(readAccountLockout("u").pending).toBe(true);
    fetchMock.mockResolvedValueOnce(new Response("true")).mockResolvedValueOnce(new Response("ok"));
    await checkRestrictedService(async () => {
      await fetchProject(rest + "app_users", { headers: { [PROBE_HEADER]: "1" } });
      return true;
    }, true);
    expect(fetchMock.mock.calls.map(([address]) => address)).toEqual([
      rest + "rpc/report_offline_suspension", rest + "rpc/report_offline_suspension", rest + "app_users"
    ]);
    expect(readAccountLockout("u")).toMatchObject({ suspended: true, pending: false });
  });
});
