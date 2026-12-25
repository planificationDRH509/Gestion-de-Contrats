import { readComments, userComment, writeComments } from "../../lib/comments";
import { sameImportContract, undoContractImport } from "./contractImportBatch";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "../auth/auth";
import { getDataProvider } from "../../data/dataProvider";
import {
  Applicant,
  Contract,
  ContractListParams,
  ContractListResult,
  ContractStatus,
  CreateContractInput,
  UpdateContractInput,
  UpsertApplicantInput
} from "../../data/types";
import { ContractFormSchema } from "./contractSchema";
import { loadImportContracts, runContractImport, type ImportRunInput } from "./contractImportRun";
export type { ContractImportProgress } from "./contractImportRun";
import {
  readCachedContract,
  readCachedContracts,
  readCachedContractsByIds,
  updateContractWithApplicantOffline
} from "../../data/local/localContractRepository";
import { readCachedApplicants } from "../../data/local/localApplicantRepository";
import { flushLocalDbWrites } from "../../data/local/localDb";
import { getWorkspaceSyncMetadata, hasWorkspaceOfflineCache, upsertApplicantOffline } from "../../data/local/offlineStore";
import { getStoredFiscalYear } from "../settings/settingsApi";
import { identityDigits } from "../../data/contractIdentity";
import { needsPrintCorrection } from "../../data/contractPrintStatus";
import { sqliteApiRequest } from "../../data/local/sqliteApiClient";
import { cardApplicant } from "./contractCardDraft";
import { genderedTitle, type SalaryGridEntry } from "../salary-grid/salaryGrid";
import { getContractFiscalYear } from "../../lib/contractDateFilters";
import { listContractsPinnedFirst } from "./pinnedContractOrdering";

// ── NIF Lookup ────────────────────────────────────────────────────────────────

export interface NifIdentification {
  nif: string;
  nom: string;
  prenom: string;
  sexe: string | null;
  ninu: string | null;
  adresse: string;
  telephone?: string | null;
}

export interface NifContractMatch {
  contract: Contract;
  id_contrat: string;
  annee_fiscale: string;
  createdAt?: string;
  titre: string;
  lieu_affectation: string;
  salaire: string;
  salaire_en_chiffre: number;
  duree_contrat: number;
}

export interface NifLookupResult {
  identification: NifIdentification | null;
  /** All existing contracts for this NIF (excluding deleted) */
  contracts: NifContractMatch[];
}

export async function lookupNif(rawNif: string, workspaceId: string): Promise<NifLookupResult> {
  const digits = identityDigits(rawNif);
  const nif = digits.replace(/(\d{3})(\d{3})(\d{3})(\d)/, "$1-$2-$3-$4");
  const applicant = usesSupabase
    ? readCachedApplicants(workspaceId, digits)[0] ?? null
    : await provider.applicants.findByNifOrNinu(workspaceId, nif, null);
  // Contract checks never depend on the identification table being cached.
  const matchingContracts = usesSupabase
    ? readCachedContracts({ workspaceId, all: true, sort: "createdAt_desc" }, digits).items
    : (await provider.contracts.list({ workspaceId, query: nif, all: true, sort: "createdAt_desc" }))
      .items.filter(contract => identityDigits(contract.nif || contract.applicantId) === digits);
  const contracts: NifContractMatch[] = matchingContracts.map((contract) => ({
    contract, id_contrat: contract.id, annee_fiscale: getContractFiscalYear(contract), createdAt: contract.createdAt,
    titre: contract.position, lieu_affectation: contract.assignment, salaire: contract.salaryText,
    salaire_en_chiffre: contract.salaryNumber, duree_contrat: contract.durationMonths
  }));
  const cachedIdentity = matchingContracts[0];

  return {
    identification: applicant
      ? {
          nif: applicant.nif || applicant.id,
          nom: applicant.lastName,
          prenom: applicant.firstName,
          sexe: applicant.gender,
          ninu: applicant.ninu ?? null,
          adresse: applicant.address,
          telephone: applicant.phone ?? null,
        }
      : cachedIdentity ? {
          nif, nom: cachedIdentity.lastName, prenom: cachedIdentity.firstName,
          sexe: cachedIdentity.gender, ninu: cachedIdentity.ninu ?? null, adresse: cachedIdentity.address
        } : null,
    contracts,
  };
}

