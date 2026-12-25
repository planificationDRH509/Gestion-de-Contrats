import { describe, expect, it } from "vitest";
import grid from "../salary-grid/salaryGridSeed.json";
import { contractPositionFilters } from "./contractPositionFilters";

const filters = contractPositionFilters(grid);
const job = (position: string, salaryNumber = 35000) => ({ position, salaryNumber });

describe("contract position and personnel filters", () => {
  it("groups all levels and genders under one label, including aliases and old saved filters", () => {
    expect(filters.positions.filter(name => /entretien|ménagère/i.test(name))).toEqual(["Agent d’entretien"]);
    const selected = filters.groupSelection(["Agente d'entretien II", "Agent d’entretien 1", "Ménagère 1"]);
    expect(selected).toEqual(["Agent d’entretien"]);
    const matches = filters.matcher(selected, [])!;
    for (const title of ["Agent d'entretien I", "Agente d’entretien 2", "AGENTE D’ENTRETIEN", "Ménagère (1)"]) {
      expect(matches(job(title))).toBe(true);
    }
    expect(matches(job("Agent de Sécurité II"))).toBe(false);
  });

  it("keeps Senior separate from Junior even with abbreviations, multiple jobs and Roman numerals", () => {
    expect(filters.positions.filter(name => name.startsWith("Professionnel"))).toEqual(["Professionnel Junior", "Professionnel Senior"]);
    const matches = filters.matcher(["Professionnel Senior", "Analyste Programmeur Senior"], [])!;
    expect(matches(job("Professionnelle Senior III"))).toBe(true);
    expect(matches(job("Professionnel Senior 2"))).toBe(true);
    expect(matches(job("Analyste Programmeuse S.1"))).toBe(true);
    expect(matches(job("Professionnel Junior 3"))).toBe(false);
    expect(matches(job("Analyste Programmeur J.1"))).toBe(false);
  });

  it("matches whole personnel types, intersects them with jobs and disambiguates shared titles by salary", () => {
    const types = ["Personnel de soutien", "Personnel médical"];
    const matches = filters.matcher([], types)!;
    expect(matches(job("Messagère II"))).toBe(true);
    expect(matches(job("Infirmier de ligne"))).toBe(true);
    expect(matches(job("Conseillère"))).toBe(false);
    expect(matches(job("Titre inconnu"))).toBe(false);
    const both = filters.matcher(["Messager", "Conseiller"], types)!;
    expect(both(job("Messager"))).toBe(true);
    expect(both(job("Infirmière de ligne"))).toBe(false);
    expect(both(job("Conseiller", 86400))).toBe(false);
    const decision = filters.matcher([], ["Personnel de décision"])!;
    expect(decision(job("Conseillère", 86400))).toBe(true);
    expect(decision(job("Conseiller", 71000))).toBe(false);
    expect(filters.matcher([], [])).toBeUndefined();
  });
});
