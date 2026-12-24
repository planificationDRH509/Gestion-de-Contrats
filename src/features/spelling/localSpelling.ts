import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { selectDb } from "../../data/local/localDb";
import { institutionAssignmentProjector } from "../../data/local/referenceOverlay";
import { getInstitutions, getPositions, hasCachedSuggestions, type SuggestionsDb } from "../../data/local/suggestionsDb";
import { sqliteApiRequest } from "../../data/local/sqliteApiClient";
import { SqliteContractRepository } from "../../data/local/sqliteContractRepository";
import { readSalaryGridCache } from "../salary-grid/salaryGridCache";
import { analyseSpelling, type SpellingInput } from "./spelling";

function report(input: SpellingInput, partial: boolean) {
  return { partial, total: input.contracts.length, findings: analyseSpelling(input) };
}

export function useLocalSpelling(workspaceId: string, staleTime = 0) {
  return useQuery({
    // Both local edits and workspace sync invalidate the contracts queries.
    queryKey: ["contracts", "spelling", workspaceId],
    enabled: !!workspaceId,
    queryFn: () => readLocalSpelling(workspaceId),
    networkMode: "always",
    gcTime: 0,
    staleTime,
    retry: false,
    refetchOnWindowFocus: true
  });
}

// Index once per result, independently of the visible page and search filters.
export function useCardSpelling(workspaceId: string) {
  // Reuse the list's recent analysis when opening quick search on top of it.
  const { data } = useLocalSpelling(workspaceId, 30_000);
  return useMemo(() => {
    const position = new Map<string, string>();
    const assignment = new Map<string, string>();
    for (const finding of data?.findings ?? []) {
      (finding.kind === "position" ? position : assignment).set(finding.original, finding.proposed);
    }
    return (field: "position" | "assignment", value: string) =>
      (field === "position" ? position : assignment).get(value?.normalize("NFC"));
  }, [data]);
}

export type CardSpelling = ReturnType<typeof useCardSpelling>;

export async function readLocalSpelling(workspaceId: string) {
  const grid = readSalaryGridCache();
  if ((import.meta.env.VITE_DATA_PROVIDER ?? "local") !== "supabase") {
    const [contracts, suggestions] = await Promise.all([
      new SqliteContractRepository().list({ workspaceId, all: true }),
      sqliteApiRequest<SuggestionsDb>(`/autocompletion?workspaceId=${encodeURIComponent(workspaceId)}`)
    ]);
    return report({ contracts: contracts.items, positions: suggestions.positions,
      institutions: suggestions.institutions, grid: grid ?? [] }, !grid);
  }

  // Use the workspace already loaded from IndexedDB. Only the report is cloned
  // out of selectDb, without sorting contracts or copying identity and pay data.
  const positions = getPositions(workspaceId);
  const institutions = getInstitutions(workspaceId);
  const partial = !grid || !hasCachedSuggestions("positions", workspaceId) || !hasCachedSuggestions("institutions", workspaceId);
  const project = institutionAssignmentProjector(workspaceId);
  return selectDb(db => {
    const contracts = db.contracts.filter(c => c.workspaceId === workspaceId && !c.deletedAt).map(project);
    return report({ contracts, positions, institutions, grid: grid ?? [] },
      partial || !db.syncMetadata[workspaceId]?.lastFullSyncedAt);
  });
}
