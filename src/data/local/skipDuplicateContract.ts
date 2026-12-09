import { withImportStorage } from "./contractImportStorage";
import type { Contract, OutboxItem } from "../types";
import { withoutQueuedListContract, type QueuedListOperation } from "./localListRepository";
import { loadDb, saveDb, selectDb } from "./localDb";

export async function isImportedContractCreation(item: OutboxItem): Promise<boolean> {
  if (item.type !== "contract.create") return false;
  if (item.payload.skipFiscalYearDuplicate === true) return true;
  // Imports queued by earlier versions predate the outbox marker. Their journal
  // or undo receipt identifies them without relying on translated error text.
  const journal = `contract_import_request:${item.workspaceId}:${item.payload.id}`;
  const prefix = `contract_import_batch:${item.workspaceId}:${item.actorId ? `${item.actorId}:` : ""}`;
  return withImportStorage(async store => {
    const request = await store.read<{ workspaceId: string; id: string; duplicateUpdate?: unknown }>(journal);
    if (request?.workspaceId === item.workspaceId && request.id === item.payload.id && !request.duplicateUpdate) return true;
    const entries = await store.list<{ before?: Contract; after?: Contract }>(prefix);
    return entries.some(({ value }) => !value.before && value.after?.id === item.payload.id && value.after?.workspaceId === item.workspaceId);
  });
}

export function readSkippedContractIds(workspaceId: string): Set<string> {
  return new Set(selectDb(db => db.outbox.filter(item => item.workspaceId === workspaceId && (item.skippedDuplicateId || item.ignoredAt) && item.syncedAt && item.type === "contract.create")
    .map(item => String(item.payload.id))));
}

/** Retain a durable receipt and the original payload, without leaving a phantom contract. */
export function skipDuplicateContract(creation: OutboxItem, duplicate: Contract) {
  const db = loadDb();
  const id = creation.payload.id;
  if (creation.type !== "contract.create" || typeof id !== "string" || duplicate.id === id || duplicate.workspaceId !== creation.workspaceId) return;
  if (!db.outbox.some(item => item.id === creation.id && !item.syncedAt)) return;
  const at = new Date().toISOString();
  db.contracts = db.contracts.filter(contract => contract.workspaceId !== creation.workspaceId || contract.id !== id);
  db.contractTags = db.contractTags.filter(link => link.contractId !== id);
  for (const list of db.contractLists.filter(list => list.workspaceId === creation.workspaceId)) {
    list.members = list.members.filter(member => member.id !== id);
  }
  db.outbox = db.outbox.flatMap(item => {
    if (item.id === creation.id) return [{ ...item, syncedAt: at, skippedDuplicateId: duplicate.id,
      lastError: null, failureKind: undefined, correctionPending: false, conflict: undefined }];
    if (item.workspaceId !== creation.workspaceId || item.syncedAt) return [item];
    const payload = { ...item.payload };
    if ((item.type.startsWith("contract.") && payload.id === id) ||
      (["tag.assign", "tag.remove", "pin.set"].includes(item.type) && payload.contractId === id)) return [];
    if (Array.isArray(payload.contractIds)) {
      const contractIds = payload.contractIds.filter(value => value !== id);
      payload.contractIds = contractIds;
      if ((item.type.startsWith("contract.") || item.type === "print.create") && !contractIds.length) return [];
    }
    if (item.type === "list.operation") {
      const list = withoutQueuedListContract(payload as QueuedListOperation, id, db.contractLists, item.workspaceId);
      return list ? [{ ...item, payload: list }] : [];
    }
    return [{ ...item, payload }];
  });
  saveDb(db);
}
