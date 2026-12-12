import { expect, test } from "@playwright/test";
import { getFiscalYearForDate } from "../../src/lib/contractDateFilters";

const actor = { id: "filter-user", name: "Test", username: "test", role: "admin", workspaceId: "workspace_default", taskSessionToken: "fixture" };
const now = new Date();
const year = getFiscalYearForDate(now);
const url = "http://127.0.0.1:5179/app/contrats";

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.addInitScript(user => {
    localStorage.setItem("contribution_auth", JSON.stringify(user));
    localStorage.setItem("contribution_last_activity", String(Date.now()));
  }, actor);
});

test("keeps filtered pages, bulk selection, navigation and wider search consistent offline", async ({ page }) => {
  const contracts = Array.from({ length: 60 }, (_, index) => {
    const date = new Date(now.getTime() - index * 60_000).toISOString();
    return {
      id: "contract-" + index, workspaceId: actor.workspaceId, createdBy: actor.id,
      firstName: "Marie", lastName: "Exemple-" + index, gender: index % 2 ? "Homme" : "Femme",
      address: "Delmas", position: "Analyste", assignment: "Direction générale",
      status: index === 4 ? "signe" : "saisie", nif: String(1234567800 + index),
      annee_fiscale: year, durationMonths: index === 6 ? 12 : 6, salaryNumber: index === 0 ? 37000 : 35000.5,
      commentaire: index === 2 ? null : "Dossier à vérifier", createdAt: date, updatedAt: date
    };
  });
  await page.addInitScript(rows => {
    Object.defineProperty(navigator, "onLine", { get: () => false });
    localStorage.setItem("contribution_local_db", JSON.stringify({ contracts: rows }));
  }, contracts);
  await page.route("**/*.supabase.co/**", route => route.abort("internetdisconnected"));
  await page.goto(url);
  const count = page.getByRole("status", { name: "Nombre de contrats" });
  const panel = page.locator("#contract-advanced-filters");
  await expect(count).toHaveText("60");
  await page.getByRole("button", { name: /Filtres/ }).click();
  await expect(panel.getByLabel("Restrictions")).toBeDisabled();
  await panel.getByLabel("Sexe").selectOption("Femme");
  await expect(count).toHaveText("30");
  await panel.getByLabel("Commentaire").fill("a verifier");
  await expect(count).toHaveText("29");
  await panel.getByLabel("Salaire minimum").fill("35 000,50");
  await panel.getByLabel("Salaire maximum").fill("35,000.50");
  await expect(count).toHaveText("28");
  await panel.getByRole("button", { name: /Étape/ }).click();
  await page.getByRole("menu").getByRole("button", { name: /Saisie/ }).click();
  await panel.getByRole("button", { name: /Toutes les durées/ }).click();
  await page.getByRole("checkbox", { name: "6 mois", exact: true }).check();
  await page.keyboard.press("Escape");
  const invert = page.getByRole("button", { name: "Inverser les filtres" });
  await expect(count).toHaveText("26");
  await invert.click();
  await expect(count).toHaveText("34");
  await expect(invert).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("checkbox", { name: "Sélectionner cette page" }).check();
  await page.getByRole("button", { name: "Sélectionner 34", exact: true }).click();
  await expect(page.locator(".selection-actions-head")).toContainText("34 sélectionnés");
  await page.getByRole("button", { name: "Voir le contrat" }).last().click();
  await page.getByRole("button", { name: "Contrat suivant" }).click();
  await expect(page).toHaveURL(/contract-43$/);
  await page.goBack();
  await expect(invert).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".contracts-row")).toHaveCount(9);
  await expect(page.getByRole("checkbox", { name: /Sélectionner Marie Exemple-43/ })).toBeChecked();
  await invert.click();
  await expect(page.locator(".selection-actions-head")).toBeHidden();
  await expect(count).toHaveText("26");
  await page.getByRole("checkbox", { name: "Sélectionner cette page" }).check();
  await page.getByRole("button", { name: "Sélectionner 26", exact: true }).click();
  await expect(page.locator(".selection-actions-head")).toContainText("26 sélectionnés");
  await page.getByRole("button", { name: "Voir le contrat" }).last().click();
  await page.getByRole("button", { name: "Contrat suivant" }).click();
  await expect(page).toHaveURL(/contract-58$/);
  await page.goBack();
  await expect(page.locator(".contracts-row")).toHaveCount(1);
  await expect(page.getByRole("checkbox", { name: /Sélectionner Marie Exemple-58/ })).toBeChecked();
  await expect(panel.getByLabel("Commentaire")).toHaveValue("a verifier");
  await page.getByRole("searchbox", { name: /Rechercher par nom/ }).fill("Marie");
  await page.getByRole("button", { name: "Voir plus de résultats" }).click();
  await expect(count).toHaveText("60");
  await page.getByRole("button", { name: "Revenir aux résultats filtrés" }).click();
  await expect(count).toHaveText("26");
  await page.getByTitle("Retirer le filtre durée").click();
  await expect(count).toHaveText("27");
  await invert.click();
  await expect(count).toHaveText("33");
  await page.getByRole("button", { name: "Réinitialiser", exact: true }).click();
  await expect(invert).toBeDisabled();
  await expect(invert).toHaveAttribute("aria-pressed", "false");
  await expect(count).toHaveText("60");
  await expect(page.locator(".contracts-active-filters")).toHaveCount(0);
});

