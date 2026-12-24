import { devices, expect, test, type Page } from "@playwright/test";
import { getFiscalYearForDate } from "../../src/lib/contractDateFilters";

const base = "http://127.0.0.1:5179/app/contrats";
const names = ["Antoine", "Benoît", "Charles", "Durand", "Étienne", "François", "Zéphyr"];
const user = { id: "groups", username: "test", name: "Marie", role: "admin", workspaceId: "workspace_default", taskSessionToken: "fixture" };

test.beforeEach(async ({ page }) => {
  const contracts = Array.from({ length: 42 }, (_, index) => {
    const group = Math.floor(index / 6);
    const modifiedAt = new Date(Date.UTC(2026, 10, 15 + group, 16, index)).toISOString();
    return {
      id: "contract-" + index, workspaceId: user.workspaceId, createdBy: user.id,
      firstName: "Marie", lastName: index === 24 ? "Emmanuel" : names[group],
      gender: "Femme", position: "Analyste", assignment: "Direction générale", address: "Delmas",
      salaryNumber: 35000, durationMonths: 6, nif: String(1234567800 + index), status: "saisie",
      annee_fiscale: getFiscalYearForDate(new Date()),
      createdAt: new Date(Date.UTC(2026, 10, 12 - group, 16, 50 - index)).toISOString(),
      modifiedAt: group ? modifiedAt : null, updatedAt: group ? "2026-11-25T14:00:00Z" : modifiedAt
    };
  });
  await page.addInitScript(({ contracts, user }) => {
    Object.defineProperty(navigator, "onLine", { get: () => false });
    localStorage.setItem("contribution_auth", JSON.stringify(user));
    localStorage.setItem("contribution_last_activity", String(Date.now()));
    localStorage.setItem("contribution_local_db", JSON.stringify({ contracts }));
  }, { contracts, user });
  await page.route("**/*.supabase.co/**", route => route.abort("internetdisconnected"));
});

async function sort(page: Page, label: string) {
  await page.getByRole("button", { name: "Trier", exact: true }).click();
  await page.getByRole("menu").getByText(label).click();
}

async function expectSticky(page: Page, label: string) {
  const heading = page.getByRole("heading", { name: label, exact: true });
  await expect.poll(() => heading.evaluate(node => {
    const toolbar = document.querySelector(".contracts-page-header")!;
    const top = getComputedStyle(toolbar).position === "sticky" ? toolbar.getBoundingClientRect().bottom : 0;
    const rect = node.getBoundingClientRect();
    return Math.abs(rect.top - top) < 1 && node.contains(document.elementFromPoint(rect.left + rect.width / 2, rect.top + 10));
  })).toBe(true);
}

test("les séparateurs suivent le tri de création, du nom et de la dernière modification", async ({ page }) => {
  await page.goto(base);
  const headings = page.locator(".contract-group-heading");
  await expect(headings).toHaveText([12, 11, 10, 9, 8].map(d => d + " novembre 2026"));
  await expect(page.locator(".contract-group").first().locator(".contracts-row")).toHaveCount(6);
  await sort(page, "Plus anciens");
  await expect(headings).toHaveText([6, 7, 8, 9, 10].map(d => d + " novembre 2026"));
  await sort(page, "Nom A → Z");
  await expect(headings).toHaveText(["A", "B", "C", "D", "E"]);
  await sort(page, "Nom Z → A");
  await expect(headings).toHaveText(["Z", "F", "E", "D", "C"]);
  await expect(page.locator(".contract-group").nth(2).locator(".contracts-row")).toHaveCount(6);
  await sort(page, "Dernières modifications");
  await expect(headings).toHaveText([21, 20, 19, 18, 17].map(d => d + " novembre 2026"));
  await page.getByRole("button", { name: "Suivant", exact: true }).click();
  await expect(headings).toHaveText([17, 16, 15].map(d => d + " novembre 2026"));
  await sort(page, "NIF croissant");
  await expect(headings).toHaveCount(0);
  await expect(page.locator(".contracts-row")).toHaveCount(25);
});

