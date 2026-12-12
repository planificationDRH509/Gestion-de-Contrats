import { expect, test } from '@playwright/test';
import { getFiscalYearForDate } from '../../src/lib/contractDateFilters';

test('removes a shared tag across pages only from selected contracts that carry it', async ({ page }) => {
  const now = new Date();
  const workspaceId = 'workspace_default';
  const actor = { id: 'tag-user', workspaceId, username: 'test', name: 'Test', role: 'admin', taskSessionToken: 'fixture' };
  const [urgent, archive] = ['Urgent', 'Archives'].map(name => ({
    id: name.toLowerCase(), workspaceId, name, color: '#475569', createdAt: now.toISOString(), updatedAt: now.toISOString()
  }));
  const contracts = Array.from({ length: 26 }, (_, index) => {
    const date = new Date(now.getTime() - index * 60_000).toISOString();
    return {
      id: String(index), workspaceId, createdBy: actor.id, firstName: 'Marie', lastName: 'Jean ' + index,
      createdAt: date, updatedAt: date, status: 'saisie', nif: String(1234567800 + index),
      annee_fiscale: getFiscalYearForDate(now), durationMonths: 6, salaryNumber: 35000,
      tags: index === 0 ? [urgent, archive] : [1, 25].includes(index) ? [urgent] : []
    };
  });
  const db = {
    contracts, tags: [urgent, archive],
    contractTags: contracts.flatMap(c => c.tags.map(t => ({ contractId: c.id, tagId: t.id, createdAt: c.createdAt })))
  };
  await page.addInitScript(({ actor, db }) => {
    Object.defineProperty(navigator, 'onLine', { get: () => false });
    localStorage.setItem('contribution_auth', JSON.stringify(actor));
    localStorage.setItem('contribution_last_activity', String(Date.now()));
    if (!sessionStorage.getItem('seeded-tags')) {
      localStorage.setItem('contribution_local_db', JSON.stringify(db));
      sessionStorage.setItem('seeded-tags', '1');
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

  const manageTags = page.getByRole('button', { name: 'Gérer les tags de la sélection' });
  await manageTags.click();
  const menu = page.getByRole('menu');
  await expect(menu.getByRole('button', { name: 'Retirer Archives' })).toBeVisible();
  await expect(menu.getByRole('button', { name: 'Ajouter Urgent' })).toBeVisible();
  await menu.getByRole('button', { name: 'Retirer Urgent' }).click();
  await expect(page.getByText('Tag « Urgent » retiré de 2 contrats.')).toBeVisible();
  await expect(checkbox(25)).toBeChecked();
  await expect(card(25)).not.toContainText('Urgent');

  await page.setViewportSize({ width: 390, height: 844 });
  await manageTags.click();
  await expect(menu.getByRole('button', { name: 'Retirer Urgent' })).toHaveCount(0);
  await expect(menu.getByRole('button', { name: 'Ajouter Urgent' })).toBeEnabled();
  await expect(menu.getByRole('button', { name: 'Retirer Archives' })).toBeVisible();
  await menu.getByRole('button', { name: 'Ajouter Archives' }).click();
  await expect(page.getByText('Tag « Archives » ajouté à 2 contrats.')).toBeVisible();
  await manageTags.click();
  await expect(menu.getByRole('button', { name: 'Ajouter Archives' })).toHaveCount(0);
  await expect(menu.getByRole('button', { name: 'Retirer Archives' })).toBeVisible();
  await page.reload();
  await expect(card(25)).toBeVisible();
  await page.getByRole('button', { name: 'Première page' }).click();
  await expect(card(0)).toContainText('Archives');
  await expect(card(0)).not.toContainText('Urgent');
  await expect(card(1)).toContainText('Urgent');
  await expect(card(1)).not.toContainText('Archives');
  await expect(card(2)).toContainText('Archives');
  await expect(card(2)).not.toContainText('Urgent');
});
