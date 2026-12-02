import { LEGACY_DRAFT, validateDraft } from '../src/lib/drafts';
export function initializeDrafts(db) {
    db.exec("\n    CREATE TABLE IF NOT EXISTS contract_drafts (\n      id TEXT PRIMARY KEY CHECK(length(id) BETWEEN 1 AND 150 AND id NOT GLOB '*[^a-zA-Z0-9_-]*'),\n      name TEXT NOT NULL CHECK(length(trim(name)) BETWEEN 1 AND 200),\n      html TEXT NOT NULL CHECK(length(trim(html)) BETWEEN 1 AND 500000),\n      css TEXT NOT NULL CHECK(length(css)<=200000), created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP\n    );\n    CREATE TABLE IF NOT EXISTS current_contract_draft (\n      singleton INTEGER PRIMARY KEY CHECK(singleton=1),\n      draft_id TEXT NOT NULL REFERENCES contract_drafts(id) ON DELETE RESTRICT\n    );\n  ");
    db.prepare('INSERT OR IGNORE INTO contract_drafts(id,name,html,css) VALUES(?,?,?,?)').run(LEGACY_DRAFT.id, LEGACY_DRAFT.name, LEGACY_DRAFT.html, LEGACY_DRAFT.css);
    db.prepare('INSERT OR IGNORE INTO current_contract_draft(singleton,draft_id) VALUES(1,?)').run(LEGACY_DRAFT.id);
    if (!db.prepare('PRAGMA table_info(contrat)').all().some(function (c) { return c.name === 'draft_id'; })) {
        db.exec('BEGIN IMMEDIATE');
        try {
            var triggers = db.prepare("SELECT name,sql FROM sqlite_master WHERE type='trigger' AND tbl_name='contrat'").all();
            for (var _i = 0, triggers_1 = triggers; _i < triggers_1.length; _i++) {
                var trigger = triggers_1[_i];
                db.exec("DROP TRIGGER \"".concat(trigger.name.replace(/"/g, '""'), "\""));
            }
            db.exec('ALTER TABLE contrat ADD COLUMN draft_id TEXT REFERENCES contract_drafts(id) ON DELETE RESTRICT');
            db.prepare('UPDATE contrat SET draft_id=? WHERE draft_id IS NULL').run(LEGACY_DRAFT.id);
            for (var _a = 0, triggers_2 = triggers; _a < triggers_2.length; _a++) {
                var trigger = triggers_2[_a];
                db.exec(trigger.sql);
            }
            db.exec('COMMIT');
        }
        catch (error) {
            db.exec('ROLLBACK');
            throw error;
        }
    }
    db.exec("\n    CREATE INDEX IF NOT EXISTS contrat_draft_idx ON contrat(draft_id);\n    CREATE INDEX IF NOT EXISTS current_contract_draft_idx ON current_contract_draft(draft_id);\n    CREATE TRIGGER IF NOT EXISTS contract_draft_required BEFORE INSERT ON contrat\n      WHEN NEW.draft_id IS NULL BEGIN SELECT RAISE(ABORT,'Draft obligatoire.'); END;\n    CREATE TRIGGER IF NOT EXISTS contract_draft_immutable BEFORE UPDATE OF draft_id ON contrat\n      WHEN NEW.draft_id IS NOT OLD.draft_id BEGIN SELECT RAISE(ABORT,'Le draft d\u2019un contrat existant ne peut pas \u00EAtre remplac\u00E9.'); END;\n    CREATE TRIGGER IF NOT EXISTS draft_content_immutable BEFORE UPDATE ON contract_drafts\n      BEGIN SELECT RAISE(ABORT,'Enregistrez un nouveau draft.'); END;\n  ");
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