test("les séparateurs et le menu commencent après les épinglés, même entre les pages", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("contribution_pinned_contracts:groups", '["contract-12","contract-36"]'));
  await page.goto(base);
  const headings = page.locator(".contract-group-heading");
  const pins = page.locator(".contract-pinned-rows:first-child .contract-pin-button.is-pinned");
  await expect(pins).toHaveCount(2);
  await expect(page.locator(".contracts-row")).toHaveCount(25);
  await expect(headings).toHaveText([12, 11, 10, 9].map(d => d + " novembre 2026"));
  await headings.first().getByRole("button").click();
  await expect(page.getByRole("menuitem")).toHaveText([12, 11, 10].map(d => d + " novembre 2026"));
  await page.keyboard.press("Escape");
  await headings.nth(2).getByRole("button").click();
  await page.getByRole("menuitem", { name: "8 novembre 2026" }).click();
  await expect(headings).toHaveText([8, 7, 6].map(d => d + " novembre 2026"));
  await expect(headings.first().getByRole("button")).toBeFocused();
  await sort(page, "Nom A → Z");
  await expect(pins).toHaveCount(2);
  await expect(headings).toHaveText(["A", "B", "C", "D"]);
  const search = page.getByRole("searchbox", { name: /Rechercher par nom/ });
  await search.fill("Charles");
  await expect(headings).toHaveText(["C"]);
  await expect(pins).toHaveCount(1);
  await expect(page.locator(".contracts-row")).toHaveCount(6);
  await expect(page.locator(".contract-group .contracts-row")).toHaveCount(5);
  await search.fill("1234567812");
  await expect(page.locator(".contracts-row")).toHaveCount(1);
  await expect(headings).toHaveCount(0);
  await page.getByRole("button", { name: /Désépingler le contrat/ }).click();
  await expect(headings).toHaveText(["C"]);
});

test("la barre flotte et se réduit à la descente sans décaler les contrats", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 800 });
  await page.goto(base);
  const main = page.locator(".main");
  const toolbar = page.locator(".contracts-filter-toolbar");
  const search = toolbar.getByRole("searchbox");
  const sortButton = toolbar.getByRole("button", { name: "Trier", exact: true });
  const row = page.locator(".contracts-row").first();
  await expect(row).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  const height = () => toolbar.evaluate(el => el.getBoundingClientRect().height);
  const rowOffset = () => row.evaluate(el => el.getBoundingClientRect().top + el.closest(".main")!.scrollTop);
  const initialHeight = await height();
  const initialSearch = await search.evaluate(input => input.clientWidth);
  const initialSort = await sortButton.evaluate(button => button.clientWidth);
  const initialOffset = await rowOffset();
  const scroll = (top: number) => main.evaluate((el, y) => { el.scrollTop = y; }, top);

  await expect(toolbar).toHaveCSS("opacity", "1");
  await scroll(335);
  await expect.poll(height).toBeLessThan(initialHeight - 5);
  await expect(toolbar).toHaveCSS("opacity", "0.8");
  await expect.poll(() => search.evaluate(input => input.clientWidth)).toBeLessThan(initialSearch - 100);
  expect(await sortButton.evaluate(button => button.clientWidth)).toBe(initialSort);
  await expectSticky(page, "12 novembre 2026");
  for (const selector of [".contracts-page-header", ".contract-group-heading"]) {
    await expect(page.locator(selector).first()).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  }
  await scroll(310);
  await expect.poll(height).toBe(initialHeight);
  await expect(toolbar).toHaveCSS("opacity", "1");
  await scroll(410);
  await expect.poll(height).toBeLessThan(initialHeight - 5);
  await expect(toolbar).toHaveCSS("opacity", "0.8");
  await page.locator(".contracts-toolbar-frame").evaluate(async el => {
    await Promise.all(el.getAnimations().map(animation => animation.finished));
  });
  const compactBox = await toolbar.boundingBox();
  await toolbar.hover();
  await expect(toolbar).toHaveCSS("opacity", "1");
  expect(await toolbar.boundingBox()).toEqual(compactBox);
  await scroll(490);
  await expect(toolbar).toHaveCSS("opacity", "1");
  expect(await toolbar.boundingBox()).toEqual(compactBox);
  await page.mouse.move(0, 0);
  await expect(toolbar).toHaveCSS("opacity", "0.8");
  expect(await toolbar.boundingBox()).toEqual(compactBox);
  await search.focus();
  await expect(toolbar).toHaveCSS("opacity", "1");
  await expect.poll(height).toBe(initialHeight);
  await expect.poll(() => search.evaluate(input => input.clientWidth)).toBe(initialSearch);
  await search.blur();
  await expect.poll(() => toolbar.boundingBox()).toEqual(compactBox);
  await expect(toolbar).toHaveCSS("opacity", "0.8");
  await scroll(0);
  await expect.poll(height).toBe(initialHeight);
  await search.focus();
  await search.blur();
  await expect(toolbar).toHaveCSS("opacity", "1");
  await expect.poll(() => search.evaluate(input => input.clientWidth)).toBe(initialSearch);
  expect(await rowOffset()).toBeCloseTo(initialOffset, 0);
});