export function useNifLookupQuery(rawNif: string | null, workspaceId: string) {
  // Format NIF for lookup (needs 10 digits to be considered complete)
  const digits = (rawNif ?? "").replace(/\D/g, "");
  const isComplete = digits.length === 10;
  const formattedNif = isComplete
    ? `${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6, 9)}-${digits.slice(9)}`
    : null;

  return useQuery({
    queryKey: ["nif-lookup", workspaceId, formattedNif],
    networkMode: "always",
    queryFn: () => lookupNif(formattedNif!, workspaceId),
    enabled: isComplete && !!workspaceId,
    staleTime: 0,
    retry: false,
  });
}

const provider = getDataProvider();
const usesSupabase = (import.meta.env.VITE_DATA_PROVIDER ?? "local") === "supabase";

export function fetchContractsList(params: ContractListParams) {
  return listContractsPinnedFirst(input => provider.contracts.list(input), params);
}

export function useContractsList(
  params: ContractListParams,
  options: { enabled?: boolean; refetchInterval?: number | false } = {}
) {
  return useQuery({
    refetchInterval: options.refetchInterval,
    queryKey: ["contracts", params],
    queryFn: () => fetchContractsList(params),
    placeholderData: params.pinnedIds?.length ? undefined : keepPreviousData,
    initialData: usesSupabase && !params.pinnedIds?.length
      ? () => (params.all
        ? Boolean(getWorkspaceSyncMetadata(params.workspaceId).lastFullSyncedAt)
        : hasWorkspaceOfflineCache(params.workspaceId)) ? readCachedContracts(params) : undefined
      : undefined,
    initialDataUpdatedAt: 0,
    staleTime: 0,
    networkMode: "always",
    refetchOnMount: "always",
    refetchOnReconnect: "always",
    refetchOnWindowFocus: true,
    enabled: options.enabled ?? true,
  });
}

export function useContract(contractId: string | undefined) {
  return useQuery({
    queryKey: ["contract", contractId],
    networkMode: "always",
    queryFn: () => (contractId ? provider.contracts.getById(contractId) : null),
    enabled: Boolean(contractId),
    initialData: usesSupabase && contractId
      ? () => readCachedContract(contractId) ?? undefined
      : undefined,
    initialDataUpdatedAt: 0,
    staleTime: 0,
    refetchOnMount: "always",
    refetchOnReconnect: "always",
    refetchOnWindowFocus: true,
  });
}

export function useContractsByIds(ids: string[], workspaceId: string, keepCheckedRows = false) {
  return useQuery({
    queryKey: ["contracts", "byIds", ids, workspaceId],
    networkMode: "always",
    queryFn: () => provider.contracts.getByIds(ids, workspaceId),
    enabled: ids.length > 0,
    // Deselecting a row must not collapse the list and reset its scroll position.
    placeholderData: keepCheckedRows ? previous => {
      if (!previous || !ids.length) return;
      const checked = new Set(ids);
      const rows = previous.filter(row => row.workspaceId === workspaceId && checked.has(row.id));
      return rows.length === checked.size ? rows : undefined;
    } : undefined,
    initialData: usesSupabase
      ? () => hasWorkspaceOfflineCache(workspaceId)
        ? readCachedContractsByIds(ids, workspaceId)
        : undefined
      : undefined,
    initialDataUpdatedAt: 0,
    staleTime: 0,
    refetchOnMount: "always",
    refetchOnReconnect: "always",
    refetchOnWindowFocus: true,
  });
}

