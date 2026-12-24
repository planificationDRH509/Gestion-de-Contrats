import type { Contract } from "./types";

// Older clients may still have this value in their cache or pending writes.
export const legacyPartialStatus = "impression_partiel";
export const printedStatuses = ["imprime", legacyPartialStatus];

export function normalizePrintStatus<T>(value: T) {
  return value === legacyPartialStatus ? "imprime" as const : value;
}

const printedFields = [
  "firstName", "lastName", "gender", "nif", "ninu", "address",
  "position", "assignment", "salaryNumber", "durationMonths", "annee_fiscale", "createdAt"
] as const;

export function needsPrintCorrection(previous: Contract, patch: Partial<Contract>) {
  return previous.status === "imprime" && printedFields.some(field =>
    patch[field] !== undefined && (patch[field] ?? "") !== (previous[field] ?? "")
  );
}
