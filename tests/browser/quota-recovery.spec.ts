import { expect, test } from '@playwright/test';

test('keeps edits through reload and two restrictions, then replays only outstanding writes', async ({ page }) => {
  const baseTime = Date.now();
  const requests: string[] = [];
  const attempts: { id: string; name: string }[] = [];
  const accepted: { id: string; name: string }[] = [];
  let restricted = false;
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.clock.setFixedTime(baseTime);
  await page.addInitScript(() => {
    if (localStorage.getItem('contribution_auth')) return;
    const workspaceId = 'workspace_default';
    const now = new Date().toISOString();
    localStorage.setItem('contribution_auth', JSON.stringify({
      id: 'quota', username: 'admin', name: 'Test', workspaceId, role: 'admin', taskSessionToken: 'fixture'
    }));
    localStorage.setItem('contribution_last_activity', String(Date.now()));
    localStorage.setItem('contribution_local_db', JSON.stringify({
      workspaces: [{ id: workspaceId, name: 'Test', createdAt: now, updatedAt: now }],
      contracts: [], applicants: [], dossiers: [], tags: [], contractTags: [], printJobs: [], outbox: [],
      contractLists: [], cachedListWorkspaces: [workspaceId],
      syncMetadata: { [workspaceId]: { snapshotVersion: 1, remoteRevision: 'v2:test:1',
        lastFullSyncedAt: now, lastTrashSyncedAt: now, lastSyncedAt: now } }
    }));
  });
  await page.route('**/*.supabase.co/**', async route => {
    const request = route.request();
    const url = new URL(request.url());
    const table = url.pathname.split('/').at(-1)!;
    requests.push(table);
    const refuse = () => route.fulfill({ status: 402, json: { message: 'exceed_egress_quota' } });
    if (restricted) return refuse();
    let data: unknown = [];
    if (table === 'app_users') data = { role: 'admin', is_suspended: false };
    if (table === 'read_restriction_snapshot') data = { revision: 'empty', rows: [] };
    if (table === 'dossiers' && request.method() === 'POST') {
      const row = request.postDataJSON();
      attempts.push({ id: row.id, name: row.name });
      // Block during the first upload, then again halfway through recovery.
      if (attempts.length === 1 || attempts.length === 3) {
        restricted = true;
        return refuse();
      }
      accepted.push({ id: row.id, name: row.name });
      data = { ...row, created_at: row.modified_at, updated_at: row.modified_at };
    }
    if (table === 'offline_workspace_changes') {
      data = { cursor: 'v2:test:2', more: false, changes: request.postDataJSON().p_cursor === 'v2:test:1'
        ? [['dossiers', 'remote', { id: 'remote', workspace_id: 'workspace_default', name: 'Ajout distant',
          created_by: 'quota', created_at: '2026-12-01', updated_at: '2026-12-01' }]] : [] };
    }
    await route.fulfill({ json: data });
  });
  await page.goto('http://127.0.0.1:5179/app/dossiers');
  const status = page.locator('.offline-sync-card');
  const pending = page.locator('.offline-notice');
  const create = async (name: string) => {
    await page.getByRole('button', { name: 'Nouveau dossier', exact: true }).first().click();
    await page.getByLabel('Nom du dossier').fill(name);
    await page.getByRole('button', { name: 'Créer le dossier', exact: true }).click();
    await expect(page.getByText(name, { exact: true }).first()).toBeVisible();
  };
  const retry = async () => {
    await status.click();
    const modal = page.getByRole('dialog', { name: 'Synchronisation' });
    await expect(modal.getByRole('article')).toHaveCount(0);
    await modal.getByRole('button', { name: 'Actualiser maintenant' }).click();
    await modal.getByRole('button', { name: 'Fermer' }).click();
  };
  await create('Dossier initial');
  await expect(pending).toContainText('1 modification');
  const count = requests.length;
  await create('Dossier suivant');
  await expect(pending).toContainText('2 modifications');
  await page.reload();
  await expect(pending).toContainText('2 modifications');
  await expect(page.getByText('Dossier initial', { exact: true }).first()).toBeVisible();
  await expect(page.getByText('Dossier suivant', { exact: true }).first()).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  expect(requests.length).toBe(count);
  await retry();
  expect(requests.slice(count)).toEqual(['app_users']);
  await expect(pending).toContainText('2 modifications');
  restricted = false;
  // Advance the deadline without letting the test session lock from inactivity.
  await page.clock.setFixedTime(baseTime + 30 * 60_000 + 1);
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect.poll(() => attempts.length).toBe(3);
  await expect(pending).toContainText('1 modification');
  expect(attempts[1]).toEqual(attempts[0]);
  expect(accepted).toEqual([attempts[0]]);
  expect(requests).not.toContain('offline_workspace_changes');
  restricted = false;
  await retry();
  await expect(status).toContainText('Disponible hors ligne');
  await expect(page.locator('.sidebar-mode')).toHaveText('Données synchronisées');
  await expect(page.getByText('Ajout distant', { exact: true }).first()).toBeVisible();
  await page.reload();
  for (const name of ['Dossier initial', 'Dossier suivant', 'Ajout distant']) {
    await expect(page.getByText(name, { exact: true }).first()).toBeVisible();
  }
  expect(attempts[3]).toEqual(attempts[2]);
  expect(accepted.map(row => row.name)).toEqual(['Dossier initial', 'Dossier suivant']);
  expect(new Set(accepted.map(row => row.id)).size).toBe(2);
  expect(requests).not.toContain('contrat');
  expect(errors).toEqual([]);
});
