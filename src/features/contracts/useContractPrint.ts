import { useCallback, useState } from "react";
import type { Contract, ContractStatus } from "../../data/types";
import { findContractMinister } from "../../lib/ministers";
import { appendPrintHistory } from "../../lib/printHistory";
import { useAuth } from "../auth/auth";
import { useSalaryGrid } from "../salary-grid/salaryGridApi";
import { useDrafts } from "../settings/draftsApi";
import { useMinisters } from "../settings/ministersApi";
import { CONTRACT_PAGES, type ContractPageSelection } from "./ContractDocument";
import { resolveContractDraft, salaryGridForDocuments } from "./contractDraftSelection";
import { useChangeContractsStatus } from "./contractsApi";

export function useContractPrint(
  contracts: Contract[], pageSelection: ContractPageSelection = CONTRACT_PAGES, forceLegacyDraft = false
) {
  const { user, can } = useAuth();
  const { registry: drafts } = useDrafts();
  const { registry: ministers } = useMinisters();
  const { data: grid, error: salaryError, fetchStatus } = useSalaryGrid();
  const { mutate: changeStatus, isPending, isError } = useChangeContractsStatus();
  const [lastPrint, setLastPrint] = useState<{
    workspaceId: string;
    userId: string;
    steps: Map<string, ContractStatus>;
  } | null>(null);
  const salaryGrid = salaryGridForDocuments(contracts, grid, Boolean(salaryError) || fetchStatus === "paused", forceLegacyDraft);
  const documentsReady = Boolean(salaryGrid) && contracts.every(contract => findContractMinister(contract, ministers) &&
    resolveContractDraft(contract, drafts, salaryGrid, forceLegacyDraft));

  const recordPrint = useCallback(() => {
    if (!documentsReady || !user?.workspaceId || !contracts.length || !pageSelection.length) return;
    setLastPrint(null);
    if (can("contracts.change_status")) {
      const steps = new Map<string, ContractStatus>();
      for (const contract of contracts) {
        if (contract.workspaceId === user.workspaceId && contract.status !== "liste" && contract.status !== "imprime") {
          steps.set(contract.id, contract.status);
        }
      }
      if (steps.size) {
        const { workspaceId, id: userId } = user;
        changeStatus({ workspaceId, contractIds: [...steps.keys()], status: "imprime" }, {
          onSuccess: count => {
            if (count) setLastPrint({ workspaceId, userId, steps });
          }
        });
      }
    }
    appendPrintHistory(user.id, user.workspaceId, contracts, { partial: pageSelection.length !== CONTRACT_PAGES.length });
  }, [documentsReady, user, contracts, pageSelection, can, changeStatus]);

  const undo = lastPrint && lastPrint.workspaceId === user?.workspaceId && lastPrint.userId === user.id &&
    can("contracts.change_status") ? () => {
      if (isPending) return;
      changeStatus({
        workspaceId: lastPrint.workspaceId, contractIds: [...lastPrint.steps.keys()], restorePrint: lastPrint.steps
      }, { onSuccess: () => setLastPrint(null) });
    } : undefined;

  return { documentsReady, recordPrint, printStep: { undo, isPending, isError } };
}