test("un clic sur la barre compacte reste sur le bouton jusqu’au relâchement", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 800 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(base);
  await expect(page.locator(".contracts-row").first()).toBeVisible();
  await page.locator(".main").evaluate(el => { el.scrollTop = 350; });
  const toolbar = page.locator(".contracts-filter-toolbar");
  const filters = toolbar.getByRole("button", { name: "Filtres", exact: true });
  await expect(toolbar).toHaveCSS("opacity", "0.8");
  const compactWidth = await toolbar.evaluate(el => el.clientWidth);
  await filters.hover();
  const position = await filters.boundingBox();
  await page.mouse.down();
  expect(await filters.boundingBox()).toEqual(position);
  await page.mouse.up();
  await expect(filters).toHaveAttribute("aria-expanded", "true");
  await expect(toolbar).toHaveCSS("opacity", "1");
  await toolbar.getByRole("searchbox").focus();
  await filters.click({ delay: 100 });
  await expect(filters).toHaveAttribute("aria-expanded", "false");
  expect(await toolbar.evaluate(el => el.clientWidth)).toBeGreaterThan(compactWidth);
  await toolbar.getByRole("searchbox").focus();
  await page.locator(".contracts-row").nth(3).locator(".contracts-name").click();
  await expect.poll(() => toolbar.evaluate(el => el.clientWidth)).toBe(compactWidth);
});

test("le groupe reste sous les filtres et les voisins sont accessibles au clavier entre les pages", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(base);
  await page.locator(".contracts-row").nth(8).evaluate(row => row.scrollIntoView({ block: "start" }));
  await expectSticky(page, "11 novembre 2026");
  await page.getByRole("button", { name: "Filtres", exact: true }).click();
  await expectSticky(page, "11 novembre 2026");
  const trigger = page.getByRole("button", { name: "11 novembre 2026", exact: true });
  await trigger.click();
  await expect(page.getByRole("menuitem")).toHaveText([12, 11, 10, 9].map(d => d + " novembre 2026"));
  await page.keyboard.press("Escape");
  await expect(trigger).toBeFocused();
  await trigger.press("Enter");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expectSticky(page, "10 novembre 2026");
  await page.getByRole("button", { name: "9 novembre 2026", exact: true }).click();
  await page.getByRole("menuitem", { name: "7 novembre 2026", exact: true }).click();
  await expect(page.locator(".pagination")).toContainText("Page 2 / 2");
  await expectSticky(page, "7 novembre 2026");
  await page.getByRole("button", { name: "7 novembre 2026", exact: true }).click();
  await page.getByRole("menuitem", { name: "9 novembre 2026", exact: true }).click();
  await expect(page.locator(".pagination")).toContainText("Page 1 / 2");
  await expectSticky(page, "9 novembre 2026");
});

test.describe("navigation tactile", () => {
  test.use({ userAgent: devices["Pixel 7"].userAgent, isMobile: true, hasTouch: true, viewport: { width: 320, height: 640 } });
  test("passe à une lettre voisine et actualise la lettre pendant le défilement", async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("contribution_pinned_contracts:groups", '["contract-36"]'));
    await page.goto(base);
    await expect(page.locator(".contract-pinned-rows:first-child .mobile-contract")).toHaveCount(1);
    await expect(page.locator(".contract-group-heading").first()).toHaveText("12 novembre 2026");
    await page.getByRole("button", { name: "Filtres", exact: true }).tap();
    await sort(page, "Nom A → Z");
    await page.locator(".contract-group-heading").first().getByRole("button", { name: "A" }).tap();
    await expect(page.getByRole("menuitem")).toHaveText(["A", "B", "C"]);
    await page.getByRole("menuitem", { name: "C", exact: true }).tap();
    await expectSticky(page, "C");
    await page.locator(".mobile-contract").nth(20).evaluate(row => row.scrollIntoView({ block: "start" }));
    await expectSticky(page, "D");
    await page.getByRole("button", { name: "D", exact: true }).tap();
    await expect(page.getByRole("menuitem")).toHaveText(["B", "C", "D", "E", "F"]);
    await expect(page.getByRole("menu")).toBeInViewport({ ratio: 1 });
    expect(await page.locator(".main").evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
  });
});
