import type { Contract, Gender, UpdateContractInput, UpsertApplicantInput } from "../../data/types";
import { assertContractDuration } from "../../lib/contractDuration";
import { getContractFiscalYear } from "../../lib/contractFiscalYear";
import { formatFirstName, formatLastName, parseMoney } from "../../lib/format";
import { formatNifInput } from "../../lib/nifInput";
import { numberToFrenchWords } from "../../lib/numberToFrenchWords";
import type { ContractFormSchema } from "./contractSchema";
import { getStoredFiscalYear } from "../settings/settingsApi";
import { lookupNif } from "./contractsApi";

export function existingContractValues(contract: Contract): ContractFormSchema {
  return {
    nif: formatNifInput(contract.nif || contract.applicantId || ""),
    firstName: contract.firstName, lastName: contract.lastName, gender: contract.gender,
    ninu: contract.ninu ?? "", address: contract.address, position: contract.position,
    assignment: contract.assignment, salaryNumber: String(contract.salaryNumber),
    salaryText: numberToFrenchWords(contract.salaryNumber), durationMonths: contract.durationMonths,
    dossierId: contract.dossierId ?? "", documentAlerts: contract.documentAlerts ?? [],
    identifierAlerts: contract.identifierAlerts ?? []
  };
}

// Send only edited fields. The original version guards against another writer
// changing this contract between the NIF lookup and explicit confirmation.
export async function existingContractUpdate(contract: Contract, values: ContractFormSchema, phoneChange?: string) {
  const changes: Partial<UpdateContractInput> & { applicant?: UpsertApplicantInput } = {};
  const original = existingContractValues(contract);
  const year = getContractFiscalYear(contract);
  if (year !== getStoredFiscalYear()) throw new Error(`Revenez à l’exercice ${year} pour enregistrer ce contrat.`);
  assertContractDuration(values.durationMonths);
  if (values.nif !== original.nif) {
    const matches = await lookupNif(values.nif, contract.workspaceId);
    if (matches.contracts.some(item => item.annee_fiscale === year && item.id_contrat !== contract.id)) {
      throw new Error(`Un contrat existe déjà pour ce NIF en ${year}.`);
    }
  }
  const salary = parseMoney(values.salaryNumber);
  if (salary !== contract.salaryNumber) {
    changes.salaryNumber = salary;
    changes.salaryText = numberToFrenchWords(salary);
  }
  if (values.durationMonths !== contract.durationMonths) changes.durationMonths = values.durationMonths;
  if (values.position !== contract.position) changes.position = values.position.trim();
  if (values.assignment !== contract.assignment) changes.assignment = values.assignment.trim();
  if (values.dossierId !== undefined && values.dossierId !== original.dossierId) changes.dossierId = values.dossierId || null;
  if (values.documentAlerts && JSON.stringify(values.documentAlerts) !== JSON.stringify(original.documentAlerts)) {
    changes.documentAlerts = values.documentAlerts;
  }
  if (values.identifierAlerts && JSON.stringify(values.identifierAlerts) !== JSON.stringify(original.identifierAlerts)) {
    changes.identifierAlerts = values.identifierAlerts;
  }
  const identity = ["nif", "ninu", "firstName", "lastName", "gender", "address"] as const;
  if (phoneChange !== undefined || identity.some(field => values[field] !== original[field])) {
    changes.applicant = {
      workspaceId: contract.workspaceId, id: contract.applicantId || contract.nif || undefined,
      firstName: formatFirstName(values.firstName), lastName: formatLastName(values.lastName),
      gender: values.gender as Gender, address: values.address.trim(), nif: values.nif, ninu: values.ninu || null,
      ...(phoneChange !== undefined ? { phone: phoneChange.trim() || null } : {})
    };
  }
  if (!Object.keys(changes).length) return null;
  return { ...changes, id: contract.id, workspaceId: contract.workspaceId, expected: contract };
}
