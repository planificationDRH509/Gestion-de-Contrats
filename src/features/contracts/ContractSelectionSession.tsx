import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useState, type Dispatch, type ReactNode, type SetStateAction } from "react";
import { useLocation, useMatch } from "react-router-dom";

export type SelectionView = { page: number; pageSize: number; scrollTop: number };
type Selection = { ids: string[] } & (
  | { mode: "active"; view: SelectionView | null }
  | { mode: "paused" | "history" }
);
type Session = [Selection | null, Dispatch<SetStateAction<Selection | null>>];
const SelectionContext = createContext<Session | null>(null);
const idleDelay = 10 * 60_000;

// Mounted inside the account/workspace boundary. A reload starts with no checks.
export function ContractSelectionSession({ children }: { children: ReactNode }) {
  const [selection, save] = useState<Selection | null>(null);
  const session = useMemo<Session>(() => [selection, save], [selection, save]);
  const mode = selection?.mode;
  const location = useLocation();
  const inList = Boolean(useMatch("/app/contrats"));
  const inPreview = Boolean(useMatch("/app/contrats/print"));
  const consulting = Boolean(location.state?.cursor) && location.pathname.startsWith("/app/contrats/");

  useLayoutEffect(() => {
    if (!inList && !inPreview && !consulting && mode === "active") {
      save(current => current?.mode === "active" ? { mode: "paused", ids: current.ids } : current);
    }
  }, [inList, inPreview, consulting, mode]);

  useEffect(() => {
    if (!mode) return;
    let deadline = Date.now() + idleDelay;
    let timer: number;
    function check() {
      window.clearTimeout(timer);
      const remaining = deadline - Date.now();
      if (remaining > 0) {
        timer = window.setTimeout(check, remaining);
        return;
      }
      save(current => {
        if (!current || current.mode !== mode) return current;
        return current.mode === "active" ? { mode: "paused", ids: current.ids } : null;
      });
    }
    function activity() {
      if (Date.now() >= deadline) check();
      else deadline = Date.now() + idleDelay;
    }
    check();
    const events = mode === "active" ? ["pointerdown", "keydown", "wheel", "touchstart"] : [];
    for (const event of events) window.addEventListener(event, activity, { capture: true, passive: true });
    document.addEventListener("visibilitychange", check);
    window.addEventListener("pageshow", check);
    return () => {
      window.clearTimeout(timer);
      for (const event of events) window.removeEventListener(event, activity, true);
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("pageshow", check);
    };
  }, [mode]);

  return <SelectionContext.Provider value={session}>{children}</SelectionContext.Provider>;
}

export function useSelectionSession() {
  const session = useContext(SelectionContext);
  if (!session) throw new Error("ContractSelectionSession manquante");
  return session;
}

// A delayed afterprint must never pause a newer selection.
export function usePausePrintedSelection() {
  const [selection, save] = useSelectionSession();
  const ids = selection?.mode === "active" ? selection.ids : null;
  return useCallback((previewIds?: string[]) => {
    if (!ids) return;
    if (previewIds) {
      const inPreview = new Set(previewIds);
      if (!ids.every(id => inPreview.has(id))) return;
    }
    save(current => current?.mode === "active" && current.ids === ids
      ? { mode: "paused", ids } : current);
  }, [ids, save]);
}
