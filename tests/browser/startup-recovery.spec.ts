import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

const base = "https://planification.test/Gestion-de-Contrats/";
const route = base + "app/contrats?ids=abc";
const source = readFileSync("index.html", "utf8");
const helper = readFileSync("public/recover-startup.js", "utf8");

function shell(version: string) {
  return source.replace('<script type="module" src="/src/main.tsx"></script>', "")
    .replace("</head>", `<script type="module" crossorigin src="${base}assets/index-${version}.js"></script>
      <link rel="stylesheet" href="${base}assets/index-${version}.css"></head>`);
}

async function fixture(page: Page, latest: string, available: boolean) {
  const requests = { navigations: 0, indexes: 0, modules: 0 };
  await page.route(base + "**", async request => {
    const url = new URL(request.request().url());
    if (request.request().isNavigationRequest()) {
      requests.navigations++;
      return request.fulfill({ contentType: "text/html", body: shell("old") });
    }
    if (url.pathname.endsWith("/index.html") && url.searchParams.has("__planification_build")) {
      requests.indexes++;
      return request.fulfill({ contentType: "text/html", body: shell(latest) });
    }
    if (url.pathname.endsWith("/recover-startup.js")) return request.fulfill({ contentType: "application/javascript", body: helper });
    if (url.pathname.endsWith("index-new.css")) return request.fulfill({ contentType: "text/css", body: "body { color: navy; }" });
    if (url.pathname.endsWith("index-new.js") || (available && url.pathname.endsWith("index-old.js"))) {
      requests.modules++;
      return request.fulfill({ contentType: "application/javascript", body: 'document.querySelector("#root").textContent = "Prêt";' });
    }
    return request.fulfill({ status: 404, body: "" });
  });
  return requests;
}

test("a stale entry opens the current bundle and styles at the original contract URL", async ({ page }) => {
  const requests = await fixture(page, "new", false);
  await page.goto(route);
  await expect(page.locator("#root")).toHaveText("Prêt");
  await expect(page.locator("body")).toHaveCSS("color", "rgb(0, 0, 128)");
  await expect(page.locator('link[href$="index-old.css"]')).toHaveCount(0);
  await expect(page).toHaveURL(route);
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  expect(requests).toEqual({ navigations: 1, indexes: 1, modules: 1 });
});

test("a working cached entry never requests recovery", async ({ page }) => {
  const requests = await fixture(page, "new", true);
  await page.goto(route);
  await expect(page.locator("#root")).toHaveText("Prêt");
  expect(requests).toEqual({ navigations: 1, indexes: 0, modules: 1 });
});

test("a missing offline entry waits until connectivity returns", async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, "onLine", {
    get: () => sessionStorage.getItem("connected") === "yes"
  }));
  const requests = await fixture(page, "new", false);
  await page.goto(route);
  expect(requests.indexes).toBe(0);
  await page.evaluate(() => {
    sessionStorage.setItem("connected", "yes");
    window.dispatchEvent(new Event("online"));
  });
  await expect(page.locator("#root")).toHaveText("Prêt");
  expect(requests).toEqual({ navigations: 2, indexes: 1, modules: 1 });
});

test("an unavailable release offers one non-printable retry and does not reload a recovered app", async ({ page }) => {
  const requests = await fixture(page, "old", false);
  await page.goto(route);
  await expect(page.getByRole("button", { name: "Réessayer" })).toBeVisible();
  await page.emulateMedia({ media: "print" });
  await expect(page.locator("body")).toBeHidden();
  await page.evaluate(() => {
    document.querySelector("#root")!.textContent = "Prêt";
    window.dispatchEvent(new Event("online"));
  });
  await expect(page.locator("#root")).toHaveText("Prêt");
  expect(requests).toEqual({ navigations: 1, indexes: 1, modules: 0 });
});
