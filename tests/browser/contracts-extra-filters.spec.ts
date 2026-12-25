import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { getFiscalYearForDate } from "../../src/lib/contractDateFilters";
import { DEPARTMENTS } from "../../src/lib/institutions";

const actor = { id: "filter-user", name: "Test", username: "test", role: "admin", workspaceId: "workspace_default", taskSessionToken: "fixture" };
const now = new Date();
const year = getFiscalYearForDate(now);
const url = "http://127.0.0.1:5179/app/contrats";

function compactFilters(page: Page) {
  const panel = page.locator("#contract-advanced-filters");
  const toggle = page.locator('[aria-controls="contract-advanced-filters"]');
  const menu = page.locator(".contract-filter-popover");
  const shortcut = (name: string) => panel.locator(".contracts-filter-shortcuts").getByRole("button", { name, exact: true });
  const option = (name: string) => menu.getByRole("button", { name, exact: true });
  return { panel, toggle, menu, shortcut, option };
}

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.addInitScript(user => {
    localStorage.setItem("contribution_auth", JSON.stringify(user));
    localStorage.setItem("contribution_last_activity", String(Date.now()));
  }, actor);
});

for (const width of [1280, 320]) {
  test.describe(`Grilles des filtres à ${width} px`, () => {
    test.use({ viewport: { width, height: 800 }, hasTouch: width === 320 });
    test("présente les étapes et les départements sur deux colonnes", async ({ page }, testInfo) => {
      await page.addInitScript(({ departments, actor, year }) => {
        Object.defineProperty(navigator, "onLine", { get: () => false });
        const institutions = departments.map((department, order) => ({
          id: String(order), label: "Hôpital " + department, department, order, addressKeywords: []
        }));
        localStorage.setItem("contribution_suggestions_db:workspace_default:institutions", JSON.stringify([
          ...institutions, { id: "central", label: "Direction générale", institutionType: "Bureau Central", order: 10, addressKeywords: [] }
        ]));
        const contracts = ["Direction générale", "Hôpital Centre", "Hôpital Artibonite"].map((assignment, i) => ({
          id: "c" + i, workspaceId: actor.workspaceId, createdBy: actor.id, firstName: "Marie", lastName: "Jean",
          gender: "Femme", nif: String(1234567800 + i), position: "Analyste", assignment, address: "Delmas",
          annee_fiscale: year, status: ["imprime", "signe", "saisie"][i], durationMonths: 6, salaryNumber: 35000,
          createdAt: new Date().toISOString(), updatedAt: new Date().toISOString()
        }));
        localStorage.setItem("contribution_local_db", JSON.stringify({ contracts }));
      }, { departments: DEPARTMENTS, actor, year });
      await page.route("**/*.supabase.co/**", route => route.abort("internetdisconnected"));
      await page.goto(url);
      const { toggle, shortcut, menu, option } = compactFilters(page);
      const grid = menu.locator(".multi-select-grid");
      const checkGrid = async (name: string) => {
        await expect(menu).toBeInViewport({ ratio: 1 });
        await expect(grid).toHaveCSS("grid-template-columns", /^[\d.]+px [\d.]+px$/);
        expect(await grid.evaluate(el => el.scrollWidth <= el.clientWidth &&
          [...el.children].every(cell => cell.scrollWidth <= cell.clientWidth))).toBe(true);
        await menu.screenshot({ path: testInfo.outputPath(name + ".png") });
      };
      await toggle.click();
      await shortcut("Étape").click();
      const count = page.getByRole("status", { name: "Nombre de contrats" });
      await expect(option("Toutes les étapes")).toHaveAttribute("aria-pressed", "true");
      await checkGrid("etapes");
      await option("Imprimé").click();
      await expect(count).toHaveText("1");
      if (width === 320) await option("Signé").tap();
      else await option("Signé").click();
      await expect(count).toHaveText("2");
      await expect(option("Toutes les étapes")).toHaveAttribute("aria-pressed", "false");
      await checkGrid("etapes-selection");
      await page.reload();
      await expect(count).toHaveText("2");
      await shortcut("Étape").click();
      await expect(option("Imprimé")).toHaveAttribute("aria-pressed", "true");
      await expect(option("Signé")).toHaveAttribute("aria-pressed", "true");
      await option("Toutes les étapes").click();
      await expect(count).toHaveText("3");
      await shortcut("Affectation").click();
      await option("Département").click();
      const choices = grid.getByRole("checkbox");
      await expect(choices).toHaveCount(DEPARTMENTS.length + 1);
      await expect(choices.first()).toHaveAccessibleName("Bureau Central");
      await expect(choices.nth(1)).toHaveAccessibleName("Artibonite");
      await expect(choices.nth(2)).toHaveAccessibleName("Centre");
      expect(await grid.evaluate(el => el.children[0].clientWidth > 2 * el.children[1].clientWidth)).toBe(true);
      if (width === 320) {
        await choices.first().tap();
        await expect(count).toHaveText("1");
        await choices.nth(2).tap();
      } else {
        await choices.first().check();
        await expect(count).toHaveText("1");
        await choices.first().press("ArrowDown");
        await expect(choices.nth(1)).toBeFocused();
        await page.keyboard.press("ArrowRight");
        await expect(choices.nth(2)).toBeFocused();
        await page.keyboard.press("Space");
      }
      await expect(choices.first()).toBeChecked();
      await expect(choices.nth(2)).toBeChecked();
      await expect(count).toHaveText("2");
      await checkGrid("departements");
      await menu.getByRole("searchbox").fill("nord");
      await expect(choices).toHaveCount(3);
      expect(await grid.evaluate(el => el.children[0].clientWidth === el.children[1].clientWidth)).toBe(true);
    });
  });
}

