// @vitest-environment node
import "fake-indexeddb/auto";
import { createStore, get } from "idb-keyval";
import { afterEach, expect, it, vi } from "vitest";
import type { AuthUser } from "../auth/auth";
import { readRoadmapImage, refreshRoadmaps, saveRoadmapPages } from "./roadmapPages";

const mocks = vi.hoisted(() => {
  vi.stubEnv("VITE_DATA_PROVIDER", "supabase");
  return { session: vi.fn(), from: vi.fn() };
});
vi.mock("../auth/auth", () => ({ loadStoredAuthSession: mocks.session }));
vi.mock("../../data/supabase/supabaseClient", () => ({ getSupabaseClient: () => ({ from: mocks.from }) }));

const user: AuthUser = { id: "agent", name: "A", username: "a", role: "agent", workspaceId: "w" };
const first = { id: "1", image: "/9j/4P/Z" };
const second = { id: "2", image: "/9j/4f/Z" };
afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); });

it("keeps encrypted pages offline, scopes them to the account and resumes without duplicating partial uploads", async () => {
  vi.stubGlobal("navigator", { onLine: false });
  await saveRoadmapPages(user, "north", [first, second]);
  const store = createStore("contribution-roadmaps", "pages");
  expect(await get(["w", "agent", "north", "1", "image"], store)).toMatchObject({ encrypted: 1 });
  const pending = await refreshRoadmaps(user);
  expect(pending).toEqual([1, 2].map(id => ({ dossier_id: "north", id: String(id), pending: true })));
  expect(await readRoadmapImage(user, pending[1])).toBe(second.image);
  expect(await refreshRoadmaps({ ...user, id: "other" })).toEqual([]);
  expect(await refreshRoadmaps({ ...user, workspaceId: "elsewhere" })).toEqual([]);
  expect(mocks.from).not.toHaveBeenCalled();

  vi.stubGlobal("navigator", { onLine: true });
  const query = {
    select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), order: vi.fn().mockReturnThis(),
    range: vi.fn().mockResolvedValue({ data: [], count: 0 }),
    upsert: vi.fn().mockResolvedValueOnce({ error: null }).mockResolvedValueOnce({ error: { message: "network" } })
  };
  mocks.from.mockReturnValue(query);
  mocks.session.mockReturnValue({ ...user, id: "changed" });
  await refreshRoadmaps(user);
  expect(query.upsert).not.toHaveBeenCalled();
  mocks.session.mockReturnValue(user);
  const partial = await refreshRoadmaps(user);
  expect(query.select).toHaveBeenCalledWith("dossier_id,id", { count: "exact" });
  expect(query.eq).toHaveBeenCalledWith("workspace_id", "w");
  expect(query.upsert).toHaveBeenCalledWith({ workspace_id: "w", dossier_id: "north", ...second },
    { onConflict: "dossier_id,id", ignoreDuplicates: true });
  expect(partial.map(page => page.pending)).toEqual([false, true]);
  const confirmed = [{ dossier_id: "north", id: "1" }, { dossier_id: "north", id: "2" }];
  query.range.mockResolvedValue({ data: confirmed, count: 2 });
  expect(await refreshRoadmaps(user)).toEqual(confirmed);
  expect(query.upsert).toHaveBeenCalledTimes(2);
  vi.stubGlobal("navigator", { onLine: false });
  expect((await refreshRoadmaps(user)).every(page => !page.pending)).toBe(true);
  expect(await readRoadmapImage(user, pending[0])).toBe(first.image);
});

it("lets readers load a single image from their workspace but never append pages", async () => {
  const reader = { ...user, role: "reader" as const, id: "reader" };
  const query = {
    select: vi.fn().mockReturnThis(), match: vi.fn().mockReturnThis(),
    single: vi.fn().mockResolvedValue({ data: { image: first.image } })
  };
  mocks.from.mockReturnValue(query);
  await expect(saveRoadmapPages(reader, "south", [first])).rejects.toThrow("non autorisée");
  expect(await readRoadmapImage(reader, { dossier_id: "south", id: "1" })).toBe(first.image);
  expect(query.match).toHaveBeenCalledWith({ workspace_id: "w", dossier_id: "south", id: "1" });
});

it("uploads one copy per page for a group of contracts independently of dossiers", async () => {
  const targets = ["contract1", "contract2"];
  vi.stubGlobal("navigator", { onLine: false });
  await expect(saveRoadmapPages({...user,role:"reader"}, targets, [first])).rejects.toThrow();
  await saveRoadmapPages(user, targets, [first, second]);
  const pages = await refreshRoadmaps(user, true);
  expect(pages).toEqual([first,second].map(({id}) => ({contract_ids:targets,id,pending:true})));
  expect(await readRoadmapImage(user, pages[0])).toBe(first.image);
  expect(await refreshRoadmaps({...user, id:"other"}, true)).toEqual([]);
  vi.stubGlobal("navigator", { onLine: true });
  mocks.session.mockReturnValue(user);
  const query = {
    select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), order: vi.fn().mockReturnThis(),
    range: vi.fn().mockResolvedValue({ data: [], count: 0 }), upsert: vi.fn().mockResolvedValue({error:null})
  };
  mocks.from.mockReturnValue(query);
  await refreshRoadmaps(user, true);
  expect(mocks.from).toHaveBeenCalledWith("contract_roadmaps");
  expect(query.upsert).toHaveBeenCalledTimes(2);
  expect(query.upsert).toHaveBeenCalledWith({...first,workspace_id:"w",contract_ids:targets},
    {onConflict:"workspace_id,id",ignoreDuplicates:true});
});
