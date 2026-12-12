import { useSessionState } from "../../lib/navigationState";
import { useEffect, useMemo } from "react";
import { useQueries } from "@tanstack/react-query";
import type { Contract, ContractListParams, ContractListResult } from "../../data/types";
import { fetchContractsList } from "./contractsApi";

export function useWiderContractSearch(
  params: ContractListParams,
  filtered: ContractListResult | undefined,
  searchText: string,
  scopedItems?: Contract[],
  extraKey?: string
) {
  const key = JSON.stringify({ ...params, page: undefined, extraKey, query: searchText.trim() });
  const [expansion, setExpansion] = useSessionState<{ key: string; page?: number } | null>("useWiderContractSearch.expansion", null);
  const expanded = expansion?.key === key;
  useEffect(() => {
    if (expansion && !expanded) setExpansion(null);
  }, [expanded, expansion]);

  // A partial page cannot identify every match already covered by the filters.
  const needsFilteredList = Boolean(!scopedItems && filtered && filtered.total > filtered.items.length);
  const requests: ContractListParams[] = [];
  if (expanded && filtered) {
    const { workspaceId, userId, pinnedIds, sort, query } = params;
    requests.push({ workspaceId, userId, pinnedIds, sort, query, all: true });
    if (needsFilteredList) requests.push({ ...params, page: 1, all: true });
  }
  const queries = useQueries({
    queries: requests.map(request => ({
      queryKey: ["contracts", request],
      queryFn: () => fetchContractsList(request),
      networkMode: "always" as const,
      retry: false
    }))
  });
  const all = queries[0]?.data;
  const inScope = scopedItems ?? (needsFilteredList ? queries[1]?.data?.items : filtered?.items);
  const merged = useMemo(() => {
    if (!all || !inScope) return;
    const inScopeIds = new Set(inScope.map(contract => contract.id));
    const within: Contract[] = [];
    const extra: Contract[] = [];
    for (const contract of all.items) {
      if (inScopeIds.has(contract.id)) within.push(contract);
      else extra.push(contract);
    }
    return { items: within.concat(extra), within: within.length, extra: extra.length };
  }, [all, inScope]);

  let data = filtered;
  if (merged && filtered) {
    const pageSize = filtered.pageSize;
    const total = merged.items.length;
    const firstExtraPage = merged.extra ? Math.floor(merged.within / pageSize) + 1 : filtered.page;
    const page = Math.min(expansion?.page ?? firstExtraPage, Math.max(1, Math.ceil(total / pageSize)));
    data = { items: merged.items.slice((page - 1) * pageSize, page * pageSize), total, page, pageSize };
  }

  return {
    data, expanded, allItems: merged?.items, extraCount: merged?.extra,
    loading: expanded && !merged && queries.some(result => result.isFetching),
    failed: expanded && !merged && queries.some(result => result.isError),
    retry: () => { for (const result of queries) if (result.isError) void result.refetch(); },
    toggle: () => setExpansion(expanded ? null : { key }),
    setPage: (page: number) => setExpansion({ key, page })
  };
}
