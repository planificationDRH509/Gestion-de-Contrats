import { cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { clearNavigation, navigationScope, usePageScroll } from "./navigationState";

const scope = navigationScope("workspace", "user");
const route = "/app/contrats";
const key = scope + "scroll:" + route;
const inputs = ["wheel", "touchstart", "pointerdown", "keydown"];

function mount(path = route, limit = Infinity) {
  const main = document.createElement("main");
  let top = 0;
  Object.defineProperty(main, "scrollTop", {
    get: () => top,
    set: (value: number) => { top = Math.min(limit, value); }
  });
  const add = vi.spyOn(main, "addEventListener");
  const remove = vi.spyOn(main, "removeEventListener");
  const ref = { current: main };
  const hook = renderHook((page) => usePageScroll(ref, scope, page), { initialProps: path });
  return {
    ...hook, main, add, remove,
    scroll(value: number) {
      main.scrollTop = value;
      main.dispatchEvent(new Event("scroll"));
    },
    async grow() {
      limit = Infinity;
      main.appendChild(document.createElement("div"));
      await Promise.resolve();
    }
  };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  sessionStorage.clear();
});

it("saves the latest position at bounded intervals during continuous scrolling", () => {
  const { add, scroll } = mount();
  expect(add.mock.calls.map(([name]) => name)).toEqual(["scroll"]);
  const writes = vi.spyOn(Storage.prototype, "setItem");
  for (let i = 1; i <= 20; i++) {
    scroll(i * 10);
    vi.advanceTimersByTime(10);
    if (i === 10) expect(sessionStorage.getItem(key)).toBe("100");
  }
  expect(writes).toHaveBeenCalledTimes(2);
  expect(sessionStorage.getItem(key)).toBe("200");
});

it.each(["", "dossier-1", ":lot:lot-1", "/print?ids=123"])("keeps the last scroll event on leaving contracts%s", suffix => {
  const path = route + suffix;
  const { main, scroll, rerender } = mount(path);
  scroll(420);
  expect(sessionStorage.getItem(key + suffix)).toBeNull();
  main.scrollTop = 0; // A shorter page can clamp scrollTop before layout cleanup.
  rerender("/app/dossiers");
  expect(sessionStorage.getItem(key + suffix)).toBe("420");
  scroll(24);
  expect(sessionStorage.getItem(scope + "scroll:/app/dossiers")).toBe("24");
  rerender(path);
  expect(main.scrollTop).toBe(420);
});

it("flushes before the tab is hidden or reloaded without a later stale write", () => {
  const { main, scroll } = mount();
  scroll(121);
  vi.spyOn(document, "hidden", "get").mockReturnValue(true);
  document.dispatchEvent(new Event("visibilitychange"));
  expect(sessionStorage.getItem(key)).toBe("121");
  scroll(240);
  main.scrollTop = 245;
  window.dispatchEvent(new Event("pagehide"));
  vi.advanceTimersByTime(100);
  expect(sessionStorage.getItem(key)).toBe("245");
});

it("does not recreate a cleared account's scroll position on unmount", () => {
  const { scroll, unmount } = mount();
  scroll(245);
  clearNavigation(scope);
  unmount();
  vi.advanceTimersByTime(100);
  expect(sessionStorage.getItem(key)).toBeNull();
});

it("waits for content before restoring and immediately releases the passive input listeners", async () => {
  sessionStorage.setItem(key, "340");
  const { main, add, remove, grow, scroll } = mount(route, 120);
  for (const input of inputs) {
    expect(add).toHaveBeenCalledWith(input, expect.any(Function), { capture: true, passive: true });
  }
  scroll(120);
  window.dispatchEvent(new Event("pagehide"));
  vi.advanceTimersByTime(100);
  expect(sessionStorage.getItem(key)).toBe("340");
  await grow();
  expect(main.scrollTop).toBe(340);
  for (const input of inputs) expect(remove).toHaveBeenCalledWith(input, expect.any(Function), true);
  expect(vi.getTimerCount()).toBe(0);
});

it.each([...inputs, "timeout"])("stops restoring on %s", async reason => {
  sessionStorage.setItem(key, "340");
  const { main, remove, grow, scroll } = mount(route, 120);
  if (reason === "timeout") vi.advanceTimersByTime(5000);
  else main.dispatchEvent(new Event(reason));
  expect(remove).toHaveBeenCalledTimes(inputs.length);
  scroll(90);
  await grow();
  vi.advanceTimersByTime(100);
  expect(main.scrollTop).toBe(90);
  expect(sessionStorage.getItem(key)).toBe("90");
});
