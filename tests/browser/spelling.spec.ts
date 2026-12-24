import { expect, test } from '@playwright/test';

test('Orthographe compare les libellés de tous les exercices sans modifier les contrats', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'onLine', { get: () => false });
    const workspaceId = 'workspace_default';
    const now = new Date().toISOString();
    const contracts = Array.from({ length: 13 }, (_, i) => ({
      id: 'spelling-' + i, workspaceId, createdBy: i === 1 ? 'colleague' : 'spelling',
      nif: String(1234567800 + i), firstName: 'Marie', lastName: 'TEST', status: 'saisie',
      position: i < 3 ? 'Medecin' : 'Médecin',
      assignment: i < 2 ? 'Hopital Sainte-Marie' : 'Hôpital Sainte-Marie',
      annee_fiscale: i === 1 ? '2024-2025' : '2025-2026', salaryNumber: 35000,
      createdAt: now, updatedAt: now, deletedAt: i === 0 ? now : null
    }));
    contracts.push({ ...contracts[1], id: "elsewhere", workspaceId: "another" });
    localStorage.setItem('contribution_auth', JSON.stringify({
      id: 'spelling', name: 'Test', username: 'admin', role: 'admin', workspaceId, taskSessionToken: 'fixture'
    }));
    localStorage.setItem('contribution_last_activity', String(Date.now()));
    localStorage.setItem('contribution_local_db', JSON.stringify({
      contracts, syncMetadata: { [workspaceId]: { snapshotVersion: 1, lastFullSyncedAt: now, lastSyncedAt: now } }
    }));
    localStorage.setItem('contribution_salary_grid_v1:remote', '[]');
    localStorage.setItem('contribution_suggestions_db:' + workspaceId + ':positions', '[]');
    localStorage.setItem('contribution_suggestions_db:' + workspaceId + ':institutions', '[]');
  });
  const reads: string[] = [];
  await page.route('**/*.supabase.co/**', route => {
    const path = new URL(route.request().url()).pathname;
    if (/\/(contrat|autocompletion|read_salary_grid|offline_workspace_changes)$/.test(path)) reads.push(path);
    return route.abort('internetdisconnected');
  });
  await page.goto('http://127.0.0.1:5179/app/parametres');
  await page.getByRole('link', { name: /Orthographe/ }).click();
  await expect(page).toHaveURL(/\/app\/parametres\/orthographe$/);

  const rows = page.locator('tbody tr');
  const job = rows.filter({ hasText: 'Medecin' });
  const hospital = rows.filter({ hasText: 'Hopital Sainte-Marie' });
  await expect(job).toContainText('Médecin');
  await expect(job.locator('td').first().locator('small')).toHaveText('2 contrats');
  await expect(hospital).toContainText('Hôpital Sainte-Marie');
  await expect(hospital.locator('td').first().locator('small')).toHaveText('1 contrat');
  await expect(hospital.locator('td').nth(1).locator('small')).toHaveText('11 contrats');
  await expect(page.getByRole('button', { name: /Appliquer|Corriger|Modifier/ })).toHaveCount(0);

  await page.getByRole('button', { name: /Fonctions\s*1/ }).click();
  await expect(hospital).toHaveCount(0);
  await expect(job).toBeVisible();
  await page.getByRole('button', { name: /Institutions\s*1/ }).click();
  await expect(job).toHaveCount(0);
  await expect(hospital).toBeVisible();
  const search = page.getByRole('searchbox', { name: /Rechercher/ });
  await search.fill('introuvable');
  await expect(hospital).toHaveCount(0);
  await search.fill('sainte-marie');
  await expect(hospital).toBeVisible();
  const draft = await page.evaluate(async () => {
    const { loadDb } = await import('/src/data/local/localDb.ts');
    const db = loadDb();
    const contract = db.contracts.find(row => row.id === 'spelling-1')!;
    return [contract.position, contract.assignment, db.outbox.length];
  });
  expect(draft).toEqual(['Medecin', 'Hopital Sainte-Marie', 0]);
  await search.fill('');
  await page.evaluate(() => {
    localStorage.removeItem('contribution_salary_grid_v1:remote');
    localStorage.setItem('contribution_suggestions_db:workspace_default:institutions',
      JSON.stringify([{ id: 'test', label: 'Centre de sante du Nord', order: 0 }]));
    window.dispatchEvent(new CustomEvent('contribution-offline-sync', { detail: { external: true } }));
  });
  await expect(page.getByText('Données locales incomplètes')).toBeVisible();
  await expect(rows.filter({ hasText: 'Centre de sante du Nord' })).toContainText('Centre de santé du Nord');
  expect(reads).toEqual([]);
});