for (const mobile of [false, true]) {
  test.describe(mobile ? "Raccourcis tactiles" : "Raccourcis à la souris", () => {
    test.use({ viewport: { width: mobile ? 390 : 1280, height: 800 }, hasTouch: mobile });
    test("revient en haut depuis les Post-it, dossiers et lots des cartes, même en réappliquant le filtre", async ({ page }) => {
      const { workspaceId } = actor;
      const createdAt = now.toISOString();
      const tag = { id: "urgent", name: "Urgent", color: "#475569", workspaceId, createdAt, updatedAt: createdAt };
      const contracts = Array.from({ length: 45 }, (_, i) => ({
        id: String(i), workspaceId, createdBy: actor.id, firstName: "Marie", lastName: "Jean " + i,
        nif: String(1234567800 + i), status: "saisie", durationMonths: 6, salaryNumber: 35000,
        annee_fiscale: year, createdAt: new Date(+now - i * 60_000).toISOString(), updatedAt: createdAt,
        dossierId: i < 40 ? "bureau" : null, tags: i < 42 ? [tag] : []
      }));
      const db = {
        contracts, tags: [tag],
        contractTags: contracts.slice(0, 42).map(c => ({ contractId: c.id, tagId: tag.id, createdAt })),
        dossiers: [{ id: "bureau", name: "Bureau", workspaceId, createdBy: actor.id, createdAt, status: "active" }],
        contractLists: [{ id: "lot-1", workspaceId, createdAt, durationMonths: 6, history: [], version: 1,
          members: contracts.slice(0, 38) }]
      };
      await page.addInitScript(db => {
        Object.defineProperty(navigator, "onLine", { get: () => false });
        localStorage.setItem("contribution_local_db", JSON.stringify(db));
      }, db);
      await page.route("**/*.supabase.co/**", route => route.abort("internetdisconnected"));
      await page.goto(url);
      const main = page.locator(".main");
      const scrollTop = () => main.evaluate(el => el.scrollTop);
      const rows = page.locator(".contracts-row");
      const count = page.getByRole("status", { name: "Nombre de contrats" });
      await expect(count).toHaveText("45");
      async function filter(name: RegExp, expected: string) {
        const card = rows.nth(11);
        const toggle = card.locator(".mobile-contract-toggle");
        if (mobile && await toggle.getAttribute("aria-expanded") !== "true") await toggle.tap();
        const button = card.getByRole("button", { name });
        await button.scrollIntoViewIfNeeded();
        await expect.poll(scrollTop).toBeGreaterThan(300);
        if (mobile) await button.tap();
        else await button.click();
        await expect(count).toHaveText(expected);
        await expect.poll(scrollTop).toBe(0);
      }
      await filter(/Filtrer par Post-it Urgent/, "42");
      if (!mobile) {
        await page.getByRole("checkbox", { name: "Sélectionner cette page" }).check();
        await main.evaluate(el => { el.scrollTop = 700; });
        await page.locator(".selection-counter-toggle").click();
        await expect(count).toHaveText("25");
      }
      await filter(/Filtrer par Post-it Urgent/, "42");
      await filter(/Filtrer par dossier/, "40");
      await filter(/Filtrer par lot/, "38");
      await filter(/Filtrer par lot/, "38");
      await filter(/Filtrer par dossier/, "38");
      if (!mobile) await expect(page.locator(".contracts-row input:checked")).toHaveCount(25);
    });
  });
}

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
  const { toggle, menu, shortcut, option } = compactFilters(page);
  await expect(count).toHaveText("60");
  await toggle.click();
  await expect(shortcut("Restrictions")).toBeDisabled();
  await shortcut("Contrat").click();
  await option("Sexe").click();
  await option("Femme").click();
  await expect(count).toHaveText("30");
  const commentButton = shortcut("Commentaire");
  const comment = menu.getByRole("searchbox", { name: "Commentaire" });
  const contractButton = shortcut("Contrat");
  await expect(comment).toHaveCount(0);
  await expect(menu.getByLabel("Salaire minimum")).toHaveCount(0);
  await commentButton.click();
  await expect(comment).toBeFocused();
  await comment.fill("a verifier");
  await expect(count).toHaveText("29");
  await comment.press("Escape");
  await expect(commentButton).toBeFocused();
  await expect(comment).toHaveCount(0);
  await expect(count).toHaveText("29");
  await commentButton.click();
  await expect(comment).toHaveValue("a verifier");
  await contractButton.click();
  await option("Salaire").click();
  await expect(comment).toBeHidden();
  await menu.getByRole("slider", { name: "Palier maximum" }).press("ArrowLeft");
  await expect(menu.getByLabel("Salaire maximum")).toHaveValue("37000");
  await menu.getByLabel("Salaire minimum").fill("35 000,50");
  await menu.getByLabel("Salaire maximum").fill("35,000.50");
  await expect(count).toHaveText("28");
  await contractButton.click();
  await expect(menu.getByLabel("Salaire minimum")).toHaveCount(0);
  await expect(count).toHaveText("28");
  await contractButton.click();
  await option("Salaire").click();
  await expect(menu.getByLabel("Salaire minimum")).toHaveValue("35 000,50");
  await shortcut("Étape").click();
  await menu.getByRole("button", { name: /Saisie/ }).click();
  await expect(menu).toBeVisible();
  await shortcut("Contrat").click();
  await option("Durée").click();
  await menu.getByRole("checkbox", { name: "6 mois", exact: true }).check();
  await page.keyboard.press("Escape");
  const invert = page.getByRole("button", { name: "Inverser les filtres" });
  await expect(count).toHaveText("26");
  await invert.click();
  await expect(count).toHaveText("34");
  await expect(invert).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("checkbox", { name: "Sélectionner cette page" }).check();
  await page.getByRole("button", { name: "Sélectionner 34", exact: true }).click();
  await expect(page.locator(".selection-actions-head")).toContainText("34 sélectionnés");
  await page.getByRole("button", { name: "Actions autorisées" }).last().click();
  await page.getByRole("menuitem", { name: "Voir le contrat" }).click();
  await page.getByRole("button", { name: "Contrat suivant" }).click();
  await expect(page).toHaveURL(/contract-43$/);
  await page.goBack();
  await expect(invert).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".contracts-row")).toHaveCount(9);
  await expect(page.getByRole("checkbox", { name: /Sélectionner Marie Exemple-43/ })).toBeChecked();
  await invert.click();
  await expect(count).toHaveText("26");
  await expect(page.locator(".selection-actions-head")).toContainText("34 sélectionnés");
  await expect(page.locator(".selection-outside-count")).toHaveText("34 hors filtre");
  await expect(page.locator(".contracts-row input:checked")).toHaveCount(0);
  await page.getByRole("checkbox", { name: "Sélectionner cette page" }).check();
  await expect(page.locator(".selection-actions-head")).toContainText("59 sélectionnés");
  await page.getByRole("button", { name: "Sélectionner 26", exact: true }).click();
  await expect(page.locator(".selection-actions-head")).toContainText("60 sélectionnés");
  await expect(page.getByRole("button", { name: "Sélectionner 26", exact: true })).toBeHidden();
  await page.getByRole("button", { name: "Actions autorisées" }).last().click();
  await page.getByRole("menuitem", { name: "Voir le contrat" }).click();
  await page.getByRole("button", { name: "Contrat suivant" }).click();
  await expect(page).toHaveURL(/contract-58$/);
  await page.goBack();
  await expect(page.locator(".contracts-row")).toHaveCount(1);
  await expect(page.getByRole("checkbox", { name: /Sélectionner Marie Exemple-58/ })).toBeChecked();
  await expect(menu).toBeHidden();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await toggle.click();
  await expect(contractButton).toHaveAttribute("aria-expanded", "false");
  await contractButton.click();
  await option("Salaire").click();
  await expect(menu.getByLabel("Salaire minimum")).toHaveValue("35 000,50");
  await expect(menu.getByLabel("Salaire maximum")).toHaveValue("35,000.50");
  await commentButton.click();
  await expect(comment).toHaveValue("a verifier");
  await expect(menu.getByLabel("Salaire minimum")).toBeHidden();
  await expect(count).toHaveText("26");
  await page.getByRole("searchbox", { name: /Rechercher par nom/ }).fill("Marie");
  await page.getByRole("button", { name: "Voir plus de résultats" }).click();
  await expect(count).toHaveText("60");
  await page.getByRole("button", { name: "Revenir aux résultats filtrés" }).click();
  await expect(count).toHaveText("26");
  await toggle.click();
  await page.getByTitle("Retirer le filtre durée").click();
  await expect(count).toHaveText("27");
  await invert.click();
  await expect(count).toHaveText("33");
  await page.getByRole("button", { name: "Réinitialiser", exact: true }).click();
  await expect(invert).toHaveCount(0);
  await expect(count).toHaveText("60");
  await expect(page.locator(".contracts-active-filters")).toHaveCount(0);
  await expect(page.locator(".selection-actions-head")).toContainText("60 sélectionnés");
  await expect(page.getByRole("checkbox", { name: "Sélectionner cette page" })).toBeChecked();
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
  const { panel, toggle, menu, shortcut, option } = compactFilters(page);
  const fiscalYear = page.getByRole("combobox", { name: "Exercice fiscal" });
  await expect(names).toHaveText(["Test Current"]);
  const scope = page.getByRole("group", { name: "Vue des contrats" }).getByRole("button");
  await expect(scope).not.toContainText(year);
  await expect(invert).toHaveCount(0);
  await toggle.click();
  await expect(panel.getByText(/Exclure par|Valeurs à exclure/)).toHaveCount(0);
  await scope.click();
  await expect(fiscalYear).toHaveValue(year);
  await fiscalYear.selectOption(previousYear);
  await expect(names).toHaveCount(4);
  await expect(invert).toHaveCount(0);
  await shortcut("Contrat").click();
  await option("Durée").click();
  await menu.getByRole("checkbox", { name: "6 mois", exact: true }).check();
  await page.keyboard.press("Escape");
  await expect(names).toHaveText(["Test Both", "Test Duration"]);
  await invert.click();
  await expect(names).toHaveText(["Test Gender", "Test Neither"]);
  await shortcut("Contrat").click();
  await option("Sexe").click();
  await option("Femme").click();
  await expect(names).toHaveText(["Test Duration", "Test Gender", "Test Neither"]);
  await expect(scope).not.toContainText(previousYear);
  await scope.click();
  await expect(fiscalYear).toHaveValue(previousYear);
  await page.reload();
  await expect(invert).toHaveAttribute("aria-pressed", "true");
  await expect(names).toHaveText(["Test Duration", "Test Gender", "Test Neither"]);
  await invert.click();
  await expect(names).toHaveText(["Test Both"]);
  await shortcut("Contrat").click();
  await option("Sexe").click();
  await expect(option("Femme")).toHaveAttribute("aria-pressed", "true");
  await invert.click();
  await shortcut("Contrat").click();
  await option("Durée").click();
  await option("Effacer ce filtre").click();
  await expect(names).toHaveText(["Test Duration", "Test Neither"]);
  await option("Retour").click();
  await option("Sexe").click();
  await option("Tous").click();
  await expect(invert).toHaveCount(0);
  await expect(names).toHaveCount(4);
  await page.getByRole("searchbox", { name: /Rechercher par nom/ }).fill("Neither");
  await expect(names).toHaveText(["Test Neither"]);
  await invert.click();
  await expect(names).toHaveText(["Test Both", "Test Duration", "Test Gender"]);
  await expect(page.getByRole("button", { name: "Voir plus de résultats" })).toBeHidden();
  await scope.click();
  await fiscalYear.selectOption(year);
  await expect(names).toHaveText(["Test Current"]);
});

