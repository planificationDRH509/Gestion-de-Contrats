import type { Contract, UpdateContractInput, UpsertApplicantInput } from "../../data/types";
import { CONTRACT_DURATION_ERROR } from "../../lib/contractDuration";
import { formatCurrency, formatFirstName, formatLastName, parseMoney } from "../../lib/format";
import { formatNifInput } from "../../lib/nifInput";
import { numberToFrenchWords } from "../../lib/numberToFrenchWords";
import { genderedTitle, type SalaryGridEntry } from "../salary-grid/salaryGrid";
import { contractFormSchema } from "./contractSchema";

export const labels = {
  firstName: "Prénom", lastName: "Nom", gender: "Sexe", nif: "NIF", ninu: "NINU",
  position: "Poste", assignment: "Affectation", durationMonths: "Durée en mois",
  salaryNumber: "Salaire", address: "Adresse", phone: "Téléphone"
};
export type Field = keyof typeof labels;
export type CardDraft = Partial<Record<Field, string>>;

export function initialValue(contract: Contract, field: Field, phone?: string) {
  if (field === "phone") return phone ?? "";
  return field === "salaryNumber" ? formatCurrency(contract.salaryNumber) : String(contract[field] ?? "");
}

export function readCardSalary(raw: string) {
  const text = raw.trim();
  // A comma followed by three digits groups thousands. One or two digits denote cents.
  const normalized = /^\d+(?:[ \u00a0\u202f]\d{3})*,\d{1,2}$/.test(text)
    ? text.replace(",", ".") : text;
  if (!/^(?:\d+|\d{1,3}(?:[ ,\u00a0\u202f]\d{3})+)(?:\.\d{1,2})?$/.test(normalized)) return NaN;
  const amount = parseMoney(normalized);
  return Number.isFinite(amount) && amount > 0 && amount < 1e12 ? amount : NaN;
}

export class CardFieldError extends Error {
  constructor(readonly field: Field, message: string) { super(message); }
}

export function cardApplicant({ workspaceId, applicantId, firstName, lastName, gender, address, nif, ninu }: Contract): UpsertApplicantInput {
  return { id: applicantId || nif || undefined, workspaceId, firstName, lastName, gender, address, nif, ninu };
}

export function prepareCardUpdate(contract: Contract, draft: Omit<CardDraft, "phone">, grid: SalaryGridEntry[], correctedPosition?: string) {
  const { id, workspaceId, gender } = contract;
  const patch: UpdateContractInput = { id, workspaceId };
  let applicant: UpsertApplicantInput | undefined;
  for (const field of Object.keys(draft) as (keyof typeof draft)[]) {
    let value = draft[field]!.trim();
    if ((field === "nif" || field === "ninu") && /^[\d\s-]+$/.test(value) && value.replace(/\D/g, "").length === 10) {
      value = field === "nif" ? formatNifInput(value) : value.replace(/\D/g, "");
    }
    const result = contractFormSchema.shape[field].safeParse(field === "durationMonths" ? Number(value) : value);
    if (field === "durationMonths" && (!/^\d+$/.test(value) || !result.success)) {
      throw new CardFieldError(field, CONTRACT_DURATION_ERROR);
    }
    if (!result.success) throw new CardFieldError(field, result.error.issues[0].message);
    if (field === "salaryNumber") {
      const amount = readCardSalary(value);
      if (!Number.isFinite(amount)) throw new CardFieldError(field, "Le salaire doit être un montant supérieur à zéro.");
      if (amount !== contract.salaryNumber) {
        patch.salaryNumber = amount;
        patch.salaryText = numberToFrenchWords(amount);
      }
    } else if (field === "durationMonths") {
      if (Number(value) !== contract.durationMonths) patch.durationMonths = Number(value);
    } else if (field === "assignment" || field === "position") {
      if (value !== contract[field]) patch[field] = value;
    } else {
      if (field === "firstName") value = formatFirstName(value);
      if (field === "lastName") value = formatLastName(value);
      if (value === (contract[field] ?? "")) continue;
      applicant ??= cardApplicant(contract);
      if (field === "gender") applicant.gender = value as Contract["gender"];
      else if (field === "ninu") applicant.ninu = value || null;
      else applicant[field] = value;
    }
  }
  // Keep an accepted spelling even when an older grid has the unaccented title.
  if ((patch.position !== undefined && patch.position !== correctedPosition) || (applicant && applicant.gender !== gender)) {
    const title = genderedTitle(grid, patch.position ?? contract.position, applicant?.gender ?? gender);
    if (title === contract.position) delete patch.position;
    else patch.position = title;
  }
  if (!applicant && Object.keys(patch).every(key => key === "id" || key === "workspaceId")) return null;
  return { ...patch, applicant, expected: contract };
}
