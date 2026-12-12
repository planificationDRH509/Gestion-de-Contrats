import { createContext, useContext, useLayoutEffect, useState, type RefObject } from "react";

export const NavigationScope = createContext("");
export function navigationScope(workspaceId: string, userId: string) {
  return workspaceId && userId ? "navigation:v1:" + JSON.stringify([workspaceId, userId]) + ":" : "";
}

export function clearNavigation(prefix: string) {
  if (!prefix) return;
  try {
    for (const key of Object.keys(sessionStorage)) {
      if (key.startsWith(prefix)) sessionStorage.removeItem(key);
    }
  } catch { /* Storage can be disabled. */ }
}

function read<T>(key: string, initial: T | (() => T)): T {
  try {
    const raw = key && sessionStorage.getItem(key);
    if (raw) return JSON.parse(raw);
  } catch { /* Use the normal initial value. */ }
  return typeof initial === "function" ? (initial as () => T)() : initial;
}

export function writeNavigation(key: string, value: unknown) {
  if (!key) return;
  try {
    if (value === null) sessionStorage.removeItem(key);
    else sessionStorage.setItem(key, JSON.stringify(value));
  } catch {
    try { sessionStorage.removeItem(key); } catch { /* Keep working in memory. */ }
  }
}

// The provider remounts its children when the account or workspace changes.
export function useSessionState<T>(name: string, initial: T | (() => T)) {
  const scope = useContext(NavigationScope);
  const key = scope && name ? scope + name : "";
  const state = useState<T>(() => read(key, initial));
  const [value] = state;
  useLayoutEffect(() => { writeNavigation(key, value); }, [key, value]);
  return state;
}

export function useClearSessionGroup(group: string) {
  const scope = useContext(NavigationScope);
  return () => clearNavigation(scope && scope + group);
}

export function usePageScroll(ref: RefObject<HTMLElement>, scope: string, route: string) {
  useLayoutEffect(() => {
    const main = ref.current;
    if (!main) return;
    const key = scope && scope + "scroll:" + route;
    const target = read(key, 0);
    let restoring = true;
    const stop = () => { restoring = false; observer?.disconnect(); changes.disconnect(); };
    const restore = () => {
      if (!restoring) return;
      main.scrollTop = target;
      if (Math.abs(main.scrollTop - target) < 1) stop();
    };
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(restore);
    if (main.firstElementChild) observer?.observe(main.firstElementChild);
    const changes = new MutationObserver(restore);
    changes.observe(main, { childList: true, subtree: true });
    restore();
    const timeout = window.setTimeout(stop, 5000);
    const save = () => { if (!restoring) writeNavigation(key, main.scrollTop); };
    const inputs = ["wheel", "touchstart", "pointerdown", "keydown"];
    for (const event of inputs) main.addEventListener(event, stop, true);
    main.addEventListener("scroll", save);
    window.addEventListener("pagehide", save);
    return () => {
      window.clearTimeout(timeout);
      stop();
      for (const event of inputs) main.removeEventListener(event, stop, true);
      main.removeEventListener("scroll", save);
      window.removeEventListener("pagehide", save);
    };
  }, [ref, scope, route]);
}
