import type { Contract } from "../../data/types";
import { getFiscalYearForDate, parseFiscalYear } from "../../lib/contractDateFilters";
import { CONTRACT_DRAFTS_2026 } from "../../lib/contractDrafts2026";
import { findContractDraft, LEGACY_DRAFT, type DraftRegistry } from "../../lib/drafts";
import { draftIdForPosition, type SalaryGridEntry } from "../salary-grid/salaryGrid";

type DraftContractFields = Pick<Contract, "draftId" | "annee_fiscale" | "createdAt" | "position" | "salaryNumber">;
const FIRST_FISCAL_YEAR_WITH_GRID_DRAFTS = 2026;

function contractDraftFiscalStart(contract: Pick<DraftContractFields, "annee_fiscale" | "createdAt">) {
  const fiscalYear = parseFiscalYear(contract.annee_fiscale);
  if (fiscalYear) return fiscalYear.startYear;
  const createdAt = new Date(contract.createdAt);
  return Number.isNaN(createdAt.getTime()) ? undefined : Number(getFiscalYearForDate(createdAt).slice(0, 4));
}

export function usesSalaryGridDraft(contract: Pick<DraftContractFields, "annee_fiscale" | "createdAt">) {
  return (contractDraftFiscalStart(contract) ?? 0) >= FIRST_FISCAL_YEAR_WITH_GRID_DRAFTS;
}

const emptyGrid: SalaryGridEntry[] = [];

export function salaryGridForDocuments(
  contracts: DraftContractFields[], grid: SalaryGridEntry[] | undefined, unavailable: boolean, forceLegacy: boolean
) {
  if (grid) return grid;
  // The legacy draft can still print its historical wording when the grid cannot be loaded.
  return unavailable && (forceLegacy || !contracts.some(usesSalaryGridDraft)) ? emptyGrid : undefined;
}

export function fiscalContractDraftId(
  fiscalStart: number,
  contract: Pick<DraftContractFields, "position" | "salaryNumber">,
  salaryGrid: SalaryGridEntry[]
) {
  return fiscalStart < FIRST_FISCAL_YEAR_WITH_GRID_DRAFTS
    ? LEGACY_DRAFT.id : draftIdForPosition(salaryGrid, contract.position ?? "", contract.salaryNumber);
}

export function resolveContractDraft(
  contract: DraftContractFields,
  registry: DraftRegistry | undefined,
  salaryGrid: SalaryGridEntry[] | undefined,
  forceLegacy = false
) {
  if (forceLegacy) return findContractDraft({ draftId: LEGACY_DRAFT.id }, registry);
  const fiscalStart = contractDraftFiscalStart(contract);
  if (fiscalStart === undefined) return findContractDraft(contract, registry);
  if (fiscalStart >= FIRST_FISCAL_YEAR_WITH_GRID_DRAFTS && !salaryGrid) return undefined;
  const id = fiscalContractDraftId(fiscalStart, contract, salaryGrid ?? []);
  return findContractDraft({ draftId: id }, registry) ?? CONTRACT_DRAFTS_2026.find(draft => draft.id === id);
}
