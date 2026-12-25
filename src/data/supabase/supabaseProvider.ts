import { SYNC_INTERVAL_MS } from "../../lib/syncInterval";
import { downloadChanges, isChangeCursor, mergeChanges } from "./workspaceChanges";
import type { Json } from "./database.types";
import { hasImportRequest } from "../local/contractImportStorage";
import { LEGACY_DRAFT } from "../../lib/drafts";
import { bindContractDraft, usesLegacySupabaseDrafts } from "../../features/settings/draftsCache";
import { outboxEditTime } from "../local/outboxEditTime";
import { documentAlertsSchema, identifierAlertsSchema } from "../../lib/contractDocumentAlerts";
import { editTime, localEditWins } from "../latestEdit";
import { isServiceRestriction, isTransientSyncFailure, syncFailureKind, syncErrorMessage } from "../local/syncFailures";
import { beforeReplay, isSupabaseRestricted, restrictionError } from "./serviceRestriction";
import { saveRecoveryCheckpoint } from "../local/recoveryCheckpoint";
import { queueReferenceChange } from '../local/referenceQueue';
import { referenceWorkspace, type ReferenceEntry } from '../local/referenceOverlay';
import { syncReferenceChange } from './referenceSync';
import { cachePinnedContracts } from "../../features/contracts/pinnedContractsCache";
import { assertContractDuration } from "../../lib/contractDuration";
import { bindContractMinister, cachedContractMinister } from "../../features/settings/ministersCache";
import { LEGACY_MINISTER } from "../../lib/ministers";
import { applicantConflictMessage, applicantDatabaseConflictMessage } from "../applicantConflict";
import { DEPARTMENTS, inferInstitutionType, normalizeInstitution } from '../../lib/institutions';
import { numberToFrenchWords } from "../../lib/numberToFrenchWords";
import { OfflineConflict, mergedEditTime, mergeOfflinePatch, contractEditFields, dossierEditFields } from "./offlineConflict";
import { normalizePrintStatus, printedStatuses } from "../contractPrintStatus";
import { flushLocalDbWrites, refreshLocalDb, getLocalStorageError, loadDb, saveDb, selectDb } from "../local/localDb";
import { withBrowserLock } from "../../lib/browserLock";
import { outboxKeys, outboxWriteKeys, discardableContractChanges } from "../local/outboxDependencies";
import { setOutboxError } from "../local/localOutbox";
import { assertNoFiscalYearDuplicate, FiscalYearDuplicateError } from "../contractIdentity";
import { isImportedContractCreation, readSkippedContractIds, skipDuplicateContract } from "../local/skipDuplicateContract";
import { ApplicantRepository } from "../repositories/ApplicantRepository";
import { ContractRepository, type ContractCommentEdit } from "../repositories/ContractRepository";
import { DossierRepository } from "../repositories/DossierRepository";
import { PrintJobRepository } from "../repositories/PrintJobRepository";
import { AutocompleteRepository } from "../repositories/AutocompleteRepository";
import { CreateTagInput, TagAssignmentChange, TagRepository } from "../repositories/TagRepository";
import {
  AddressSuggestion,
  PositionSuggestion,
  InstitutionSuggestion,
  cacheSuggestions, hasCachedSuggestions
} from "../local/suggestionsDb";
import {
  Applicant,
  OutboxItem,
  Contract,
  ContractListParams,
  ContractListResult,
  ContractPrintJob,
  ContractStatus,
  CreateContractInput,
  CreateDossierInput,
  Dossier,
  Tag,
  UpdateContractInput,
  UpdateDossierInput,
  UpsertApplicantInput
} from "../types";
import { DataProvider } from "../dataProvider";
import { formatFirstName, formatLastName } from "../../lib/format";
import { sortContracts } from "../../lib/contractSorting";
import { getSupabaseClient } from "./supabaseClient";
import { LocalApplicantRepository } from "../local/localApplicantRepository";
import { LocalContractRepository, importCreationsOffline } from "../local/localContractRepository";
import { LocalDossierRepository } from "../local/localDossierRepository";
import { LocalTagRepository } from "../local/localTagRepository";
import { LocalPrintJobRepository } from "../local/localPrintJobRepository";
import { SqliteAutocompleteRepository } from "../local/sqliteAutocompleteRepository";
import {
  acknowledgeImportGroup,
  cacheApplicant,
  captureIdentityCacheRevision,
  hasApplicantIdentityChangedSince,
  hasContractIdentityChangedSince,
  recordApplicantSyncAcknowledgement,
  cacheApplicants,
  cacheContract,
  cacheContracts,
  cacheDossier,
  cacheDossiers,
  cacheTag,
  cacheTags,
  deleteApplicantOffline,
  getPendingContractIds,
  getPendingOutbox,
  getPendingOutboxCount,
  getWorkspaceCacheCounts,
  getWorkspaceSyncMetadata,
  isOfflineFailure,
  replaceLocalApplicantId,
  replaceLocalDossierId,
  replaceLocalTagId,
  replaceWorkspaceCache,
  removeOutboxItem,
  removeOutboxItems,
  removeCachedContract,
  setWorkspaceSyncMetadata,
  upsertApplicantOffline
} from "../local/offlineStore";
import {
  normalizeDossierName,
  normalizeDossierStatus,
  normalizeNonNegativeInteger,
  normalizeOptionalDate,
  normalizeOptionalText
} from "../../lib/dossier";
import { getContractFiscalYear, matchesContractDateFilter } from "../../lib/contractDateFilters";
import { getStoredFiscalYear } from "../../features/settings/settingsApi";
import { matchesContractSearch } from "../../lib/personSearch";
import {
  appendContractAuditEntry,
  buildContractAuditChanges,
  createContractAuditHistory,
  getStoredAuditActor,
  inferAuditAction,
  parseContractAudit,
  serializeContractAudit
} from "../../lib/contractAudit";
import { buildApplicantInsertPayload } from "./applicantPayload";
import { createId } from "../../lib/uuid";
import { fetchAllPages } from "./fetchAllPages";
import { downloadContractLists, syncQueuedList } from "./listSync";

function repositoryError(message: string, cause?: unknown): Error {
  const error = new Error(message) as Error & { cause?: unknown };
  error.cause = cause;
  return error;
}

function chunksOf<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let index = 0; index < items.length; index += size) {
    chunks.push(items.slice(index, index + size));
  }
  return chunks;
}

function applicantImportError(cause: unknown): Error {
  const conflictMessage = applicantDatabaseConflictMessage(cause);
  if (conflictMessage) return repositoryError(conflictMessage, cause);

  return repositoryError("Impossible d'enregistrer les fiches d'identification importées.", cause);
}

function mapApplicant(row: any): Applicant {
  return {
    id: row.nif,
    workspaceId: row.workspace_id,
    gender: (row.sexe as Applicant["gender"]) || "Homme",
    firstName: row.prenom,
    lastName: row.nom,
    nif: row.nif,
    ninu: row.ninu,
    phone: row.telephone,
    address: row.adresse,
    createdAt: row.created_at,
    modifiedAt: row.modified_at ?? undefined,
    updatedAt: row.updated_at || row.created_at,
    remoteUpdatedAt: row.updated_at ?? null,
    deletedAt: row.deleted_at || null,
    createdBy: row.created_by
  };
}

function mapContract(row: any): Contract {
  const ident = row.identification || {};
  return {
    id: row.id_contrat,
    draftId: row.draft_id || LEGACY_DRAFT.id,
    ministerId: row.ministre_id || LEGACY_MINISTER.id,
    minister: row.ministre_id && row.ministre_id !== LEGACY_MINISTER.id ? cachedContractMinister({ ministerId: row.ministre_id }) : undefined,
    workspaceId: row.workspace_id,
    dossierId: row.dossier_id,
    applicantId: row.nif,
    status: normalizePrintStatus(row.status) as Contract["status"],
    gender: (ident.sexe as Contract["gender"]) || "Homme",
    firstName: ident.prenom || "",
    lastName: ident.nom || "",
    nif: row.nif,
    ninu: ident.ninu || null,
    address: ident.adresse || "",
    position: row.titre,
    assignment: row.lieu_affectation,
    salaryNumber: row.salaire_en_chiffre,
    salaryText: numberToFrenchWords(Number(row.salaire_en_chiffre)),
    durationMonths: row.duree_contrat,
    annee_fiscale: row.annee_fiscale || null,
    createdAt: row.created_at,
    modifiedAt: row.modified_at ?? undefined,
    updatedAt: row.updated_at || row.created_at,
    remoteUpdatedAt: row.updated_at ?? null,
    deletedAt: row.deleted_at || null,
    createdBy: row.created_by,
    identifierAlerts: identifierAlertsSchema.parse(row.identifier_alerts ?? []),
    documentAlerts: documentAlertsSchema.parse(row.document_alerts ?? []),
    commentaire: row.commentaire || null,
    auditHistory: parseContractAudit(row.historique_saisie, {
      createdAt: row.created_at,
      createdBy: {
        id: row.created_by || null,
        name: row.created_by || "Utilisateur inconnu"
      }
    }),
    tags: Array.isArray(row.contract_tags)
      ? row.contract_tags.map((ct: any) => ct.tags).filter(Boolean).map(mapTag)
      : undefined
  };
}

function mapTag(row: any): Tag {
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    name: row.name,
    color: row.color || "#64748b",
    createdAt: row.created_at,
    updatedAt: row.updated_at || row.created_at,
    deletedAt: row.deleted_at || null,
    createdBy: row.created_by || null
  };
}

function mapDossier(row: any): Dossier {
  return {
    id: row.id,
    parentId: row.parent_id ?? null,
    color: row.color ?? null,
    workspaceId: row.workspace_id,
    name: row.name,
    status: normalizeDossierStatus(row.status),
    isEphemeral: row.is_ephemeral,
    priority: row.priority as Dossier["priority"],
    contractTargetCount: normalizeNonNegativeInteger(row.contract_target_count),
    comment: row.comment,
    deadlineDate: row.deadline_date,
    focalPoint: row.focal_point,
    roadmapSheetNumber: row.roadmap_sheet_number,
    defaultDurationMonths: row.default_duration_months,
    createdAt: row.created_at,
    modifiedAt: row.modified_at ?? undefined,
    updatedAt: row.updated_at || row.created_at,
    remoteUpdatedAt: row.updated_at ?? null,
    deletedAt: row.deleted_at,
    createdBy: row.created_by
  };
}

// Only acknowledge a replay when the persisted contract values agree.
function sameQueuedContract(remote: Contract, local: Contract): boolean {
  const fields = ["workspaceId", "applicantId", "dossierId", "status", "position",
    "assignment", "salaryNumber", "durationMonths", "annee_fiscale",
    "commentaire", "createdBy"] as const;
  return !remote.deletedAt && (remote.draftId || LEGACY_DRAFT.id) === (local.draftId || LEGACY_DRAFT.id) && (remote.ministerId || LEGACY_MINISTER.id) === (local.ministerId || LEGACY_MINISTER.id)
    && JSON.stringify(remote.identifierAlerts ?? []) === JSON.stringify(local.identifierAlerts ?? [])
    && JSON.stringify(remote.documentAlerts ?? []) === JSON.stringify(local.documentAlerts ?? [])
    && fields.every((field) => (remote[field] || null) === (local[field] || null));
}

function applicantChanges(input: UpsertApplicantInput & { baseApplicant?: Applicant | null }, existing: Applicant, nif: string, older = false) {
  const desired = buildApplicantInsertPayload(input, formatFirstName(input.firstName), formatLastName(input.lastName));
  const fields = { prenom: "firstName", nom: "lastName", sexe: "gender", ninu: "ninu", telephone: "phone", adresse: "address" } as const;
  const normalize = (value: unknown) => String(value ?? "").trim().replace(/\s+/g, " ").toLocaleLowerCase("fr");
  const changes: Record<string, unknown> = {};
  for (const [column, field] of Object.entries(fields)) {
    // Insert defaults must never become implicit deletions during an edit.
    if (input[field] === undefined) continue;
    const next = desired[column as keyof typeof desired];
    if (normalize(next) === normalize(existing[field])) continue;
    if (input.baseApplicant && normalize(next) === normalize(input.baseApplicant[field])) continue;
    if (older && normalize(existing[field]) !== normalize(input.baseApplicant?.[field])) continue;
    changes[column] = next;
  }
  if (nif !== existing.nif) changes.nif = nif;
  if (existing.deletedAt) changes.deleted_at = null;
  return changes;
}

class SupabaseApplicantRepository implements ApplicantRepository {
  async syncOffline(input: UpsertApplicantInput & { baseApplicant?: Applicant | null }, modifiedAt: string): Promise<Applicant> {
    const nif = (input.nif || input.id || "").trim();
    const sourceNif = (input.id || nif).trim();
    if (!nif) throw new Error("NIF obligatoire pour synchroniser le postulant.");
    const matches = await this.findManyByNifOrNinu(input.workspaceId, [sourceNif, nif], input.ninu ? [input.ninu] : []);
    const source = matches.find((applicant) => applicant.nif === sourceNif);
    const target = matches.find((applicant) => applicant.nif === nif);
    const renamed = sourceNif !== nif;
    // A lost response after a primary-key rename must not INSERT a second person.
    // The immutable creation metadata identifies the renamed source on replay.
    const renamedSource = renamed && !source && target && input.baseApplicant &&
      target.createdAt === input.baseApplicant.createdAt && target.createdBy === input.baseApplicant.createdBy &&
      Boolean(target.modifiedAt) && editTime(target.modifiedAt) === editTime(modifiedAt)
      ? target : undefined;
    const existing = source ?? renamedSource ?? (!renamed ? target : undefined);
    const older = Boolean(existing && !localEditWins(modifiedAt, existing));
    if (existing && older && (!input.baseApplicant || existing.deletedAt || renamedSource)) return existing;
    // A primary-key change cannot be promoted to a new clock without losing
    // its replay identity. Keep it available for an explicit resolution.
    if (existing && older && renamed) throw new OfflineConflict(["nif"], existing);
    if (target && target !== existing) throw new Error(applicantConflictMessage("NIF", nif, target));
    if (renamed && !existing && input.baseApplicant !== null) {
      throw new Error("La fiche d’identification à modifier est introuvable. Actualisez les données avant de réessayer.");
    }
    const changes = existing ? applicantChanges(input, existing, nif, older) : null;
    const otherNinu = (!changes || "ninu" in changes) && input.ninu?.trim() && matches.find((applicant) =>
      applicant.id !== existing?.id && applicant.ninu?.trim() === input.ninu!.trim());
    if (otherNinu) throw new Error(applicantConflictMessage("NINU", input.ninu!.trim(), otherNinu));
    if (existing && changes) {
      if (Object.keys(changes).length === 0) return existing;
      let update = getSupabaseClient().from("identification")
        .update({ ...changes, modified_at: mergedEditTime(modifiedAt, existing) } as any)
        .eq("workspace_id", input.workspaceId).eq("nif", existing.nif || existing.id);
      update = existing.remoteUpdatedAt === null ? update.is("updated_at", null)
        : update.eq("updated_at", existing.remoteUpdatedAt ?? existing.updatedAt);
      const { data, error } = await update.select("*").maybeSingle();
      if (error?.code === "23505") throw applicantImportError(error);
      if (error) throw repositoryError("Impossible de synchroniser la fiche d’identification.", error);
      if (!data) throw new Error("La fiche d’identification a changé pendant la synchronisation. Nouvelle tentative automatique.");
      return mapApplicant(data);
    }
    const { data, error } = await getSupabaseClient().from("identification")
      .insert({ ...buildApplicantInsertPayload(input, formatFirstName(input.firstName), formatLastName(input.lastName)), modified_at: modifiedAt } as any)
      .select("*").single();
    if (error?.code === "23505") throw applicantImportError(error);
    if (error || !data) throw applicantImportError(error);
    return mapApplicant(data);
  }

