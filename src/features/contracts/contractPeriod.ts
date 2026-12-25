import type { Contract } from "../../data/types";
import { getContractStartDate, getFiscalYearEndYear } from "../../lib/contractDateFilters";
import { getStoredContractStartDate } from "../settings/settingsApi";

export type ContractPeriodInput = Pick<Contract, "workspaceId" | "durationMonths" | "annee_fiscale"> & Partial<Pick<Contract, "createdAt" | "updatedAt">>;

const referenceDate = new Intl.DateTimeFormat("fr-FR", { year: "numeric", month: "long", day: "2-digit" });

/** The contract and the HIC spreadsheet use the same long French dates. */
export function formatReferenceDate(value: Date) {
  const parts = referenceDate.formatToParts(value);
  const day = parts.find(part => part.type === "day")?.value ?? "";
  const month = parts.find(part => part.type === "month")?.value ?? "";
  const year = parts.find(part => part.type === "year")?.value ?? "";
  return `${day} ${month.charAt(0).toUpperCase()}${month.slice(1)} ${year}`.trim();
}

/** Shared by documents, exports and mandate alerts, including configured start days. */
export function getContractPeriod(contract: ContractPeriodInput) {
  const dated = { ...contract, createdAt: contract.createdAt ?? "", updatedAt: contract.updatedAt ?? "" };
  const endYear = getFiscalYearEndYear(dated);
  const configured = getStoredContractStartDate(contract.workspaceId, contract.durationMonths ?? 12);
  const startDate = configured
    ? new Date(configured.getMonth() >= 9 ? endYear - 1 : endYear, configured.getMonth(), configured.getDate())
    : getContractStartDate(dated);
  return { startDate, endDate: new Date(endYear, 8, 30) };
}
