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
    // The production project can serve the records even when a full JSON aggregation times out.
    if (resource === "offline_workspace_changes") {
      return route.fulfill({ status: 404, json: { code: "PGRST202", message: "Function not found" } });
    }
    if (resource === "get_offline_workspace_revision") {
      return route.fulfill({ status: 500, json: { code: "57014", message: "canceling statement due to statement timeout" } });
    }
    const responses: Record<string, unknown> = {
      app_users: { role: "admin", is_suspended: false },
      read_restriction_snapshot: { revision: "v1", rows: [{ nif: "001-000-000-1", firstName: "A", lastName: name, category: "Test" }] },
      read_ministers: { currentMinisterId: "m", ministers: [{ id: "m", fullName: name, gender: "Femme", nif: "001", ninu: "002" }] },
      read_contract_drafts: { currentDraftId: "d", drafts: [{ id: "d", name: "Draft", html: "<p>L'agent</p>", css: "" }] },
      read_contract_lists: [{ id: "lot", workspaceId: workspace, durationMonths: 6, sealedAt: "2026-10-01",
        history: [], version: 2, members: [{ id: "001" }], pendingNifs: ["0000123456"] }],
      workspaces: [{ id: workspace, name: "Test" }],
      identification: [{ workspace_id: workspace, nif: "001", nom: name }, { workspace_id: workspace, nif: "002", nom: "B" }],
      dossiers: [
        { id: "child", workspace_id: workspace, name: "Équipe", parent_id: "root", color: "#116699" },
        { id: "root", workspace_id: workspace, name: "Campagne", accent_color: "#EEC680" }
      ],
      contrat: ["001", "002"].map((id, index) => ({
        workspace_id: workspace, id_contrat: id, nif: id, salaire_en_chiffre: 12345.67, ministre_id: "m", draft_id: "d",
        dossier_id: index ? "root" : "child",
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

test("exports without a revision RPC and restores all pages, trash and sealed lots in SQLite", async ({ page }) => {
  let reads = 0;
  page.on("request", request => {
    const url = new URL(request.url());
    if (url.pathname === "/rest/v1/contrat" && url.searchParams.get("order") === "id_contrat.asc"
      && url.searchParams.get("offset") === "1") reads++;
  });
  await page.goto("http://127.0.0.1:5179/app/parametres/backup-sql");
  const download = page.waitForEvent("download", { timeout: 10_000 });
  await page.getByRole("button", { name: /Exporter la base en SQL/ }).click();
  const file = await download;
  expect(reads).toBe(2);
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
      { id_contrat: "001", dossier_id: "child", deleted_at: null, salaire_en_chiffre: 12345.67, historique_saisie: JSON.stringify([{ text: "l'hôpital" }]) },
      { id_contrat: "002", dossier_id: "root", deleted_at: "2026-09-01" }
    ]);
    expect(db.prepare("SELECT * FROM contract_list_members").get()).toMatchObject({ contract_id: "001", list_id: "lot" });
    expect(db.prepare("SELECT pending_nifs FROM contract_lists").get()).toEqual({ pending_nifs: '["0000123456"]' });
    expect(db.prepare("SELECT * FROM contract_tags").get()).toMatchObject({ contract_id: "001", tag_id: "tag" });
    expect(db.prepare("SELECT * FROM restriction_entries").get()).toMatchObject({ nom: name, categorie: "Test" });
    expect(db.prepare("SELECT id, parent_id, color, accent_color FROM dossiers ORDER BY id").all()).toEqual([
      { id: "child", parent_id: "root", color: "#116699", accent_color: null },
      { id: "root", parent_id: null, color: null, accent_color: "#EEC680" }
    ]);
    expect(db.prepare("SELECT count(*) AS n FROM autocompletion").get()).toEqual({ n: 0 });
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

test("catches an edit even if the total and SQL length are unchanged without a revision RPC", async ({ page }) => {
  let reads = 0;
  let downloaded = false;
  page.on("download", () => { downloaded = true; });
  await page.route(url => url.pathname === "/rest/v1/contrat" && url.searchParams.get("order") === "id_contrat.asc"
    && url.searchParams.get("offset") === "1", route => route.fulfill({
    json: [{ id_contrat: "002", workspace_id: workspace, nif: "002", titre: ++reads === 1 ? "A" : "B" }],
    headers: { "access-control-expose-headers": "Content-Range", "content-range": "1-1/2" }
  }));
  await page.goto("http://127.0.0.1:5179/app/parametres/backup-sql");
  await page.getByRole("button", { name: /Exporter la base en SQL/ }).click();
  await expect(page.getByText(/Les données ont changé pendant l’export/)).toBeVisible();
  expect(downloaded).toBe(false);
});

test("uses the lightweight cursor when available and rejects a changed workspace", async ({ page }) => {
  let revision = 1;
  await page.route("**/rpc/offline_workspace_changes", route =>
    route.fulfill({ json: { reset: true, cursor: `v2:abc:${revision}` } }));
  await page.route("**/rest/v1/contract_print_jobs?*", route => {
    revision++;
    return route.fallback();
  });
  await page.goto("http://127.0.0.1:5179/app/parametres/backup-sql");
  await page.getByRole("button", { name: /Exporter la base en SQL/ }).click();
  await expect(page.getByText(/Les données ont changé pendant l’export/)).toBeVisible();
});

test("a rejected session cannot fall back to downloading a backup", async ({ page }) => {
  await page.route("**/rpc/offline_workspace_changes", route =>
    route.fulfill({ status: 403, json: { code: "42501", message: "Session ou accès invalide" } }));
  await page.goto("http://127.0.0.1:5179/app/parametres/backup-sql");
  await page.getByRole("button", { name: /Exporter la base en SQL/ }).click();
  await expect(page.getByText(/Session expirée ou accès refusé/)).toBeVisible();
});

test("retries just the interrupted page once with a stable cursor", async ({ page }) => {
  let calls = 0;
  await page.route("**/rpc/offline_workspace_changes", route =>
    route.fulfill({ json: { reset: true, cursor: "v2:abc:42" } }));
  await page.route(url => url.pathname === "/rest/v1/contract_print_jobs", route => {
    if (++calls === 1) return route.fulfill({ status: 503, body: "" });
    return route.fallback();
  });
  await page.goto("http://127.0.0.1:5179/app/parametres/backup-sql");
  const download = page.waitForEvent("download", { timeout: 10_000 });
  await page.getByRole("button", { name: /Exporter la base en SQL/ }).click();
  await download;
  expect(calls).toBe(2);
});