  async list(workspaceId: string): Promise<Applicant[]> {
    const client = getSupabaseClient();
    const query = client.from("identification").select("*", { count: "exact" })
      .eq("workspace_id", workspaceId).is("deleted_at", null)
      .order("created_at", { ascending: false })
      .order("nif", { ascending: true });
    const data = await fetchAllPages(async (from, to) => {
      const { data, error, count } = await query.range(from, to);
      if (error || !data) throw repositoryError("Impossible de charger la base d’identification.", error);
      return { items: data, total: count };
    });
    return data.map(mapApplicant);
  }

  async getById(id: string, includeDeleted = false): Promise<Applicant | null> {
    let query = getSupabaseClient().from("identification").select("*").eq("nif", id);
    if (!includeDeleted) query = query.is("deleted_at", null);
    const { data, error } = await query.maybeSingle();
    if (error) throw repositoryError("Impossible de charger le postulant.", error);
    if (!data) return null;
    return mapApplicant(data);
  }

  async findByNifOrNinu(
    workspaceId: string,
    nif?: string | null,
    ninu?: string | null
  ): Promise<Applicant | null> {
    const client = getSupabaseClient();
    const normalizedNif = nif?.trim() || "";
    const normalizedNinu = ninu?.trim() || "";
    if (!normalizedNif && !normalizedNinu) return null;

    let query = client
      .from("identification")
      .select("*")
      .eq("workspace_id", workspaceId)
      .is("deleted_at", null);

    if (normalizedNif && normalizedNinu) {
      query = query.or(`nif.eq.${normalizedNif},ninu.eq.${normalizedNinu}`);
    } else if (normalizedNif) {
      query = query.eq("nif", normalizedNif);
    } else if (normalizedNinu) {
      query = query.eq("ninu", normalizedNinu);
    }

    const { data, error } = await query.limit(1).maybeSingle();
    if (error) throw repositoryError("Impossible de rechercher le postulant.", error);
    if (!data) return null;
    return mapApplicant(data);
  }

  async findManyByNifOrNinu(
    workspaceId: string,
    nifs: string[],
    ninus: string[]
  ): Promise<Applicant[]> {
    const client = getSupabaseClient();
    const uniqueNifs = Array.from(new Set(nifs.map((value) => value.trim()).filter(Boolean)));
    const uniqueNinus = Array.from(new Set(ninus.map((value) => value.trim()).filter(Boolean)));
    const queryBatches: Array<PromiseLike<{ data: any[] | null; error: any }>> = [];

    for (const values of chunksOf(uniqueNifs, 200)) {
      queryBatches.push(
        client
          .from("identification")
          .select("*")
          .eq("workspace_id", workspaceId)
          .in("nif", values)
      );
    }
    for (const values of chunksOf(uniqueNinus, 200)) {
      queryBatches.push(
        client
          .from("identification")
          .select("*")
          .eq("workspace_id", workspaceId)
          .in("ninu", values)
      );
    }

    const matches = new Map<string, Applicant>();
    for (const { data, error } of await Promise.all(queryBatches)) {
      if (error || !data) {
        throw repositoryError("Impossible de vérifier les NIF et NINU importés.", error);
      }
      data.map(mapApplicant).forEach((applicant) => matches.set(applicant.id, applicant));
    }
    return Array.from(matches.values());
  }

  async upsert(input: UpsertApplicantInput): Promise<Applicant> {
    const client = getSupabaseClient();
    const nif = (input.nif || input.id || "").trim();
    const existingNif = (input.id || nif).trim();
    if (!nif) throw new Error("NIF obligatoire pour enregistrer un postulant.");

    const formattedFirstName = formatFirstName(input.firstName);
    const formattedLastName  = formatLastName(input.lastName);

    // ── 1. Check if the record already exists ─────────────────────────────
    const { data: existing, error: existingError } = await client
      .from("identification")
      .select("*")
      .eq("nif", existingNif)
      .maybeSingle();
    if (existingError) {
      throw repositoryError("Impossible de vérifier le postulant.", existingError);
    }

    if (input.expectedUpdatedAt !== undefined && (!existing || existing.workspace_id !== input.workspaceId || (existing.updated_at || existing.created_at) !== input.expectedUpdatedAt)) throw new Error("La fiche d’identification a changé. Actualisez le lot avant de réessayer.");
    if (!existing) {
      // ── 2a. NIF not found → INSERT ────────────────────────────────────
      const payload = buildApplicantInsertPayload(
        input,
        formattedFirstName,
        formattedLastName
      );

      const { data, error } = await (client
        .from("identification")
        .insert(payload as any) as any)
        .select("*")
        .single();

      if (error || !data) {
        throw repositoryError("Impossible d'enregistrer le postulant.", error);
      }
      return mapApplicant(data);
    }

    // ── 2b. NIF exists → selective UPDATE of changed fields only ─────────
    const changes: Record<string, unknown> = {};

    if (formattedFirstName && formattedFirstName !== existing.prenom) {
      changes.prenom = formattedFirstName;
    }
    if (formattedLastName && formattedLastName !== existing.nom) {
      changes.nom = formattedLastName;
    }
    if (input.gender && input.gender !== existing.sexe) {
      changes.sexe = input.gender;
    }
    // For ninu: only update if a new value is provided AND it differs
    if (input.ninu !== undefined && input.ninu !== existing.ninu) {
      changes.ninu = input.ninu;
    }
    if (input.phone !== undefined) {
      const phone = input.phone?.trim() || null;
      if (phone !== (existing.telephone || null)) {
        changes.telephone = phone;
      }
    }
    if (input.address !== undefined && input.address !== existing.adresse) {
      changes.adresse = input.address;
    }
    if (nif !== existing.nif) {
      changes.nif = nif;
    }

    if (Object.keys(changes).length === 0) {
      // Nothing changed — return existing data as-is
      return mapApplicant(existing);
    }

    changes.updated_at = new Date().toISOString();

    let update = client.from("identification").update(changes as any)
      .eq("nif", existingNif).eq("workspace_id", input.workspaceId);
    if (input.expectedUpdatedAt !== undefined) update = existing.updated_at == null
      ? update.is("updated_at", null) : update.eq("updated_at", existing.updated_at);
    const { data: updated, error: updateError } = await update.select("*").single();

    if (updateError || !updated) {
      throw repositoryError("Impossible de mettre à jour le postulant.", updateError);
    }
    return mapApplicant(updated);
  }

  async upsertMany(inputs: UpsertApplicantInput[]): Promise<Applicant[]> {
    if (inputs.length === 0) return [];

    const client = getSupabaseClient();
    const timestamp = new Date().toISOString();
    const includesPhone = inputs.some((input) => input.phone !== undefined);
    const payloads = inputs.map((input) => ({
      nif: (input.nif || input.id || "").trim(),
      workspace_id: input.workspaceId,
      sexe: input.gender,
      prenom: formatFirstName(input.firstName),
      nom: formatLastName(input.lastName),
      ninu: input.ninu || null,
      ...(includesPhone ? { telephone: input.phone?.trim() || null } : {}),
      adresse: input.address,
      updated_at: timestamp,
      deleted_at: null
    }));

    if (payloads.some((payload) => !payload.nif)) {
      throw new Error("NIF obligatoire pour enregistrer un postulant.");
    }

    const { data, error } = await (client
      .from("identification")
      .upsert(payloads as any, { onConflict: "nif" }) as any)
      .select("*");

    if (error || !data) throw applicantImportError(error);
    return (Array.isArray(data) ? data : [data]).map(mapApplicant);
  }

  async softDelete(id: string, workspaceId: string, modifiedAt?: string): Promise<void> {
    const existing = modifiedAt ? await this.getById(id, true) : undefined;
    if (modifiedAt && (!existing || !localEditWins(modifiedAt, existing))) return;
    let update = getSupabaseClient().from("identification")
      .update({ deleted_at: modifiedAt ?? new Date().toISOString(), modified_at: modifiedAt } as any)
      .eq("nif", id).eq("workspace_id", workspaceId);
    if (existing) update = existing.remoteUpdatedAt === null ? update.is("updated_at", null)
      : update.eq("updated_at", existing.remoteUpdatedAt ?? existing.updatedAt);
    const { data, error } = await update.select("*").maybeSingle();
    if (error) throw repositoryError("Impossible de supprimer la fiche d'identification.", error);
    if (existing && !data) throw new Error("La fiche d’identification a changé pendant la synchronisation. Nouvelle tentative automatique.");
  }

}

class SupabaseDossierRepository implements DossierRepository {
  async list(workspaceId: string): Promise<Dossier[]> {
    const client = getSupabaseClient();
    const query = client.from("dossiers").select("*", { count: "exact" })
      .eq("workspace_id", workspaceId).is("deleted_at", null)
      .order("created_at", { ascending: false })
      .order("id", { ascending: true });
    const data = await fetchAllPages(async (from, to) => {
      const { data, error, count } = await query.range(from, to);
      if (error || !data) throw repositoryError("Impossible de charger les dossiers.", error);
      return { items: data, total: count };
    });
    return data.map(mapDossier);
  }

  async getById(id: string, includeDeleted = false): Promise<Dossier | null> {
    let query = getSupabaseClient().from("dossiers").select("*").eq("id", id);
    if (!includeDeleted) query = query.is("deleted_at", null);
    const { data, error } = await query.maybeSingle();
    if (error) throw repositoryError("Impossible de charger le dossier.", error);
    if (!data) return null;
    return mapDossier(data);
  }

  async create(input: CreateDossierInput): Promise<Dossier> {
    const client = getSupabaseClient();
    const normalizedName = normalizeDossierName(input.name);
    const contractTargetCount = normalizeNonNegativeInteger(input.contractTargetCount);
    const comment = normalizeOptionalText(input.comment);
    const deadlineDate = normalizeOptionalDate(input.deadlineDate);
    const focalPoint = normalizeOptionalText(input.focalPoint);
    const roadmapSheetNumber = normalizeOptionalText(input.roadmapSheetNumber);

    const { data: existing, error: lookupError } = await client
      .from("dossiers")
      .select("*")
      .eq("workspace_id", input.workspaceId)
      .ilike("name", normalizedName.replace(/[\\%_]/g, "\\$&"))
      .is("deleted_at", null)
      .limit(1)
      .maybeSingle();
    if (lookupError) throw repositoryError("Impossible de vérifier le dossier.", lookupError);
    if (existing) {
      if ((existing.parent_id ?? null) !== (input.parentId ?? null) ||
          existing.name.toLocaleLowerCase() !== normalizedName.toLocaleLowerCase()) {
        throw new Error("Un dossier avec ce nom existe déjà dans un autre emplacement.");
      }
      return mapDossier(existing);
    }

    const payload = {
      id: (input as CreateDossierInput & { id?: string }).id || crypto.randomUUID(),
      workspace_id: input.workspaceId,
      ...(input.parentId ? { parent_id: input.parentId } : {}),
      ...(input.color ? { color: input.color } : {}),
      name: normalizedName,
      status: normalizeDossierStatus(input.status),
      is_ephemeral: input.isEphemeral || false,
      priority: input.priority || "normal",
      contract_target_count: contractTargetCount,
      comment,
      deadline_date: deadlineDate,
      focal_point: focalPoint,
      roadmap_sheet_number: roadmapSheetNumber,
      default_duration_months: input.defaultDurationMonths || null,
      modified_at: (input as CreateDossierInput & { modifiedAt?: string }).modifiedAt,
      created_by: (input as any).createdBy
    };

    const { data, error } = await (client
      .from("dossiers")
      .insert(payload as any) as any)
      .select("*")
      .single();

    if (error || !data) {
      console.error("Dossier create error:", error);
      throw repositoryError(
        `Impossible de créer le dossier: ${error?.message || "Erreur Supabase"}`,
        error
      );
    }

    return mapDossier(data);
  }

  async syncOfflineUpdate(input: UpdateDossierInput & { baseDossier?: Dossier }, modifiedAt: string): Promise<Dossier> {
    const remote = await this.getById(input.id, true);
    if (!remote) throw new Error("Dossier introuvable.");
    if (remote.workspaceId !== input.workspaceId) throw new Error("Dossier introuvable.");
    if (remote.deletedAt && !localEditWins(modifiedAt, remote)) return remote;
    const patch = mergeOfflinePatch<Dossier>(input, input.baseDossier, remote, dossierEditFields, modifiedAt);
    if (!Object.keys(patch).length && !remote.deletedAt) return remote;
    return this.update({ id: input.id, workspaceId: input.workspaceId, ...patch }, remote, mergedEditTime(modifiedAt, remote));
  }

  async update(input: UpdateDossierInput, expected?: Dossier, modifiedAt?: string): Promise<Dossier> {
    const client = getSupabaseClient();
    const existing = expected ?? await this.getById(input.id);
    if (!existing || existing.workspaceId !== input.workspaceId) {
      throw new Error("Dossier introuvable.");
    }

    if (input.parentId !== undefined && input.parentId !== (existing.parentId ?? null)) {
      throw new Error("Le dossier parent ne peut pas être modifié.");
    }
    const payload = {
      ...(input.color !== undefined ? { color: input.color } : {}),
      name:
        input.name !== undefined
          ? normalizeDossierName(input.name)
          : existing.name,
      status:
        input.status !== undefined
          ? normalizeDossierStatus(input.status)
          : normalizeDossierStatus(existing.status),
      is_ephemeral: input.isEphemeral ?? existing.isEphemeral,
      priority: input.priority ?? existing.priority,
      contract_target_count:
        input.contractTargetCount !== undefined
          ? normalizeNonNegativeInteger(input.contractTargetCount)
          : normalizeNonNegativeInteger(existing.contractTargetCount),
      comment:
        input.comment !== undefined
          ? normalizeOptionalText(input.comment)
          : (existing as any).comment ?? null,
      deadline_date:
        input.deadlineDate !== undefined
          ? normalizeOptionalDate(input.deadlineDate)
          : (existing as any).deadlineDate ?? null,
      focal_point:
        input.focalPoint !== undefined
          ? normalizeOptionalText(input.focalPoint)
          : (existing as any).focalPoint ?? null,
      roadmap_sheet_number:
        input.roadmapSheetNumber !== undefined
          ? normalizeOptionalText(input.roadmapSheetNumber)
          : (existing as any).roadmapSheetNumber ?? null,
      default_duration_months:
        input.defaultDurationMonths !== undefined
          ? input.defaultDurationMonths
          : existing.defaultDurationMonths ?? null
    };

    let update = client.from("dossiers").update({ ...payload, ...(modifiedAt ? { modified_at: modifiedAt, deleted_at: null } : {}) } as any).eq("id", input.id)
      .eq("workspace_id", input.workspaceId);
    if (expected) update = expected.remoteUpdatedAt === null ? update.is("updated_at", null)
      : update.eq("updated_at", expected.remoteUpdatedAt ?? expected.updatedAt);
    const { data, error } = await update.select("*").maybeSingle();
    if (!error && !data) throw new Error("Le dossier a changé pendant la synchronisation. Réessayez.");

    if (error || !data) {
      throw repositoryError("Impossible de mettre à jour le dossier.", error);
    }

    return mapDossier(data);
  }

