import { newEditTimestamp } from "../latestEdit";
import { historyWithInitialEditTime } from "../../lib/contractAudit";
import { resolveDossierId } from "./dossierAliases";
import { DossierRepository } from "../repositories/DossierRepository";
import { CreateDossierInput, Dossier, UpdateDossierInput } from "../types";
import { createId } from "../../lib/uuid";
import { flushLocalDbWrites, loadDb, saveDb, selectDb } from "./localDb";
import { queueOutbox } from "./localOutbox";
import {
  normalizeDossierName,
  normalizeDossierStatus,
  normalizeNonNegativeInteger,
  normalizeOptionalDate,
  normalizeOptionalText
} from "../../lib/dossier";

function now() {
  return newEditTimestamp();
}

export function readCachedDossiers(workspaceId: string): Dossier[] {
  return selectDb((db) =>
    db.dossiers
      .filter((dossier) => dossier.workspaceId === workspaceId && !dossier.deletedAt)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  );
}

export function readCachedDossier(id: string): Dossier | null {
  return selectDb(
    (db) => db.dossiers.find((dossier) => dossier.id === resolveDossierId(db, dossier.workspaceId, id) && !dossier.deletedAt) ?? null
  );
}

export class LocalDossierRepository implements DossierRepository {
  async list(workspaceId: string): Promise<Dossier[]> {
    return readCachedDossiers(workspaceId);
  }

  async getById(id: string): Promise<Dossier | null> {
    return readCachedDossier(id);
  }

  async create(input: CreateDossierInput): Promise<Dossier> {
    return this.applyCreate(input, true);
  }

