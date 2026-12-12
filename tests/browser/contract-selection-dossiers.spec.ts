import { expect, test } from '@playwright/test';
import { getFiscalYearForDate } from '../../src/lib/contractDateFilters';

test('removes a dossier only from its selected contracts across pages', async ({ page }) => {
  const now = new Date();
  const workspaceId = 'workspace_default';
  const actor = { id: 'dossier-user', workspaceId, username: 'test', name: 'Test', role: 'admin', taskSessionToken: 'fixture' };
  const dossiers = ['Campagne', 'Archives'].map(name => ({
    id: name.toLowerCase(), name, workspaceId, status: 'active', priority: 'normal',
    createdBy: actor.id, createdAt: now.toISOString(), updatedAt: now.toISOString()
  }));
  const contracts = Array.from({ length: 26 }, (_, index) => {
    const date = new Date(now.getTime() - index * 60_000).toISOString();
    return {
      id: String(index), workspaceId, createdBy: actor.id, firstName: 'Marie', lastName: 'Jean ' + index,
      createdAt: date, updatedAt: date, status: 'saisie', nif: String(1234567800 + index),
      annee_fiscale: getFiscalYearForDate(now), durationMonths: 6, salaryNumber: 35000,
      dossierId: [0, 1, 25].includes(index) ? 'campagne' : index === 2 ? 'archives' : null
    };
  });
  const db = { contracts, dossiers };
  await page.addInitScript(({ actor, db }) => {
    Object.defineProperty(navigator, 'onLine', { get: () => false });
    localStorage.setItem('contribution_auth', JSON.stringify(actor));
    localStorage.setItem('contribution_last_activity', String(Date.now()));
    if (!sessionStorage.getItem('seeded-dossiers')) {
      localStorage.setItem('contribution_local_db', JSON.stringify(db));
      sessionStorage.setItem('seeded-dossiers', '1');
    }
  }, { actor, db });
  await page.route('**/*.supabase.co/**', route => route.abort('internetdisconnected'));
  await page.goto('http://127.0.0.1:5179/app/contrats');
  const checkbox = (index: number) => page.getByRole('checkbox', { name: 'Sélectionner Marie Jean ' + index, exact: true });
  const card = (index: number) => page.locator('.contracts-row').filter({ has: checkbox(index) });
  await checkbox(0).check();
  await checkbox(2).check();
  await page.getByRole('button', { name: 'Suivant', exact: true }).click();
  await checkbox(25).check();

  const changeDossier = page.getByRole('button', { name: 'Changer le dossier de la sélection' });
  await expect(page.getByRole('button', { name: 'Actions de la sélection' })).toHaveCount(0);
  await changeDossier.click();
  const menu = page.getByRole('menu');
  await expect(menu.getByRole('button', { name: 'Retirer du dossier Archives' })).toBeVisible();
  await menu.getByRole('button', { name: 'Retirer du dossier Campagne' }).click();
  await expect(checkbox(25)).toBeChecked();
  await expect(card(25)).not.toContainText('Campagne');

  await page.setViewportSize({ width: 390, height: 844 });
  await changeDossier.click();
  await expect(menu.getByRole('button', { name: 'Retirer du dossier Campagne' })).toHaveCount(0);
  await expect(menu.getByRole('button', { name: 'Retirer du dossier Archives' })).toBeEnabled();
  await page.reload();
  await expect(card(25)).toBeVisible();
  await page.getByRole('button', { name: 'Première page' }).click();
  await expect(card(0)).not.toContainText('Campagne');
  await expect(card(1)).toContainText('Campagne');
  await expect(card(2)).toContainText('Archives');
});