  async delete(id: string, workspaceId: string, modifiedAt = new Date().toISOString()): Promise<number> {
    // Check child protection and detach the contracts in the same transaction.
    const { data, error } = await getSupabaseClient().rpc("delete_dossier_latest", {
      p_id: id, p_workspace_id: workspaceId, p_modified_at: modifiedAt
    });
    if (error) throw repositoryError("Impossible de supprimer le dossier.", error);
    return data ?? 0;
  }
}

class SupabaseContractRepository implements ContractRepository {
  buildInsertPayload(input: CreateContractInput) {
    const legacyDrafts = usesLegacySupabaseDrafts();
    if (legacyDrafts && input.draftId && input.draftId !== LEGACY_DRAFT.id) {
      throw new Error("Le draft de ce contrat est indisponible sur la base actuelle.");
    }
    const timestamp = new Date().toISOString();
    const auditHistory =
      input.auditHistory ??
      createContractAuditHistory(getStoredAuditActor(), timestamp);
    return {
      id_contrat: (input as CreateContractInput & { id?: string }).id || crypto.randomUUID(),
      ministre_id: input.ministerId,
      ...(legacyDrafts ? {} : { draft_id: input.draftId }),
      workspace_id: input.workspaceId,
      dossier_id: input.dossierId || null,
      nif: input.applicantId || input.nif || "",
      status: input.status,
      titre: input.position,
      lieu_affectation: input.assignment,
      salaire_en_chiffre: input.salaryNumber,
      duree_contrat: input.durationMonths || 12,
      ...(input.identifierAlerts?.length ? { identifier_alerts: input.identifierAlerts } : {}),
      ...(input.documentAlerts?.length ? { document_alerts: input.documentAlerts } : {}),
      commentaire: input.commentaire || null,
      annee_fiscale: input.annee_fiscale || getStoredFiscalYear(),
      historique_saisie: serializeContractAudit(auditHistory),
      created_by: input.createdBy,
      modified_at: (input as CreateContractInput & { modifiedAt?: string }).modifiedAt
    };
  }

  async list(params: ContractListParams): Promise<ContractListResult> {
    const client = getSupabaseClient();
    const page = params.page ?? 1;
    const pageSize = params.pageSize ?? 10;
    const from = params.offset ?? (page - 1) * pageSize;
    const to = from + pageSize - 1;
    // A large lot can exceed the request URL limit if all its UUIDs go into one IN filter.
    const maxIdsPerRequest = 100;
    if (Array.isArray(params.dossierIds) && params.dossierIds.length > maxIdsPerRequest) {
      const matches: Contract[] = [];
      for (const dossierIds of chunksOf([...new Set(params.dossierIds)], maxIdsPerRequest)) {
        const result = await this.list({ ...params, dossierIds, all: true });
        matches.push(...result.items);
      }
      const sorted = sortContracts(matches, params.sort);
      return { items: params.all ? sorted : sorted.slice(from, to + 1), total: sorted.length, page, pageSize };
    }
    if (params.includeIds && params.includeIds.length > maxIdsPerRequest) {
      const excluded = new Set(params.excludeIds);
      const ids = [...new Set(params.includeIds)].filter(id => !excluded.has(id));
      const matches: Contract[] = [];
      for (const includeIds of chunksOf(ids, maxIdsPerRequest)) {
        const result = await this.list({ ...params, includeIds, excludeIds: undefined, all: true });
        matches.push(...result.items);
      }
      const sorted = sortContracts(matches, params.sort);
      return { items: params.all ? sorted : sorted.slice(from, to + 1), total: sorted.length, page, pageSize };
    }
    const hasDateFilter = Boolean(params.dateFilterMode && params.dateFilterMode !== "all");
    // Even comments advance modified_at, so resolve the history before paging.
    const requiresClientSorting = params.sort?.startsWith("name_") || params.sort?.startsWith("nif_") ||
      params.sort === "modifiedAt_desc";
    const requiresClientFiltering =
      Boolean(params.fiscalYear) || hasDateFilter || Boolean(params.query?.trim()) || requiresClientSorting;

    const tagIds = params.tagId ? [params.tagId] : params.tagIds;
    let query;
    if (tagIds?.length) {
      // Filter through a separate join so the card and offline cache keep every Post-it.
      query = client
        .from("contrat")
        .select("*, identification!inner(nom,prenom,sexe,ninu,adresse), contract_tags(tags(*)), matching_tags:contract_tags!inner(tag_id)", { count: "exact" })
        .eq("workspace_id", params.workspaceId)
        .in("matching_tags.tag_id", tagIds);
    } else {
      query = client
        .from("contrat")
        .select("*, identification!inner(nom,prenom,sexe,ninu,adresse), contract_tags(tags(*))", { count: "exact" })
        .eq("workspace_id", params.workspaceId);
    }

    query = params.deletionState === "deleted"
      ? query.not("deleted_at", "is", null)
      : query.is("deleted_at", null);

    if (params.includeIds) {
      if (params.includeIds.length === 0) {
        return { items: [], total: 0, page, pageSize };
      }
      query = query.in("id_contrat", params.includeIds);
    }
    for (const id of params.excludeIds ?? []) {
      query = query.neq("id_contrat", id);
    }

    if (params.onlyMine && params.userId) {
      query = query.eq("created_by", params.userId);
    }

    if (params.createdByIds?.length) {
      query = query.in("created_by", params.createdByIds);
    }

    if (params.status?.length) {
      const statuses = Array.isArray(params.status) ? params.status : [params.status];
      const values = statuses.flatMap(status => status === "imprime" ? printedStatuses : [status]);
      query = values.length === 1 ? query.eq("status", values[0]) : query.in("status", values);
    }

    if (params.assignments && params.assignments.length > 0) {
      query = query.in("lieu_affectation", params.assignments);
    }

    if (params.positions && params.positions.length > 0) {
      query = query.in("titre", params.positions);
    }

    if (params.durations?.length) {
      query = query.in("duree_contrat", params.durations);
    }

    if (params.dossierId !== undefined) {
      if (params.dossierId === null) {
        query = query.is("dossier_id", null);
      } else {
        query = query.eq("dossier_id", params.dossierId);
      }
    }

    if (params.dossierIds === "any") {
      query = query.not("dossier_id", "is", null);
    } else if (params.dossierIds) {
      if (!params.dossierIds.length) return { items: [], total: 0, page, pageSize };
      query = query.in("dossier_id", params.dossierIds);
    }

    switch (params.sort) {
      case "createdAt_asc":
        query = query.order("created_at", { ascending: true });
        break;
      case "createdAt_desc":
      default:
        query = query.order("created_at", { ascending: false });
    }
    // Keep page boundaries deterministic when several imports share a timestamp.
    query = query.order("id_contrat", { ascending: true });

    if (params.all || pageSize > 1000 || requiresClientFiltering) {
      const data = await fetchAllPages(async (rangeFrom, rangeTo) => {
        const { data: pageData, error, count } = await query.range(rangeFrom, rangeTo);
        if (error || !pageData) {
          throw repositoryError("Impossible de charger les contrats.", error);
        }
        return { items: pageData, total: count };
      });

      const filteredItems = data
        .map(mapContract)
        .filter(contract => !params.fiscalYear || getContractFiscalYear(contract) === params.fiscalYear)
        .filter((contract) => !params.query?.trim() || matchesContractSearch(contract, params.query))
        .filter((contract) =>
          !hasDateFilter || matchesContractDateFilter(
            contract,
            params.dateFilterMode,
            {
              dayDateInput: params.dateFilterDate,
              rangeStartInput: params.dateFilterStart,
              rangeEndInput: params.dateFilterEnd
            }
          )
        );
      const sortedItems = sortContracts(filteredItems, params.sort);
      
      const pagedItems = params.all ? sortedItems : sortedItems.slice(from, to + 1);

      return {
        items: pagedItems,
        total: filteredItems.length,
        page,
        pageSize
      };
    }

    const { data, error, count } = await query.range(from, to);
    if (error || !data) {
      console.error(error);
      throw repositoryError("Impossible de charger les contrats.", error);
    }
    
    const items = data.map(mapContract);

    return {
      items,
      total: count ?? data.length,
      page,
      pageSize
    };
  }

  async getById(id: string, includeDeleted = false): Promise<Contract | null> {
    let query = getSupabaseClient().from("contrat").select("*, identification(*), contract_tags(tags(*))").eq("id_contrat", id);
    if (!includeDeleted) query = query.is("deleted_at", null);
    const { data, error } = await query.maybeSingle();
    if (error) throw repositoryError("Impossible de charger le contrat.", error);
    if (!data) return null;
    return mapContract(data);
  }

  async getByIds(ids: string[], workspaceId: string): Promise<Contract[]> {
    const client = getSupabaseClient();
    const { data, error } = await client
      .from("contrat")
      .select("*, identification(*), contract_tags(tags(*))")
      .eq("workspace_id", workspaceId)
      .in("id_contrat", ids)
      .is("deleted_at", null);
    if (error || !data) {
      throw repositoryError("Impossible de charger les contrats sélectionnés.", error);
    }
    return data.map(mapContract);
  }

  async checkFiscalYearDuplicate(input: CreateContractInput, operation: "création" | "restauration" = "création"): Promise<void> {
    if (!(input.nif || input.applicantId)) return;
    const { data, error } = await getSupabaseClient().from("contrat")
      .select("*, identification(*), contract_tags(tags(*))").eq("workspace_id", input.workspaceId)
      .eq("nif", input.applicantId || input.nif || "").is("deleted_at", null);
    if (error || !data) throw repositoryError("Impossible de vérifier les doublons avant synchronisation.", error);
    assertNoFiscalYearDuplicate(input, data.map(mapContract), operation);
  }

  async create(input: CreateContractInput): Promise<Contract> {
    assertContractDuration(input.durationMonths);
    const created = await this.createMany([input]);
    const contract = created[0];
    if (!contract) {
      throw new Error("Impossible de créer le contrat.");
    }
    return contract;
  }

  async createMany(inputs: CreateContractInput[]): Promise<Contract[]> {
    inputs.forEach(input => assertContractDuration(input.durationMonths));
    if (inputs.length === 0) {
      return [];
    }

    const client = getSupabaseClient();
    const payloads = inputs.map((input) => this.buildInsertPayload(input));
    const { data, error } = await (client
      .from("contrat")
      .insert(payloads as any) as any)
      .select("*, identification(*), contract_tags(tags(*))");

    if (error || !data) {
      throw repositoryError("Impossible de créer les contrats.", error);
    }

    const rows = Array.isArray(data) ? data : [data];
    return rows.map(mapContract);
  }

  async syncOfflineUpdate(input: UpdateContractInput & { baseContract?: Contract }, modifiedAt: string): Promise<Contract> {
    const remote = await this.getById(input.id, true);
    if (!remote) throw new Error("Contrat introuvable.");
    if (input.baseContract && input.baseContract.workspaceId !== remote.workspaceId) throw new Error("Contrat introuvable.");
    if (remote.deletedAt && !localEditWins(modifiedAt, remote)) return remote;
    const patch = mergeOfflinePatch<Contract>(input, input.baseContract, remote, contractEditFields, modifiedAt);
    if (!Object.keys(patch).length && !remote.deletedAt) return remote;
    return this.update({ id: input.id, ...patch }, remote, modifiedAt);
  }

  async update(input: UpdateContractInput, expected?: Contract, modifiedAt?: string): Promise<Contract> {
    if (input.durationMonths !== undefined) assertContractDuration(input.durationMonths);
    const client = getSupabaseClient();
    const existing = expected ?? await this.getById(input.id);
    if (!existing) {
      throw new Error("Contrat introuvable.");
    }
    if (input.ministerId !== undefined && input.ministerId !== existing.ministerId) {
      throw new Error("Le ministre d’un contrat existant ne peut pas être remplacé.");
    }
    if (input.draftId !== undefined && input.draftId !== existing.draftId) throw new Error("Le draft d’un contrat existant ne peut pas être remplacé.");
    // A merge may advance the server clock. Keep the original edit time in the history.
    const payload: Record<string, any> = modifiedAt ? { modified_at: mergedEditTime(modifiedAt, existing), deleted_at: null } : {};
    if (input.status !== undefined) payload.status = input.status;
    if (input.createdAt !== undefined) payload.created_at = input.createdAt;
    if (input.annee_fiscale !== undefined) payload.annee_fiscale = input.annee_fiscale;
    if (input.position !== undefined) payload.titre = input.position;
    if (input.assignment !== undefined) payload.lieu_affectation = input.assignment;
    if (input.salaryNumber !== undefined) payload.salaire_en_chiffre = input.salaryNumber;
    if (input.durationMonths !== undefined) payload.duree_contrat = input.durationMonths;
    if (input.dossierId !== undefined) payload.dossier_id = input.dossierId;
    if (input.applicantId !== undefined || input.nif !== undefined) {
      payload.nif = input.applicantId || input.nif || "";
    }
    if (input.identifierAlerts !== undefined) payload.identifier_alerts = input.identifierAlerts;
    if (input.documentAlerts !== undefined) payload.document_alerts = input.documentAlerts;
    if (input.commentaire !== undefined) payload.commentaire = input.commentaire;

    const nextValues: Partial<Contract> = {
      ...input,
      dossierId:
        input.dossierId !== undefined ? input.dossierId : existing.dossierId,
      commentaire:
        input.commentaire !== undefined ? input.commentaire : existing.commentaire
    };
    const changes = buildContractAuditChanges(existing, nextValues);
    const suppliedHistory = input.auditHistory;
    const shouldUseSuppliedHistory =
      suppliedHistory &&
      suppliedHistory.entries.length >= (existing.auditHistory?.entries.length ?? 0);
    const auditHistory = shouldUseSuppliedHistory
      ? suppliedHistory
      : appendContractAuditEntry(existing.auditHistory, {
          action: inferAuditAction(changes),
          previous: existing,
          changes,
          at: modifiedAt
        });
    payload.historique_saisie = serializeContractAudit(auditHistory);

    let update = client.from("contrat").update(payload as any)
      .eq("id_contrat", input.id).eq("workspace_id", existing.workspaceId);
    if (expected) update = existing.remoteUpdatedAt === null ? update.is("updated_at", null)
      : update.eq("updated_at", existing.remoteUpdatedAt ?? existing.updatedAt);
    const { data, error } = await update.select("*, identification(*), contract_tags(tags(*))").maybeSingle();
    if (!error && !data) throw new Error("Le contrat a changé pendant la synchronisation. Réessayez.");

    if (error || !data) {
      throw repositoryError("Impossible de mettre à jour le contrat.", error);
    }
    return mapContract(data);
  }