  async applyCreate(
    input: CreateDossierInput & {
      id?: string;
      createdAt?: string;
      updatedAt?: string;
      deletedAt?: string | null;
    },
    shouldQueue = false
  ): Promise<Dossier> {
    const db = loadDb();
    const name = normalizeDossierName(input.name);
    const parentId = resolveDossierId(db, input.workspaceId, input.parentId);
    if (!name) throw new Error("Le nom du dossier est obligatoire.");
    if (parentId && (parentId === input.id || !db.dossiers.some(d =>
      d.workspaceId === input.workspaceId && d.id === parentId && !d.deletedAt))) {
      throw new Error("Dossier parent introuvable.");
    }
    if (input.color && !/^#[0-9a-f]{6}$/i.test(input.color)) throw new Error("Couleur invalide.");
    const existing = db.dossiers.find(
      (dossier) =>
        dossier.workspaceId === input.workspaceId &&
        !dossier.deletedAt &&
        dossier.name.toLocaleLowerCase() === name.toLocaleLowerCase()
    );
    if (existing) {
      if ((existing.parentId ?? null) !== parentId) throw new Error("Un dossier avec ce nom existe déjà.");
      await flushLocalDbWrites();
      return existing;
    }

    const timestamp = now();
    const dossier: Dossier = {
      id: input.id || createId(),
      workspaceId: input.workspaceId,
      parentId,
      color: input.color ?? null,
      name,
      status: normalizeDossierStatus(input.status),
      isEphemeral: input.isEphemeral ?? false,
      priority: input.priority ?? "normal",
      contractTargetCount: normalizeNonNegativeInteger(input.contractTargetCount),
      comment: normalizeOptionalText(input.comment),
      deadlineDate: normalizeOptionalDate(input.deadlineDate),
      focalPoint: normalizeOptionalText(input.focalPoint),
      roadmapSheetNumber: normalizeOptionalText(input.roadmapSheetNumber),
      defaultDurationMonths: input.defaultDurationMonths ?? null,
      createdAt: input.createdAt ?? timestamp,
      modifiedAt: input.updatedAt ?? timestamp,
      updatedAt: input.updatedAt ?? timestamp,
      deletedAt: input.deletedAt ?? null,
      createdBy: input.createdBy ?? null
    };
    db.dossiers.push(dossier);
    saveDb(db);
    if (shouldQueue) {
      queueOutbox(input.workspaceId, "dossier.create", dossier as unknown as Record<string, unknown>);
    }
    await flushLocalDbWrites();
    return dossier;
  }

  async update(input: UpdateDossierInput): Promise<Dossier> {
    return this.applyUpdate(input, true);
  }

  async applyUpdate(input: UpdateDossierInput, shouldQueue = false): Promise<Dossier> {
    const db = loadDb();
    input = { ...input, id: resolveDossierId(db, input.workspaceId, input.id)! };
    const index = db.dossiers.findIndex(
      (dossier) =>
        dossier.id === input.id &&
        dossier.workspaceId === input.workspaceId &&
        !dossier.deletedAt
    );
    if (index === -1) {
      throw new Error("Dossier introuvable.");
    }

    const current = db.dossiers[index];
    if (input.parentId !== undefined && resolveDossierId(db, input.workspaceId, input.parentId) !== (current.parentId ?? null)) {
      throw new Error("Le dossier parent ne peut pas être modifié.");
    }
    if (input.color && !/^#[0-9a-f]{6}$/i.test(input.color)) throw new Error("Couleur invalide.");
    const nextName = input.name ? normalizeDossierName(input.name) : current.name;
    const duplicate = db.dossiers.find(
      (dossier) =>
        dossier.id !== current.id &&
        dossier.workspaceId === current.workspaceId &&
        !dossier.deletedAt &&
        dossier.name.toLocaleLowerCase() === nextName.toLocaleLowerCase()
    );
    if (duplicate) {
      throw new Error("Un dossier avec ce nom existe déjà.");
    }

    const timestamp = now();
    const updated: Dossier = {
      ...current,
      ...(input.color !== undefined ? { color: input.color } : {}),
      name: nextName,
      status: input.status !== undefined ? normalizeDossierStatus(input.status) : normalizeDossierStatus(current.status),
      isEphemeral: input.isEphemeral ?? current.isEphemeral ?? false,
      priority: input.priority ?? current.priority ?? "normal",
      contractTargetCount:
        input.contractTargetCount !== undefined
          ? normalizeNonNegativeInteger(input.contractTargetCount)
          : normalizeNonNegativeInteger(current.contractTargetCount),
      comment:
        input.comment !== undefined
          ? normalizeOptionalText(input.comment)
          : current.comment ?? null,
      deadlineDate:
        input.deadlineDate !== undefined
          ? normalizeOptionalDate(input.deadlineDate)
          : current.deadlineDate ?? null,
      focalPoint:
        input.focalPoint !== undefined
          ? normalizeOptionalText(input.focalPoint)
          : current.focalPoint ?? null,
      roadmapSheetNumber:
        input.roadmapSheetNumber !== undefined
          ? normalizeOptionalText(input.roadmapSheetNumber)
          : current.roadmapSheetNumber ?? null,
      defaultDurationMonths:
        input.defaultDurationMonths !== undefined
          ? input.defaultDurationMonths
          : current.defaultDurationMonths ?? null,
      modifiedAt: timestamp,
      updatedAt: timestamp
    };

    db.dossiers[index] = updated;
    saveDb(db);
    if (shouldQueue) {
      queueOutbox(input.workspaceId, "dossier.update", { ...input, baseDossier: current } as unknown as Record<string, unknown>);
    }
    await flushLocalDbWrites();
    return updated;
  }

  async delete(id: string, workspaceId: string): Promise<number> {
    return this.applyDelete(id, workspaceId, true);
  }

  async applyDelete(id: string, workspaceId: string, shouldQueue = false): Promise<number> {
    const db = loadDb();
    id = resolveDossierId(db, workspaceId, id)!;
    const index = db.dossiers.findIndex(
      (dossier) =>
        dossier.id === id &&
        dossier.workspaceId === workspaceId &&
        !dossier.deletedAt
    );
    if (index === -1) {
      await flushLocalDbWrites();
      return 0;
    }

    if (db.dossiers.some(child => child.workspaceId === workspaceId && child.parentId === id && !child.deletedAt)) {
      throw new Error("Ce dossier contient des sous-dossiers.");
    }
    const timestamp = now();
    let unassignedCount = 0;
    const contractIds: string[] = [];
    db.contracts = db.contracts.map((contract) => {
      if (
        contract.workspaceId === workspaceId &&
        !contract.deletedAt &&
        contract.dossierId === id
      ) {
        unassignedCount += 1;
        contractIds.push(contract.id);
        return {
          ...contract,
          dossierId: null,
          auditHistory: historyWithInitialEditTime(contract),
          modifiedAt: timestamp, updatedAt: timestamp
        };
      }
      return contract;
    });

    db.dossiers[index] = {
      ...db.dossiers[index],
      deletedAt: timestamp,
      modifiedAt: timestamp, updatedAt: timestamp
    };
    saveDb(db);
    if (shouldQueue) {
      queueOutbox(workspaceId, "dossier.delete", { id, workspaceId, contractIds, parentId: db.dossiers[index].parentId });
    }
    await flushLocalDbWrites();
    return unassignedCount;
  }
}