export function useCreateContract() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  return useMutation({
    networkMode: "always",
    mutationFn: (input: CreateContractInput) =>
      provider.contracts.create({
        ...input,
        annee_fiscale: input.annee_fiscale ?? getStoredFiscalYear(),
        createdBy: user?.id
      }),
    onMutate: async (newContract) => {
      await queryClient.cancelQueries({ queryKey: ["contracts"] });
      const previousData = queryClient.getQueryData<ContractListResult>(["contracts"]);

      const tempId = `temp-${Date.now()}`;
      const optimisticContract = {
        ...newContract,
        id: tempId,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      } as any;

      if (previousData) {
        queryClient.setQueryData<ContractListResult>(["contracts"], {
          ...previousData,
          items: [optimisticContract, ...previousData.items],
          total: previousData.total + 1
        });
      }

      return { previousData };
    },
    onError: (_err, _newContract, context) => {
      if (context?.previousData) {
        queryClient.setQueryData(["contracts"], context.previousData);
      }
    },
    onSettled: (_data, _error, variables) => {
      queryClient.invalidateQueries({ queryKey: ["contracts"] });
      queryClient.invalidateQueries({ queryKey: ["contract-lists"] });
      queryClient.invalidateQueries({ queryKey: ["nif-lookup"] });
      queryClient.invalidateQueries({
        queryKey: ["dossiers", "metrics", variables.workspaceId]
      });
    }
  });
}

export function useUpdateContract(cardGrid?: SalaryGridEntry[]) {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  return useMutation({
    networkMode: "always",
    mutationFn: async ({ applicant, expected, ...input }: UpdateContractInput & { applicant?: UpsertApplicantInput; expected?: Contract }) => {
      if (!applicant) return provider.contracts.update(input, expected);
      // Check the original card before an identity change propagates to linked contracts.
      const current = expected || !usesSupabase ? await provider.contracts.getById(input.id) : null;
      if (expected && (!current || current.updatedAt !== expected.updatedAt || !sameImportContract(current, expected))) {
        throw new Error("Le contrat a changé. Rouvrez le champ pour le modifier.");
      }
      const identity = { ...applicant, createdBy: user?.id };
      if (usesSupabase) return updateContractWithApplicantOffline(input, identity,
        cardGrid && expected ? { grid: cardGrid, expected } : undefined);
      if (cardGrid && expected) {
        const linked = identity.gender !== expected.gender && identity.id
          ? (await lookupNif(identity.id, expected.workspaceId)).contracts : [];
        const linkedTitles = linked.map(({ contract }) => ({
          id: contract.id, previous: contract.position, position: genderedTitle(cardGrid, contract.position, identity.gender)
        }));
        return sqliteApiRequest<Contract>(`/contracts/${encodeURIComponent(input.id)}`, {
          method: "PATCH", body: { ...input, nif: identity.nif, expectedUpdatedAt: expected.updatedAt,
            cardIdentity: identity, expectedIdentity: cardApplicant(expected), linkedTitles }
        });
      }
      const saved = await provider.applicants.upsert(identity);
      const patch = { ...input, applicantId: saved.id, nif: saved.nif, ninu: saved.ninu,
        firstName: saved.firstName, lastName: saved.lastName, gender: saved.gender, address: saved.address };
      if (current && needsPrintCorrection(current, patch)) patch.status = "correction";
      return provider.contracts.update(patch);
    },
    onMutate: async ({ applicant: _applicant, expected: _expected, ...updatedContract }) => {
      await queryClient.cancelQueries({ queryKey: ["contracts"] });
      await queryClient.cancelQueries({ queryKey: ["contract", updatedContract.id] });

      const previousList = queryClient.getQueryData<ContractListResult>(["contracts"]);
      const previousDetail = queryClient.getQueryData(["contract", updatedContract.id]);

      if (previousList) {
        queryClient.setQueryData<ContractListResult>(["contracts"], {
          ...previousList,
          items: previousList.items.map(c => 
            c.id === updatedContract.id ? { ...c, ...updatedContract } : c
          )
        });
      }

      if (previousDetail) {
        queryClient.setQueryData(["contract", updatedContract.id], {
          ...(previousDetail as any),
          ...updatedContract
        });
      }

      return { previousList, previousDetail };
    },
    onError: (_err, updatedContract, context) => {
      if (context?.previousList) {
        queryClient.setQueryData(["contracts"], context.previousList);
      }
      if (context?.previousDetail) {
        queryClient.setQueryData(["contract", updatedContract.id], context.previousDetail);
      }
    },
    onSettled: (_data, _error, variables) => {
      queryClient.invalidateQueries({ queryKey: ["contracts"] });
      queryClient.invalidateQueries({ queryKey: ["contract-lists"] });
      queryClient.invalidateQueries({ queryKey: ["nif-lookup"] });
      queryClient.invalidateQueries({ queryKey: variables.applicant ? ["contract"] : ["contract", variables.id] });
      if (variables.applicant) {
        queryClient.invalidateQueries({ queryKey: ["identification"] });
        queryClient.invalidateQueries({ queryKey: ["contract-import", "identity-matches"] });
      }
      queryClient.invalidateQueries({
        queryKey: ["dossiers", "metrics", variables.workspaceId]
      });
    }
  });
}

