import { useCallback } from "react";
import type { Contract } from "../../data/types";
import { findContractMinister } from "../../lib/ministers";
import { appendPrintHistory } from "../../lib/printHistory";
import { useAuth } from "../auth/auth";
import { useSalaryGrid } from "../salary-grid/salaryGridApi";
import { useDrafts } from "../settings/draftsApi";
import { useMinisters } from "../settings/ministersApi";
import { CONTRACT_PAGES, type ContractPageSelection } from "./ContractDocument";
import { resolveContractDraft, salaryGridForDocuments } from "./contractDraftSelection";
import { useSchedulePrintStatus } from "./PrintStatusProvider";

export function useContractPrint(
  contracts: Contract[], pageSelection: ContractPageSelection = CONTRACT_PAGES, forceLegacyDraft = false
) {
  const { user, can } = useAuth();
  const { registry: drafts } = useDrafts();
  const { registry: ministers } = useMinisters();
  const { data: grid, error: salaryError, fetchStatus } = useSalaryGrid();
  const schedulePrintStatus = useSchedulePrintStatus();
  const salaryGrid = salaryGridForDocuments(contracts, grid, Boolean(salaryError) || fetchStatus === "paused", forceLegacyDraft);
  const documentsReady = Boolean(salaryGrid) && contracts.every(contract => findContractMinister(contract, ministers) &&
    resolveContractDraft(contract, drafts, salaryGrid, forceLegacyDraft));

  const recordPrint = useCallback(() => {
    if (!documentsReady || !user?.workspaceId || !contracts.length || !pageSelection.length) return;
    const partial = pageSelection.length !== CONTRACT_PAGES.length;
    if (can("contracts.change_status")) {
      schedulePrintStatus({
        workspaceId: user.workspaceId,
        contractIds: contracts.map(contract => contract.id),
        status: partial ? "impression_partiel" : "imprime"
      }, { pageSelection, forceLegacyDraft });
    }
    appendPrintHistory(user.id, user.workspaceId, contracts, { partial });
  }, [documentsReady, user, contracts, pageSelection, forceLegacyDraft, can, schedulePrintStatus]);

  return { documentsReady, recordPrint };
}
