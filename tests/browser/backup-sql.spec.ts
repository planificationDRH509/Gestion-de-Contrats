import { readFile } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import { expect, test } from "@playwright/test";

const workspace = "workspace_default";
const name = "O'Neil\nÉlise";

test.beforeEach(async ({ page }) => {
  await page.addInitScript(workspaceId => {
    localStorage.setItem("contribution_auth", JSON.stringify({
      id: "admin-test", username: "admin", name: "Test", role: "admin", workspaceId, taskSessionToken: "session-test"
    }));
    localStorage.setItem("contribution_last_activity", String(Date.now()));
  }, workspace);
  await page.route("**/api/local/backup/sql", route => route.fulfill({ status: 404 }));
  await page.route("**/*.supabase.co/**", async route => {
    const url = new URL(route.request().url());
    const resource = url.pathname.split("/").pop()!;
    const params = url.searchParams;
    const responses: Record<string, unknown> = {
      app_users: { role: "admin", is_suspended: false },
      get_offline_workspace_revision: "same-version",
      read_restriction_snapshot: { revision: "v1", rows: [{ nif: "001-000-000-1", firstName: "A", lastName: name, category: "Test" }] },
      read_ministers: { currentMinisterId: "m", ministers: [{ id: "m", fullName: name, gender: "Femme", nif: "001", ninu: "002" }] },
      read_contract_drafts: { currentDraftId: "d", drafts: [{ id: "d", name: "Draft", html: "<p>L'agent</p>", css: "" }] },
      read_contract_lists: [{ id: "lot", workspaceId: workspace, durationMonths: 6, sealedAt: "2026-10-01",
        history: [], version: 2, members: [{ id: "001" }], pendingNifs: ["0000123456"] }],
      workspaces: [{ id: workspace, name: "Test" }],
      identification: [{ workspace_id: workspace, nif: "001", nom: name }, { workspace_id: workspace, nif: "002", nom: "B" }],
      contrat: ["001", "002"].map((id, index) => ({
        workspace_id: workspace, id_contrat: id, nif: id, salaire_en_chiffre: 12345.67, ministre_id: "m", draft_id: "d",
        historique_saisie: [{ text: "l'hôpital" }], commentaire: "'); DROP TABLE identification; --",
        deleted_at: index ? "2026-09-01" : null, status: index ? "saisie" : "liste"
      })),
      tags: [{ id: "tag", workspace_id: workspace, name: "A" }],
      contract_tags: [{ contract_id: "001", tag_id: "tag", contrat: { workspace_id: workspace } }]
    };
    const data = responses[resource] ?? [];
    if (url.pathname.includes("/rpc/") || !Array.isArray(data)) return route.fulfill({ json: data });
    // Simulate a server cap smaller than the requested range.
    const offset = Number(params.get("offset") ?? 0);
    const rows = data.slice(offset, offset + 1);
    await route.fulfill({ json: rows, headers: {
      "access-control-expose-headers": "Content-Range",
      "content-range": rows.length ? `${offset}-${offset}/${data.length}` : "*/0"
    } });
  });
});

test("restores the Supabase download in SQLite, including other pages, trash and sealed lots", async ({ page }) => {
  await page.goto("http://127.0.0.1:5179/app/parametres/backup-sql");
  const download = page.waitForEvent("download", { timeout: 10_000 });
  await page.getByRole("button", { name: /Exporter la base en SQL/ }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^contribution-backup-.*\.sql$/);
  const sql = await readFile(await file.path(), "utf8");
  expect(sql).not.toContain("session-test");
  const db = new DatabaseSync(":memory:");
  try {
    db.exec(sql);
    expect(db.prepare("PRAGMA integrity_check").get()).toEqual({ integrity_check: "ok" });
    expect(db.prepare("PRAGMA foreign_key_check").all()).toEqual([]);
    expect(db.prepare("SELECT nom FROM identification WHERE nif = '001'").get()).toEqual({ nom: name });
    expect(db.prepare("SELECT * FROM contrat ORDER BY id_contrat").all()).toMatchObject([
      { id_contrat: "001", deleted_at: null, salaire_en_chiffre: 12345.67, historique_saisie: JSON.stringify([{ text: "l'hôpital" }]) },
      { id_contrat: "002", deleted_at: "2026-09-01" }
    ]);
    expect(db.prepare("SELECT * FROM contract_list_members").get()).toMatchObject({ contract_id: "001", list_id: "lot" });
    expect(db.prepare("SELECT pending_nifs FROM contract_lists").get()).toEqual({ pending_nifs: '["0000123456"]' });
    expect(db.prepare("SELECT * FROM contract_tags").get()).toMatchObject({ contract_id: "001", tag_id: "tag" });
    expect(db.prepare("SELECT * FROM restriction_entries").get()).toMatchObject({ nom: name, categorie: "Test" });
    expect(db.prepare("SELECT count(*) AS n FROM dossiers").get()).toEqual({ n: 0 });
  } finally { db.close(); }
});

test("never downloads an incomplete SQL file", async ({ page }) => {
  let downloaded = false;
  page.on("download", () => { downloaded = true; });
  await page.route(url => url.pathname === "/rest/v1/contrat" && url.searchParams.get("order") === "id_contrat.asc"
    && url.searchParams.get("offset") === "1", route => {
    return route.fulfill({ json: [], headers: { "access-control-expose-headers": "Content-Range", "content-range": "*/2" } });
  });
  await page.goto("http://127.0.0.1:5179/app/parametres/backup-sql");
  const button = page.getByRole("button", { name: /Exporter la base en SQL/ });
  await button.click();
  await expect(page.getByText("Téléchargement incomplet : actualisez les données avant de continuer.")).toBeVisible();
  await expect(button).toBeEnabled();
  expect(downloaded).toBe(false);
});
