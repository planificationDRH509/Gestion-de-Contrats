import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { loadDb, saveDb } from "../local/localDb";
import type { ContractListParams } from "../types";
import { createSupabaseProvider } from "./supabaseProvider";

const mocks = vi.hoisted(() => ({ from: vi.fn(), inFilter: vi.fn() }));
vi.mock("./supabaseClient", () => ({ getSupabaseClient: () => ({ from: mocks.from }) }));
const workspaceId = "creator-filters";
const rows = ["me", "alice", "bob", "bob", "charlie", null, "alice", "alice"].map((creator, index) => ({
  id_contrat: `contract-${index}`, workspace_id: index === 7 ? "another-workspace" : workspaceId,
  nif: `person-${index}`, created_by: creator, titre: "Analyste", lieu_affectation: "Direction",
  salaire_en_chiffre: 30000, duree_contrat: index === 3 ? 12 : 6, annee_fiscale: "2025-2026",
  deleted_at: index === 6 ? "2026-01-02" : null, dossier_id: [null, "a", "b", "c", null, "a", "b", "a"][index], contract_tags: [],
  status: index === 3 ? "signe" : "saisie", created_at: "2026-01-01T12:00:00Z", updated_at: "2026-01-01T12:00:00Z",
  modified_at: index === 3 ? "2026-01-02T12:00:00Z" : index === 2 ? "2026-01-05T12:00:00Z" : null,
  historique_saisie: index === 2 ? JSON.stringify({ version: 2, entries: [
    { id: "edit", action: "modification", at: "2026-01-02T11:59:59Z", changes: [{ field: "position" }] },
    { id: "status", action: "status", at: "2026-01-05T12:00:00Z", changes: [{ field: "status" }] }
  ] }) : null,
  identification: { nom: "LOUIS", prenom: `Jean ${index}`, sexe: "Homme", adresse: "Delmas" }
}));

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal("navigator", { onLine: true });
  mocks.from.mockImplementation(() => {
    let matching: Record<string, unknown>[] = [...rows];
    const query = {
      select: () => query,
      eq: (key: string, value: unknown) => { matching = matching.filter(row => row[key] === value); return query; },
      is: (key: string, value: unknown) => { matching = matching.filter(row => row[key] === value); return query; },
      not: (key: string, _operator: "is", value: unknown) => { matching = matching.filter(row => row[key] !== value); return query; },
      in: (key: string, values: unknown[]) => {
        mocks.inFilter(key, values);
        matching = matching.filter(row => values.includes(row[key])); return query;
      },
      order: () => query,
      range: async (from: number, to: number) => ({ data: matching.slice(from, to + 1), count: matching.length, error: null })
    };
    return query;
  });
});
afterEach(() => { localStorage.clear(); vi.unstubAllGlobals(); vi.clearAllMocks(); });

it("sorts the full filtered list by last edit before paging online and offline", async () => {
  const provider = createSupabaseProvider();
  const params: ContractListParams = { workspaceId, createdByIds: ["alice", "bob"], sort: "modifiedAt_desc", pageSize: 1 };
  const connected = await provider.contracts.list(params);
  expect(connected.items.map(item => item.id)).toEqual(["contract-3"]);
  expect(connected.total).toBe(3);
  const second = await provider.contracts.list({ ...params, page: 2 });
  expect(second.items.map(item => item.id)).toEqual(["contract-2"]);
  await provider.contracts.list({ workspaceId, pageSize: 25 });
  vi.stubGlobal("navigator", { onLine: false });
  expect(await provider.contracts.list(params)).toEqual(connected);
  expect(await provider.contracts.list({ ...params, page: 2 })).toEqual(second);
});

it("filters by multiple steps before pagination online and from the cache", async () => {
  const provider = createSupabaseProvider();
  await provider.contracts.list({ workspaceId, pageSize: 25 });
  const params: ContractListParams = { workspaceId, status: ["saisie", "signe"], createdByIds: ["alice", "bob"], pageSize: 1, page: 3 };
  const third = await provider.contracts.list(params);
  expect(third.total).toBe(3);
  expect(third.items.map(item => item.id)).toEqual(["contract-3"]);
  const printed: ContractListParams = { workspaceId, status: ["signe", "imprime"] };
  const matching = await provider.contracts.list(printed);
  expect(mocks.inFilter).toHaveBeenCalledWith("status", ["signe", "imprime", "impression_partiel"]);
  expect(matching.items.map(item => item.id)).toEqual(["contract-3"]);
  vi.stubGlobal("navigator", { onLine: false });
  expect(await provider.contracts.list(params)).toEqual(third);
  expect(await provider.contracts.list(printed)).toEqual(matching);
});

