import { describe, expect, it } from "vitest";
import type { Contract } from "../../data/types";
import type { SalaryGridEntry } from "../salary-grid/salaryGrid";
import { alertReasons, contractExtraMatcher, emptyExtraFilters, invertContractMatches, type ExtraFilters } from "./contractFilterCriteria";

const refs = {
  withFiles: new Set(["linked"]),
  restrictions: new Map([["123-456-789-0", ["Transfert", "Déjà nommé"]]]),
  grid: [{ id: "nurse", category: "Santé", jobType: "Technique", version: 1, notes: "", source: "", sourceRows: [],
    active: true, masculine: "Infirmier", feminine: "Infirmière", aliases: [], salaries: [35000, 40000] }] satisfies SalaryGridEntry[]
};
function matches(patch: Partial<ExtraFilters>, contract: Partial<Contract>) {
  return contractExtraMatcher({ ...emptyExtraFilters, ...patch }, refs)({
    id: "id", position: "Infirmière", assignment: "Direction", salaryNumber: 35000, ...contract
  } as Contract);
}

describe("contract filter criteria", () => {
  it("inverts the combined result and keeps the order of the selected fiscal year", () => {
    const year = [{ id: "pinned" }, { id: "both" }, { id: "only-salary" }, { id: "only-gender" }];
    expect(invertContractMatches(year, [{ id: "both" }])).toEqual([year[0], year[2], year[3]]);
    expect(invertContractMatches(year, [])).toEqual(year);
    expect(invertContractMatches(year, year)).toEqual([]);
  });

  it("keeps the selected gender as a positive filter", () => {
    expect(matches({ gender: "Femme" }, { gender: "Femme" })).toBe(true);
    expect(matches({ gender: "Femme" }, { gender: "Homme" })).toBe(false);
  });

  it("matches attachment presence before pagination without treating unknown data as missing files", () => {
    expect(matches({ files: "with" }, { id: "linked" })).toBe(true);
    expect(matches({ files: "without" }, { id: "linked" })).toBe(false);
    expect(matches({ files: "without" }, { id: "other" })).toBe(true);
    expect(matches({ files: "with", gender: "Homme" }, { id: "linked", gender: "Femme" })).toBe(false);
    const missing = contractExtraMatcher({ ...emptyExtraFilters, files: "without" }, { ...refs, withFiles: undefined });
    expect(missing({ id: "other" } as Contract)).toBe(false);
  });

  it("matches a document and its own reason, including identifier alerts", () => {
    const record: Partial<Contract> = {
      documentAlerts: [{ document: "Diplôme", status: "missing" }, { document: "CV", status: "illegible" }],
      identifierAlerts: ["nif_invalid"]
    };
    expect(matches({ alerts: "with", documents: ["CV"], reasons: ["missing"] }, record)).toBe(false);
    expect(matches({ alerts: "with", documents: ["CV"], reasons: ["illegible"] }, record)).toBe(true);
    expect(matches({ alerts: "with", documents: ["CV"] }, { identifierAlerts: ["nif_invalid"] })).toBe(false);
    expect(matches({ alerts: "with", documents: ["Matricule fiscal"], reasons: ["nif_invalid"] }, record)).toBe(true);
    expect(alertReasons(["Carte d’identification nationale"])).toEqual(["missing", "illegible", "ninu_invalid", "ninu_name_mismatch"]);
    expect(matches({ alerts: "without" }, { identifierAlerts: ["ninu_name_mismatch"] })).toBe(false);
    expect(matches({ alerts: "without" }, {})).toBe(true);
  });

  it("recognizes every category of a normalized NIF and handles the applicant fallback", () => {
    const record = { nif: " ", applicantId: "1234567890" };
    expect(matches({ restrictions: "with", categories: ["DÉJÀ NOMMÉ"] }, record)).toBe(true);
    expect(matches({ restrictions: "with", categories: ["Autre", "Transfert"] }, record)).toBe(true);
    expect(matches({ restrictions: "with", categories: ["Autre"] }, record)).toBe(false);
    expect(matches({ restrictions: "without" }, record)).toBe(false);
    expect(matches({ restrictions: "without" }, { nif: "123 456 789 1" })).toBe(true);
  });

  it("searches only the comment, ignoring accents, case and line breaks", () => {
    expect(matches({ comment: " a VERIFIER " }, { commentaire: "Pièce à\n vérifier demain" })).toBe(true);
    expect(matches({ comment: "Direction" }, { commentaire: null })).toBe(false);
  });

  it("uses inclusive cents, accepts both formats and rejects invalid ranges", () => {
    expect(matches({ minimum: "35 000,00", maximum: "35,000.00" }, {})).toBe(true);
    expect(matches({ maximum: "34 999,99" }, {})).toBe(false);
    expect(matches({ minimum: "35000,01" }, {})).toBe(false);
    expect(matches({ salaryMode: "exact", minimum: "35 000,50" }, { salaryNumber: 35000.5 })).toBe(true);
    expect(matches({ salaryMode: "exact", minimum: "35 000,50" }, {})).toBe(false);
    expect(matches({ minimum: "35000junk" }, {})).toBe(false);
    expect(matches({ minimum: "40000", maximum: "30000" }, {})).toBe(false);
  });

  it("uses the grid for the actual position and cannot classify salaries without it", () => {
    expect(matches({ salaryMode: "outside" }, {})).toBe(false);
    expect(matches({ salaryMode: "outside" }, { salaryNumber: 38000 })).toBe(true);
    const filter = contractExtraMatcher({ ...emptyExtraFilters, salaryMode: "outside" }, { ...refs, grid: undefined });
    expect(filter({ position: "Infirmier", salaryNumber: 38000 } as Contract)).toBe(false);
  });
});