test("regroupe les fonctions et filtre par type de personnel sur toutes les pages", async ({ page }, testInfo) => {
  const grid = JSON.parse(readFileSync(new URL("../../src/features/salary-grid/salaryGridSeed.json", import.meta.url), "utf8"));
  const titles = ["Agent d'entretien I", "Agente d’entretien II", "Ménagère 1", "Agent d’entretien"];
  const positions = [...Array.from({ length: 26 }, (_, i) => titles[i % titles.length]), "Messagère II",
    "Professionnel Senior I", "Professionnelle Senior 2", "Professionnel Junior 1"];
  const contracts = positions.map((position, i) => ({
    id: "c" + i, workspaceId: actor.workspaceId, createdBy: actor.id, firstName: "Test", lastName: "Nom" + i,
    gender: i % 2 ? "Femme" : "Homme", nif: String(1234567800 + i), position, assignment: "Direction",
    annee_fiscale: year, status: "saisie", durationMonths: 6, salaryNumber: 35000, address: "Delmas",
    createdAt: new Date(+now - i * 60000).toISOString(), updatedAt: now.toISOString()
  }));
  await page.addInitScript(({ contracts, grid }) => {
    Object.defineProperty(navigator, "onLine", { get: () => false });
    localStorage.setItem("contribution_local_db", JSON.stringify({ contracts }));
    localStorage.setItem("contribution_salary_grid_v1:remote", JSON.stringify(grid));
  }, { contracts, grid });
  await page.route("**/*.supabase.co/**", route => route.abort("internetdisconnected"));
  await page.goto(url);
  const { toggle, menu, shortcut, option } = compactFilters(page);
  const count = page.getByRole("status", { name: "Nombre de contrats" });
  const names = page.locator(".contracts-row .contracts-name");
  const choice = (name: string) => menu.getByRole("checkbox", { name, exact: true });
  await expect(count).toHaveText("30");
  await toggle.click();
  await shortcut("Affectation").click();
  await expect(option("Type de personnel")).toHaveCount(0);
  await option("Fonction").click();
  await option("Type de personnel").click();
  await choice("Personnel de soutien").check();
  await expect(count).toHaveText("27");
  await option("Fonctions").click();
  const search = menu.getByRole("searchbox", { name: "Rechercher dans Fonction" });
  await search.fill("entretien");
  await expect(menu.getByRole("checkbox")).toHaveCount(1);
  await choice("Agent d’entretien").check();
  await expect(count).toHaveText("26");
  await search.fill("professionnelle senior");
  await expect(menu.getByRole("checkbox")).toHaveCount(1);
  await choice("Professionnel Senior").check();
  await expect(count).toHaveText("26");
  await option("Type de personnel").click();
  await choice("Personnel professionnel diplômé ou certifié").check();
  await expect(count).toHaveText("28");
  await expect(page.locator(".contract-filter-count")).toHaveText("2");
  await page.screenshot({ path: testInfo.outputPath("personnel-desktop.png") });
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Suivant", exact: true }).click();
  await expect(names).toHaveText(["Test Nom25", "Test Nom27", "Test Nom28"]);
  await page.reload();
  await expect(names).toHaveText(["Test Nom25", "Test Nom27", "Test Nom28"]);
  await page.getByRole("button", { name: "Inverser les filtres" }).click();
  await expect(names).toHaveText(["Test Nom26", "Test Nom29"]);
  await page.setViewportSize({ width: 320, height: 700 });
  await shortcut("Affectation").click();
  await option("Fonction").click();
  await expect(choice("Agent d’entretien")).toBeChecked();
  await option("Type de personnel").click();
  await expect(choice("Personnel de soutien")).toBeChecked();
  await expect(menu).toBeInViewport({ ratio: 1 });
  await expect(menu.evaluate(el => el.scrollWidth - el.clientWidth)).resolves.toBeLessThanOrEqual(1);
  await page.screenshot({ path: testInfo.outputPath("personnel-mobile.png") });
  await option("Effacer ce filtre").click();
  await expect(count).toHaveText("30");
  await expect(shortcut("Affectation")).not.toHaveClass(/active/);
});

