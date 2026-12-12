import { useCallback, useEffect, useState, type SetStateAction } from "react";
import type { Contract, ContractListParams } from "../../data/types";
import { useSessionState } from "../../lib/navigationState";
import { fetchContractsList } from "./contractsApi";

const empty: string[] = [];
type Selection = { scope: string; ids: string[] };

// Page and sort changes keep the same selection. A different result set never
// inherits it, even while the previous page is still visible during a search.
export function useContractSelection(scope: string, params: ContractListParams,
  expanded: boolean, widerItems: Contract[] | undefined, ready: boolean, updatedAt: number) {
  const [saved, save] = useSessionState<Selection | null>("contracts.selection", null);
  const [verified, setVerified] = useState<Selection | null>(null);
  const current = saved?.scope === scope ? saved : null;
  const [checkedAt, setCheckedAt] = useState(0);
  const [failed, setFailed] = useState(false);
  const selected = current && verified === current && checkedAt === updatedAt ? current.ids : empty;

  const setSelected = useCallback((action: SetStateAction<string[]>) => {
    const ids = typeof action === "function" ? action(selected) : action;
    const next = ids.length ? { scope, ids } : null;
    save(next);
    setFailed(false);
    setVerified(next);
    setCheckedAt(updatedAt);
  }, [scope, selected, save, updatedAt]);

  useEffect(() => {
    if (!current || selected === current.ids || !ready) return;
    let cancelled = false;
    async function check(ids: string[]) {
      const lot = params.includeIds && new Set(params.includeIds);
      const includeIds = lot ? ids.filter(id => lot.has(id)) : ids;
      const matches = expanded ? widerItems : (await fetchContractsList({
        ...params, pinnedIds: undefined, page: 1, all: true, includeIds
      })).items;
      if (cancelled || !matches) return;
      const valid = new Set(matches.map(contract => contract.id));
      setSelected(ids.filter(id => valid.has(id)));
    }
    setFailed(false);
    void check(current.ids).catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; };
  }, [current, selected, params, expanded, widerItems, ready, setSelected]);
  return [selected, setSelected, Boolean(current && selected !== current.ids && !failed)] as const;
}
