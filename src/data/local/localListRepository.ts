import type { AuthUser } from "../../features/auth/auth";
import type { ContractList, ListMember, ListOperation } from "../../features/lists/listModel";
import type { Contract, OutboxItem } from "../types";
import { appendContractAuditEntry, buildContractAuditChanges } from "../../lib/contractAudit";
import { getContractFiscalYear, getFiscalYearForDate } from "../../lib/contractFiscalYear";
import { checkPendingDecision, listNifKey, pendingNifChanges, updatePendingNifs } from "../../lib/listPendingNif";
import { createId } from "../../lib/uuid";
import { flushLocalDbWrites, loadDb, saveDb, selectDb, type LocalDb } from "./localDb";

export function listSnapshot(list: ContractList) {
  return {
    id: list.id, workspaceId: list.workspaceId, durationMonths: list.durationMonths,
    visaNumber: list.visaNumber, sealed: Boolean(list.sealedAt),
    members: [...list.members].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
  };
}

export type QueuedListOperation = {
  actorId: string;
  operation: ListOperation & { createId?: string; createdAt?: string };
  expectedLists: Record<string, ReturnType<typeof listSnapshot> | null>;
  expectedMemberships: Record<string, string | null>;
  contractIds: string[];
  applicantIds: string[];
};

/** Repair an unsent lot operation when its locally created contract is discarded. */
export function withoutQueuedListContract(payload: QueuedListOperation, id: string, lists: ContractList[], workspaceId: string): QueuedListOperation | null {
  const operation = { ...payload.operation };
  if (operation.contractIds?.includes(id)) {
    operation.contractIds = operation.contractIds.filter(value => value !== id);
    if (!operation.contractIds.length) {
      // An acceptance whose contract vanished must not replay as a dismissal.
      if (operation.resolveNif) {
        const target = lists.find(list => list.workspaceId === workspaceId && list.id === operation.listId);
        if (target) target.pendingNifs = updatePendingNifs(target.pendingNifs ?? [], [operation.resolveNif], undefined, target.members.map(m => m.nif));
        return null;
      }
      if (operation.action === "assign" && !operation.pendingNifs?.length) return null;
      delete operation.contractIds;
    }
  }
  const expectedMemberships = { ...payload.expectedMemberships };
  delete expectedMemberships[id];
  const expectedLists = Object.fromEntries(Object.entries(payload.expectedLists).map(([key, list]) =>
    [key, list ? { ...list, members: list.members.filter(member => member.id !== id) } : null]));
  return { ...payload, operation, expectedLists, expectedMemberships };
}

function memberFromContract(contract: Contract): ListMember {
  return {
    id: contract.id, firstName: contract.firstName, lastName: contract.lastName,
    nif: contract.nif || contract.applicantId || "", position: contract.position,
    salaryNumber: contract.salaryNumber, durationMonths: contract.durationMonths
  };
}

function setMembershipStatus(contract: Contract, listed: boolean, at: string) {
  const status = listed ? "liste" : "saisie";
  if (contract.status === status || (!listed && contract.status !== "liste")) return;
  const changes = buildContractAuditChanges(contract, { status });
  contract.auditHistory = appendContractAuditEntry(contract.auditHistory, { action: "status", changes, at, previous: contract });
  contract.status = status;
  contract.updatedAt = at;
}

export function assertListStatus(db: LocalDb, contract: Contract, status: Contract["status"]) {
  const listed = db.contractLists.some(list => list.workspaceId === contract.workspaceId && list.members.some(m => m.id === contract.id));
  if (listed && status !== "liste") throw new Error("Retirez le contrat de son lot avant de changer son étape.");
  if (!listed && status === "liste") throw new Error("Ajoutez le contrat à un lot pour utiliser l’étape « En lot ».");
}

export function readCachedContractLists(workspaceId: string): ContractList[] {
  return selectDb(db => db.contractLists.filter(list => list.workspaceId === workspaceId));
}

export function hasCachedContractLists(workspaceId: string): boolean {
  return selectDb(db => db.cachedListWorkspaces.includes(workspaceId));
}

