import { describe, expect, it } from "vitest";
import grid from "../salary-grid/salaryGridSeed.json";
import {
  buildPositionSalaryItems,
  findFeaturedPositionSalaryItem,
  otherSalaryChoices,
} from "./positionSalarySuggestions";

describe("position salary suggestions", () => {
  const positions = [
    {
      id: "position_1",
      label: "Médecin",
      salaries: [45_000, 60_000, 45_000],
      order: 0,
    },
  ];

  it("creates a distinct selectable post entry for every unique salary", () => {
    const items = buildPositionSalaryItems(positions);

    expect(items).toHaveLength(2);
    expect(items.map((item) => item.label)).toEqual(["Médecin", "Médecin"]);
    expect(items.map((item) => item.salaryNumber)).toEqual([45_000, 60_000]);
    expect(items[0].sublabel).toContain("HTG");
    expect(items[1].sublabel).toContain("HTG");
  });

  it("restores the exact last salary variant instead of a default salary", () => {
    const items = buildPositionSalaryItems(positions);

    expect(findFeaturedPositionSalaryItem(items, "Médecin", "60000")?.salaryNumber).toBe(60_000);
  });

  it("offers the other levels of the same job using the exact grid amounts", () => {
    const choices = otherSalaryChoices(grid, "Opératrice informatique II", "Femme", 35100);
    expect(choices.map(item => [item.label, item.salaryNumber])).toEqual([
      ["Opératrice informatique 1", 36500],
      ["Opératrice informatique 3", 28700],
      ["Opératrice informatique 4", 27400],
    ]);
    expect(otherSalaryChoices(grid, "Opérateur informatique", "Femme", 35100)).toEqual(choices);
  });

  it("keeps unnumbered titles, and excludes unrelated and inactive levels", () => {
    expect(otherSalaryChoices(grid, "Ingénieure", "Femme", 75000))
      .toMatchObject([{ label: "Ingénieure", salaryNumber: 86400 }]);
    const levels = grid.filter(item => item.masculine.startsWith("Opérateur informatique "));
    const entries = [
      levels[0],
      { ...levels[1], active: false },
      { ...levels[2], category: "Autre" },
      { ...levels[3], jobType: "Universitaire" },
    ];
    expect(otherSalaryChoices(entries, levels[0].masculine, "Homme", 36500)).toEqual([]);
    expect(otherSalaryChoices(grid, "Titre libre", "Femme", 36500)).toEqual([]);
  });
});
