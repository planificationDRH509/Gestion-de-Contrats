import { expect, test, type Page } from '@playwright/test';
import { getFiscalYearForDate } from '../../src/lib/contractDateFilters';

async function openHistory(page: Page, role = 'admin') {
  const now = new Date();
  const workspaceId = 'workspace_default';
  const actor = { id: 'history-user', workspaceId, username: 'test', name: 'Test', role, taskSessionToken: 'fixture' };
  const contracts = ['Jean', 'Paul', 'Louis', 'David'].map((lastName, index) => ({
    id: String(index), workspaceId, createdBy: actor.id, firstName: 'Marie', lastName, position: 'Analyste',
    createdAt: now.toISOString(), updatedAt: now.toISOString(), status: index === 3 ? 'liste' : 'saisie',
    nif: String(1234567800 + index), annee_fiscale: getFiscalYearForDate(now), durationMonths: 6, salaryNumber: 35000
  }));
  const db = { contracts, contractLists: [{ id: 'locked', workspaceId, members: [contracts[3]], durationMonths: 6,
    createdAt: now.toISOString(), version: 1, history: [], sealedAt: null }] };
  const entries = [0, 1, 2, 1, 3, 4, 5].map((index, i) => ({
    id: 'entry-' + i, contractId: index === 5 ? 'manual-5' : String(index),
    batchId: i < 2 ? 'first' : i === 2 ? 'single' : i < 6 ? 'second' : undefined,
    printedAt: now.toISOString(), firstName: 'Marie', lastName: contracts[index]?.lastName ?? (i === 5 ? 'Absente' : 'Manuelle'),
    position: 'Analyste', nif: contracts[index]?.nif, partial: i < 2
  }));
  const key = 'contribution_print_history:' + actor.id + ':' + workspaceId;
  await page.addInitScript(({ actor, db, entries, key }) => {
    Object.defineProperty(navigator, 'onLine', { get: () => false });
    localStorage.setItem('contribution_auth', JSON.stringify(actor));
    localStorage.setItem('contribution_last_activity', String(Date.now()));
    if (!sessionStorage.getItem('history-seeded')) {
      localStorage.setItem('contribution_local_db', JSON.stringify(db));
      localStorage.setItem(key, JSON.stringify(entries));
      sessionStorage.setItem('history-seeded', '1');
    }
  }, { actor, db, entries, key });
  await page.route('**/*.supabase.co/**', route => route.abort('internetdisconnected'));
  await page.goto('http://127.0.0.1:5179/app/contrats/historique-impressions');
  const history = page.locator('.print-history-page');
  await expect(history.locator('.history-page-row')).toHaveCount(4);
  return { history, entries, key, dialog: page.getByRole('dialog', { name: 'Changer l’étape' }) };
}

test('changes one printed contract, a subset and a whole batch, keeping the print record intact', async ({ page }) => {
  const { history, entries, key, dialog } = await openHistory(page);
  const single = history.getByRole('button', { name: /Changer l’étape pour Marie Louis/ });
  const batch = history.getByRole('button', { name: /Changer l’étape pour Lot de 2 contrats/ });
  const target = dialog.getByRole('combobox', { name: 'Nouvelle étape' });
  const apply = dialog.getByRole('button', { name: /Appliquer/ });
  await single.click();
  await expect(dialog.getByRole('checkbox')).toHaveCount(0);
  await target.selectOption('saisie');
  await expect(apply).toBeDisabled();
  await target.selectOption('signe');
  await apply.click();
  await expect(single).toHaveText('Signé');
  await expect(batch).toHaveText('Saisie');

  await history.getByRole('searchbox').fill('Marie Jean');
  await batch.click();
  await expect(dialog.getByRole('checkbox', { name: 'Marie Jean' })).toBeChecked();
  await expect(dialog.getByRole('checkbox', { name: 'Marie Paul' })).not.toBeChecked();
  await expect(target.locator('option[value=impression_partiel]')).toHaveCount(0);
  await target.selectOption('correction');
  await apply.click();
  await expect(batch).toHaveText('Mixte');
  await history.getByRole('searchbox').clear();
  await batch.click();
  await expect(dialog.locator('.lists-candidate b')).toHaveText(['Correction', 'Saisie']);
  await target.selectOption('imprime');
  await expect(apply).toHaveText('Appliquer (2)');
  await apply.click();
  await expect(batch).toHaveText('Imprimé');
  await page.reload();
  await expect(batch).toHaveText('Imprimé');
  await expect(single).toHaveText('Signé');
  await expect(history.getByText('Partielle', { exact: true })).toBeVisible();
  expect(await page.evaluate(key => JSON.parse(localStorage.getItem(key)!), key)).toEqual(entries);
});

