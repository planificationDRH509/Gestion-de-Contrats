import { isSupabaseRestricted } from "../../data/supabase/serviceRestriction";
import { get, update } from 'idb-keyval';
import type { AuthUser } from '../auth/auth';
import { getSupabaseClient } from '../../data/supabase/supabaseClient';
import type { Json } from '../../data/supabase/database.types';

// Identification data only: attachments never depend on a contract or fiscal period.
export type AttachmentPerson = {
  workspaceId: string; applicantId: string | null; nif?: string | null;
  firstName: string; lastName: string;
};
export function attachmentPersonId(person: AttachmentPerson): string {
  const id = person.applicantId?.trim() || person.nif?.trim();
  if (!id) throw new Error('Identification de la personne requise.');
  return id;
}

export type Attachment = {
  id: string; name: string; kind: 'file' | 'link' | 'path';
  location?: string | null; size?: number | null; createdAt: string;
};
export type AttachmentDraft = Pick<Attachment, 'id' | 'name' | 'kind' | 'location'> & { content?: string };
export const MAX_ATTACHMENT_SIZE = 10 * 1024 * 1024;
export const remoteAttachments = (import.meta.env.VITE_DATA_PROVIDER ?? 'local') === 'supabase';

export function attachmentFileName(nif: AttachmentPerson['nif'], originalName: string, number?: number): string {
  const personNif = nif?.trim();
  if (!personNif) throw new Error('Le NIF de la personne est requis pour nommer le fichier.');
  const basename = originalName.trim().split(/[\\/]/).pop() ?? '';
  const dot = basename.lastIndexOf('.');
  const extension = dot > 0 && dot < basename.length - 1 ? basename.slice(dot) : '';
  return `${personNif}${number === undefined ? '' : `-${number}`}${extension}`;
}

type AttachmentResult = Attachment[] | {name: string; content: string};
function nameAttachmentFiles(person: AttachmentPerson, items: Attachment[]): Attachment[] {
  const files = items.filter(item => item.kind === 'file').sort((left, right) =>
    Date.parse(left.createdAt) - Date.parse(right.createdAt) || left.id.localeCompare(right.id));
  const numbers = new Map(files.map((item, index) => [item.id, index + 1]));
  return items.map(item => item.kind === 'file'
    ? {...item, name: attachmentFileName(person.nif, item.name, files.length > 1 ? numbers.get(item.id) : undefined)} : item);
}

export function validDocumentLink(value: string): boolean {
  try { const url = new URL(value); return ['http:', 'https:'].includes(url.protocol) && !!url.hostname; }
  catch { return false; }
}
export function validateAttachment(draft: AttachmentDraft) {
  if (!draft.name.trim() || draft.name.trim().length > 255) throw new Error('Nom requis (255 caractères maximum).');
  if (draft.kind === 'file') {
    if (!draft.content || draft.content.length > Math.ceil(MAX_ATTACHMENT_SIZE / 3) * 4) throw new Error('Fichier vide ou trop volumineux (10 Mo maximum).');
  } else {
    if (!draft.location?.trim() || draft.location.trim().length > 4096) throw new Error('Lien ou chemin requis (4 096 caractères maximum).');
    if (draft.kind === 'link' && !validDocumentLink(draft.location.trim())) throw new Error('Saisissez un lien HTTP ou HTTPS valide.');
  }
}
export function readAttachmentFile(file: File): Promise<string> {
  if (!file.size || file.size > MAX_ATTACHMENT_SIZE) return Promise.reject(new Error('Fichier vide ou trop volumineux (10 Mo maximum).'));
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Impossible de lire le fichier.'));
    reader.onload = () => resolve(String(reader.result).split(',')[1]);
    reader.readAsDataURL(file);
  });
}

type StoredAttachment = Attachment & { content?: string };
export async function manageAttachments(user: AuthUser, person: AttachmentPerson, action: 'list' | 'add' | 'delete' | 'get', document: Partial<AttachmentDraft> = {}): Promise<AttachmentResult> {
  const personId = attachmentPersonId(person);
  if (['add', 'delete'].includes(action) && user.role === 'reader') throw new Error('Modification non autorisée.');
  if (action === 'add') {
    if (document.kind === 'file') document = {...document, name: attachmentFileName(person.nif, document.name ?? '')};
    validateAttachment(document as AttachmentDraft);
  }
  if (remoteAttachments) {
    if (!navigator.onLine || isSupabaseRestricted()) throw new Error('Connectez-vous pour accéder aux pièces jointes.');
    if (!user.taskSessionToken) throw new Error('Reconnectez-vous pour accéder aux pièces jointes.');
    const {data, error} = await getSupabaseClient().rpc('manage_identification_attachments', {
      p_session_token: user.taskSessionToken, p_person_id: person.nif?.trim() || personId, p_action: action, p_document: document as Json
    });
    if (error) throw new Error(error.message);
    if (action === 'get') {
      const file = data as unknown as {name: string; content: string};
      const items = await manageAttachments(user, person, 'list') as Attachment[];
      const item = items.find(item => item.id === document.id);
      if (!item) throw new Error('Fichier introuvable.');
      return {...file, name: item.name};
    }
    return nameAttachmentFiles(person, data as unknown as Attachment[]);
  }
  const key = `person-attachments:${person.workspaceId}:${personId}`;
  if (action === 'add' || action === 'delete') {
    await update<StoredAttachment[]>(key, (items = []) => {
      if (action === 'delete') return items.filter(item => item.id !== document.id);
      if (items.some(item => item.id === document.id)) return items;
      const draft = document as AttachmentDraft;
      return [{...draft, name: draft.name.trim(), location: draft.location?.trim(), createdAt: new Date().toISOString(), size: draft.content ? atob(draft.content).length : null}, ...items];
    });
  }
  const items = await get<StoredAttachment[]>(key) ?? [];
  const listed = nameAttachmentFiles(person, items.map(({content: _content, ...item}) => item));
  if (action === 'get') {
    const item = items.find(item => item.id === document.id);
    if (!item?.content) throw new Error('Fichier introuvable.');
    return {name: listed.find(namedItem => namedItem.id === item.id)!.name, content: item.content};
  }
  return listed;
}

export function downloadAttachment(name: string, content: string) {
  const bytes = Uint8Array.from(atob(content), c => c.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([bytes], {type: 'application/octet-stream'}));
  const anchor = document.createElement('a');
  anchor.href = url; anchor.download = name; document.body.append(anchor); anchor.click(); anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