  async assignToDossier(
    workspaceId: string,
    contractIds: string[],
    dossierId: string | null
  ): Promise<number> {
    if (contractIds.length === 0) {
      return 0;
    }

    return this.updateManyWithAudit(
      workspaceId,
      contractIds,
      "dossier",
      () => ({ dossierId }),
      () => ({ dossier_id: dossierId }),
      "Impossible d'affecter les contrats au dossier."
    );
  }

  async syncOfflineStatus(
    workspaceId: string,
    id: string,
    status: ContractStatus,
    previousStatus?: ContractStatus,
    changedAt?: string
  ): Promise<Contract> {
    const existing = await this.getById(id, true);
    if (!existing || existing.workspaceId !== workspaceId) {
      throw new Error(`Conflit d’étape : le contrat ${id} a été supprimé ou n’est plus accessible. Le changement local est conservé.`);
    }
    // A lost response may mean this exact transition already reached the server.
    if (existing.status === status && !existing.deletedAt) return existing;
    if (changedAt && !localEditWins(changedAt, existing)) {
      if (existing.deletedAt || existing.status !== previousStatus) return existing;
      changedAt = mergedEditTime(changedAt, existing);
    }
    const auditHistory = appendContractAuditEntry(existing.auditHistory, {
      action: "status",
      previous: existing,
      changes: buildContractAuditChanges(existing, { status }),
      at: changedAt
    });
    let update = getSupabaseClient().from("contrat")
      .update({ status, deleted_at: null, historique_saisie: serializeContractAudit(auditHistory), modified_at: changedAt } as any)
      .eq("workspace_id", workspaceId)
      .eq("id_contrat", id);
    update = existing.status === "imprime" ? update.in("status", printedStatuses) : update.eq("status", existing.status);
    update = existing.remoteUpdatedAt === null ? update.is("updated_at", null)
      : update.eq("updated_at", existing.remoteUpdatedAt ?? existing.updatedAt);
    const { data, error } = await update.select("*, identification(*), contract_tags(tags(*))").maybeSingle();
    if (error) throw repositoryError("Impossible de synchroniser l’étape du contrat.", error);
    if (!data) {
      throw new Error(`Conflit d’étape pour le contrat ${id} : le contrat a changé pendant la synchronisation. Le changement local est conservé.`);
    }
    return mapContract(data);
  }

  async updateStatus(
    workspaceId: string,
    contractIds: string[],
    status: ContractStatus
  ): Promise<number> {
    if (contractIds.length === 0) {
      return 0;
    }

    return this.updateManyWithAudit(
      workspaceId,
      contractIds,
      "status",
      () => ({ status }),
      () => ({ status }),
      "Impossible de modifier l’étape des contrats."
    );
  }

  async updateDuration(
    workspaceId: string,
    contractIds: string[],
    durationMonths: number
  ): Promise<number> {
    assertContractDuration(durationMonths);
    if (contractIds.length === 0) {
      return 0;
    }

    return this.updateManyWithAudit(
      workspaceId,
      contractIds,
      "duration",
      () => ({ durationMonths }),
      () => ({ duree_contrat: durationMonths }),
      "Impossible de modifier la durée des contrats."
    );
  }

  async softDelete(id: string, workspaceId: string, base?: Contract, modifiedAt?: string): Promise<void> {
    const client = getSupabaseClient();
    const existing = await this.getById(id);
    if (!existing || existing.deletedAt) return;
    if (modifiedAt && !localEditWins(modifiedAt, existing)) return;
    const auditHistory = appendContractAuditEntry(existing?.auditHistory, {
      action: "deletion",
      changes: []
    });
    let deletion = client
      .from("contrat")
      .update({
        deleted_at: modifiedAt ?? new Date().toISOString(),
        modified_at: modifiedAt,
        historique_saisie: serializeContractAudit(auditHistory)
      } as any)
      .eq("id_contrat", id)
      .eq("workspace_id", workspaceId);
    if (base || modifiedAt) deletion = existing.remoteUpdatedAt === null ? deletion.is("updated_at", null)
      : deletion.eq("updated_at", existing.remoteUpdatedAt ?? existing.updatedAt);
    const { data, error } = await deletion.select("id_contrat").maybeSingle();
    if (!error && !data) throw new Error("Le contrat a changé pendant la synchronisation. Nouvelle tentative automatique.");
    if (error) {
      throw repositoryError("Impossible de supprimer le contrat.", error);
    }
  }

  async restore(id: string, workspaceId: string, modifiedAt?: string): Promise<void> {
    const contract = await this.getById(id, true);
    if (!contract || contract.workspaceId !== workspaceId) throw new Error("Contrat introuvable dans cet espace de travail.");
    if (!contract.deletedAt || (modifiedAt && !localEditWins(modifiedAt, contract))) return;
    await this.checkFiscalYearDuplicate({ ...contract, annee_fiscale: getContractFiscalYear(contract) }, "restauration");
    const history = appendContractAuditEntry(contract.auditHistory, {
      action: "restoration", changes: [{ field: "deletedAt", previousValue: contract.deletedAt, newValue: null }], at: modifiedAt
    });
    let query = getSupabaseClient().from("contrat").update({
      deleted_at: null, modified_at: modifiedAt, historique_saisie: serializeContractAudit(history)
    }).eq("id_contrat", id).eq("workspace_id", workspaceId).eq("deleted_at", contract.deletedAt);
    query = contract.remoteUpdatedAt == null ? query.is("updated_at", null) : query.eq("updated_at", contract.remoteUpdatedAt);
    const { data, error } = await query.select("id_contrat").maybeSingle();
    if (error) throw repositoryError("Impossible de restaurer le contrat.", error);
    if (!data) throw new Error("Le contrat a changé pendant la synchronisation. Nouvelle tentative automatique.");
  }

  async permanentlyDelete(id: string, workspaceId: string): Promise<void> {
    const { data, error } = await getSupabaseClient()
      .from("contrat")
      .delete()
      .eq("id_contrat", id)
      .eq("workspace_id", workspaceId)
      .not("deleted_at", "is", null)
      .select("id_contrat")
      .maybeSingle();
    if (error) throw repositoryError("Impossible de supprimer définitivement le contrat.", error);
    if (!data) throw new Error("Ce contrat n’est plus dans la corbeille ou vous n’avez pas le droit de le supprimer.");
  }

  private async updateManyWithAudit(
    workspaceId: string,
    contractIds: string[],
    action: "status" | "dossier" | "duration",
    nextValues: (contract: Contract) => Partial<Contract>,
    databasePatch: (contract: Contract) => Record<string, unknown>,
    errorMessage: string
  ): Promise<number> {
    const client = getSupabaseClient();
    const { data, error } = await client
      .from("contrat")
      .select("*, identification(*), contract_tags(tags(*))")
      .eq("workspace_id", workspaceId)
      .in("id_contrat", contractIds)
      .is("deleted_at", null);
    if (error || !data) {
      throw repositoryError(errorMessage, error);
    }

    const contracts = data.map(mapContract);
    await Promise.all(contracts.map(async (contract) => {
      const changes = buildContractAuditChanges(contract, nextValues(contract));
      if (changes.length === 0) return;
      const auditHistory = appendContractAuditEntry(contract.auditHistory, {
        action,
        previous: contract,
        changes
      });
      const { error: updateError } = await client
        .from("contrat")
        .update({
          ...databasePatch(contract),
          historique_saisie: serializeContractAudit(auditHistory)
        } as any)
        .eq("id_contrat", contract.id)
        .eq("workspace_id", workspaceId);
      if (updateError) {
        throw repositoryError(errorMessage, updateError);
      }
    }));

    return contracts.length;
  }
}

function normalizeTagName(name: string) {
  return name.trim().replace(/\s+/g, " ");
}

function fallbackTagColor(name: string) {
  let hash = 0;
  for (const char of name) {
    hash = (hash * 31 + char.charCodeAt(0)) % 360;
  }
  return `hsl(${hash}, 70%, 42%)`;
}

class SupabaseTagRepository implements TagRepository {
  async list(workspaceId: string): Promise<Tag[]> {
    const client = getSupabaseClient();
    const query = client.from("tags").select("*", { count: "exact" })
      .eq("workspace_id", workspaceId).is("deleted_at", null)
      .order("name", { ascending: true })
      .order("id", { ascending: true });
    const data = await fetchAllPages(async (from, to) => {
      const { data, error, count } = await query.range(from, to);
      if (error || !data) throw repositoryError("Impossible de charger les Post-it.", error);
      return { items: data, total: count };
    });
    return data.map(mapTag);
  }

  async create(input: CreateTagInput): Promise<Tag> {
    const client = getSupabaseClient();
    const name = normalizeTagName(input.name);
    if (!name) {
      throw new Error("Le nom du Post-it est obligatoire.");
    }

    const { data: existing, error: existingError } = await (client
      .from("tags")
      .select("*") as any)
      .eq("workspace_id", input.workspaceId)
      .ilike("name", name)
      .is("deleted_at", null)
      .limit(1)
      .maybeSingle();
    if (existingError) {
      throw repositoryError("Impossible de vérifier le Post-it.", existingError);
    }
    if (existing) {
      return mapTag(existing);
    }

    const payload = {
      id: (input as CreateTagInput & { id?: string }).id || crypto.randomUUID(),
      workspace_id: input.workspaceId,
      name,
      color: input.color || fallbackTagColor(name),
      created_by: input.createdBy ?? null
    };
    const { data, error } = await (client
      .from("tags")
      .insert(payload as any) as any)
      .select("*")
      .single();

    if (error || !data) {
      throw repositoryError("Impossible de créer le Post-it.", error);
    }
    return mapTag(data);
  }

  async changeAssignments({ action, contractIds, tagId }: TagAssignmentChange): Promise<Set<string>> {
    if (!contractIds.length) return new Set();
    const links = getSupabaseClient().from("contract_tags");
    if (action === "add") {
      const rows = contractIds.map(contract_id => ({ contract_id, tag_id: tagId }));
      // Associations are insert/delete only. Retries after a lost reply are idempotent.
      const options = { onConflict: "contract_id,tag_id", ignoreDuplicates: true };
      const { error } = await (rows.length === 1 ? links.upsert(rows[0], options) : links.upsert(rows, options));
      if (error) throw repositoryError("Impossible d'ajouter le Post-it au contrat.", error);
    } else {
      const deletion = links.delete().eq("tag_id", tagId);
      const { error } = await (contractIds.length === 1
        ? deletion.eq("contract_id", contractIds[0])
        : deletion.in("contract_id", contractIds));
      if (error) throw repositoryError("Impossible de retirer le Post-it du contrat.", error);
    }
    return new Set(contractIds);
  }

  async assignToContract(workspaceId: string, contractId: string, tagId: string): Promise<void> {
    await this.changeAssignments({ workspaceId, contractIds: [contractId], tagId, action: "add" });
  }

  async removeFromContract(workspaceId: string, contractId: string, tagId: string): Promise<void> {
    await this.changeAssignments({ workspaceId, contractIds: [contractId], tagId, action: "remove" });
  }
}

class SupabaseAutocompleteRepository implements AutocompleteRepository {
  private async getByType(workspaceId: string, type: string): Promise<any[]> {
    const client = getSupabaseClient();
    const query = client.from("autocompletion").select("*", { count: "exact" })
      .eq("workspace_id", workspaceId).eq("type", type)
      .order("order_index", { ascending: true }).order("id", { ascending: true });
    return fetchAllPages(async (from, to) => {
      const { data, error, count } = await query.range(from, to);
      if (error || !data) throw repositoryError("Impossible de charger les suggestions.", error);
      return { items: data, total: count };
    });
  }

  async getAddresses(workspaceId: string): Promise<AddressSuggestion[]> {
    const data = await this.getByType(workspaceId, "address");
    return data.map(r => ({ 
      id: r.id, 
      label: r.label, 
      prefix: r.prefix,
      labelFeminine: r.label_feminine,
      order: r.order_index 
    }));
  }

  async getPositions(workspaceId: string): Promise<PositionSuggestion[]> {
    const data = await this.getByType(workspaceId, "position");
    return data.map(r => {
      return { 
        id: r.id, 
        label: r.label, 
        prefix: r.prefix,
        labelFeminine: r.label_feminine,
        salaries: r.salaries || [], 
        order: r.order_index 
      };
    });
  }

  async getInstitutions(workspaceId: string): Promise<InstitutionSuggestion[]> {
    const data = await this.getByType(workspaceId, "institution");
    return data.map(r => ({ 
      id: r.id, 
      label: r.label, 
      prefix: r.prefix,
      labelFeminine: r.label_feminine,
      department: r.department,
      commune: r.commune,
      institutionType: r.institution_type,
      source: r.source_url,
      version: r.version,
      addressKeywords: typeof r.address_keywords === 'string' ? JSON.parse(r.address_keywords) : (r.address_keywords || []), 
      order: r.order_index 
    }));
  }

  async addAddress(workspaceId: string, label: string, createdBy?: string): Promise<AddressSuggestion> {
    const client = getSupabaseClient();
    const id = crypto.randomUUID();
    const payload = { id, workspace_id: workspaceId, type: "address", label, order_index: 0, created_by: createdBy };
    const { error } = await (client.from("autocompletion").insert(payload as any) as any);
    if (error) throw repositoryError("Impossible d'ajouter l'adresse.", error);
    return { id, label, order: 0 };
  }

  async updateAddress(id: string, label: string, prefix?: string | null, labelFeminine?: string | null): Promise<void> {
    const client = getSupabaseClient();
    const { error } = await (client.from("autocompletion").update({ label, prefix, label_feminine: labelFeminine } as any).eq("id", id) as any);
    if (error) throw repositoryError("Impossible de modifier l'adresse.", error);
  }

  async deleteAddress(id: string): Promise<void> {
    const client = getSupabaseClient();
    const { error } = await (client.from("autocompletion").delete().eq("id", id) as any);
    if (error) throw repositoryError("Impossible de supprimer l'adresse.", error);
  }

  async addPosition(workspaceId: string, label: string, salaries: number[], createdBy?: string): Promise<PositionSuggestion> {
    const client = getSupabaseClient();
    const id = crypto.randomUUID();
    const payload = { 
      id, 
      workspace_id: workspaceId, 
      type: "position", 
      label, 
      salaries,
      order_index: 0, 
      created_by: createdBy 
    };
    const { error } = await (client.from("autocompletion").insert(payload as any) as any);
    if (error) throw repositoryError("Impossible d'ajouter le poste.", error);
    return { id, label, salaries, order: 0 };
  }

  async updatePosition(id: string, label: string, salaries: number[], prefix?: string | null, labelFeminine?: string | null): Promise<void> {
    const client = getSupabaseClient();
    const { error } = await (client.from("autocompletion").update({
      label, 
      salaries,
      prefix,
      label_feminine: labelFeminine
    } as any).eq("id", id) as any);
    if (error) throw repositoryError("Impossible de modifier le poste.", error);
  }