export function useAppendContractComments() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  return useMutation({
    networkMode: "always",
    retry: false,
    mutationFn: async ({ workspaceId, ids, text }: { workspaceId: string; ids: string[]; text: string }) => {
      if (!user || user.workspaceId !== workspaceId || !text.trim()) return new Set<string>();
      const contracts = await provider.contracts.getByIds(ids, workspaceId);
      const edits = contracts.map(expected => ({
        expected,
        commentaire: writeComments([...readComments(expected.commentaire, expected.auditHistory), userComment(text, user)])
      }));
      if (provider.contracts.updateComments) return provider.contracts.updateComments(workspaceId, edits);
      const saved = new Set<string>();
      for (const { expected: contract, commentaire } of edits) {
        try {
          await provider.contracts.update({ id: contract.id, workspaceId, commentaire }, contract);
          saved.add(contract.id);
        } catch (error) {
          console.error(error);
        }
      }
      return saved;
    },
    onSuccess: async saved => {
      if (!saved.size) return;
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["contracts"] }),
        queryClient.invalidateQueries({ queryKey: ["contract"], predicate: query => saved.has(String(query.queryKey[1])) }),
        queryClient.invalidateQueries({ queryKey: ["nif-lookup"] })
      ]);
    }
  });
}

export function useUpdateContractComment() {
  const queryClient = useQueryClient();
  return useMutation({
    networkMode: "always",
    mutationFn: ({ expected, commentaire }: { expected: Contract; commentaire: string | null }) =>
      provider.contracts.update({ id: expected.id, workspaceId: expected.workspaceId, commentaire }, expected),
    onMutate: async (newComment) => {
      // Cancel any outgoing refetches (so they don't overwrite our optimistic update)
      await queryClient.cancelQueries({ queryKey: ["contracts"] });

      // Snapshot the previous value
      const previousData = queryClient.getQueryData<ContractListResult>(["contracts"]);

      // Optimistically update to the new value
      if (previousData) {
        queryClient.setQueryData<ContractListResult>(["contracts"], {
          ...previousData,
          items: previousData.items.map(c => 
            c.id === newComment.expected.id ? { ...c, commentaire: newComment.commentaire } : c
          )
        });
      }

      return { previousData };
    },
    onError: (_err, _newComment, context) => {
      // If the mutation fails, use the context returned from onMutate to roll back
      if (context?.previousData) {
        queryClient.setQueryData(["contracts"], context.previousData);
      }
    },
    onSettled: (_data, _error, { expected }) => {
      queryClient.invalidateQueries({ queryKey: ["contract", expected.id] });
      queryClient.invalidateQueries({ queryKey: ["contracts"] });
      queryClient.invalidateQueries({ queryKey: ["contract-lists"] });
      queryClient.invalidateQueries({ queryKey: ["nif-lookup"] });
    }
  });
}

