import { expect, test, type BrowserContext } from "@playwright/test";

const previewOrigin = "http://127.0.0.1:5180";

async function holdStorageLock(context: BrowserContext, origin: string) {
  const holder = await context.newPage();
  await holder.route(origin + "/storage-lock-owner", route => route.fulfill({ contentType: "text/html", body: "<title>Lock owner</title>" }));
  await holder.goto(origin + "/storage-lock-owner");
  await holder.evaluate(() => new Promise<void>(acquired => {
    void navigator.locks.request("contribution:local-db-init", () => {
      acquired();
      return new Promise<void>(() => {}); // Closing this tab releases its lock.
    });
  }));
  return holder;
}

test("keeps login input and waits for the other tab to release storage before submitting", async ({ context, page, baseURL }) => {
  const origin = baseURL ?? previewOrigin;
  const holder = await holdStorageLock(context, origin);
  const submitted: unknown[] = [];
  await page.route("**/rest/v1/rpc/login_app_user", route => {
    submitted.push(route.request().postDataJSON());
    return route.fulfill({ contentType: "application/json", body: "null" });
  });
  await page.goto(origin);
  await page.getByLabel("Utilisateur").fill("agent.test");
  await page.getByLabel("Mot de passe").fill("temporary-test-password");
  await page.getByRole("button", { name: /Entrer/ }).click();
  await expect(page.getByRole("button", { name: /Connexion…/ })).toBeDisabled();
  expect(submitted).toHaveLength(0);
  expect(await page.evaluate(() => localStorage.getItem("contribution_offline_database_ready"))).toBeNull();
  await holder.close();
  await expect(page.getByText(/Identifiants invalides/)).toBeVisible();
  expect(submitted).toEqual([{ p_username: "agent.test", p_password: "temporary-test-password" }]);
  await expect(page.getByLabel("Utilisateur")).toHaveValue("agent.test");
  await expect(page.getByLabel("Mot de passe")).toHaveValue("temporary-test-password");
});

test("withholds protected routes and their requests until the stored session's vault is ready", async ({ context, page, baseURL }) => {
  const origin = baseURL ?? previewOrigin;
  const holder = await holdStorageLock(context, origin);
  await page.addInitScript(() => {
    localStorage.setItem("contribution_auth", JSON.stringify({
      id: "stored-user", username: "admin", name: "Test", workspaceId: "workspace_default", role: "admin", taskSessionToken: "test-token"
    }));
    localStorage.setItem("contribution_last_activity", String(Date.now()));
  });
  const requests: string[] = [];
  await page.route("**/*.supabase.co/**", route => {
    const path = new URL(route.request().url()).pathname;
    requests.push(path);
    return route.fulfill({ json: path.endsWith("/app_users") ? { role: "admin" } : [], headers: { "content-range": "0-0/0" } });
  });
  await page.goto(origin + "/app/contrats");
  await expect(page.getByRole("status")).toHaveText("Ouverture des données locales…");
  expect(requests).toHaveLength(0);
  await page.emulateMedia({ media: "print" });
  expect(await page.locator("body").innerText()).toBe("");
  await page.emulateMedia({ media: "screen" });
  await holder.close();
  await expect(page.getByRole("button", { name: "Nouveau contrat", exact: true })).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem("contribution_offline_database_ready"))).toBe("1");
});

test("a failed storage initialization keeps the retry outside the printed document", async ({ page, baseURL }) => {
  await page.addInitScript(() => {
    if (sessionStorage.getItem("storage-error-seen")) return;
    const request = navigator.locks.request.bind(navigator.locks);
    Object.defineProperty(navigator.locks, "request", { value: (name: string, ...args: unknown[]) => {
      if (name !== "contribution:local-db-init") return Reflect.apply(request, navigator.locks, [name, ...args]);
      sessionStorage.setItem("storage-error-seen", "1");
      return Promise.reject(new Error("Lecture locale interrompue."));
    } });
  });
  await page.goto(baseURL ?? previewOrigin);
  await expect(page.getByRole("alert")).toHaveText("Lecture locale interrompue.");
  await page.emulateMedia({ media: "print" });
  expect(await page.locator("body").innerText()).toBe("");
  await page.emulateMedia({ media: "screen" });
  await page.getByRole("button", { name: "Réessayer" }).click();
  await expect(page.getByLabel("Utilisateur")).toBeVisible();
});

test("a stalled first initialization can be retried after closing the tab that holds the lock", async ({ context, page, baseURL }) => {
  const origin = baseURL ?? previewOrigin;
  const holder = await holdStorageLock(context, origin);
  await page.clock.install();
  await page.goto(origin);
  await page.waitForFunction(async () => (await navigator.locks.query()).pending?.some(
    lock => lock.name === "contribution:local-db-init"
  ));
  await page.clock.fastForward(31_000);
  await expect(page.getByRole("alert")).toContainText("Un autre onglet");
  expect(await page.evaluate(() => localStorage.getItem("contribution_offline_database_ready"))).toBeNull();
  await holder.close();
  await page.getByRole("button", { name: "Réessayer" }).click();
  await expect(page.getByLabel("Utilisateur")).toBeVisible();
  await page.waitForFunction(() => localStorage.getItem("contribution_offline_database_ready") === "1");
});
