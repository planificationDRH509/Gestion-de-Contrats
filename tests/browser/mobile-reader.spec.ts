import { devices, expect, test, type Page } from "@playwright/test";
import { getFiscalYearForDate } from "../../src/lib/contractDateFilters";

const base = "http://127.0.0.1:5179/app/";
const workspaceId = "workspace_default";
const user = { id: "mobile-reader", name: "Marie Jean", username: "test", role: "admin", workspaceId, taskSessionToken: "fixture" };

test.beforeEach(async ({ page }) => {
  const now = new Date();
  const common = { workspaceId, createdBy: user.id, createdAt: now.toISOString(), updatedAt: now.toISOString() };
  const folder = { ...common, id: "north", status: "active", name: "Direction du Nord", priority: "normal" };
  const tag = { ...common, id: "urgent", name: "Urgent", color: "#475569" };
  const contracts = Array.from({ length: 26 }, (_, i) => ({
    ...common, id: "c" + i, createdAt: new Date(+now - i * 60000).toISOString(), firstName: "Marie",
    lastName: i ? "Exemple " + i : "Jean", nif: String(1234567800 + i), ninu: "9876543210",
    assignment: "Hôpital du Nord", position: "Analyste", gender: "Femme", address: "Delmas", status: "saisie",
    salaryNumber: 35000, durationMonths: 6, annee_fiscale: getFiscalYearForDate(now),
    dossierId: folder.id, tags: i ? [] : [tag], commentaire: i ? null : "Note de vérification",
    identifierAlerts: i ? [] : ["ninu_invalid"]
  }));
  const contractLists = contracts.slice(0, 2).map(c => ({
    ...common, id: "lot" + c.id, durationMonths: 6, members: [c], version: 1, history: [], sealedAt: null
  }));
  const db = { contracts, dossiers: [folder], contractLists, cachedListWorkspaces: [workspaceId], tags: [tag],
    contractTags: [{ contractId: contracts[0].id, tagId: tag.id, createdAt: common.createdAt }] };
  await page.addInitScript(({ user, db }) => {
    Object.defineProperty(navigator, "onLine", { get: () => false });
    localStorage.setItem("contribution_auth", JSON.stringify(user));
    localStorage.setItem("contribution_last_activity", String(Date.now()));
    if (!sessionStorage.getItem("seeded")) {
      localStorage.setItem("contribution_local_db", JSON.stringify(db));
      sessionStorage.setItem("seeded", "1");
    }
  }, { user, db });
  await page.route("**/*.supabase.co/**", route => route.abort("internetdisconnected"));
});

async function fits(page: Page) {
  await expect.poll(() => page.evaluate(() =>
    [...document.querySelectorAll("body,.main,.mobile-navigation,.contracts-controls-row,.mobile-contract,.dx-page,.lists-hub,.statistics-summary,.statistics-summary > *")]
      .filter(el => el.scrollWidth > el.clientWidth + 1).map(el => el.className)
  )).toEqual([]);
}

