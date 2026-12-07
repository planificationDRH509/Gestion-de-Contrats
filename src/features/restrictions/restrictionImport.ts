import { inferImportMapping, normalizeNif } from "../contracts/contractImport";

export const restrictionImportFields = [
  { id: "nif", label: "NIF" },
  { id: "lastName", label: "Nom" },
  { id: "firstName", label: "Prénom" }
] as const;

export type RestrictionField = typeof restrictionImportFields[number]["id"];
export type RestrictionEntry = Record<RestrictionField | "category", string>;
export type RestrictionColumn = RestrictionField | "ignore";

export function restrictionKey(row: RestrictionEntry) {
  return row.nif + "|" + row.category.trim().normalize("NFC").toLowerCase();
}

export function reviewRestrictions(rows: RestrictionEntry[], existing: RestrictionEntry[]) {
  const seen = new Set(existing.map(restrictionKey));
  const additions: RestrictionEntry[] = [];
  const issues = rows.map(row => {
    const nif = normalizeNif(row.nif);
    if (!nif) return "NIF invalide (10 chiffres requis).";
    const entry = { nif, lastName: row.lastName.trim(), firstName: row.firstName.trim(), category: row.category.trim().normalize("NFC") };
    if (!entry.lastName) return "Nom manquant.";
    if (!entry.firstName) return "Prénom manquant.";
    if (!entry.category) return "";
    const key = restrictionKey(entry);
    if (seen.has(key)) return "Doublon ignoré";
    seen.add(key);
    additions.push(entry);
    return "";
  });
  return { additions, issues, invalid: issues.some(issue => issue !== "" && issue !== "Doublon ignoré") };
}

export function inferRestrictionColumns(headers: string[]): RestrictionColumn[] {
  return inferImportMapping(headers).map(field =>
    field === "nif" || field === "lastName" || field === "firstName" ? field : "ignore"
  );
}

export function mapRestrictionRows(rows: string[][], columns: RestrictionColumn[], category: string): RestrictionEntry[] {
  const indexes = restrictionImportFields.map(field => columns.indexOf(field.id));
  return rows.map(row => {
    const [nif, lastName, firstName] = indexes.map(index => row[index]?.trim() ?? "");
    return { nif: normalizeNif(nif) ?? nif, lastName, firstName, category };
  });
}

export type RestrictionPatch = { before: RestrictionEntry; after: RestrictionEntry | null };

export function sameRestriction(a: RestrictionEntry | undefined, b: RestrictionEntry) {
  return a?.nif === b.nif && a.lastName === b.lastName && a.firstName === b.firstName && a.category === b.category;
}

export function restrictionPatchError(existing: Map<string, RestrictionEntry>, patches: RestrictionPatch[]) {
  const originals = new Set(patches.map(({ before }) => restrictionKey(before)));
  const destinations = new Set<string>();
  for (const { before, after } of patches) {
    if (!sameRestriction(existing.get(restrictionKey(before)), before)) return "La sélection a été modifiée. Vérifiez les lignes puis réessayez.";
    if (!after) continue;
    const key = restrictionKey(after);
    if (destinations.has(key) || (existing.has(key) && !originals.has(key))) return `Le NIF ${after.nif} possède déjà cette catégorie.`;
    destinations.add(key);
  }
  return "";
}
