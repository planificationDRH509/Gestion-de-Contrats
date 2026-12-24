import { useCallback, useEffect, useLayoutEffect, useState, type SetStateAction } from "react";
import { useSelectionSession, type SelectionView } from "./ContractSelectionSession";
import { fetchContractsList } from "./contractsApi";

const empty: string[] = [];

export function useContractSelection(
  workspaceId: string, filterKey: string, pageSize: number, ready: boolean, updatedAt: number
) {
  const [saved, save] = useSelectionSession();
  const [checkedAt, setCheckedAt] = useState<number>();
  const [failed, setFailed] = useState(false);
  const restoring = saved !== null && checkedAt === undefined;
  const active = saved?.mode === "active" && saved.filterKey === filterKey;
  const selected = active && !restoring ? saved.ids : empty;
  const paused = saved?.mode === "paused" || saved?.mode === "completed" ? saved : null;

  const pauseSelection = useCallback(() => {
    save(current => current?.mode === "active" ? { mode: "paused", ids: current.ids } : current);
  }, [save]);

  useLayoutEffect(() => {
    if (saved?.mode === "active" && !active) pauseSelection();
    if (saved?.mode === "history") {
      save({ mode: "active", ids: saved.ids, filterKey, view: { page: 1, pageSize, scrollTop: 0 } });
    }
  }, [saved, active, filterKey, pageSize, pauseSelection, save]);

  const setSelectionView = useCallback((view: SelectionView | null) => {
    save(current => current?.mode === "active" ? { ...current, view } : current);
  }, [save]);

  const setSelected = useCallback((action: SetStateAction<string[]>) => {
    save(previous => {
      const current = previous?.mode === "active" && previous.filterKey === filterKey && !restoring ? previous : null;
      const ids = typeof action === "function" ? action(current?.ids ?? empty) : action;
      return ids.length ? { mode: "active", ids, filterKey, view: current?.view ?? null } : null;
    });
    setFailed(false);
    setCheckedAt(updatedAt);
  }, [filterKey, restoring, save, updatedAt]);

  function resumeSelection() {
    if (!paused || restoring) return;
    save(current => current === paused ? { mode: "active", ids: paused.ids, filterKey, view: null } : current);
  }

  // Only complete the exact snapshot submitted by a bulk action. Single-card edits
  // and late responses must never clear a new selection.
  function finishSelection(targets: string[], retry: string[] = []) {
    save(current => {
      if (!current || current.ids !== targets) return current;
      if (retry.length) return { ...current, ids: retry };
      return { mode: "completed", ids: targets };
    });
  }

  function forgetDeleted(deleted: Set<string>) {
    save(current => {
      if (!current) return null;
      const ids = current.ids.filter(id => !deleted.has(id));
      if (ids.length === current.ids.length) return current;
      return ids.length ? { ...current, ids } : null;
    });
  }

  const savedIds = saved?.ids;
  useEffect(() => {
    if (!savedIds || checkedAt === updatedAt || !ready) return;
    let cancelled = false;
    setFailed(false);
    // Check all IDs on return and refresh, including contracts outside the filters.
    void fetchContractsList({ workspaceId, all: true, includeIds: savedIds }).then(({ items }) => {
      if (cancelled) return;
      const valid = new Set(items.map(contract => contract.id));
      const ids = savedIds.filter(id => valid.has(id));
      if (ids.length !== savedIds.length) {
        save(current => current?.ids !== savedIds ? current : ids.length ? { ...current, ids } : null);
      }
      setCheckedAt(updatedAt);
    }).catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; };
  }, [savedIds, save, workspaceId, ready, checkedAt, updatedAt]);

  return {
    selected, setSelected, verifyingSelection: restoring && !failed,
    view: active ? saved.view : null, setSelectionView,
    paused: restoring ? null : paused, pauseSelection, resumeSelection, finishSelection, forgetDeleted
  };
}
