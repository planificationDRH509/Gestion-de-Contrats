import { useCallback, useMemo, useSyncExternalStore } from "react";
import { useAuth } from "../auth/auth";

const eventName = "contribution:dossier-favorites";
function subscribe(refresh: () => void) {
  window.addEventListener("storage", refresh);
  window.addEventListener(eventName, refresh);
  return () => {
    window.removeEventListener("storage", refresh);
    window.removeEventListener(eventName, refresh);
  };
}

function read(key: string) {
  try { return localStorage.getItem(key); } catch { return null; }
}

function parse(value: string | null): Set<string> {
  try {
    const ids: unknown = JSON.parse(value ?? "[]");
    if (Array.isArray(ids)) return new Set(ids.filter(id => typeof id === "string"));
  } catch { /* Ignore a malformed local preference. */ }
  return new Set();
}

export function useDossierFavorites(workspaceId: string) {
  const { user } = useAuth();
  const key = "dossier-favorites:v1:" + JSON.stringify([workspaceId, user?.id]);
  const raw = useSyncExternalStore(subscribe, () => read(key));
  const favorites = useMemo(() => parse(raw), [raw]);
  const toggle = useCallback((id: string) => {
    if (!workspaceId || !user?.id) return;
    const next = parse(read(key));
    if (!next.delete(id)) next.add(id);
    localStorage.setItem(key, JSON.stringify([...next]));
    window.dispatchEvent(new Event(eventName));
  }, [key, user?.id, workspaceId]);
  return { favorites, toggle };
}
