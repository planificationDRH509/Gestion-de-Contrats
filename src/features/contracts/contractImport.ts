import { createId } from "../../lib/uuid";
import { getContractFiscalYear } from "../../lib/contractDateFilters";
import type { Applicant, Contract, Gender } from "../../data/types";
import { numberToFrenchWords } from "../../lib/numberToFrenchWords";

export type ContractImportFieldId =
  | "ignore"
  | "nif"
  | "ninu"
  | "lastName"
  | "firstName"
  | "gender"
  | "address"
  | "phone"
  | "salaryNumber"
  | "salaryText"
  | "position"
  | "assignment"
  | "durationMonths"
  | "commentaire";

type DestinationFieldId = Exclude<ContractImportFieldId, "ignore">;

export type ContractImportMapping = ContractImportFieldId[];

export type ParsedContractImportTable = {
  headers: string[];
  rows: string[][];
  delimiter: string;
};

const IMPORT_PREFIXED_POSITION = /^(d['’]|de\s|du\s|de la\s|des\s)/i;


export type ContractImportDraft = {
  duplicateResolution?: ImportDuplicateResolution;
  sourceRowNumber?: number;
  contractId?: string;
  gender: Gender;
  firstName: string;
  lastName: string;
  nif: string;
  ninu: string | null;
  address: string;
  phone: string | null;
  position: string;
  assignment: string;
  salaryNumber: number;
  salaryText: string;
  durationMonths: number;
  commentaire: string | null;
};

export type ContractImportPreviewRow = {
  sourceRowNumber: number;
  values: ContractImportDraft | null;
  errors: string[];
  warnings: string[];
};

export type ContractImportEditableField =
  | "nif"
  | "ninu"
  | "lastName"
  | "firstName"
  | "gender"
  | "address"
  | "phone"
  | "salaryNumber"
  | "salaryText"
  | "position"
  | "assignment"
  | "durationMonths"
  | "commentaire";

export type ContractImportEditableRow = Record<ContractImportEditableField, string> & {
  duplicateResolution?: ImportDuplicateResolution;
  id: string;
  sourceRowNumber: number;
  excluded: boolean;
  contractId?: string;
  importedContractId?: string;
  importError?: string;
  clearedFields?: ContractImportEditableField[];
};

export type ImportDuplicateResolution = { contractId: string; action: "keep" | "replace" };

export function findImportDuplicate(row: { nif: string; contractId?: string }, contracts: Contract[], fiscalYear: string) {
  return contracts.find(contract => !contract.deletedAt && contract.id !== row.contractId &&
    normalizeNifKey(contract.nif || contract.applicantId || "") === normalizeNifKey(row.nif) &&
    getContractFiscalYear(contract) === fiscalYear);
}

/** Same first-match/excluded-ID semantics as findImportDuplicate, indexed once per table. */
export function indexImportDuplicates(contracts: Contract[], fiscalYear: string) {
  const byNif = new Map<string, Contract[]>();
  for (const contract of contracts) {
    if (contract.deletedAt || getContractFiscalYear(contract) !== fiscalYear) continue;
    const key = normalizeNifKey(contract.nif || contract.applicantId || "");
    const group = byNif.get(key);
    if (group) group.push(contract); else byNif.set(key, [contract]);
  }
  return (row: { nif: string; contractId?: string }) => byNif.get(normalizeNifKey(row.nif))?.find(contract => contract.id !== row.contractId);
}

export function importDraftFromContract(contract: Contract): ContractImportDraft {
  return {
    gender: contract.gender, firstName: contract.firstName, lastName: contract.lastName,
    nif: contract.nif || contract.applicantId || "", ninu: contract.ninu ?? null,
    address: contract.address, phone: null, position: contract.position, assignment: contract.assignment,
    salaryNumber: contract.salaryNumber, salaryText: contract.salaryText,
    durationMonths: contract.durationMonths, commentaire: contract.commentaire ?? null
  };
}

export type ContractImportValidatedEditableRow = {
  id: string;
  sourceRowNumber: number;
  excluded: boolean;
  skipped?: boolean;
  values: ContractImportDraft | null;
  errors: string[];
  errorFields: ContractImportEditableField[];
  warnings: string[];
};

export type ContractImportIdentityValue = {
  nif: string;
  ninu?: string | null;
};

export type ContractImportIdentityIssue = {
  errors: string[];
  warnings: string[];
};

type ExistingImportApplicant = Pick<
  Applicant,
  "id" | "nif" | "ninu" | "firstName" | "lastName" | "deletedAt"
>;

export const CONTRACT_IMPORT_FIELDS: { id: ContractImportFieldId; label: string }[] = [
  { id: "ignore", label: "Ignorer" },
  { id: "nif", label: "NIF" },
  { id: "ninu", label: "NINU" },
  { id: "lastName", label: "Nom" },
  { id: "firstName", label: "Prénom" },
  { id: "gender", label: "Sexe" },
  { id: "address", label: "Adresse (optionnelle)" },
  { id: "phone", label: "Téléphone (optionnel)" },
  { id: "salaryNumber", label: "Salaire" },
  { id: "salaryText", label: "Salaire en lettres" },
  { id: "position", label: "Poste" },
  { id: "assignment", label: "Affectation" },
  { id: "durationMonths", label: "Durée" },
  { id: "commentaire", label: "Commentaire" }
];

export const REQUIRED_IMPORT_FIELDS: DestinationFieldId[] = [
  "nif",
  "lastName",
  "firstName",
  "gender",
  "salaryNumber",
  "position",
  "assignment"
];

const FIELD_ALIASES: Record<DestinationFieldId, string[]> = {
  nif: ["nif", "numero nif", "numéro nif", "identifiant fiscal", "matricule fiscale", "nif employe"],
  ninu: ["ninu", "ni nu", "numero unique", "numéro unique", "numero ninu"],
  lastName: ["nom", "nom de famille", "nom complet", "lastname", "last name", "surname"],
  firstName: ["prenom", "prénom", "prenoms", "prénoms", "first name", "firstname", "given name"],
  gender: ["sexe", "genre", "gender", "sex", "civilite", "civilité"],
  address: ["adresse", "address", "domicile", "residence", "résidence", "adresse complète"],
  phone: ["telephone", "téléphone", "tel", "tél", "numero telephone", "numéro téléphone", "phone", "mobile"],
  salaryNumber: ["salaire", "salaire en chiffre", "salaire chiffre", "montant", "salary", "traitement", "salaire brut"],
  salaryText: ["salaire en lettre", "salaire en lettres", "salaire lettre", "salary text", "montant en lettres"],
  position: ["poste", "fonction", "titre", "emploi", "position", "poste occupe"],
  assignment: ["affectation", "lieu affectation", "lieu d affectation", "institution", "service", "site", "affectation principale"],
  durationMonths: ["duree", "durée", "duree contrat", "durée contrat", "mois", "duration", "duree en mois"],
  commentaire: ["commentaire", "commentaires", "observation", "observations", "note", "notes", "remarque"]
};

const FIELD_DETECTION_ORDER: DestinationFieldId[] = [
  "salaryText",
  "salaryNumber",
  "durationMonths",
  "assignment",
  "firstName",
  "lastName",
  "commentaire",
  "address",
  "phone",
  "position",
  "gender",
  "ninu",
  "nif"
];

const FIELD_LABELS = new Map(CONTRACT_IMPORT_FIELDS.map((field) => [field.id, field.label]));
// Keep a safety ceiling for malformed/accidental clipboard pastes while allowing
// normal operational imports to be handled in a single pass.
export const MAX_IMPORT_ROWS = 5_000;
export const DEFAULT_IMPORT_ADDRESS = "";

function normalizeHeader(value: string) {
  return value
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/['’]/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function countDelimiter(line: string, delimiter: string) {
  let count = 0;
  let inQuotes = false;
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    if (char === '"') {
      if (inQuotes && line[index + 1] === '"') {
        index += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (!inQuotes && char === delimiter) {
      count += 1;
    }
  }
  return count;
}

function detectDelimiter(text: string) {
  const firstLine = text.split(/\r?\n/, 1)[0] ?? "";
  const candidates = ["\t", ";", ","];
  return candidates.reduce((best, delimiter) =>
    countDelimiter(firstLine, delimiter) > countDelimiter(firstLine, best) ? delimiter : best
  );
}

function parseDelimitedRows(text: string, delimiter: string) {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;
  const normalized = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n");

  for (let index = 0; index < normalized.length; index += 1) {
    const char = normalized[index];
    if (char === '"') {
      if (inQuotes && normalized[index + 1] === '"') {
        cell += '"';
        index += 1;
      } else {
        inQuotes = !inQuotes;
      }
      continue;
    }
    if (!inQuotes && char === delimiter) {
      row.push(cell);
      cell = "";
      continue;
    }
    if (!inQuotes && char === "\n") {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
      continue;
    }
    cell += char;
  }

  row.push(cell);
  rows.push(row);
  return rows;
}

export function parsePastedContractTable(text: string): ParsedContractImportTable {
  const trimmed = text.replace(/^\uFEFF/, "");
  if (!trimmed.trim()) return { headers: [], rows: [], delimiter: "\t" };

  const delimiter = detectDelimiter(trimmed);
  const [rawHeaders = [], ...rawRows] = parseDelimitedRows(trimmed, delimiter);
  const headers = rawHeaders.map((header, index) => header.trim() || `Colonne ${index + 1}`);
  const rows = rawRows.filter((row) => row.some((cell) => cell.trim().length > 0));
  return { headers, rows, delimiter };
}

function detectField(header: string): ContractImportFieldId {
  const normalized = normalizeHeader(header);
  if (!normalized) return "ignore";

  for (const field of FIELD_DETECTION_ORDER) {
    if (FIELD_ALIASES[field].some((alias) => normalizeHeader(alias) === normalized)) {
      return field;
    }
  }

  for (const field of FIELD_DETECTION_ORDER) {
    if (
      FIELD_ALIASES[field]
        .map(normalizeHeader)
        .filter((alias) => alias.length > 3)
        .some((alias) => normalized.includes(alias))
    ) {
      return field;
    }
  }

  return "ignore";
}

export function inferImportMapping(headers: string[]): ContractImportMapping {
  return headers.map(detectField);
}

export function getImportFieldLabel(field: ContractImportFieldId) {
  return FIELD_LABELS.get(field) ?? field;
}

export function validateImportMapping(mapping: ContractImportMapping) {
  const counts = new Map<DestinationFieldId, number>();
  mapping.forEach((field) => {
    if (field === "ignore") return;
    counts.set(field, (counts.get(field) ?? 0) + 1);
  });
  return {
    missingFields: REQUIRED_IMPORT_FIELDS.filter((field) => !counts.has(field)),
    duplicateFields: Array.from(counts.entries())
      .filter(([, count]) => count > 1)
      .map(([field]) => field)
  };
}

function getMappedValue(row: string[], mapping: ContractImportMapping, field: DestinationFieldId) {
  const index = mapping.findIndex((mappedField) => mappedField === field);
  const value = index >= 0 ? (row[index] ?? "").trim().replace(/[ \t\u00a0\u202f]+/g, " ") : "";

  if (field === "position") {
    return value.replace(IMPORT_PREFIXED_POSITION, "");
  }
  if (field === "assignment" || field === "address") {
    return value
      .replace(/^((?:a|à)\s|au\s|aux\s|chez\s|en\s)/i, "")
      .replace(/^l['’]/i, "");
  }

  return value;
}

export function normalizeNif(value: string) {
  if (!/^[\d\s.\-]+$/.test(value.trim())) return null;
  const digits = value.replace(/\D/g, "");
  if (digits.length !== 10) return null;
  return `${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6, 9)}-${digits.slice(9)}`;
}

function normalizeNinu(value: string) {
  const trimmed = value.trim();
  if (!trimmed) return { value: null, error: null };
  const digits = trimmed.replace(/\D/g, "");
  if (!/^[\d\s.\-]+$/.test(trimmed) || digits.length !== 10) {
    return { value: null, error: "Le NINU doit comporter exactement 10 chiffres." };
  }
  return { value: digits, error: null };
}

export function nifPrefixWarning(nif: string, ninu?: string | null) {
  const normalized = normalizeNif(nif);
  if (!normalized || normalized.startsWith("0")) return null;
  const newNif = normalizeNif(ninu ?? "");
  if (newNif?.startsWith("0")) {
    return {
      message: "NIF et NINU peut-être inversés. Le NIF commence généralement par 0.",
      swap: { nif: newNif, ninu: normalized.replace(/-/g, "") }
    };
  }
  return { message: "Vérifiez le NIF. Il commence généralement par 0." };
}

function normalizeGender(value: string): Gender | null {
  const normalized = normalizeHeader(value);
  if (["h", "homme", "masculin", "m", "male", "monsieur"].includes(normalized)) return "Homme";
  if (["f", "femme", "feminin", "female", "madame"].includes(normalized)) return "Femme";
  return null;
}

export function parseImportMoney(value: string) {
  // Accept recognised currency labels and full numeric formats, never a numeric prefix of junk.
  const compact = value.trim().replace(/(?:HTG|GDES?|GOURDES?|USD|US\$)/gi, "").replace(/[$€\s\u00a0\u202f]/g, "");
  if (!/^-?\d[\d.,]*$/.test(compact)) return null;
  let normalized = compact;
  if (/^-?\d{1,3}(?:[.,]\d{3})+$/.test(compact)) {
    const separators = compact.match(/[.,]/g) ?? [];
    if (new Set(separators).size !== 1) return null;
    normalized = compact.replace(/[.,]/g, "");
  } else if (/^-?\d{1,3}(?:\.\d{3})+,\d{1,2}$/.test(compact)) {
    normalized = compact.replace(/\./g, "").replace(",", ".");
  } else if (/^-?\d{1,3}(?:,\d{3})+\.\d{1,2}$/.test(compact)) {
    normalized = compact.replace(/,/g, "");
  } else if (/^-?\d+(?:[.,]\d{1,2})?$/.test(compact)) {
    normalized = compact.replace(",", ".");
  } else return null;
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : null;
}

function parseDurationMonths(value: string) {
  const trimmed = value.trim();
  if (!trimmed) return 12;
  const match = trimmed.match(/\d+/);
  if (!match) return null;
  return Number.parseInt(match[0], 10);
}

function normalizeNifKey(value: string) {
  return value.replace(/\D/g, "");
}

function normalizeNinuKey(value?: string | null) {
  const digits = (value ?? "").replace(/\D/g, "");
  return digits.length === 10 ? digits : "";
}

function applicantNif(applicant: ExistingImportApplicant) {
  return applicant.nif?.trim() || applicant.id;
}

function applicantName(applicant: ExistingImportApplicant) {
  return [applicant.firstName, applicant.lastName].filter(Boolean).join(" ").trim();
}

function applicantLabel(applicant: ExistingImportApplicant) {
  const name = applicantName(applicant);
  const details = [name, applicant.deletedAt ? "fiche supprimée" : ""].filter(Boolean).join(", ");
  return details ? ` (${details})` : "";
}

export function indexIdentityCorrections(applicants: Applicant[]) {
  const byNif = new Map<string, Applicant | null>();
  const byNinu = new Map<string, Applicant | null>();
  function add(index: Map<string, Applicant | null>, key: string | null, person: Applicant) {
    if (key) index.set(key, index.has(key) ? null : person);
  }
  for (const person of applicants) {
    add(byNif, normalizeNif(applicantNif(person)), person);
    add(byNinu, normalizeNinu(person.ninu ?? "").value, person);
  }
  return (row: ContractImportIdentityValue) => {
    const nif = normalizeNif(row.nif);
    const ninu = normalizeNinu(row.ninu ?? "").value;
    const nifMatch = nif ? byNif.get(nif) : undefined;
    const ninuMatch = ninu ? byNinu.get(ninu) : undefined;
    if (nifMatch === null || ninuMatch === null || (nifMatch && ninuMatch)) return;
    const person = nifMatch ?? ninuMatch;
    if (!person || person.deletedAt) return;
    const field = nifMatch ? "ninu" as const : "nif" as const;
    const stored = field === "nif" ? applicantNif(person) : person.ninu;
    const entered = row[field]?.trim();
    if (!stored || !entered) return;
    const validStored = field === "nif" ? normalizeNif(stored) : normalizeNinu(stored).value;
    return { field, person, stored, validStored, entered, validEntered: field === "nif" ? nif : ninu };
  };
}

export function getContractImportIdentityIssues(
  rows: ContractImportIdentityValue[],
  existingApplicants: ExistingImportApplicant[] = []
): ContractImportIdentityIssue[] {
  const normalizedRows = rows.map((row) => ({
    nif: normalizeNif(row.nif),
    ninu: normalizeNinuKey(row.ninu)
  }));
  const importNinusByNif = new Map<string, Set<string>>();
  const importNifsByNinu = new Map<string, Set<string>>();

  normalizedRows.forEach(({ nif, ninu }) => {
    if (!nif) return;
    const nifKey = normalizeNifKey(nif);
    if (ninu) {
      const ninus = importNinusByNif.get(nifKey) ?? new Set<string>();
      ninus.add(ninu);
      importNinusByNif.set(nifKey, ninus);

      const nifs = importNifsByNinu.get(ninu) ?? new Set<string>();
      nifs.add(nifKey);
      importNifsByNinu.set(ninu, nifs);
    }
  });

  const existingByNif = new Map<string, ExistingImportApplicant>();
  const existingByNinu = new Map<string, ExistingImportApplicant>();
  existingApplicants.forEach((applicant) => {
    const nifKey = normalizeNifKey(applicantNif(applicant));
    const ninuKey = normalizeNinuKey(applicant.ninu);
    if (nifKey) existingByNif.set(nifKey, applicant);
    if (ninuKey) existingByNinu.set(ninuKey, applicant);
  });

  return normalizedRows.map(({ nif, ninu }) => {
    const errors = new Set<string>();
    const warnings = new Set<string>();
    if (!nif) return { errors: [], warnings: [] };

    const nifKey = normalizeNifKey(nif);
    if ((importNinusByNif.get(nifKey)?.size ?? 0) > 1) {
      errors.add(`Le NIF ${nif} est associé à plusieurs NINU dans le fichier importé.`);
    }
    if (ninu && (importNifsByNinu.get(ninu)?.size ?? 0) > 1) {
      errors.add(`Le NINU ${ninu} est associé à plusieurs NIF dans le fichier importé.`);
    }

    const applicantWithNif = existingByNif.get(nifKey);
    const applicantWithNinu = ninu ? existingByNinu.get(ninu) : undefined;
    if (applicantWithNinu) {
      const ownerNif = applicantNif(applicantWithNinu);
      if (normalizeNifKey(ownerNif) !== nifKey) {
        errors.add(
          `Le NINU ${ninu} existe déjà dans la base et appartient au NIF ${ownerNif}${applicantLabel(applicantWithNinu)}.`
        );
      }
    }

    if (applicantWithNif) {
      if (applicantWithNif.deletedAt) {
        const name = applicantName(applicantWithNif);
        errors.add(
          `Le NIF ${nif} appartient à une fiche supprimée${name ? ` (${name})` : ""}. Restaurez cette fiche avant l'import.`
        );
      }
      if (errors.size === 0) {
        warnings.add(`NIF ${nif} déjà présent dans la base : la fiche existante sera réutilisée.`);
      }
    }

    return { errors: Array.from(errors), warnings: Array.from(warnings) };
  });
}

function buildRowDraft(
  row: string[],
  mapping: ContractImportMapping
): { values: ContractImportDraft | null; errors: string[] } {
  const errors: string[] = [];
  const firstName = getMappedValue(row, mapping, "firstName");
  const lastName = getMappedValue(row, mapping, "lastName");
  const address = getMappedValue(row, mapping, "address") || DEFAULT_IMPORT_ADDRESS;
  const phone = getMappedValue(row, mapping, "phone");
  const position = getMappedValue(row, mapping, "position");
  const assignment = getMappedValue(row, mapping, "assignment");
  const nif = normalizeNif(getMappedValue(row, mapping, "nif"));
  const ninu = normalizeNinu(getMappedValue(row, mapping, "ninu"));
  const gender = normalizeGender(getMappedValue(row, mapping, "gender"));
  const salaryNumber = parseImportMoney(getMappedValue(row, mapping, "salaryNumber"));
  const durationMonths = parseDurationMonths(getMappedValue(row, mapping, "durationMonths"));
  const commentaire = getMappedValue(row, mapping, "commentaire");

  if (!nif) errors.push("Le NIF doit contenir 10 chiffres.");
  if (ninu.error) errors.push(ninu.error);
  if (!firstName) errors.push("Le prénom est obligatoire.");
  if (!lastName) errors.push("Le nom est obligatoire.");
  if (!gender) errors.push("Le sexe est invalide.");
  if (!position) errors.push("Le poste est obligatoire.");
  if (!assignment) errors.push("L'affectation est obligatoire.");
  if (salaryNumber === null || salaryNumber <= 0) errors.push("Le salaire est invalide.");
  if (durationMonths === null || durationMonths < 1 || durationMonths > 12) {
    errors.push("La durée doit être comprise entre 1 et 12 mois.");
  }

  if (errors.length > 0 || !nif || !gender || salaryNumber === null || durationMonths === null) {
    return { values: null, errors };
  }

  return {
    values: {
      gender,
      firstName,
      lastName,
      nif,
      ninu: ninu.value,
      address,
      phone: phone || null,
      position,
      assignment,
      salaryNumber,
      salaryText: numberToFrenchWords(salaryNumber),
      durationMonths,
      commentaire: commentaire || null
    },
    errors
  };
}

function buildDraftFromEditableRow(row: ContractImportEditableRow) {
  const errors: string[] = [];
  const firstName = row.firstName.trim();
  const lastName = row.lastName.trim();
  const address = row.address.trim() || DEFAULT_IMPORT_ADDRESS;
  const phone = (row.phone ?? "").trim();
  const position = row.position.trim();
  const assignment = row.assignment.trim();
  const nif = normalizeNif(row.nif);
  const ninu = normalizeNinu(row.ninu);
  const gender = normalizeGender(row.gender);
  const salaryNumber = parseImportMoney(row.salaryNumber);
  const durationMonths = parseDurationMonths(row.durationMonths);
  const commentaire = row.commentaire.trim();

  if (!nif) errors.push("Le NIF doit contenir 10 chiffres.");
  if (ninu.error) errors.push(ninu.error);
  if (!firstName) errors.push("Le prénom est obligatoire.");
  if (!lastName) errors.push("Le nom est obligatoire.");
  if (!gender) errors.push("Le sexe est invalide.");
  if (!position) errors.push("Le poste est obligatoire.");
  if (!assignment) errors.push("L'affectation est obligatoire.");
  if (salaryNumber === null || salaryNumber <= 0) errors.push("Le salaire est invalide.");
  if (durationMonths === null || durationMonths < 1 || durationMonths > 12) {
    errors.push("La durée doit être comprise entre 1 et 12 mois.");
  }

  if (errors.length > 0 || !nif || !gender || salaryNumber === null || durationMonths === null) {
    return { values: null, errors };
  }

  return {
    values: {
      gender,
      firstName,
      lastName,
      nif,
      ninu: ninu.value,
      address,
      phone: phone || null,
      position,
      assignment,
      salaryNumber,
      salaryText: numberToFrenchWords(salaryNumber),
      durationMonths,
      commentaire: commentaire || null
    },
    errors
  };
}

export function buildImportEditableRows(
  table: ParsedContractImportTable,
  mapping: ContractImportMapping
): ContractImportEditableRow[] {
  return table.rows.map((row, index) => {
    const salaryNumber = getMappedValue(row, mapping, "salaryNumber");
    const parsedSalary = parseImportMoney(salaryNumber);
    const durationMonths = getMappedValue(row, mapping, "durationMonths");
    const normalizedNif = normalizeNif(getMappedValue(row, mapping, "nif"));
    const normalizedGender = normalizeGender(getMappedValue(row, mapping, "gender"));

    return {
      id: `row-${index + 2}`,
      contractId: createId(),
      sourceRowNumber: index + 2,
      excluded: false,
      nif: normalizedNif ?? getMappedValue(row, mapping, "nif"),
      ninu: normalizeNinu(getMappedValue(row, mapping, "ninu")).value ?? getMappedValue(row, mapping, "ninu"),
      lastName: getMappedValue(row, mapping, "lastName"),
      firstName: getMappedValue(row, mapping, "firstName"),
      gender: normalizedGender ?? getMappedValue(row, mapping, "gender"),
      address: getMappedValue(row, mapping, "address") || DEFAULT_IMPORT_ADDRESS,
      phone: getMappedValue(row, mapping, "phone"),
      salaryNumber: parsedSalary === null ? salaryNumber : String(parsedSalary),
      salaryText: parsedSalary ? numberToFrenchWords(parsedSalary) : "",
      position: getMappedValue(row, mapping, "position"),
      assignment: getMappedValue(row, mapping, "assignment"),
      durationMonths,
      commentaire: getMappedValue(row, mapping, "commentaire")
    };
  });
}

export function validateImportEditableRows(
  rows: ContractImportEditableRow[],
  options: {
    existingNifs?: string[];
    existingApplicants?: ExistingImportApplicant[];
    existingContracts?: Contract[];
    fiscalYear?: string;
    selectedRowIds?: string[];
  } = {}
): ContractImportValidatedEditableRow[] {
  const existingNifs = new Set((options.existingNifs ?? []).map(normalizeNifKey).filter(Boolean));
  const firstNifRow = new Map<string, string>();
  const selectedIds = options.selectedRowIds ? new Set(options.selectedRowIds) : undefined;
  const duplicateFor = indexImportDuplicates(options.existingContracts ?? [], options.fiscalYear ?? "");
  const active = (row: ContractImportEditableRow) => !row.excluded && !row.importedContractId &&
    (!selectedIds || selectedIds.has(row.id));
  const identityIssues = getContractImportIdentityIssues(
    rows.map((row) => (!active(row) || (row.duplicateResolution?.action === "keep" &&
      duplicateFor(row)?.id === row.duplicateResolution.contractId)
      ? { nif: "", ninu: null } : row)),
    options.existingApplicants
  );

  rows.forEach((row) => {
    if (!active(row)) return;
    const nif = normalizeNif(row.nif);
    if (!nif) return;
    const key = normalizeNifKey(nif);
    if (!firstNifRow.has(key)) firstNifRow.set(key, row.id);
  });

  return rows.map((row, index) => {
    const duplicate = duplicateFor(row);
    const resolution = duplicate?.id === row.duplicateResolution?.contractId ? row.duplicateResolution : undefined;
    const skipped = active(row) && ((Boolean(duplicate) && !row.duplicateResolution) ||
      Boolean(normalizeNif(row.nif) && firstNifRow.get(normalizeNifKey(row.nif)) !== row.id));
    if (skipped) return { id: row.id, sourceRowNumber: row.sourceRowNumber, excluded: row.excluded,
      skipped: true, values: null, errors: [], errorFields: [], warnings: [] };
    const result = row.excluded || row.importedContractId
      ? { values: null, errors: [] }
      : resolution?.action === "keep" && duplicate
      ? { values: importDraftFromContract(duplicate), errors: [] as string[] }
      : buildDraftFromEditableRow(row);
    const issues = row.excluded ? { errors: [], warnings: [] } : identityIssues[index];
    const warnings = [...issues.warnings];
    const nif = normalizeNif(row.nif);
    if (active(row) && nif) {
      const key = normalizeNifKey(nif);
      if (existingNifs.has(key)) {
        warnings.push("Doublon possible: NIF déjà présent dans les contrats affichés.");
      }
    }
    if (active(row) && options.fiscalYear) {
      if (row.duplicateResolution && !resolution) result.errors.push("Le contrat en doublon a changé. Choisissez à nouveau le contrat à conserver.");
    }
    const errors = Array.from(new Set([...result.errors, ...issues.errors]));
    return {
      id: row.id,
      sourceRowNumber: row.sourceRowNumber,
      excluded: row.excluded,
      values: result.values ? { ...result.values, duplicateResolution: resolution, contractId: row.contractId, sourceRowNumber: row.sourceRowNumber } : null,
      errors,
      errorFields: getImportErrorFields(errors),
      warnings: Array.from(new Set(warnings))
    };
  });
}

export function buildImportPreview(
  table: ParsedContractImportTable,
  mapping: ContractImportMapping,
  options: { existingNifs?: string[] } = {}
) {
  const existingNifs = new Set((options.existingNifs ?? []).map(normalizeNifKey).filter(Boolean));
  const previews: ContractImportPreviewRow[] = table.rows.map((row, index) => {
    const result = buildRowDraft(row, mapping);
    return {
      sourceRowNumber: index + 2,
      values: result.values,
      errors: result.errors,
      warnings: []
    };
  });

  const importNifCounts = new Map<string, number>();
  table.rows.forEach((row) => {
    const key = normalizeNifKey(getMappedValue(row, mapping, "nif"));
    if (!key) return;
    importNifCounts.set(key, (importNifCounts.get(key) ?? 0) + 1);
  });

  previews.forEach((preview) => {
    if (!preview.values) return;
    const key = normalizeNifKey(preview.values.nif);
    if ((importNifCounts.get(key) ?? 0) > 1) {
      preview.warnings.push("Doublon possible: NIF répété dans le collage.");
    }
    if (existingNifs.has(key)) {
      preview.warnings.push("Doublon possible: NIF déjà présent dans les contrats affichés.");
    }
  });

  return previews;
}

export type ContractImportDifference = {
  field: ContractImportEditableField;
  oldValue: string;
  newValue: string;
};

export function getImportDifferences(
  rows: ContractImportEditableRow[],
  applicants: Applicant[],
  contracts: Contract[],
  fiscalYear: string
): Map<string, ContractImportDifference[]> {
  const applicantsByNif = new Map(applicants.filter((item) => !item.deletedAt)
    .map((item) => [normalizeNifKey(item.nif || item.id), item]));
  const contractsByNif = new Map<string, Contract>();
  for (const contract of contracts) {
    if (contract.deletedAt) continue;
    const key = normalizeNifKey(contract.nif || contract.applicantId || "");
    const previous = contractsByNif.get(key);
    if (!previous || contract.createdAt > previous.createdAt) contractsByNif.set(key, contract);
  }
  return new Map(rows.map((row) => {
    const key = normalizeNifKey(row.nif);
    const applicant = applicantsByNif.get(key);
    const contract = contractsByNif.get(key);
    const differences: ContractImportDifference[] = [];
    for (const { id: field } of CONTRACT_IMPORT_FIELDS) {
      if (field === "ignore" || field === "nif" || field === "salaryText") continue;
      if (field === "durationMonths" && (!contract || getContractFiscalYear(contract) !== fiscalYear)) continue;
      const source = applicant && field in applicant ? applicant : contract;
      if (!source || !(field in source)) continue;
      const oldValue = String((source as unknown as Record<string, unknown>)[field] ?? "");
      const newValue = row[field] ?? "";
      const equal = field === "salaryNumber"
        ? parseImportMoney(newValue) === Number(oldValue)
        : field === "ninu"
          ? newValue.replace(/\D/g, "") === oldValue.replace(/\D/g, "")
          : newValue.trim() === oldValue.trim();
      if (!equal) differences.push({ field, oldValue, newValue });
    }
    return [row.id, differences];
  }));
}

export const CLEARABLE_IMPORT_FIELDS: ContractImportEditableField[] = ["ninu", "address", "phone", "commentaire"];

export function getImportErrorFields(errors: string[]): ContractImportEditableField[] {
  const fields = new Set<ContractImportEditableField>();
  for (const error of errors) {
    if (/NINU/.test(error)) fields.add("ninu");
    else if (/NIF/.test(error)) fields.add("nif");
    if (/prénom/i.test(error)) fields.add("firstName");
    else if (/nom est/i.test(error)) fields.add("lastName");
    if (/sexe/i.test(error)) fields.add("gender");
    if (/poste/i.test(error)) fields.add("position");
    if (/affectation/i.test(error)) fields.add("assignment");
    if (/salaire/i.test(error)) fields.add("salaryNumber");
    if (/durée/i.test(error)) fields.add("durationMonths");
  }
  return [...fields];
}

export function resolveImportRows(rows: ContractImportEditableRow[], applicants: Applicant[], contracts: Contract[], fiscalYear: string) {
  const previous = getImportDifferences(rows, applicants, contracts, fiscalYear);
  return rows.map((row) => {
    const resolved = { ...row };
    for (const { field, oldValue } of previous.get(row.id) ?? []) {
      if (!row[field]?.trim() && !row.clearedFields?.includes(field)) resolved[field] = oldValue;
    }
    return resolved;
  });
}
