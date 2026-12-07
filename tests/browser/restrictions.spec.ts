import { expect, test, type BrowserContext } from "@playwright/test";

type Row = { nif: string; lastName: string; firstName: string; category: string };
const origin = "http://127.0.0.1:5180";

async function fixture(context: BrowserContext, role: "agent" | "reader", rows: Row[]) {
  await context.addInitScript(role => {
    localStorage.setItem("contribution_auth", JSON.stringify({
      id: "restriction-" + role, username: role, name: role, role, taskSessionToken: "fixture",
      workspaceId: role === "agent" ? "workspace_default" : "workspace_avantages"
    }));
    localStorage.setItem("contribution_last_activity", String(Date.now()));
  }, role);
  await context.route("**/*.supabase.co/**", async route => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    let data: unknown = [];
    if (path.endsWith("/app_users")) data = { role, is_suspended: false };
    if (path.endsWith("/restriction_entries")) {
      if (req.method() === "POST") {
        expect(role).toBe("agent");
        expect(req.headers().prefer).toContain("resolution=ignore-duplicates");
        for (const row of req.postDataJSON()) {
          if (!rows.some(r => r.nif === row.nif && r.category.toLowerCase() === row.categorie.toLowerCase()))
            rows.push({ nif: row.nif, lastName: row.nom, firstName: row.prenom, category: row.categorie });
        }
      }
      data = rows;
    }
    const count = Array.isArray(data) ? data.length : 1;
    await route.fulfill({ status: 200, contentType: "application/json", headers: {
      "content-range": `*/${count}`, "access-control-expose-headers": "content-range"
    }, body: req.method() === "HEAD" ? "" : JSON.stringify(data) });
  });
}

test("applies one category to a three-column import offline and shares the batch with another account", async ({ page, context, browser }) => {
  const rows: Row[] = [{ nif: "012-345-678-9", lastName: "Jean", firstName: "Lise", category: "Nomination en cours" }];
  await fixture(context, "agent", rows);
  await page.goto(origin + "/app/parametres");
  await page.getByRole("link", { name: /Liste de restriction/ }).click();
  await expect(page.getByRole("cell", { name: "Nomination en cours" })).toBeVisible();
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await page.reload();
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
  await context.setOffline(true);
  await page.getByRole("button", { name: "Importer depuis Excel" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("textbox", { name: "Source Excel" }).fill(
    "Prénom\tNom\tNIF\nLise\tJean\t0123456789\nLise\tJean\t012-345-678-9\nLuc\tPaul\t123"
  );
  const category = dialog.getByRole("combobox", { name: "Catégorie du lot" });
  await expect(dialog.getByRole("columnheader", { name: "Catégorie" })).toHaveCount(0);
  await category.fill("Bannissement");
  await expect(dialog.getByText("Doublon ignoré")).toHaveCount(1);
  await expect(dialog.getByRole("button", { name: "Importer 1 ligne" })).toBeDisabled();
  await dialog.getByLabel("NIF, ligne 4").fill("0123456788");
  await category.fill("   ");
  await expect(dialog.getByRole("button", { name: /^Importer/ })).toBeDisabled();
  await category.fill("nomination en cours");
  await expect(dialog.getByText("Doublon ignoré")).toHaveCount(2);
  await expect(dialog.getByRole("button", { name: "Importer 1 ligne" })).toBeEnabled();
  await category.fill("Bannissement");
  await dialog.getByRole("button", { name: "Importer 2 lignes" }).click();
  await expect(page.getByText("Import en attente de synchronisation.")).toBeVisible();
  await page.reload();
  await expect(page.getByRole("cell", { name: "Bannissement" })).toHaveCount(2);
  expect(rows).toHaveLength(1);
  await page.getByRole("link", { name: /Nouveau contrat/ }).click();
  await page.getByRole("button", { name: /Formulaire/ }).click();
  await page.getByRole("textbox", { name: "NIF", exact: true }).fill("0123456789");
  await expect(page.getByText("NIF sur la liste de restriction · Nomination en cours · Bannissement")).toBeVisible();
  await expect(page.getByRole("button", { name: /Enregistrer/, exact: false }).first()).toBeEnabled();
  await context.setOffline(false);
  await expect.poll(() => rows.length).toBe(3);
  await page.goto(origin + "/app/contrats");
  await page.getByRole("button", { name: "Importer", exact: true }).click();
  const contracts = page.getByRole("dialog", { name: "Importer depuis Excel" });
  await contracts.getByPlaceholder("Collez les lignes copiées depuis Excel").fill(
    "NIF\tNom\tPrénom\tSexe\tSalaire\tPoste\tAffectation\n0123456789\tJean\tLise\tFemme\t30000\tAgent\tMSPP"
  );
  await expect(contracts.getByText(/Ligne 2 · NIF sur la liste de restriction/)).toContainText("Bannissement");
  await expect(contracts.getByRole("button", { name: "Importer 1 contrat(s)" })).toBeEnabled();
  const other = await browser.newContext({ viewport: { width: 390, height: 844 } });
  try {
    await fixture(other, "reader", rows);
    const reader = await other.newPage();
    await reader.goto(origin + "/app/parametres/restrictions");
    await expect(reader.getByRole("row").filter({ hasText: "Lise" }).filter({ hasText: "Bannissement" })).toBeVisible();
    await expect(reader.getByRole("row").filter({ hasText: "Luc" }).filter({ hasText: "Bannissement" })).toBeVisible();
    await expect(reader.getByRole("button", { name: "Importer depuis Excel" })).toHaveCount(0);
  } finally { await other.close(); }
});

test("ignores a category pasted from Excel and saves the custom batch category", async ({ page, context }) => {
  const rows: Row[] = [];
  await fixture(context, "agent", rows);
  await page.goto(origin + "/app/parametres/restrictions");
  await page.getByRole("button", { name: "Importer depuis Excel" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Source Excel").fill("NIF\tNom\tPrénom\tCatégorie\n0123456789\tJean\tLise\tBannissement");
  const mapping = dialog.getByLabel("Associer la colonne Catégorie");
  await expect(mapping).toHaveValue("ignore");
  await expect(mapping.getByRole("option", { name: "Catégorie" })).toHaveCount(0);
  await expect(dialog.getByRole("button", { name: /^Importer/ })).toBeDisabled();
  await dialog.getByLabel("Catégorie du lot").fill("Vérification en cours");
  await dialog.getByRole("button", { name: "Importer 1 ligne" }).click();
  await expect.poll(() => rows).toEqual([
    { nif: "012-345-678-9", lastName: "Jean", firstName: "Lise", category: "Vérification en cours" }
  ]);
});