test("inverts the whole filter expression within the current scope and selected fiscal year", async ({ page }) => {
  const start = Number(year.slice(0, 4));
  const previousYear = (start - 1) + "-" + start;
  const contracts = ["Both", "Duration", "Gender", "Neither", "Colleague", "Current"].map((lastName, index) => ({
    id: "contract-" + index, workspaceId: actor.workspaceId, createdBy: index === 4 ? "other" : actor.id,
    firstName: "Test", lastName, gender: index === 0 || index === 2 ? "Femme" : "Homme",
    address: "Delmas", position: "Analyste", assignment: "Direction", status: "saisie", nif: String(1234567800 + index),
    annee_fiscale: index === 5 ? year : previousYear, durationMonths: index < 2 ? 6 : 12, salaryNumber: 35000,
    createdAt: new Date(now.getTime() - index * 60000).toISOString(), updatedAt: now.toISOString()
  }));
  await page.addInitScript(rows => {
    Object.defineProperty(navigator, "onLine", { get: () => false });
    localStorage.setItem("contribution_local_db", JSON.stringify({ contracts: rows }));
  }, contracts);
  await page.route("**/*.supabase.co/**", route => route.abort("internetdisconnected"));
  await page.goto(url);
  const names = page.locator(".contracts-row .contracts-name");
  const invert = page.getByRole("button", { name: "Inverser les filtres" });
  const panel = page.locator("#contract-advanced-filters");
  const fiscalYear = panel.getByLabel("Exercice fiscal");
  await expect(names).toHaveText(["Test Current"]);
  await page.getByRole("button", { name: /Filtres/ }).click();
  await expect(panel.getByText(/Exclure par|Valeurs à exclure/)).toHaveCount(0);
  await fiscalYear.selectOption(previousYear);
  await expect(names).toHaveCount(4);
  await expect(invert).toBeDisabled();
  await panel.getByRole("button", { name: /Toutes les durées/ }).click();
  await page.getByRole("checkbox", { name: "6 mois", exact: true }).check();
  await page.keyboard.press("Escape");
  await expect(names).toHaveText(["Test Both", "Test Duration"]);
  await invert.click();
  await expect(names).toHaveText(["Test Gender", "Test Neither"]);
  await panel.getByLabel("Sexe").selectOption("Femme");
  await expect(names).toHaveText(["Test Duration", "Test Gender", "Test Neither"]);
  await expect(fiscalYear).toHaveValue(previousYear);
  await page.reload();
  await expect(invert).toHaveAttribute("aria-pressed", "true");
  await expect(names).toHaveText(["Test Duration", "Test Gender", "Test Neither"]);
  await invert.click();
  await expect(names).toHaveText(["Test Both"]);
  await expect(panel.getByLabel("Sexe")).toHaveValue("Femme");
  await invert.click();
  await page.getByTitle("Retirer le filtre durée").click();
  await expect(names).toHaveText(["Test Duration", "Test Neither"]);
  await panel.getByLabel("Sexe").selectOption("");
  await expect(invert).toBeDisabled();
  await expect(invert).toHaveAttribute("aria-pressed", "false");
  await expect(names).toHaveCount(4);
  await page.getByRole("searchbox", { name: /Rechercher par nom/ }).fill("Neither");
  await expect(names).toHaveText(["Test Neither"]);
  await invert.click();
  await expect(names).toHaveText(["Test Both", "Test Duration", "Test Gender"]);
  await expect(page.getByRole("button", { name: "Voir plus de résultats" })).toBeHidden();
  await fiscalYear.selectOption(year);
  await expect(names).toHaveText(["Test Current"]);
});

