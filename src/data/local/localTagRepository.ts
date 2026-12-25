import { CreateTagInput, TagAssignmentChange, TagRepository } from "../repositories/TagRepository";
import { Tag } from "../types";
import { createId } from "../../lib/uuid";
import { historyWithInitialEditTime } from "../../lib/contractAudit";
import { flushLocalDbWrites, loadDb, saveDb, selectDb } from "./localDb";
import { appendOutbox, createContractBatch, notifyOutboxQueued } from "./localOutbox";

function now() {
  return new Date().toISOString();
}

function normalizeTagName(name: string) {
  return name.trim().replace(/\s+/g, " ");
}

function tagColor(name: string) {
  let hash = 0;
  for (const char of name) {
    hash = (hash * 31 + char.charCodeAt(0)) % 360;
  }
  return `hsl(${hash}, 70%, 42%)`;
}

export function readCachedTags(workspaceId: string): Tag[] {
  return selectDb((db) =>
    db.tags
      .filter((tag) => tag.workspaceId === workspaceId && !tag.deletedAt)
      .sort((a, b) => a.name.localeCompare(b.name))
  );
}

export class LocalTagRepository implements TagRepository {
  async list(workspaceId: string): Promise<Tag[]> {
    return readCachedTags(workspaceId);
  }

  async create(input: CreateTagInput): Promise<Tag> {
    const db = loadDb();
    const name = normalizeTagName(input.name);
    if (!name) {
      throw new Error("Le nom du Post-it est obligatoire.");
    }

    const existing = db.tags.find(
      (tag) =>
        tag.workspaceId === input.workspaceId &&
        !tag.deletedAt &&
        tag.name.localeCompare(name, undefined, { sensitivity: "accent" }) === 0
    );
    if (existing) {
      await flushLocalDbWrites();
      return existing;
    }

    const timestamp = now();
    const tag: Tag = {
      id: createId(),
      workspaceId: input.workspaceId,
      name,
      color: input.color || tagColor(name),
      createdAt: timestamp,
      updatedAt: timestamp,
      createdBy: input.createdBy ?? null
    };

    db.tags.push(tag);
    appendOutbox(db, input.workspaceId, "tag.create", tag);
    saveDb(db);
    notifyOutboxQueued();
    await flushLocalDbWrites();
    return tag;
  }

  async changeAssignments({ workspaceId, contractIds, tagId, action }: TagAssignmentChange, shouldQueue = true): Promise<Set<string>> {
    const saved = new Set<string>();
    if (!contractIds.length) return saved;
    const db = loadDb();
    const adding = action === "add";
    const tag = adding ? db.tags.find(item => item.id === tagId && item.workspaceId === workspaceId && !item.deletedAt) : null;
    if (adding && !tag) throw new Error("Post-it introuvable.");

    const targets = new Set(contractIds);
    const linked = new Set<string>();
    for (const link of db.contractTags) if (link.tagId === tagId) linked.add(link.contractId);
    const enqueue = createContractBatch(db, workspaceId);
    const timestamp = now();
    let changed = false;
    for (const [index, contract] of db.contracts.entries()) {
      if (!targets.has(contract.id) || contract.workspaceId !== workspaceId || contract.deletedAt) continue;
      saved.add(contract.id);
      const current = contract.tags ?? [];
      const hasTag = current.some(item => item.id === tagId);
      if (hasTag === adding && linked.has(contract.id) === adding) continue;
      changed = true;
      if (adding && !linked.has(contract.id)) {
        db.contractTags.push({ contractId: contract.id, tagId, createdAt: timestamp });
      }
      if (hasTag !== adding) {
        db.contracts[index] = {
          ...contract,
          tags: tag ? [...current, tag] : current.filter(item => item.id !== tagId),
          auditHistory: historyWithInitialEditTime(contract),
          updatedAt: timestamp
        };
      }
      if (shouldQueue) enqueue(adding ? "tag.assign" : "tag.remove", { contractId: contract.id, tagId });
    }
    if (changed) {
      if (!adding) db.contractTags = db.contractTags.filter(link => link.tagId !== tagId || !saved.has(link.contractId));
      saveDb(db);
      if (shouldQueue) notifyOutboxQueued();
    }
    // A previous attempt may still be awaiting durable storage.
    await flushLocalDbWrites();
    return saved;
  }

  async applyAssignment(workspaceId: string, contractId: string, tagId: string, shouldQueue = false): Promise<void> {
    const saved = await this.changeAssignments({ workspaceId, contractIds: [contractId], tagId, action: "add" }, shouldQueue);
    if (!saved.has(contractId)) throw new Error("Contrat introuvable.");
  }

  async assignToContract(workspaceId: string, contractId: string, tagId: string): Promise<void> {
    await this.applyAssignment(workspaceId, contractId, tagId, true);
  }

  async applyRemoval(workspaceId: string, contractId: string, tagId: string, shouldQueue = false): Promise<void> {
    const saved = await this.changeAssignments({ workspaceId, contractIds: [contractId], tagId, action: "remove" }, shouldQueue);
    if (!saved.has(contractId)) throw new Error("Contrat introuvable.");
  }

  async removeFromContract(workspaceId: string, contractId: string, tagId: string): Promise<void> {
    await this.applyRemoval(workspaceId, contractId, tagId, true);
  }
}
