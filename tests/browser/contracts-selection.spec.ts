import { expect, test } from '@playwright/test';
import { getFiscalYearForDate } from '../../src/lib/contractDateFilters';

test('selects the current page first and optionally all results in its scope', async ({ page }, testInfo) => {
  const now = new Date();
  const fiscalYear = getFiscalYearForDate(now);
  const user = { id: 'selection-user', workspaceId: 'workspace_default', name: 'Test', username: 'test', role: 'admin', taskSessionToken: 'fixture' };
  const names = ['Marie Jean', 'Paul Louis', 'Anne Pierre'];
  const contracts = Array.from({ length: 248 }, (_, index) => {
    const date = new Date(now.getTime() - index * 60_000).toISOString();
    const [firstName, lastName] = (names[index] ?? `Camille Exemple-${index}`).split(' ');
    return {
      id: `contract-${index}`, workspaceId: user.workspaceId,
      createdBy: index === 246 ? 'another-user' : user.id,
      firstName, lastName, gender: 'Femme', address: 'Delmas',
      position: index === 1 ? 'Infirmière' : 'Analyste', assignment: 'Direction générale',
      status: 'saisie', nif: String(1234567800 + index),
      annee_fiscale: index === 247 ? '2000-2001' : fiscalYear,
      durationMonths: 6, salaryNumber: 35000, createdAt: date, updatedAt: date
    };
  });
  await page.addInitScript(({ user, contracts }) => {
    Object.defineProperty(navigator, 'onLine', { get: () => false });
    localStorage.setItem('contribution_auth', JSON.stringify(user));
    localStorage.setItem('contribution_last_activity', String(Date.now()));
    localStorage.setItem('contribution_local_db', JSON.stringify({ contracts }));
  }, { user, contracts });
  await page.route('**/*.supabase.co/**', route => route.abort('internetdisconnected'));
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('http://127.0.0.1:5179/app/contrats');

  const selectPage = page.getByRole('checkbox', { name: 'Sélectionner cette page' });
  const selectResults = page.getByRole('button', { name: 'Sélectionner 246', exact: true });
  const counter = page.locator('.selection-actions-head').getByRole('status');
  const cardCheckboxes = page.locator('.contracts-row').getByRole('checkbox');
  await expect(selectResults).toBeHidden();
  await selectPage.check();
  await expect(counter).toHaveText('25 sélectionnés');
  await expect(selectResults).toBeVisible();
  await page.mouse.move(0, 0);
  const header = (await page.locator('.contracts-page-header').boundingBox())!;
  const firstCards = (await page.locator('.contracts-row').nth(1).boundingBox())!;
  await page.screenshot({
    path: testInfo.outputPath('selection-246.png'),
    clip: { x: header.x, y: header.y, width: header.width, height: firstCards.y + firstCards.height - header.y + 8 }
  });

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(selectPage).toBeInViewport();
  await expect(selectResults).toBeInViewport();
  await page.setViewportSize({ width: 1280, height: 800 });

  await page.getByRole('button', { name: 'Suivant', exact: true }).click();
  await expect(cardCheckboxes.first()).toHaveAccessibleName('Sélectionner Camille Exemple-25');
  await expect(cardCheckboxes.first()).not.toBeChecked();
  await expect(selectResults).toBeHidden();
  await expect(counter).toHaveText('25 sélectionnés');
  await selectPage.check();
  await expect(counter).toHaveText('50 sélectionnés');
  await selectResults.click();
  await expect(counter).toHaveText('246 sélectionnés');
  await expect(selectResults).toBeHidden();
  await expect(selectPage).toBeFocused();

  await page.getByRole('button', { name: 'Suivant', exact: true }).click();
  await expect(cardCheckboxes.first()).toHaveAccessibleName('Sélectionner Camille Exemple-50');
  await expect(cardCheckboxes.first()).toBeChecked();
  await cardCheckboxes.first().uncheck();
  await expect(counter).toHaveText('245 sélectionnés');

  await page.getByRole('searchbox', { name: 'Rechercher par nom, NIF ou NINU' }).fill('Marie Jean');
  await expect(cardCheckboxes).toHaveCount(1);
  await expect(cardCheckboxes.first()).not.toBeChecked();
  await selectPage.check();
  await expect(counter).toHaveText('1 sélectionné');
  await expect(page.getByRole('button', { name: 'Sélectionner 1', exact: true })).toBeHidden();
});
