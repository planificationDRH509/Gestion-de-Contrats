import { expect, test, type Page } from "@playwright/test";
import { getFiscalYearForDate } from "../../src/lib/contractDateFilters";

const year = getFiscalYearForDate(new Date());
const workspaceId = "workspace_default";
const actor = { id: "search-user", username: "test", name: "Test", role: "admin", workspaceId, taskSessionToken: "fixture" };

function contract(id: string, overrides = {}) {
  const now = new Date().toISOString();
  return {
    id, workspaceId, createdBy: actor.id, firstName: "Camille", lastName: id,
    gender: "Femme", address: "Delmas", position: "Analyste", assignment: "Direction", status: "saisie",
    durationMonths: 6, salaryNumber: 30000, annee_fiscale: year, createdAt: now, updatedAt: now, ...overrides
  };
}

async function openList(page: Page, contracts: ReturnType<typeof contract>[]) {
  await page.addInitScript(({ actor, contracts }) => {
    Object.defineProperty(navigator, "onLine", { get: () => false });
    localStorage.setItem("contribution_auth", JSON.stringify(actor));
    localStorage.setItem("contribution_last_activity", String(Date.now()));
    localStorage.setItem("contribution_local_db", JSON.stringify({ contracts }));
  }, { actor, contracts });
  await page.route("**/*.supabase.co/**", route => route.abort("internetdisconnected"));
  await page.goto("http://127.0.0.1:5179/app/contrats");
  return {
    input: page.getByRole("searchbox", { name: "Rechercher par nom, NIF ou NINU" }),
    more: page.getByRole("button", { name: "Voir plus de résultats" }),
    back: page.getByRole("button", { name: "Revenir aux résultats filtrés" }),
    names: page.locator(".contracts-row .contracts-name"),
    count: page.getByRole("status", { name: "Nombre de contrats" })
  };
}

test("appends matches outside the active filters and restores the scoped search", async ({ page }) => {
  const { input, more, back, names, count } = await openList(page, [
    contract("Personnel"), contract("Collègue", { createdBy: "collègue" }),
    contract("Archive", { annee_fiscale: "2001-2002" }), contract("Annuel", { durationMonths: 12 }),
    contract("Supprimé", { deletedAt: new Date().toISOString() }), contract("Privé", { workspaceId: "autre" }),
    contract("Sans rapport", { firstName: "Claude" })
  ]);
  await expect(more).toHaveCount(0);
  const filters = page.locator('[aria-controls="contract-advanced-filters"]');
  await filters.click();
  await page.locator("#contract-advanced-filters").getByRole("button", { name: "Contrat", exact: true }).click();
  await page.getByRole("dialog", { name: "Contrat" }).getByRole("button", { name: "Durée" }).click();
  await page.getByRole("checkbox", { name: "6 mois", exact: true }).click();
  await input.fill("Camille");
  await expect(names).toHaveText(["Camille Personnel"]);
  await more.click();
  await expect(names).toHaveCount(4);
  await expect(names.first()).toHaveText("Camille Personnel");
  expect((await names.allTextContents()).sort()).toEqual(["Camille Annuel", "Camille Archive", "Camille Collègue", "Camille Personnel"]);
  await expect(count).toHaveText("4");
  await expect(input).toHaveValue("Camille");
  await back.click();
  await expect(names).toHaveText(["Camille Personnel"]);
  await expect(page.getByRole("button", { name: "Mes contrats", exact: true })).toBeVisible();
  await more.click();
  await expect(names).toHaveCount(4);
  await filters.click();
  await page.getByTitle("Retirer le filtre durée").click();
  await expect(names).toHaveCount(2);
  await expect(more).toBeVisible();
});

test("expands empty results on mobile and resets when the search changes", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { input, more, back, names, count } = await openList(page, [
    contract("Archive", { annee_fiscale: "2001-2002", createdBy: "collègue" })
  ]);
  await input.fill("Archive");
  await expect(names).toHaveCount(0);
  await more.click();
  await expect(names).toHaveText(["Camille Archive"]);
  await input.fill("Introuvable");
  await expect(back).toHaveCount(0);
  await more.click();
  await expect(page.getByRole("status").filter({ hasText: "Aucun résultat supplémentaire." })).toBeVisible();
  await expect(count).toHaveText("0");
  await input.fill("");
  await expect(back).toHaveCount(0);
  await expect(more).toHaveCount(0);
});

test("keeps filtered matches first across pages and opens the page with new matches", async ({ page }) => {
  const mine = Array.from({ length: 50 }, (_, i) => contract("Personnel " + i));
  const others = Array.from({ length: 26 }, (_, i) => contract("Collègue " + i, { createdBy: "collègue" }));
  const { input, more, back, names, count } = await openList(page, [...mine, ...others]);
  const pagination = page.getByRole("navigation", { name: "Pagination des contrats" });
  await input.fill("Camille");
  await expect(names).toHaveCount(25);
  await pagination.getByRole("button", { name: "Suivant" }).click();
  await expect(pagination).toContainText("Page 2 / 2");
  await more.click();
  await expect(count).toHaveText("76");
  await expect(pagination).toContainText("Page 3 / 4");
  await expect(names.first()).toContainText("Collègue");
  const firstExtras = await names.allTextContents();
  await pagination.getByRole("button", { name: "Suivant" }).click();
  await expect(names).toHaveCount(1);
  expect(new Set([...firstExtras, ...(await names.allTextContents())]).size).toBe(26);
  await pagination.getByLabel("Aller à la page", { exact: true }).selectOption("1");
  await expect(names.filter({ hasText: "Personnel" })).toHaveCount(25);
  await back.click();
  await expect(count).toHaveText("50");
  await expect(pagination).toContainText("Page 2 / 2");
});
