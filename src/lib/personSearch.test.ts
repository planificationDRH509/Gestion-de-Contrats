import { describe, expect, it, vi } from "vitest";
import { createPersonSearch, matchesContractSearch, matchesPersonSearch } from "./personSearch";

const person = {
  firstName: "Élodie",
  lastName: "Saint-Fleur",
  nif: "123-456-789-0",
  ninu: "9876543210",
  phone: "+509 37 12 3456"
};

describe("person search", () => {
  it("matches first name, last name and a full name without requiring accents", () => {
    expect(matchesPersonSearch(person, "elodie")).toBe(true);
    expect(matchesPersonSearch(person, "saint fleur")).toBe(true);
    expect(matchesPersonSearch(person, "Elodie Saint")).toBe(true);
  });

  it("matches NIF and NINU with or without separators", () => {
    expect(matchesPersonSearch(person, "1234567890")).toBe(true);
    expect(matchesPersonSearch(person, "123-456")).toBe(true);
    expect(matchesPersonSearch(person, "987 654 3210")).toBe(true);
  });

  it("matches an optional phone number with or without separators", () => {
    expect(matchesPersonSearch(person, "37123456")).toBe(true);
    expect(matchesPersonSearch(person, "+509 37 12")).toBe(true);
  });

  it("keeps the same matches and order across text, identifier and mixed searches", () => {
    const rows = [
      person,
      { firstName: "Élodie", lastName: "Fleur", nif: "12", ninu: "34", phone: null },
      { firstName: "Jean 7", lastName: "O’Neill", nif: "8", ninu: null },
      { ...person, nif: "987-654-321-0" }
    ];
    const search = createPersonSearch(rows, row => row);
    for (const query of ["", "   ", "…", "fleur élodie", "O'Neill", "1234", "78", "987 654",
      "Élodie 456", "123-456-789-0", "+509 37 12", "7", "elo", "absent"]) {
      expect(search(query)).toEqual(rows.filter(row => matchesPersonSearch(row, query)));
    }
  });

  it("prepares each search mode on demand and uses fresh values for a new list", () => {
    const read = vi.fn((row: typeof person) => row);
    const search = createPersonSearch([person], read);
    search("");
    expect(read).not.toHaveBeenCalled();
    for (const query of ["e", "el", "elo", ""]) search(query);
    expect(read).toHaveBeenCalledTimes(1);
    for (const query of ["37", "371", "elodie", "3712"]) search(query);
    expect(read).toHaveBeenCalledTimes(2);
    const updated = { ...person, phone: "2222" };
    const refresh = createPersonSearch([updated], read);
    expect(refresh("3712")).toEqual([]);
    expect(refresh("2222")[0]).toBe(updated);
  });

  it("keeps contract-specific fields searchable", () => {
    expect(matchesContractSearch({ ...person, position: "Technicien", assignment: "Nord" }, "technicien")).toBe(true);
  });

  it("searches the contract fiscal year", () => {
    expect(matchesContractSearch({ ...person, position: "Technicien", assignment: "Nord", annee_fiscale: "2024-2025" }, "2024-2025")).toBe(true);
  });
});
