import { beforeEach, expect, it } from 'vitest';
import { LEGACY_DRAFT, findContractDraft } from '../../lib/drafts';
import { bindContractDraft, cacheDrafts, readDraftsCache } from './draftsCache';
import { LocalContractRepository } from '../../data/local/localContractRepository';
import { getPendingOutbox } from '../../data/local/offlineStore';
import { loadDb } from '../../data/local/localDb';
import type { CreateContractInput } from '../../data/types';
const next = { ...LEGACY_DRAFT, id: 'next', name: 'Nouveau draft', html: '<p>Version suivante</p>' };
const input: CreateContractInput = { workspaceId: 'w', applicantId: '123', nif: '123', status: 'saisie', gender: 'Homme', firstName: 'Jean', lastName: 'Test', address: 'Delmas', position: 'Agent', assignment: 'Direction', salaryNumber: 100, salaryText: '', durationMonths: 12 };
beforeEach(() => localStorage.clear());
it('loads the reference draft as Ancien from an older offline cache', () => {
  const cachedDraft = { ...LEGACY_DRAFT, name: 'Contrat de service — référence' };
  cacheDrafts({ drafts: [cachedDraft, next], currentDraftId: LEGACY_DRAFT.id });
  expect(readDraftsCache()).toEqual({ drafts: [{ ...cachedDraft, name: 'Ancien' }, next], currentDraftId: LEGACY_DRAFT.id });
});
it('retains the draft captured at creation through selection changes, edits and offline requests', async () => {
  const repo = new LocalContractRepository();
  cacheDrafts({ drafts: [LEGACY_DRAFT, next], currentDraftId: LEGACY_DRAFT.id });
  const original = await repo.create(bindContractDraft(input));
  cacheDrafts({ drafts: [LEGACY_DRAFT, next], currentDraftId: next.id });
  const newer = await repo.create(bindContractDraft({ ...input, applicantId: '456', nif: '456' }));
  expect(original.draftId).toBe(LEGACY_DRAFT.id);
  expect(newer.draftId).toBe(next.id);
  expect(getPendingOutbox().filter(i => i.type === 'contract.create').map(i => i.payload.draftId)).toEqual([LEGACY_DRAFT.id, next.id]);
  expect((await repo.update({ id: original.id, position: 'Assistant' })).draftId).toBe(LEGACY_DRAFT.id);
  await expect(repo.update({ id: original.id, draftId: next.id })).rejects.toThrow(/remplacé/);
});
it('migrates legacy contracts and queued writes to the original draft, never the current selection', async () => {
  const created = await new LocalContractRepository().create(input);
  const db = loadDb();
  delete db.contracts.find(c => c.id === created.id)!.draftId;
  delete db.outbox[0].payload.draftId;
  localStorage.clear();
  localStorage.setItem('contribution_local_db', JSON.stringify(db));
  cacheDrafts({ drafts: [LEGACY_DRAFT, next], currentDraftId: next.id });
  expect(loadDb().contracts.find(c => c.id === created.id)!.draftId).toBe(LEGACY_DRAFT.id);
  expect(getPendingOutbox()[0].payload.draftId).toBe(LEGACY_DRAFT.id);
});
it('refuses unavailable references rather than printing or creating with another draft', () => {
  expect(() => bindContractDraft({})).toThrow(/Chargez/);
  expect(() => bindContractDraft({ draftId: 'unknown' })).toThrow(/indisponible/);
  expect(findContractDraft({ draftId: 'unknown' })).toBeUndefined();
  expect(findContractDraft({})?.id).toBe(LEGACY_DRAFT.id);
});
