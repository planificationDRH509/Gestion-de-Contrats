import { findContractDraft, LEGACY_DRAFT, type DraftRegistry } from '../../lib/drafts';
const cacheKey = `contribution_drafts_v1:${import.meta.env.VITE_DATA_PROVIDER ?? 'local'}`;
const legacyRegistry: DraftRegistry = { drafts: [LEGACY_DRAFT], currentDraftId: LEGACY_DRAFT.id };

export function usesLegacySupabaseDrafts(): boolean {
  return import.meta.env.VITE_DATA_PROVIDER === 'supabase' && import.meta.env.VITE_SUPABASE_CONTRACT_DRAFTS === 'legacy';
}

export function readDraftsCache(): DraftRegistry | undefined {
  if (usesLegacySupabaseDrafts()) return legacyRegistry;
  try {
    const registry = JSON.parse(localStorage.getItem(cacheKey) ?? 'null') as DraftRegistry | null;
    if (registry && Array.isArray(registry.drafts) && registry.drafts.some(d => d.id === registry.currentDraftId)) return registry;
  } catch { /* No usable cache. */ }
  return undefined;
}
export function cacheDrafts(registry: DraftRegistry) {
  localStorage.setItem(cacheKey, JSON.stringify(registry));
  window.dispatchEvent(new Event('drafts-changed'));
}
export function bindContractDraft<T extends { draftId?: string }>(input: T): T & { draftId: string } {
  const registry = readDraftsCache();
  const id = input.draftId || registry?.currentDraftId;
  if (!id) throw new Error('Chargez les drafts avant de créer un contrat.');
  const draft = findContractDraft({ draftId: id }, registry);
  if (!draft) throw new Error('Le draft de ce contrat est indisponible.');
  return { ...input, draftId: draft.id };
}
