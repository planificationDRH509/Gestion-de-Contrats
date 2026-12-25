import type { Contract } from "../../data/types";
import { normalizeTitle, salaryTitleGrade, type SalaryGridEntry } from "../salary-grid/salaryGrid";

const frenchOrder = (a: string, b: string) => a.localeCompare(b, "fr");
const familyKey = (title: string) => normalizeTitle(title).replace(/\s+[1-4]$/, "");

export function contractPositionFilters(grid: SalaryGridEntry[]) {
  const names = new Map<string, string>();
  const types = new Set<string>();
  const searchTerms = new Map<string, string[]>();
  const byTitle = new Map<string, { name: string; type: string; salaries: number[] }[]>();

  for (const entry of grid) {
    if (!entry.active) continue;
    const key = familyKey(entry.masculine);
    if (!key) continue;
    const name = names.get(key) ?? salaryTitleGrade(entry.masculine)?.base ?? entry.masculine.trim();
    names.set(key, name);
    const type = entry.category.trim();
    if (type) types.add(type);
    const titles = [entry.masculine, entry.feminine, ...entry.aliases];
    const terms = searchTerms.get(name) ?? [name];
    terms.push(...titles, salaryTitleGrade(entry.feminine)?.base ?? "");
    searchTerms.set(name, terms);
    for (const title of new Set(titles.map(familyKey))) {
      if (!title) continue;
      const matches = byTitle.get(title) ?? [];
      matches.push({ name, type, salaries: entry.salaries });
      byTitle.set(title, matches);
    }
  }

  return {
    positions: [...names.values()].sort(frenchOrder),
    personnelTypes: [...types].sort(frenchOrder),
    searchText: (name: string) => searchTerms.get(name)?.join(" ") ?? name,
    // Previous sessions may contain several levels, feminine forms or aliases of the same job.
    groupSelection: (values: string[]) => [...new Set(values.map(value => {
      const key = familyKey(value);
      return names.get(key) ?? byTitle.get(key)?.[0].name ?? value;
    }))],
    matcher(positions: string[], personnelTypes: string[]) {
      const selected = new Set(positions);
      const categories = new Set(personnelTypes);
      if (!selected.size && !categories.size) return;
      return ({ position, salaryNumber }: Pick<Contract, "position" | "salaryNumber">) => {
        const rows = byTitle.get(familyKey(position));
        if (!rows) return false;
        if (!categories.size) return rows.some(row => selected.has(row.name));
        // Some titles belong to multiple personnel types. Prefer a matching salary when available.
        const priced = rows.filter(row => row.salaries.some(amount => Math.round(amount * 100) === Math.round(salaryNumber * 100)));
        return (priced.length ? priced : rows).some(row =>
          categories.has(row.type) && (!selected.size || selected.has(row.name))
        );
      };
    }
  };
}
