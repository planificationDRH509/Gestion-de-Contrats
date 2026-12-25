import { describeDocumentAlerts, describeIdentifierAlerts, documentAlertsSchema, identifierAlertsSchema } from "../src/lib/contractDocumentAlerts";
import { initializeDrafts, readDrafts, selectContractDraft, manageDrafts } from "./drafts";
import { initializeMinisters, readMinisters, readContractMinister, selectContractMinister, manageMinisters } from "./ministers";
import { assertContractDuration } from "../src/lib/contractDuration";
import { isIgnoredContractChange, sortByContractModification } from "../src/lib/contractModification";
import { numberToFrenchWords } from "../src/lib/numberToFrenchWords";
import fs from "node:fs";
import path from "node:path";
import { randomInt, randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Plugin } from "vite";

import { migrateSalaryText } from "./salaryTextMigration";
import { initializeContractLists, readContractLists, mutateContractList, needsInitialEditTime } from "./contractLists";
import { normalizeInstitution, validateInstitution } from "../src/lib/institutions";
import type { InstitutionSuggestion } from "../src/lib/institutions";

type RawRecord = Record<string, unknown>;

type AuditValue = string | number | boolean | null;

type AuditActor = {
  id?: string | null;
  name: string;
  role?: string | null;
};

type AuditChange = {
  field: string;
  previousValue: AuditValue;
  newValue: AuditValue;
};

type HistoryPayload = {
  version: 2;
  createdAt: string;
  createdBy: AuditActor;
  initialModifiedAt?: string;
  entries: Array<{
    id: string;
    action: "creation" | "modification" | "status" | "dossier" | "duration" | "comment" | "deletion" | "restoration";
    at: string;
    actor: AuditActor;
    changes: AuditChange[];
  }>;
};

type ContractDateShape = {
  createdAt: string;
  updatedAt: string;
  durationMonths: number;
  annee_fiscale?: string | null;
};

type ContractDateFilterMode =
  | "all"
  | "day"
  | "range"
  | "week"
  | "month"
  | "fiscal_year_current";

type ContractListPayload = {
  workspaceId: string;
  deletionState?: "active" | "deleted";
  query?: string;
  sort?: "createdAt_desc" | "createdAt_asc" | "modifiedAt_desc" | "name_asc" | "name_desc" | "nif_asc" | "nif_desc";
  page?: number;
  pageSize?: number;
  offset?: number;
  includeIds?: string[];
  excludeIds?: string[];
  all?: boolean;
  onlyMine?: boolean;
  userId?: string;
  createdByIds?: string[];
  status?: string | string[];
  dossierId?: string | null;
  dossierIds?: "any" | string[];
  fiscalYear?: string;
  dateFilterMode?: ContractDateFilterMode;
  dateFilterDate?: string;
  dateFilterStart?: string;
  dateFilterEnd?: string;
  tagId?: string;
  tagIds?: string[];
  assignments?: string[];
  positions?: string[];
  durations?: number[];
};

type ContractRow = {
  ministre_id: string;
  draft_id: string;
  id_contrat: string;
  workspace_id: string;
  dossier_id: string | null;
  nif: string;
  status: string;
  duree_contrat: number;
  salaire_en_chiffre: number;
  titre: string;
  lieu_affectation: string;
  annee_fiscale: string;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
  historique_saisie: string;
  identifier_alerts: string;
  document_alerts: string;
  commentaire: string | null;
  created_by: string | null;
  nom: string;
  prenom: string;
  sexe: "Homme" | "Femme";
  ninu: string | null;
  adresse: string;
};

type TagRow = {
  id: string;
  workspace_id: string;
  name: string;
  color: string;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
  created_by: string | null;
};

function readContractDuration(value: unknown): number {
  try {
    assertContractDuration(value);
    return value;
  } catch (error) {
    throw new HttpError(400, (error as Error).message);
  }
}

class HttpError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    Object.setPrototypeOf(this, HttpError.prototype);
    this.status = status;
  }
}

const API_PREFIX = "/api/local";
const SQLITE_FILENAME = "contribution.sqlite";
const WORKSPACES = [
  { id: "workspace_default", name: "Planification" },
  { id: "workspace_mouvement", name: "Mouvement" },
  { id: "workspace_avantages", name: "Avantages Sociaux" }
] as const;
const ALLOWED_STATUSES = new Set([
  "draft",
  "final",
  "saisie",
  "liste",
  "correction",
  "imprime",
  "signe",
  "transfere",
  "classe"
]);

function nowIso(): string {
  return new Date().toISOString();
}

function asString(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function asNullableString(value: unknown): string | null {
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length ? trimmed : null;
}

function asNumber(value: unknown, fallback = 0): number {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }
  if (typeof value === "string") {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) {
      return parsed;
    }
  }
  return fallback;
}

function asInteger(value: unknown, fallback = 0): number {
  const parsed = Math.trunc(asNumber(value, fallback));
  return Number.isFinite(parsed) ? parsed : fallback;
}

function readIdentifierAlerts(value: unknown) {
  const parsed = identifierAlertsSchema.safeParse(value);
  if (!parsed.success) throw new HttpError(400, "Alerte NIF ou NINU invalide.");
  return parsed.data;
}

function readDocumentAlerts(value: unknown) {
  const parsed = documentAlertsSchema.safeParse(value);
  if (!parsed.success) throw new HttpError(400, "Pièce ou état d’alerte invalide.");
  return parsed.data;
}

function parseBody(req: IncomingMessage): Promise<RawRecord> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk) => chunks.push(Buffer.from(chunk)));
    req.on("end", () => {
      if (chunks.length === 0) {
        resolve({});
        return;
      }
      const raw = Buffer.concat(chunks).toString("utf8");
      try {
        const parsed = JSON.parse(raw) as RawRecord;
        resolve(parsed && typeof parsed === "object" ? parsed : {});
      } catch {
        reject(new HttpError(400, "Corps JSON invalide."));
      }
    });
    req.on("error", () => reject(new HttpError(400, "Requête invalide.")));
  });
}

function sendJson(res: ServerResponse, status: number, payload: unknown) {
  const body = JSON.stringify(payload);
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(body);
}

function respondError(res: ServerResponse, error: unknown) {
  if (error instanceof HttpError) {
    sendJson(res, error.status, { error: error.message });
    return;
  }
  const message = error instanceof Error ? error.message : "Erreur interne SQLite locale.";
  sendJson(res, 500, { error: message });
}

function quoteIdentifier(value: string): string {
  return `"${value.replace(/"/g, "\"\"")}"`;
}

function toSqlLiteral(value: unknown): string {
  if (value === null || value === undefined) {
    return "NULL";
  }
  if (typeof value === "number") {
    return Number.isFinite(value) ? String(value) : "NULL";
  }
  if (typeof value === "bigint") {
    return value.toString();
  }
  if (typeof value === "boolean") {
    return value ? "1" : "0";
  }
  if (value instanceof Uint8Array) {
    return `X'${Buffer.from(value).toString("hex")}'`;
  }

  const text = String(value);
  return `'${text.replace(/'/g, "''")}'`;
}