it.each([true, false])("filters by dossier membership before pagination (online=%s)", async onLine => {
  const provider = createSupabaseProvider();
  await provider.contracts.list({ workspaceId, pageSize: 25 });
  vi.stubGlobal("navigator", { onLine });
  const list = (filters: Omit<ContractListParams, "workspaceId">) =>
    provider.contracts.list({ workspaceId, pageSize: 25, ...filters });
  expect((await list({ dossierIds: "any" })).items.map(item => item.id))
    .toEqual(["contract-1", "contract-2", "contract-3", "contract-5"]);
  expect((await list({ dossierId: null })).items.map(item => item.id)).toEqual(["contract-0", "contract-4"]);
  expect((await list({ dossierId: "b" })).items.map(item => item.id)).toEqual(["contract-2"]);
  expect((await list({ dossierIds: [] })).total).toBe(0);
  const result = await list({ dossierIds: ["a", "b"], createdByIds: ["alice", "bob"], page: 2, pageSize: 1 });
  expect(result.total).toBe(2);
  expect(result.items.map(item => item.id)).toEqual(["contract-2"]);
  if (onLine) expect(mocks.inFilter).toHaveBeenCalledWith("dossier_id", ["a", "b"]);
});

it("resolves cached dossier aliases and sorts large dossier selections across requests", async () => {
  const provider = createSupabaseProvider();
  const dossierIds = ["b", ...Array.from({ length: 100 }, (_, i) => `missing-${i}`), "a", "b"];
  const result = await provider.contracts.list({ workspaceId, dossierIds, pageSize: 1, sort: "name_asc" });
  expect(result.total).toBe(3);
  expect(result.items.map(item => item.id)).toEqual(["contract-1"]);
  expect(mocks.inFilter.mock.calls.filter(([key]) => key === "dossier_id")).toHaveLength(2);
  const db = loadDb();
  db.dossierAliases = [{ workspaceId, id: "old-a", dossierId: "a" }];
  saveDb(db);
  vi.stubGlobal("navigator", { onLine: false });
  const offline = await provider.contracts.list({ workspaceId, dossierIds: ["old-a"] });
  expect(offline.items.map(item => item.id)).toEqual(["contract-1"]);
});

it("combines large lot selections with creators and sorts across requests before pagination", async () => {
  const provider = createSupabaseProvider();
  await provider.contracts.list({ workspaceId, pageSize: 25 });
  const includeIds = ["contract-3", ...Array.from({ length: 100 }, (_, i) => `missing-${i}`),
    "contract-1", "contract-2", "contract-3", "contract-6", "contract-7"];
  const params: ContractListParams = { workspaceId, includeIds, excludeIds: ["contract-2"],
    createdByIds: ["alice", "bob"], fiscalYear: "2025-2026", sort: "name_asc", pageSize: 1, page: 2 };
  const connected = await provider.contracts.list(params);
  expect(connected.items.map(contract => contract.id)).toEqual(["contract-3"]);
  expect(connected.total).toBe(2);
  const requests = mocks.inFilter.mock.calls.filter(([key]) => key === "id_contrat");
  expect(requests).toHaveLength(2);
  expect(requests.every(([, ids]) => ids.length <= 100)).toBe(true);
  vi.stubGlobal("navigator", { onLine: false });
  expect(await provider.contracts.list(params)).toEqual(connected);
});

it.each([false, true])("combines creators with filters before pagination online and offline (date/search=%s)", async withClientFilters => {
  const provider = createSupabaseProvider();
  expect((await provider.contracts.list({ workspaceId, pageSize: 25 })).total).toBe(6);
  const params: ContractListParams = {
    workspaceId, createdByIds: ["alice", "bob"], status: "saisie", durations: [6],
    assignments: ["Direction"], positions: ["Analyste"], pageSize: 1, page: 2,
    ...(withClientFilters ? { fiscalYear: "2025-2026", query: "Jean", dateFilterMode: "day", dateFilterDate: "2026-01-01" } : {})
  };
  const connected = await provider.contracts.list(params);
  expect(mocks.inFilter).toHaveBeenCalledWith("created_by", ["alice", "bob"]);
  expect(connected.total).toBe(2);
  expect(connected.items.map(contract => contract.id)).toEqual(["contract-2"]);
  vi.stubGlobal("navigator", { onLine: false });
  expect(await provider.contracts.list(params)).toEqual(connected);
});

it.each([true, false])("handles single, multiple, empty and unknown creators without including other workspaces or deleted rows (online=%s)", async onLine => {
  const provider = createSupabaseProvider();
  await provider.contracts.list({ workspaceId, pageSize: 25 });
  vi.stubGlobal("navigator", { onLine });
  for (const [createdByIds, ids] of [
    [["alice"], ["contract-1"]],
    [["alice", "bob"], ["contract-1", "contract-2", "contract-3"]],
    [["missing"], []],
    [[], rows.slice(0, 6).map(row => row.id_contrat)]
  ]) {
    const result = await provider.contracts.list({ workspaceId, createdByIds, pageSize: 25 });
    expect(result.items.map(contract => contract.id)).toEqual(ids);
    expect(result.total).toBe(ids.length);
  }
});