export function useAssignContractsToDossier() {
  const queryClient = useQueryClient();
  return useMutation({
    networkMode: "always",
    mutationFn: ({
      workspaceId,
      contractIds,
      dossierId
    }: {
      workspaceId: string;
      contractIds: string[];
      dossierId: string | null;
    }) => provider.contracts.assignToDossier(workspaceId, contractIds, dossierId),
    onSuccess: (_updatedCount, variables) => {
      queryClient.invalidateQueries({ queryKey: ["contracts"] });
      queryClient.invalidateQueries({ queryKey: ["contract-lists"] });
      queryClient.invalidateQueries({ queryKey: ["nif-lookup"] });
      queryClient.invalidateQueries({
        queryKey: ["dossiers", "metrics", variables.workspaceId]
      });
      const ids = new Set(variables.contractIds);
      queryClient.invalidateQueries({ queryKey: ["contract"], predicate: query => ids.has(String(query.queryKey[1])) });
    }
  });
}

export function useChangeContractsStatus() {
  const queryClient = useQueryClient();
  return useMutation({
    networkMode: "always",
    mutationFn: async (change: { workspaceId: string; contractIds: string[] } & (
      { status: ContractStatus } | { restorePrint: ReadonlyMap<string, ContractStatus> }
    )) => {
      const { workspaceId, contractIds } = change;
      if ("status" in change) return provider.contracts.updateStatus(workspaceId, contractIds, change.status);

      // The preview selection may have changed since printing. Only undo steps still marked as printed.
      const current = await provider.contracts.getByIds(contractIds, workspaceId);
      const groups = new Map<ContractStatus, string[]>();
      for (const contract of current) {
        const previous = change.restorePrint.get(contract.id);
        if (contract.status !== "imprime" || !previous || previous === "liste" || previous === "imprime") continue;
        const ids = groups.get(previous) ?? [];
        ids.push(contract.id);
        groups.set(previous, ids);
      }
      let count = 0;
      for (const [status, ids] of groups) {
        count += await provider.contracts.updateStatus(workspaceId, ids, status);
      }
      return count;
    },
    onSuccess: (_updatedCount, variables) => {
      queryClient.invalidateQueries({ queryKey: ["contracts"] });
      queryClient.invalidateQueries({ queryKey: ["contract-lists"] });
      queryClient.invalidateQueries({ queryKey: ["nif-lookup"] });
      queryClient.invalidateQueries({
        queryKey: ["dossiers", "metrics", variables.workspaceId]
      });
      const ids = new Set(variables.contractIds);
      queryClient.invalidateQueries({ queryKey: ["contract"], predicate: query => ids.has(String(query.queryKey[1])) });
    }
  });
}

export function useChangeContractsDuration() {
  const queryClient = useQueryClient();
  return useMutation({
    networkMode: "always",
    mutationFn: ({
      workspaceId,
      contractIds,
      durationMonths
    }: {
      workspaceId: string;
      contractIds: string[];
      durationMonths: number;
    }) => provider.contracts.updateDuration(workspaceId, contractIds, durationMonths),
    onSuccess: (_updatedCount, variables) => {
      queryClient.invalidateQueries({ queryKey: ["contracts"] });
      queryClient.invalidateQueries({ queryKey: ["contract-lists"] });
      queryClient.invalidateQueries({ queryKey: ["nif-lookup"] });
      queryClient.invalidateQueries({
        queryKey: ["dossiers", "metrics", variables.workspaceId]
      });
      const ids = new Set(variables.contractIds);
      queryClient.invalidateQueries({ queryKey: ["contract"], predicate: query => ids.has(String(query.queryKey[1])) });
    }
  });
}

export function useImportApplicantMatches(
  workspaceId: string,
  nifs: string[],
  ninus: string[],
  enabled: boolean
) {
  return useQuery<Applicant[]>({
    queryKey: ["contract-import", "identity-matches", workspaceId, nifs, ninus],
    networkMode: "always",
    queryFn: () => provider.applicants.findManyByNifOrNinu(workspaceId, nifs, ninus),
    enabled: enabled && Boolean(workspaceId) && (nifs.length > 0 || ninus.length > 0),
    staleTime: 30_000,
    retry: 1
  });
}

