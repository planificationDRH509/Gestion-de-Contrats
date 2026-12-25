import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import { ContractSelectionSession, usePausePrintedSelection } from "./ContractSelectionSession";
import { useContractSelection } from "./useContractSelection";

const fetchList = vi.hoisted(() => vi.fn());
vi.mock("./contractsApi", () => ({ fetchContractsList: fetchList }));

afterEach(() => {
  cleanup();
  fetchList.mockReset();
});

function setup() {
  return renderHook(({ time }) => ({
    ...useContractSelection("workspace", 25, true, time),
    pauseAfterPrint: usePausePrintedSelection()
  }), {
    initialProps: { time: 1 },
    wrapper: ({ children }: { children: ReactNode }) => (
      <MemoryRouter initialEntries={["/app/contrats"]}>
        <ContractSelectionSession>{children}</ContractSelectionSession>
      </MemoryRouter>
    )
  });
}

it("garde seulement les échecs et ignore une réponse tardive après une nouvelle sélection", () => {
  const { result } = setup();
  act(() => result.current.setSelected(["a", "b", "c"]));
  const group = result.current.selected;
  act(() => result.current.keepFailed(group, ["b"]));
  expect(result.current.selected).toEqual(["b"]);
  const retry = result.current.selected;
  const afterPrint = result.current.pauseAfterPrint;
  act(() => result.current.setSelected(["d", "e"]));
  act(() => result.current.keepFailed(retry, ["b"]));
  act(() => afterPrint());
  act(() => result.current.pauseAfterPrint(["a", "b", "c"]));
  expect(result.current.selected).toEqual(["d", "e"]);
  expect(result.current.paused).toBeNull();
});

it("écarte les suppressions pendant la pause sans réactiver les autres contrats", async () => {
  const { result, rerender } = setup();
  act(() => result.current.setSelected(["a", "b", "c"]));
  fetchList.mockResolvedValue({ items: [{ id: "a" }, { id: "c" }] });
  act(() => result.current.pauseAfterPrint(["c", "b", "a"]));
  rerender({ time: 2 });
  await waitFor(() => expect(result.current.paused?.ids).toEqual(["a", "c"]));
  act(() => result.current.forgetDeleted(new Set(["c"])));
  expect(result.current.selected).toEqual([]);
  act(() => result.current.resumeSelection());
  expect(result.current.selected).toEqual(["a"]);
});
