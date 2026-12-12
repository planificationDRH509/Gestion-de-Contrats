import { expect, test, type BrowserContext } from "@playwright/test";

type Row = { nif: string; lastName: string; firstName: string; category: string };
const origin = "http://127.0.0.1:5180";

async function fixture(context: BrowserContext, role: "admin" | "agent" | "reader", rows: Row[]) {
  await context.addInitScript(role => {
    localStorage.setItem("contribution_auth", JSON.stringify({
      id: "restriction-" + role, username: role, name: role, role, taskSessionToken: "fixture",
      workspaceId: role !== "reader" ? "workspace_default" : "workspace_avantages"
    }));
    localStorage.setItem("contribution_last_activity", String(Date.now()));
  }, role);
  await context.route("**/*.supabase.co/**", async route => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    let data: unknown = [];
    if (path.endsWith("/app_users")) data = { role, is_suspended: false };
    if (path.endsWith("/rpc/read_restriction_snapshot")) {
      const revision = JSON.stringify(rows);
      data = req.postDataJSON().p_revision === revision ? { revision } : { revision, rows };
    }
    if (path.endsWith("/rpc/apply_restriction_change")) {
      const { p_kind, p_items } = req.postDataJSON();
      data = "ok";
      if (p_kind === "import") {
        expect(role).not.toBe("reader");
        for (const row of p_items as Row[]) if (!rows.some(r => r.nif === row.nif && r.category.toLowerCase() === row.category.toLowerCase())) rows.push(row);
      } else {
        expect(role).toBe("admin");
        const patches: { before: Row; after: Row | null }[] = p_items;
        const indexes = patches.map(({ before }) => rows.findIndex(row => (Object.keys(before) as (keyof Row)[]).every(k => before[k] === row[k])));
        if (indexes.includes(-1)) data = "conflict";
        else {
          for (const i of indexes.sort((a, b) => b - a)) rows.splice(i, 1);
          for (const { after } of patches) if (after) rows.push(after);
        }
      }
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
  await expect(page.getByRole("checkbox")).toHaveCount(0);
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
  await expect(page.getByText("Synchronisation en attente.")).toBeVisible();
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
  await contracts.getByLabel("Durée par défaut (mois)").selectOption("7");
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
  await page.reload();
  await expect(mapping).toHaveValue("ignore");
  await expect(dialog.getByLabel("Catégorie du lot")).toHaveValue("Vérification en cours");
  await dialog.getByRole("button", { name: "Importer 1 ligne" }).click();
  await expect.poll(() => rows).toEqual([
    { nif: "012-345-678-9", lastName: "Jean", firstName: "Lise", category: "Vérification en cours" }
  ]);
});

test("edits offline, changes categories across pages and confirms grouped deletion", async ({ page, context }) => {
  const rows = Array.from({ length: 51 }, (_, i) => ({
    nif: `012-345-${String(i).padStart(3, "0")}-1`, lastName: "Nom" + String(i).padStart(2, "0"), firstName: "Luc", category: "Initiale"
  }));
  await fixture(context, "admin", rows);
  await page.goto(origin + "/app/parametres/restrictions");
  await page.getByRole("cell", { name: "Nom00" }).waitFor();
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await page.reload();
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
  await context.setOffline(true);
  await page.getByLabel("Sélectionner 012-345-000-1 · Initiale").check();
  await page.getByRole("button", { name: "Modifier", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Nom", { exact: true }).fill("Nom00 corrigé");
  await dialog.getByLabel("NIF", { exact: true }).fill("9876543210");
  await dialog.getByRole("button", { name: "Enregistrer" }).click();
  await page.getByLabel("Sélectionner 987-654-321-0 · Initiale").check();
  await page.getByRole("button", { name: "Suivant" }).click();
  await page.getByLabel("Sélectionner 012-345-050-1 · Initiale").check();
  await expect(page.getByText("2 entrées sélectionnées")).toBeVisible();
  await page.getByRole("button", { name: "Changer de catégorie" }).click();
  await dialog.getByLabel("Catégorie", { exact: true }).fill("À vérifier");
  await dialog.getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.getByRole("cell", { name: "À vérifier", exact: true })).toBeVisible();
  await page.reload();
  await page.getByRole("searchbox", { name: "Rechercher dans la liste de restriction" }).fill("À vérifier");
  await expect(page.getByRole("cell", { name: "À vérifier", exact: true })).toHaveCount(2);
  expect(rows[0].lastName).toBe("Nom00");
  await context.setOffline(false);
  await expect.poll(() => rows.filter(row => row.category === "À vérifier").length, { timeout: 20_000 }).toBe(2);
  expect(rows.find(row => row.nif === "987-654-321-0")?.lastName).toBe("Nom00 corrigé");
  await page.getByLabel("Sélectionner tous les résultats").check();
  await page.getByRole("button", { name: "Supprimer", exact: true }).click();
  await dialog.getByRole("button", { name: "Annuler" }).click();
  expect(rows).toHaveLength(51);
  await page.getByRole("button", { name: "Supprimer", exact: true }).click();
  await context.setOffline(true);
  await dialog.getByRole("button", { name: "Supprimer", exact: true }).click();
  await expect(page.getByText("Aucun résultat.", { exact: true })).toBeVisible();
  expect(rows).toHaveLength(51);
  await context.setOffline(false);
  await expect.poll(() => rows.length, { timeout: 20_000 }).toBe(49);
  await expect(page.getByText("Aucun résultat.", { exact: true })).toBeVisible();
});

test("keeps the other category of a NIF and reports an offline edit conflict", async ({ page, context }) => {
  const base = { nif: "012-345-678-9", lastName: "Jean", firstName: "Lise", category: "A" };
  const rows = [base, { ...base, category: "B" }];
  await fixture(context, "admin", rows);
  await page.goto(origin + "/app/parametres/restrictions");
  await page.getByLabel("Sélectionner 012-345-678-9 · A").check();
  await page.getByRole("button", { name: "Changer de catégorie" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Catégorie", { exact: true }).fill("b");
  await expect(dialog.getByRole("alert")).toContainText("possède déjà cette catégorie");
  await expect(dialog.getByRole("button", { name: "Enregistrer" })).toBeDisabled();
  await context.setOffline(true);
  await dialog.getByLabel("Catégorie", { exact: true }).fill("C");
  await dialog.getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.getByRole("cell", { name: "C", exact: true })).toBeVisible();
  rows[0] = { ...base, lastName: "Ailleurs" };
  await context.setOffline(false);
  await expect(page.getByRole("alert").filter({ hasText: "Une action a été annulée" })).toBeVisible();
  await expect(page.getByRole("cell", { name: "Ailleurs" })).toBeVisible();
  await expect(page.getByRole("cell", { name: "B", exact: true })).toBeVisible();
  await expect(page.getByRole("cell", { name: "C", exact: true })).toHaveCount(0);
});
