import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "../auth/auth";
import { getDataProvider } from "../../data/dataProvider";
import { normalizeInstitutionLocation, type InstitutionSuggestion } from "../../lib/institutions";
import {
  getAddresses as readCachedAddresses,
  getInstitutions as readCachedInstitutions,
  getPositions as readCachedPositions
} from "../../data/local/suggestionsDb";

const repo = () => getDataProvider().suggestions;
const usesSupabase = (import.meta.env.VITE_DATA_PROVIDER ?? "local") === "supabase";

export function useAddresses(workspaceId: string) {
  return useQuery({
    networkMode: "always",
    queryKey: ["suggestions", "addresses", workspaceId],
    queryFn: () => repo().getAddresses(workspaceId),
    enabled: !!workspaceId,
    initialData: usesSupabase ? () => readCachedAddresses(workspaceId) : undefined,
    initialDataUpdatedAt: 0,
    staleTime: 0,
    refetchOnMount: "always",
    refetchOnReconnect: "always"
  });
}

export function usePositions(workspaceId: string) {
  return useQuery({
    networkMode: "always",
    queryKey: ["suggestions", "positions", workspaceId],
    queryFn: () => repo().getPositions(workspaceId),
    enabled: !!workspaceId,
    initialData: usesSupabase ? () => readCachedPositions(workspaceId) : undefined,
    initialDataUpdatedAt: 0,
    staleTime: 0,
    refetchOnMount: "always",
    refetchOnReconnect: "always"
  });
}

const institutionLocations = (entries: InstitutionSuggestion[]) => entries.map(normalizeInstitutionLocation);

export function useInstitutions(workspaceId: string) {
  return useQuery({
    networkMode: "always",
    queryKey: ["suggestions", "institutions", workspaceId],
    queryFn: () => repo().getInstitutions(workspaceId),
    select: institutionLocations,
    enabled: !!workspaceId,
    initialData: usesSupabase ? () => readCachedInstitutions(workspaceId) : undefined,
    initialDataUpdatedAt: 0,
    staleTime: 0,
    refetchOnMount: "always",
    refetchOnReconnect: "always"
  });
}

export function useAddAddress() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  return useMutation({
    networkMode: "always",
    mutationFn: ({ workspaceId, label }: { workspaceId: string; label: string }) =>
      repo().addAddress(workspaceId, label, user?.id),
    onSuccess: (_, { workspaceId }) => {
      queryClient.invalidateQueries({ queryKey: ["suggestions", "addresses", workspaceId] });
    }
  });
}

export function useAddPosition() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  return useMutation({
    networkMode: "always",
    mutationFn: ({ workspaceId, label, salaries }: { workspaceId: string; label: string; salaries: number[] }) =>
      repo().addPosition(workspaceId, label, salaries, user?.id),
    onSuccess: (_, { workspaceId }) => {
      queryClient.invalidateQueries({ queryKey: ["suggestions", "positions", workspaceId] });
    }
  });
}

export function useAddInstitution() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  return useMutation({
    networkMode: "always",
    mutationFn: ({ workspaceId, label, addressKeywords, department, commune }: {
      workspaceId: string;
      label: string;
      addressKeywords: string[];
      department?: string | null;
      commune?: string | null;
    }) => repo().addInstitution(
      workspaceId,
      label,
      addressKeywords,
      user?.id,
      department,
      commune
    ),
    onSuccess: (_, { workspaceId }) => {
      queryClient.invalidateQueries({ queryKey: ["suggestions", "institutions", workspaceId] });
    }
  });
}

export function useUpdateAddress() {
  const queryClient = useQueryClient();
  return useMutation({
    networkMode: "always",
    mutationFn: ({ id, label, prefix, labelFeminine }: { id: string; label: string; prefix?: string | null; labelFeminine?: string | null }) =>
      repo().updateAddress(id, label, prefix, labelFeminine),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["suggestions", "addresses"] });
    }
  });
}

export function useUpdatePosition() {
  const queryClient = useQueryClient();
  return useMutation({
    networkMode: "always",
    mutationFn: ({ id, label, salaries, prefix, labelFeminine }: { id: string; label: string; salaries: number[]; prefix?: string | null; labelFeminine?: string | null }) =>
      repo().updatePosition(id, label, salaries, prefix, labelFeminine),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["suggestions", "positions"] });
    }
  });
}

export function useUpdateInstitution() {
  const queryClient = useQueryClient();
  return useMutation({
    networkMode: "always",
    mutationFn: ({ id, label, addressKeywords, prefix, labelFeminine, department, commune }: {
      id: string;
      label: string;
      addressKeywords: string[];
      prefix?: string | null;
      labelFeminine?: string | null;
      department?: string | null;
      commune?: string | null;
    }) => repo().updateInstitution(
      id,
      label,
      addressKeywords,
      prefix,
      labelFeminine,
      department,
      commune
    ),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["suggestions", "institutions"] });
    }
  });
}
