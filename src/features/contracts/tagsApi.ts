import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "../auth/auth";
import { getDataProvider } from "../../data/dataProvider";
import { Tag } from "../../data/types";
import { POST_IT_MAX_LENGTH } from "../../data/repositories/TagRepository";
import { readCachedTags } from "../../data/local/localTagRepository";
import { hasWorkspaceOfflineCache } from "../../data/local/offlineStore";

export type { Tag };

const provider = getDataProvider();
const usesSupabase = (import.meta.env.VITE_DATA_PROVIDER ?? "local") === "supabase";

export function useTags(workspaceId: string) {
  return useQuery({
    networkMode: "always",
    queryKey: ["tags", workspaceId],
    queryFn: () => provider.tags.list(workspaceId),
    enabled: Boolean(workspaceId),
    initialData: usesSupabase
      ? () => hasWorkspaceOfflineCache(workspaceId) ? readCachedTags(workspaceId) : undefined
      : undefined,
    initialDataUpdatedAt: 0,
    staleTime: 0,
    refetchOnMount: "always",
    refetchOnReconnect: "always",
    refetchOnWindowFocus: true,
  });
}

export function useCreateTag() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  return useMutation({
    networkMode: "always",
    mutationFn: async ({ workspaceId, name, color }: { workspaceId: string; name: string; color?: string }) => {
      if (name.length > POST_IT_MAX_LENGTH) {
        throw new Error(`Le nom du Post-it est limité à ${POST_IT_MAX_LENGTH} caractères.`);
      }
      return provider.tags.create({ workspaceId, name, color, createdBy: user?.id });
    },
    onSuccess: (tag) => {
      queryClient.invalidateQueries({ queryKey: ["tags", tag.workspaceId] });
    },
  });
}

export function useAssignTagToContract() {
  const queryClient = useQueryClient();
  return useMutation({
    networkMode: "always",
    mutationFn: ({
      workspaceId,
      contractId,
      tagId
    }: {
      workspaceId: string;
      contractId: string;
      tagId: string;
    }) => provider.tags.assignToContract(workspaceId, contractId, tagId),
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ["contracts"] });
      queryClient.invalidateQueries({ queryKey: ["contract", variables.contractId] });
      queryClient.invalidateQueries({ queryKey: ["tags", variables.workspaceId] });
    },
  });
}

export function useRemoveTagFromContract() {
  const queryClient = useQueryClient();
  return useMutation({
    networkMode: "always",
    mutationFn: ({
      workspaceId,
      contractId,
      tagId
    }: {
      workspaceId: string;
      contractId: string;
      tagId: string;
    }) => provider.tags.removeFromContract(workspaceId, contractId, tagId),
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ["contracts"] });
      queryClient.invalidateQueries({ queryKey: ["contract", variables.contractId] });
      queryClient.invalidateQueries({ queryKey: ["tags", variables.workspaceId] });
    },
  });
}

export function useChangeContractTagAssignments() {
  const queryClient = useQueryClient();
  return useMutation({
    networkMode: "always",
    mutationFn: ({ action, workspaceId, contractIds, tagId }: {
      action: "add" | "remove";
      workspaceId: string;
      contractIds: string[];
      tagId: string;
    }) => Promise.allSettled(contractIds.map(id => action === "remove"
      ? provider.tags.removeFromContract(workspaceId, id, tagId)
      : provider.tags.assignToContract(workspaceId, id, tagId))),
    onSuccess: async (results, { contractIds }) => {
      const changed = new Set(contractIds.filter((_, index) => results[index].status === "fulfilled"));
      if (!changed.size) return;
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["contracts"] }),
        queryClient.invalidateQueries({
          queryKey: ["contract"],
          predicate: query => changed.has(String(query.queryKey[1]))
        })
      ]);
    }
  });
}
