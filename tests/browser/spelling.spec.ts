import { expect, test, type Page } from '@playwright/test';

async function openReport(page: Page, role: 'admin' | 'reader' = 'admin') {
  await page.addInitScript(role => {
    Object.defineProperty(navigator, 'onLine', { get: () => false });
    const workspaceId = 'workspace_default';
    const now = new Date().toISOString();
    const nif = (i: number) => '123-456-78' + Math.floor(i / 10) + '-' + i % 10;
    const contracts = Array.from({ length: 13 }, (_, i) => ({
      id: 'spelling-' + i, workspaceId, createdBy: i === 1 ? 'colleague' : 'spelling',
      applicantId: nif(i), nif: nif(i), firstName: 'Marie', lastName: 'TEST',
      status: i === 1 ? 'imprime' : i === 2 ? 'correction' : 'saisie',
      gender: 'Femme', durationMonths: 6, address: 'Delmas',
      position: i < 3 ? 'Medecin' : 'Médecin',
      assignment: i < 2 ? 'Hopital Sainte-Marie' : 'Hôpital Sainte-Marie',
      annee_fiscale: i === 1 ? '2024-2025' : '2025-2026', salaryNumber: i === 1 ? 42000 : 35000,
      createdAt: now, updatedAt: now, deletedAt: i === 0 ? now : null
    }));
    contracts.push({ ...contracts[1], id: "elsewhere", workspaceId: "another" });
    localStorage.setItem('contribution_auth', JSON.stringify({
      id: 'spelling', name: 'Test', username: role, role, workspaceId, taskSessionToken: 'fixture'
    }));
    localStorage.setItem('contribution_last_activity', String(Date.now()));
    if (!sessionStorage.getItem('seeded')) {
      localStorage.setItem('contribution_local_db', JSON.stringify({
        contracts, cachedListWorkspaces: [workspaceId],
        syncMetadata: { [workspaceId]: { snapshotVersion: 1, lastFullSyncedAt: now, lastSyncedAt: now } }
      }));
      sessionStorage.setItem('seeded', '1');
    }
    localStorage.setItem('contribution_salary_grid_v1:remote', '[]');
    localStorage.setItem('contribution_suggestions_db:' + workspaceId + ':positions', '[]');
    localStorage.setItem('contribution_suggestions_db:' + workspaceId + ':institutions', '[]');
  }, role);
  const reads: string[] = [];
  await page.route('**/*.supabase.co/**', route => {
    const path = new URL(route.request().url()).pathname;
    if (/\/(contrat|autocompletion|read_salary_grid|offline_workspace_changes)$/.test(path)) reads.push(path);
    return route.abort('internetdisconnected');
  });
  await page.goto('http://127.0.0.1:5179/app/parametres');
  await page.getByRole('link', { name: /Orthographe/ }).click();
  await expect(page).toHaveURL(/\/app\/parametres\/orthographe$/);
  return reads;
}

async function snapshot(page: Page) {
  return page.evaluate(async () => {
    const { loadDb } = await import('/src/data/local/localDb.ts');
    const db = loadDb();
    const contracts = Object.fromEntries(db.contracts.map(c => [c.id, {
      workspace: c.workspaceId, year: c.annee_fiscale, deletedAt: c.deletedAt, status: c.status,
      position: c.position, assignment: c.assignment, salary: c.salaryNumber, salaryText: c.salaryText
    }]));
    return { contracts, pending: db.outbox.length };
  });
}

