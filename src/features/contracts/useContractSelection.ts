import { useCallback, useEffect, useState, type SetStateAction } from "react";
import { useSessionState } from "../../lib/navigationState";
import { fetchContractsList } from "./contractsApi";

const empty: string[] = [];
type Selection = { ids: string[] };

// The navigation session already isolates accounts, workspaces and dossier views.
// A filter changes the visible rows, not the set of checked contracts.
export function useContractSelection(workspaceId: string, ready: boolean, updatedAt: number) {
  const [saved, save] = useSessionState<Selection | null>("contracts.selection", null);
  const [checkedAt, setCheckedAt] = useState<number>();
  const [failed, setFailed] = useState(false);
  const restoring = saved !== null && checkedAt === undefined;
  const selected = saved && !restoring ? saved.ids : empty;

  const setSelected = useCallback((action: SetStateAction<string[]>) => {
    save(previous => {
      const ids = typeof action === "function" ? action(previous && !restoring ? previous.ids : empty) : action;
      return ids.length ? { ids } : null;
    });
    setFailed(false);
    setCheckedAt(updatedAt);
  }, [restoring, save, updatedAt]);

  useEffect(() => {
    if (!saved || checkedAt === updatedAt || !ready) return;
    let cancelled = false;
    setFailed(false);
    // Check restored IDs and prune deletions on refresh, including hidden rows.
    void fetchContractsList({ workspaceId, all: true, includeIds: saved.ids }).then(({ items }) => {
      if (cancelled) return;
      const valid = new Set(items.map(contract => contract.id));
      const ids = saved.ids.filter(id => valid.has(id));
      if (ids.length !== saved.ids.length) {
        const next = ids.length ? { ids } : null;
        save(previous => previous === saved ? next : previous);
      }
      setCheckedAt(updatedAt);
    }).catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; };
  }, [saved, save, workspaceId, ready, checkedAt, updatedAt]);
  return [selected, setSelected, restoring && !failed] as const;
}
