import { createContext, useContext, useEffect, useLayoutEffect, useState, type Dispatch, type ReactNode, type SetStateAction } from "react";
import { useLocation, useMatch } from "react-router-dom";

export type SelectionView = { page: number; pageSize: number; scrollTop: number };
type Selection = { ids: string[] } & (
  | { mode: "active"; filterKey: string; view: SelectionView | null }
  | { mode: "paused" | "completed" | "history" }
);
type Session = [Selection | null, Dispatch<SetStateAction<Selection | null>>];
const SelectionContext = createContext<Session | null>(null);
const idleDelay = 10 * 60_000;
const reselectDelay = 8_000;

// Mounted inside the account/workspace boundary. A reload starts with no checks.
export function ContractSelectionSession({ children }: { children: ReactNode }) {
  const session = useState<Selection | null>(null);
  const [selection, save] = session;
  const mode = selection?.mode;
  const location = useLocation();
  const inList = Boolean(useMatch("/app/contrats"));
  const consulting = Boolean(location.state?.cursor) && location.pathname.startsWith("/app/contrats/");

  useLayoutEffect(() => {
    if (!inList && !consulting && mode === "active") {
      save(current => current?.mode === "active" ? { mode: "paused", ids: current.ids } : current);
    }
  }, [inList, consulting, mode]);

  useEffect(() => {
    if (!mode) return;
    const delay = mode === "completed" ? reselectDelay : idleDelay;
    let deadline = Date.now() + delay;
    let timer: number;
    function check() {
      window.clearTimeout(timer);
      const remaining = deadline - Date.now();
      if (remaining <= 0) save(current => current?.mode === mode ? null : current);
      else timer = window.setTimeout(check, remaining);
    }
    function activity() {
      if (Date.now() >= deadline) check();
      else deadline = Date.now() + delay;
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