  async deletePosition(id: string): Promise<void> {
    const client = getSupabaseClient();
    const { error } = await (client.from("autocompletion").delete().eq("id", id) as any);
    if (error) throw repositoryError("Impossible de supprimer le poste.", error);
  }

  async addInstitution(
    workspaceId: string,
    label: string,
    addressKeywords: string[],
    _createdBy?: string,
    department?: string | null,
    commune?: string | null
  ): Promise<InstitutionSuggestion> {
    const raw = localStorage.getItem('contribution_auth');
    const token = raw ? (JSON.parse(raw) as {taskSessionToken?:string}).taskSessionToken : undefined;
    if (!token) throw new Error('Session utilisateur indisponible.');
    const {data,error} = await getSupabaseClient().rpc('learn_institution', {
      p_session_token:token, p_workspace_id:workspaceId,
      p_entry:{label:label.trim(),addressKeywords,institutionType:inferInstitutionType(label),
        department:department ? DEPARTMENTS.find(d => normalizeInstitution(d) === normalizeInstitution(department)) ?? null : null,
        commune:commune?.trim() || null}
    });
    if (error) throw repositoryError("Impossible d'ajouter l'affectation.",error);
    return data as unknown as InstitutionSuggestion;
  }

  async updateInstitution(
    id: string, label: string, addressKeywords: string[],
    _prefix?: string | null, _labelFeminine?: string | null,
    department?: string | null, commune?: string | null
  ): Promise<void> {
    const client = getSupabaseClient();
    const {data:previous,error:readError} = await client.from('autocompletion').select('*').eq('id',id).eq('type','institution').single();
    if (readError || !previous) throw repositoryError('Institution inaccessible.',readError);
    const raw = localStorage.getItem('contribution_auth');
    const token = raw ? (JSON.parse(raw) as {taskSessionToken?:string}).taskSessionToken : undefined;
    if (!token) throw new Error('Session utilisateur indisponible.');
    const {error} = await client.rpc('save_institution', {
      p_session_token:token,p_workspace_id:previous.workspace_id,
      p_entry:{id,label,addressKeywords,department:department ? DEPARTMENTS.find(d => normalizeInstitution(d) === normalizeInstitution(department)) ?? null : null,
        commune:commune?.trim() || null,institutionType:previous.institution_type ?? inferInstitutionType(label) ?? 'Autre',source:previous.source_url,version:previous.version}
    });
    if (error) throw repositoryError("Impossible de modifier l'affectation.",error);
  }

  async deleteInstitution(id: string): Promise<void> {
    const client = getSupabaseClient();
    const { error } = await (client.from("autocompletion").delete().eq("id", id) as any);
    if (error) throw repositoryError("Impossible de supprimer l'affectation.", error);
  }
}

class OfflineFirstAutocompleteRepository implements AutocompleteRepository {
  private readonly local = new SqliteAutocompleteRepository();
  private readonly remote = new SupabaseAutocompleteRepository();
  async getAddresses(workspaceId: string) {
    if (!hasCachedSuggestions('addresses', workspaceId) && navigator.onLine) {
      try { cacheSuggestions({ addresses: await this.remote.getAddresses(workspaceId) }, workspaceId); }
      catch (error) { if (!isOfflineFailure(error)) throw error; }
    }
    return this.local.getAddresses(workspaceId);
  }
  async getPositions(workspaceId: string) {
    if (!hasCachedSuggestions('positions', workspaceId) && navigator.onLine) {
      try { cacheSuggestions({ positions: await this.remote.getPositions(workspaceId) }, workspaceId); }
      catch (error) { if (!isOfflineFailure(error)) throw error; }
    }
    return this.local.getPositions(workspaceId);
  }
  async getInstitutions(workspaceId: string) {
    if (!hasCachedSuggestions('institutions', workspaceId) && navigator.onLine) {
      try { cacheSuggestions({ institutions: await this.remote.getInstitutions(workspaceId) }, workspaceId); }
      catch (error) { if (!isOfflineFailure(error)) throw error; }
    }
    return this.local.getInstitutions(workspaceId);
  }

  private async save<T extends { id: string }>(scope: 'addresses' | 'positions' | 'institutions', workspaceId: string, before: T | null, after: T | null, learn = false) {
    await queueReferenceChange(workspaceId, { scope, learn, patches: [{ id: (after ?? before)!.id,
      before: before as ReferenceEntry | null, after: after as ReferenceEntry | null }] });
    return after!;
  }
  async addAddress(workspaceId: string, label: string, _createdBy?: string) {
    const existing = (await this.getAddresses(workspaceId)).find(entry => normalizeInstitution(entry.label) === normalizeInstitution(label));
    if (existing) return existing;
    return this.save('addresses', workspaceId, null, { id: createId(), label: label.trim(), order: 0 }, true);
  }
  async updateAddress(id: string, label: string, prefix?: string | null, labelFeminine?: string | null) {
    const workspaceId = referenceWorkspace();
    const before = (await this.getAddresses(workspaceId)).find(entry => entry.id === id);
    if (!before) throw new Error('Adresse introuvable.');
    await this.save('addresses', workspaceId, before, { ...before, label, prefix: prefix ?? null, labelFeminine: labelFeminine ?? null });
  }
  async deleteAddress(id: string) {
    const workspaceId = referenceWorkspace();
    const before = (await this.getAddresses(workspaceId)).find(entry => entry.id === id);
    if (before) await this.save('addresses', workspaceId, before, null);
  }
  async addPosition(workspaceId: string, label: string, salaries: number[], _createdBy?: string) {
    return this.save('positions', workspaceId, null, { id: createId(), label: label.trim(), salaries, order: 0 });
  }
  async updatePosition(id: string, label: string, salaries: number[], prefix?: string | null, labelFeminine?: string | null) {
    const workspaceId = referenceWorkspace();
    const before = (await this.getPositions(workspaceId)).find(entry => entry.id === id);
    if (!before) throw new Error('Poste introuvable.');
    await this.save('positions', workspaceId, before, { ...before, label, salaries, prefix: prefix ?? null, labelFeminine: labelFeminine ?? null });
  }
  async deletePosition(id: string) {
    const workspaceId = referenceWorkspace();
    const before = (await this.getPositions(workspaceId)).find(entry => entry.id === id);
    if (before) await this.save('positions', workspaceId, before, null);
  }
  async addInstitution(workspaceId: string, label: string, addressKeywords: string[], _createdBy?: string, department?: string | null, commune?: string | null): Promise<InstitutionSuggestion> {
    const existing = (await this.getInstitutions(workspaceId)).find(entry => normalizeInstitution(entry.label) === normalizeInstitution(label));
    if (existing) return existing;
    return this.save('institutions', workspaceId, null, { id: createId(), label: label.trim(), addressKeywords, order: 0, version: 1,
      institutionType: inferInstitutionType(label), department: department ? DEPARTMENTS.find(d => normalizeInstitution(d) === normalizeInstitution(department)) ?? null : null,
      commune: commune?.trim() || null }, true);
  }
  async updateInstitution(id: string, label: string, addressKeywords: string[], _prefix?: string | null, _labelFeminine?: string | null, department?: string | null, commune?: string | null) {
    const workspaceId = referenceWorkspace();
    const before = (await this.getInstitutions(workspaceId)).find(entry => entry.id === id);
    if (!before) throw new Error('Institution introuvable.');
    await this.save('institutions', workspaceId, before, { ...before, label, addressKeywords,
      department: department ? DEPARTMENTS.find(d => normalizeInstitution(d) === normalizeInstitution(department)) ?? null : null,
      commune: commune?.trim() || null, version: (before.version ?? 0) + 1 });
  }
  async deleteInstitution(id: string) {
    const workspaceId = referenceWorkspace();
    const before = (await this.getInstitutions(workspaceId)).find(entry => entry.id === id);
    if (before) await this.save('institutions', workspaceId, before, null);
  }
}

class OfflineFirstPrintJobRepository implements PrintJobRepository {
  private readonly local = new LocalPrintJobRepository();
  async create(workspaceId: string, contractIds: string[]): Promise<ContractPrintJob> {
    return this.local.create(workspaceId, contractIds);
  }
}

export type SupabaseSyncState = {
  isOnline: boolean;
  isSyncing: boolean;
  incremental?: boolean;
  additionalErrors?: string[];
  checkingPending?: boolean;
  pendingCount: number;
  lastSyncedAt: string | null;
  lastCheckedAt?: string;
  lastFullSyncedAt?: string | null;
  lastError: string | null;
  cached: ReturnType<typeof getWorkspaceCacheCounts>;
};

let outboxSyncPromise: Promise<void> | null = null;
let activeSyncOperations = 0;
const workspaceSyncPromises = new Map<string, Promise<boolean>>();
// Upload receipts update lastSyncedAt too. Only a completed download or revision
// check can postpone the next check for edits from other devices.
function lastWorkspaceCheck(metadata: ReturnType<typeof getWorkspaceSyncMetadata>) {
  if (metadata.snapshotVersion !== 1 || !metadata.lastFullSyncedAt || !metadata.lastTrashSyncedAt) return;
  return metadata.lastCheckedAt ?? metadata.lastFullSyncedAt;
}

function notifySyncState() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("contribution-offline-sync"));
  }
}

function beginSyncOperation() {
  activeSyncOperations += 1;
  notifySyncState();
}

function endSyncOperation() {
  activeSyncOperations = Math.max(0, activeSyncOperations - 1);
  notifySyncState();
}

export function getSupabaseSyncState(workspaceId: string): SupabaseSyncState {
  const metadata = getWorkspaceSyncMetadata(workspaceId);
  return {
    isOnline: typeof navigator === "undefined" ? true : navigator.onLine,
    isSyncing: activeSyncOperations > 0,
    incremental: isChangeCursor(metadata.remoteRevision),
    pendingCount: getPendingOutboxCount(workspaceId),
    lastSyncedAt: metadata.lastSyncedAt ?? null,
    lastCheckedAt: lastWorkspaceCheck(metadata),
    lastError: getLocalStorageError() ?? selectDb(db => db.outbox.find(item => !item.syncedAt && item.workspaceId === workspaceId && item.lastError)?.lastError) ?? metadata.lastError ?? null,
    lastFullSyncedAt: metadata.lastFullSyncedAt ?? null,
    cached: getWorkspaceCacheCounts(workspaceId)
  };
}

/** Only adjacent identity/creation pairs can bypass the general dependency-aware replay. */
async function sendImportGroup(first: OutboxItem, queued: OutboxItem[], start: number, blocked: Set<string>,
  contracts: SupabaseContractRepository): Promise<number | null> {
  const actor = JSON.parse(localStorage.getItem("contribution_auth") ?? "null");
  if (!actor?.taskSessionToken || actor.id !== first.actorId || actor.workspaceId !== first.workspaceId || usesLegacySupabaseDrafts()) return null;
  const workspaceId = first.workspaceId;
  const live = selectDb(db => {
    const index = db.outbox.findIndex(item => item.id === first.id);
    if (index < 0 || db.outbox.some(item => !item.syncedAt && item.type === "reference.change" && item.payload.scope === "ministers")) return [];
    const window = db.outbox.slice(index, index + 100);
    const prior = new Set(db.outbox.slice(0, index).filter(item => !item.syncedAt && item.workspaceId === workspaceId &&
      item.type === "applicant.upsert").flatMap(item => [item.payload.id, item.payload.nif]));
    const pairs: { person: OutboxItem; creation: OutboxItem }[] = [];
    for (let offset = 0; offset + 1 < window.length; offset += 2) {
      const person = window[offset], creation = window[offset + 1];
      const nif = person.payload.nif;
      if (person.id !== queued[start + offset]?.id || creation.id !== queued[start + offset + 1]?.id ||
        person.type !== "applicant.upsert" || creation.type !== "contract.create" ||
        !nif || prior.has(nif) || (person.payload.id && person.payload.id !== nif) ||
        !person.payload.importContractId || person.payload.importContractId !== creation.payload.id ||
        creation.payload.applicantId !== nif || creation.payload.skipFiscalYearDuplicate !== true ||
        [person, creation].some(op => op.actorId !== actor.id || op.workspaceId !== workspaceId ||
          op.syncedAt || op.lastError || op.correctionPending || outboxKeys(op).some(key => blocked.has(key)))) break;
      pairs.push({ person, creation });
      prior.add(nif);
    }
    return pairs;
  });
  if (!live.length) return 0;
  const rows = live.map(({ person, creation }) => {
    const input = person.payload as unknown as UpsertApplicantInput & { baseApplicant?: Applicant | null };
    const base = input.baseApplicant;
    return {
      applicantOp: person.id, contractOp: creation.id,
      applicant: { ...buildApplicantInsertPayload(input, formatFirstName(input.firstName), formatLastName(input.lastName)),
        modified_at: outboxEditTime(person) },
      base: base ? { updated_at: base.remoteUpdatedAt === null ? null : base.remoteUpdatedAt ?? base.updatedAt,
        created_at: base.createdAt, changes: applicantChanges(input, base, input.nif!) } : null,
      contract: contracts.buildInsertPayload({ ...creation.payload as unknown as Contract, modifiedAt: outboxEditTime(creation) })
    };
  });
  const { data, error } = await getSupabaseClient().rpc("sync_import_creations", {
    p_actor: actor.id, p_workspace_id: workspaceId, p_rows: rows as unknown as Json
  });
  if (error) {
    if (error.code === "PGRST202" || error.code === "42883") return null;
    const failure = repositoryError("Impossible de synchroniser les créations importées.", error);
    // A refused batch cannot be attributed to one row. Keep the queue intact and
    // report it even when only the outbox (not the whole workspace) is syncing.
    if (!isTransientSyncFailure(error)) {
      setWorkspaceSyncMetadata(workspaceId, { lastError: syncErrorMessage(failure) });
      await flushLocalDbWrites();
      notifySyncState();
    }
    throw failure;
  }
  // The server stops before the first exceptional pair. The existing single-row path
  // handles duplicates, concurrent changes and replay of a previously committed UUID.
  if (!Array.isArray(data) || data.length > rows.length) throw new Error("Réponse de synchronisation incomplète.");
  const receipts = data.map((value, i) => {
    const row = value as Record<string, Json>;
    const applicant = mapApplicant(row.applicant);
    const contract = mapContract({ ...(row.contract as object), identification: row.applicant, contract_tags: [] });
    if (row.applicantOp !== rows[i].applicantOp || row.contractOp !== rows[i].contractOp ||
      contract.id !== rows[i].contract.id_contrat || applicant.id !== rows[i].applicant.nif ||
      contract.applicantId !== applicant.id || contract.workspaceId !== workspaceId || applicant.workspaceId !== workspaceId) {
      throw new Error("Référence de synchronisation incorrecte.");
    }
    return { applicantOp: rows[i].applicantOp, contractOp: rows[i].contractOp, applicant, contract };
  });
  if (receipts.length) {
    await acknowledgeImportGroup(workspaceId, receipts);
    notifySyncState();
  }
  return 2 * receipts.length;
}

/** Only combine adjacent, still-pending operations. A tag creation may have
 * reconciled the local tag ID since the initial queue was read. */
