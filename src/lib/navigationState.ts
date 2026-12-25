import { createContext, useContext, useLayoutEffect, useState, type RefObject } from "react";

export const NavigationScope = createContext("");
export function navigationScope(workspaceId: string, userId: string) {
  return workspaceId && userId ? "navigation:v1:" + JSON.stringify([workspaceId, userId]) + ":" : "";
}

const pendingScrolls = new Map<string, { top: number; timer: number }>();

function cancelScrollSave(key: string) {
  const pending = pendingScrolls.get(key);
  if (pending) {
    window.clearTimeout(pending.timer);
    pendingScrolls.delete(key);
  }
  return pending;
}

export function clearNavigation(prefix: string) {
  if (!prefix) return;
  // Signing out can clear this scope before React unmounts the page.
  for (const key of pendingScrolls.keys()) {
    if (key.startsWith(prefix)) cancelScrollSave(key);
  }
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

export function usePageScroll(ref: RefObject<HTMLElement>, scope: string, route: string, resetKey?: string) {
  useLayoutEffect(() => {
    const main = ref.current;
    if (!main) return;
    const key = scope && scope + "scroll:" + route;
    // A fresh sidebar click can target the same route. Keep Back and reload restoration intact.
    if (resetKey) writeNavigation(key, null);
    const target = resetKey ? 0 : read(key, 0);
    const restore = () => {
      main.scrollTop = target;
      return Math.abs(main.scrollTop - target) < 1;
    };
    let stopRestoring: (() => void) | undefined;
    if (!restore()) {
      const inputs = ["wheel", "touchstart", "pointerdown", "keydown"];
      const stop = () => {
        if (!stopRestoring) return;
        stopRestoring = undefined;
        observer?.disconnect();
        changes.disconnect();
        window.clearTimeout(timeout);
        for (const event of inputs) main.removeEventListener(event, stop, true);
      };
      const retry = () => { if (stopRestoring && restore()) stop(); };
      const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(retry);
      const changes = new MutationObserver(retry);
      const timeout = window.setTimeout(stop, 5000);
      if (main.firstElementChild) observer?.observe(main.firstElementChild);
      changes.observe(main, { childList: true, subtree: true });
      for (const event of inputs) main.addEventListener(event, stop, { capture: true, passive: true });
      stopRestoring = stop;
    }

    // AppLayout appends dossier and lot identifiers to the contracts path.
    const batch = route.startsWith("/app/contrats");
    const flush = () => {
      const pending = cancelScrollSave(key);
      if (pending) writeNavigation(key, pending.top);
    };
    const save = () => {
      if (stopRestoring || !key) return;
      const top = main.scrollTop;
      if (!batch) return writeNavigation(key, top);
      const pending = pendingScrolls.get(key);
      if (pending) pending.top = top;
      else pendingScrolls.set(key, { top, timer: window.setTimeout(flush, 100) });
    };
    const pageHide = () => {
      if (stopRestoring) return;
      cancelScrollSave(key);
      writeNavigation(key, main.scrollTop);
    };
    const visibilityChange = () => { if (document.hidden) flush(); };
    main.addEventListener("scroll", save, { passive: true });
    window.addEventListener("pagehide", pageHide);
    if (batch) document.addEventListener("visibilitychange", visibilityChange);
    return () => {
      stopRestoring?.();
      main.removeEventListener("scroll", save);
      window.removeEventListener("pagehide", pageHide);
      if (batch) {
        document.removeEventListener("visibilitychange", visibilityChange);
        // The next page may already have changed the height of the shared main.
        flush();
      }
    };
  }, [ref, scope, route, resetKey]);
}