test("filters folders before pagination and restores the selected paths on return", async ({ page }, testInfo) => {
  const dossiers = [
    { id: "parent", name: "Campagne", parentId: null },
    { id: "child", name: "Santé", parentId: "parent" }
  ].map(folder => ({
    ...folder, workspaceId: actor.workspaceId, createdBy: actor.id, status: "active", priority: "normal",
    createdAt: now.toISOString(), updatedAt: now.toISOString()
  }));
  const contracts = Array.from({ length: 26 }, (_, index) => {
    const date = new Date(now.getTime() - index * 60_000).toISOString();
    return {
      id: "contract-" + index, workspaceId: actor.workspaceId, createdBy: actor.id,
      dossierId: index === 0 ? "parent" : index === 25 ? "child" : null,
      firstName: "Marie", lastName: "Exemple-" + index, gender: "Femme", address: "Delmas",
      position: "Analyste", assignment: "Direction", status: "saisie", nif: String(1234567800 + index),
      annee_fiscale: year, durationMonths: 6, salaryNumber: 35000, createdAt: date, updatedAt: date
    };
  });
  await page.addInitScript(db => {
    Object.defineProperty(navigator, "onLine", { get: () => false });
    localStorage.setItem("contribution_local_db", JSON.stringify(db));
  }, { contracts, dossiers });
  await page.route("**/*.supabase.co/**", route => route.abort("internetdisconnected"));
  await page.goto(url);

  const count = page.getByRole("status", { name: "Nombre de contrats" });
  const names = page.locator(".contracts-row .contracts-name");
  const invert = page.getByRole("button", { name: "Inverser les filtres" });
  const { toggle, shortcut, option, menu } = compactFilters(page);
  const folders = shortcut("Dossiers");
  const parent = menu.getByRole("checkbox", { name: "Campagne", exact: true });
  const child = menu.getByRole("checkbox", { name: "Campagne / Santé", exact: true });
  await expect(count).toHaveText("26");
  await expect(names).toHaveCount(25);
  await expect(names.filter({ hasText: "Exemple-25" })).toHaveCount(0);
  await toggle.click();
  await expect(shortcut("Fichiers")).toHaveCount(0);
  await folders.click();
  await expect(menu).toHaveAccessibleName("Dossiers");
  await expect(option("Tous")).toHaveAttribute("aria-pressed", "true");
  await expect(parent).toBeVisible();
  await menu.getByRole("searchbox", { name: "Rechercher dans Dossiers" }).fill("sante");
  await expect(parent).toBeHidden();
  await child.check();
  await expect(option("Avec")).toHaveAttribute("aria-pressed", "true");
  await expect(names).toHaveText(["Marie Exemple-25"]);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Actions autorisées" }).click();
  await page.getByRole("menuitem", { name: "Voir le contrat" }).click();
  await expect(page).toHaveURL(/contract-25$/);
  await page.goBack();
  await expect(names).toHaveText(["Marie Exemple-25"]);
  await folders.click();
  await expect(child).toBeChecked();
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    await expect(menu).toBeInViewport({ ratio: 1 });
    await expect(child).toBeInViewport();
    await page.screenshot({ path: testInfo.outputPath("folders-" + width + ".png") });
  }
  await parent.check();
  await expect(names).toHaveText(["Marie Exemple-0", "Marie Exemple-25"]);
  await parent.uncheck();
  await expect(names).toHaveText(["Marie Exemple-25"]);
  await child.uncheck();
  await expect(option("Tous")).toHaveAttribute("aria-pressed", "true");
  await expect(count).toHaveText("26");
  await option("Avec").click();
  await expect(names).toHaveText(["Marie Exemple-0", "Marie Exemple-25"]);
  await option("Sans").click();
  await expect(count).toHaveText("24");
  await invert.click();
  await expect(names).toHaveText(["Marie Exemple-0", "Marie Exemple-25"]);
  await folders.click();
  await option("Tous").click();
  await expect(count).toHaveText("26");
  await expect(invert).toHaveCount(0);
});

