import type { Contract, CreateContractInput } from "./types";
import { getContractFiscalYear } from "../lib/contractDateFilters";
import { getStoredFiscalYear } from "../features/settings/settingsApi";

export const identityDigits = (value?: string | null) => (value ?? "").replace(/\D/g, "");

export class FiscalYearDuplicateError extends Error {
  constructor(readonly duplicate: Contract, input: CreateContractInput, fiscalYear: string, operation: "création" | "restauration" = "création") {
    super(`Un contrat existe déjà pour le NIF ${input.nif || input.applicantId} (${[duplicate.firstName, duplicate.lastName].filter(Boolean).join(" ")}) dans l’année fiscale ${fiscalYear}. La ${operation} est bloquée (contrat ${duplicate.id}).`);
    this.name = "FiscalYearDuplicateError";
  }
}

export function assertNoFiscalYearDuplicate(input: CreateContractInput, contracts: Contract[], operation: "création" | "restauration" = "création") {
  const nif = identityDigits(input.nif || input.applicantId);
  if (!nif) return;
  const fiscalYear = input.annee_fiscale || getStoredFiscalYear();
  const duplicate = contracts.find((contract) => contract.workspaceId === input.workspaceId &&
    contract.id !== input.id && !contract.deletedAt &&
    identityDigits(contract.nif || contract.applicantId) === nif &&
    getContractFiscalYear(contract) === fiscalYear);
  if (duplicate) throw new FiscalYearDuplicateError(duplicate, input, fiscalYear, operation);
}
