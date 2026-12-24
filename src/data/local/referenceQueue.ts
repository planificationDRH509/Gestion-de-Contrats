import { flushLocalDbWrites, loadDb, saveDb, type LocalDb } from './localDb';
import { appendOutbox, notifyOutboxQueued } from './localOutbox';
import type { ReferenceChange } from './referenceOverlay';

export function appendReferenceChange(db: LocalDb, workspaceId: string, change: ReferenceChange) {
  const actor = JSON.parse(localStorage.getItem('contribution_auth') ?? 'null');
  if (!actor?.id || !actor.taskSessionToken || actor.workspaceId !== workspaceId) throw new Error('Session utilisateur indisponible.');
  if (actor.role !== 'admin' && !(change.learn && actor.role === 'agent')) throw new Error('Modification non autorisée.');
  if (change.scope === 'institutions') {
    const renamed = new Set(change.patches.filter(p => p.before && p.after && p.before.label !== p.after.label).map(p => p.before!.label));
    const affected = new Set(db.contracts.filter(c => c.workspaceId === workspaceId && renamed.has(c.assignment)).map(c => c.id));
    if (db.contractLists.some(list => list.workspaceId === workspaceId && list.sealedAt && list.members.some(member => affected.has(member.id)))) {
      throw new Error('Cette institution est utilisée dans un lot scellé. Faites rouvrir le lot avant de la renommer.');
    }
  }
  appendOutbox(db, workspaceId, 'reference.change', change as unknown as Record<string, unknown>);
}

export async function queueReferenceChange(workspaceId: string, change: ReferenceChange) {
  const db = loadDb();
  appendReferenceChange(db, workspaceId, change);
  saveDb(db);
  notifyOutboxQueued();
  await flushLocalDbWrites();
}