test("filtre les anomalies des cartes avant pagination et les combine avec plusieurs Post-it", async ({ page }, testInfo) => {
  const workspaceId = actor.workspaceId;
  const tags = ["Urgent", "Archives"].map(name => ({
    id: name, workspaceId, name, color: "#475569", createdAt: now.toISOString(), updatedAt: now.toISOString()
  }));
  const contracts = Array.from({ length: 27 }, (_, index) => ({
    id: "contract-" + index, workspaceId, createdBy: actor.id, firstName: "Marie", lastName: "Test" + index,
    gender: "Femme", nif: String(1234567800 + index), status: "saisie", durationMonths: 6, annee_fiscale: year,
    createdAt: new Date(+now - index * 60000).toISOString(), updatedAt: now.toISOString(),
    position: index === 0 ? "Medecin" : "Médecin",
    assignment: [2, 26].includes(index) ? "Hopital Sainte-Marie" : "Hôpital Sainte-Marie",
    salaryNumber: [2, 25].includes(index) ? 38000 : 35000,
    tags: index === 0 ? tags : index === 25 ? [tags[0]] : index === 26 ? [tags[1]] : []
  }));
  await page.addInitScript(db => {
    Object.defineProperty(navigator, "onLine", { get: () => false });
    localStorage.setItem("contribution_local_db", JSON.stringify(db));
    localStorage.setItem("contribution_salary_grid_v1:remote", JSON.stringify([{
      id: "medecin", masculine: "Médecin", feminine: "Médecin", category: "Soins",
      active: true, jobType: "Universitaire", aliases: [], salaries: [35000]
    }]));
  }, { contracts, tags });
  await page.route("**/*.supabase.co/**", route => route.abort("internetdisconnected"));
  await page.goto(url);
  const names = page.locator(".contracts-row .contracts-name");
  const { toggle, menu, shortcut, option } = compactFilters(page);
  await expect(names).toHaveCount(25);
  await toggle.click();
  await shortcut("Anomalies").click();
  const count = page.getByRole("status", { name: "Nombre de contrats" });
  await expect(option("Toutes")).toHaveAttribute("aria-pressed", "true");
  await option("Sans").click();
  await expect(count).toHaveText("23");
  await expect(names.filter({ hasText: /^Marie Test(0|2|25|26)$/ })).toHaveCount(0);
  await option("Toutes").click();
  await expect(count).toHaveText("27");
  await option("Avec").click();
  await expect(names).toHaveText(["Marie Test0", "Marie Test2", "Marie Test25", "Marie Test26"]);
  await expect(page.locator(".contracts-row:has(.contract-spelling-error)")).toHaveCount(3);
  await page.screenshot({ path: testInfo.outputPath("anomalies.png") });
  await option("Salaires hors grille").click();
  await expect(names).toHaveText(["Marie Test2", "Marie Test25"]);
  for (const amount of await page.locator(".contract-card-pay strong").all()) {
    await expect(amount).toHaveCSS("color", "rgb(220, 38, 38)");
  }
  await option("Fautes d’orthographe").click();
  await expect(names).toHaveText(["Marie Test0", "Marie Test2", "Marie Test26"]);
  await page.getByRole("button", { name: "Post-it", exact: true }).click();
  const postIts = page.getByRole("menu", { name: "Filtrer par Post-it" });
  await postIts.getByRole("button", { name: "Urgent" }).click();
  await postIts.getByRole("button", { name: "Archives" }).click();
  await expect(names).toHaveText(["Marie Test0", "Marie Test26"]);
  await page.keyboard.press("Escape");
  await page.setViewportSize({ width: 360, height: 800 });
  await shortcut("Anomalies").click();
  await expect(option("Fautes d’orthographe")).toHaveAttribute("aria-pressed", "true");
  await expect(menu).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: testInfo.outputPath("anomalies-mobile.png") });
  await option("Sans").click();
  await expect(count).toHaveText("0");
  await option("Avec").click();
  await expect(names).toHaveText(["Marie Test0", "Marie Test25", "Marie Test26"]);
  await option("Salaires hors grille").click();
  await expect(names).toHaveText(["Marie Test25"]);
  await expect(page.locator(".mobile-contract .outside-grid")).toHaveCount(1);
  await toggle.click();
  await page.getByTitle("Retirer le filtre · Salaires hors grille").click();
  await expect(names).toHaveCount(3);
  await toggle.click();
  await page.getByRole("button", { name: "Réinitialiser", exact: true }).click();
  await expect(names).toHaveCount(25);
});

