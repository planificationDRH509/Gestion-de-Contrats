import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { useListOrder } from "./useListOrder";
import type { ContractList } from "./listModel";

const lists: ContractList[] = ["A", "B", "C", "D"].map(id => ({
  id, workspaceId: "w", durationMonths: 6, visaNumber: id, sealedAt: id === "C" ? "2026-11-01" : null,
  createdAt: "2026-10-12", version: 1, members: [], history: []
}));
const scope = { workspace: "w", user: "u", year: "2026-2027" };
const key = JSON.stringify([scope.workspace, scope.user, scope.year]);

afterEach(() => { cleanup(); localStorage.clear(); });

it("moves even hidden members of a magnet, retaining the positions of unrelated hidden blocks", () => {
  const { result } = renderHook(() => useListOrder(lists, scope.workspace, scope.user, scope.year));
  act(() => result.current.attach("A"));
  const group = result.current.magnets[0].id;
  act(() => result.current.attach("C", group));
  const [first, , last] = result.current.blocks;
  const visible = [{ ...first, lots: first.lots.filter(lot => !lot.sealedAt) }, last];
  act(() => result.current.move(visible, first.key, last.key));
  expect(result.current.blocks.map(block => block.lots.map(lot => lot.id))).toEqual([["D"], ["B"], ["A", "C"]]);
  act(() => result.current.detach("A"));
  expect(result.current.magnets[0].ids).toEqual(["C"]);
  act(() => result.current.detach("C"));
  expect(result.current.magnets).toEqual([]);
  expect(result.current.blocks.map(block => block.lots[0].id)).toEqual(["D", "B", "C", "A"]);
});

it("respects existing personal order, isolates magnets by account and year and ignores removed lots", () => {
  localStorage.setItem("lot-order:" + key, JSON.stringify(["D", "C", "B", "A"]));
  const { result, rerender } = renderHook(({ workspace, user, year, data }) => useListOrder(data, workspace, user, year),
    { initialProps: { ...scope, data: lists } });
  expect(result.current.blocks[0].lots[0].id).toBe("D");
  act(() => result.current.attach("D"));
  const id = result.current.magnets[0].id;
  act(() => result.current.rename(id, "  Ouest  "));
  act(() => result.current.attach("B", id));
  act(() => result.current.attach("B"));
  expect(result.current.magnets).toHaveLength(1);
  for (const other of [{ user: "other" }, { year: "2025-2026" }, { workspace: "other" }]) {
    rerender({ ...scope, ...other, data: lists });
    expect(result.current.magnets).toHaveLength(0);
  }
  rerender({ ...scope, data: lists.filter(lot => lot.id !== "D") });
  expect(result.current.magnets[0]).toMatchObject({ id, name: "Ouest", ids: ["B"] });
  expect(result.current.blocks.flatMap(block => block.lots.map(lot => lot.id))).toEqual(["B", "C", "A"]);
});
