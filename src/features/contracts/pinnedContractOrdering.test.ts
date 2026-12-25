import { describe, expect, it } from "vitest";
import type { Contract, ContractListParams, ContractListResult } from "../../data/types";
import { listContractsPinnedFirst } from "./pinnedContractOrdering";

const contracts = Array.from({ length: 40 }, (_, index) => ({
  id: `c${String(index + 1).padStart(2, "0")}`,
  createdBy: index === 29 ? "other" : "me"
} as Contract));

async function list(params: ContractListParams): Promise<ContractListResult> {
  let items = contracts;
  if (params.includeIds) items = items.filter(item => params.includeIds!.includes(item.id));
  if (params.excludeIds) items = items.filter(item => !params.excludeIds!.includes(item.id));
  if (params.onlyMine && params.userId) items = items.filter(item => item.createdBy === params.userId);
  if (params.createdByIds?.length) items = items.filter(item => params.createdByIds!.includes(item.createdBy!));
  if (params.query) items = items.filter(item => item.id.includes(params.query!));
  const page = params.page ?? 1;
  const pageSize = params.pageSize ?? 25;
  const start = params.offset ?? (page - 1) * pageSize;
  return { items: params.all ? items : items.slice(start, start + pageSize), total: items.length, page, pageSize };
}

describe("pinned contract ordering", () => {
  it("excludes pins from recent edits before counting, paging and selecting all matches", async () => {
    const params: ContractListParams = {
      workspaceId: "w", sort: "modifiedAt_desc", pageSize: 2,
      pinnedIds: ["c01", "c30", "c05"], excludeIds: ["c04"],
      includeIds: ["c01", "c02", "c03", "c04", "c05", "c06", "c30"], onlyMine: true, userId: "me"
    };
    const first = await listContractsPinnedFirst(list, params);
    const second = await listContractsPinnedFirst(list, { ...params, page: 2 });
    const all = await listContractsPinnedFirst(list, { ...params, all: true });
    expect(first.total).toBe(3);
    expect(first.items.map(item => item.id)).toEqual(["c02", "c03"]);
    expect(second.items.map(item => item.id)).toEqual(["c06"]);
    expect(all.items).toEqual([...first.items, ...second.items]);
    expect((await listContractsPinnedFirst(list, { ...params, query: "c01" })).total).toBe(0);
  });

  it("keeps the creator filter for both pinned and unpinned contracts", async () => {
    const result = await listContractsPinnedFirst(list, {
      workspaceId: "w", pageSize: 25, createdByIds: ["other"], pinnedIds: ["c01", "c30"]
    });
    expect(result.items.map(item => item.id)).toEqual(["c30"]);
    expect(result.total).toBe(1);
  });
  it.each([false, true])("preserves list membership and exclusions with pins (all=%s)", async all => {
    const result = await listContractsPinnedFirst(list, {
      workspaceId: "w", all, pageSize: 25, pinnedIds: ["c03", "c25", "c30"],
      includeIds: ["c01", "c03", "c25"], excludeIds: ["c25"]
    });
    expect(result.items.map(item => item.id)).toEqual(["c03", "c01"]);
    expect(result.total).toBe(2);
    const empty = await listContractsPinnedFirst(list, { workspaceId: "w", all, pinnedIds: ["c03"], includeIds: [] });
    expect(empty.total).toBe(0);
  });

  it("moves pins from later pages to the first page without duplicates or changing the total", async () => {
    const params: ContractListParams = {
      workspaceId: "w", pageSize: 25, pinnedIds: ["c30", "c03", "c25"]
    };
    const first = await listContractsPinnedFirst(list, { ...params, page: 1 });
    const second = await listContractsPinnedFirst(list, { ...params, page: 2 });
    expect(first.items.slice(0, 3).map(item => item.id)).toEqual(["c03", "c25", "c30"]);
    expect(first.items).toHaveLength(25);
    expect(second.items).toHaveLength(15);
    expect(new Set([...first.items, ...second.items].map(item => item.id)).size).toBe(40);
    expect(first.total).toBe(40);
    expect(second.total).toBe(40);
  });

  it("only promotes pins that match the active filter", async () => {
    const result = await listContractsPinnedFirst(list, {
      workspaceId: "w", page: 1, pageSize: 25, query: "3", pinnedIds: ["c03", "c25", "c30"]
    });
    expect(result.items[0].id).toBe("c03");
    expect(result.items.map(item => item.id)).not.toContain("c25");
    expect(result.total).toBe(13);
  });

  it("keeps a personally pinned shared contract above the user's own contracts", async () => {
    const result = await listContractsPinnedFirst(list, {
      workspaceId: "w", page: 1, pageSize: 25, onlyMine: true, userId: "me", pinnedIds: ["c30"]
    });
    expect(result.items[0].id).toBe("c30");
    expect(result.total).toBe(40);
  });
});