export function useImportContractHistory(workspaceId: string, enabled: boolean) {
  return useQuery({
    queryKey: ["contract-import", "history", workspaceId],
    networkMode: "always",
    queryFn: () => loadImportContracts(provider, workspaceId),
    enabled: enabled && Boolean(workspaceId),
    staleTime: 0,
    retry: 1
  });
}

export function useImportContracts() {
  const queryClient = useQueryClient();
  return useMutation({
    networkMode: "always",
    mutationFn: (input: ImportRunInput) => runContractImport(provider, input),
    onSettled: (_contracts, _error, variables) => {
      queryClient.invalidateQueries({ queryKey: ["dossiers", variables.workspaceId] });
      queryClient.invalidateQueries({ queryKey: ["contract-import"] });
      queryClient.invalidateQueries({ queryKey: ["contract"] });
      queryClient.invalidateQueries({ queryKey: ["identification"] });
      queryClient.invalidateQueries({ queryKey: ["contracts"] });
      queryClient.invalidateQueries({ queryKey: ["contract-lists"] });
      queryClient.invalidateQueries({ queryKey: ["nif-lookup"] });
      queryClient.invalidateQueries({
        queryKey: ["dossiers", "metrics", variables.workspaceId]
      });
    }
  });
}

export function useUndoContractImport() {
  const queryClient = useQueryClient();
  return useMutation({
    networkMode: "always",
    mutationFn: ({ workspaceId, userId, batchId }: { workspaceId: string; userId: string; batchId: string }) => undoContractImport(provider, workspaceId, userId, batchId),
    onSettled: () => {
      for (const key of ["contracts", "contract", "contract-import", "dossiers", "contract-lists", "nif-lookup", "identification"]) queryClient.invalidateQueries({ queryKey: [key] });
    }
  });
}

export function useDeleteContract() {
  const queryClient = useQueryClient();
  return useMutation({
    networkMode: "always",
    mutationFn: ({ id, workspaceId }: { id: string; workspaceId: string }) =>
      provider.contracts.softDelete(id, workspaceId),
    onMutate: async ({ id }) => {
      await queryClient.cancelQueries({ queryKey: ["contracts"] });
      
      const previousData = queryClient.getQueryData<ContractListResult>(["contracts"]);

      if (previousData) {
        queryClient.setQueryData<ContractListResult>(["contracts"], {
          ...previousData,
          items: previousData.items.filter(c => c.id !== id),
          total: previousData.total - 1
        });
      }

      return { previousData };
    },
    onError: (_err, _variables, context) => {
      if (context?.previousData) {
        queryClient.setQueryData(["contracts"], context.previousData);
      }
    },
    onSettled: (_data, _error, variables) => {
      queryClient.invalidateQueries({ queryKey: ["contracts"] });
      queryClient.invalidateQueries({ queryKey: ["contract-lists"] });
      queryClient.invalidateQueries({ queryKey: ["nif-lookup"] });
      queryClient.invalidateQueries({ queryKey: ["contract", variables.id] });
      queryClient.invalidateQueries({
        queryKey: ["dossiers", "metrics", variables.workspaceId]
      });
    }
  });
}

