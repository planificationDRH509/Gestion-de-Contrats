import { findContractDraft, LEGACY_DRAFT, type DraftRegistry } from '../../lib/drafts';
import { parseFiscalYear } from '../../lib/contractDateFilters';
import { fiscalContractDraftId } from '../contracts/contractDraftSelection';
import { readSalaryGridCache } from '../salary-grid/salaryGridCache';
import type { SalaryGridEntry } from '../salary-grid/salaryGrid';
const cacheKey = `contribution_drafts_v1:${import.meta.env.VITE_DATA_PROVIDER ?? 'local'}`;
const legacyRegistry: DraftRegistry = { drafts: [LEGACY_DRAFT], currentDraftId: LEGACY_DRAFT.id };

export function usesLegacySupabaseDrafts(): boolean {
  return import.meta.env.VITE_DATA_PROVIDER === 'supabase' && import.meta.env.VITE_SUPABASE_CONTRACT_DRAFTS === 'legacy';
}

export function readDraftsCache(): DraftRegistry | undefined {
  if (usesLegacySupabaseDrafts()) return legacyRegistry;
  try {
    const registry = JSON.parse(localStorage.getItem(cacheKey) ?? 'null') as DraftRegistry | null;
    if (registry && Array.isArray(registry.drafts) && registry.drafts.some(d => d.id === registry.currentDraftId)) {
      const legacyDraft = registry.drafts.find(d => d.id === LEGACY_DRAFT.id);
      if (legacyDraft?.name === 'Contrat de service — référence') legacyDraft.name = LEGACY_DRAFT.name;
      return registry;
    }
  } catch { /* No usable cache. */ }
  return undefined;
}
export function cacheDrafts(registry: DraftRegistry) {
  localStorage.setItem(cacheKey, JSON.stringify(registry));
  window.dispatchEvent(new Event('drafts-changed'));
}
type ContractDraftInput = { draftId?: string; annee_fiscale?: string | null; position?: string; salaryNumber?: number };

export function creationDraftId(input: ContractDraftInput, registry: DraftRegistry | undefined, salaryGrid: SalaryGridEntry[]) {
  if (input.draftId) return input.draftId;
  const fiscalYear = parseFiscalYear(input.annee_fiscale);
  if (!fiscalYear) return registry?.currentDraftId;
  const id = fiscalContractDraftId(fiscalYear.startYear, {
    position: input.position ?? '',
    salaryNumber: input.salaryNumber ?? 0
  }, salaryGrid);
  // Older databases accept only the legacy reference. The preview still uses the fiscal rule.
  return registry?.drafts.some(draft => draft.id === id) ? id : LEGACY_DRAFT.id;
}

export function bindContractDraft<T extends ContractDraftInput>(input: T): T & { draftId: string } {
  const registry = readDraftsCache();
  const id = creationDraftId(input, registry, readSalaryGridCache() ?? []);
  if (!id) throw new Error('Chargez les drafts avant de créer un contrat.');
  const draft = findContractDraft({ draftId: id }, registry);
  if (!draft) throw new Error('Le draft de ce contrat est indisponible.');
  return { ...input, draftId: draft.id };
}