function parseDateInput(value: string): Date | null {
  const [yearRaw, monthRaw, dayRaw] = value.split("-");
  const year = Number(yearRaw);
  const month = Number(monthRaw);
  const day = Number(dayRaw);
  if (!year || !month || !day) return null;
  const parsed = new Date(year, month - 1, day);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function toValidDate(value?: string | null): Date | null {
  if (!value) return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function isDateInRange(date: Date, startInclusive: Date, endExclusive: Date): boolean {
  return date >= startInclusive && date < endExclusive;
}

function getContractStartDate(contract: ContractDateShape): Date {
  const createdAt = toValidDate(contract.createdAt) ?? new Date();

  let endYear = createdAt.getFullYear();
  if (createdAt.getMonth() >= 9) {
    endYear += 1;
  }

  const durationMonths = contract.durationMonths ?? 12;
  const targetStartMonth = 8 - durationMonths + 1;
  const startDate = new Date(endYear, targetStartMonth, 1);
  while (startDate.getDay() !== 1) {
    startDate.setDate(startDate.getDate() + 1);
  }

  return startDate;
}

function getCurrentFiscalYearStart(now = new Date()): Date {
  const fiscalStartYear = now.getMonth() >= 9 ? now.getFullYear() : now.getFullYear() - 1;
  return new Date(fiscalStartYear, 9, 1);
}

function matchesContractDateFilter(
  contract: ContractDateShape,
  mode: ContractDateFilterMode | undefined,
  options: {
    dayDateInput?: string;
    rangeStartInput?: string;
    rangeEndInput?: string;
    now?: Date;
  } = {}
): boolean {
  if (!mode || mode === "all") {
    return true;
  }

  const now = options.now ?? new Date();

  if (mode === "fiscal_year_current") {
    const currentStartYear = now.getMonth() >= 9 ? now.getFullYear() : now.getFullYear() - 1;
    const currentFiscalYear = `${currentStartYear}-${currentStartYear + 1}`;
    const createdAt = toValidDate(contract.createdAt) ?? now;
    const contractFiscalYear = contract.annee_fiscale?.trim() || `${createdAt.getMonth() >= 9 ? createdAt.getFullYear() : createdAt.getFullYear() - 1}-${createdAt.getMonth() >= 9 ? createdAt.getFullYear() + 1 : createdAt.getFullYear()}`;
    return contractFiscalYear === currentFiscalYear;
  }

  const createdDate = toValidDate(contract.createdAt);
  if (!createdDate) return false;
  const todayStart = startOfDay(now);

  if (mode === "day") {
    const explicitDay = options.dayDateInput ? parseDateInput(options.dayDateInput) : null;
    const dayStart = explicitDay ? startOfDay(explicitDay) : todayStart;
    const nextDay = new Date(dayStart);
    nextDay.setDate(nextDay.getDate() + 1);
    return isDateInRange(createdDate, dayStart, nextDay);
  }

  if (mode === "range") {
    const explicitStart = options.rangeStartInput ? parseDateInput(options.rangeStartInput) : null;
    const explicitEnd = options.rangeEndInput ? parseDateInput(options.rangeEndInput) : null;

    if (!explicitStart && !explicitEnd) {
      return true;
    }

    const startBoundary = explicitStart ? startOfDay(explicitStart) : null;
    const endBoundary = explicitEnd ? startOfDay(explicitEnd) : null;

    if (startBoundary && createdDate < startBoundary) {
      return false;
    }

    if (endBoundary) {
      const nextDay = new Date(endBoundary);
      nextDay.setDate(nextDay.getDate() + 1);
      if (createdDate >= nextDay) {
        return false;
      }
    }

    return true;
  }

  if (mode === "week") {
    const dayOfWeek = todayStart.getDay();
    const diffToMonday = (dayOfWeek + 6) % 7;
    const weekStart = new Date(todayStart);
    weekStart.setDate(weekStart.getDate() - diffToMonday);
    const nextWeek = new Date(weekStart);
    nextWeek.setDate(nextWeek.getDate() + 7);
    return isDateInRange(createdDate, weekStart, nextWeek);
  }

  if (mode === "month") {
    const monthStart = new Date(todayStart.getFullYear(), todayStart.getMonth(), 1);
    const nextMonth = new Date(todayStart.getFullYear(), todayStart.getMonth() + 1, 1);
    return isDateInRange(createdDate, monthStart, nextMonth);
  }

  return true;
}

function contractMatchesQuery(
  contract: ReturnType<typeof mapContract>,
  query: string
): boolean {
  const normalizedQuery = query
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("fr")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
  if (!normalizedQuery) return true;

  const values = [
    contract.firstName,
    contract.lastName,
    contract.nif ?? "",
    contract.ninu ?? "",
    contract.position,
    contract.assignment,
    contract.annee_fiscale ?? ""
  ];
  const queryDigits = query.replace(/\D/g, "");
  if (queryDigits && !normalizedQuery.replace(/\d/g, "").trim()) {
    return values.some((value) => value.replace(/\D/g, "").includes(queryDigits));
  }

  const searchableText = values
    .join(" ")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("fr")
    .replace(/[^a-z0-9]+/g, " ");
  return normalizedQuery.split(/\s+/).every((token) => searchableText.includes(token));
}

function sortContracts(
  contracts: Array<ReturnType<typeof mapContract>>,
  sort?: ContractListPayload["sort"]
) {
  if (sort === "modifiedAt_desc") return sortByContractModification(contracts);
  const sorted = [...contracts];
  switch (sort) {
    case "createdAt_asc":
      return sorted.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    case "name_asc":
      return sorted.sort((a, b) => `${a.lastName} ${a.firstName}`.localeCompare(`${b.lastName} ${b.firstName}`));
    case "name_desc":
      return sorted.sort((a, b) => `${b.lastName} ${b.firstName}`.localeCompare(`${a.lastName} ${a.firstName}`));
    case "nif_asc":
      return sorted.sort((a, b) => (a.nif ?? "").localeCompare(b.nif ?? "", "fr", { numeric: true }));
    case "nif_desc":
      return sorted.sort((a, b) => (b.nif ?? "").localeCompare(a.nif ?? "", "fr", { numeric: true }));
    case "createdAt_desc":
    default:
      return sorted.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
}

function fiscalYearFor(date: Date) {
  const startYear = date.getMonth() >= 9 ? date.getFullYear() : date.getFullYear() - 1;
  const endYear = startYear + 1;
  const code = `${String(startYear).slice(-2)}${String(endYear).slice(-2)}`;
  const label = `${startYear}-${endYear}`;
  return { code, label };
}

function parseHistory(value: string | null): HistoryPayload {
  const fallbackActor = { name: "Administrateur" };
  if (!value) {
    return {
      version: 2,
      createdAt: nowIso(),
      createdBy: fallbackActor,
      entries: []
    };
  }

  try {
    const parsed = JSON.parse(value) as Record<string, unknown>;
    if (parsed?.version === 2 && Array.isArray(parsed.entries)) {
      return {
        version: 2,
        createdAt: asString(parsed.createdAt) || nowIso(),
        createdBy: normalizeAuditActor(parsed.createdBy, fallbackActor),
        initialModifiedAt: asString(parsed.initialModifiedAt) || undefined,
        entries: parsed.entries
          .filter((entry) => entry && typeof entry === "object")
          .map((entry) => {
            const item = entry as Record<string, unknown>;
            return {
              id: asString(item.id) || randomUUID(),
              action: normalizeAuditAction(item.action),
              at: asString(item.at) || nowIso(),
              actor: normalizeAuditActor(item.actor, fallbackActor),
              changes: Array.isArray(item.changes)
                ? item.changes
                    .filter((change) => change && typeof change === "object")
                    .map((change) => {
                      const auditChange = change as Record<string, unknown>;
                      return {
                        field: asString(auditChange.field),
                        previousValue: asAuditValue(auditChange.previousValue),
                        newValue: asAuditValue(auditChange.newValue)
                      };
                    })
                    .filter((change) => change.field)
                : []
            };
          })
      };
    }

    const createdAt = asString(parsed?.createdAt) || nowIso();
    const createdBy = normalizeAuditActor(parsed?.createdBy, fallbackActor);
    const legacyUpdates = Array.isArray(parsed?.updates) ? parsed.updates : [];
    return {
      version: 2,
      createdAt,
      createdBy,
      initialModifiedAt: asString(parsed?.initialModifiedAt) || undefined,
      entries: legacyUpdates
        .filter((update) => update && typeof update === "object")
        .map((update) => {
          const item = update as Record<string, unknown>;
          return {
            id: randomUUID(),
            action: "modification" as const,
            at: asString(item.updatedAt) || createdAt,
            actor: normalizeAuditActor(item.updatedBy, createdBy),
            changes: Array.isArray(item.changes)
              ? item.changes
                  .map((field) => asString(field))
                  .filter(Boolean)
                  .map((field) => ({
                    field,
                    previousValue: null,
                    newValue: null
                  }))
              : []
          };
        })
    };
  } catch {
    return {
      version: 2,
      createdAt: nowIso(),
      createdBy: fallbackActor,
      entries: []
    };
  }
}

function asAuditValue(value: unknown): AuditValue {
  if (value === undefined || value === null) return null;
  if (
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "boolean"
  ) {
    return value;
  }
  return String(value);
}

function normalizeAuditActor(value: unknown, fallback: AuditActor): AuditActor {
  if (typeof value === "string") {
    return { name: value.trim() || fallback.name };
  }
  if (!value || typeof value !== "object") return fallback;
  const actor = value as Record<string, unknown>;
  return {
    id: asNullableString(actor.id),
    name: asString(actor.name).trim() || fallback.name,
    role: asNullableString(actor.role)
  };
}

function normalizeAuditAction(value: unknown): HistoryPayload["entries"][number]["action"] {
  const action = asString(value);
  if (
    action === "creation" ||
    action === "modification" ||
    action === "status" ||
    action === "dossier" ||
    action === "duration" ||
    action === "comment" ||
    action === "deletion" ||
    action === "restoration"
  ) {
    return action;
  }
  return "modification";
}

function appendHistoryEntry(
  history: HistoryPayload,
  actor: AuditActor,
  action: HistoryPayload["entries"][number]["action"],
  changes: AuditChange[],
  at = nowIso(),
  previousUpdatedAt?: string
) {
  if (changes.length === 0 && action !== "deletion") return;
  if (!history.entries.length && isIgnoredContractChange({ action, changes })) {
    history.initialModifiedAt ??= previousUpdatedAt;
  }
  history.entries.push({
    id: randomUUID(),
    action,
    at,
    actor,
    changes
  });
}

function mapApplicant(row: RawRecord) {
  return {
    id: asString(row.nif),
    workspaceId: asString(row.workspace_id),
    gender: asString(row.sexe) as "Homme" | "Femme",
    firstName: asString(row.prenom),
    lastName: asString(row.nom),
    nif: asString(row.nif),
    ninu: asNullableString(row.ninu),
    phone: asNullableString(row.telephone),
    address: asString(row.adresse),
    createdAt: asString(row.created_at),
    updatedAt: asString(row.updated_at),
    deletedAt: asNullableString(row.deleted_at)
  };
}

function dossierColor(value: unknown) {
  if (value == null) return null;
  if (typeof value !== "string" || !/^#[a-f0-9]{6}$/i.test(value)) {
    throw new HttpError(400, "Couleur de dossier invalide.");
  }
  return value;
}

function mapDossier(row: RawRecord) {
  return {
    id: asString(row.id),
    workspaceId: asString(row.workspace_id),
    parentId: asNullableString(row.parent_id),
    color: asNullableString(row.color),
    name: asString(row.name),
    status: asString(row.status) === "classified" ? "classified" : "active",
    isEphemeral: Number(row.is_ephemeral) === 1,
    priority: asString(row.priority) as "normal" | "urgence",
    contractTargetCount: asInteger(row.contract_target_count, 0),
    comment: asNullableString(row.comment),
    deadlineDate: asNullableString(row.deadline_date),
    focalPoint: asNullableString(row.focal_point),
    roadmapSheetNumber: asNullableString(row.roadmap_sheet_number),
    defaultDurationMonths: asInteger(row.default_duration_months, 0) || null,
    createdAt: asString(row.created_at),
    updatedAt: asString(row.updated_at),
    deletedAt: asNullableString(row.deleted_at),
    createdBy: asNullableString(row.created_by)
  };
}

function mapContract(row: ContractRow) {
  return {
    id: row.id_contrat,
    draftId: row.draft_id,
    ministerId: row.ministre_id,
    minister: readContractMinister(getDb(), row.ministre_id),
    workspaceId: row.workspace_id,
    dossierId: row.dossier_id,
    applicantId: row.nif,
    status: row.status,
    gender: row.sexe,
    firstName: row.prenom,
    lastName: row.nom,
    nif: row.nif,
    ninu: row.ninu,
    address: row.adresse,
    position: row.titre,
    assignment: row.lieu_affectation,
    salaryNumber: row.salaire_en_chiffre,
    salaryText: numberToFrenchWords(row.salaire_en_chiffre),
    durationMonths: row.duree_contrat,
    annee_fiscale: row.annee_fiscale,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at,
    createdBy: row.created_by,
    identifierAlerts: JSON.parse(row.identifier_alerts),
    documentAlerts: JSON.parse(row.document_alerts),
    commentaire: row.commentaire,
    auditHistory: parseHistory(row.historique_saisie),
    tags: getTagsForContract(row.id_contrat)
  };
}

function mapTag(row: TagRow) {
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    name: row.name,
    color: row.color,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at,
    createdBy: row.created_by
  };
}

function getTagsForContract(contractId: string) {
  const db = getDb();
  const rows = db
    .prepare(`
      SELECT t.*
      FROM tags t
      INNER JOIN contract_tags ct ON ct.tag_id = t.id
      WHERE ct.contract_id = :contract_id
        AND t.deleted_at IS NULL
      ORDER BY t.name COLLATE NOCASE ASC
    `)
    .all({ contract_id: contractId }) as TagRow[];

  return rows.map(mapTag);
}

function normalizeTagName(name: string): string {
  return name.trim().replace(/\s+/g, " ");
}

function tagColor(name: string): string {
  let hash = 0;
  for (const char of name) {
    hash = (hash * 31 + char.charCodeAt(0)) % 360;
  }
  return `hsl(${hash}, 70%, 42%)`;
}

function getDbFilePath(): string {
  const fromEnv = process.env.CONTRIBUTION_SQLITE_PATH;
  if (fromEnv?.trim()) {
    return path.resolve(process.cwd(), fromEnv.trim());
  }
  return path.resolve(process.cwd(), ".local-data", SQLITE_FILENAME);
}

function ensureDir(filePath: string) {
  const directory = path.dirname(filePath);
  fs.mkdirSync(directory, { recursive: true });
}

let cachedDb: DatabaseSync | null = null;

function getDb(): DatabaseSync {
  if (cachedDb) {
    return cachedDb;
  }

  const filePath = getDbFilePath();
  ensureDir(filePath);
  const db = new DatabaseSync(filePath);
  db.exec("PRAGMA foreign_keys = ON;");
  db.exec("PRAGMA journal_mode = WAL;");

  db.exec(`
    CREATE TABLE IF NOT EXISTS workspaces (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      deleted_at TEXT
    );

    CREATE TABLE IF NOT EXISTS restriction_operations (
      actor_id TEXT NOT NULL,
      operation_id TEXT NOT NULL,
      result TEXT NOT NULL,
      PRIMARY KEY (actor_id, operation_id)
    );

    CREATE TABLE IF NOT EXISTS restriction_entries (
      nif TEXT NOT NULL CHECK (nif GLOB '[0-9][0-9][0-9]-[0-9][0-9][0-9]-[0-9][0-9][0-9]-[0-9]'),
      nom TEXT NOT NULL CHECK (trim(nom) <> ''),
      prenom TEXT NOT NULL CHECK (trim(prenom) <> ''),
      categorie TEXT NOT NULL CHECK (trim(categorie) <> ''),
      category_key TEXT NOT NULL,
      PRIMARY KEY (nif, category_key)
    );

    CREATE TABLE IF NOT EXISTS identification (
      nif TEXT PRIMARY KEY,
      nom TEXT NOT NULL,
      prenom TEXT NOT NULL,
      sexe TEXT NOT NULL CHECK (sexe IN ('Homme','Femme')),
      ninu TEXT UNIQUE,
      telephone TEXT,
      adresse TEXT NOT NULL,
      workspace_id TEXT NOT NULL DEFAULT 'workspace_default',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      deleted_at TEXT,
      FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS identification_workspace_idx
      ON identification (workspace_id);

    CREATE INDEX IF NOT EXISTS identification_name_idx
      ON identification (workspace_id, nom, prenom);

    CREATE INDEX IF NOT EXISTS identification_ninu_idx
      ON identification (workspace_id, ninu);

    CREATE TABLE IF NOT EXISTS dossiers (
      id TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL,
      id_contrat TEXT,
      name TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','classified')),
      is_ephemeral INTEGER NOT NULL DEFAULT 0,
      priority TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('normal','urgence')),
      contract_target_count INTEGER NOT NULL DEFAULT 0 CHECK (contract_target_count >= 0),
      comment TEXT,
      deadline_date TEXT,
      focal_point TEXT,
      roadmap_sheet_number TEXT,
      default_duration_months INTEGER,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      deleted_at TEXT,
      created_by TEXT,
      FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE
    );

    CREATE UNIQUE INDEX IF NOT EXISTS dossiers_workspace_name_unique_idx
      ON dossiers (workspace_id, name COLLATE NOCASE)
      WHERE deleted_at IS NULL;

    CREATE INDEX IF NOT EXISTS dossiers_workspace_idx
      ON dossiers (workspace_id);

    CREATE TABLE IF NOT EXISTS contract_roadmaps (
      workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
      id TEXT NOT NULL,
      contract_ids TEXT NOT NULL,
      image TEXT NOT NULL,
      PRIMARY KEY (workspace_id, id)
    );

    CREATE TABLE IF NOT EXISTS dossier_roadmaps (
      dossier_id TEXT NOT NULL REFERENCES dossiers(id) ON DELETE CASCADE,
      id TEXT NOT NULL,
      image TEXT NOT NULL,
      PRIMARY KEY (dossier_id, id)
    );

    CREATE TABLE IF NOT EXISTS contrat (
      id_contrat TEXT PRIMARY KEY,
      nif TEXT NOT NULL,
      duree_contrat INTEGER NOT NULL DEFAULT 12,
      annee_fiscale TEXT NOT NULL,
      salaire_en_chiffre REAL NOT NULL,
      titre TEXT NOT NULL,
      lieu_affectation TEXT NOT NULL,
      historique_saisie TEXT NOT NULL,
      commentaire TEXT,
      created_by TEXT,
      workspace_id TEXT NOT NULL,
      dossier_id TEXT,
      status TEXT NOT NULL DEFAULT 'draft'
        CHECK (status IN ('draft','final','saisie','liste','correction','imprime','signe','transfere','classe')),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      deleted_at TEXT,
      FOREIGN KEY (nif) REFERENCES identification(nif) ON DELETE RESTRICT ON UPDATE CASCADE,
      FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE,
      FOREIGN KEY (dossier_id) REFERENCES dossiers(id) ON DELETE SET NULL
    );

    CREATE INDEX IF NOT EXISTS contrat_workspace_idx
      ON contrat (workspace_id);

    CREATE INDEX IF NOT EXISTS contrat_nif_idx
      ON contrat (workspace_id, nif);

    CREATE INDEX IF NOT EXISTS contrat_dossier_idx
      ON contrat (workspace_id, dossier_id);

    CREATE TABLE IF NOT EXISTS tags (
      id TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL,
      name TEXT NOT NULL,
      color TEXT NOT NULL DEFAULT '#64748b',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      deleted_at TEXT,
      created_by TEXT,
      FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE
    );

    CREATE UNIQUE INDEX IF NOT EXISTS tags_workspace_name_unique_idx
      ON tags (workspace_id, name COLLATE NOCASE)
      WHERE deleted_at IS NULL;

    CREATE INDEX IF NOT EXISTS tags_workspace_idx
      ON tags (workspace_id);

    CREATE TABLE IF NOT EXISTS contract_tags (
      contract_id TEXT NOT NULL,
      tag_id TEXT NOT NULL,
      created_at TEXT NOT NULL,
      PRIMARY KEY (contract_id, tag_id),
      FOREIGN KEY (contract_id) REFERENCES contrat(id_contrat) ON DELETE CASCADE,
      FOREIGN KEY (tag_id) REFERENCES tags(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS contract_tags_contract_id_idx
      ON contract_tags (contract_id);

    CREATE INDEX IF NOT EXISTS contract_tags_tag_id_idx
      ON contract_tags (tag_id);

    CREATE TABLE IF NOT EXISTS contract_print_jobs (
      id TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL,
      contract_ids_json TEXT NOT NULL,
      created_at TEXT NOT NULL,
      printed_at TEXT,
      FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS autocompletion (
      id TEXT PRIMARY KEY,
      type TEXT NOT NULL CHECK (type IN ('address','position','institution')),
      label TEXT NOT NULL,
      salaries TEXT,
      address_keywords TEXT,
      department TEXT,
      commune TEXT,
      order_index INTEGER NOT NULL DEFAULT 0,
      workspace_id TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS autocompletion_workspace_type_idx
      ON autocompletion (workspace_id, type);
  `);

  const ensureColumns = (table: string, columns: Array<{ name: string; sql: string }>) => {
    const info = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name?: string }>;
    for (const column of columns) {
      if (!info.some((item) => item.name === column.name)) {
        db.exec(column.sql);
      }
    }
  };

  ensureColumns("autocompletion", [
    {
      name: "salaries",
      sql: "ALTER TABLE autocompletion ADD COLUMN salaries TEXT;"
    },
    {
      name: "department",
      sql: "ALTER TABLE autocompletion ADD COLUMN department TEXT;"
    },
    {
      name: "commune",
      sql: "ALTER TABLE autocompletion ADD COLUMN commune TEXT;"
    },
    { name: "institution_type", sql: "ALTER TABLE autocompletion ADD COLUMN institution_type TEXT;" },
    { name: "prefix", sql: "ALTER TABLE autocompletion ADD COLUMN prefix TEXT;" },
    { name: "source_url", sql: "ALTER TABLE autocompletion ADD COLUMN source_url TEXT;" },
    { name: "version", sql: "ALTER TABLE autocompletion ADD COLUMN version INTEGER NOT NULL DEFAULT 1;"
    }
  ]);
  ensureColumns("identification", [
    {
      name: "telephone",
      sql: "ALTER TABLE identification ADD COLUMN telephone TEXT;"
    }
  ]);
  ensureColumns("dossiers", [
    {
      name: "parent_id",
      sql: "ALTER TABLE dossiers ADD COLUMN parent_id TEXT REFERENCES dossiers(id) ON DELETE RESTRICT;"
    },
    {
      name: "color",
      sql: "ALTER TABLE dossiers ADD COLUMN color TEXT CHECK (color IS NULL OR color GLOB '#[0-9A-Fa-f][0-9A-Fa-f][0-9A-Fa-f][0-9A-Fa-f][0-9A-Fa-f][0-9A-Fa-f]');"
    },
    {
      name: "status",
      sql: "ALTER TABLE dossiers ADD COLUMN status TEXT NOT NULL DEFAULT 'active';"
    },
    {
      name: "default_duration_months",
      sql: "ALTER TABLE dossiers ADD COLUMN default_duration_months INTEGER;"
    },
    {
      name: "created_by",
      sql: "ALTER TABLE dossiers ADD COLUMN created_by TEXT;"
    }
  ]);
  // Existing folders remain roots. New links are validated at insertion and cannot be changed later.
  db.exec(`
    CREATE INDEX IF NOT EXISTS dossiers_parent_idx ON dossiers(parent_id) WHERE parent_id IS NOT NULL;
    CREATE TRIGGER IF NOT EXISTS dossier_parent_insert BEFORE INSERT ON dossiers
    WHEN NEW.parent_id IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM dossiers WHERE id = NEW.parent_id AND workspace_id = NEW.workspace_id
        AND deleted_at IS NULL AND id <> NEW.id
    )
    BEGIN SELECT RAISE(ABORT, 'Dossier parent introuvable.'); END;
    CREATE TRIGGER IF NOT EXISTS dossier_parent_immutable BEFORE UPDATE OF parent_id, workspace_id ON dossiers
    WHEN NEW.parent_id IS NOT OLD.parent_id OR NEW.workspace_id IS NOT OLD.workspace_id
    BEGIN SELECT RAISE(ABORT, 'Le dossier parent et son espace ne peuvent pas être modifiés.'); END;
    CREATE TRIGGER IF NOT EXISTS dossier_parent_delete BEFORE UPDATE OF deleted_at ON dossiers
    WHEN NEW.deleted_at IS NOT NULL AND EXISTS (
      SELECT 1 FROM dossiers WHERE parent_id = OLD.id AND deleted_at IS NULL
    )
    BEGIN SELECT RAISE(ABORT, 'Ce dossier contient des sous-dossiers.'); END;
  `);
  ensureColumns("contrat", [
    {
      name: "identifier_alerts",
      sql: "ALTER TABLE contrat ADD COLUMN identifier_alerts TEXT NOT NULL DEFAULT '[]';"
    },
    {
      name: "document_alerts",
      sql: "ALTER TABLE contrat ADD COLUMN document_alerts TEXT NOT NULL DEFAULT '[]';"
    },
    {
      name: "commentaire",
      sql: "ALTER TABLE contrat ADD COLUMN commentaire TEXT;"
    },
    {
      name: "created_by",
      sql: "ALTER TABLE contrat ADD COLUMN created_by TEXT;"
    }
  ]);

  const now = nowIso();
  const upsertWorkspace = db.prepare(`
    INSERT INTO workspaces (id, name, created_at, updated_at)
    VALUES (:id, :name, :created_at, :updated_at)
    ON CONFLICT(id) DO UPDATE SET
      name = excluded.name,
      updated_at = excluded.updated_at
  `);

  for (const workspace of WORKSPACES) {
    upsertWorkspace.run({
      id: workspace.id,
      name: workspace.name,
      created_at: now,
      updated_at: now
    });
  }

  const existingAutoCount = db.prepare("SELECT count(*) as c FROM autocompletion WHERE workspace_id = 'workspace_default'").get() as { c: number };
  if (existingAutoCount.c === 0) {
    const addresses = [
        "Port-au-Prince", "Delmas", "Pétion-Ville", "Tabarre", "Croix-des-Bouquets",
        "Carrefour", "Kenscoff", "Gressier", "Léogâne", "Jacmel", "Les Cayes",
        "Cap-Haïtien", "Gonaïves", "Saint-Marc", "Jérémie", "Hinche"
    ];
    const positions = [
        { l: "Agent de Liaison", s: 25000 },
        { l: "Intendant", s: 35000 },
        { l: "Auxiliaire-Infirmière", s: 30000 },
        { l: "Infirmière de Ligne", s: 45000 },
        { l: "Aide-Infirmière", s: 25000 },
        { l: "Médecin", s: 75000 },
        { l: "Technicien de Laboratoire", s: 40000 },
        { l: "Pharmacien", s: 60000 },
        { l: "Sage-Femme", s: 45000 },
        { l: "Assistante Administrative", s: 30000 },
        { l: "Agent de Sécurité", s: 20000 },
        { l: "Chauffeur", s: 25000 },
        { l: "Ménagère", s: 18000 },
        { l: "Cuisinier(ère)", s: 20000 }
    ];
    const institutions = [
        { l: "Hôpital de l'Université d'État d'Haïti (HUEH)", k: ["port-au-prince"] },
        { l: "Sanatorium", k: ["port-au-prince"] },
        { l: "Centre de Santé de Delmas 33", k: ["delmas"] },
        { l: "Centre de Santé de Delmas 75", k: ["delmas"] },
        { l: "Hôpital de la Communauté Haïtienne", k: ["pétion-ville", "petion-ville"] },
        { l: "Centre de Santé de Tabarre", k: ["tabarre"] },
        { l: "Hôpital Universitaire de la Paix", k: ["delmas"] },
        { l: "Centre de Santé de Croix-des-Bouquets", k: ["croix-des-bouquets"] },
        { l: "Hôpital Sainte-Catherine Labouré", k: ["carrefour"] },
        { l: "Centre Hospitalier de Kenscoff", k: ["kenscoff"] },
        { l: "Hôpital Immaculée Conception (Les Cayes)", k: ["les cayes", "cayes"] },
        { l: "Hôpital Justinien (Cap-Haïtien)", k: ["cap-haïtien", "cap-haitien", "cap haïtien"] },
        { l: "Hôpital La Providence (Gonaïves)", k: ["gonaïves", "gonaives"] },
        { l: "Maternité Isaïe Jeanty", k: ["port-au-prince"] },
        { l: "Direction Générale", k: [] },
        { l: "Direction Départementale", k: [] }
    ];

    const insertAuto = db.prepare(`
        INSERT INTO autocompletion (id, type, label, salaries, address_keywords, order_index, workspace_id, created_at, updated_at)
        VALUES (:id, :type, :label, :salaries, :address_keywords, :order_index, :workspace_id, :created_at, :updated_at)
    `);

    addresses.forEach((label, idx) => {
        insertAuto.run({
            id: randomUUID(), type: "address", label, salaries: null, address_keywords: null,
            order_index: idx, workspace_id: "workspace_default", created_at: now, updated_at: now
        });
    });
    positions.forEach((p, idx) => {
        insertAuto.run({
            id: randomUUID(), type: "position", label: p.l, salaries: JSON.stringify([p.s]), address_keywords: null,
            order_index: idx, workspace_id: "workspace_default", created_at: now, updated_at: now
        });
    });
    institutions.forEach((i, idx) => {
        insertAuto.run({
            id: randomUUID(), type: "institution", label: i.l, salaries: null, address_keywords: JSON.stringify(i.k),
            order_index: idx, workspace_id: "workspace_default", created_at: now, updated_at: now
        });
    });
  }

  migrateSalaryText(db, filePath);
  initializeMinisters(db);
  initializeDrafts(db);
  initializeContractLists(db);
  db.exec("UPDATE contrat SET status = 'imprime' WHERE status = 'impression_partiel'");
  db.exec(`CREATE TABLE IF NOT EXISTS private_lot_magnets (
    owner_id TEXT NOT NULL, workspace_id TEXT NOT NULL REFERENCES workspaces(id),
    fiscal_year TEXT NOT NULL, revision TEXT NOT NULL, document TEXT NOT NULL,
    PRIMARY KEY (owner_id, workspace_id, fiscal_year)
  )`);
  cachedDb = db;
  return db;
}

function buildSqlBackupDump(db: DatabaseSync): string {
  const lines: string[] = [];
  const generatedAt = nowIso();

  lines.push("-- Contribution SQLite backup");
  lines.push(`-- Generated at ${generatedAt}`);
  lines.push("PRAGMA foreign_keys=OFF;");
  lines.push("BEGIN TRANSACTION;");

  const schemaRows = db
    .prepare(`
      SELECT type, name, sql
      FROM sqlite_master
      WHERE sql IS NOT NULL
        AND name NOT LIKE 'sqlite_%'
      ORDER BY
        CASE type
          WHEN 'table' THEN 0
          WHEN 'index' THEN 1
          WHEN 'trigger' THEN 2
          WHEN 'view' THEN 3
          ELSE 4
        END,
        name
    `)
    .all() as Array<{
    type: string;
    name: string;
    sql: string;
  }>;

  // Restore data before enabling write guards (notably sealed contract lists).
  for (const row of schemaRows.filter((item) => item.type !== "trigger")) {
    const statement = row.sql.trim();
    if (statement.length) {
      lines.push(`${statement};`);
    }
  }

  const tableRows = db
    .prepare(`
      SELECT name
      FROM sqlite_master
      WHERE type = 'table'
        AND name NOT LIKE 'sqlite_%'
      ORDER BY name
    `)
    .all() as RawRecord[];

  for (const tableRow of tableRows) {
    const tableName = asString(tableRow.name);
    if (!tableName) {
      continue;
    }

    const tableInfo = db
      .prepare(`PRAGMA table_info(${quoteIdentifier(tableName)})`)
      .all() as RawRecord[];
    const columns = tableInfo
      .map((column) => asString(column.name))
      .filter((column) => column.length > 0);

    if (columns.length === 0) {
      continue;
    }

    const selectSql = `SELECT ${columns.map(quoteIdentifier).join(", ")} FROM ${quoteIdentifier(tableName)}`;
    const rows = db.prepare(selectSql).all() as RawRecord[];

    for (const row of rows) {
      const values = columns.map((columnName) => toSqlLiteral(row[columnName]));
      lines.push(
        `INSERT INTO ${quoteIdentifier(tableName)} (${columns
          .map(quoteIdentifier)
          .join(", ")}) VALUES (${values.join(", ")});`
      );
    }
  }

  for (const row of schemaRows.filter((item) => item.type === "trigger")) {
    lines.push(`${row.sql.trim()};`);
  }

  lines.push("COMMIT;");
  lines.push("PRAGMA foreign_keys=ON;");
  lines.push("");

  return lines.join("\n");
}

function buildContractRows(
  workspaceId: string,
  deletionState: "active" | "deleted" = "active"
): ContractRow[] {
  const db = getDb();
  const deletionClause = deletionState === "deleted"
    ? "AND c.deleted_at IS NOT NULL"
    : "AND c.deleted_at IS NULL";
  const rows = db
    .prepare(`
      SELECT
        c.id_contrat, c.ministre_id, c.draft_id,
        c.workspace_id,
        c.dossier_id,
        c.nif,
        c.status,
        c.duree_contrat,
        c.salaire_en_chiffre,
        c.titre,
        c.lieu_affectation,
        c.annee_fiscale,
        c.created_at,
        c.updated_at,
        c.deleted_at,
        c.historique_saisie,
        c.identifier_alerts,
        c.document_alerts,
        c.commentaire,
        c.created_by,
        i.nom,
        i.prenom,
        i.sexe,
        i.ninu,
        i.adresse
      FROM contrat c
      INNER JOIN identification i ON i.nif = c.nif
      WHERE c.workspace_id = :workspace_id
        ${deletionClause}
    `)
    .all({ workspace_id: workspaceId }) as ContractRow[];

  return rows;
}

function buildContractId(
  db: DatabaseSync,
  date = new Date(),
  requestedFiscalYear?: string
): { id: string; fiscalYearLabel: string } {
  const fiscalMatch = /^(\d{4})-(\d{4})$/.exec(requestedFiscalYear?.trim() ?? "");
  const fiscal = fiscalMatch && Number(fiscalMatch[2]) === Number(fiscalMatch[1]) + 1
    ? {
        code: `${fiscalMatch[1].slice(-2)}${fiscalMatch[2].slice(-2)}`,
        label: `${fiscalMatch[1]}-${fiscalMatch[2]}`
      }
    : fiscalYearFor(date);

  const existsStatement = db.prepare("SELECT id_contrat FROM contrat WHERE id_contrat = :id LIMIT 1");
  for (let index = 0; index < 200; index += 1) {
    const suffix = String(randomInt(0, 10000)).padStart(4, "0");
    const candidate = `${fiscal.code}${suffix}`;
    const existing = existsStatement.get({ id: candidate }) as RawRecord | undefined;
    if (!existing) {
      return { id: candidate, fiscalYearLabel: fiscal.label };
    }
  }

  throw new HttpError(500, "Impossible de générer un ID_Contrat unique.");
}

function operatorFromRequest(req: IncomingMessage): AuditActor {
  const raw = req.headers["x-operator-name"];
  let name = "Administrateur";
  if (typeof raw === "string" && raw.trim()) {
    name = raw.trim();
  } else if (Array.isArray(raw)) {
    const first = raw.find((item) => item.trim());
    if (first) {
      name = first.trim();
    }
  }
  const idHeader = req.headers["x-operator-id"];
  const roleHeader = req.headers["x-operator-role"];
  return {
    id: typeof idHeader === "string" ? idHeader : null,
    name,
    role: typeof roleHeader === "string" ? roleHeader : null
  };
}

async function handleRoadmapPages(req: IncomingMessage, res: ServerResponse, db: DatabaseSync, url: URL, method: string) {
  const actor = operatorFromRequest(req);
  const workspace = url.searchParams.get("workspaceId");
  const contracts = url.pathname === `${API_PREFIX}/contracts/roadmaps/pages`;
  const dossier = url.searchParams.get("dossierId");
  const id = url.searchParams.get("id");
  if (!workspace || !actor.id || !["admin", "agent", "controller", "reader"].includes(actor.role ?? "")) {
    throw new HttpError(403, "Connexion requise.");
  }
  if (method === "GET") {
    if (contracts) {
      const where = `FROM contract_roadmaps p WHERE workspace_id = ? AND EXISTS (
        SELECT 1 FROM contrat c JOIN json_each(p.contract_ids) j ON c.id_contrat = j.value
        WHERE c.workspace_id = p.workspace_id AND c.deleted_at IS NULL)`;
      if (id) {
        const row = db.prepare(`SELECT image ${where} AND id = ?`).get(workspace, id);
        if (!row) throw new HttpError(404, "Image introuvable.");
        sendJson(res, 200, row.image);
      } else {
        const rows = db.prepare(`SELECT id, contract_ids ${where} ORDER BY id`).all(workspace);
        sendJson(res, 200, rows.map(row => ({ id: row.id, contract_ids: JSON.parse(asString(row.contract_ids)) })));
      }
      return;
    }
    const scope = `FROM dossier_roadmaps p JOIN dossiers d ON d.id = p.dossier_id
      WHERE d.workspace_id = ? AND d.deleted_at IS NULL`;
    if (id) {
      const row = db.prepare(`SELECT p.image ${scope} AND p.dossier_id = ? AND p.id = ?`).get(workspace, dossier, id);
      if (!row) throw new HttpError(404, "Image introuvable.");
      sendJson(res, 200, row.image);
    } else {
      sendJson(res, 200, db.prepare(`SELECT p.dossier_id, p.id ${scope} ORDER BY p.dossier_id, p.id`).all(workspace));
    }
    return;
  }
  if (method !== "POST") throw new HttpError(405, "Méthode non autorisée.");
  if (actor.role !== "agent" && actor.role !== "admin" && !(contracts && actor.role === "controller")) {
    throw new HttpError(403, "Modification non autorisée.");
  }
  const { pages, contractIds } = await parseBody(req);
  if (contracts) {
    if (!Array.isArray(contractIds) || !contractIds.length || contractIds.some(id => typeof id !== "string") ||
        db.prepare(`SELECT count(*) AS n FROM contrat WHERE workspace_id=? AND deleted_at IS NULL
          AND id_contrat IN (SELECT value FROM json_each(?))`).get(workspace, JSON.stringify(contractIds))?.n !== contractIds.length) {
      throw new HttpError(400, "Sélection de contrats invalide.");
    }
  } else if (!db.prepare("SELECT 1 FROM dossiers WHERE id = ? AND workspace_id = ? AND deleted_at IS NULL").get(dossier, workspace)) {
    throw new HttpError(404, "Dossier introuvable.");
  }
  if (!Array.isArray(pages) || !pages.length) throw new HttpError(400, "Image requise.");
  const insert = db.prepare(contracts
    ? "INSERT INTO contract_roadmaps (workspace_id, id, contract_ids, image) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING"
    : "INSERT INTO dossier_roadmaps (dossier_id, id, image) VALUES (?, ?, ?) ON CONFLICT DO NOTHING");
  db.exec("BEGIN");
  try {
    for (const page of pages) {
      const image = page?.image;
      if (typeof page?.id !== "string" || !page.id || page.id.length > 100 || typeof image !== "string" ||
        image.length > 8388608 || !image.startsWith("/9j/") || Buffer.from(image, "base64").subarray(-2).toString("hex") !== "ffd9") {
        throw new HttpError(400, "Image invalide.");
      }
      if (contracts) insert.run(workspace, page.id, JSON.stringify(contractIds), image);
      else insert.run(dossier, page.id, image);
    }
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
  sendJson(res, 200, true);
}

async function handleLotMagnets(req: IncomingMessage, res: ServerResponse, db: DatabaseSync, url: URL, method: string) {
  const owner = operatorFromRequest(req).id;
  const workspace = url.searchParams.get("workspaceId");
  if (!owner || owner !== url.searchParams.get("userId") || !workspace) throw new HttpError(403, "Compte indisponible.");
  if (method === "GET") {
    const rows = db.prepare(`SELECT fiscal_year, revision, document FROM private_lot_magnets
      WHERE owner_id = ? AND workspace_id = ?`).all(owner, workspace);
    sendJson(res, 200, rows.map(row => ({ ...row, document: JSON.parse(asString(row.document)) })));
    return;
  }
  const body = await parseBody(req);
  const year = asString(body.fiscal_year);
  const revision = asString(body.revision);
  const previous = asString(body.previous);
  const document = body.document as RawRecord;
  if (!/^\d{4}-\d{4}$/.test(year) || !revision || !Array.isArray(document?.ids) || !Array.isArray(document?.magnets))
    throw new HttpError(400, "Aimants invalides.");
  const payload = JSON.stringify(document);
  const result = previous
    ? db.prepare(`UPDATE private_lot_magnets SET revision = ?, document = ?
        WHERE owner_id = ? AND workspace_id = ? AND fiscal_year = ? AND revision = ?`)
      .run(revision, payload, owner, workspace, year, previous)
    : db.prepare(`INSERT INTO private_lot_magnets (owner_id, workspace_id, fiscal_year, revision, document)
        VALUES (?, ?, ?, ?, ?) ON CONFLICT DO NOTHING`).run(owner, workspace, year, revision, payload);
  sendJson(res, 200, Number(result.changes) === 1);
}

async function handleRestrictions(req: IncomingMessage, res: ServerResponse, db: DatabaseSync, url: URL, method: string) {
  const actor = operatorFromRequest(req);
  if (!actor.id || !["admin", "agent", "controller", "reader"].includes(actor.role ?? "")) {
    throw new HttpError(403, "Connexion requise.");
  }
  if (method === "GET") {
    if (url.searchParams.has("count")) {
      sendJson(res, 200, db.prepare("SELECT count(*) AS total FROM restriction_entries").get()?.total);
      return;
    }
    const rows = db.prepare("SELECT nif, nom AS lastName, prenom AS firstName, categorie AS category FROM restriction_entries ORDER BY nif, category_key").all();
    sendJson(res, 200, rows);
    return;
  }
  if (method === "POST") {
    const body = await parseBody(req);
    const legacy = body.kind === undefined;
    const kind = legacy ? "import" : body.kind;
    const items = legacy ? body.rows : body.items;
    const id = asString(body.id);
    if ((!legacy && (!id.trim() || id.length > 150)) || (kind !== "import" && kind !== "change") ||
        !Array.isArray(items) || !items.length || (kind === "import" && items.length > 5000)) {
      throw new HttpError(400, "Lot de restrictions invalide.");
    }
    if (actor.role !== "admin" && (kind === "change" || actor.role !== "agent")) {
      if (legacy) throw new HttpError(403, "Import non autorisé.");
      sendJson(res, 200, "denied");
      return;
    }
    const insert = db.prepare("INSERT INTO restriction_entries (nif, nom, prenom, categorie, category_key) VALUES (?, ?, ?, ?, ?) ON CONFLICT (nif, category_key) DO NOTHING");
    const remove = db.prepare("DELETE FROM restriction_entries WHERE nif = ? AND category_key = ? AND nom = ? AND prenom = ? AND categorie = ?");
    let added = 0;
    let result = "ok";
    db.exec("BEGIN IMMEDIATE");
    try {
      const receipt = !legacy && db.prepare("SELECT result FROM restriction_operations WHERE actor_id = ? AND operation_id = ?").get(actor.id, id);
      if (receipt) {
        result = String(receipt.result);
      } else {
        db.exec("SAVEPOINT restriction_batch");
        if (kind === "change") {
          for (const patch of items) {
            if (!patch?.before || patch.after === undefined) throw new HttpError(400, "Modification invalide.");
            const row = patch.before;
            if (!remove.run(asString(row.nif), asString(row.category).trim().toLowerCase(),
              asString(row.lastName), asString(row.firstName), asString(row.category)).changes) {
              result = "conflict";
              break;
            }
          }
        }
        if (result === "ok") for (const item of items) {
          const row = kind === "change" ? item.after : item;
          if (kind === "change" && row === null) continue;
          const nif = asString(row?.nif);
          const lastName = asString(row?.lastName).trim();
          const firstName = asString(row?.firstName).trim();
          const category = asString(row?.category).trim().normalize("NFC");
          if (!/^\d{3}-\d{3}-\d{3}-\d$/.test(nif) || !lastName || !firstName || !category) throw new HttpError(400, "Ligne de restriction invalide.");
          const count = Number(insert.run(nif, lastName, firstName, category, category.toLowerCase()).changes);
          if (!count && kind === "change") { result = "conflict"; break; }
          added += count;
        }
        if (result === "conflict") db.exec("ROLLBACK TO restriction_batch");
        db.exec("RELEASE restriction_batch");
        if (!legacy) db.prepare("INSERT INTO restriction_operations VALUES (?, ?, ?)").run(actor.id, id, result);
      }
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
    sendJson(res, 200, legacy ? added : result);
    return;
  }
  throw new HttpError(405, "Méthode non autorisée.");
}

// A card may change the person and the contract together. This runs in the
// same transaction as the contract PATCH, including any linked printed rows.
function saveCardIdentity(db: DatabaseSync, body: RawRecord, current: RawRecord, operator: AuditActor, at: string) {
  const next = body.cardIdentity as RawRecord;
  const expected = body.expectedIdentity as RawRecord;
  const workspace = asString(current.workspace_id);
  const oldNif = asString(current.nif);
  const row = db.prepare("SELECT * FROM identification WHERE nif=? AND workspace_id=? AND deleted_at IS NULL")
    .get(oldNif, workspace);
  if (!row || !expected || workspace !== body.workspaceId || workspace !== next.workspaceId ||
      oldNif !== next.id || next.nif !== body.nif) throw new HttpError(409, "La fiche d’identification a changé.");
  const before = mapApplicant(row);
  if (next.phone !== undefined && next.expectedUpdatedAt !== before.updatedAt) {
    throw new HttpError(409, "La fiche d’identification a changé.");
  }
  const phone = next.phone === undefined ? before.phone : asNullableString(next.phone);
  const fields = ["firstName", "lastName", "gender", "nif", "ninu", "address"] as const;
  const changes: AuditChange[] = [];
  for (const field of fields) {
    if ((expected[field] ?? null) !== before[field]) throw new HttpError(409, "La fiche d’identification a changé.");
    const value = asNullableString(next[field]);
    if (!value && field !== "ninu") throw new HttpError(400, "Identité incomplète.");
    if (value !== before[field]) changes.push({ field, previousValue: before[field], newValue: value });
  }
  if (next.gender !== "Homme" && next.gender !== "Femme") throw new HttpError(400, "Le sexe est invalide.");
  const nif = asString(next.nif);
  const ninu = asNullableString(next.ninu);
  if (db.prepare("SELECT 1 FROM identification WHERE nif<>? AND (nif=? OR ninu=?)").get(oldNif, nif, ninu)) {
    throw new HttpError(409, "Ce NIF ou ce NINU appartient déjà à une autre personne.");
  }
  db.prepare(`UPDATE identification SET nif=?, ninu=?, prenom=?, nom=?, sexe=?, adresse=?, telephone=?, updated_at=?
    WHERE nif=? AND workspace_id=?`).run(nif, ninu, asString(next.firstName), asString(next.lastName),
      next.gender, asString(next.address), phone, at, oldNif, workspace);

  const titles = Array.isArray(body.linkedTitles) ? body.linkedTitles as RawRecord[] : [];
  const linked = db.prepare(`SELECT id_contrat, titre, status, historique_saisie FROM contrat
    WHERE workspace_id=? AND nif=? AND id_contrat<>? AND deleted_at IS NULL`).all(workspace, nif, asString(current.id_contrat));
  for (const other of linked) {
    const delta = [...changes];
    let title = asString(other.titre);
    if (before.gender !== next.gender) {
      const match = titles.find(candidate => candidate.id === other.id_contrat);
      if (!match || match.previous !== title || !asString(match.position).trim()) {
        throw new HttpError(409, "Un contrat lié a changé. Actualisez la carte.");
      }
      title = asString(match.position);
      if (title !== other.titre) delta.push({ field: "position", previousValue: asString(other.titre), newValue: title });
    }
    const status = other.status === "imprime" && delta.length ? "correction" : asString(other.status);
    if (status !== other.status) delta.push({ field: "status", previousValue: asString(other.status), newValue: status });
    if (status === other.status && title === other.titre) continue;
    const history = parseHistory(asNullableString(other.historique_saisie));
    appendHistoryEntry(history, operator, "modification", delta, at);
    db.prepare("UPDATE contrat SET titre=?, status=?, historique_saisie=?, updated_at=? WHERE id_contrat=?")
      .run(title, status, JSON.stringify(history), at, other.id_contrat);
  }
  return changes;
}

async function handleSpellingCorrection(req: IncomingMessage, res: ServerResponse, db: DatabaseSync) {
  const actor = operatorFromRequest(req);
  if (!actor.id || !["admin", "agent", "controller"].includes(actor.role ?? "")) {
    throw new HttpError(403, "Modification non autorisée.");
  }
  const body = await parseBody(req);
  const { workspaceId } = body;
  const corrections = body.corrections === undefined ? [body] : body.corrections;
  if (typeof workspaceId !== "string" || !workspaceId.trim() || !Array.isArray(corrections) || !corrections.length) {
    throw new HttpError(400, "Sélection de corrections invalide.");
  }

  type Replacement = { before: string; after: string };
  type ContractTarget = { updatedAt: string; position?: Replacement; assignment?: Replacement };
  const targets = new Map<string, ContractTarget>();
  const references = new Map<string, Replacement & { type: string }>();
  for (const correction of corrections) {
    const { field, original, proposed, contracts: selected, referenceIds }: RawRecord = correction ?? {};
    if ((field !== "position" && field !== "assignment") || !asString(original).trim() || !asString(proposed).trim() ||
        !Array.isArray(selected) || !Array.isArray(referenceIds) || (!selected.length && !referenceIds.length)) {
      throw new HttpError(400, "Sélection ou correction invalide.");
    }
    if (referenceIds.length && actor.role !== "admin") {
      throw new HttpError(403, "Modification du catalogue réservée aux administrateurs.");
    }
    const before = asString(original).normalize("NFC");
    const after = asString(proposed).trim().normalize("NFC");
    const type = field === "position" ? "position" : "institution";
    if (before === after || (type === "institution" && referenceIds.length && after.length > 250)) {
      throw new HttpError(400, "Correction invalide.");
    }
    for (const item of selected) {
      const id = asString(item?.id);
      const updatedAt = asString(item?.updatedAt);
      const target: ContractTarget = targets.get(id) ?? { updatedAt };
      if (!id.trim() || !updatedAt || target[field]) throw new HttpError(400, "Sélection de contrats invalide.");
      if (target.updatedAt !== updatedAt) throw new HttpError(409, "Un contrat a changé. Actualisez les propositions.");
      target[field] = { before, after };
      targets.set(id, target);
    }
    for (const id of referenceIds) {
      if (!asString(id).trim() || references.has(id)) throw new HttpError(400, "Sélection de références invalide.");
      references.set(id, { type, before, after });
    }
  }

  db.exec("BEGIN IMMEDIATE");
  try {
    const timestamp = nowIso();
    const read = db.prepare(`SELECT c.titre AS position, c.lieu_affectation AS assignment, c.updated_at,
        c.status, c.historique_saisie, l.sealed_at
      FROM contrat c LEFT JOIN contract_list_members m ON m.contract_id = c.id_contrat
      LEFT JOIN contract_lists l ON l.id = m.list_id
      WHERE c.id_contrat = ? AND c.workspace_id = ? AND c.deleted_at IS NULL`);
    const bulk = body.bulk === true || corrections.length > 1 || targets.size > 1;
    const edits = Array.from(targets, ([id, target]) => {
      const row = read.get(id, workspaceId);
      if (!row || row.updated_at !== target.updatedAt) throw new HttpError(409, "Un contrat a changé. Actualisez les propositions.");
      if (row.sealed_at != null) throw new HttpError(409, "Un contrat appartient à un lot scellé.");
      const changes: AuditChange[] = [];
      for (const field of ["position", "assignment"] as const) {
        const replacement = target[field];
        if (!replacement) continue;
        const previousValue = asString(row[field]);
        if (previousValue.normalize("NFC") !== replacement.before) {
          throw new HttpError(409, "Un contrat a changé. Actualisez les propositions.");
        }
        changes.push({ field, previousValue, newValue: replacement.after });
      }
      const nextStatus = !bulk && row.status === "imprime" ? "correction" : asString(row.status);
      if (nextStatus !== row.status) changes.push({ field: "status", previousValue: "imprime", newValue: nextStatus });
      const contractHistory = parseHistory(asNullableString(row.historique_saisie));
      appendHistoryEntry(contractHistory, actor, "modification", changes, timestamp);
      return { id, position: target.position?.after ?? row.position, assignment: target.assignment?.after ?? row.assignment,
        nextStatus, audit: JSON.stringify(contractHistory) };
    });

    // Compare the final catalogue, including collisions between selected proposals.
    if (references.size) {
      const entries = db.prepare("SELECT id, type, label FROM autocompletion WHERE workspace_id = ? AND type IN ('institution','position')")
        .all(workspaceId);
      const names = new Map<string, boolean>();
      let matched = 0;
      for (const entry of entries) {
        const patch = references.get(asString(entry.id));
        const current = asString(entry.label).normalize("NFC");
        if (patch) {
          if (entry.type !== patch.type || current !== patch.before) {
            throw new HttpError(409, "Le catalogue a changé. Actualisez les propositions.");
          }
          matched++;
        }
        const label = patch?.after ?? current;
        const key = entry.type === "institution" ? "i:" + normalizeInstitution(label) : "p:" + label;
        if (names.has(key) && (patch || names.get(key))) {
          throw new HttpError(409, entry.type === "institution" ? "Cette institution existe déjà." : "Cette fonction existe déjà.");
        }
        names.set(key, !!patch);
      }
      if (matched !== references.size) throw new HttpError(409, "Le catalogue a changé. Actualisez les propositions.");
    }

    const update = db.prepare(`UPDATE contrat SET titre = ?, lieu_affectation = ?, status = ?, historique_saisie = ?, updated_at = ?
      WHERE id_contrat = ? AND workspace_id = ? AND deleted_at IS NULL`);
    for (const edit of edits) {
      update.run(edit.position, edit.assignment, edit.nextStatus, edit.audit, timestamp, edit.id, workspaceId);
    }
    // A regular institution rename also updates unselected contracts.
    const rename = db.prepare(`UPDATE autocompletion SET label = ?, version = version + 1, updated_at = ?
      WHERE id = ? AND workspace_id = ? AND type = ?`);
    references.forEach((patch, id) => rename.run(patch.after, timestamp, id, workspaceId, patch.type));
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
  sendJson(res, 200, { contracts: targets.size, references: references.size });
}

async function handleTagAssignments(req: IncomingMessage, res: ServerResponse, db: DatabaseSync) {
  const { workspaceId, contractIds, tagId, action } = await parseBody(req);
  if (!asString(workspaceId) || !asString(tagId) || !Array.isArray(contractIds) ||
      contractIds.some(id => !asString(id)) || (action !== "add" && action !== "remove")) {
    throw new HttpError(400, "Sélection de Post-it invalide.");
  }
  db.exec("BEGIN IMMEDIATE");
  try {
    const rows = db.prepare(`SELECT id_contrat FROM contrat
      WHERE workspace_id = ? AND deleted_at IS NULL AND id_contrat IN (SELECT value FROM json_each(?))
        AND EXISTS (SELECT 1 FROM tags WHERE id = ? AND workspace_id = contrat.workspace_id
          AND (deleted_at IS NULL OR ? = 'remove'))`)
      .all(asString(workspaceId), JSON.stringify(contractIds), asString(tagId), action);
    const saved = rows.map(row => row.id_contrat);
    if (action === "add") {
      db.prepare(`INSERT OR IGNORE INTO contract_tags (contract_id, tag_id, created_at)
        SELECT value, ?, ? FROM json_each(?)`).run(asString(tagId), nowIso(), JSON.stringify(saved));
    } else {
      db.prepare("DELETE FROM contract_tags WHERE tag_id = ? AND contract_id IN (SELECT value FROM json_each(?))")
        .run(asString(tagId), JSON.stringify(saved));
    }
    db.exec("COMMIT");
    sendJson(res, 200, saved);
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

async function handleApiRequest(req: IncomingMessage, res: ServerResponse) {
  const db = getDb();
  const method = (req.method ?? "GET").toUpperCase();
  const url = new URL(req.url ?? "/", "http://localhost");
  const pathname = url.pathname;

  if (method === "OPTIONS") {
    sendJson(res, 200, { ok: true });
    return;
  }

  if (pathname === `${API_PREFIX}/health` && method === "GET") {
    sendJson(res, 200, { ok: true, provider: "sqlite", path: getDbFilePath() });
    return;
  }

  if (pathname === `${API_PREFIX}/drafts`) {
    if (method === "GET") { sendJson(res, 200, readDrafts(db)); return; }
    if (method === "POST") {
      const input = await parseBody(req);
      sendJson(res, 200, manageDrafts(db, input, operatorFromRequest(req).role));
      return;
    }
  }

  if (pathname === `${API_PREFIX}/restrictions`) {
    return handleRestrictions(req, res, db, url, method);
  }

  if (pathname === `${API_PREFIX}/spelling` && method === "POST") {
    return handleSpellingCorrection(req, res, db);
  }

  if (pathname === `${API_PREFIX}/ministers`) {
    if (method === "GET") { sendJson(res, 200, readMinisters(db)); return; }
    if (method === "POST") {
      const input = await parseBody(req);
      sendJson(res, 200, manageMinisters(db, input, operatorFromRequest(req).role));
      return;
    }
  }

  if (pathname === `${API_PREFIX}/backup/sql` && method === "GET") {
    const dump = buildSqlBackupDump(db);
    const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
    const filename = `contribution-backup-${timestamp}.sql`;

    res.statusCode = 200;
    res.setHeader("Content-Type", "application/sql; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    res.setHeader("Cache-Control", "no-store");
    res.end(dump);
    return;
  }

  if (pathname === `${API_PREFIX}/workspaces` && method === "GET") {
    const rows = db
      .prepare(`
        SELECT id, name, created_at, updated_at, deleted_at
        FROM workspaces
        WHERE deleted_at IS NULL
        ORDER BY created_at ASC
      `)
      .all() as RawRecord[];

    sendJson(res, 200, rows.map((row) => ({
      id: asString(row.id),
      name: asString(row.name),
      createdAt: asString(row.created_at),
      updatedAt: asString(row.updated_at),
      deletedAt: asNullableString(row.deleted_at)
    })));
    return;
  }

  if (pathname === `${API_PREFIX}/lot-magnets` && (method === "GET" || method === "POST")) {
    return handleLotMagnets(req, res, db, url, method);
  }
  if (pathname === `${API_PREFIX}/lists` && method === "GET") {
    sendJson(res, 200, readContractLists(db, url.searchParams.get("workspaceId") ?? ""));
    return;
  }
  if (pathname === `${API_PREFIX}/lists` && method === "POST") {
    const body = await parseBody(req);
    const id = mutateContractList(db, asString(body.workspaceId), body, operatorFromRequest(req));
    sendJson(res, 200, id);
    return;
  }

  if (pathname === `${API_PREFIX}/tags` && method === "GET") {
    const workspaceId = url.searchParams.get("workspaceId")?.trim() || "";
    if (!workspaceId) {
      throw new HttpError(400, "workspaceId est obligatoire.");
    }

    const rows = db
      .prepare(`
        SELECT *
        FROM tags
        WHERE workspace_id = :workspace_id
          AND deleted_at IS NULL
        ORDER BY name COLLATE NOCASE ASC
      `)
      .all({ workspace_id: workspaceId }) as TagRow[];

    sendJson(res, 200, rows.map(mapTag));
    return;
  }

  if (pathname === `${API_PREFIX}/tags` && method === "POST") {
    const body = await parseBody(req);
    const workspaceId = asString(body.workspaceId);
    const name = normalizeTagName(asString(body.name));
    const color = asString(body.color).trim() || tagColor(name);

    if (!workspaceId || !name) {
      throw new HttpError(400, "workspaceId et nom du Post-it sont obligatoires.");
    }

    const existing = db
      .prepare(`
        SELECT *
        FROM tags
        WHERE workspace_id = :workspace_id
          AND name = :name COLLATE NOCASE
          AND deleted_at IS NULL
        LIMIT 1
      `)
      .get({ workspace_id: workspaceId, name }) as TagRow | undefined;
    if (existing) {
      sendJson(res, 200, mapTag(existing));
      return;
    }

    const timestamp = nowIso();
    const id = randomUUID();
    db.prepare(`
      INSERT INTO tags (
        id,
        workspace_id,
        name,
        color,
        created_at,
        updated_at,
        deleted_at,
        created_by
      ) VALUES (
        :id,
        :workspace_id,
        :name,
        :color,
        :created_at,
        :updated_at,
        NULL,
        :created_by
      )
    `).run({
      id,
      workspace_id: workspaceId,
      name,
      color,
      created_at: timestamp,
      updated_at: timestamp,
      created_by: asNullableString(body.createdBy)
    });

    const row = db.prepare("SELECT * FROM tags WHERE id = :id").get({ id }) as TagRow;
    sendJson(res, 200, mapTag(row));
    return;
  }

  if (pathname === `${API_PREFIX}/tags/assignments` && method === "POST") {
    return handleTagAssignments(req, res, db);
  }

  if (pathname === `${API_PREFIX}/tags/assign` && method === "POST") {
    const body = await parseBody(req);
    const workspaceId = asString(body.workspaceId);
    const contractId = asString(body.contractId);
    const tagId = asString(body.tagId);
    if (!workspaceId || !contractId || !tagId) {
      throw new HttpError(400, "workspaceId, contractId et tagId sont obligatoires.");
    }

    const contract = db
      .prepare(`
        SELECT id_contrat
        FROM contrat
        WHERE id_contrat = :contract_id
          AND workspace_id = :workspace_id
          AND deleted_at IS NULL
        LIMIT 1
      `)
      .get({ contract_id: contractId, workspace_id: workspaceId }) as RawRecord | undefined;
    const tag = db
      .prepare(`
        SELECT id
        FROM tags
        WHERE id = :tag_id
          AND workspace_id = :workspace_id
          AND deleted_at IS NULL
        LIMIT 1
      `)
      .get({ tag_id: tagId, workspace_id: workspaceId }) as RawRecord | undefined;
    if (!contract || !tag) {
      throw new HttpError(404, "Contrat ou Post-it introuvable.");
    }

    db.prepare(`
      INSERT OR IGNORE INTO contract_tags (contract_id, tag_id, created_at)
      VALUES (:contract_id, :tag_id, :created_at)
    `).run({
      contract_id: contractId,
      tag_id: tagId,
      created_at: nowIso()
    });

    sendJson(res, 200, { ok: true });
    return;
  }

  if (pathname === `${API_PREFIX}/tags/remove` && method === "POST") {
    const body = await parseBody(req);
    const workspaceId = asString(body.workspaceId);
    const contractId = asString(body.contractId);
    const tagId = asString(body.tagId);
    if (!workspaceId || !contractId || !tagId) {
      throw new HttpError(400, "workspaceId, contractId et tagId sont obligatoires.");
    }

    db.prepare(`
      DELETE FROM contract_tags
      WHERE contract_id = :contract_id
        AND tag_id = :tag_id
        AND EXISTS (
          SELECT 1
          FROM contrat c
          WHERE c.id_contrat = contract_tags.contract_id
            AND c.workspace_id = :workspace_id
        )
    `).run({
      contract_id: contractId,
      tag_id: tagId,
      workspace_id: workspaceId
    });

    sendJson(res, 200, { ok: true });
    return;
  }

  if (pathname === `${API_PREFIX}/applicants` && method === "GET") {
    const workspaceId = asString(url.searchParams.get("workspaceId"));
    if (!workspaceId) {
      throw new HttpError(400, "workspaceId est obligatoire.");
    }
    const rows = db
      .prepare(`
        SELECT *
        FROM identification
        WHERE workspace_id = :workspace_id
          AND deleted_at IS NULL
        ORDER BY created_at DESC
      `)
      .all({ workspace_id: workspaceId }) as RawRecord[];
    sendJson(res, 200, rows.map(mapApplicant));
    return;
  }

  if (pathname === `${API_PREFIX}/applicants/find-many` && method === "POST") {
    const body = await parseBody(req);
    const workspaceId = asString(body.workspaceId);
    const nifs = Array.isArray(body.nifs)
      ? Array.from(new Set(body.nifs.map(asString).map((value) => value.trim()).filter(Boolean)))
      : [];
    const ninus = Array.isArray(body.ninus)
      ? Array.from(new Set(body.ninus.map(asString).map((value) => value.trim()).filter(Boolean)))
      : [];
    if (!workspaceId) {
      throw new HttpError(400, "workspaceId est obligatoire.");
    }
    if (nifs.length === 0 && ninus.length === 0) {
      sendJson(res, 200, []);
      return;
    }

    const params: Record<string, string> = { workspace_id: workspaceId };
    const filters: string[] = [];
    if (nifs.length > 0) {
      const placeholders = nifs.map((nif, index) => {
        const key = `nif_${index}`;
        params[key] = nif;
        return `:${key}`;
      });
      filters.push(`nif IN (${placeholders.join(", ")})`);
    }
    if (ninus.length > 0) {
      const placeholders = ninus.map((ninu, index) => {
        const key = `ninu_${index}`;
        params[key] = ninu;
        return `:${key}`;
      });
      filters.push(`ninu IN (${placeholders.join(", ")})`);
    }

    const rows = db
      .prepare(`
        SELECT *
        FROM identification
        WHERE workspace_id = :workspace_id
          AND (${filters.join(" OR ")})
      `)
      .all(params) as RawRecord[];
    sendJson(res, 200, rows.map(mapApplicant));
    return;
  }

  if (pathname === `${API_PREFIX}/applicants/upsert` && method === "POST") {
    const body = await parseBody(req);
    const workspaceId = asString(body.workspaceId) || "workspace_default";
    const existingId = asNullableString(body.id);
    const nif = asNullableString(body.nif);
    const ninu = asNullableString(body.ninu);
    const hasPhone = Object.prototype.hasOwnProperty.call(body, "phone");
    const phone = asNullableString(body.phone);
    const gender = asString(body.gender) as "Homme" | "Femme";
    const firstName = asString(body.firstName).trim();
    const lastName = asString(body.lastName).trim();
    const address = asString(body.address).trim();

    if (!nif) {
      throw new HttpError(400, "Le NIF est obligatoire pour la table identification.");
    }
    if (!gender || (gender !== "Homme" && gender !== "Femme")) {
      throw new HttpError(400, "Le sexe est invalide.");
    }
    if (!firstName || !lastName || !address) {
      throw new HttpError(400, "Nom, prénom et adresse sont obligatoires.");
    }

    const timestamp = nowIso();
    const byNif = db
      .prepare(`
        SELECT *
        FROM identification
        WHERE nif = :nif
          AND deleted_at IS NULL
        LIMIT 1
      `)
      .get({ nif }) as RawRecord | undefined;

    const byNinu = ninu
      ? ((db
          .prepare(`
            SELECT *
            FROM identification
            WHERE ninu = :ninu
              AND deleted_at IS NULL
            LIMIT 1
          `)
          .get({ ninu }) as RawRecord | undefined) ?? undefined)
      : undefined;

    if (byNif && byNinu && asString(byNif.nif) !== asString(byNinu.nif)) {
      throw new HttpError(
        400,
        "Conflit: ce NIF et ce NINU appartiennent à deux enregistrements différents."
      );
    }

    const byExistingId = existingId
      ? (db
          .prepare(`
            SELECT *
            FROM identification
            WHERE nif = :nif
              AND deleted_at IS NULL
            LIMIT 1
          `)
          .get({ nif: existingId }) as RawRecord | undefined)
      : undefined;
    const target = byExistingId ?? byNif ?? byNinu;
    if (body.expectedUpdatedAt !== undefined && (!target || target.workspace_id !== workspaceId || (target.updated_at || target.created_at) !== body.expectedUpdatedAt)) throw new HttpError(409, "La fiche d’identification a changé.");

    if (target) {
      const previousNif = asString(target.nif);
      if (previousNif !== nif) {
        const nifOwner = db
          .prepare(`
            SELECT nif
            FROM identification
            WHERE nif = :nif
              AND deleted_at IS NULL
            LIMIT 1
          `)
          .get({ nif }) as RawRecord | undefined;
        if (nifOwner && asString(nifOwner.nif) !== previousNif) {
          throw new HttpError(400, "Ce NIF existe déjà.");
        }
      }

      db.prepare(`
        UPDATE identification
        SET nif = :new_nif,
            nom = :nom,
            prenom = :prenom,
            sexe = :sexe,
            ninu = :ninu,
            telephone = :telephone,
            adresse = :adresse,
            workspace_id = :workspace_id,
            updated_at = :updated_at,
            deleted_at = NULL
        WHERE nif = :old_nif
      `).run({
        new_nif: nif,
        nom: lastName,
        prenom: firstName,
        sexe: gender,
        ninu,
        telephone: hasPhone ? phone : asNullableString(target.telephone),
        adresse: address,
        workspace_id: workspaceId,
        updated_at: timestamp,
        old_nif: previousNif
      });
    } else {
      db.prepare(`
        INSERT INTO identification (
          nif,
          nom,
          prenom,
          sexe,
          ninu,
          telephone,
          adresse,
          workspace_id,
          created_at,
          updated_at
        ) VALUES (
          :nif,
          :nom,
          :prenom,
          :sexe,
          :ninu,
          :telephone,
          :adresse,
          :workspace_id,
          :created_at,
          :updated_at
        )
      `).run({
        nif,
        nom: lastName,
        prenom: firstName,
        sexe: gender,
        ninu,
        telephone: phone,
        adresse: address,
        workspace_id: workspaceId,
        created_at: timestamp,
        updated_at: timestamp
      });
    }

    const saved = db
      .prepare("SELECT * FROM identification WHERE nif = :nif LIMIT 1")
      .get({ nif }) as RawRecord;

    sendJson(res, 200, mapApplicant(saved));
    return;
  }

  if (pathname === `${API_PREFIX}/applicants/soft-delete` && method === "POST") {
    const body = await parseBody(req);
    const id = asString(body.id);
    const workspaceId = asString(body.workspaceId);
    if (!id || !workspaceId) {
      throw new HttpError(400, "id et workspaceId sont obligatoires.");
    }
    db.prepare(`
      UPDATE identification
      SET deleted_at = :deleted_at,
          updated_at = :updated_at
      WHERE nif = :nif
        AND workspace_id = :workspace_id
    `).run({
      deleted_at: nowIso(),
      updated_at: nowIso(),
      nif: id,
      workspace_id: workspaceId
    });
    sendJson(res, 200, { ok: true });
    return;
  }

  if (pathname === `${API_PREFIX}/applicants/find` && method === "GET") {
    const workspaceId = asString(url.searchParams.get("workspaceId"));
    const nif = asNullableString(url.searchParams.get("nif"));
    const ninu = asNullableString(url.searchParams.get("ninu"));

    if (!workspaceId) {
      throw new HttpError(400, "workspaceId est obligatoire.");
    }

    if (!nif && !ninu) {
      sendJson(res, 200, null);
      return;
    }

    const row = db
      .prepare(`
        SELECT *
        FROM identification
        WHERE workspace_id = :workspace_id
          AND deleted_at IS NULL
          AND (
            (:nif IS NOT NULL AND nif = :nif)
            OR (:ninu IS NOT NULL AND ninu = :ninu)
          )
        LIMIT 1
      `)
      .get({ workspace_id: workspaceId, nif, ninu }) as RawRecord | undefined;

    sendJson(res, 200, row ? mapApplicant(row) : null);
    return;
  }

  const applicantByIdMatch = pathname.match(/^\/api\/local\/applicants\/([^/]+)$/);
  if (applicantByIdMatch && method === "GET") {
    const nif = decodeURIComponent(applicantByIdMatch[1]);
    const row = db
      .prepare(`
        SELECT *
        FROM identification
        WHERE nif = :nif
          AND deleted_at IS NULL
        LIMIT 1
      `)
      .get({ nif }) as RawRecord | undefined;

    sendJson(res, 200, row ? mapApplicant(row) : null);
    return;
  }

  if (pathname === `${API_PREFIX}/dossiers/roadmaps/pages` || pathname === `${API_PREFIX}/contracts/roadmaps/pages`) {
    return handleRoadmapPages(req, res, db, url, method);
  }

  if (pathname === `${API_PREFIX}/dossiers` && method === "GET") {
    const workspaceId = asString(url.searchParams.get("workspaceId"));
    if (!workspaceId) {
      throw new HttpError(400, "workspaceId est obligatoire.");
    }

    const rows = db
      .prepare(`
        SELECT *
        FROM dossiers
        WHERE workspace_id = :workspace_id
          AND deleted_at IS NULL
        ORDER BY created_at DESC
      `)
      .all({ workspace_id: workspaceId }) as RawRecord[];

    sendJson(res, 200, rows.map(mapDossier));
    return;
  }

  if (pathname === `${API_PREFIX}/dossiers` && method === "POST") {
    const body = await parseBody(req);
    const workspaceId = asString(body.workspaceId) || "workspace_default";
    const name = asString(body.name).trim();
    if (!name) {
      throw new HttpError(400, "Le nom du dossier est obligatoire.");
    }
    const parentId = asNullableString(body.parentId);
    if (body.parentId != null && (!parentId || !db.prepare(
      "SELECT 1 FROM dossiers WHERE id = ? AND workspace_id = ? AND deleted_at IS NULL"
    ).get(parentId, workspaceId))) {
      throw new HttpError(400, "Dossier parent introuvable.");
    }

    const existing = db
      .prepare(`
        SELECT *
        FROM dossiers
        WHERE workspace_id = :workspace_id
          AND deleted_at IS NULL
          AND lower(name) = lower(:name)
        LIMIT 1
      `)
      .get({ workspace_id: workspaceId, name }) as RawRecord | undefined;

    if (existing) {
      if (asNullableString(existing.parent_id) !== parentId) {
        throw new HttpError(409, "Un dossier avec ce nom existe déjà dans cet espace.");
      }
      sendJson(res, 200, mapDossier(existing));
      return;
    }

    const timestamp = nowIso();
    const id = asString(body.id) || randomUUID();

    db.prepare(`
      INSERT INTO dossiers (
        id,
        workspace_id,
        parent_id,
        color,
        id_contrat,
        name,
        status,
        is_ephemeral,
        priority,
        contract_target_count,
        comment,
        deadline_date,
        focal_point,
        roadmap_sheet_number,
        default_duration_months,
        created_at,
        updated_at,
        created_by
      ) VALUES (
        :id,
        :workspace_id,
        :parent_id,
        :color,
        NULL,
        :name,
        :status,
        :is_ephemeral,
        :priority,
        :contract_target_count,
        :comment,
        :deadline_date,
        :focal_point,
        :roadmap_sheet_number,
        :default_duration_months,
        :created_at,
        :updated_at,
        :created_by
      )
    `).run({
      id,
      workspace_id: workspaceId,
      parent_id: parentId,
      color: dossierColor(body.color),
      name,
      status: asString(body.status) === "classified" ? "classified" : "active",
      is_ephemeral: body.isEphemeral ? 1 : 0,
      priority: asString(body.priority) === "urgence" ? "urgence" : "normal",
      contract_target_count: Math.max(0, asInteger(body.contractTargetCount, 0)),
      comment: asNullableString(body.comment),
      deadline_date: asNullableString(body.deadlineDate),
      focal_point: asNullableString(body.focalPoint),
      roadmap_sheet_number: asNullableString(body.roadmapSheetNumber),
      default_duration_months:
        body.defaultDurationMonths === null || body.defaultDurationMonths === undefined
          ? null
          : Math.max(1, asInteger(body.defaultDurationMonths, 0)) || null,
      created_at: timestamp,
      updated_at: timestamp,
      created_by: asNullableString(body.createdBy)
    });

    const created = db
      .prepare("SELECT * FROM dossiers WHERE id = :id LIMIT 1")
      .get({ id }) as RawRecord;

    sendJson(res, 200, mapDossier(created));
    return;
  }

  if (pathname === `${API_PREFIX}/dossiers/delete` && method === "POST") {
    const body = await parseBody(req);
    const id = asString(body.id);
    const workspaceId = asString(body.workspaceId);
    if (!id || !workspaceId) {
      throw new HttpError(400, "id et workspaceId sont obligatoires.");
    }
    if (db.prepare("SELECT 1 FROM dossiers WHERE parent_id = ? AND workspace_id = ? AND deleted_at IS NULL")
      .get(id, workspaceId)) {
      throw new HttpError(409, "Ce dossier contient des sous-dossiers.");
    }

    const timestamp = nowIso();

    const dossierDeletion = db
      .prepare(`
        UPDATE dossiers
        SET deleted_at = :timestamp,
            updated_at = :timestamp
        WHERE id = :id
          AND workspace_id = :workspace_id
          AND deleted_at IS NULL
      `)
      .run({
        timestamp,
        id,
        workspace_id: workspaceId
      });

    if ((dossierDeletion.changes ?? 0) === 0) {
      sendJson(res, 200, 0);
      return;
    }

    const unassigned = db
      .prepare(`
        UPDATE contrat
        SET dossier_id = NULL,
            historique_saisie = CASE WHEN ${needsInitialEditTime}
              THEN json_insert(historique_saisie, '$.initialModifiedAt', updated_at) ELSE historique_saisie END,
            updated_at = :timestamp
        WHERE workspace_id = :workspace_id
          AND deleted_at IS NULL
          AND dossier_id = :dossier_id
      `)
      .run({
        timestamp,
        workspace_id: workspaceId,
        dossier_id: id
      });

    sendJson(res, 200, unassigned.changes ?? 0);
    return;
  }

  const dossierByIdMatch = pathname.match(/^\/api\/local\/dossiers\/([^/]+)$/);
  if (dossierByIdMatch && method === "GET") {
    const id = decodeURIComponent(dossierByIdMatch[1]);
    const row = db
      .prepare(`
        SELECT *
        FROM dossiers
        WHERE id = :id
          AND deleted_at IS NULL
        LIMIT 1
      `)
      .get({ id }) as RawRecord | undefined;

    sendJson(res, 200, row ? mapDossier(row) : null);
    return;
  }

  if (dossierByIdMatch && method === "PATCH") {
    const id = decodeURIComponent(dossierByIdMatch[1]);
    const body = await parseBody(req);
    const workspaceId = asString(body.workspaceId);

    const current = db
      .prepare(`
        SELECT *
        FROM dossiers
        WHERE id = :id
          AND workspace_id = :workspace_id
          AND deleted_at IS NULL
        LIMIT 1
      `)
      .get({ id, workspace_id: workspaceId }) as RawRecord | undefined;

    if (!current) {
      throw new HttpError(404, "Dossier introuvable.");
    }
    if (body.parentId !== undefined && body.parentId !== current.parent_id) {
      throw new HttpError(400, "Le dossier parent ne peut pas être modifié.");
    }

    const nextNameRaw = asNullableString(body.name);
    const nextName = nextNameRaw ?? asString(current.name);
    if (!nextName) {
      throw new HttpError(400, "Le nom du dossier est obligatoire.");
    }

    const duplicate = db
      .prepare(`
        SELECT id
        FROM dossiers
        WHERE workspace_id = :workspace_id
          AND id <> :id
          AND deleted_at IS NULL
          AND lower(name) = lower(:name)
        LIMIT 1
      `)
      .get({
        workspace_id: workspaceId,
        id,
        name: nextName
      }) as RawRecord | undefined;

    if (duplicate) {
      throw new HttpError(400, "Un dossier avec ce nom existe déjà.");
    }

    const timestamp = nowIso();
    db.prepare(`
      UPDATE dossiers
      SET name = :name,
          color = :color,
          status = :status,
          is_ephemeral = :is_ephemeral,
          priority = :priority,
          contract_target_count = :contract_target_count,
          comment = :comment,
          deadline_date = :deadline_date,
          focal_point = :focal_point,
          roadmap_sheet_number = :roadmap_sheet_number,
          default_duration_months = :default_duration_months,
          updated_at = :updated_at
      WHERE id = :id
    `).run({
      id,
      name: nextName,
      color: body.color === undefined ? asNullableString(current.color) : dossierColor(body.color),
      status:
        body.status !== undefined
          ? asString(body.status) === "classified"
            ? "classified"
            : "active"
          : asString(current.status) === "classified"
            ? "classified"
            : "active",
      is_ephemeral:
        body.isEphemeral !== undefined
          ? (body.isEphemeral ? 1 : 0)
          : Number(current.is_ephemeral) === 1
            ? 1
            : 0,
      priority:
        body.priority !== undefined
          ? asString(body.priority) === "urgence"
            ? "urgence"
            : "normal"
          : asString(current.priority) === "urgence"
            ? "urgence"
            : "normal",
      contract_target_count:
        body.contractTargetCount !== undefined
          ? Math.max(0, asInteger(body.contractTargetCount, 0))
          : Math.max(0, asInteger(current.contract_target_count, 0)),
      comment:
        body.comment !== undefined
          ? asNullableString(body.comment)
          : asNullableString(current.comment),
      deadline_date:
        body.deadlineDate !== undefined
          ? asNullableString(body.deadlineDate)
          : asNullableString(current.deadline_date),
      focal_point:
        body.focalPoint !== undefined
          ? asNullableString(body.focalPoint)
          : asNullableString(current.focal_point),
      roadmap_sheet_number:
        body.roadmapSheetNumber !== undefined
          ? asNullableString(body.roadmapSheetNumber)
          : asNullableString(current.roadmap_sheet_number),
      default_duration_months:
        body.defaultDurationMonths !== undefined
          ? body.defaultDurationMonths === null
            ? null
            : Math.max(1, asInteger(body.defaultDurationMonths, 0)) || null
          : asInteger(current.default_duration_months, 0) || null,
      updated_at: timestamp
    });

    const updated = db
      .prepare("SELECT * FROM dossiers WHERE id = :id LIMIT 1")
      .get({ id }) as RawRecord;

    sendJson(res, 200, mapDossier(updated));
    return;
  }

  if (pathname === `${API_PREFIX}/contracts/list` && method === "POST") {
    const body = await parseBody(req);
    const payload = body as ContractListPayload;
    const workspaceId = asString(payload.workspaceId);

    if (!workspaceId) {
      throw new HttpError(400, "workspaceId est obligatoire.");
    }

    const page = Math.max(1, asInteger(payload.page, 1));
    const pageSize = Math.max(1, asInteger(payload.pageSize, 10));

    let items = buildContractRows(
      workspaceId,
      payload.deletionState === "deleted" ? "deleted" : "active"
    ).map(mapContract);

    if (payload.includeIds) {
      const included = new Set(payload.includeIds);
      items = items.filter((item) => included.has(item.id));
    }
    if (payload.excludeIds?.length) {
      const excluded = new Set(payload.excludeIds);
      items = items.filter((item) => !excluded.has(item.id));
    }
    if (payload.onlyMine && payload.userId) {
      items = items.filter((item) => item.createdBy === payload.userId);
    }

    if (payload.createdByIds?.length) {
      const creators = new Set(payload.createdByIds);
      items = items.filter((item) => Boolean(item.createdBy && creators.has(item.createdBy)));
    }

    if (payload.query?.trim()) {
      const q = payload.query.trim();
      items = items.filter((item) => contractMatchesQuery(item, q));
    }

    if (payload.status && payload.status.length) {
      const statuses = new Set(Array.isArray(payload.status) ? payload.status : [payload.status]);
      items = items.filter((item) => statuses.has(item.status));
    }

    if (payload.dossierId !== undefined) {
      const targetDossier = payload.dossierId ?? null;
      items = items.filter((item) => (item.dossierId ?? null) === targetDossier);
    }

    if (payload.dossierIds === "any") {
      items = items.filter((item) => item.dossierId != null);
    } else if (payload.dossierIds) {
      const dossierIds = new Set(payload.dossierIds);
      items = items.filter((item) => item.dossierId != null && dossierIds.has(item.dossierId));
    }

    const tagIds = new Set(payload.tagId ? [payload.tagId] : payload.tagIds);
    if (tagIds.size) {
      items = items.filter((item) => item.tags.some((tag) => tagIds.has(tag.id)));
    }

    if (payload.assignments && payload.assignments.length > 0) {
      items = items.filter((item) => payload.assignments!.includes(item.assignment));
    }

    if (payload.positions && payload.positions.length > 0) {
      items = items.filter((item) => payload.positions!.includes(item.position));
    }

    if (payload.durations?.length) {
      items = items.filter((item) => payload.durations!.includes(item.durationMonths));
    }

    if (payload.fiscalYear) {
      items = items.filter(contract => {
        const createdAt = toValidDate(contract.createdAt) ?? new Date();
        const startYear = createdAt.getMonth() >= 9 ? createdAt.getFullYear() : createdAt.getFullYear() - 1;
        const match = /^(\d{4})-(\d{4})$/.exec(contract.annee_fiscale?.trim() ?? "");
        const year = match && Number(match[2]) === Number(match[1]) + 1
          ? contract.annee_fiscale!.trim() : `${startYear}-${startYear + 1}`;
        return year === payload.fiscalYear;
      });
    }

    if (payload.dateFilterMode && payload.dateFilterMode !== "all") {
      items = items.filter((contract) =>
        matchesContractDateFilter(
            {
              createdAt: contract.createdAt,
              updatedAt: contract.updatedAt,
              durationMonths: contract.durationMonths,
              annee_fiscale: contract.annee_fiscale
          },
          payload.dateFilterMode,
          {
            dayDateInput: payload.dateFilterDate,
            rangeStartInput: payload.dateFilterStart,
            rangeEndInput: payload.dateFilterEnd
          }
        )
      );
    }

    const total = items.length;
    items = sortContracts(items, payload.sort);
    const start = payload.offset ?? (page - 1) * pageSize;
    const paged = payload.all ? items : items.slice(start, start + pageSize);

    sendJson(res, 200, {
      items: paged,
      total,
      page,
      pageSize
    });
    return;
  }

  if (pathname === `${API_PREFIX}/contracts/by-ids` && method === "POST") {
    const body = await parseBody(req);
    const workspaceId = asString(body.workspaceId);
    const ids = Array.isArray(body.ids) ? body.ids.map((item) => asString(item)).filter(Boolean) : [];

    if (!workspaceId) {
      throw new HttpError(400, "workspaceId est obligatoire.");
    }

    if (ids.length === 0) {
      sendJson(res, 200, []);
      return;
    }

    const idSet = new Set(ids);
    const items = buildContractRows(workspaceId)
      .map(mapContract)
      .filter((item) => idSet.has(item.id));

    sendJson(res, 200, items);
    return;
  }

  if (pathname === `${API_PREFIX}/contracts` && method === "POST") {
    const body = await parseBody(req);
    const workspaceId = asString(body.workspaceId) || "workspace_default";
    const nif = asNullableString(body.nif);

    if (!nif) {
      throw new HttpError(400, "Le NIF est obligatoire pour créer un contrat.");
    }

    const identification = db
      .prepare(`
        SELECT *
        FROM identification
        WHERE nif = :nif
          AND deleted_at IS NULL
        LIMIT 1
      `)
      .get({ nif }) as RawRecord | undefined;

    if (!identification) {
      throw new HttpError(400, "Aucune fiche identification trouvée pour ce NIF.");
    }

    const durationMonths = readContractDuration(body.durationMonths === undefined ? 12 : body.durationMonths);
    const salaryNumber = asNumber(body.salaryNumber, 0);
    const position = asString(body.position).trim();
    const assignment = asString(body.assignment).trim();
    const status = asString(body.status).trim() || "saisie";

    if (!position || !assignment) {
      throw new HttpError(400, "Titre et lieu d'affectation sont obligatoires.");
    }

    if (!ALLOWED_STATUSES.has(status)) {
      throw new HttpError(400, "Statut de contrat invalide.");
    }

    const timestamp = nowIso();
    const requestedFiscalYear = asString(body.annee_fiscale).trim();
    const { id, fiscalYearLabel } = buildContractId(db, new Date(), requestedFiscalYear);
    const fiscalYear = fiscalYearLabel;
    const operator = operatorFromRequest(req);

    const history: HistoryPayload = {
      version: 2,
      createdAt: timestamp,
      createdBy: operator,
      entries: []
    };

    db.prepare(`
      INSERT INTO contrat (
        id_contrat,
        ministre_id,
        draft_id,
        nif,
        duree_contrat,
        annee_fiscale,
        salaire_en_chiffre,
        titre,
        lieu_affectation,
        historique_saisie,
        identifier_alerts,
        document_alerts,
        commentaire,
        created_by,
        workspace_id,
        dossier_id,
        status,
        created_at,
        updated_at,
        deleted_at
      ) VALUES (
        :id_contrat,
        :ministre_id,
        :draft_id,
        :nif,
        :duree_contrat,
        :annee_fiscale,
        :salaire_en_chiffre,
        :titre,
        :lieu_affectation,
        :historique_saisie,
        :identifier_alerts,
        :document_alerts,
        :commentaire,
        :created_by,
        :workspace_id,
        :dossier_id,
        :status,
        :created_at,
        :updated_at,
        NULL
      )
    `).run({
      id_contrat: id,
      ministre_id: selectContractMinister(db, asNullableString(body.ministerId)),
      draft_id: selectContractDraft(db, asNullableString(body.draftId)),
      nif,
      duree_contrat: durationMonths,
      annee_fiscale: fiscalYear,
      salaire_en_chiffre: salaryNumber,
      titre: position,
      lieu_affectation: assignment,
      historique_saisie: JSON.stringify(history),
      identifier_alerts: JSON.stringify(readIdentifierAlerts(body.identifierAlerts ?? [])),
      document_alerts: JSON.stringify(readDocumentAlerts(body.documentAlerts ?? [])),
      commentaire: asNullableString(body.commentaire),
      created_by: asNullableString(body.createdBy) ?? operator.id ?? null,
      workspace_id: workspaceId,
      dossier_id: asNullableString(body.dossierId),
      status,
      created_at: timestamp,
      updated_at: timestamp
    });

    const createdRow = db
      .prepare(`
        SELECT
          c.id_contrat, c.ministre_id, c.draft_id,
          c.workspace_id,
          c.dossier_id,
          c.nif,
          c.status,
          c.duree_contrat,
          c.salaire_en_chiffre,
          c.titre,
          c.lieu_affectation,
          c.annee_fiscale,
          c.created_at,
          c.updated_at,
          c.deleted_at,
          c.historique_saisie,
          c.identifier_alerts,
          c.document_alerts,
          c.commentaire,
          c.created_by,
          i.nom,
          i.prenom,
          i.sexe,
          i.ninu,
          i.adresse
        FROM contrat c
        INNER JOIN identification i ON i.nif = c.nif
        WHERE c.id_contrat = :id
        LIMIT 1
      `)
      .get({ id }) as ContractRow;

    sendJson(res, 200, mapContract(createdRow));
    return;
  }

  if (pathname === `${API_PREFIX}/contracts/assign-dossier` && method === "POST") {
    const body = await parseBody(req);
    const workspaceId = asString(body.workspaceId);
    const contractIds = Array.isArray(body.contractIds)
      ? body.contractIds.map((item) => asString(item)).filter(Boolean)
      : [];

    if (!workspaceId) {
      throw new HttpError(400, "workspaceId est obligatoire.");
    }

    if (contractIds.length === 0) {
      sendJson(res, 200, 0);
      return;
    }

    const timestamp = nowIso();
    const dossierId = asNullableString(body.dossierId);
    const operator = operatorFromRequest(req);
    const statement = db.prepare(`
      UPDATE contrat
      SET dossier_id = :dossier_id,
          historique_saisie = :historique_saisie,
          updated_at = :updated_at
      WHERE id_contrat = :id_contrat
        AND workspace_id = :workspace_id
        AND deleted_at IS NULL
    `);

    let updatedCount = 0;
    for (const contractId of contractIds) {
      const current = db.prepare(`
        SELECT dossier_id, historique_saisie, updated_at
        FROM contrat
        WHERE id_contrat = :id_contrat
          AND workspace_id = :workspace_id
          AND deleted_at IS NULL
      `).get({
        id_contrat: contractId,
        workspace_id: workspaceId
      }) as RawRecord | undefined;
      if (!current) continue;
      const previousDossierId = asNullableString(current.dossier_id);
      if (previousDossierId === dossierId) continue;
      const history = parseHistory(asNullableString(current.historique_saisie));
      appendHistoryEntry(history, operator, "dossier", [{
        field: "dossierId",
        previousValue: previousDossierId,
        newValue: dossierId
      }], timestamp, asString(current.updated_at));
      const result = statement.run({
        dossier_id: dossierId,
        historique_saisie: JSON.stringify(history),
        updated_at: timestamp,
        id_contrat: contractId,
        workspace_id: workspaceId
      });
      updatedCount += Number(result.changes ?? 0);
    }

    sendJson(res, 200, updatedCount);
    return;
  }

  if (pathname === `${API_PREFIX}/contracts/update-status` && method === "POST") {
    const body = await parseBody(req);
    const workspaceId = asString(body.workspaceId);
    const contractIds = Array.isArray(body.contractIds)
      ? body.contractIds.map((item) => asString(item)).filter(Boolean)
      : [];
    const status = asString(body.status);

    if (!workspaceId) {
      throw new HttpError(400, "workspaceId est obligatoire.");
    }

    if (contractIds.length === 0) {
      sendJson(res, 200, 0);
      return;
    }

    if (!ALLOWED_STATUSES.has(status)) {
      throw new HttpError(400, "Statut invalide.");
    }

    const timestamp = nowIso();
    const operator = operatorFromRequest(req);
    const statement = db.prepare(`
      UPDATE contrat
      SET status = :status,
          historique_saisie = :historique_saisie,
          updated_at = :updated_at
      WHERE id_contrat = :id_contrat
        AND workspace_id = :workspace_id
        AND deleted_at IS NULL
    `);

    let updatedCount = 0;
    for (const contractId of contractIds) {
      const current = db.prepare(`
        SELECT status, historique_saisie, updated_at
        FROM contrat
        WHERE id_contrat = :id_contrat
          AND workspace_id = :workspace_id
          AND deleted_at IS NULL
      `).get({
        id_contrat: contractId,
        workspace_id: workspaceId
      }) as RawRecord | undefined;
      if (!current) continue;
      const previousStatus = asString(current.status);
      if (previousStatus === status) continue;
      const history = parseHistory(asNullableString(current.historique_saisie));
      appendHistoryEntry(history, operator, "status", [{
        field: "status",
        previousValue: previousStatus,
        newValue: status
      }], timestamp, asString(current.updated_at));
      const result = statement.run({
        status,
        historique_saisie: JSON.stringify(history),
        updated_at: timestamp,
        id_contrat: contractId,
        workspace_id: workspaceId
      });
      updatedCount += Number(result.changes ?? 0);
    }

    sendJson(res, 200, updatedCount);
    return;
  }

  if (pathname === `${API_PREFIX}/contracts/update-duration` && method === "POST") {
    const body = await parseBody(req);
    const workspaceId = asString(body.workspaceId);
    const contractIds = Array.isArray(body.contractIds)
      ? body.contractIds.map((item) => asString(item)).filter(Boolean)
      : [];
    const durationMonths = readContractDuration(body.durationMonths === undefined ? 12 : body.durationMonths);

    if (!workspaceId) {
      throw new HttpError(400, "workspaceId est obligatoire.");
    }

    if (contractIds.length === 0) {
      sendJson(res, 200, 0);
      return;
    }

    const timestamp = nowIso();
    const operator = operatorFromRequest(req);
    const statement = db.prepare(`
      UPDATE contrat
      SET duree_contrat = :duree_contrat,
          status = :status,
          historique_saisie = :historique_saisie,
          updated_at = :updated_at
      WHERE id_contrat = :id_contrat
        AND workspace_id = :workspace_id
        AND deleted_at IS NULL
    `);

    let updatedCount = 0;
    for (const contractId of contractIds) {
      const current = db.prepare(`
        SELECT duree_contrat, status, historique_saisie
        FROM contrat
        WHERE id_contrat = :id_contrat
          AND workspace_id = :workspace_id
          AND deleted_at IS NULL
      `).get({
        id_contrat: contractId,
        workspace_id: workspaceId
      }) as RawRecord | undefined;
      if (!current) continue;
      const previousDuration = asInteger(current.duree_contrat, 12);
      if (previousDuration === durationMonths) continue;
      const history = parseHistory(asNullableString(current.historique_saisie));
      const changes: AuditChange[] = [{
        field: "durationMonths",
        previousValue: previousDuration,
        newValue: durationMonths
      }];
      const status = current.status === "imprime" ? "correction" : asString(current.status);
      if (status !== current.status) changes.push({ field: "status", previousValue: "imprime", newValue: status });
      appendHistoryEntry(history, operator, "duration", changes, timestamp);
      const result = statement.run({
        duree_contrat: durationMonths,
        status,
        historique_saisie: JSON.stringify(history),
        updated_at: timestamp,
        id_contrat: contractId,
        workspace_id: workspaceId
      });
      updatedCount += Number(result.changes ?? 0);
    }

    sendJson(res, 200, updatedCount);
    return;
  }

  if (pathname === `${API_PREFIX}/contracts/soft-delete` && method === "POST") {
    const body = await parseBody(req);
    const id = asString(body.id);
    const workspaceId = asString(body.workspaceId);

    if (!id || !workspaceId) {
      throw new HttpError(400, "id et workspaceId sont obligatoires.");
    }

    const timestamp = nowIso();
    const current = db.prepare(`
      SELECT historique_saisie, updated_at, created_at
      FROM contrat
      WHERE id_contrat = :id_contrat
        AND workspace_id = :workspace_id
        AND deleted_at IS NULL
    `).get({
      id_contrat: id,
      workspace_id: workspaceId
    }) as RawRecord | undefined;
    if (body.expectedUpdatedAt !== undefined && (!current || (current.updated_at || current.created_at) !== body.expectedUpdatedAt)) throw new HttpError(409, "Le contrat a changé.");
    const history = parseHistory(asNullableString(current?.historique_saisie));
    appendHistoryEntry(history, operatorFromRequest(req), "deletion", [], timestamp);
    db.prepare(`
      UPDATE contrat
      SET deleted_at = :deleted_at,
          historique_saisie = :historique_saisie,
          updated_at = :updated_at
      WHERE id_contrat = :id_contrat
        AND workspace_id = :workspace_id
        AND deleted_at IS NULL
    `).run({
      deleted_at: timestamp,
      historique_saisie: JSON.stringify(history),
      updated_at: timestamp,
      id_contrat: id,
      workspace_id: workspaceId
    });

    sendJson(res, 200, { ok: true });
    return;
  }

  if (pathname === `${API_PREFIX}/contracts/restore` && method === "POST") {
    const operator = operatorFromRequest(req);
    if (operator.role !== "admin") throw new HttpError(403, "Restauration réservée aux administrateurs.");
    const body = await parseBody(req);
    const id = asString(body.id);
    const workspaceId = asString(body.workspaceId);
    if (!id || !workspaceId) throw new HttpError(400, "id et workspaceId sont obligatoires.");

    db.exec("BEGIN IMMEDIATE");
    try {
      const contract = db.prepare(`
        SELECT nif, annee_fiscale, deleted_at, historique_saisie FROM contrat
        WHERE id_contrat = ? AND workspace_id = ? AND deleted_at IS NOT NULL
      `).get(id, workspaceId);
      if (!contract) throw new HttpError(409, "Ce contrat n’est plus dans la corbeille. Actualisez la page.");
      const duplicate = db.prepare(`
        SELECT id_contrat FROM contrat WHERE workspace_id = ? AND nif = ? AND annee_fiscale = ? AND deleted_at IS NULL
      `).get(workspaceId, contract.nif, contract.annee_fiscale);
      if (duplicate) throw new HttpError(409, `Le contrat ${duplicate.id_contrat} est déjà actif pour ce NIF et cette année fiscale.`);
      const timestamp = nowIso();
      const history = parseHistory(asNullableString(contract.historique_saisie));
      appendHistoryEntry(history, operator, "restoration", [{
        field: "deletedAt", previousValue: asString(contract.deleted_at), newValue: null
      }], timestamp);
      db.prepare(`
        UPDATE contrat SET deleted_at = NULL, historique_saisie = ?, updated_at = ?
        WHERE id_contrat = ? AND workspace_id = ? AND deleted_at IS NOT NULL
      `).run(JSON.stringify(history), timestamp, id, workspaceId);
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
    sendJson(res, 200, { ok: true });
    return;
  }

  if (pathname === `${API_PREFIX}/contracts/permanent-delete` && method === "POST") {
    if (operatorFromRequest(req).role !== "admin") {
      throw new HttpError(403, "Suppression définitive réservée aux administrateurs.");
    }
    const body = await parseBody(req);
    const id = asString(body.id);
    const workspaceId = asString(body.workspaceId);
    if (!id || !workspaceId) throw new HttpError(400, "id et workspaceId sont obligatoires.");

    const result = db.prepare(`
      DELETE FROM contrat
      WHERE id_contrat = :id
        AND workspace_id = :workspace_id
        AND deleted_at IS NOT NULL
    `).run({ id, workspace_id: workspaceId });
    if (result.changes === 0) {
      throw new HttpError(409, "Ce contrat n’est plus dans la corbeille. Actualisez la page.");
    }
    sendJson(res, 200, { ok: true });
    return;
  }

  const contractByIdMatch = pathname.match(/^\/api\/local\/contracts\/([^/]+)$/);
  if (contractByIdMatch && method === "GET") {
    const id = decodeURIComponent(contractByIdMatch[1]);

    const row = db
      .prepare(`
        SELECT
          c.id_contrat, c.ministre_id, c.draft_id,
          c.workspace_id,
          c.dossier_id,
          c.nif,
          c.status,
          c.duree_contrat,
          c.salaire_en_chiffre,
          c.titre,
          c.lieu_affectation,
          c.annee_fiscale,
          c.created_at,
          c.updated_at,
          c.deleted_at,
          c.historique_saisie,
          c.identifier_alerts,
          c.document_alerts,
          c.commentaire,
          c.created_by,
          i.nom,
          i.prenom,
          i.sexe,
          i.ninu,
          i.adresse
        FROM contrat c
        INNER JOIN identification i ON i.nif = c.nif
        WHERE c.id_contrat = :id
          AND c.deleted_at IS NULL
        LIMIT 1
      `)
      .get({ id }) as ContractRow | undefined;

    sendJson(res, 200, row ? mapContract(row) : null);
    return;
  }

  if (contractByIdMatch && method === "PATCH") {
    const id = decodeURIComponent(contractByIdMatch[1]);
    const body = await parseBody(req);

    const current = db
      .prepare(`
        SELECT *
        FROM contrat
        WHERE id_contrat = :id
          AND deleted_at IS NULL
        LIMIT 1
      `)
      .get({ id }) as RawRecord | undefined;

    if (!current) {
      throw new HttpError(404, "Contrat introuvable.");
    }

    if (body.expectedUpdatedAt !== undefined && (current.updated_at || current.created_at) !== body.expectedUpdatedAt) throw new HttpError(409, "Le contrat a changé.");

    if (body.draftId !== undefined && body.draftId !== current.draft_id) throw new HttpError(400, "Le draft d’un contrat existant ne peut pas être remplacé.");

    const nextNif = asNullableString(body.nif) ?? asString(current.nif);
    if (!nextNif) {
      throw new HttpError(400, "Le NIF est obligatoire.");
    }

    const linkedIdentification = db
      .prepare(`
        SELECT nif
        FROM identification
        WHERE nif = :nif
          AND deleted_at IS NULL
        LIMIT 1
      `)
      .get({ nif: body.cardIdentity ? asString(current.nif) : nextNif }) as RawRecord | undefined;

    if (!linkedIdentification) {
      throw new HttpError(400, "Aucune fiche identification trouvée pour ce NIF.");
    }

    let nextStatus =
      body.status !== undefined ? asString(body.status) : asString(current.status);
    if (!ALLOWED_STATUSES.has(nextStatus)) {
      throw new HttpError(400, "Statut de contrat invalide.");
    }

    const nextDuration =
      body.durationMonths !== undefined
        ? readContractDuration(body.durationMonths)
        : asInteger(current.duree_contrat, 12);

    const nextSalaryNumber =
      body.salaryNumber !== undefined
        ? asNumber(body.salaryNumber, 0)
        : asNumber(current.salaire_en_chiffre, 0);

    const nextTitle =
      body.position !== undefined
        ? asString(body.position).trim()
        : asString(current.titre);

    const nextAssignment =
      body.assignment !== undefined
        ? asString(body.assignment).trim()
        : asString(current.lieu_affectation);

    if (!nextTitle || !nextAssignment) {
      throw new HttpError(400, "Titre et lieu d'affectation sont obligatoires.");
    }

    const nextDossierId =
      body.dossierId !== undefined
        ? asNullableString(body.dossierId)
        : asNullableString(current.dossier_id);
    const previousIdentifiers = JSON.parse(asString(current.identifier_alerts));
    const nextIdentifiers = body.identifierAlerts === undefined ? previousIdentifiers : readIdentifierAlerts(body.identifierAlerts);
    const previousAlerts = JSON.parse(asString(current.document_alerts));
    const nextAlerts = body.documentAlerts === undefined ? previousAlerts : readDocumentAlerts(body.documentAlerts);
    const nextComment =
      body.commentaire !== undefined
        ? asNullableString(body.commentaire)
        : asNullableString(current.commentaire);

    const nextCreatedAt = body.createdAt === undefined ? asString(current.created_at) : toValidDate(asString(body.createdAt))?.toISOString();
    if (!nextCreatedAt) throw new HttpError(400, "Date de création invalide.");
    const timestamp = nowIso();
    const operator = operatorFromRequest(req);
    const history = parseHistory(asNullableString(current.historique_saisie));

    const changes: AuditChange[] = [];
    const addChange = (field: string, previousValue: AuditValue, newValue: AuditValue) => {
      if (previousValue !== newValue) {
        changes.push({ field, previousValue, newValue });
      }
    };
    addChange("identifierAlerts", describeIdentifierAlerts(previousIdentifiers), describeIdentifierAlerts(nextIdentifiers));
    addChange("documentAlerts", describeDocumentAlerts(previousAlerts), describeDocumentAlerts(nextAlerts));
    addChange("createdAt", asString(current.created_at), nextCreatedAt);
    if (!body.cardIdentity) addChange("nif", asString(current.nif), nextNif);
    addChange("durationMonths", asInteger(current.duree_contrat, 12), nextDuration);
    addChange("salaryNumber", asNumber(current.salaire_en_chiffre, 0), nextSalaryNumber);
    addChange("position", asString(current.titre), nextTitle);
    addChange("assignment", asString(current.lieu_affectation), nextAssignment);
    const nextFiscalYear = body.annee_fiscale !== undefined ? asNullableString(body.annee_fiscale) : asNullableString(current.annee_fiscale);
    if (body.cardIdentity) db.exec("BEGIN IMMEDIATE");
    try {
      if (body.cardIdentity) changes.push(...saveCardIdentity(db, body, current, operator, timestamp));
      if (current.status === "imprime" && (nextFiscalYear !== asNullableString(current.annee_fiscale) ||
          changes.some(change => change.field !== "identifierAlerts" && change.field !== "documentAlerts"))) {
        nextStatus = "correction";
      }
      addChange("status", asString(current.status), nextStatus);
      addChange(
        "dossierId",
        asNullableString(current.dossier_id),
        nextDossierId
      );
      addChange(
        "commentaire",
        asNullableString(current.commentaire),
        nextComment
      );
      const action =
        changes.length === 1 && changes[0].field === "status"
          ? "status"
          : changes.length === 1 && changes[0].field === "dossierId"
            ? "dossier"
            : changes.length === 1 && changes[0].field === "durationMonths"
              ? "duration"
              : changes.length === 1 && changes[0].field === "commentaire"
                ? "comment"
                : "modification";
      appendHistoryEntry(history, operator, action, changes, timestamp, asString(current.updated_at));

      db.prepare(`
        UPDATE contrat
        SET nif = :nif,
            duree_contrat = :duree_contrat,
            salaire_en_chiffre = :salaire_en_chiffre,
            titre = :titre,
            lieu_affectation = :lieu_affectation,
            historique_saisie = :historique_saisie,
            identifier_alerts = :identifier_alerts,
            document_alerts = :document_alerts,
            commentaire = :commentaire,
            dossier_id = :dossier_id,
            status = :status,
            annee_fiscale = :annee_fiscale,
            created_at = :created_at,
            updated_at = :updated_at
        WHERE id_contrat = :id_contrat
      `).run({
        id_contrat: id,
        nif: nextNif,
        duree_contrat: nextDuration,
        salaire_en_chiffre: nextSalaryNumber,
        titre: nextTitle,
        lieu_affectation: nextAssignment,
        historique_saisie: JSON.stringify(history),
        identifier_alerts: JSON.stringify(nextIdentifiers),
        document_alerts: JSON.stringify(nextAlerts),
        commentaire: nextComment,
        dossier_id: nextDossierId,
        status: nextStatus,
        annee_fiscale: nextFiscalYear,
        created_at: nextCreatedAt,
        updated_at: timestamp
      });

      if (body.cardIdentity) db.exec("COMMIT");
    } catch (error) {
      if (body.cardIdentity) db.exec("ROLLBACK");
      throw error;
    }

    const updatedRow = db
      .prepare(`
        SELECT
          c.id_contrat, c.ministre_id, c.draft_id,
          c.workspace_id,
          c.dossier_id,
          c.nif,
          c.status,
          c.duree_contrat,
          c.salaire_en_chiffre,
          c.titre,
          c.lieu_affectation,
          c.annee_fiscale,
          c.created_at,
          c.updated_at,
          c.deleted_at,
          c.historique_saisie,
          c.identifier_alerts,
          c.document_alerts,
          c.commentaire,
          c.created_by,
          i.nom,
          i.prenom,
          i.sexe,
          i.ninu,
          i.adresse
        FROM contrat c
        INNER JOIN identification i ON i.nif = c.nif
        WHERE c.id_contrat = :id
        LIMIT 1
      `)
      .get({ id }) as ContractRow;

    sendJson(res, 200, mapContract(updatedRow));
    return;
  }

  if (pathname === `${API_PREFIX}/print-jobs` && method === "POST") {
    const body = await parseBody(req);
    const workspaceId = asString(body.workspaceId);
    const contractIds = Array.isArray(body.contractIds)
      ? body.contractIds.map((item) => asString(item)).filter(Boolean)
      : [];

    if (!workspaceId) {
      throw new HttpError(400, "workspaceId est obligatoire.");
    }

    const timestamp = nowIso();
    const id = randomUUID();

    db.prepare(`
      INSERT INTO contract_print_jobs (
        id,
        workspace_id,
        contract_ids_json,
        created_at,
        printed_at
      ) VALUES (
        :id,
        :workspace_id,
        :contract_ids_json,
        :created_at,
        :printed_at
      )
    `).run({
      id,
      workspace_id: workspaceId,
      contract_ids_json: JSON.stringify(contractIds),
      created_at: timestamp,
      printed_at: timestamp
    });

    sendJson(res, 200, {
      id,
      workspaceId,
      contractIds,
      createdAt: timestamp,
      printedAt: timestamp
    });
    return;
  }

  if (pathname === `${API_PREFIX}/institutions` && method === "DELETE") {
    const actor = operatorFromRequest(req);
    if (actor.role !== 'admin') throw new HttpError(403, 'Suppression réservée aux administrateurs.');
    const body = await parseBody(req);
    const workspaceId = asString(body.workspaceId);
    const id = asString(body.id);
    if (!workspaceId || !id || !Number.isInteger(body.version)) throw new HttpError(400, 'Données invalides.');
    const result = db.prepare("DELETE FROM autocompletion WHERE id=? AND workspace_id=? AND type='institution' AND version=?")
      .run(id, workspaceId, Number(body.version));
    if (Number(result.changes) !== 1) throw new HttpError(409, 'Cette institution a changé. Rechargez la liste.');
    sendJson(res, 200, { id });
    return;
  }

  if (pathname === `${API_PREFIX}/institutions` && method === "POST") {
    const actor = operatorFromRequest(req);
    if (actor.role !== 'admin') throw new HttpError(403, 'Modification réservée aux administrateurs.');
    const body = await parseBody(req);
    const workspaceId = asString(body.workspaceId);
    const entry = body.entry as InstitutionSuggestion;
    if (!workspaceId || !entry || typeof entry.id !== 'string' || typeof entry.label !== 'string') throw new HttpError(400,'Données invalides.');
    const rows = db.prepare("SELECT * FROM autocompletion WHERE workspace_id=? AND type='institution'").all(workspaceId) as RawRecord[];
    try { validateInstitution(entry,rows.map(r => ({id:asString(r.id),label:asString(r.label),addressKeywords:[],order:0}))); }
    catch(e) { throw new HttpError(400,e instanceof Error ? e.message : 'Données invalides.'); }
    const previous = db.prepare('SELECT * FROM autocompletion WHERE id=?').get(entry.id) as RawRecord | undefined;
    if (previous && (previous.workspace_id !== workspaceId || previous.type !== 'institution')) throw new HttpError(403,'Institution inaccessible.');
    if (Number(previous?.version ?? 0) !== entry.version) throw new HttpError(409,'Cette institution a changé. Rechargez la liste.');
    const label = entry.label.trim();
    const prefix = entry.prefix === undefined ? asNullableString(previous?.prefix) : entry.prefix?.trim() || null;
    const timestamp = nowIso();
    const version = (entry.version ?? 0)+1;
    const order = previous ? Number(previous.order_index) : rows.reduce((m,r) => Math.max(m,Number(r.order_index)), -1)+1;
    db.exec('BEGIN TRANSACTION');
    try {
      if (previous) {
        db.prepare('UPDATE autocompletion SET label=?,prefix=?,department=?,commune=?,institution_type=?,source_url=?,version=?,updated_at=? WHERE id=?').run(label,prefix,entry.department ?? null,entry.commune ?? null,entry.institutionType ?? null,entry.source ?? null,version,timestamp,entry.id);
        if (previous.label !== label) {
          const contracts = db.prepare('SELECT id_contrat,historique_saisie FROM contrat WHERE workspace_id=? AND lieu_affectation=?').all(workspaceId,asString(previous.label)) as RawRecord[];
          const update = db.prepare('UPDATE contrat SET lieu_affectation=?,historique_saisie=?,updated_at=? WHERE id_contrat=?');
          for (const contract of contracts) {
            const history = parseHistory(asNullableString(contract.historique_saisie));
            appendHistoryEntry(history,actor,'modification',[{field:'assignment',previousValue:asString(previous.label),newValue:label}],timestamp);
            update.run(label,JSON.stringify(history),timestamp,asString(contract.id_contrat));
          }
        }
      } else {
        db.prepare("INSERT INTO autocompletion(id,type,label,prefix,department,commune,institution_type,source_url,version,address_keywords,order_index,workspace_id,created_at,updated_at) VALUES (?,'institution',?,?,?,?,?,?,?,?,?,?,?,?)").run(entry.id,label,prefix,entry.department ?? null,entry.commune ?? null,entry.institutionType ?? null,entry.source ?? null,version,JSON.stringify(entry.addressKeywords ?? []),order,workspaceId,timestamp,timestamp);
      }
      db.exec('COMMIT');
    } catch(e) { db.exec('ROLLBACK'); throw e; }
    let keywords: string[]=[];
    try { keywords=previous ? JSON.parse(asString(previous.address_keywords) || '[]') : entry.addressKeywords; } catch {}
    sendJson(res,200,{...entry,label,prefix,addressKeywords:keywords,order,version});
    return;
  }

  if (pathname === `${API_PREFIX}/autocompletion` && method === "GET") {
    const searchParams = url.searchParams;
    const workspaceId = searchParams.get("workspaceId") || "workspace_default";
    const rows = db.prepare("SELECT * FROM autocompletion WHERE workspace_id = :workspaceId ORDER BY order_index ASC").all({ workspaceId }) as RawRecord[];
    
    const result = {
      addresses: [] as any[],
      positions: [] as any[],
      institutions: [] as any[]
    };

    rows.forEach(row => {
      if (row.type === "address") {
        result.addresses.push({ id: row.id, label: row.label, order: row.order_index });
      } else if (row.type === "position") {
        let salaries: number[] = [];
        try {
          if (row.salaries) {
            salaries = JSON.parse(asString(row.salaries));
          } else if (row.salaries_json) {
            // Backward compatibility during migration
            salaries = JSON.parse(asString(row.salaries_json));
          } else if (row.default_salary) {
            salaries = [asNumber(row.default_salary)];
          }
        } catch {}
        result.positions.push({ 
          id: row.id, 
          label: row.label, 
          salaries,
          order: row.order_index 
        });
      } else if (row.type === "institution") {
        let kw = [];
        try { kw = JSON.parse(asString(row.address_keywords) || "[]"); } catch {}
        result.institutions.push({
          id: row.id,
          label: row.label,
          prefix: row.prefix || null,
          department: row.department || null,
          commune: row.commune || null,
          institutionType: row.institution_type || null,
          source: row.source_url || null,
          version: Number(row.version ?? 1),
          addressKeywords: kw,
          order: row.order_index
        });
      }
    });

    sendJson(res, 200, result);
    return;
  }

  if (pathname === `${API_PREFIX}/autocompletion/sync` && method === "POST") {
    const body = await parseBody(req);
    const workspaceId = asString(body.workspaceId) || "workspace_default";
    const data = body.data as any;
    if (!data || !workspaceId) throw new HttpError(400, "Données invalides.");

    const now = nowIso();

    db.exec("BEGIN TRANSACTION;");
    try {
      db.prepare("DELETE FROM autocompletion WHERE workspace_id = :workspaceId").run({ workspaceId });
      const insertAuto = db.prepare(`
        INSERT INTO autocompletion (id, type, label, salaries, address_keywords, department, commune, order_index, workspace_id, created_at, updated_at)
        VALUES (:id, :type, :label, :salaries, :address_keywords, :department, :commune, :order_index, :workspace_id, :created_at, :updated_at)
      `);
      
      if (Array.isArray(data.addresses)) {
        data.addresses.forEach((a: any, idx: number) => {
          insertAuto.run({ id: a.id || randomUUID(), type: "address", label: a.label, salaries: null, address_keywords: null, department: null, commune: null, order_index: typeof a.order === 'number' ? a.order : idx, workspace_id: workspaceId, created_at: now, updated_at: now });
        });
      }
      if (Array.isArray(data.positions)) {
        data.positions.forEach((p: any, idx: number) => {
          const salaries = Array.isArray(p.salaries) ? p.salaries : (p.defaultSalary ? [p.defaultSalary] : []);
          insertAuto.run({ 
            id: p.id || randomUUID(), 
            type: "position", 
            label: p.label, 
            salaries: JSON.stringify(salaries),
            address_keywords: null, 
            department: null,
            commune: null,
            order_index: typeof p.order === 'number' ? p.order : idx, 
            workspace_id: workspaceId, 
            created_at: now, 
            updated_at: now 
          });
        });
      }
      if (Array.isArray(data.institutions)) {
        data.institutions.forEach((i: any, idx: number) => {
          insertAuto.run({ id: i.id || randomUUID(), type: "institution", label: i.label, salaries: null, address_keywords: JSON.stringify(i.addressKeywords || []), department: i.department || null, commune: i.commune || null, order_index: typeof i.order === 'number' ? i.order : idx, workspace_id: workspaceId, created_at: now, updated_at: now });
          db.prepare("UPDATE autocompletion SET prefix=?,institution_type=?,source_url=?,version=? WHERE workspace_id=? AND type='institution' AND label=?").run(i.prefix?.trim() || null,i.institutionType || null,i.source || null,i.version ?? 1,workspaceId,i.label);
        });
      }
      
      db.exec("COMMIT;");
      sendJson(res, 200, { ok: true });
    } catch(err) {
      db.exec("ROLLBACK;");
      throw new HttpError(500, "Erreur de sync autocompletion." + (err as Error).message);
    }
    return;
  }

  if (pathname === `${API_PREFIX}/mspp/verify` && method === "GET") {
    const searchParams = url.searchParams;
    let nifParam = searchParams.get("nif");
    if (!nifParam) {
      res.statusCode = 400;
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      res.end("<p style='font-family:sans-serif;padding:20px;color:red'>Le NIF est obligatoire.</p>");
      return;
    }

    try {
      // 1. Format the NIF with dashes for MSPP server
      const rawNif = nifParam.replace(/\D/g, "");
      let nifFormatted = rawNif;
      if (rawNif.length === 10) {
        nifFormatted = rawNif.replace(/(\d{3})(\d{3})(\d{3})(\d{1})/, "$1-$2-$3-$4");
      }

      const msppUrl = "https://mspp.gouv.ht/verification-permis";
      const formData = new URLSearchParams();
      formData.append("nif", nifFormatted);

      const msppRes = await fetch(msppUrl, {
        method: "POST",
        body: formData,
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          "User-Agent": "Mozilla/5.0 (compatible)"
        }
      });

      let html = await msppRes.text();

      // Convert relative URLs to absolute URLs so CSS and images load correctly
      html = html.replace(/href="\/(?!\/)/g, 'href="https://mspp.gouv.ht/');
      html = html.replace(/src="\/(?!\/)/g, 'src="https://mspp.gouv.ht/');

      // Rewrite the form to stay inside our iframe via GET, so user can re-search and see new results
      html = html.replace(/<form method="post" action="https:\/\/mspp\.gouv\.ht\/verification-permis"/i, '<form method="get" action="/api/local/mspp/verify"');
      // In case the replacement above didn't catch it due to spacing
      html = html.replace(/action="https:\/\/mspp\.gouv\.ht\/verification-permis"/i, 'action="/api/local/mspp/verify"');
      html = html.replace(/method="post"[^>]*action="\/api\/local\/mspp\/verify"/i, 'method="get" action="/api/local/mspp/verify"');

      // Pre-fill the input
      html = html.replace('id="nif"', `id="nif" value="${nifFormatted}"`);

      // Hide non-essential parts (header, footer, navigation) to keep it compact
      const injectedStyle = `
      <style>
        .site-header, 
        .site-footer, 
        #toolbar-administration,
        /* Try to hide any other top navs if any */
        header, footer {
          display: none !important;
        }
        body {
          padding-top: 0 !important;
          margin-top: 0 !important;
          background-color: transparent !important;
        }
        .main-container {
          padding-top: 20px !important;
        }
      </style>
      </head>
      `;

      html = html.replace('</head>', injectedStyle);

      res.statusCode = 200;
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      res.setHeader("Cache-Control", "no-store");
      res.end(html);
    } catch (err) {
      res.statusCode = 500;
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      res.end(`<p style='font-family:sans-serif;padding:20px;color:red'>Erreur de connexion au site du MSPP : ${(err as Error).message}</p>`);
    }
    return;
  }

  throw new HttpError(404, "Route API locale introuvable.");
}

function createLocalSqliteMiddleware() {
  return (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    if (!url.pathname.startsWith(API_PREFIX)) {
      next();
      return;
    }

    void handleApiRequest(req, res).catch((error) => {
      respondError(res, error);
    });
  };
}

export function localSqliteApiPlugin(): Plugin {
  const middleware = createLocalSqliteMiddleware();

  return {
    name: "local-sqlite-api",
    configureServer(server) {
      server.middlewares.use(middleware);
    },
    configurePreviewServer(server) {
      server.middlewares.use(middleware);
    }
  };
}
