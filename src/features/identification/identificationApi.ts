import { queryOptions, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Applicant, Contract, Gender } from "../../data/types";
import { getDataProvider } from "../../data/dataProvider";
import { readCachedApplicants } from "../../data/local/localApplicantRepository";
import { hasWorkspaceOfflineCache } from "../../data/local/offlineStore";

const provider = getDataProvider();
const usesSupabase = (import.meta.env.VITE_DATA_PROVIDER ?? "local") === "supabase";

export async function getContractApplicant(workspaceId: string, id?: string | null) {
  const applicant = id && await provider.applicants.getById(id);
  return applicant && applicant.workspaceId === workspaceId && !applicant.deletedAt ? applicant : null;
}

export type ContractPhone = Pick<Applicant, "id" | "nif" | "ninu" | "phone" | "updatedAt">;

export function contractPhoneQuery({ workspaceId, applicantId, nif }: Contract) {
  const id = applicantId || nif;
  return queryOptions({
    queryKey: ["identification", workspaceId, "contract-phone", id],
    queryFn: async (): Promise<ContractPhone | null> => {
      const person = await getContractApplicant(workspaceId, id);
      if (!person) return null;
      return { id: person.id, nif: person.nif, ninu: person.ninu, phone: person.phone, updatedAt: person.updatedAt };
    },
    networkMode: "always",
    staleTime: 0,
    retry: false
  });
}

function mapApplicant(applicant: Applicant): IdentificationRow {
  return {
    id: applicant.id,
    nif: applicant.nif || applicant.id,
    nom: applicant.lastName,
    prenom: applicant.firstName,
    sexe: applicant.gender,
    ninu: applicant.ninu ?? null,
    telephone: applicant.phone ?? null,
    adresse: applicant.address,
    workspace_id: applicant.workspaceId,
    created_at: applicant.createdAt,
    updated_at: applicant.updatedAt ?? null,
    deleted_at: applicant.deletedAt ?? null,
    created_by: applicant.createdBy ?? null
  };
}

// ── Types ─────────────────────────────────────────────────────────────────────

export interface IdentificationRow {
  id?: string;
  nif: string;
  nom: string;
  prenom: string;
  sexe: string | null;
  ninu: string | null;
  telephone: string | null;
  adresse: string;
  workspace_id: string;
  created_at: string;
  updated_at: string | null;
  deleted_at: string | null;
  created_by: string | null;
}

export interface CreateIdentificationInput {
  nif: string;
  nom: string;
  prenom: string;
  sexe: Gender;
  ninu: string | null;
  telephone: string | null;
  adresse: string;
  workspace_id: string;
  created_by?: string | null;
}

export interface UpdateIdentificationInput {
  expectedIdentity?: Pick<Applicant, "nif" | "ninu" | "phone">;
  oldNif: string; // Used to locate the row
  workspaceId: string;
  nif?: string;   // New NIF value
  nom?: string;
  prenom?: string;
  sexe?: Gender;
  ninu?: string | null;
  telephone?: string | null;
  adresse?: string;
}

// ── Hooks ─────────────────────────────────────────────────────────────────────

export function useIdentificationList(workspaceId: string) {
  return useQuery<IdentificationRow[]>({
    networkMode: "always",
    queryKey: ["identification", workspaceId],
    queryFn: async () => (await provider.applicants.list(workspaceId)).map(mapApplicant),
    enabled: !!workspaceId,
    initialData: usesSupabase
      ? () => hasWorkspaceOfflineCache(workspaceId)
        ? readCachedApplicants(workspaceId).map(mapApplicant)
        : undefined
      : undefined,
    initialDataUpdatedAt: 0,
    staleTime: 0,
    refetchOnMount: "always",
    refetchOnReconnect: "always",
    refetchOnWindowFocus: true,
  });
}

export function useCreateIdentification() {
  const queryClient = useQueryClient();
  return useMutation({
    networkMode: "always",
    mutationFn: async (input: CreateIdentificationInput) => {
      const existing = await provider.applicants.findByNifOrNinu(
        input.workspace_id,
        input.nif,
        input.ninu
      );
      if (existing) {
        throw new Error("Ce NIF ou ce NINU existe déjà dans la base d'identification.");
      }
      return mapApplicant(await provider.applicants.upsert({
        workspaceId: input.workspace_id,
        gender: input.sexe,
        firstName: input.prenom,
        lastName: input.nom,
        nif: input.nif,
        ninu: input.ninu,
        phone: input.telephone,
        address: input.adresse,
        createdBy: input.created_by ?? null
      }));
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["identification"] });
      queryClient.invalidateQueries({ queryKey: ["contract-lists"] });
      queryClient.invalidateQueries({ queryKey: ["contracts"] });
      queryClient.invalidateQueries({ queryKey: ["contract"] });
      queryClient.invalidateQueries({ queryKey: ["nif-lookup"] });
      queryClient.invalidateQueries({ queryKey: ["contract-import", "identity-matches"] });
    },
  });
}

export function useUpdateIdentification() {
  const queryClient = useQueryClient();
  return useMutation({
    networkMode: "always",
    mutationFn: async (input: UpdateIdentificationInput) => {
      const current = await provider.applicants.getById(input.oldNif);
      if (!current) throw new Error("Fiche d'identification introuvable.");
      if (input.expectedIdentity && (current.workspaceId !== input.workspaceId || current.deletedAt ||
        (current.nif ?? null) !== (input.expectedIdentity.nif ?? null) || (current.ninu ?? null) !== (input.expectedIdentity.ninu ?? null))) {
        throw new Error("La fiche a changé. Vérifiez les identifiants avant de reprendre.");
      }
      if (input.expectedIdentity && "phone" in input.expectedIdentity &&
        (current.phone ?? null) !== (input.expectedIdentity.phone ?? null)) {
        throw new Error("Le numéro a changé. Rouvrez la fiche pour le vérifier.");
      }
      return mapApplicant(await provider.applicants.upsert({
        id: input.oldNif,
        ...(input.expectedIdentity && { expectedUpdatedAt: current.updatedAt }),
        workspaceId: input.workspaceId,
        gender: input.sexe ?? current.gender,
        firstName: input.prenom ?? current.firstName,
        lastName: input.nom ?? current.lastName,
        nif: input.nif ?? current.nif ?? current.id,
        ninu: input.ninu !== undefined ? input.ninu : current.ninu,
        phone: input.telephone !== undefined ? input.telephone : current.phone,
        address: input.adresse ?? current.address,
        createdBy: current.createdBy
      }));
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["identification"] });
      queryClient.invalidateQueries({ queryKey: ["contract-lists"] });
      queryClient.invalidateQueries({ queryKey: ["contracts"] });
      queryClient.invalidateQueries({ queryKey: ["contract"] });
      queryClient.invalidateQueries({ queryKey: ["nif-lookup"] });
      return queryClient.invalidateQueries({ queryKey: ["contract-import"] });
    },
  });
}

export function useDeleteIdentification() {
  const queryClient = useQueryClient();
  return useMutation({
    networkMode: "always",
    mutationFn: ({ nif, workspaceId }: { nif: string; workspaceId: string }) =>
      provider.applicants.softDelete(nif, workspaceId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["identification"] });
      queryClient.invalidateQueries({ queryKey: ["contract-lists"] });
    },
  });
}

/**
 * Check if a NIF already exists in the identification table.
 * Returns true if the NIF is already taken.
 */
export async function checkNifExists(nif: string, workspaceId: string): Promise<boolean> {
  return (await provider.applicants.findByNifOrNinu(workspaceId, nif, null)) !== null;
}