function pendingTagGroup(first: OutboxItem, queue: OutboxItem[], start: number, blocked: Set<string>) {
  return selectDb(db => {
    const index = db.outbox.findIndex(item => item.id === first.id);
    const group: { id: string; contractId: string }[] = [];
    // Bound the URL of DELETE ... IN as well as the size of inserts.
    for (const item of db.outbox.slice(index, index + 100)) {
      const { contractId, tagId } = item.payload;
      if (item.id !== queue[start + group.length]?.id || item.syncedAt || item.type !== first.type ||
          item.workspaceId !== first.workspaceId || item.actorId !== first.actorId ||
          typeof contractId !== "string" || !contractId || tagId !== first.payload.tagId ||
          outboxKeys(item).some(key => blocked.has(key))) break;
      group.push({ id: item.id, contractId });
    }
    return group;
  });
}

function syncPendingOutbox() {
  if (outboxSyncPromise) return outboxSyncPromise;
  let didBegin = false;

  outboxSyncPromise = withBrowserLock("outbox-sync", async () => {
    await refreshLocalDb();
    if (typeof navigator !== "undefined" && !navigator.onLine) return;
    if (isSupabaseRestricted()) throw restrictionError();
    beginSyncOperation();
    didBegin = true;

    const applicants = new SupabaseApplicantRepository();
    const contracts = new SupabaseContractRepository();
    const dossiers = new SupabaseDossierRepository();
    const tags = new SupabaseTagRepository();

    const blockedKeys = new Set<string>();
    const queue = getPendingOutbox();
    try {
      await beforeReplay(origin => saveRecoveryCheckpoint(origin, queue));
    } catch (cause) {
      const message = "Copie de reprise impossible. Modifications conservées en attente sur cet appareil.";
      for (const workspaceId of new Set(queue.map(op => op.workspaceId))) {
        setWorkspaceSyncMetadata(workspaceId, { lastError: message });
      }
      await flushLocalDbWrites();
      throw repositoryError(message, cause);
    }
    let batchesAvailable = true;
    let individualTagsUntil = 0;
    for (let index = 0; index < queue.length; index++) {
      if (isSupabaseRestricted()) throw restrictionError();
      const queued = queue[index];
      const item = selectDb(db => db.outbox.find(current => !current.syncedAt && current.id === queued.id));
      if (!item) continue;
      const modifiedAt = outboxEditTime(item);
      const keys = outboxKeys(item);
      const writes = outboxWriteKeys(item);
      if (keys.some((key) => blockedKeys.has(key))) {
        writes.forEach((key) => blockedKeys.add(key));
        setOutboxError(item.id, "En attente de la résolution d’une action liée à ce contrat.", undefined, "dependency");
        continue;
      }
      if (batchesAvailable && item.type === "applicant.upsert" && item.payload.importContractId) {
        if (typeof navigator !== "undefined" && !navigator.onLine) return;
        // Failures here leave the entire unacknowledged suffix durable for retry.
        const sent = await sendImportGroup(item, queue, index, blockedKeys, contracts);
        if (sent === null) batchesAvailable = false;
        if (sent) { index += sent - 1; continue; }
      }
      let syncedContract: Contract | undefined;
      const syncedContracts: Contract[] = [];
      const identityRevision = captureIdentityCacheRevision();
      let syncedDossier: Dossier | undefined;
      let syncedApplicant: Applicant | undefined;
      let syncedApplicantFromId: string | undefined;
      let syncedApplicantSourceId: string | undefined;
      try {
        if (typeof navigator !== "undefined" && !navigator.onLine) return;
        const actor = JSON.parse(localStorage.getItem("contribution_auth") ?? "null");
        if (item.actorId && item.actorId !== actor?.id) throw new Error("Reconnectez le compte ayant effectué cette modification pour la synchroniser.");
        // Only earlier identity writes are prerequisites. Later edits must keep
        // their position, especially when a list operation separates them.
        let acknowledged = [item.id];
        if ((item.type === "contract.create" || item.type === "contract.update") && selectDb(db =>
          db.outbox.slice(0, db.outbox.findIndex(pending => pending.id === item.id)).some(pending => !pending.syncedAt &&
          pending.workspaceId === item.workspaceId && pending.type === "applicant.upsert" &&
          (item.payload.nif && pending.payload.nif === item.payload.nif || item.payload.applicantId && pending.payload.id === item.payload.applicantId)))) {
          keys.filter(key => key.includes(":contract:")).forEach(key => blockedKeys.add(key));
          setOutboxError(item.id, "La fiche d’identification doit être synchronisée avant ce contrat.", undefined, "dependency");
          continue;
        }
        if (item.type === "reference.change") {
          await syncReferenceChange(item);
        } else if (item.type === "print.create") {
          const job = item.payload as unknown as ContractPrintJob;
          const { error } = await getSupabaseClient().from("contract_print_jobs").upsert({
            id: job.id, workspace_id: job.workspaceId, contract_ids_json: JSON.stringify(job.contractIds),
            created_at: job.createdAt, printed_at: job.printedAt
          } as any, { onConflict: "id", ignoreDuplicates: true });
          if (error) throw error;
        } else if (item.type === "pin.set") {
          if (!actor?.taskSessionToken || actor.id !== item.payload.userId || actor.workspaceId !== item.workspaceId) {
            throw new Error("Reconnectez le compte ayant épinglé ce contrat pour le synchroniser.");
          }
          const { data, error } = await getSupabaseClient().rpc("set_pinned_contract", {
            p_session_token: actor.taskSessionToken,
            p_contract_id: String(item.payload.contractId), p_pinned: Boolean(item.payload.pinned)
          });
          if (error) throw error;
          // A later local toggle must stay visible while this request is acknowledged.
          if (!getPendingOutbox().some(next => next.id !== item.id && next.type === "pin.set" && next.payload.userId === actor.id)) {
            cachePinnedContracts(actor.id, data ?? []);
          }
        } else if (item.type === "list.operation") {
          await syncQueuedList(item);
        } else if (item.type === "applicant.upsert") {
          const payload = item.payload as unknown as UpsertApplicantInput;
          const candidate = payload.importContractId && getPendingOutbox().find(pending =>
            pending.workspaceId === item.workspaceId && pending.actorId === item.actorId &&
            pending.type === "contract.create" && pending.payload.id === payload.importContractId);
          const creation = candidate && await isImportedContractCreation(candidate) ? candidate : undefined;
          if (payload.importContractId && !creation) {
            // The importer persists identity and contract in separate steps.
            // Wait for the contract; drop only an already skipped/abandoned row.
            if (readSkippedContractIds(item.workspaceId).has(payload.importContractId) ||
              (!await hasImportRequest(item.workspaceId, payload.importContractId) &&
                !loadDb().contracts.some(contract => contract.workspaceId === item.workspaceId && contract.id === payload.importContractId))) {
              removeOutboxItem(item.id);
              setWorkspaceSyncMetadata(item.workspaceId, {
                lastError: getPendingOutbox().find(pending => pending.workspaceId === item.workspaceId && pending.lastError)?.lastError ?? null
              });
              await flushLocalDbWrites();
              notifySyncState();
            }
            continue;
          }
          let duplicate: Contract | undefined;
          if (creation && !await contracts.getById(payload.importContractId!, true)) {
            try { await contracts.checkFiscalYearDuplicate(creation.payload as unknown as Contract); }
            catch (error) {
              if (!(error instanceof FiscalYearDuplicateError)) throw error;
              duplicate = error.duplicate;
            }
          }
          if (creation && duplicate) {
            // Ignore the row before uploading its identity changes as well.
            syncedApplicant = await applicants.getById(payload.id || payload.nif || "") ?? undefined;
            skipDuplicateContract(creation, duplicate);
            syncedContract = duplicate;
          } else {
            const applicant = await applicants.syncOffline(payload, modifiedAt);
            syncedApplicantSourceId = payload.id || undefined;
            syncedApplicantFromId = payload.nif || payload.id || undefined;
            syncedApplicant = applicant;
          }
        } else if (item.type === "applicant.delete") {
          const payload = item.payload as { id?: string };
          if (payload.id) {
            await applicants.softDelete(payload.id, item.workspaceId, modifiedAt);
            syncedApplicant = await applicants.getById(payload.id, true) ?? undefined;
          }
        } else if (item.type === "contract.create") {
          const payload = item.payload as unknown as Contract;
          if (getPendingOutbox().some(pending => pending.type === 'reference.change' && pending.payload.scope === 'ministers' &&
            (pending.payload.patches as { id: string; before: unknown }[]).some(patch => patch.id === payload.ministerId && !patch.before))) {
            throw new Error('Le ministre de ce contrat doit être synchronisé avant le contrat.');
          }
          const existing = await contracts.getById(payload.id, true);
          if (existing && !sameQueuedContract(existing, payload)) {
            const base = item.payload.baseContract as Contract | undefined;
            if ((existing.draftId || LEGACY_DRAFT.id) !== (payload.draftId || LEGACY_DRAFT.id) || existing.workspaceId !== payload.workspaceId || existing.createdBy !== payload.createdBy || (existing.ministerId || LEGACY_MINISTER.id) !== (payload.ministerId || LEGACY_MINISTER.id)) {
              throw new Error("Ce contrat n’est plus accessible avec les mêmes références. Le contrat local est conservé.");
            }
            // A previous INSERT may have committed before its response was lost.
            // Correct that same record with the original base, never INSERT again.
            syncedContract = await contracts.syncOfflineUpdate({ ...payload, baseContract: base }, modifiedAt);
          } else {
            if (!existing) await contracts.checkFiscalYearDuplicate(payload);
            syncedContract = existing ?? await contracts.create({ ...payload, modifiedAt } as typeof payload);
          }
        } else if (item.type === "contract.update") {
          const payload = item.payload as Partial<UpdateContractInput> & {
            id?: string;
            contractIds?: string[];
            status?: ContractStatus;
            previousStatus?: ContractStatus;
            changedAt?: string;
            durationMonths?: number;
            dossierId?: string | null;
          };
          if (payload.id) {
            syncedContract = await contracts.syncOfflineUpdate(payload as UpdateContractInput, modifiedAt);
          } else if (Array.isArray(payload.contractIds) && payload.status) {
            for (const id of payload.contractIds) {
              syncedContracts.push(await contracts.syncOfflineStatus(
                item.workspaceId, id, payload.status, payload.previousStatus, modifiedAt
              ));
            }
          } else if (Array.isArray(payload.contractIds) && typeof payload.durationMonths === "number") {
            for (const id of payload.contractIds) {
              const saved = await contracts.syncOfflineUpdate({ id, durationMonths: payload.durationMonths }, modifiedAt);
              syncedContracts.push(saved);
            }
          } else if (Array.isArray(payload.contractIds) && "dossierId" in payload) {
            for (const id of payload.contractIds) {
              const saved = await contracts.syncOfflineUpdate({ id, dossierId: payload.dossierId ?? null }, modifiedAt);
              syncedContracts.push(saved);
            }
          }
        } else if (item.type === "contract.delete") {
          const payload = item.payload as { id?: string; baseContract?: Contract };
          if (payload.id) {
            await contracts.softDelete(payload.id, item.workspaceId, payload.baseContract, modifiedAt);
            syncedContract = await contracts.getById(payload.id, true) ?? undefined;
          }
        } else if (item.type === "contract.restore") {
          const id = item.payload.id as string;
          await contracts.restore(id, item.workspaceId, modifiedAt);
          syncedContract = await contracts.getById(id, true) ?? undefined;
        } else if (item.type === "dossier.create") {
          const payload = item.payload as unknown as CreateDossierInput & { id?: string };
          const dossier = await dossiers.create({ ...payload, modifiedAt } as typeof payload);
          if (payload.id && payload.id !== dossier.id) {
            // An import can reuse a matching destination. Local edits and deletions
            // must never be replayed against a different folder with the same name.
            if (getPendingOutbox().some(op => op.workspaceId === item.workspaceId &&
              (op.type === "dossier.update" || op.type === "dossier.delete") && op.payload.id === payload.id)) {
              throw new Error("Un autre dossier porte ce nom. Ses données et ses contrats ont été conservés.");
            }
            replaceLocalDossierId(item.workspaceId, payload.id, dossier);
          }
          syncedDossier = dossier;
        } else if (item.type === "dossier.update") {
          const payload = item.payload as unknown as UpdateDossierInput;
          const dossier = await dossiers.syncOfflineUpdate(payload, modifiedAt);
          syncedDossier = dossier;
        } else if (item.type === "dossier.delete") {
          const payload = item.payload as { id?: string; workspaceId?: string; contractIds?: string[] };
          if (payload.id) {
            await dossiers.delete(payload.id, payload.workspaceId ?? item.workspaceId, modifiedAt);
            syncedDossier = await dossiers.getById(payload.id, true) ?? undefined;
            if (payload.contractIds?.length) syncedContracts.push(...await contracts.getByIds(payload.contractIds, item.workspaceId));
          }
        } else if (item.type === "tag.create") {
          const payload = item.payload as unknown as CreateTagInput & { id?: string };
          const tag = await tags.create(payload);
          if (payload.id && payload.id !== tag.id) {
            replaceLocalTagId(item.workspaceId, payload.id, tag);
          }
          cacheTag(tag);
        } else if (item.type === "tag.assign" || item.type === "tag.remove") {
          const payload = item.payload as { contractId?: string; tagId?: string };
          if (payload.contractId && payload.tagId) {
            const group = index < individualTagsUntil ? [] : pendingTagGroup(item, queue, index, blockedKeys);
            if (group.length > 1) {
              try {
                await tags.changeAssignments({ workspaceId: item.workspaceId, tagId: payload.tagId,
                  contractIds: group.map(row => row.contractId), action: item.type === "tag.assign" ? "add" : "remove" });
                acknowledged = group.map(row => row.id);
              } catch (error) {
                if (isTransientSyncFailure(error)) throw error;
                // A rejected batch cannot identify the failing contract. Retry
                // its rows separately with the usual dependency checks.
                individualTagsUntil = index + group.length;
              }
            }
            if (acknowledged.length === 1) {
              if (item.type === "tag.assign") await tags.assignToContract(item.workspaceId, payload.contractId, payload.tagId);
              else await tags.removeFromContract(item.workspaceId, payload.contractId, payload.tagId);
            }
          }
        }
        removeOutboxItems(acknowledged);
        index += acknowledged.length - 1;
        if (syncedContract) cacheContract(syncedContract);
        cacheContracts(syncedContracts, identityRevision);
        if (syncedDossier) cacheDossier(syncedDossier);
        if (syncedApplicant) {
          if (syncedApplicantSourceId && syncedApplicantSourceId !== syncedApplicant.id) {
            replaceLocalApplicantId(item.workspaceId, syncedApplicantSourceId, syncedApplicant);
          }
          if (syncedApplicantFromId && syncedApplicantFromId !== syncedApplicant.id) {
            replaceLocalApplicantId(item.workspaceId, syncedApplicantFromId, syncedApplicant);
          }
          cacheApplicant(syncedApplicant);
          recordApplicantSyncAcknowledgement(syncedApplicant, [syncedApplicantSourceId, syncedApplicantFromId]);
        }

        setWorkspaceSyncMetadata(item.workspaceId, {
          lastSyncedAt: new Date().toISOString(),
          lastError: selectDb(db => db.outbox.find(pending => !pending.syncedAt && pending.workspaceId === item.workspaceId && pending.lastError)?.lastError) ?? null
        });
        await flushLocalDbWrites();
        notifySyncState();
      } catch (error) {
        if (error instanceof FiscalYearDuplicateError && await isImportedContractCreation(item)) {
          skipDuplicateContract(item, error.duplicate);
          cacheContract(error.duplicate);
          setWorkspaceSyncMetadata(item.workspaceId, {
            lastError: getPendingOutbox().find(pending => pending.workspaceId === item.workspaceId && pending.lastError)?.lastError ?? null
          });
          await flushLocalDbWrites();
          notifySyncState();
          continue;
        }
        // A quota failure leaves the original edit, its dependencies and any
        // previous conflict intact. Only a server receipt can remove the edit.
        if (isServiceRestriction(error)) throw error;
        // A failed transport says nothing about the queued data. Stop this pass
        // and let the caller retry, without marking the operation as rejected.
        if (isTransientSyncFailure(error)) {
          setOutboxError(item.id, null, undefined, "temporary");
          await flushLocalDbWrites();
          notifySyncState();
          throw error;
        }
        const message = syncErrorMessage(error);
        setOutboxError(item.id, message, error instanceof OfflineConflict ? { fields: error.fields, remote: error.remote } : undefined, syncFailureKind(item, error));
        await flushLocalDbWrites();
        setWorkspaceSyncMetadata(item.workspaceId, { lastError: message });
        notifySyncState();
        writes.forEach((key) => blockedKeys.add(key));
        console.error("Impossible de synchroniser une action locale.", error);
      }
    }
  }).finally(() => {
    outboxSyncPromise = null;
    if (didBegin) endSyncOperation();
  });

  return outboxSyncPromise;
}