test("filters alerts, restrictions and salary with a responsive panel", async ({ page }, testInfo) => {
  const rows = [0, 1, 2].map(index => ({
    id_contrat: "c" + index, created_by: actor.id, workspace_id: actor.workspaceId, nif: "123-456-789-" + index,
    titre: "Analyste", lieu_affectation: "Direction", salaire_en_chiffre: index === 1 ? 45000 : 30000,
    duree_contrat: 6, annee_fiscale: year, status: "saisie", created_at: now.toISOString(), updated_at: now.toISOString(),
    deleted_at: null, contract_tags: [], identification: { nom: "Exemple", prenom: "Jeanne " + index, sexe: "Femme", adresse: "Delmas" },
    identifier_alerts: index === 1 ? ["ninu_invalid"] : [],
    document_alerts: index === 2 ? [{ document: "CV", status: "missing" }] : []
  }));
  const categories = ["Transfert", "Nomination en cours"].map(category =>
    ({ category, nif: rows[1].nif, lastName: "Exemple", firstName: "Jeanne 1" }));
  await page.route("**/*.supabase.co/**", async route => {
    const request = route.request();
    const url = new URL(request.url());
    let body: unknown = [];
    if (url.pathname.endsWith("/app_users")) body = url.searchParams.has("id") ? { role: "admin" } : [];
    if (url.pathname.endsWith("/contrat") && !url.searchParams.get("deleted_at")?.startsWith("not")) body = rows;
    if (url.pathname.endsWith("/rpc/read_restriction_snapshot")) body = { revision: "1", rows: categories };
    if (url.pathname.endsWith("/rpc/read_salary_grid")) body = [{ id: "analyst", masculine: "Analyste", feminine: "Analyste",
      category: "Test", active: true, aliases: [], salaries: [30000], jobType: "Technique" }];
    const count = Array.isArray(body) ? body.length : 1;
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body),
      headers: { "content-range": "0-" + Math.max(count - 1, 0) + "/" + count } });
  });
  await page.goto(url);
  const count = page.getByRole("status", { name: "Nombre de contrats" });
  await expect(count).toHaveText("3");
  await page.getByRole("button", { name: /Filtres/ }).click();
  const panel = page.locator("#contract-advanced-filters");
  await panel.getByLabel("Alertes").selectOption("without");
  await expect(count).toHaveText("1");
  await panel.getByLabel("Alertes").selectOption("with");
  await expect(count).toHaveText("2");
  await panel.getByLabel("Restrictions").selectOption("without");
  await expect(page.locator(".contracts-name")).toHaveText("Jeanne 2 Exemple");
  await panel.getByLabel("Restrictions").selectOption("with");
  await expect(page.locator(".contracts-name")).toHaveText("Jeanne 1 Exemple");
  for (const [trigger, option] of [[/Toutes les pièces/, "Carte d’identification nationale"],
    [/Tous les motifs/, "NINU invalide"], [/Toutes les catégories/, "Nomination en cours"]] as const) {
    await panel.getByRole("button", { name: trigger }).click();
    await page.getByRole("checkbox", { name: option, exact: true }).check();
    await page.keyboard.press("Escape");
  }
  await expect(count).toHaveText("1");
  const salary = panel.getByLabel("Salaire (HTG)");
  await salary.selectOption("outside");
  await expect(count).toHaveText("1");
  await salary.selectOption("exact");
  await panel.getByLabel("Salaire exact").fill("30000");
  await expect(count).toHaveText("0");
  await salary.selectOption("range");
  await expect(count).toHaveText("1");
  const invert = page.getByRole("button", { name: "Inverser les filtres" });
  await invert.click();
  await expect(count).toHaveText("2");
  await panel.getByLabel("Salaire minimum").fill("40000");
  await panel.getByLabel("Salaire maximum").fill("30000");
  await expect(count).toHaveText("0");
  await panel.getByLabel("Salaire maximum").clear();
  await expect(count).toHaveText("2");
  await page.getByRole("button", { name: "Mes contrats", exact: true }).click();
  await page.getByRole("menuitemradio", { name: "Tous les contrats" }).click();
  await expect(invert).toHaveAttribute("aria-pressed", "true");
  for (const width of [1600, 1440, 1366, 1280, 1024, 960, 768, 640, 390, 375, 320]) {
    await page.setViewportSize({ width, height: width < 500 ? 844 : 1000 });
    await expect.poll(() => panel.evaluate(node => {
      const rect = node.getBoundingClientRect();
      return rect.left >= 0 && rect.right <= innerWidth + 1 && node.scrollWidth <= node.clientWidth + 1 &&
        [...node.querySelectorAll("input, select, button")].every(control => {
          const box = control.getBoundingClientRect();
          return box.left >= rect.left - 1 && box.right <= rect.right + 1;
        });
    })).toBe(true);
    const toolbar = page.locator(".contracts-controls-row");
    await expect.poll(() => toolbar.evaluate(row => row.scrollWidth - row.clientWidth),
      { message: "Débordement de la barre à " + width + " px" }).toBeLessThanOrEqual(1);
    await expect(invert).toBeVisible();
    await toolbar.scrollIntoViewIfNeeded();
    await page.locator(".contracts-filter-toolbar").screenshot({ path: testInfo.outputPath("filters-" + width + ".png") });
    const category = panel.getByRole("button", { name: /Nomination en cours/ });
    await category.scrollIntoViewIfNeeded();
    await category.click();
    await expect(page.getByRole("checkbox", { name: "Nomination en cours" })).toBeInViewport();
    await page.keyboard.press("Escape");
  }
});