test('deduplicates overlapping prints and excludes missing, manual and listed contracts', async ({ page }) => {
  const { history, dialog } = await openHistory(page, 'controller');
  await expect(history.getByRole('button', { name: /Changer l’étape pour Marie Manuelle/ })).toHaveCount(0);
  await history.getByRole('button', { name: 'Changer l’étape', exact: true }).click();
  await expect(dialog.getByRole('checkbox', { name: 'Marie Paul' })).toHaveCount(1);
  await expect(dialog.getByRole('checkbox', { name: 'Marie David' })).toBeDisabled();
  await expect(dialog.getByRole('checkbox', { name: 'Marie Absente' })).toBeDisabled();
  await expect(dialog.getByText('Marie Manuelle')).toHaveCount(0);
  await dialog.getByRole('combobox').selectOption('correction');
  const apply = dialog.getByRole('button', { name: /Appliquer/ });
  await expect(apply).toHaveText('Appliquer (3)');
  await dialog.getByRole('checkbox', { name: 'Tout sélectionner' }).uncheck();
  await expect(apply).toBeDisabled();
  await dialog.getByRole('checkbox', { name: 'Marie Louis' }).check();
  await dialog.getByRole('checkbox', { name: 'Marie Paul' }).check();
  await expect(apply).toHaveText('Appliquer (2)');
  await apply.click();
  await expect(dialog).toBeHidden();
  await expect(history.locator('.history-step')).toHaveText(['—', 'Mixte', 'Correction', 'Mixte']);
  await history.getByRole('button', { name: /Changer l’étape pour Lot de 2 contrats/ }).click();
  await expect(dialog.locator('.lists-candidate b')).toHaveText(['Saisie', 'Correction']);
  await dialog.getByRole('combobox').selectOption('classe');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(history.getByRole('button', { name: /Changer l’étape pour Lot de 2 contrats/ })).toHaveText('Mixte');
});

test('does not offer a stage change without the permission', async ({ page }) => {
  const { history } = await openHistory(page, 'agent');
  await expect(history.locator('.history-step')).toHaveText(['—', 'Mixte', 'Saisie', 'Saisie']);
  await expect(history.getByRole('button', { name: /Changer l’étape/ })).toHaveCount(0);
});

test('ouvre uniquement le groupe choisi dans Contrats et ne le réactive pas au retour', async ({ page }, info) => {
  const { history, entries, key } = await openHistory(page);
  const selectGroup = (size: number) => history.getByRole('button', { name: 'Sélectionner dans Contrats · Lot de ' + size + ' contrats' });
  const counter = page.locator('.selection-counter-toggle');
  const rows = page.locator('.contracts-row');
  await expect(history.getByRole('button', { name: /Sélectionner dans Contrats/ })).toHaveCount(2);
  await expect(selectGroup(2)).toBeEnabled();
  await expect(selectGroup(3)).toHaveAttribute('title', 'Sélectionner dans Contrats (2 sur 3)');
  await page.screenshot({ path: info.outputPath('groupes.png') });
  await selectGroup(3).click();
  await expect(page).toHaveURL(/\/app\/contrats$/);
  await expect(counter).toHaveAttribute('aria-pressed', 'true');
  await expect(counter).toHaveText('2 sélectionnés');
  await expect(rows).toHaveCount(2);
  for (const name of ['Paul', 'David']) await expect(page.getByRole('checkbox', { name: 'Sélectionner Marie ' + name })).toBeChecked();
  await counter.click();
  await page.getByRole('searchbox', { name: /Rechercher par nom/ }).fill('Louis');
  await page.getByRole('checkbox', { name: 'Sélectionner Marie Louis' }).check();
  await expect(counter).toHaveText('3 sélectionnés 2 hors filtre');
  await page.getByRole('button', { name: /Historique d.Impressions/i }).click();
  await history.getByRole('searchbox').fill('Jean');
  await selectGroup(2).click();
  await expect(counter).toHaveAttribute('aria-pressed', 'true');
  await expect(counter).toHaveText('2 sélectionnés');
  await expect(rows).toHaveCount(2);
  for (const name of ['Jean', 'Paul']) await expect(page.getByRole('checkbox', { name: 'Sélectionner Marie ' + name })).toBeChecked();
  await counter.click();
  await expect(counter).toHaveText('2 sélectionnés 2 hors filtre');
  await expect(page.getByRole('checkbox', { name: 'Sélectionner Marie Louis' })).not.toBeChecked();
  await page.goBack();
  await expect(history).toBeVisible();
  await page.goForward();
  await expect(page.getByRole('button', { name: 'Reprendre les 2 contrats' })).toBeVisible();
  await expect(counter).toBeHidden();
  await page.reload();
  await expect(page.getByRole('searchbox', { name: /Rechercher par nom/ })).toHaveValue('Louis');
  await expect(page.locator('.selection-resume')).toHaveCount(0);
  await expect(counter).toBeHidden();
  expect(await page.evaluate(key => JSON.parse(localStorage.getItem(key)!), key)).toEqual(entries);
});
