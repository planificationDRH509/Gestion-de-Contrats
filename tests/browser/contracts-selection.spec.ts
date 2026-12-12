import { expect, test } from '@playwright/test';
import { getFiscalYearForDate } from '../../src/lib/contractDateFilters';

test.beforeEach(async ({ page }) => {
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
    if (!sessionStorage.getItem('selection-seeded')) {
      localStorage.setItem('contribution_local_db', JSON.stringify({ contracts }));
      sessionStorage.setItem('selection-seeded', '1');
    }
  }, { user, contracts });
  await page.route('**/*.supabase.co/**', route => route.abort('internetdisconnected'));
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('http://127.0.0.1:5179/app/contrats');
});

test('keeps row actions aligned and navigation and filters within the viewport', async ({ page }) => {
  const row = page.locator('.contracts-row').first();
  await expect(row).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  const drift = await row.evaluate(card => {
    const center = (selector: string) => {
      const rect = card.querySelector(selector)!.getBoundingClientRect();
      return rect.top + rect.height / 2;
    };
    return Math.abs(center('.contracts-cell') - center('.contracts-actions'));
  });
  expect(drift).toBeLessThan(1);

  await page.getByRole('searchbox', { name: 'Rechercher par nom, NIF ou NINU' }).fill('Jean');
  await expect(page.locator('.contracts-reset-button')).toBeVisible();
  const links = page.locator('.sidebar-nav a');
  await expect(links).toHaveCount(7);
  for (const width of [1370, 960, 390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await expect.poll(() => links.evaluateAll(items => items.every(item => {
      const rect = item.getBoundingClientRect();
      return rect.top >= 0 && rect.bottom <= innerHeight && rect.left >= 0 && rect.right <= innerWidth;
    }))).toBe(true);
    await expect.poll(() => page.locator('.contracts-controls-row').evaluate(bar =>
      [bar, ...bar.querySelectorAll('[role="group"]')].every(group => group.scrollWidth <= group.clientWidth + 1)
    )).toBe(true);
  }
});

test('selects the current page first and optionally all results in its scope', async ({ page }, testInfo) => {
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

test('moves only the confirmed selection across pages to the trash', async ({ page }) => {
  const remove = page.getByRole('button', { name: 'Supprimer la sélection', exact: true });
  await expect(remove).toBeHidden();
  await page.getByRole('checkbox', { name: 'Sélectionner Marie Jean', exact: true }).check();
  await page.getByRole('button', { name: 'Dernière page' }).click();
  const last = page.getByRole('checkbox', { name: 'Sélectionner Camille Exemple-245', exact: true });
  await expect(last).toBeVisible();
  await page.getByRole('checkbox', { name: 'Sélectionner cette page' }).check();

  await page.locator('.contracts-row').filter({ has: last }).getByRole('button', { name: 'Actions autorisées' }).click();
  const confirmMessage = 'Mettre les 22 contrats sélectionnés dans la corbeille ?';
  page.once('dialog', async dialog => {
    expect(dialog.message()).toBe(confirmMessage);
    await dialog.dismiss();
  });
  await page.getByRole('menuitem', { name: 'Supprimer la sélection…' }).click();
  await expect(last).toBeChecked();
  await expect(page.getByRole('status', { name: 'Nombre de contrats' })).toHaveText('246');

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(remove).toBeInViewport();
  page.once('dialog', async dialog => {
    expect(dialog.message()).toBe(confirmMessage);
    await dialog.accept();
  });
  await remove.click();
  await expect(page.getByText('22 contrats mis dans la corbeille.')).toBeVisible();
  await expect(remove).toBeHidden();
  await expect(page.getByRole('status', { name: 'Nombre de contrats' })).toHaveText('224');
  await expect(page.getByRole('navigation', { name: 'Pagination des contrats' })).toContainText('Page 9 / 9');
  await page.getByRole('button', { name: 'Première page' }).click();
  await expect(page.getByRole('checkbox', { name: 'Sélectionner Paul Louis', exact: true })).not.toBeChecked();
  await expect(page.getByRole('checkbox', { name: 'Sélectionner Marie Jean', exact: true })).toHaveCount(0);

  await page.goto('http://127.0.0.1:5179/app/parametres/corbeille');
  await expect(page.getByLabel('22 contrats supprimés')).toBeVisible();
  await page.getByPlaceholder('Rechercher par nom, NIF, poste ou affectation…').fill('Marie Jean');
  await expect(page.getByRole('button', { name: /Restaurer le contrat de Marie Jean/ })).toBeVisible();
});

test('restores search, controls, selection and scroll after both kinds of return and reload', async ({ page }) => {
  const search = page.getByRole('searchbox', { name: 'Rechercher par nom, NIF ou NINU' });
  const filters = page.locator('[aria-controls="contract-advanced-filters"]');
  const rows = page.locator('.contracts-row');
  const main = page.locator('.main');
  const checked = rows.nth(14).getByRole('checkbox');
  await search.fill('Camille');
  await expect(rows.first()).toContainText('Exemple-3');
  await filters.click();
  await page.getByRole('button', { name: 'Suivant', exact: true }).click();
  await expect(rows.first()).toContainText('Exemple-28');
  await checked.check();
  await rows.nth(14).scrollIntoViewIfNeeded();
  await expect(checked).toBeChecked();
  const viewButton = rows.nth(14).getByLabel('Voir le contrat');
  await expect.poll(() => viewButton.evaluate(button => {
    const rect = button.getBoundingClientRect();
    return button.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2));
  })).toBe(true);
  const top = await main.evaluate(el => el.scrollTop);
  expect(top).toBeGreaterThan(500);
  for (const action of ['browser', 'button', 'reload']) {
    if (action === 'reload') await page.reload();
    else {
      await viewButton.click();
      await expect(page).toHaveURL(/contract-42$/);
      if (action === 'browser') await page.goBack();
      else await page.getByRole('button', { name: /Retour/ }).click();
    }
    await expect(search).toHaveValue('Camille');
    await expect(filters).toHaveAttribute('aria-expanded', 'true');
    await expect(rows.first()).toContainText('Exemple-28');
    await expect(checked).toBeChecked();
    await expect.poll(() => main.evaluate(el => el.scrollTop)).toBe(top);
  }
  await search.fill('Marie');
  await expect(rows).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Supprimer la sélection' })).toHaveCount(0);
});

test('moves across result pages and returns directly to the last contract', async ({ page }) => {
  const rows = page.locator('.contracts-row');
  await rows.nth(24).getByLabel('Voir le contrat').click();
  await page.getByRole('button', { name: 'Contrat suivant' }).click();
  await expect(page).toHaveURL(/contract-25$/);
  await page.getByRole('button', { name: 'Contrat précédent' }).click();
  await expect(page).toHaveURL(/contract-24$/);
  await page.getByRole('button', { name: 'Contrat suivant' }).click();
  await page.goBack();
  await expect(rows.first()).toContainText('Exemple-25');
  await expect(rows.first()).toBeInViewport();
});

test('reopens global results on return and respects explicit dismissal', async ({ page }) => {
  await page.locator('.contracts-row').first().waitFor();
  await page.keyboard.press('Control+k');
  const dialog = page.locator('.global-contract-search-layer');
  await dialog.locator('input').fill('Camille');
  await dialog.getByRole('option').nth(2).click();
  await expect(dialog).toBeHidden();
  await page.goBack();
  await expect(dialog.locator('input')).toHaveValue('Camille');
  await expect(dialog.getByRole('option').nth(2)).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
});

test('revalidates checks after a contract leaves the search and isolates tabs', async ({ page, context }) => {
  const search = page.getByRole('searchbox', { name: 'Rechercher par nom, NIF ou NINU' });
  await search.fill('Camille');
  const rows = page.locator('.contracts-row');
  await expect(rows.first()).toContainText('Exemple-3');
  await rows.first().getByRole('checkbox').check();
  await rows.nth(1).getByRole('checkbox').check();
  await rows.first().getByLabel('Voir le contrat').click();
  await expect(page).toHaveURL(/contract-3$/);
  const other = await context.newPage();
  await other.addInitScript(() => Object.defineProperty(navigator, 'onLine', { get: () => false }));
  await other.route('**/*.supabase.co/**', route => route.abort('internetdisconnected'));
  await other.goto('http://127.0.0.1:5179/app/contrats');
  const otherSearch = other.getByRole('searchbox', { name: 'Rechercher par nom, NIF ou NINU' });
  await expect(otherSearch).toHaveValue('');
  await otherSearch.fill('Exemple-3');
  await other.getByRole('checkbox', { name: 'Sélectionner Camille Exemple-3', exact: true }).check();
  other.once('dialog', dialog => dialog.accept());
  await other.getByRole('button', { name: 'Supprimer la sélection', exact: true }).click();
  await expect(other.getByRole('checkbox', { name: 'Sélectionner Camille Exemple-3', exact: true })).toHaveCount(0);
  await otherSearch.fill('Marie');
  await other.close();
  await page.reload();
  await page.goBack();
  await expect(page.locator('.selection-actions-head')).toContainText('1 sélectionné');
  await expect(rows.first()).toContainText('Exemple-4');
  await expect(rows.first().getByRole('checkbox')).toBeChecked();
  await expect(search).toHaveValue('Camille');
});
