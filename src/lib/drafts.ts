import { referenceContractTemplate } from '../features/settings/referenceContractTemplate';

export type ContractTemplate = { html: string; css: string };
export type ContractDraft = ContractTemplate & { id: string; name: string };
export type DraftRegistry = { drafts: ContractDraft[]; currentDraftId: string };
export type DraftCommand = { action: 'add'; draft: ContractDraft } | { action: 'select'; draftId: string; expectedDraftId: string };
export const LEGACY_DRAFT: ContractDraft = { id: 'contract-reference-v1', name: 'Contrat de service — référence', ...referenceContractTemplate };

export function validateDraft(value: ContractDraft): ContractDraft {
  if (!value || typeof value.id !== 'string' || !/^[a-zA-Z0-9_-]{1,150}$/.test(value.id)) throw new Error('Identifiant de draft invalide.');
  const name = typeof value.name === 'string' ? value.name.trim() : '';
  if (!name || name.length > 200) throw new Error('Nom de draft obligatoire (200 caractères maximum).');
  if (typeof value.html !== 'string' || !value.html.trim() || value.html.length > 500000 || typeof value.css !== 'string' || value.css.length > 200000) throw new Error('Contenu du draft invalide.');
  return { id: value.id, name, html: value.html, css: value.css };
}

export function findContractDraft(contract: { draftId?: string }, registry?: DraftRegistry): ContractDraft | undefined {
  const id = contract.draftId || LEGACY_DRAFT.id;
  return registry?.drafts.find(draft => draft.id === id) ?? (id === LEGACY_DRAFT.id ? LEGACY_DRAFT : undefined);
}

/** Old contracts and pending requests always belong to the original draft. */
export function migrateLegacyDraft<T extends { draftId?: string }>(contract: T): T & { draftId: string } {
  return { ...contract, draftId: contract.draftId || LEGACY_DRAFT.id };
}
