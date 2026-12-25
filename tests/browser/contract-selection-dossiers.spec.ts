import { expect, test, type Page } from '@playwright/test';
import { getFiscalYearForDate } from '../../src/lib/contractDateFilters';

async function setup(page: Page) {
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
  return { card, checkbox };
}

test('removes a dossier only from its selected contracts across pages', async ({ page }) => {
  const { card, checkbox } = await setup(page);
  await checkbox(0).check();
  await checkbox(2).check();
  await page.getByRole('button', { name: 'Suivant', exact: true }).click();
  await checkbox(25).check();

  const changeDossier = page.getByRole('button', { name: 'Changer le dossier de la sélection' });
  await expect(page.getByRole('button', { name: 'Actions de la sélection' })).toHaveCount(0);
  await changeDossier.click();
  const menu = page.getByRole('dialog', { name: 'Déplacer 3 contrats' });
  await expect(menu.getByRole('button', { name: 'Retirer du dossier Archives' })).toBeVisible();
  await expect(menu.getByRole('button', { name: 'Retirer de tous les dossiers' })).toBeEnabled();
  await menu.getByRole('button', { name: 'Retirer du dossier Campagne' }).click();
  await expect(menu).toBeHidden();
  await expect(page.locator('.selection-counter-toggle')).toHaveText('3 sélectionnés');
  await expect(checkbox(25)).toBeChecked();
  await expect(card(25)).not.toContainText('Campagne');

  await page.setViewportSize({ width: 1024, height: 844 });
  await changeDossier.click();
  await expect(menu.getByRole('button', { name: 'Retirer du dossier Campagne' })).toHaveCount(0);
  await expect(menu.getByRole('button', { name: 'Retirer du dossier Archives' })).toBeEnabled();
  await expect(menu.getByRole('button', { name: 'Retirer de tous les dossiers' })).toHaveCount(0);
  await expect(menu.getByRole('searchbox')).toBeVisible();
  expect(await menu.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await page.reload();
  await expect(card(25)).toBeVisible();
  await page.getByLabel('Aller à la page', { exact: true }).selectOption('1');
  await expect(card(0)).not.toContainText('Campagne');
  await expect(card(1)).toContainText('Campagne');
  await expect(card(2)).toContainText('Archives');
});

test('creates a subfolder, assigns the selection immediately and finds the path on another card', async ({ page }) => {
  const { card, checkbox } = await setup(page);
  await checkbox(0).check();
  await page.getByRole('button', { name: 'Suivant', exact: true }).click();
  await checkbox(25).check();
  await page.getByRole('button', { name: 'Changer le dossier de la sélection' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Créer un dossier' }).click();
  await dialog.getByLabel('Nom du dossier').fill('Équipe de suivi');
  await dialog.getByRole('combobox', { name: /Dossier parent/ }).selectOption('campagne');
  await dialog.getByRole('button', { name: 'Créer le sous-dossier' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(card(25)).toContainText('Campagne / Équipe de suivi');
  await page.getByLabel('Aller à la page', { exact: true }).selectOption('1');
  await expect(card(0)).toContainText('Campagne / Équipe de suivi');
  await expect(checkbox(0)).toBeChecked();
  await expect(card(1).getByRole('button', { name: 'Filtrer par dossier' })).toHaveText('Campagne');
  await card(2).getByRole('button', { name: 'Filtrer par dossier' }).dblclick();
  await dialog.getByRole('searchbox').fill('equipe');
  await dialog.getByRole('button', { name: 'Campagne / Équipe de suivi', exact: true }).click();
  await expect(card(2)).toContainText('Campagne / Équipe de suivi');
  await expect(card(1)).not.toContainText('Équipe de suivi');
});

test('opens the requested dossier for a new contract and keeps the usual entry mode', async ({ page }) => {
  await setup(page);
  await page.evaluate(() => localStorage.setItem('new_contract_entry_mode', 'sheet'));
  await page.goto('http://127.0.0.1:5179/app/contrats/nouveau?dossierId=campagne');
  const dossier = page.getByRole('combobox', { name: 'Dossier facultatif' });
  await expect(dossier).toHaveValue('campagne');
  await page.getByRole('button', { name: 'Créer un dossier' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Nom du dossier').fill('Service');
  await dialog.getByRole('combobox', { name: /Dossier parent/ }).selectOption('campagne');
  await dialog.getByRole('button', { name: 'Créer le sous-dossier' }).click();
  await expect(dossier.locator('option:checked')).toHaveText('Campagne / Service');
  const banner = page.getByRole('status', { name: 'Dossier de création' });
  await expect(banner).toHaveText('Campagne / Service');
  await page.getByRole('button', { name: /Tableur/ }).click();
  await expect(banner).toHaveText('Campagne / Service');
  await page.getByRole('button', { name: 'Valeurs par défaut' }).click();
  await expect(page.getByRole('switch', { name: 'Activer dossier par défaut' })).toBeChecked();
  await page.getByLabel('Dossier par défaut', { exact: true }).selectOption('archives');
  await expect(banner).toHaveText('Archives');
  await page.getByRole('button', { name: /Formulaire/ }).click();
  await expect(dossier).toHaveValue('archives');
  await expect(banner).toHaveText('Archives');
  await dossier.selectOption('');
  await page.getByRole('button', { name: /Tableur/ }).click();
  await expect(banner).toHaveCount(0);
  await expect(page.getByRole('switch', { name: 'Activer dossier par défaut' })).not.toBeChecked();
  await page.getByRole('switch', { name: 'Activer dossier par défaut' }).check();
  await expect(banner).toHaveText('Archives');
  await page.goto('http://127.0.0.1:5179/app/contrats/nouveau?dossierId=campagne');
  await expect(dossier).toHaveValue('campagne');
  await expect(banner).toHaveText('Campagne');
  expect(await page.evaluate(() => localStorage.getItem('new_contract_entry_mode'))).toBe('sheet');
});