export function cacheContractLists(workspaceId: string, lists: ContractList[]) {
  const db = loadDb();
  // A download must never replace optimistic lists, including pending deletions.
  if (db.outbox.some(item => item.workspaceId === workspaceId && item.type === "list.operation")) return;
  db.contractLists = [...db.contractLists.filter(list => list.workspaceId !== workspaceId),
    ...lists.filter(list => list.workspaceId === workspaceId)];
  if (!db.cachedListWorkspaces.includes(workspaceId)) db.cachedListWorkspaces.push(workspaceId);
  saveDb(db, { cacheOnly: true });
}

/** Keep the same list guards as the server for edits made to offline contracts. */
export function updateListedContract(db: LocalDb, previous: Contract, next: Contract) {
  if (!next.deletedAt) assertListStatus(db, previous, next.status);
  else if (next.status === "liste") next.status = "saisie";
  for (const list of db.contractLists.filter(l => l.workspaceId === previous.workspaceId)) {
    if (!list.members.some(member => member.id === previous.id)) continue;
    if (next.durationMonths !== list.durationMonths || next.workspaceId !== previous.workspaceId) {
      throw new Error("Retirez le contrat de son lot avant de modifier sa durée.");
    }
    const protectedFields = ["firstName", "lastName", "nif", "ninu", "gender", "address", "salaryNumber", "position", "assignment", "annee_fiscale", "deletedAt"] as const;
    if (list.sealedAt && protectedFields.some(key => (previous[key] ?? null) !== (next[key] ?? null))) {
      throw new Error("Faites rouvrir le lot scellé avant de modifier ce contrat.");
    }
    list.members = next.deletedAt ? list.members.filter(member => member.id !== previous.id)
      : list.members.map(member => member.id === previous.id ? memberFromContract(next) : member);
    list.version += 1;
  }
}

