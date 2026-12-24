import { expect, test, type Page } from '@playwright/test';

test('recovers a disk copy in a new browser and only uploads each pending edit once', async ({ browser }) => {
  let restricted = true;
  const accepted: { id: string; name: string }[] = [];
  const errors: string[] = [];
  const start = async (picker: boolean, id = 'quota') => {
    const context = await browser.newContext({ serviceWorkers: 'block' });
    const page = await context.newPage();
    page.on('pageerror', error => errors.push(error.message));
    page.on('dialog', dialog => dialog.accept());
    await context.addInitScript(({ picker, id }) => {
      // Provide a native, cloneable file handle without interacting with a real user's files.
      Object.defineProperty(window, 'showDirectoryPicker', { configurable: true, value: picker ? async () =>
        (await navigator.storage.getDirectory()).getDirectoryHandle('QA', { create: true }) : undefined });
      if (localStorage.getItem('contribution_auth')) return;
      const workspaceId = 'workspace_default';
      const now = new Date().toISOString();
      localStorage.setItem('contribution_auth', JSON.stringify({
        id, username: 'admin', name: 'Test', workspaceId, role: 'admin', taskSessionToken: 'fixture-' + id
      }));
      localStorage.setItem('contribution_last_activity', String(Date.now()));
      localStorage.setItem('contribution_local_db', JSON.stringify({
        workspaces: [{ id: workspaceId, name: 'Test', createdAt: now, updatedAt: now }],
        contracts: [], applicants: [], dossiers: [], tags: [], contractTags: [], printJobs: [], outbox: [],
        contractLists: [], cachedListWorkspaces: [workspaceId],
        syncMetadata: { [workspaceId]: { snapshotVersion: 1, remoteRevision: 'v2:test:1',
          lastFullSyncedAt: now, lastTrashSyncedAt: now, lastSyncedAt: now } }
      }));
    }, { picker, id });
    await context.route('**/*.supabase.co/**', async route => {
      if (restricted) return route.fulfill({ status: 402, json: { message: 'exceed_egress_quota' } });
      const request = route.request();
      const table = new URL(request.url()).pathname.split('/').at(-1);
      let data: unknown = [];
      if (table === 'app_users') data = { role: 'admin', is_suspended: false };
      if (table === 'read_restriction_snapshot') data = { revision: 'empty', rows: [] };
      if (table === 'offline_workspace_changes') data = { cursor: 'v2:test:2', more: false, changes: [] };
      if (table === 'dossiers' && request.method() === 'POST') {
        const row = request.postDataJSON();
        accepted.push({ id: row.id, name: row.name });
        data = { ...row, created_at: row.modified_at, updated_at: row.modified_at };
      }
      await route.fulfill({ json: data });
    });
    await page.goto('http://127.0.0.1:5179/app/dossiers', { waitUntil: 'domcontentloaded' });
    return page;
  };
  const open = async (page: Page) => {
    await page.locator('.offline-sync-card').click();
    await page.locator('.computer-backup summary').click();
  };
  const click = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).first().click();
  const page = await start(true);
  const files = () => page.evaluate(async () => {
    const directory = await (await navigator.storage.getDirectory()).getDirectoryHandle('QA');
    const names: string[] = [];
    for await (const [name] of (directory as any).entries()) names.push(name);
    return names.sort();
  });
  await open(page);
  await click(page, 'Générer ma clé');
  const key = await page.locator('.computer-backup-code textarea').inputValue();
  await click(page, 'Activer la sauvegarde automatique');
  await expect(page.locator('.computer-backup summary small')).toContainText(/\d\d:\d\d/);
  const [download] = await Promise.all([page.waitForEvent('download'), click(page, 'Télécharger une copie')]);
  expect(download.suggestedFilename()).toMatch(/\.contribution$/);
  await click(page, 'Fermer');
  await page.reload();
  const names = ['Dossier initial', 'Dossier suivant', 'Dossier final'];
  for (const name of names) {
    const before = (await files()).at(-1);
    await click(page, 'Nouveau dossier');
    await page.getByLabel('Nom du dossier').fill(name);
    await click(page, 'Créer le dossier');
    await expect(page.getByText(name, { exact: true }).first()).toBeVisible();
    if (name === names.at(-1)) {
      // Sign out immediately, without waiting for the debounce timer.
      await page.locator('.user-card-btn').click();
      await page.locator('.user-dropdown-menu .danger').click();
      await expect(page.locator('.auth-form')).toBeVisible();
    }
    await expect.poll(async () => (await files()).at(-1)).not.toBe(before);
  }
  await expect.poll(async () => (await files()).length).toBe(3);
  const bytes = await page.evaluate(async name => {
    const directory = await (await navigator.storage.getDirectory()).getDirectoryHandle('QA');
    const file = await (await directory.getFileHandle(name)).getFile();
    return Array.from(new Uint8Array(await file.arrayBuffer()));
  }, (await files()).at(-1)!);
  const buffer = Buffer.from(bytes);
  expect(buffer.includes('Dossier final')).toBe(false);
  await page.context().close();

  const restore = async (fresh: Page, wrongKey = false) => {
    await open(fresh);
    await expect(fresh.getByText('Activer la sauvegarde automatique')).toHaveCount(0);
    await click(fresh, 'Restaurer');
    const panel = fresh.locator('.computer-backup');
    await panel.locator('input[type=file]').setInputFiles({ name: 'test.contribution', mimeType: 'application/octet-stream', buffer });
    const input = panel.locator('input[type=password]');
    if (wrongKey) {
      await input.fill('0'.repeat(64));
      await click(fresh, 'Restaurer le fichier');
      await expect(panel.getByRole('alert')).toContainText('Clé incorrecte');
    }
    await input.fill(key);
    await click(fresh, 'Restaurer le fichier');
  };
  const other = await start(false, 'other');
  await restore(other, true);
  await expect(other.locator('.computer-backup [role=alert]')).toContainText('autre compte');
  await expect(other.getByText(names[0], { exact: true })).toHaveCount(0);
  await other.context().close();

  const fresh = await start(false);
  const tab = await fresh.context().newPage();
  tab.on('pageerror', error => errors.push(error.message));
  tab.on('dialog', dialog => dialog.accept());
  await tab.goto(fresh.url(), { waitUntil: 'domcontentloaded' });
  await expect(tab.locator('.offline-sync-card')).toBeVisible();
  await fresh.context().setOffline(true);
  await Promise.all([restore(fresh), restore(tab)]);
  await expect.poll(async () => Promise.all([fresh, tab].map(p =>
    p.locator('.computer-backup [role=status]').textContent()
  )).then(messages => messages.sort())).toEqual(['Sauvegarde déjà restaurée.', 'Sauvegarde restaurée.']);
  await tab.close();
  await click(fresh, 'Fermer');
  await expect(fresh.locator('.offline-notice')).toContainText('3 modifications');
  await fresh.context().setOffline(false);
  await fresh.reload();
  for (const name of names) await expect(fresh.getByText(name, { exact: true }).first()).toBeVisible();
  expect(accepted).toHaveLength(0);
  restricted = false;
  await fresh.locator('.offline-sync-card').click();
  await click(fresh, 'Actualiser maintenant');
  await click(fresh, 'Fermer');
  await expect(fresh.locator('.sidebar-mode')).toHaveText('Données synchronisées');
  await fresh.reload();
  await restore(fresh);
  await expect(fresh.getByText('Sauvegarde déjà restaurée.')).toBeVisible();
  await click(fresh, 'Actualiser maintenant');
  await click(fresh, 'Fermer');
  await expect(fresh.locator('.sidebar-mode')).toHaveText('Données synchronisées');
  expect(accepted.map(row => row.name)).toEqual(names);
  expect(new Set(accepted.map(row => row.id)).size).toBe(3);
  expect(errors).toEqual([]);
  await fresh.context().close();
});
