import { readComments } from "../../lib/comments";
import type { Contract, Gender } from "../../data/types";
import { alertDocuments } from "./contractAlertDocuments";
import { contractAlertCount, documentAlertLabels, identifierAlertLabels } from "../../lib/contractDocumentAlerts";
import { approvedSalaries, salaryOutsideGrid, type SalaryGridEntry } from "../salary-grid/salaryGrid";
import type { CardSpelling } from "../spelling/localSpelling";
import { normalizeNif, parseImportMoney } from "./contractImport";

type Presence = "" | "with" | "without";
export type ExtraFilters = {
  gender: Gender | "";
  comment: string;
  anomaly: "" | "any" | "salary" | "spelling" | "without";
  alerts: Presence;
  documents: string[];
  reasons: string[];
  restrictions: Presence;
  categories: string[];
  salaryMode: "range" | "exact" | "outside";
  minimum: string;
  maximum: string;
};

export const emptyExtraFilters: ExtraFilters = {
  gender: "", comment: "", anomaly: "", alerts: "", documents: [], reasons: [], restrictions: "", categories: [],
  salaryMode: "range", minimum: "", maximum: ""
};

export const reasonLabels: Record<string, string> = { ...documentAlertLabels, ...identifierAlertLabels };
export function alertReasons(documents: string[]) {
  return [
    ...Object.keys(documentAlertLabels),
    ...alertDocuments.filter(doc => !documents.length || documents.includes(doc.name)).flatMap(doc => doc.identifiers ?? [])
  ];
}

export function categoryKey(value: string) {
  return value.trim().normalize("NFC").toLowerCase();
}

function fold(value: string) {
  return value.trim().normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ");
}

function cents(text: string) {
  if (!text.trim()) return undefined;
  const amount = parseImportMoney(text);
  return amount === null || amount < 0 ? NaN : Math.round(amount * 100);
}

export function salaryBounds({ salaryMode, minimum, maximum }: ExtraFilters) {
  const min = salaryMode === "outside" ? undefined : cents(minimum);
  const max = salaryMode === "range" ? cents(maximum) : min;
  const reversed = min !== undefined && max !== undefined && min > max;
  return { min, max, invalidMin: Number.isNaN(min) || reversed, invalidMax: Number.isNaN(max) || reversed };
}

type References = {
  restrictions: Map<string, string[]>;
  grid?: SalaryGridEntry[];
  spelling: CardSpelling;
};

export function contractExtraMatcher(filters: ExtraFilters, refs: References) {
  const { gender, alerts, documents, reasons, restrictions, salaryMode, anomaly } = filters;
  const comment = fold(filters.comment);
  const categories = new Set(filters.categories.map(categoryKey));
  const { min, max, invalidMin, invalidMax } = salaryBounds(filters);
  const requireOutsideGrid = salaryMode === "outside" || anomaly === "salary";
  const checkBoth = anomaly === "any" || anomaly === "without";
  if (invalidMin || invalidMax || (requireOutsideGrid && !refs.grid)) return () => false;
  const salaries = new Map<string, number[]>();
  const identifiers = new Set(alertReasons(documents).filter(code => !reasons.length || reasons.includes(code)));

  return (contract: Contract) => {
    if (gender && contract.gender !== gender) return false;
    if (comment && !readComments(contract.commentaire).some(entry => fold(entry.text).includes(comment))) return false;
    if (alerts === "without" && contractAlertCount(contract)) return false;
    if (alerts === "with" &&
      !contract.documentAlerts?.some(alert => (!documents.length || documents.includes(alert.document))
        && (!reasons.length || reasons.includes(alert.status))) &&
      !contract.identifierAlerts?.some(code => identifiers.has(code))) return false;
    if (restrictions) {
      const nif = normalizeNif(contract.nif?.trim() || contract.applicantId?.trim() || "");
      const matches = refs.restrictions.get(nif ?? "");
      if (restrictions === "without" ? matches?.length : !matches?.length) return false;
      if (restrictions === "with" && categories.size && !matches?.some(value => categories.has(categoryKey(value)))) return false;
    }
    if (min !== undefined || max !== undefined) {
      const salary = Math.round(contract.salaryNumber * 100);
      if (!Number.isFinite(salary) || (min !== undefined && salary < min) || (max !== undefined && salary > max)) return false;
    }
    if ((requireOutsideGrid || checkBoth) && refs.grid) {
      const { position, salaryNumber } = contract;
      let approved = salaries.get(position);
      if (!approved) {
        approved = approvedSalaries(refs.grid, position);
        salaries.set(position, approved);
      }
      const outside = salaryOutsideGrid(refs.grid, position, salaryNumber, approved);
      if (requireOutsideGrid && !outside) return false;
      if (checkBoth && outside) return anomaly === "any";
    }
    if (anomaly === "spelling" || checkBoth) {
      const misspelled = Boolean(refs.spelling("position", contract.position) || refs.spelling("assignment", contract.assignment));
      return anomaly === "without" ? !misspelled : misspelled;
    }
    return true;
  };
}

// Subtract the complete match set once, preserving the fiscal year's sort and pin order.
export function invertContractMatches<T extends Pick<Contract, "id">>(year: T[], matches: T[]) {
  const matchedIds = new Set(matches.map(contract => contract.id));
  return year.filter(contract => !matchedIds.has(contract.id));
}