/** Restore confirmed server data before dropping this contract's queued edits. */
export async function discardContractSyncChanges(contract: Contract, expectedIds: string[]) {
  if (!navigator.onLine) throw new Error("Reconnectez-vous pour récupérer la version du serveur.");
  await withBrowserLock("outbox-sync", async () => {
    await refreshLocalDb();
    const pending = getPendingOutbox();
    const selected = discardableContractChanges(contract, pending);
    const assertUnchanged = (items: typeof selected) => {
      if (!items.length || items.length !== expectedIds.length || items.some(item => !expectedIds.includes(item.id))) {
        throw new Error("Les modifications ont changé. Actualisez avant de réessayer.");
      }
    };
    assertUnchanged(selected);
    if (pending.some(item => item.workspaceId === contract.workspaceId && item.type === "contract.create" && item.payload.id === contract.id)) {
      throw new Error("Ce contrat n’existe pas encore sur le serveur.");
    }
    const remote = await new SupabaseContractRepository().getById(contract.id);
    if (!remote || remote.workspaceId !== contract.workspaceId) throw new Error("La version du serveur est introuvable. Les modifications sont conservées.");
    await refreshLocalDb();
    const db = loadDb();
    const current = discardableContractChanges(contract, db.outbox);
    assertUnchanged(current);
    if (JSON.stringify(current) !== JSON.stringify(selected)) throw new Error("Les modifications ont changé. Réessayez.");
    const actor = JSON.parse(localStorage.getItem("contribution_auth") ?? "null");
    if (current.some(item => item.actorId && item.actorId !== actor?.id)) throw new Error("Reconnectez le compte ayant effectué ces modifications.");
    db.outbox = db.outbox.flatMap(item => {
      if (!expectedIds.includes(item.id)) return [item];
      if (Array.isArray(item.payload.contractIds)) {
        const contractIds = item.payload.contractIds.filter(id => id !== contract.id);
        if (contractIds.length) return [{ ...item, payload: { ...item.payload, contractIds } }];
      }
      return [];
    });
    const index = db.contracts.findIndex(item => item.id === contract.id && item.workspaceId === contract.workspaceId);
    if (index < 0) throw new Error("Le contrat local a changé. Actualisez avant de réessayer.");
    db.contracts[index] = remote;
    db.contractTags = db.contractTags.filter(item => item.contractId !== contract.id);
    for (const tag of remote.tags ?? []) {
      if (!db.tags.some(item => item.id === tag.id)) db.tags.push(tag);
      db.contractTags.push({ contractId: contract.id, tagId: tag.id, createdAt: new Date().toISOString() });
    }
    db.syncMetadata[contract.workspaceId] = { ...db.syncMetadata[contract.workspaceId],
      lastError: db.outbox.find(item => !item.syncedAt && item.workspaceId === contract.workspaceId && item.lastError)?.lastError ?? null };
    saveDb(db);
    await flushLocalDbWrites();
    notifySyncState();
  });
}

export function syncSupabaseOutbox() {
  return syncPendingOutbox();
}

// A successful probe wakes every tab. Serialize the download as well as the
// upload so two tabs cannot apply the same delta to the shared workspace.
export function recoverSupabaseWorkspace(workspaceId: string) {
  const previous = getWorkspaceSyncMetadata(workspaceId);
  const checkedAt = lastWorkspaceCheck(previous);
  const cursor = previous.remoteRevision;
  return withBrowserLock("workspace-recovery:" + workspaceId, async () => {
    // The outbox lock refreshes the durable database, even for an empty queue.
    await syncPendingOutbox();
    const current = getWorkspaceSyncMetadata(workspaceId);
    if (!current.lastError && lastWorkspaceCheck(current) &&
        (lastWorkspaceCheck(current) !== checkedAt || current.remoteRevision !== cursor)) return;
    await syncSupabaseWorkspace(workspaceId, { force: true });
  });
}

/** Raw server reads for explicit resolutions; never return an optimistic cache. */
export async function readSyncResolutionRecord(kind: "contract" | "applicant" | "dossier" | "tag", id: string, workspaceId: string): Promise<Contract | Applicant | Dossier | Tag | null> {
  let record: Contract | Applicant | Dossier | Tag | null;
  if (kind === "contract") record = await new SupabaseContractRepository().getById(id, true);
  else if (kind === "applicant") record = await new SupabaseApplicantRepository().getById(id, true);
  else if (kind === "dossier") record = await new SupabaseDossierRepository().getById(id, true);
  else {
    const { data, error } = await getSupabaseClient().from("tags").select("*").eq("id", id).eq("workspace_id", workspaceId).maybeSingle();
    if (error) throw repositoryError("Impossible de charger le Post-it.", error);
    record = data ? mapTag(data) : null;
  }
  if (record && record.workspaceId !== workspaceId) throw new Error("Donnée inaccessible dans cet espace.");
  return record;
}

/** Uses the normal guarded trash operation, never permanent deletion. */
export async function deleteSyncResolutionContract(contract: Contract, modifiedAt: string) {
  if (contract.deletedAt) return;
  let query = getSupabaseClient().from("contrat").update({ deleted_at: modifiedAt, modified_at: modifiedAt,
    historique_saisie: serializeContractAudit(appendContractAuditEntry(contract.auditHistory, { action: "deletion", changes: [] })) } as any)
    .eq("id_contrat", contract.id).eq("workspace_id", contract.workspaceId).is("deleted_at", null);
  query = contract.remoteUpdatedAt === null ? query.is("updated_at", null) : query.eq("updated_at", contract.remoteUpdatedAt ?? contract.updatedAt);
  const { data, error } = await query.select("id_contrat").maybeSingle();
  if (error) throw repositoryError("Impossible de supprimer le contrat.", error);
  if (!data) throw new Error("Le contrat a changé. Actualisez avant de le supprimer.");
}

/**
 * Refreshes the local workspace used by all regular reads. Background callers
 * can reuse a recent check. Force bypasses the delay, keeping a usable cursor.
 */
export function syncSupabaseWorkspace(
  workspaceId: string,
  options: { force?: boolean; verify?: boolean } = {}
): Promise<boolean> {
  if (!workspaceId || (typeof navigator !== "undefined" && !navigator.onLine)) {
    return Promise.resolve(false);
  }
  const existing = workspaceSyncPromises.get(workspaceId);
  if (existing) return existing;
  if (isSupabaseRestricted()) return Promise.reject(restrictionError());

  const metadata = getWorkspaceSyncMetadata(workspaceId);
  const age = Date.now() - Date.parse(lastWorkspaceCheck(metadata) ?? "");
  const hasPendingChanges = getPendingOutboxCount(workspaceId) > 0;
  if (
    !options.force &&
    !options.verify &&
    metadata.snapshotVersion === 1 &&
    !metadata.lastError &&
    !hasPendingChanges &&
    age >= 0 && age < SYNC_INTERVAL_MS
  ) {
    return Promise.resolve(false);
  }

  // Keep the cursor and the data it describes together while a backup is restored.
  const syncPromise = withBrowserLock("workspace-download:" + workspaceId, async () => {
    beginSyncOperation();
    try {
      if (typeof navigator !== "undefined" && !navigator.onLine) throw new TypeError("offline");
      if (getPendingOutboxCount() || outboxSyncPromise) await syncPendingOutbox();

      const currentMetadata = getWorkspaceSyncMetadata(workspaceId);
      const identityRevision = captureIdentityCacheRevision();
      const session = JSON.parse(localStorage.getItem("contribution_auth") ?? "null");
      const suggestionsRepo = new SupabaseAutocompleteRepository();
      let remoteRevision: string | null = null;
      if (session?.taskSessionToken && session.workspaceId === workspaceId) {
        const cursor = currentMetadata.snapshotVersion === 1 && currentMetadata.lastFullSyncedAt &&
          currentMetadata.lastTrashSyncedAt && isChangeCursor(currentMetadata.remoteRevision) ? currentMetadata.remoteRevision : null;
        const delta = await downloadChanges(workspaceId, cursor);
        if (delta) {
          remoteRevision = delta.cursor;
          if (cursor && !delta.reset && cursor !== delta.cursor) {
            const { patch, suggestions, lists } = delta;
            if (suggestions.has("address")) cacheSuggestions({ addresses: await suggestionsRepo.getAddresses(workspaceId) }, workspaceId);
            if (suggestions.has("position")) cacheSuggestions({ positions: await suggestionsRepo.getPositions(workspaceId) }, workspaceId);
            if (suggestions.has("institution")) cacheSuggestions({ institutions: await suggestionsRepo.getInstitutions(workspaceId) }, workspaceId);
            // A list embeds the member's name, salary and title even when membership
            // itself did not change. New, unlisted contracts need no list refresh.
            const listedMemberChanged = patch.contracts.size > 0 && selectDb(db => db.contractLists.some(list =>
              list.workspaceId === workspaceId && list.members.some(member => patch.contracts.has(member.id))));
            if (lists || listedMemberChanged) await downloadContractLists(workspaceId);
            const db = loadDb();
            // Reuse the full-download guards for unsent edits, renamed identities, tags and trash.
            replaceWorkspaceCache(workspaceId, {
              applicants: mergeChanges(workspaceId, db.applicants, patch.applicants, mapApplicant),
              contracts: mergeChanges(workspaceId, db.contracts, patch.contracts, mapContract),
              dossiers: mergeChanges(workspaceId, db.dossiers, patch.dossiers, mapDossier),
              tags: mergeChanges(workspaceId, db.tags, patch.tags, mapTag)
            }, identityRevision, { before: cursor, after: delta.cursor });
            await flushLocalDbWrites();
            return true;
          }
        } else {
          // Projects without the new RPC keep the previous revision and snapshot protocol.
          const revision = await getSupabaseClient().rpc("get_offline_workspace_revision", {
            p_session_token: session.taskSessionToken, p_workspace_id: workspaceId
          });
          if (revision.error) {
            if (!/PGRST202|42883/.test(revision.error.code ?? "")) throw revision.error;
          } else if (typeof revision.data === "string") remoteRevision = revision.data;
        }
      }
      if (currentMetadata.snapshotVersion === 1 && remoteRevision && currentMetadata.lastFullSyncedAt && currentMetadata.lastTrashSyncedAt && currentMetadata.remoteRevision === remoteRevision) {
        // An idle incremental check must not clone, persist and broadcast the
        // entire local database every few seconds just to advance a timestamp.
        if (!options.force && isChangeCursor(remoteRevision) && !currentMetadata.lastError && !getPendingOutboxCount(workspaceId) &&
          Date.now() - Date.parse(currentMetadata.lastSyncedAt ?? "") < 30_000) return false;
        const checkedAt = new Date().toISOString();
        setWorkspaceSyncMetadata(workspaceId, { lastSyncedAt: checkedAt, lastCheckedAt: checkedAt,
          lastError: getPendingOutbox().find(item => item.workspaceId === workspaceId && item.lastError)?.lastError ?? null });
        await flushLocalDbWrites();
        return false;
      }

      const applicantsRepo = new SupabaseApplicantRepository();
      const contractsRepo = new SupabaseContractRepository();
      const dossiersRepo = new SupabaseDossierRepository();
      const tagsRepo = new SupabaseTagRepository();
      const [applicants, dossiers, tags] = await Promise.all([
        applicantsRepo.list(workspaceId),
        dossiersRepo.list(workspaceId),
        tagsRepo.list(workspaceId)
      ]);
      try {
        const [addresses, positions, institutions] = await Promise.all([
          suggestionsRepo.getAddresses(workspaceId),
          suggestionsRepo.getPositions(workspaceId),
          suggestionsRepo.getInstitutions(workspaceId)
        ]);
        cacheSuggestions({ addresses, positions, institutions }, workspaceId);
      } catch (error) {
        if (isChangeCursor(remoteRevision)) remoteRevision = null;
        console.warn("Les suggestions n'ont pas pu être actualisées pour le mode hors ligne.", error);
      }

      const [active, trash] = await Promise.all([
        contractsRepo.list({ workspaceId, all: true, sort: "createdAt_desc" }),
        contractsRepo.list({ workspaceId, all: true, sort: "createdAt_desc", deletionState: "deleted" })
      ]);
      const contracts = [...active.items, ...trash.items];

      replaceWorkspaceCache(workspaceId, { applicants, contracts, dossiers, tags }, identityRevision);
      await downloadContractLists(workspaceId);
      await flushLocalDbWrites();
      const storedIds = new Set(loadDb().contracts.filter(c => c.workspaceId === workspaceId).map(c => c.id));
      const pendingIds = getPendingContractIds();
      if (contracts.some(c => !storedIds.has(c.id) && !pendingIds.has(c.id))) {
        throw new Error("Enregistrement local incomplet : relancez la synchronisation.");
      }
      const syncedAt = new Date().toISOString();
      setWorkspaceSyncMetadata(workspaceId, {
        snapshotVersion: 1,
        lastSyncedAt: syncedAt,
        lastCheckedAt: syncedAt,
        lastFullSyncedAt: syncedAt,
        lastTrashSyncedAt: syncedAt,
        remoteRevision: isChangeCursor(remoteRevision) && (getPendingOutboxCount(workspaceId) ||
          identityRevision !== captureIdentityCacheRevision()) ? null : remoteRevision,
        lastError: getPendingOutboxCount(workspaceId) > 0 ? getWorkspaceSyncMetadata(workspaceId).lastError : null
      });
      await flushLocalDbWrites();
      return true;
    } catch (error) {
      if (isServiceRestriction(error)) throw error;
      const message = error instanceof Error ? error.message : "Erreur de synchronisation.";
      setWorkspaceSyncMetadata(workspaceId, { lastError: message });
      throw error;
    } finally {
      workspaceSyncPromises.delete(workspaceId);
      endSyncOperation();
    }
  });

  workspaceSyncPromises.set(workspaceId, syncPromise);
  return syncPromise;
}

