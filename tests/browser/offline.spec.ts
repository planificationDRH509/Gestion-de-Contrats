import { expect, test } from '@playwright/test';

test('migrates the legacy cache, coordinates contexts, and retains tasks after session rotation', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('http://127.0.0.1:5179/tests/browser/offline.html');
  await expect(page.locator('#result')).toContainText(/PASS|FAIL/, { timeout: 45_000 });
  expect(await page.locator('#result').textContent()).toMatch(/^PASS/);
  expect(errors).toEqual([]);
});

test('opens the production application again with the network disabled', async ({ page, context }) => {
  await context.route('**/*.supabase.co/**', route => route.abort());
  await page.goto('http://127.0.0.1:5180/');
  await expect(page.locator('input[type="password"]')).toBeVisible();
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await page.reload();
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
  await context.setOffline(true);
  try {
    await page.reload();
    await expect(page.locator('input[type="password"]')).toBeVisible();
  } finally {
    await context.setOffline(false);
  }
});

test('opens statistics for the first time offline after the application is cached', async ({ page, context }) => {
  await page.addInitScript(() => {
    localStorage.setItem('contribution_auth', JSON.stringify({
      id: 'stats-offline', username: 'admin', name: 'Test', role: 'admin',
      workspaceId: 'workspace_default', taskSessionToken: 'test-token'
    }));
    localStorage.setItem('contribution_last_activity', String(Date.now()));
  });
  await context.route('**/*.supabase.co/**', route => {
    const isAccount = new URL(route.request().url()).pathname.endsWith('/app_users');
    return route.fulfill({ json: isAccount ? { role: 'admin' } : [] });
  });
  await page.goto('http://127.0.0.1:5180/app/parametres');
  await expect(page.getByRole('heading', { name: 'Paramètres', exact: true })).toBeVisible();
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await page.reload();
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
  await context.setOffline(true);
  await page.locator('.sidebar-nav a[href="/app/statistiques"]').click();
  await expect(page.getByRole('heading', { name: 'Statistiques', exact: true })).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: 'Hors ligne' })).toBeVisible();
});