test.describe("phone consultation", () => {
  test.use({ userAgent: devices["Pixel 7"].userAgent, hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });

  test("admin browses and filters contracts without entering an editor", async ({ page }) => {
    await page.goto(base + "contrats");
    const nav = page.getByRole("navigation", { name: "Navigation principale" });
    await expect(nav.getByRole("link")).toHaveCount(4);
    const rows = page.locator(".mobile-contract");
    const first = rows.first();
    const search = page.getByRole("searchbox", { name: /Rechercher par nom/ });
    await expect(rows).toHaveCount(25);
    await expect(rows.nth(4)).toBeInViewport({ ratio: 1 });
    await expect(page.locator(".contracts-header,.contracts-actions,.selection-actions-shell,.contracts-new-button")).toHaveCount(0);
    await expect(page.getByRole("checkbox")).toHaveCount(0);
    await first.locator(".mobile-contract-toggle").tap();
    await expect(first).toContainText("Hôpital du Nord");
    await expect(first).toContainText("NINU invalide");
    await expect(first).toContainText("Note de vérification");
    await expect(first.locator("textarea,input,select,.post-it-remove")).toHaveCount(0);
    await first.getByRole("button", { name: "Pièces jointes" }).tap();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog.locator("form, input")).toHaveCount(0);
    await dialog.getByRole("button", { name: "Fermer" }).tap();
    await first.getByRole("button", { name: /Filtrer par Post-it/ }).tap();
    await expect(rows).toHaveCount(1);
    await page.getByTitle("Retirer le filtre Post-it").tap();
    await expect(rows).toHaveCount(25);
    await search.fill("1234567825");
    await expect(rows).toHaveCount(1);
    await expect(first).toContainText("Exemple 25");
    await search.clear();
    await expect(rows).toHaveCount(25);
    await page.getByRole("button", { name: "Suivant", exact: true }).tap();
    await expect(rows).toHaveCount(1);
    await expect(first).toBeInViewport();
    await page.getByRole("button", { name: "Précédent", exact: true }).tap();
    await expect(rows).toHaveCount(25);
    await page.setViewportSize({ width: 320, height: 640 });
    await page.locator('[aria-controls="contract-advanced-filters"]').tap();
    await page.getByRole("button", { name: "Contrat", exact: true }).tap();
    await page.getByRole("button", { name: "Sexe", exact: true }).tap();
    await page.getByRole("button", { name: "Femme", exact: true }).tap();
    await expect(page.locator(".contract-filter-count")).toHaveText("1");
    await fits(page);
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Réinitialiser", exact: true }).tap();
    await nav.getByRole("button", { name: "Compte" }).tap();
    await expect(dialog.getByRole("button", { name: "Se déconnecter" })).toBeVisible();
    await dialog.getByRole("button", { name: "Fermer" }).tap();
    await page.emulateMedia({ media: "print" });
    await expect(page.locator(".app-shell")).toBeHidden();
  });

  test("keeps folders, lots and statistics readable after rotation", async ({ page }) => {
    await page.goto(base + "dossiers");
    const nav = page.locator(".mobile-navigation");
    await expect(page.locator(".dx-star,.dx-heading button")).toHaveCount(0);
    await page.getByRole("button", { name: "Ouvrir Direction du Nord" }).tap();
    await page.locator(".mobile-contract-toggle").first().tap();
    await expect(page.locator(".mobile-contract-detail")).toContainText("Delmas");
    await expect(page.locator(".dc-select,.dc-create,.dx-star,.dc-info")).toHaveCount(0);
    await page.setViewportSize({ width: 844, height: 390 });
    await page.getByRole("button", { name: "Page suivante", exact: true }).tap();
    await expect(page.locator(".dc-pages")).toContainText("7 – 12 sur 26");
    await expect(page.locator(".mobile-contract-toggle").first()).toBeInViewport();
    await expect(page.getByRole("button", { name: "Nouveau sous-dossier" })).toHaveCount(0);
    await fits(page);
    await nav.getByRole("link", { name: "Lots" }).tap();
    await expect(page.locator(".lists-summary")).toHaveCount(2);
    await expect(page.locator(".lists-grip,.lot-magnet-controls,.lists-page-heading button")).toHaveCount(0);
    await page.locator(".lists-summary").first().tap();
    await expect(page.locator(".lists-mobile-members")).toContainText("Analyste");
    await expect(page.locator(".lists-heading-actions button,.lists-detail input[type=checkbox]")).toHaveCount(0);
    await fits(page);
    await page.getByRole("button", { name: "Voir les contrats", exact: true }).tap();
    await expect(page.locator(".mobile-contract")).toHaveCount(1);
    await nav.getByRole("link", { name: "Statistiques" }).tap();
    await expect(page.locator(".statistics-summary")).toBeVisible();
    await page.getByLabel("Période").selectOption("custom");
    await expect(page.locator(".statistics-custom-range input")).toHaveCount(2);
    await fits(page);
    await page.setViewportSize({ width: 320, height: 640 });
    await fits(page);
  });

  test("direct links cannot open desktop actions, even in landscape", async ({ page }) => {
    await page.setViewportSize({ width: 844, height: 390 });
    for (const path of ["contrats/nouveau", "contrats/c0/modifier", "contrats/print?ids=c0", "parametres/utilisateurs", "taches", "identification"]) {
      await page.goto(base + path);
      await expect(page).toHaveURL(base + "contrats");
      await expect(page.locator(".mobile-contract-toggle").first()).toBeVisible();
      await expect(page.locator(".contracts-new-button,.contract-document")).toHaveCount(0);
    }
  });
});

test("shrinking a desktop window hides its selected contracts and restores the selection when widened", async ({ page }) => {
  await page.goto(base + "contrats");
  const selected = page.getByRole("checkbox", { name: "Sélectionner Marie Jean", exact: true });
  await selected.check();
  await page.getByRole("button", { name: "1 sélectionné", exact: true }).click();
  await expect(page.locator(".contracts-row")).toHaveCount(1);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator(".mobile-contract")).toHaveCount(25);
  await expect(page.locator(".selection-actions-shell")).toHaveCount(0);
  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(selected).toBeChecked();
  await expect(page.locator(".contracts-row")).toHaveCount(1);
  await expect(page.locator(".contracts-new-button")).toBeVisible();
});