class OfflineFirstApplicantRepository implements ApplicantRepository {
  private readonly local = new LocalApplicantRepository();
  private readonly remote = new SupabaseApplicantRepository();

  async list(workspaceId: string): Promise<Applicant[]> {
    if (getWorkspaceSyncMetadata(workspaceId).lastFullSyncedAt) return this.local.list(workspaceId);
    try {
      if (typeof navigator !== "undefined" && !navigator.onLine) throw new TypeError("offline");
      const revision = captureIdentityCacheRevision();
      const pendingBefore = getPendingOutbox().filter(item => item.workspaceId === workspaceId && item.type.startsWith("applicant."))
        .flatMap(item => [item.payload.id, item.payload.nif]);
      const applicants = await this.remote.list(workspaceId);
      cacheApplicants(applicants, revision);
      const remoteIds = new Set(applicants.map(applicant => applicant.id));
      const pendingIds = new Set([...pendingBefore, ...getPendingOutbox().filter(item => item.workspaceId === workspaceId && item.type.startsWith("applicant."))
        .flatMap(item => [item.payload.id, item.payload.nif])]);
      return (await this.local.list(workspaceId)).filter(applicant => remoteIds.has(applicant.id) ||
        pendingIds.has(applicant.id) || hasApplicantIdentityChangedSince(applicant, revision));
    } catch (error) {
      if (!isOfflineFailure(error)) throw error;
      return this.local.list(workspaceId);
    }
  }

  async getById(id: string): Promise<Applicant | null> {
    const cached = await this.local.getById(id);
    if (cached) return cached;
    if (getPendingOutbox().some(item => item.type.startsWith("applicant.") && (item.payload.id === id || item.payload.nif === id))) return this.local.getById(id);
    try {
      if (typeof navigator !== "undefined" && !navigator.onLine) throw new TypeError("offline");
      const revision = captureIdentityCacheRevision();
      const applicant = await this.remote.getById(id);
      if (applicant) cacheApplicant(applicant, revision);
      return this.local.getById(id);
    } catch (error) {
      if (!isOfflineFailure(error)) throw error;
      return this.local.getById(id);
    }
  }

  async findByNifOrNinu(
    workspaceId: string,
    nif?: string | null,
    ninu?: string | null
  ): Promise<Applicant | null> {
    const cached = await this.local.findByNifOrNinu(workspaceId, nif, ninu);
    if (cached || getWorkspaceSyncMetadata(workspaceId).lastFullSyncedAt) return cached;
    try {
      if (typeof navigator !== "undefined" && !navigator.onLine) throw new TypeError("offline");
      const revision = captureIdentityCacheRevision();
      const applicant = await this.remote.findByNifOrNinu(workspaceId, nif, ninu);
      if (applicant) cacheApplicant(applicant, revision);
      return this.local.findByNifOrNinu(workspaceId, nif, ninu);
    } catch (error) {
      if (!isOfflineFailure(error)) throw error;
      return this.local.findByNifOrNinu(workspaceId, nif, ninu);
    }
  }

  async findManyByNifOrNinu(
    workspaceId: string,
    nifs: string[],
    ninus: string[]
  ): Promise<Applicant[]> {
    if (getWorkspaceSyncMetadata(workspaceId).lastFullSyncedAt) return this.local.findManyByNifOrNinu(workspaceId, nifs, ninus);
    try {
      if (typeof navigator !== "undefined" && !navigator.onLine) throw new TypeError("offline");
      const revision = captureIdentityCacheRevision();
      const applicants = await this.remote.findManyByNifOrNinu(workspaceId, nifs, ninus);
      cacheApplicants(applicants, revision);
      return this.local.findManyByNifOrNinu(workspaceId, nifs, ninus);
    } catch (error) {
      if (!isOfflineFailure(error)) throw error;
      return this.local.findManyByNifOrNinu(workspaceId, nifs, ninus);
    }
  }

  async upsert(input: UpsertApplicantInput): Promise<Applicant> {
    const applicant = upsertApplicantOffline(input);
    await flushLocalDbWrites();
    return applicant;
  }

  async upsertMany(inputs: UpsertApplicantInput[]): Promise<Applicant[]> {
    const applicants = inputs.map(input => upsertApplicantOffline(input));
    await flushLocalDbWrites();
    return applicants;
  }

  async softDelete(id: string, workspaceId: string): Promise<void> {
    deleteApplicantOffline(id, workspaceId);
    await flushLocalDbWrites();
  }
}

class OfflineFirstDossierRepository implements DossierRepository {
  private readonly local = new LocalDossierRepository();
  private readonly remote = new SupabaseDossierRepository();

  async list(workspaceId: string): Promise<Dossier[]> {
    if (getWorkspaceSyncMetadata(workspaceId).lastFullSyncedAt) return this.local.list(workspaceId);
    try {
      if (typeof navigator !== "undefined" && !navigator.onLine) throw new TypeError("offline");
      const dossiers = await this.remote.list(workspaceId);
      cacheDossiers(dossiers);
      return dossiers;
    } catch (error) {
      if (!isOfflineFailure(error)) throw error;
      return this.local.list(workspaceId);
    }
  }

  async getById(id: string): Promise<Dossier | null> {
    const cached = await this.local.getById(id);
    if (cached || getPendingOutbox().some(item => item.type === "dossier.delete" && item.payload.id === id)) return cached;
    try {
      if (typeof navigator !== "undefined" && !navigator.onLine) throw new TypeError("offline");
      const dossier = await this.remote.getById(id);
      if (dossier) cacheDossier(dossier);
      return this.local.getById(id);
    } catch (error) {
      if (!isOfflineFailure(error)) throw error;
      return this.local.getById(id);
    }
  }

  async create(input: CreateDossierInput): Promise<Dossier> {
    return this.local.create(input);
  }

  async update(input: UpdateDossierInput): Promise<Dossier> {
    return this.local.update(input);
  }

  async delete(id: string, workspaceId: string): Promise<number> {
    return this.local.delete(id, workspaceId);
  }
}

class OfflineFirstContractRepository implements ContractRepository {
  readonly importCreations = importCreationsOffline;
  private readonly local = new LocalContractRepository();
  private readonly remote = new SupabaseContractRepository();

  async list(params: ContractListParams): Promise<ContractListResult> {
    const metadata = getWorkspaceSyncMetadata(params.workspaceId);
    if (params.deletionState === "deleted" ? metadata.lastTrashSyncedAt : metadata.lastFullSyncedAt) {
      return this.local.list(params);
    }
    try {
      if (typeof navigator !== "undefined" && !navigator.onLine) throw new TypeError("offline");
      if (params.all && !params.includeIds && !params.query && params.deletionState !== "deleted") {
        // Reconcile deletions and preserve queued changes before calculating totals.
        await syncSupabaseWorkspace(params.workspaceId, { verify: true });
        return this.local.list(params);
      }
      const revision = captureIdentityCacheRevision();
      const pendingBefore = getPendingContractIds();
      const remoteResult = await this.remote.list(params);
      cacheContracts(remoteResult.items, revision);
      if (params.deletionState === "deleted" && params.all && !params.query && !params.includeIds && !params.status && params.dossierId === undefined && params.dossierIds === undefined && !params.onlyMine && !params.createdByIds?.length && !params.fiscalYear && (!params.dateFilterMode || params.dateFilterMode === "all") && !params.tagId && !params.tagIds?.length && !params.assignments?.length && !params.positions?.length && !params.durations?.length && !params.excludeIds?.length) {
        setWorkspaceSyncMetadata(params.workspaceId, { lastTrashSyncedAt: new Date().toISOString() });
        await flushLocalDbWrites();
      }

      const protectedIds = new Set([...pendingBefore, ...getPendingContractIds()]);
      const workspaceContracts = loadDb().contracts.filter(contract => contract.workspaceId === params.workspaceId);
      workspaceContracts.filter(contract => hasContractIdentityChangedSince(contract, revision))
        .forEach(contract => protectedIds.add(contract.id));
      const hasProtectedContract = workspaceContracts.some(contract => protectedIds.has(contract.id)) ||
        remoteResult.items.some(contract => protectedIds.has(contract.id));
      // Render the version accepted by the cache, including identity-only edits.
      const accepted = await this.local.list({ ...params, all: true, includeIds: remoteResult.items.map(contract => contract.id) });
      if (!hasProtectedContract) return { ...remoteResult, items: accepted.items };
      if (params.all && params.query) {
        const local = await this.local.list(params);
        const byId = new Map(accepted.items.filter(item => !protectedIds.has(item.id)).map(item => [item.id, item]));
        local.items.filter(item => protectedIds.has(item.id)).forEach(item => byId.set(item.id, item));
        const items = sortContracts([...byId.values()], params.sort);
        return { ...remoteResult, items, total: items.length };
      }
      return this.local.list(params);
    } catch (error) {
      if (!isOfflineFailure(error)) throw error;
      return this.local.list(params);
    }
  }

  async getById(id: string): Promise<Contract | null> {
    const cached = await this.local.getById(id);
    if (cached) return cached;
    if (getPendingContractIds().has(id)) return this.local.getById(id);
    try {
      if (typeof navigator !== "undefined" && !navigator.onLine) throw new TypeError("offline");
      const revision = captureIdentityCacheRevision();
      const contract = await this.remote.getById(id);
      if (contract) cacheContract(contract, revision);
      return this.local.getById(id);
    } catch (error) {
      if (!isOfflineFailure(error)) throw error;
      return this.local.getById(id);
    }
  }

  async getByIds(ids: string[], workspaceId: string): Promise<Contract[]> {
    const cached = await this.local.getByIds(ids, workspaceId);
    if (cached.length === new Set(ids).size || getWorkspaceSyncMetadata(workspaceId).lastFullSyncedAt) return cached;
    try {
      if (typeof navigator !== "undefined" && !navigator.onLine) throw new TypeError("offline");
      const revision = captureIdentityCacheRevision();
      const contracts = await this.remote.getByIds(ids, workspaceId);
      cacheContracts(contracts, revision);
      const remoteIds = new Set(contracts.map(contract => contract.id));
      const pendingIds = getPendingContractIds();
      return (await this.local.getByIds(ids, workspaceId)).filter(contract => remoteIds.has(contract.id) ||
        pendingIds.has(contract.id) || hasContractIdentityChangedSince(contract, revision));
    } catch (error) {
      if (!isOfflineFailure(error)) throw error;
      return this.local.getByIds(ids, workspaceId);
    }
  }

  async create(input: CreateContractInput): Promise<Contract> {
    assertContractDuration(input.durationMonths);
    // Persist before any network work; AppLayout drains the outbox in the background.
    // Replay performs the authoritative fiscal-year duplicate check before insertion.
    input = bindContractDraft(bindContractMinister(input));
    return this.local.create({ ...input, id: input.id ?? createId(), annee_fiscale: input.annee_fiscale || getStoredFiscalYear() });
  }

  async createMany(inputs: CreateContractInput[]): Promise<Contract[]> {
    inputs.forEach(input => assertContractDuration(input.durationMonths));
    return this.local.createMany(inputs.map(input => bindContractDraft(bindContractMinister({
      ...input, id: input.id ?? createId(), annee_fiscale: input.annee_fiscale || getStoredFiscalYear()
    }))));
  }

  async update(input: UpdateContractInput, expected?: Contract): Promise<Contract> {
    if (input.durationMonths !== undefined) assertContractDuration(input.durationMonths);
    return this.local.update(input, expected);
  }

  updateComments(workspaceId: string, edits: ContractCommentEdit[]) {
    return this.local.updateComments(workspaceId, edits);
  }

  async assignToDossier(
    workspaceId: string,
    contractIds: string[],
    dossierId: string | null
  ): Promise<number> {
    return this.local.assignToDossier(workspaceId, contractIds, dossierId);
  }

  async updateStatus(
    workspaceId: string,
    contractIds: string[],
    status: ContractStatus
  ): Promise<number> {
    return this.local.updateStatus(workspaceId, contractIds, status);
  }

  async updateDuration(
    workspaceId: string,
    contractIds: string[],
    durationMonths: number
  ): Promise<number> {
    assertContractDuration(durationMonths);
    return this.local.updateDuration(workspaceId, contractIds, durationMonths);
  }

  async softDelete(id: string, workspaceId: string, expected?: Contract): Promise<void> {
    return this.local.softDelete(id, workspaceId, expected);
  }

  softDeleteMany(workspaceId: string, ids: string[]) {
    return this.local.softDeleteMany(workspaceId, ids);
  }

  async restore(id: string, workspaceId: string): Promise<void> {
    return this.local.restore(id, workspaceId);
  }

  async permanentlyDelete(id: string, workspaceId: string): Promise<void> {
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      throw new Error("Une connexion est nécessaire pour supprimer définitivement ce contrat.");
    }
    await syncPendingOutbox();
    await withBrowserLock("outbox-sync", async () => {
      await refreshLocalDb();
      if (getPendingContractIds().has(id)) {
        throw new Error("Synchronisez les modifications de ce contrat avant de le supprimer définitivement.");
      }
      await this.remote.permanentlyDelete(id, workspaceId);
      removeCachedContract(id, workspaceId);
      await flushLocalDbWrites();
    });
  }
}

class OfflineFirstTagRepository implements TagRepository {
  private readonly local = new LocalTagRepository();
  private readonly remote = new SupabaseTagRepository();

  async list(workspaceId: string): Promise<Tag[]> {
    if (getWorkspaceSyncMetadata(workspaceId).lastFullSyncedAt) return this.local.list(workspaceId);
    try {
      if (typeof navigator !== "undefined" && !navigator.onLine) throw new TypeError("offline");
      const tags = await this.remote.list(workspaceId);
      cacheTags(tags);
      return tags;
    } catch (error) {
      if (!isOfflineFailure(error)) throw error;
      return this.local.list(workspaceId);
    }
  }

  async create(input: CreateTagInput): Promise<Tag> {
    return this.local.create(input);
  }

  async changeAssignments(change: TagAssignmentChange): Promise<Set<string>> {
    return this.local.changeAssignments(change);
  }

  async assignToContract(workspaceId: string, contractId: string, tagId: string): Promise<void> {
    return this.local.assignToContract(workspaceId, contractId, tagId);
  }

  async removeFromContract(workspaceId: string, contractId: string, tagId: string): Promise<void> {
    return this.local.removeFromContract(workspaceId, contractId, tagId);
  }
}

export function createSupabaseProvider(): DataProvider {
  return {
    applicants: new OfflineFirstApplicantRepository(),
    dossiers: new OfflineFirstDossierRepository(),
    contracts: new OfflineFirstContractRepository(),
    printJobs: new OfflineFirstPrintJobRepository(),
    suggestions: new OfflineFirstAutocompleteRepository(),
    tags: new OfflineFirstTagRepository()
  };
}