test("regroupe les lots par aimant et filtre les contrats avec ou sans lot avant pagination", async ({ page }, testInfo) => {
  const workspaceId = actor.workspaceId;
  const contracts = Array.from({ length: 29 }, (_, index) => ({
    id: "contract-" + index, workspaceId, createdBy: actor.id, firstName: "Marie", lastName: "Test" + index,
    gender: index === 27 ? "Homme" : "Femme", nif: String(1234567800 + index), status: "saisie",
    durationMonths: 6, annee_fiscale: year, position: "Analyste", assignment: "Direction", salaryNumber: 35000,
    createdAt: new Date(+now - index * 60000).toISOString(), updatedAt: now.toISOString()
  }));
  const contractLists = ["A", "B", "C", "D"].map((id, i) => ({
    id, workspaceId, visaNumber: "Visa " + id, durationMonths: 6, createdAt: now.toISOString(),
    sealedAt: i === 0 ? now.toISOString() : null, version: 1, history: [],
    members: i === 3 ? [] : [contracts[26 + i]]
  }));
  await page.addInitScript(({ db, key }) => {
    Object.defineProperty(navigator, "onLine", { get: () => false });
    localStorage.setItem("contribution_local_db", JSON.stringify(db));
    localStorage.setItem("lot-order:" + key, JSON.stringify(["B", "A", "C", "D"]));
    localStorage.setItem("lot-magnets:" + key, JSON.stringify([
      { id: "sante", name: "Santé Nord", color: "#087e73", ids: ["B", "A"] },
      { id: "second", name: "", color: "#4655be", ids: ["D"] }
    ]));
  }, { db: { contracts, contractLists, cachedListWorkspaces: [workspaceId] }, key: JSON.stringify([workspaceId, actor.id, year]) });
  await page.route("**/*.supabase.co/**", route => route.abort("internetdisconnected"));
  await page.goto(url);
  const { toggle, shortcut, option, menu } = compactFilters(page);
  const count = page.getByRole("status", { name: "Nombre de contrats" });
  const names = page.locator(".contracts-row .contracts-name");
  const search = menu.getByRole("searchbox", { name: "Rechercher dans Lots" });
  await expect(count).toHaveText("29");
  await toggle.click();
  await shortcut("Lots").click();
  await expect(option("Tous")).toHaveAttribute("aria-pressed", "true");
  await expect(menu.locator(".filing-label small")).toHaveText(["Visa B", "Visa A", "Visa C", "Visa D"]);
  await expect(menu.getByRole("group", { name: "Santé Nord" }).getByRole("checkbox")).toHaveCount(2);
  await expect(menu.getByRole("group", { name: "Aimant 2" })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("lots.png") });
  await search.fill("sante");
  await expect(menu.getByRole("checkbox")).toHaveCount(2);
  await expect(menu.getByText("Aimant 2")).toHaveCount(0);
  await menu.getByRole("checkbox", { name: /Visa B/ }).check();
  await expect(option("Avec")).toHaveAttribute("aria-pressed", "true");
  await expect(names).toHaveText(["Marie Test27"]);
  await search.clear();
  await menu.getByRole("checkbox", { name: /Visa C/ }).check();
  await expect(names).toHaveText(["Marie Test27", "Marie Test28"]);
  await option("Tous").click();
  await expect(count).toHaveText("29");
  await expect(menu.getByRole("checkbox", { checked: true })).toHaveCount(0);
  await option("Avec").click();
  await expect(names).toHaveText(["Marie Test26", "Marie Test27", "Marie Test28"]);
  await option("Sans").click();
  await expect(search).toBeHidden();
  await expect(count).toHaveText("26");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Inverser les filtres" }).click();
  await expect(count).toHaveText("3");
  await page.getByRole("button", { name: "Inverser les filtres" }).click();
  await toggle.click();
  await page.getByTitle("Retirer le filtre par lot").filter({ hasText: "Sans lot" }).click();
  await expect(count).toHaveText("29");
  await page.setViewportSize({ width: 360, height: 800 });
  await toggle.click();
  await shortcut("Contrat").click();
  await option("Sexe").click();
  await option("Femme").click();
  await shortcut("Lots").click();
  await option("Avec").click();
  await expect(names).toHaveText(["Marie Test26", "Marie Test28"]);
  await expect(menu).toBeInViewport({ ratio: 1 });
  await expect(menu.getByText("Santé Nord")).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("lots-mobile.png") });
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
      category: "Test", active: true, aliases: [], salaries: [55000, 30000, 40000, 30000, 50000], jobType: "Technique" }];
    const count = Array.isArray(body) ? body.length : 1;
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body),
      headers: { "content-range": "0-" + Math.max(count - 1, 0) + "/" + count } });
  });
  await page.goto(url);
  const count = page.getByRole("status", { name: "Nombre de contrats" });
  await expect(count).toHaveText("3");
  const { panel, toggle, menu, shortcut, option } = compactFilters(page);
  await toggle.click();
  await shortcut("Alertes").click();
  await option("Sans").click();
  await expect(count).toHaveText("1");
  await option("Avec").click();
  await expect(count).toHaveText("2");
  await shortcut("Restrictions").click();
  await option("Sans").click();
  await expect(page.locator(".contracts-name")).toHaveText("Jeanne 2 Exemple");
  await option("Avec").click();
  await expect(page.locator(".contracts-name")).toHaveText("Jeanne 1 Exemple");
  await menu.getByRole("searchbox", { name: "Rechercher dans Catégorie de restriction" }).fill("nomination");
  await expect(menu.getByRole("checkbox", { name: "Transfert" })).toBeHidden();
  await menu.getByRole("checkbox", { name: "Nomination en cours" }).check();
  await shortcut("Alertes").click();
  await option("Pièces").click();
  await menu.getByRole("checkbox", { name: "Carte d’identification nationale" }).check();
  await option("Motifs").click();
  await expect(menu.getByRole("checkbox", { name: "NIF invalide" })).toBeHidden();
  await menu.getByRole("checkbox", { name: "NINU invalide" }).check();
  await expect(count).toHaveText("1");
  await shortcut("Contrat").click();
  await option("Salaire").click();
  const min = menu.getByRole("slider", { name: "Palier minimum" });
  const max = menu.getByRole("slider", { name: "Palier maximum" });
  await expect(min).toHaveAttribute("max", "5");
  await min.press("ArrowRight");
  await expect(menu.getByLabel("Salaire minimum")).toHaveValue("30000");
  await max.press("ArrowLeft");
  await expect(menu.getByLabel("Salaire maximum")).toHaveValue("55000");
  await min.press("End");
  await expect(menu.getByLabel("Salaire minimum")).toHaveValue("55000");
  await expect(count).toHaveText("0");
  await min.press("Home");
  await expect(count).toHaveText("1");
  const rail = await menu.locator(".salary-range").boundingBox();
  if (!rail) throw new Error("Missing salary range");
  await page.mouse.move(rail.x - 10, rail.y + rail.height / 2);
  await page.mouse.down();
  await page.mouse.move(rail.x - 10 + rail.width * 0.4, rail.y + rail.height / 2, { steps: 8 });
  await page.mouse.up();
  await expect(menu.getByLabel("Salaire minimum")).toHaveValue("40000");
  await expect(count).toHaveText("1");
  await option("Hors grille").click();
  await expect(count).toHaveText("1");
  await option("Exact").click();
  await menu.getByLabel("Salaire exact").fill("30000");
  await expect(count).toHaveText("0");
  await option("Intervalle").click();
  await expect(count).toHaveText("1");
  const invert = page.getByRole("button", { name: "Inverser les filtres" });
  await invert.click();
  await expect(count).toHaveText("2");
  await expect(menu).toBeHidden();
  await shortcut("Contrat").click();
  await option("Salaire").click();
  await menu.getByLabel("Salaire minimum").fill("40000");
  await menu.getByLabel("Salaire maximum").fill("30000");
  await expect(count).toHaveText("0");
  await menu.getByLabel("Salaire maximum").clear();
  await expect(count).toHaveText("2");
  await max.press("ArrowLeft");
  await max.press("ArrowLeft");
  await shortcut("Commentaire").click();
  await expect(menu.getByRole("slider")).toHaveCount(0);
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
    const shortcuts = panel.locator(".contracts-filter-shortcuts");
    await expect(shortcuts.getByRole("button")).toHaveText([
      "Contrat", "Affectation", "Alertes", "Anomalies", "Restrictions", "Commentaire", "Dossiers", "Lots", "Étape"
    ]);
    await expect.poll(() => shortcuts.evaluate(node =>
      [...node.querySelectorAll("button")].every(button => button.scrollWidth <= button.clientWidth + 1)
    ), { message: "Largeur des raccourcis à " + width + " px" }).toBe(true);
    const toolbar = page.locator(".contracts-controls-row");
    await expect(toolbar.locator(".contracts-new-label")).toHaveCount(width <= 760 ? 0 : 1);
    await expect.poll(() => toolbar.evaluate(row => row.scrollWidth - row.clientWidth),
      { message: "Débordement de la barre à " + width + " px" }).toBeLessThanOrEqual(1);
    await expect(invert).toBeVisible();
    await toolbar.scrollIntoViewIfNeeded();
    await page.locator(".contracts-filter-toolbar").screenshot({ path: testInfo.outputPath("filters-" + width + ".png") });
    const height = await panel.evaluate(node => node.offsetHeight);
    for (const name of ["Alertes", "Anomalies", "Restrictions", "Dossiers", "Lots", "Étape", "Salaire", "Commentaire"]) {
      if (name === "Salaire") {
        await shortcut("Contrat").click();
        await option(name).click();
      } else await shortcut(name).click();
      await expect(menu).toHaveAccessibleName(name);
      await expect(menu).toBeInViewport({ ratio: 1 });
      await expect.poll(() => panel.evaluate(node => node.offsetHeight)).toBe(height);
      if (name === "Alertes" && (width === 390 || width === 1440)) {
        await page.screenshot({ path: testInfo.outputPath("filters-alerts-" + width + ".png") });
      }
      if (name === "Restrictions") {
        const category = menu.getByRole("checkbox", { name: "Nomination en cours" });
        await expect(category).toBeInViewport();
        await expect(category).toBeChecked();
      }
    }
    await page.keyboard.press("Escape");
    await expect(menu).toBeHidden();
  }
});