export async function mutateContractListOffline(user: AuthUser, operation: ListOperation): Promise<string | null> {
  if (!["admin", "agent", "controller"].includes(user.role)) throw new Error("Vous n’avez pas le droit de modifier les lots.");
  if ((operation.visaNumber ?? "").trim().length > 120) throw new Error("Le numéro de visa est limité à 120 caractères.");
  const db = loadDb();
  const lists = db.contractLists.filter(list => list.workspaceId === user.workspaceId);
  let id = operation.listId ?? null;
  let target = lists.find(list => list.id === id);
  if (id && !target) throw new Error("Lot introuvable.");
  const expectedLists: QueuedListOperation["expectedLists"] = {};
  const expectedMemberships: QueuedListOperation["expectedMemberships"] = {};
  const affectedContracts = new Set(operation.contractIds ?? []);
  const applicantIds = new Set<string>();
  const remember = (list: ContractList) => {
    if (!(list.id in expectedLists)) expectedLists[list.id] = listSnapshot(structuredClone(list));
    list.members.forEach(member => { affectedContracts.add(member.id); applicantIds.add(member.nif); });
  };
  if (target) remember(target);
  const at = new Date().toISOString();
  const event = { at, actor: user.name, action: operation.action, reason: operation.reason?.trim() };
  if (operation.action === "create") {
    if (!Number.isInteger(operation.durationMonths) || operation.durationMonths! < 1 || operation.durationMonths! > 12) {
      throw new Error("La durée doit être comprise entre 1 et 12 mois.");
    }
    id = createId();
    expectedLists[id] = null;
    target = { id, workspaceId: user.workspaceId, durationMonths: operation.durationMonths!,
      visaNumber: operation.visaNumber?.trim() || null, sealedAt: null, version: 1,
      createdAt: at, history: [event], members: [] };
    lists.push(target);
  }
  const addedNifs = pendingNifChanges(operation.pendingNifs, operation.resolveNif);
  if (operation.action === "assign" || (operation.action === "create" && (operation.contractIds !== undefined || addedNifs.length))) {
    const ids = [...new Set(operation.contractIds ?? [])];
    const resolved = operation.resolveNif;
    const before = target?.pendingNifs ?? [];
    if ((resolved || addedNifs.length) && !target) throw new Error("Lot introuvable.");
    checkPendingDecision(before, resolved, ids, operation.action);
    if (!ids.length && !addedNifs.length && !resolved) throw new Error("Sélectionnez au moins un contrat.");
    if (target?.sealedAt) throw new Error("Faites rouvrir le lot scellé avant de le modifier.");
    const changed = new Set<ContractList>();
    const requireAvailable = Boolean(operation.onlyUnassigned || resolved || addedNifs.length);
    const fiscalYear = requireAvailable && target ? getFiscalYearForDate(new Date(target.createdAt)) : null;
    for (const contractId of ids) {
      const contract = db.contracts.find(c => c.id === contractId && c.workspaceId === user.workspaceId && !c.deletedAt);
      if (!contract) throw new Error("Un contrat est introuvable sur cet appareil.");
      if (target && contract.durationMonths !== target.durationMonths) throw new Error("Tous les contrats d’un lot doivent avoir la même durée.");
      const source = lists.find(list => list.members.some(member => member.id === contractId));
      expectedMemberships[contractId] = source?.id ?? null;
      applicantIds.add(contract.nif ?? contract.applicantId ?? "");
      if (source) remember(source);
      if (resolved && listNifKey(contract.nif || contract.applicantId || "") !== resolved) throw new Error("Le NIF du contrat a changé.");
      if (source?.id === id) continue;
      if (source && requireAvailable) throw new Error("Un contrat sélectionné appartient déjà à un autre lot. Vérifiez la sélection.");
      if (fiscalYear && getContractFiscalYear(contract) !== fiscalYear) {
        throw new Error("Un contrat sélectionné relève d’un autre exercice fiscal. Vérifiez la sélection.");
      }
      if (source?.sealedAt) throw new Error("Faites rouvrir le lot scellé avant de déplacer ses contrats.");
      if (source) { source.members = source.members.filter(member => member.id !== contractId); changed.add(source); }
      if (target) { target.members.push(memberFromContract(contract)); changed.add(target); }
      setMembershipStatus(contract, Boolean(target), at);
    }
    if (target && (before.length || addedNifs.length)) {
      const next = updatePendingNifs(before, addedNifs, resolved, target.members.map(member => member.nif));
      if (JSON.stringify(before) !== JSON.stringify(next)) {
        target.pendingNifs = next;
        changed.add(target);
      }
    }
    for (const list of changed) {
      list.version += 1;
      list.history.push({ ...event, action: "assign", reason: ids.length ? `${ids.length} contrat(s) · destination : ${id ?? "sans lot"}` : "NIF en attente mis à jour" });
    }
  } else if (operation.action !== "create") {
    if (!target) throw new Error("Lot introuvable.");
    if (target.version !== operation.version) throw new Error("Le lot a changé. Actualisez-le avant de continuer.");
    if (operation.action === "reopen") {
      if (user.role !== "admin") throw new Error("Seul un administrateur peut rouvrir un lot.");
      if (!target.sealedAt || !operation.reason?.trim()) throw new Error("Indiquez le motif de réouverture.");
      target.sealedAt = null;
    } else {
      if (target.sealedAt) throw new Error("Faites rouvrir le lot scellé avant de le modifier.");
      if (operation.action === "visa") target.visaNumber = operation.visaNumber?.trim() || null;
      else if (operation.action === "seal") {
        if (!target.members.length) throw new Error("Un lot vide ne peut pas être scellé.");
        target.sealedAt = at;
      } else if (operation.action === "delete") {
        if (target.members.length || target.pendingNifs?.length) throw new Error("Retirez les contrats et les NIF en attente avant de supprimer le lot.");
        lists.splice(lists.indexOf(target), 1);
      } else throw new Error("Action inconnue.");
    }
    target.version += 1;
    target.history.push(event);
  }
  const payload: QueuedListOperation = {
    actorId: user.id, operation: { ...operation, ...(operation.action === "create" ? { createId: id!, ...(addedNifs.length > 0 && { createdAt: at }) } : {}) },
    expectedLists, expectedMemberships, contractIds: [...affectedContracts], applicantIds: [...applicantIds]
  };
  const item: OutboxItem = { id: createId(), workspaceId: user.workspaceId, type: "list.operation", payload, createdAt: at, actorId: user.id, sequence: Math.max(0, ...db.outbox.map(item => item.sequence ?? 0)) + 1 };
  db.contractLists = [...db.contractLists.filter(list => list.workspaceId !== user.workspaceId), ...lists];
  if (!db.cachedListWorkspaces.includes(user.workspaceId)) db.cachedListWorkspaces.push(user.workspaceId);
  db.outbox.push(item);
  saveDb(db);
  await flushLocalDbWrites();
  window.dispatchEvent(new CustomEvent("contribution-offline-sync", { detail: { queued: true } }));
  return id;
}
