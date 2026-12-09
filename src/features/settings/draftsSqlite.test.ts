import { createRequire } from 'node:module';
import type { DatabaseSync as SqliteDatabase } from 'node:sqlite';
const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite') as typeof import('node:sqlite');
import { afterEach, beforeEach, expect, it } from 'vitest';
import { initializeDrafts, manageDrafts, readDrafts, selectContractDraft } from '../../../server/drafts';
import { CONTRACT_DRAFTS_2026 } from '../../lib/contractDrafts2026';
import { LEGACY_DRAFT } from '../../lib/drafts';
let db: SqliteDatabase;
const next = { id: 'next', name: 'Draft suivant', html: '<p>Texte suivant</p>', css: 'p { color: black; }' };
beforeEach(() => {
  db = new DatabaseSync(':memory:');
  db.exec(`PRAGMA foreign_keys=ON;
    CREATE TABLE contrat(id_contrat TEXT PRIMARY KEY, updated_at TEXT, historique_saisie TEXT);
    INSERT INTO contrat VALUES('old','original date','original history');
    CREATE TRIGGER existing_guard BEFORE UPDATE ON contrat BEGIN SELECT RAISE(ABORT,'Existing guard'); END;
  `);
  initializeDrafts(db);
});
afterEach(() => db.close());
it('migrates contracts without changing dates/history or triggering existing guards', () => {
  expect(db.prepare('SELECT * FROM contrat').get()).toMatchObject({ draft_id: LEGACY_DRAFT.id, updated_at: 'original date', historique_saisie: 'original history' });
  expect(() => db.exec("UPDATE contrat SET updated_at='changed'")).toThrow('Existing guard');
  initializeDrafts(db);
  expect(readDrafts(db).drafts).toHaveLength(4);
  expect(readDrafts(db).drafts).toEqual(expect.arrayContaining([LEGACY_DRAFT, ...CONTRACT_DRAFTS_2026]));
});
it('renames the stored reference draft and restores its protection', () => {
  const trigger = db.prepare("SELECT sql FROM sqlite_master WHERE name='draft_content_immutable'").get() as { sql: string };
  db.exec('DROP TRIGGER draft_content_immutable');
  db.prepare('UPDATE contract_drafts SET name=? WHERE id=?').run('Contrat de service — référence', LEGACY_DRAFT.id);
  db.exec(trigger.sql);

  initializeDrafts(db);
  expect(readDrafts(db).currentDraftId).toBe(LEGACY_DRAFT.id);
  expect(readDrafts(db).drafts.find(draft => draft.id === LEGACY_DRAFT.id)).toEqual({ ...LEGACY_DRAFT, name: 'Ancien' });
  expect(db.prepare('SELECT draft_id FROM contrat WHERE id_contrat=?').get('old')?.draft_id).toBe(LEGACY_DRAFT.id);
  expect(() => db.exec("UPDATE contract_drafts SET html='changed'")).toThrow(/nouveau draft/);
});
it.each([false, true])('updates the stored cabinet draft (male pronouns already corrected: %s)', maleCorrected => {
  const cabinet = CONTRACT_DRAFTS_2026.find(draft => draft.id === 'contract-membre-cabinet-2026-v1')!;
  const previousFemale = cabinet.html
    .replace(/<strong>QUARANTE HEURES \(40 HEURES\)<\/strong>/g, 'QUARANTE HEURES (40 Heures)')
    .replace(', au sein du Ministère', ', au sein de Ministère');
  const previousHtml = maleCorrected ? previousFemale : previousFemale
    .replace('qu’il produit', 'qu’il/elle produit')
    .replace('dont il a connaissance', 'dont il/elle a connaissance');
  expect(previousHtml).not.toBe(cabinet.html);
  db.exec('DROP TRIGGER draft_content_immutable');
  db.prepare('UPDATE contract_drafts SET html=? WHERE id=?').run(previousHtml, cabinet.id);

  initializeDrafts(db);
  expect(readDrafts(db).drafts.find(draft => draft.id === cabinet.id)).toEqual(cabinet);
  expect(() => db.exec("UPDATE contract_drafts SET html='changed'")).toThrow(/nouveau draft/);
});
it('selects a new draft while preserving previous contracts, offline references and immutable content', () => {
  manageDrafts(db, { action: 'add', draft: next }, 'admin');
  expect(readDrafts(db).currentDraftId).toBe(LEGACY_DRAFT.id);
  manageDrafts(db, { action: 'select', draftId: next.id, expectedDraftId: LEGACY_DRAFT.id }, 'admin');
  db.prepare('INSERT INTO contrat(id_contrat,draft_id) VALUES(?,?)').run('new', selectContractDraft(db));
  db.prepare('INSERT INTO contrat(id_contrat,draft_id) VALUES(?,?)').run('offline', selectContractDraft(db, LEGACY_DRAFT.id));
  expect(db.prepare('SELECT draft_id FROM contrat WHERE id_contrat=?').get('old')?.draft_id).toBe(LEGACY_DRAFT.id);
  expect(db.prepare('SELECT draft_id FROM contrat WHERE id_contrat=?').get('new')?.draft_id).toBe(next.id);
  expect(() => db.exec("INSERT INTO contrat(id_contrat,draft_id) VALUES('unknown','missing')")).toThrow();
  expect(() => db.exec("INSERT INTO contrat(id_contrat) VALUES('null')")).toThrow();
  expect(() => db.exec("DELETE FROM contract_drafts WHERE id='contract-reference-v1'")).toThrow();
  expect(() => db.exec("UPDATE contract_drafts SET html='changed' WHERE id='next'")).toThrow(/nouveau draft/);
  db.exec('DROP TRIGGER existing_guard');
  expect(() => db.exec("UPDATE contrat SET draft_id='next' WHERE id_contrat='old'")).toThrow(/remplacé/);
});
it('enforces admin writes, valid selections, idempotent additions and concurrent selection checks', () => {
  for (const role of ['agent','controller','reader',null]) expect(() => manageDrafts(db,{action:'add',draft:next},role)).toThrow(/administrateurs/);
  manageDrafts(db,{action:'add',draft:next},'admin');
  manageDrafts(db,{action:'add',draft:next},'admin');
  expect(readDrafts(db).drafts).toHaveLength(5);
  expect(() => manageDrafts(db,{action:'add',draft:{...next,html:'changed'}},'admin')).toThrow(/différent/);
  expect(() => manageDrafts(db,{action:'select',draftId:'missing'},'admin')).toThrow(/introuvable/);
  expect(() => manageDrafts(db,{action:'select',draftId:next.id,expectedDraftId:'stale'},'admin')).toThrow(/changé/);
});
