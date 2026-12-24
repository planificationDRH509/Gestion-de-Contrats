import { expect, test } from '@playwright/test';

test('restores only the signed-out user during a quota restriction and uploads each pending edit once', async ({ context, page }) => {
  const app = "http://127.0.0.1:5180/app/dossiers";
  const password = "fixture-password";
  const writes: string[] = [];
  const attempts: string[] = [];
  const errors: string[] = [];
  let restricted = false;
  page.on("pageerror", error => errors.push(error.message));
  await context.addInitScript(() => {
    if (localStorage.getItem("fixture-started")) return;
    localStorage.setItem("fixture-started", "1");
    const workspaceId = "workspace_default";
    const now = new Date().toISOString();
    localStorage.setItem("contribution_local_db", JSON.stringify({
      workspaces: [{ id: workspaceId, name: "Test", createdAt: now, updatedAt: now }],
      contracts: [], applicants: [], dossiers: [], tags: [], contractTags: [], printJobs: [], outbox: [],
      contractLists: [], cachedListWorkspaces: [workspaceId],
      syncMetadata: { [workspaceId]: { snapshotVersion: 1, remoteRevision: "v2:test:1",
        lastFullSyncedAt: now, lastTrashSyncedAt: now, lastSyncedAt: now } }
    }));
  });
  await context.route("**/*.supabase.co/**", async route => {
    const request = route.request();
    const table = new URL(request.url()).pathname.split("/").at(-1);
    const blocked = () => route.fulfill({ status: 402, json: { message: "exceed_egress_quota" } });
    if (restricted) return blocked();
    let data: unknown = [];
    if (table === "login_app_user") data = { id: "quota", username: "agent", full_name: "Test",
      role: "admin", workspaces: ["workspace_default"], taskSessionToken: "test-issued-session" };
    if (table === "app_users") data = { role: "admin", is_suspended: false };
    if (table === "read_restriction_snapshot") data = { revision: "empty", rows: [] };
    if (table === "offline_workspace_changes") data = { cursor: "v2:test:1", more: false, changes: [] };
    if (table === "dossiers" && request.method() === "POST") {
      const row = request.postDataJSON();
      attempts.push(row.id);
      if (attempts.length === 1) {
        restricted = true;
        return blocked();
      }
      expect(request.headers()["x-app-session"]).toBe("test-issued-session");
      writes.push(row.id);
      data = { ...row, created_at: row.modified_at, updated_at: row.modified_at };
    }
    await route.fulfill({ json: data });
  });
  const login = async (name = "agent", secret = password) => {
    await page.getByLabel("Utilisateur", { exact: true }).fill(name);
    await page.getByLabel("Mot de passe", { exact: true }).fill(secret);
    await page.getByRole("button", { name: /Entrer/ }).click();
  };
  const create = async (name: string) => {
    await page.getByRole("button", { name: "Nouveau dossier", exact: true }).first().click();
    await page.getByLabel("Nom du dossier").fill(name);
    await page.getByRole("button", { name: "Créer le dossier", exact: true }).click();
    await expect(page.getByText(name, { exact: true }).first()).toBeVisible();
  };
  await page.goto(app);
  await login();
  const pending = page.locator(".offline-notice");
  await create("Dossier initial");
  await expect(pending).toContainText("1 modification");
  await page.locator(".user-card-btn").click();
  await page.getByRole("button", { name: /Verrouiller la session/ }).click();
  await expect(page.locator(".session-lock-screen")).toBeVisible();
  await page.reload();
  await expect(page.locator(".session-lock-screen")).toBeVisible();
  await page.locator("#session-unlock-password").fill(password);
  await page.locator(".session-lock-form button").click();
  await expect(page.locator(".session-lock-screen")).toHaveCount(0);

  const other = await context.newPage();
  await other.goto(app);
  await expect(other.locator(".offline-notice")).toContainText("1 modification");
  await page.locator(".user-card-btn").click();
  await page.locator(".user-dropdown-menu .danger").click();
  await expect(page.locator(".auth-form")).toBeVisible();
  await expect(other.locator(".auth-form")).toBeVisible();
  await other.close();
  await page.reload();
  expect(await page.evaluate(() => localStorage.getItem("contribution_auth"))).toBeNull();
  await login("autre");
  await expect(page.locator(".auth-form .form-error")).toBeVisible();
  await login("agent", "incorrect");
  await expect(page.locator(".auth-form .form-error")).toBeVisible();
  await login();
  await expect(pending).toContainText("1 modification");
  await expect(page.getByText("Dossier initial", { exact: true }).first()).toBeVisible();
  await create("Dossier suivant");
  await expect(pending).toContainText("2 modifications");
  expect(writes).toHaveLength(0);
  restricted = false;
  await page.locator(".offline-sync-card").click();
  await page.getByRole("button", { name: "Actualiser maintenant" }).click();
  await page.getByRole("button", { name: "Fermer", exact: true }).click();
  await expect(page.locator(".sidebar-mode")).toHaveText("Données synchronisées");
  await page.reload();
  for (const name of ["Dossier initial", "Dossier suivant"]) {
    await expect(page.getByText(name, { exact: true }).first()).toBeVisible();
  }
  expect(writes).toHaveLength(2);
  expect(writes[0]).toBe(attempts[0]);
  expect(new Set(writes).size).toBe(2);
  expect(errors).toEqual([]);
});
