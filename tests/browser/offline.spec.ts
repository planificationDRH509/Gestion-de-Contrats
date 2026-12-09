import { expect, test } from '@playwright/test';

test('migrates the legacy cache, coordinates contexts, and retains tasks after session rotation', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('http://127.0.0.1:5179/tests/browser/offline.html');
  await expect(page.locator('#result')).toContainText(/PASS|FAIL/, { timeout: 45_000 });
  expect(await page.locator('#result').textContent()).toMatch(/^PASS/);
  expect(errors).toEqual([]);
});

for (const legacySalary of [false, true]) {
  test(`opens a ready vault and its pending edits while another tab holds the migration lock (legacy salary: ${legacySalary})`, async ({ page, context }) => {
    await page.goto('http://127.0.0.1:5179/tests/browser/offline.html?worker=1');
    await page.evaluate(async legacySalary => {
      // @ts-expect-error Vite serves this application module to the browser.
      const db = await import('/src/data/local/localDb.ts');
      await db.initializeLocalDb();
      const snapshot = db.loadDb();
      snapshot.workspaces.push({ id: 'pending-workspace', name: 'Modification en attente', createdAt: '2026-12-08', updatedAt: '2026-12-08' });
      snapshot.outbox.push({ id: 'pending-edit', workspaceId: 'pending-workspace',
        type: 'contract.update', createdAt: '2026-12-08', payload: { id: 'contract-1' } });
      db.saveDb(snapshot);
      await db.flushLocalDbWrites();
      if (legacySalary) {
        // Older releases stored the salary in words inside each encrypted contract.
        // @ts-expect-error Vite serves this application module to the browser.
        const { sealLocalValue } = await import('/src/data/local/deviceVault.ts');
        const contract = snapshot.contracts[0];
        const value = await sealLocalValue({ ...contract, salaryText: 'Ancienne valeur' });
        await new Promise<void>((resolve, reject) => {
          const open = indexedDB.open('contribution_records_v1');
          open.onsuccess = () => {
            const tx = open.result.transaction('records', 'readwrite');
            tx.objectStore('records').put({ key: 'contracts:' + contract.id, value });
            tx.oncomplete = () => { open.result.close(); resolve(); };
            tx.onabort = () => reject(tx.error);
          };
          open.onerror = () => reject(open.error);
        });
      }
      await new Promise<void>(held => {
        void navigator.locks.request('contribution:local-db-init', () => {
          held();
          return new Promise<void>(() => {}); // The lock expires when this tab closes.
        });
      });
    }, legacySalary);
    await context.route('**/*.supabase.co/**', route => route.abort());
    await page.evaluate(() => {
      localStorage.setItem('contribution_auth', JSON.stringify({
        id: 'reload-test', username: 'admin', name: 'Test', workspaceId: 'workspace_default',
        role: 'admin', taskSessionToken: 'test-token'
      }));
      localStorage.setItem('contribution_last_activity', String(Date.now()));
    });
    const reader = await context.newPage();
    try {
      await reader.goto('http://127.0.0.1:5179/app/contrats');
      await reader.reload();
      await expect(reader.getByRole('button', { name: 'Nouveau contrat', exact: true })).toBeVisible();
      const restored = await reader.evaluate(async () => {
        // @ts-expect-error Vite serves this application module to the browser.
        const { initializeLocalDb, loadDb } = await import('/src/data/local/localDb.ts');
        await initializeLocalDb();
        const snapshot = loadDb();
        return { salary: snapshot.contracts[0].salaryNumber, workspace: snapshot.workspaces.find((item: {name: string}) => item.name === 'Modification en attente')?.name,
          outbox: snapshot.outbox.map((item: {id: string}) => item.id) };
      });
      expect(restored).toEqual({ salary: 45000, workspace: 'Modification en attente', outbox: ['pending-edit'] });
    } finally {
      await page.close();
    }
  });
}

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
