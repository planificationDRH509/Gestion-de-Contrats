var __spreadArray = (this && this.__spreadArray) || function (to, from, pack) {
    if (pack || arguments.length === 2) for (var i = 0, l = from.length, ar; i < l; i++) {
        if (ar || !(i in from)) {
            if (!ar) ar = Array.prototype.slice.call(from, 0, i);
            ar[i] = from[i];
        }
    }
    return to.concat(ar || Array.prototype.slice.call(from));
};
import { createHash } from 'node:crypto';
import { CONTRACT_DRAFTS_2026 } from '../src/lib/contractDrafts2026';
import { LEGACY_DRAFT, validateDraft } from '../src/lib/drafts';
var protectDraftContent = "\n  CREATE TRIGGER IF NOT EXISTS draft_content_immutable BEFORE UPDATE ON contract_drafts\n    BEGIN SELECT RAISE(ABORT,'Enregistrez un nouveau draft.'); END;\n";
// Identify only previously seeded versions, including their full text.
var previousPrintLayouts = new Set([
    'f566884b8ee113290106b221c01d42b461c237af0aee41a48ad8757a2198875c',
    'eaa7fcec66f5fbdb1c708e832e2c2f83288c076e19f12e826a32214f94a2f2da',
    'faa10000558300e4e129f5e9d92139d5260a22ed764d134fafbe7b5c9e820ee4',
    'fe2ac27147936a93aab1ff5f29a4927988c28963131d9be497abb37d4356aa9e',
    'ce67d23d0fcbfb39b5a9f639c8274d2c07543499720acf58c878ce7d20a6ba8e',
    '374429f500908f7fdb2c16ebbd46af484a2e7f6ab453b3b7fca36e7a60aad15f',
    'c1ade1dd890657caf1e99453e1a3c304a7cbc9093869428c6d2f9bc63928fe2e',
    'f9d1ef11d94520e3e1e6321ebd3b3a71dc7ccb679f493b6be4816de04de3938d',
    'd7614dc30e8cdad7856d040c0f02a7406b2e0fe8f77f60d65f02c3d2fbaf0a6d',
    '1c9bd2c4f214ffc4e31ff15edaf0842b5787d8d9fad14ee68ef9d406058d8105',
]);
export function initializeDrafts(db) {
    db.exec("\n    CREATE TABLE IF NOT EXISTS contract_drafts (\n      id TEXT PRIMARY KEY CHECK(length(id) BETWEEN 1 AND 150 AND id NOT GLOB '*[^a-zA-Z0-9_-]*'),\n      name TEXT NOT NULL CHECK(length(trim(name)) BETWEEN 1 AND 200),\n      html TEXT NOT NULL CHECK(length(trim(html)) BETWEEN 1 AND 500000),\n      css TEXT NOT NULL CHECK(length(css)<=200000), created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP\n    );\n    CREATE TABLE IF NOT EXISTS current_contract_draft (\n      singleton INTEGER PRIMARY KEY CHECK(singleton=1),\n      draft_id TEXT NOT NULL REFERENCES contract_drafts(id) ON DELETE RESTRICT\n    );\n    ".concat(protectDraftContent, "\n  "));
    db.exec('BEGIN IMMEDIATE');
    try {
        var insert = db.prepare('INSERT OR IGNORE INTO contract_drafts(id,name,html,css) VALUES(?,?,?,?)');
        for (var _i = 0, _a = __spreadArray([LEGACY_DRAFT], CONTRACT_DRAFTS_2026, true); _i < _a.length; _i++) {
            var draft = _a[_i];
            insert.run(draft.id, draft.name, draft.html, draft.css);
        }
        var previousName = 'Contrat de service — référence';
        var renameReference = db.prepare('SELECT 1 FROM contract_drafts WHERE id=? AND name=?').get(LEGACY_DRAFT.id, previousName);
        var readPrevious_1 = db.prepare('SELECT html,css FROM contract_drafts WHERE id=? AND (css<>? OR html<>?)');
        var revisedLayouts = CONTRACT_DRAFTS_2026.filter(function (draft) {
            var previous = readPrevious_1.get(draft.id, draft.css, draft.html);
            if (!previous)
                return false;
            var checksum = createHash('sha256').update(previous.html).update('\0').update(previous.css).digest('hex');
            return previousPrintLayouts.has(checksum);
        });
        if (renameReference || revisedLayouts.length) {
            db.exec('DROP TRIGGER draft_content_immutable');
            db.prepare('UPDATE contract_drafts SET name=? WHERE id=? AND name=?').run(LEGACY_DRAFT.name, LEGACY_DRAFT.id, previousName);
            var updateLayout = db.prepare('UPDATE contract_drafts SET html=?,css=? WHERE id=?');
            for (var _b = 0, revisedLayouts_1 = revisedLayouts; _b < revisedLayouts_1.length; _b++) {
                var draft = revisedLayouts_1[_b];
                updateLayout.run(draft.html, draft.css, draft.id);
            }
            db.exec(protectDraftContent);
        }
        db.prepare('INSERT OR IGNORE INTO current_contract_draft(singleton,draft_id) VALUES(1,?)').run(LEGACY_DRAFT.id);
        db.exec('COMMIT');
    }
    catch (error) {
        db.exec('ROLLBACK');
        throw error;
    }
    if (!db.prepare('PRAGMA table_info(contrat)').all().some(function (c) { return c.name === 'draft_id'; })) {
        db.exec('BEGIN IMMEDIATE');
        try {
            var triggers = db.prepare("SELECT name,sql FROM sqlite_master WHERE type='trigger' AND tbl_name='contrat'").all();
            for (var _c = 0, triggers_1 = triggers; _c < triggers_1.length; _c++) {
                var trigger = triggers_1[_c];
                db.exec("DROP TRIGGER \"".concat(trigger.name.replace(/"/g, '""'), "\""));
            }
            db.exec('ALTER TABLE contrat ADD COLUMN draft_id TEXT REFERENCES contract_drafts(id) ON DELETE RESTRICT');
            db.prepare('UPDATE contrat SET draft_id=? WHERE draft_id IS NULL').run(LEGACY_DRAFT.id);
            for (var _d = 0, triggers_2 = triggers; _d < triggers_2.length; _d++) {
                var trigger = triggers_2[_d];
                db.exec(trigger.sql);
            }
            db.exec('COMMIT');
        }
        catch (error) {
            db.exec('ROLLBACK');
            throw error;
        }
    }
    db.exec("\n    CREATE INDEX IF NOT EXISTS contrat_draft_idx ON contrat(draft_id);\n    CREATE INDEX IF NOT EXISTS current_contract_draft_idx ON current_contract_draft(draft_id);\n    CREATE TRIGGER IF NOT EXISTS contract_draft_required BEFORE INSERT ON contrat\n      WHEN NEW.draft_id IS NULL BEGIN SELECT RAISE(ABORT,'Draft obligatoire.'); END;\n    CREATE TRIGGER IF NOT EXISTS contract_draft_immutable BEFORE UPDATE OF draft_id ON contrat\n      WHEN NEW.draft_id IS NOT OLD.draft_id BEGIN SELECT RAISE(ABORT,'Le draft d\u2019un contrat existant ne peut pas \u00EAtre remplac\u00E9.'); END;\n  ");
}
export function readDrafts(db) {
    return { drafts: db.prepare('SELECT id,name,html,css FROM contract_drafts ORDER BY created_at,id').all(),
        currentDraftId: db.prepare('SELECT draft_id FROM current_contract_draft WHERE singleton=1').get().draft_id };
}
export function selectContractDraft(db, requestedId) {
    var id = requestedId || readDrafts(db).currentDraftId;
    if (!db.prepare('SELECT id FROM contract_drafts WHERE id=?').get(id))
        throw new Error('Draft introuvable.');
    return id;
}
export function manageDrafts(db, input, role) {
    if (role !== 'admin')
        throw new Error('Modification réservée aux administrateurs.');
    db.exec('BEGIN IMMEDIATE');
    try {
        if (input.action === 'add') {
            var draft = validateDraft(input.draft);
            var previous = db.prepare('SELECT id,name,html,css FROM contract_drafts WHERE id=?').get(draft.id);
            if (previous) {
                if (previous.name !== draft.name || previous.html !== draft.html || previous.css !== draft.css)
                    throw new Error('Ce draft existe déjà avec un contenu différent.');
            }
            else
                db.prepare('INSERT INTO contract_drafts(id,name,html,css) VALUES(?,?,?,?)').run(draft.id, draft.name, draft.html, draft.css);
        }
        else if (input.action === 'select') {
            if (typeof input.draftId !== 'string' || !input.draftId)
                throw new Error('Draft introuvable.');
            var id = selectContractDraft(db, input.draftId);
            var current = readDrafts(db).currentDraftId;
            if (current !== input.expectedDraftId && current !== id)
                throw new Error('Le draft actuel a changé. Rechargez les drafts.');
            db.prepare('UPDATE current_contract_draft SET draft_id=? WHERE singleton=1').run(id);
        }
        else
            throw new Error('Action invalide.');
        var result = readDrafts(db);
        db.exec('COMMIT');
        return result;
    }
    catch (error) {
        db.exec('ROLLBACK');
        throw error;
    }
}