export function useDeleteContracts() {
  const queryClient = useQueryClient();
  return useMutation({
    networkMode: "always",
    retry: false,
    mutationFn: async ({ ids, workspaceId }: { ids: string[]; workspaceId: string }) => {
      const deleted = new Set<string>();
      if (provider.contracts.softDeleteMany && ids.length > 1) {
        try {
          return await provider.contracts.softDeleteMany(workspaceId, ids);
        } catch (error) {
          console.error(error);
          return deleted;
        }
      }
      for (const id of new Set(ids)) {
        try {
          await provider.contracts.softDelete(id, workspaceId);
          deleted.add(id);
        } catch (error) {
          console.error(error);
        }
      }
      return deleted;
    },
    onSuccess: async (deleted, { workspaceId }) => {
      if (!deleted.size) return;
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["contracts"] }),
        queryClient.invalidateQueries({ queryKey: ["contract"], predicate: query => deleted.has(String(query.queryKey[1])) }),
        queryClient.invalidateQueries({ queryKey: ["contract-lists"] }),
        queryClient.invalidateQueries({ queryKey: ["nif-lookup"] }),
        queryClient.invalidateQueries({ queryKey: ["contract-import"] }),
        queryClient.invalidateQueries({ queryKey: ["dossiers", "metrics", workspaceId] })
      ]);
    }
  });
}

export function useRestoreContract() {
  const queryClient = useQueryClient();
  return useMutation({
    networkMode: "always",
    mutationFn: ({ id, workspaceId }: { id: string; workspaceId: string }) =>
      provider.contracts.restore(id, workspaceId),
    onSuccess: (_data, { id, workspaceId }) => Promise.all([
      queryClient.invalidateQueries({ queryKey: ["contracts"] }),
      queryClient.invalidateQueries({ queryKey: ["contract", id] }),
      queryClient.invalidateQueries({ queryKey: ["contract-lists"] }),
      queryClient.invalidateQueries({ queryKey: ["nif-lookup"] }),
      queryClient.invalidateQueries({ queryKey: ["contract-import"] }),
      queryClient.invalidateQueries({ queryKey: ["dossiers", "metrics", workspaceId] })
    ])
  });
}

export function usePermanentlyDeleteContract() {
  const queryClient = useQueryClient();
  return useMutation({
    networkMode: "always",
    mutationFn: ({ id, workspaceId }: { id: string; workspaceId: string }) =>
      provider.contracts.permanentlyDelete(id, workspaceId),
    onMutate: () => queryClient.cancelQueries({ queryKey: ["contracts"] }),
    onSuccess: (_data, { id, workspaceId }) => {
      queryClient.setQueriesData<ContractListResult>({ queryKey: ["contracts"] }, previous => {
        if (!previous?.items) return previous;
        const items = previous.items.filter(contract => contract.id !== id || contract.workspaceId !== workspaceId);
        return { ...previous, items, total: previous.total - (previous.items.length - items.length) };
      });
      queryClient.removeQueries({ queryKey: ["contract", id] });
      for (const key of ["contracts", "contract-lists", "pinned-contracts", "nif-lookup", "contract-import"]) {
        queryClient.invalidateQueries({ queryKey: [key] });
      }
      queryClient.invalidateQueries({ queryKey: ["dossiers", "metrics", workspaceId] });
    }
  });
}

export function usePrintJob() {
  const queryClient = useQueryClient();
  return useMutation({
    networkMode: "always",
    mutationFn: ({ workspaceId, ids }: { workspaceId: string; ids: string[] }) =>
      provider.printJobs.create(workspaceId, ids),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["printJobs"] });
    }
  });
}

export function useApplicantUpsert() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  return useMutation({
    networkMode: "always",
    mutationFn: async ({ queueLocally, ...input }: UpsertApplicantInput & { queueLocally?: boolean }) => {
      const payload = { ...input, createdBy: user?.id };
      if (queueLocally && usesSupabase) {
        const applicant = upsertApplicantOffline(payload);
        await flushLocalDbWrites();
        return applicant;
      }
      return provider.applicants.upsert(payload);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["contract-import", "identity-matches"] });
      queryClient.invalidateQueries({ queryKey: ["identification"] });
      queryClient.invalidateQueries({ queryKey: ["nif-lookup"] });
      queryClient.invalidateQueries({ queryKey: ["contracts"] });
      queryClient.invalidateQueries({ queryKey: ["contract"] });
      queryClient.invalidateQueries({ queryKey: ["contract-lists"] });
    }
  });
}

export type ContractFormValues = ContractFormSchema;
