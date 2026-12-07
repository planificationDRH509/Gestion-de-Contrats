import { inferImportMapping, normalizeNif } from "../contracts/contractImport";

export const restrictionFields = [
  { id: "nif", label: "NIF" },
  { id: "lastName", label: "Nom" },
  { id: "firstName", label: "Prénom" },
  { id: "category", label: "Catégorie" }
] as const;

export type RestrictionField = typeof restrictionFields[number]["id"];
export type RestrictionEntry = Record<RestrictionField, string>;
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
    if (!entry.category) return "Catégorie manquante.";
    const key = restrictionKey(entry);
    if (seen.has(key)) return "Doublon ignoré";
    seen.add(key);
    additions.push(entry);
    return "";
  });
  return { additions, issues, invalid: issues.some(issue => issue !== "" && issue !== "Doublon ignoré") };
}

export function inferRestrictionColumns(headers: string[]): RestrictionColumn[] {
  const inferred = inferImportMapping(headers);
  return headers.map((header, index) => {
    const label = header.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();
    if (["categorie", "category", "motif", "type de restriction", "categorie de restriction"].includes(label)) return "category";
    const field = inferred[index];
    return field === "nif" || field === "lastName" || field === "firstName" ? field : "ignore";
  });
}

export function mapRestrictionRows(rows: string[][], columns: RestrictionColumn[]): RestrictionEntry[] {
  const indexes = restrictionFields.map(field => columns.indexOf(field.id));
  return rows.map(row => {
    const [nif, lastName, firstName, category] = indexes.map(index => row[index]?.trim() ?? "");
    return { nif: normalizeNif(nif) ?? nif, lastName, firstName, category };
  });
}
