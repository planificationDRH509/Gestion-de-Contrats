import { afterEach, expect, it, vi } from "vitest";
import { createSupabaseProvider } from "./supabaseProvider";

const request = vi.hoisted(() => vi.fn());
vi.mock("../../lib/networkFetch", () => ({ networkFetch: request }));

afterEach(() => {
  localStorage.clear();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it("filters by any selected Post-it without losing other tags in the offline cache", async () => {
  vi.stubEnv("VITE_SUPABASE_URL", "https://fixture.supabase.co");
  vi.stubEnv("VITE_SUPABASE_ANON_KEY", "fixture");
  vi.stubGlobal("navigator", { onLine: true });
  const workspaceId = "tag-filters";
  const created_at = "2026-10-01T00:00:00Z";
  const rows = [["a", "b", "other"], ["a"], ["b"]].map((ids, index) => ({
    id_contrat: String(index), workspace_id: workspaceId, nif: "person-" + index, created_at,
    salaire_en_chiffre: 35000, duree_contrat: 6, titre: "Analyste", lieu_affectation: "Direction", status: "saisie",
    identification: { nom: "Jean", prenom: "Marie", sexe: "Femme" },
    contract_tags: ids.map(id => ({ tags: { id, workspace_id: workspaceId, name: id, created_at } }))
  }));
  request.mockResolvedValueOnce(new Response(JSON.stringify(rows), {
    headers: { "content-range": "0-2/3", "content-type": "application/json" }
  }));
  const provider = createSupabaseProvider();
  const params = { workspaceId, tagIds: ["a", "b"], pageSize: 25 };
  const online = await provider.contracts.list(params);
  const query = new URL(request.mock.calls[0][0]).searchParams;
  expect(query.get("select")).toContain("contract_tags(tags(*))");
  expect(query.get("select")).toContain("matching_tags:contract_tags!inner(tag_id)");
  expect(query.get("matching_tags.tag_id")).toBe("in.(a,b)");
  expect(online.total).toBe(3);
  expect(online.items[0].tags?.map(tag => tag.id)).toEqual(["a", "b", "other"]);
  vi.stubGlobal("navigator", { onLine: false });
  expect(await provider.contracts.list(params)).toEqual(online);
  const second = await provider.contracts.list({ ...params, page: 2, pageSize: 1 });
  expect(second.total).toBe(3);
  expect(second.items.map(item => item.id)).toEqual(["1"]);
  expect((await provider.contracts.list({ workspaceId, tagId: "other" })).total).toBe(1);
});
