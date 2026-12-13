// @vitest-environment node
import { createRequire } from "node:module";
import { expect, it } from "vitest";
import { sqliteTable } from "./backupSqlite";

const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite") as typeof import("node:sqlite");

it("restores children before their parents, keeping legacy folders and contract assignments intact", async () => {
  const db = new DatabaseSync(":memory:");
  try {
    const backup = new Blob([
      sqliteTable("workspaces", [{ id: "w" }]),
      sqliteTable("dossiers", [
        { workspace_id: "w", id: "a", parent_id: "b", color: "#118855", name: "Équipe d'appui" },
        { workspace_id: "w", id: "b", parent_id: "z", color: "#aaCC11", name: "Nord" },
        { workspace_id: "w", id: "z", accent_color: "#225599", name: "Ancien", status: "classified" }
      ]),
      sqliteTable("identification", []),
      sqliteTable("ministres", []),
      sqliteTable("contract_drafts", []),
      sqliteTable("contrat", [
        { workspace_id: "w", id_contrat: "first", dossier_id: "z" },
        { workspace_id: "w", id_contrat: "second", dossier_id: "a" }
      ])
    ]);
    db.exec("PRAGMA foreign_keys=ON; BEGIN;" + await backup.text() + "COMMIT;");
    expect(db.prepare("PRAGMA foreign_key_check").all()).toEqual([]);
    expect(db.prepare("SELECT * FROM dossiers ORDER BY id").all()).toMatchObject([
      { id: "a", name: "Équipe d'appui", parent_id: "b", color: "#118855" },
      { id: "b", name: "Nord", parent_id: "z", color: "#aaCC11" },
      { id: "z", name: "Ancien", status: "classified", parent_id: null, color: null, accent_color: "#225599" }
    ]);
    expect(db.prepare("SELECT id_contrat, dossier_id FROM contrat ORDER BY id_contrat").all()).toEqual([
      { id_contrat: "first", dossier_id: "z" }, { id_contrat: "second", dossier_id: "a" }
    ]);
    expect(() => db.exec("DELETE FROM dossiers WHERE id = 'b'")).toThrow(/FOREIGN KEY/);
  } finally { db.close(); }
});