test('Orthographe compare les libellés de tous les exercices sans modifier les contrats', async ({ page }) => {
  const reads = await openReport(page);
  const rows = page.locator('tbody tr');
  const job = rows.filter({ hasText: 'Medecin' });
  const hospital = rows.filter({ hasText: 'Hopital Sainte-Marie' });
  await expect(job).toContainText('Médecin');
  await expect(job.locator('td').first().locator('small')).toHaveText('2 contrats');
  await expect(hospital).toContainText('Hôpital Sainte-Marie');
  await expect(hospital.locator('td').first().locator('small')).toHaveText('1 contrat');
  await expect(hospital.locator('td').nth(1).locator('small')).toHaveText('11 contrats');
  const before = await snapshot(page);
  expect(before.pending).toBe(0);
  expect(before.contracts['spelling-1']).toMatchObject({ position: 'Medecin', assignment: 'Hopital Sainte-Marie' });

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
  expect(await snapshot(page)).toEqual(before);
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

test('Appliquer corrige la fonction sur deux exercices après confirmation et conserve les salaires', async ({ page }) => {
  const reads = await openReport(page);
  const job = page.locator('tbody tr').filter({ hasText: 'Medecin' });
  const apply = job.getByRole('button', { name: /Appliquer/ });
  const dialog = page.getByRole('dialog', { name: 'Appliquer la correction ?' });
  await expect(apply).toBeVisible();
  const before = await snapshot(page);
  expect(before.contracts['spelling-0'].deletedAt).toBeTruthy();
  expect(before.contracts.elsewhere.workspace).toBe('another');
  expect(before.contracts['spelling-1']).toMatchObject({ position: 'Medecin', year: '2024-2025', salary: 42000 });
  expect(before.contracts['spelling-2']).toMatchObject({ position: 'Medecin', year: '2025-2026', salary: 35000 });
  await apply.click();
  await expect(dialog.getByRole('checkbox', { name: /contrats/i })).toBeChecked();
  await expect(dialog).not.toContainText('à réimprimer');
  await expect(dialog.getByRole('checkbox', { checked: true })).toHaveCount(1);
  expect(await snapshot(page)).toEqual(before);
  await dialog.getByRole('button', { name: 'Annuler' }).click();
  await expect(dialog).toBeHidden();
  expect(await snapshot(page)).toEqual(before);

  await apply.click();
  await dialog.getByRole('button', { name: 'Confirmer' }).click();
  await expect(dialog).toBeHidden();
  const expected = structuredClone(before.contracts);
  expected['spelling-1'].position = 'Médecin';
  expected['spelling-2'].position = 'Médecin';
  for (const reload of [false, true]) {
    if (reload) await page.reload();
    await expect(page.locator('tbody tr').filter({ hasText: 'Hopital Sainte-Marie' })).toBeVisible();
    await expect(job).toHaveCount(0);
    // Compare every contract, including the trashed one and the second workspace.
    expect((await snapshot(page)).contracts).toEqual(expected);
  }
  expect(reads).toEqual([]);
});

test('la sélection à travers les filtres corrige ensemble fonction et institution hors ligne', async ({ page }) => {
  const reads = await openReport(page);
  const job = page.getByRole('checkbox', { name: 'Sélectionner Medecin', exact: true });
  const hospital = page.getByRole('checkbox', { name: 'Sélectionner Hopital Sainte-Marie', exact: true });
  const visible = page.getByRole('checkbox', { name: 'Sélectionner les corrections visibles' });
  const all = page.getByRole('button', { name: /Tout\s*2/ });
  const apply = page.getByRole('button', { name: 'Appliquer (2)', exact: true });
  const dialog = page.getByRole('dialog', { name: 'Appliquer 2 corrections ?' });
  await expect(visible).toBeVisible();
  await expect(visible).not.toBeChecked();
  const before = await snapshot(page);
  expect(before.contracts['spelling-1'].status).toBe('imprime');
  expect(before.contracts['spelling-2'].status).toBe('correction');

  await job.check();
  await expect(visible).toBeChecked({ indeterminate: true });
  await page.getByRole('button', { name: /Institutions\s*1/ }).click();
  await expect(job).toHaveCount(0);
  await expect(visible).not.toBeChecked();
  await visible.check();
  await expect(hospital).toBeChecked();
  await expect(apply).toBeVisible();
  await visible.uncheck();
  await all.click();
  await expect(job).toBeChecked();
  await expect(hospital).not.toBeChecked();
  await expect(visible).toBeChecked({ indeterminate: true });
  await visible.check();
  await expect(job).toBeChecked();
  await expect(hospital).toBeChecked();

  await apply.click();
  for (const label of ['Medecin', 'Médecin', 'Hopital Sainte-Marie', 'Hôpital Sainte-Marie']) {
    await expect(dialog).toContainText(label);
  }
  await expect(dialog).not.toContainText('à réimprimer');
  await dialog.getByRole('button', { name: 'Annuler' }).click();
  await expect(dialog).toBeHidden();
  await expect(job).toBeChecked();
  await expect(hospital).toBeChecked();
  expect(await snapshot(page)).toEqual(before);

  await apply.click();
  await dialog.getByRole('button', { name: 'Confirmer' }).click();
  await expect(dialog).toBeHidden();
  const expected = structuredClone(before.contracts);
  expected['spelling-1'].position = 'Médecin';
  expected['spelling-1'].assignment = 'Hôpital Sainte-Marie';
  expected['spelling-2'].position = 'Médecin';
  for (const reload of [false, true]) {
    if (reload) await page.reload();
    await expect(page.getByText('Aucune faute repérée')).toBeVisible();
    await expect(page.getByRole('button', { name: /Appliquer/ })).toHaveCount(0);
    await expect(page.getByRole('checkbox', { checked: true })).toHaveCount(0);
    expect((await snapshot(page)).contracts).toEqual(expected);
  }
  expect(reads).toEqual([]);
});

test('une seule ligne cochée conserve aussi l’étape du contrat imprimé', async ({ page }) => {
  await openReport(page);
  const hospital = page.locator('tbody tr').filter({ hasText: 'Hopital Sainte-Marie' });
  const dialog = page.getByRole('dialog', { name: 'Appliquer la correction ?' });
  await hospital.getByRole('button', { name: 'Appliquer' }).click();
  await expect(dialog).toContainText('1 contrat à réimprimer');
  await dialog.getByRole('button', { name: 'Annuler' }).click();
  await hospital.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Appliquer (1)', exact: true }).click();
  await expect(dialog).toBeVisible();
  await expect(dialog).not.toContainText('à réimprimer');
  await dialog.getByRole('button', { name: 'Confirmer' }).click();
  await expect(dialog).toBeHidden();
  expect((await snapshot(page)).contracts['spelling-1']).toMatchObject({
    assignment: 'Hôpital Sainte-Marie', status: 'imprime'
  });
});

test('le lien de fusion ouvre le site dans un autre onglet et préserve la sélection', async ({ page, context }) => {
  await openReport(page);
  const url = 'https://contribution-fusion-affectations.ientier04.chatgpt.site/';
  await context.route(url, route => route.fulfill({ contentType: 'text/html', body: '<title>Fusion</title>' }));
  const choice = page.getByRole('checkbox', { name: 'Sélectionner Medecin', exact: true });
  await choice.check();
  const link = page.getByRole('link', { name: 'Fusion des affectations' });
  await expect(link).toHaveAttribute('href', url);
  const popup = page.waitForEvent('popup');
  await link.click();
  const site = await popup;
  await expect(site).toHaveURL(url);
  await site.close();
  await expect(choice).toBeChecked();
  expect((await snapshot(page)).pending).toBe(0);
});

test('un lecteur consulte les propositions sans action de correction', async ({ page }) => {
  await openReport(page, 'reader');
  await expect(page.locator('tbody tr').filter({ hasText: 'Medecin' })).toBeVisible();
  await expect(page.getByRole('button', { name: /Appliquer|Corriger|Modifier/ })).toHaveCount(0);
  await expect(page.getByRole('checkbox')).toHaveCount(0);
  expect((await snapshot(page)).pending).toBe(0);
});
