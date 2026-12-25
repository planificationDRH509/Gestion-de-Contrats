import { expect, test, type Page } from '@playwright/test';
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

async function resume(page: Page, count: number) {
  const button = page.getByRole('button', { name: count === 1 ? 'Reprendre le contrat' : `Reprendre les ${count} contrats`, exact: true });
  await expect(page.locator('.selection-actions-head')).toBeHidden();
  await expect(page.locator('.contracts-row input:checked')).toHaveCount(0);
  await button.click();
  await expect(button).toBeHidden();
}

test('le tri par dernières modifications remonte un contrat corrigé sur la deuxième page', async ({ page }) => {
  const first = page.locator('.contracts-row').first();
  const position = first.locator('.contracts-top-meta [data-contract-field="position"]');
  const pagination = page.getByRole('navigation', { name: 'Pagination des contrats' });
  const sort = page.getByRole('button', { name: 'Trier', exact: true });
  await page.getByRole('button', { name: 'Suivant', exact: true }).click();
  await expect(pagination).toContainText('Page 2 /');
  await expect(first.locator('.contracts-name')).toHaveText('Camille Exemple-25');
  await first.scrollIntoViewIfNeeded();
  await expect(first).toBeInViewport({ ratio: 1 });
  await position.dblclick();
  await first.getByRole('textbox', { name: 'Poste' }).fill('Analyste principal');
  await first.getByRole('button', { name: 'Valider' }).click();
  await expect(position).toHaveText('Analyste principal');

  await sort.click();
  await page.getByRole('menu').getByText('Dernières modifications').click();
  await expect(pagination).toContainText('Page 1 /');
  await expect(first.locator('.contracts-name')).toHaveText('Camille Exemple-25');
  await expect(position).toHaveText('Analyste principal');
  await sort.click();
  await page.getByRole('menu').getByText('Plus récents').click();
  await expect(first.locator('.contracts-name')).toHaveText('Marie Jean');
});

test('keeps the toolbar icons visible and fills the available space with search', async ({ page }) => {
  const search = page.getByRole('searchbox', { name: 'Rechercher par nom, NIF ou NINU' });
  const toolbar = page.locator('.contracts-controls-row');
  const invert = toolbar.getByRole('button', { name: 'Inverser les filtres' });
  const filters = toolbar.getByRole('button', { name: 'Filtres', exact: true });
  const widthOfSearch = () => search.evaluate(input => input.clientWidth);
  const fillsSpace = () => toolbar.evaluate(bar => {
    const input = bar.querySelector('input[type="search"]')!.getBoundingClientRect();
    const sort = bar.querySelector('.contracts-sort-button')?.getBoundingClientRect();
    const actions = bar.querySelector('.contracts-toolbar-actions, [aria-controls="contract-advanced-filters"]')!.getBoundingClientRect();
    const bounds = bar.getBoundingClientRect();
    const gap = parseFloat(getComputedStyle(bar).columnGap);
    const left = sort && sort.top < input.bottom && sort.bottom > input.top ? sort.right + gap : bounds.left;
    const right = actions.top < input.bottom ? actions.left - gap : bounds.right;
    return Math.abs(input.left - left) < 1 && Math.abs(input.right - right) < 1;
  });
  await expect(page.getByRole('status', { name: 'Nombre de contrats' })).toHaveText('246');
  await page.evaluate(() => document.fonts.ready);
  for (const width of [1920, 1440, 1366, 1280, 1024, 680, 390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await expect.poll(fillsSpace, { message: 'Recherche à ' + width + ' px' }).toBe(true);
    if (width <= 760) await filters.click();
    for (const name of ['Trier', 'Post-it', 'Filtres']) {
      const button = toolbar.getByRole('button', { name, exact: true });
      await expect(button.locator('svg')).toBeVisible();
      await expect(button.getByText(name, { exact: true })).toBeVisible();
    }
    if (width <= 760) {
      await filters.click();
      await expect(toolbar.locator('.contracts-new-button')).toHaveCount(0);
      await search.fill('Jean');
      await expect(page.locator('.mobile-contract').first()).toContainText('Jean');
      await expect(toolbar.locator('.contracts-reset-button')).toBeInViewport();
      await expect.poll(fillsSpace).toBe(true);
      await search.clear();
      continue;
    }
    await expect(toolbar.locator('.contracts-new-label')).toBeVisible();
    await expect(invert).toHaveCount(0);
    await search.scrollIntoViewIfNeeded();
    const initialWidth = await widthOfSearch();
    await search.focus();
    await expect.poll(widthOfSearch).toBe(initialWidth);
    await search.fill('Jean');
    await search.blur();
    await expect(invert).toBeVisible();
    await expect.poll(fillsSpace).toBe(true);
    await expect.poll(() => toolbar.evaluate(bar => {
      const sort = bar.querySelector('.contracts-sort-button')!.getBoundingClientRect();
      const input = bar.querySelector('input[type="search"]')!.getBoundingClientRect();
      const create = bar.querySelector('.contracts-new-button')!.getBoundingClientRect();
      return sort.right <= input.left && Math.abs(sort.top - input.top) < 1 &&
        (input.right <= create.left || input.bottom <= create.top) &&
        [...bar.querySelectorAll('[role="group"]')].every(group => group.scrollWidth <= group.clientWidth + 1);
    })).toBe(true);
    await search.clear();
    await search.blur();
    await expect.poll(widthOfSearch).toBe(initialWidth);
    await expect(invert).toHaveCount(0);
  }
});

test('keeps row actions aligned and navigation and filters within the viewport', async ({ page }) => {
  const row = page.locator('.contracts-row').first();
  await expect(row).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  const alignment = await row.evaluate(card => {
    const center = (selector: string) => {
      const rect = card.querySelector(selector)!.getBoundingClientRect();
      return rect.top + rect.height / 2;
    };
    return {
      identity: Math.abs(center('.contracts-cell') - center('.contracts-top')),
      step: Math.abs(center('.contract-step') - center('.dossier-badge')),
      footer: Math.abs(center('.dossier-badge') - center('.icon-actions')),
      actionsBelowData: center('.contracts-actions') > center('.contract-numbers')
    };
  });
  expect(alignment.identity).toBeLessThan(1);
  expect(alignment.step).toBeLessThan(1);
  expect(alignment.footer).toBeLessThan(1);
  expect(alignment.actionsBelowData).toBe(true);

  await page.getByRole('searchbox', { name: 'Rechercher par nom, NIF ou NINU' }).fill('Jean');
  await expect(page.locator('.contracts-reset-button')).toBeVisible();
  const links = page.locator('.sidebar-nav a, .mobile-navigation a');
  await expect(links).toHaveCount(8);
  await expect(page.getByRole('link', { name: 'Dossiers', exact: true })).toHaveAttribute('href', '/app/dossiers');
  for (const width of [1370, 960, 390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await expect.poll(() => row.evaluate(card =>
      [card, ...card.querySelectorAll('.contracts-main, .contracts-ids, .contract-numbers, .contracts-actions, .icon-actions')]
        .every(element => element.scrollWidth <= element.clientWidth + 1)
    )).toBe(true);
    await expect(row.getByLabel('Imprimer le contrat')).toHaveCount(width <= 760 ? 0 : 1);
    await expect(row.getByLabel('Voir le contrat')).toHaveCount(0);
    await expect(row.getByLabel('Actions autorisées')).toHaveCount(width <= 760 ? 0 : 1);
    await expect(links).toHaveCount(width <= 760 ? 4 : 8);
    await expect.poll(() => links.evaluateAll(items => items.every(item => {
      const rect = item.getBoundingClientRect();
      return rect.top >= 0 && rect.bottom <= innerHeight && rect.left >= 0 && rect.right <= innerWidth;
    }))).toBe(true);
    await expect.poll(() => page.locator('.contracts-controls-row').evaluate(bar =>
      [bar, ...bar.querySelectorAll('[role="group"]')].every(group => group.scrollWidth <= group.clientWidth + 1)
    )).toBe(true);
  }
});

test('la bulle du total ouvre la pagination de la liste et de la sélection', async ({ page }) => {
  const badge = page.getByRole('button', { name: /Pagination rapide/ });
  const panel = page.getByRole('dialog', { name: 'Pagination rapide' });
  const footer = page.locator('.contracts-page').getByRole('navigation', { name: 'Pagination des contrats' });
  const next = panel.getByRole('button', { name: 'Suivant' });
  const previous = panel.getByRole('button', { name: 'Précédent' });
  await expect(badge).toHaveAccessibleName('Pagination rapide, 246 contrats');
  await badge.press('Enter');
  await expect(panel.getByLabel('Aller à la page')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  await expect(badge).toBeFocused();
  await badge.click();
  await badge.click();
  await expect(panel).toBeHidden();
  await badge.click();
  await expect(panel).toBeVisible();
  const search = page.getByRole('searchbox', { name: /Rechercher par nom/ });
  await search.click();
  await expect(panel).toBeHidden();
  await expect(search).toBeFocused();
  await badge.click();
  await page.locator('.main').evaluate(el => el.scrollTop = 640);
  await expect(panel).toBeHidden();
  await expect(badge).toBeInViewport({ ratio: 1 });
  await badge.click();
  await next.click();
  await expect(footer).toContainText('Page 2 / 10');
  await expect(page.locator('.contracts-row').first()).toBeInViewport({ ratio: 1 });
  await next.click();
  await expect(footer).toContainText('Page 3 / 10');
  await expect(page.locator('.contracts-row').first()).toContainText('Exemple-50');
  await previous.click();
  await previous.click();
  await expect(footer).toContainText('Page 1 / 10');
  await expect(previous).toBeDisabled();
  await panel.getByLabel('Aller à la page').selectOption('10');
  await expect(footer).toContainText('Page 10 / 10');
  await expect(next).toBeDisabled();
  await panel.getByLabel('Contrats par page').selectOption('50');
  await expect(footer).toContainText('Page 1 / 5');
  await expect(panel).toBeVisible();
  await badge.click();
  await page.getByRole('checkbox', { name: 'Sélectionner cette page' }).check();
  await page.locator('.selection-counter-toggle').click();
  await expect(badge).toHaveAccessibleName('Pagination rapide, 50 contrats');
  await badge.click();
  await panel.getByLabel('Contrats par page').selectOption('25');
  await expect(footer).toContainText('Page 1 / 2');
  await next.click();
  await expect(footer).toContainText('Page 2 / 2');
  await expect(panel).toBeVisible();
  await previous.click();
  await expect(footer).toContainText('Page 1 / 2');
  await expect(page.locator('.selection-counter-toggle')).toHaveText('50 sélectionnés');
});

test.describe('pagination rapide au toucher', () => {
  test.use({ hasTouch: true });
  test('la bulle reste accessible sur petit écran et ne modifie pas les filtres', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    const badge = page.getByRole('button', { name: /Pagination rapide/ });
    const panel = page.getByRole('dialog', { name: 'Pagination rapide' });
    const search = page.getByRole('searchbox', { name: /Rechercher par nom/ });
    await search.fill('Camille');
    await expect(badge).toHaveAccessibleName('Pagination rapide, 243 contrats');
    await badge.tap();
    await expect(panel).toBeInViewport({ ratio: 1 });
    await expect(panel.getByLabel('Contrats par page')).toHaveCount(0);
    const next = panel.getByRole('button', { name: 'Suivant' });
    await next.tap();
    await next.tap();
    await expect(panel).toContainText('Page 3 / 10');
    await panel.getByRole('button', { name: 'Précédent' }).tap();
    await expect(panel).toContainText('Page 2 / 10');
    await expect(search).toHaveValue('Camille');
    await page.touchscreen.tap(4, 4);
    await expect(panel).toBeHidden();
    await badge.tap();
    await expect(panel).toContainText('Page 2 / 10');
    await page.locator('.main').evaluate(el => el.scrollBy(0, 80));
    await expect(panel).toBeHidden();
    await expect(page.locator('.pagination')).toContainText('Page 2 / 10');
    await search.fill('Marie Jean');
    await expect(page.getByRole('status', { name: 'Nombre de contrats' })).toHaveText('1');
    await expect(badge).toHaveCount(0);
  });
});

for (const width of [320, 820, 1366]) {
  test(`pagination en fin de liste et raccourci dans le sens du défilement · ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 768 });
    const main = page.locator('.main');
    const nav = page.getByRole('navigation', { name: 'Pagination des contrats' });
    const down = page.getByRole('button', { name: 'Aller en bas' });
    const up = page.getByRole('button', { name: 'Retour en haut' });
    const next = nav.getByRole('button', { name: 'Suivant', exact: true });
    const last = page.locator('.contracts-row').last();
    await expect(nav.getByRole('button')).toHaveCount(2);
    await expect(page.locator('.contracts-scroll-edge button')).toBeHidden();
    await main.evaluate(el => el.scrollTop = 600);
    await expect(down).toBeInViewport({ ratio: 1 });
    const corner = await down.boundingBox();
    const navTop = await page.locator('.mobile-navigation, .sidebar').evaluate(el => el.getBoundingClientRect().top);
    expect(width - corner!.x - corner!.width).toBeCloseTo(2);
    expect((navTop || 768) - corner!.y - corner!.height).toBeCloseTo(16);
    const content = await main.locator('.app-content').boundingBox();
    const cards = await page.locator('.contracts-row').evaluateAll(rows => rows.map(row => {
      const { left, right } = row.getBoundingClientRect();
      return { left, right };
    }));
    expect(cards.length).toBeGreaterThan(0);
    for (const card of cards) {
      expect(card.left - content!.x).toBeCloseTo(content!.x + content!.width - card.right, 1);
      expect(corner!.x - card.right).toBeCloseTo(2);
    }
    await expect(nav).not.toBeInViewport();
    await main.evaluate(el => el.scrollTop = 400);
    await expect(up).toBeVisible();
    await main.evaluate(el => el.scrollTop = 500);
    await down.click();
    await expect(up).toBeInViewport({ ratio: 1 });
    expect(await up.boundingBox()).toEqual(corner);
    await expect(next).toBeInViewport({ ratio: 1 });
    const clearance = () => last.evaluate(row =>
      document.querySelector('.pagination')!.getBoundingClientRect().top - row.getBoundingClientRect().bottom);
    await expect.poll(clearance).toBeGreaterThanOrEqual(0);
    await up.click();
    await expect.poll(() => main.evaluate(el => el.scrollTop)).toBe(0);
    if (width > 760) {
      await page.getByRole('checkbox', { name: 'Sélectionner cette page' }).check();
      await expect(page.locator('.selection-actions-head')).toBeInViewport({ ratio: 1 });
      await main.evaluate(el => el.scrollTop = 300);
      await expect(down).toBeInViewport({ ratio: 1 });
      const bar = await page.locator('.selection-actions-shell.active').boundingBox();
      const arrow = await down.boundingBox();
      expect(arrow!.y + arrow!.height).toBeLessThanOrEqual(bar!.y);
    }
    await down.click();
    await expect(up).toBeVisible();
    await expect.poll(clearance).toBeGreaterThanOrEqual(0);
    await next.click();
    await expect(nav).toContainText('Page 2 / 10');
    await expect.poll(() => main.evaluate(el => el.scrollTop)).toBe(0);
  });
}

test('la flèche disparaît après trois secondes sans défilement et les cartes restent en place', async ({ page }) => {
  const main = page.locator('.main');
  const arrow = page.locator('.contracts-scroll-edge button');
  const card = page.locator('.contracts-row').first();
  await expect(arrow).toBeAttached();
  await expect(arrow).toBeHidden();
  const width = await card.evaluate(el => el.clientWidth);
  await page.clock.install();
  await main.evaluate(el => el.scrollTop = 400);
  await expect(arrow).toBeVisible();
  await page.clock.fastForward(2000);
  await main.evaluate(el => el.scrollTop = 300);
  await expect(arrow).toHaveAccessibleName('Retour en haut');
  await page.clock.fastForward(2000);
  await expect(arrow).toBeVisible();
  expect(await card.evaluate(el => el.clientWidth)).toBe(width);
  await page.clock.fastForward(1100);
  await expect(arrow).toBeHidden();
  expect(await card.evaluate(el => el.clientWidth)).toBe(width);
  await main.evaluate(el => el.scrollTop = 500);
  await expect(arrow).toBeVisible();
});

test('demande confirmation avant de changer de page avec une saisie non validée', async ({ page }) => {
  const first = page.locator('.contracts-row').first();
  await first.locator('.contracts-top-meta [data-contract-field="position"]').dblclick();
  const field = first.getByRole('textbox', { name: 'Poste' });
  await field.fill('Analyste principal');
  const next = page.getByRole('button', { name: 'Suivant', exact: true });
  const prompts: string[] = [];
  page.on('dialog', async prompt => {
    prompts.push(prompt.message());
    if (prompts.length === 1) await prompt.dismiss();
    else await prompt.accept();
  });
  await next.click();
  await expect(field).toHaveValue('Analyste principal');
  expect(prompts[0]).toContain('pas été validée');
  await next.click();
  await expect(page.getByRole('navigation', { name: 'Pagination des contrats' })).toContainText('Page 2 /');
  await expect(page.locator('.contract-inline-input')).toHaveCount(0);
  expect(prompts).toHaveLength(2);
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
  await expect(selectPage).toHaveCount(0);
  await expect(selectResults).toHaveCount(0);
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
  await expect(cardCheckboxes.first()).toBeChecked();
  await expect(counter).toHaveText('245 sélectionnés 244 hors filtre');
  await expect(page.getByRole('button', { name: 'Sélectionner 1', exact: true })).toBeHidden();
  await selectPage.uncheck();
  await expect(counter).toHaveText('244 sélectionnés 244 hors filtre');
  await page.getByRole('button', { name: 'Tout désélectionner' }).click();
  await selectPage.check();
  await expect(counter).toHaveText('1 sélectionné');
});

test('adds filtered results even when hidden checks bring the selection up to the result count', async ({ page }) => {
  const counter = page.locator('.selection-actions-head').getByRole('status');
  const search = page.getByRole('searchbox', { name: /Rechercher par nom/ });
  const selectPage = page.getByRole('checkbox', { name: 'Sélectionner cette page' });
  await selectPage.check();
  await page.getByRole('button', { name: 'Sélectionner 246', exact: true }).click();
  await page.getByLabel('Aller à la page', { exact: true }).selectOption('10');
  for (const index of [243, 244, 245]) {
    await page.getByRole('checkbox', { name: 'Sélectionner Camille Exemple-' + index, exact: true }).uncheck();
  }
  await expect(counter).toHaveText('243 sélectionnés');
  await search.fill('Camille');
  await expect(page.getByRole('status', { name: 'Nombre de contrats' })).toHaveText('243');
  await expect(selectPage).toBeChecked();
  const selectAll = page.getByRole('button', { name: 'Sélectionner 243', exact: true });
  await selectAll.click();
  await expect(counter).toHaveText('246 sélectionnés 3 hors filtre');
  await expect(selectAll).toBeHidden();
  await search.clear();
  await expect(page.getByRole('checkbox', { name: 'Sélectionner Marie Jean' })).toBeChecked();
  await expect(counter).toHaveText('246 sélectionnés');
});

function listScroll(page: Page) {
  const main = page.locator('.main');
  const scrollTop = () => main.evaluate(el => el.scrollTop);
  async function scrollDown() {
    await main.evaluate(el => { el.scrollTop = 600; });
    await expect.poll(scrollTop).toBeGreaterThan(500);
  }
  return { scrollTop, scrollDown };
}

test('le lien Contrats de la barre latérale remonte la liste sans effacer la recherche', async ({ page }) => {
  const { scrollTop, scrollDown } = listScroll(page);
  const link = page.locator('.sidebar-nav a[href$="/contrats"]');
  const search = page.getByRole('searchbox', { name: /Rechercher par nom/ });
  const rows = page.locator('.contracts-row');
  await search.fill('Camille');
  await expect(rows.first()).toContainText('Exemple-3');
  for (let i = 0; i < 2; i++) {
    await scrollDown();
    await link.click();
    await expect.poll(scrollTop).toBe(0);
  }
  await scrollDown();
  await page.locator('.sidebar-nav a[href$="/dossiers"]').click();
  await expect(page).toHaveURL(/\/dossiers$/);
  await link.click();
  await expect(rows.first()).toContainText('Exemple-3');
  await expect(search).toHaveValue('Camille');
  await expect.poll(scrollTop).toBe(0);

  await rows.nth(14).getByLabel('Actions autorisées').click();
  await page.getByRole('menuitem', { name: 'Voir le contrat' }).click();
  await page.getByRole('button', { name: 'Contrat suivant' }).click();
  await expect(page).toHaveURL(/contract-18$/);
  await link.click();
  await expect(rows.first()).toBeInViewport();
  await expect.poll(scrollTop).toBe(0);
});

test('revient en haut à la recherche, au changement de filtre et à la réinitialisation sans perdre les coches', async ({ page }) => {
  const { scrollTop, scrollDown } = listScroll(page);
  const marie = page.getByRole('checkbox', { name: 'Sélectionner Marie Jean' });
  const counter = page.locator('.selection-counter-toggle');
  await marie.check();
  await page.getByRole('button', { name: 'Suivant', exact: true }).click();
  await scrollDown();
  await page.getByRole('searchbox', { name: /Rechercher par nom/ }).fill('Camille');
  await expect(page.getByRole('status', { name: 'Nombre de contrats' })).toHaveText('243');
  await expect(page.locator('.contracts-row').first()).toContainText('Exemple-3');
  await expect.poll(scrollTop).toBe(0);
  await expect(counter).toHaveText('1 sélectionné 1 hors filtre');

  await scrollDown();
  await page.getByRole('button', { name: 'Filtres', exact: true }).click();
  await page.locator('#contract-advanced-filters').getByRole('button', { name: 'Contrat', exact: true }).click();
  await page.getByRole('dialog', { name: 'Contrat' }).getByRole('button', { name: 'Sexe', exact: true }).click();
  await page.getByRole('dialog', { name: 'Sexe' }).getByRole('button', { name: 'Femme' }).click();
  await page.keyboard.press('Escape');
  await expect.poll(scrollTop).toBe(0);
  await expect(counter).toHaveText('1 sélectionné 1 hors filtre');
  await scrollDown();
  await expect(page.locator('[aria-controls="contract-advanced-filters"]')).toHaveAttribute('aria-expanded', 'false');
  await page.getByTitle('Retirer le filtre · Femme').click();
  await expect.poll(scrollTop).toBe(0);
  await expect(page.getByRole('searchbox', { name: /Rechercher par nom/ })).toHaveValue('Camille');
  await expect(counter).toHaveText('1 sélectionné 1 hors filtre');
  await scrollDown();
  await page.getByRole('button', { name: 'Réinitialiser', exact: true }).click();
  await expect(marie).toBeChecked();
  await expect.poll(scrollTop).toBe(0);
  await expect(counter).toHaveText('1 sélectionné');
});

test('remonte à chaque modification de filtre ou de tri même si le nombre de résultats reste identique', async ({ page }) => {
  const { scrollTop, scrollDown } = listScroll(page);
  const total = page.getByRole('status', { name: 'Nombre de contrats' });
  await expect(total).toHaveText('246');
  const salary = page.getByRole('dialog', { name: 'Salaire' });
  async function openSalary() {
    await page.locator('[aria-controls="contract-advanced-filters"]').click();
    await page.locator('#contract-advanced-filters').getByRole('button', { name: 'Contrat', exact: true }).click();
    await page.getByRole('dialog', { name: 'Contrat' }).getByRole('button', { name: 'Salaire' }).click();
  }
  await scrollDown();
  await openSalary();
  await salary.getByRole('button', { name: 'Exact', exact: true }).click();
  await expect.poll(scrollTop).toBe(0);
  await expect(salary).toBeVisible();
  await scrollDown();
  await expect(salary).toBeHidden();
  await openSalary();
  await salary.getByLabel('Salaire exact').fill('35000');
  await expect.poll(scrollTop).toBe(0);
  await expect(total).toHaveText('246');
  await page.keyboard.press('Escape');
  await scrollDown();
  await page.getByRole('button', { name: 'Trier', exact: true }).click();
  await page.getByRole('menu').getByText('Plus anciens').click();
  await expect(page.locator('.contracts-row').first()).toContainText('Exemple-245');
  await expect.poll(scrollTop).toBe(0);
  await expect(total).toHaveText('246');
});

test('the selection counter shows hidden checks and restores filters, page and scroll', async ({ page }, testInfo) => {
  const main = page.locator('.main');
  const rows = page.locator('.contracts-row');
  const search = page.getByRole('searchbox', { name: /Rechercher par nom/ });
  const counter = page.locator('.selection-counter-toggle');
  const total = page.getByRole('status', { name: 'Nombre de contrats' });
  const contract = page.locator('#contract-advanced-filters').getByRole('button', { name: 'Contrat', exact: true });
  const gender = page.getByRole('dialog', { name: 'Contrat' }).getByRole('button', { name: 'Sexe', exact: true });
  const female = page.getByRole('dialog', { name: 'Sexe' }).getByRole('button', { name: 'Femme' });
  const marie = page.getByRole('checkbox', { name: 'Sélectionner Marie Jean', exact: true });
  const camille = page.getByRole('checkbox', { name: 'Sélectionner Camille Exemple-42', exact: true });
  await marie.check();
  await search.fill('Camille');
  await expect(total).toHaveText('243');
  await page.getByRole('button', { name: /Filtres/ }).click();
  await contract.click();
  await gender.click();
  await female.click();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Suivant', exact: true }).click();
  await camille.check();
  await expect(counter).toHaveAccessibleName('2 sélectionnés 1 hors filtre');
  await expect(counter).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('[aria-controls="contract-advanced-filters"]')).toHaveAttribute('aria-expanded', 'false');
  const top = await main.evaluate(el => el.scrollTop);
  expect(top).toBeGreaterThan(500);
  const color = await counter.evaluate(el => getComputedStyle(el).backgroundColor);
  await counter.click();
  await expect(counter).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => counter.evaluate(el => getComputedStyle(el).backgroundColor)).not.toBe(color);
  await expect(total).toHaveText('2');
  await expect(rows).toHaveCount(2);
  await expect(marie).toBeChecked();
  await expect(camille).toBeChecked();
  await expect(page.getByRole('button', { name: 'Voir plus de résultats' })).toBeHidden();
  await expect(rows.first()).toBeInViewport();
  await page.screenshot({ path: testInfo.outputPath('selected-contracts.png') });
  await marie.click();
  await expect(rows).toHaveCount(1);
  await expect(camille).toBeChecked();
  await expect(counter).toHaveText('1 sélectionné');
  await counter.press('Enter');
  await expect(counter).toHaveAttribute('aria-pressed', 'false');
  await expect.poll(() => main.evaluate(el => el.scrollTop)).toBe(top);
  await expect(search).toHaveValue('Camille');
  await expect(rows.first()).toContainText('Exemple-28');
  await expect(camille).toBeChecked();
  await expect(total).toHaveText('243');
  await page.locator('[aria-controls="contract-advanced-filters"]').click();
  await contract.click();
  await gender.click();
  await expect(female).toHaveAttribute('aria-pressed', 'true');
});

test('the selection counter has its own pages and contract navigation', async ({ page }) => {
  const pagination = page.getByRole('navigation', { name: 'Pagination des contrats' });
  const rows = page.locator('.contracts-row');
  const counter = page.locator('.selection-counter-toggle');
  await page.getByRole('checkbox', { name: 'Sélectionner cette page' }).check();
  await page.getByLabel('Aller à la page', { exact: true }).selectOption('10');
  await page.getByRole('checkbox', { name: 'Sélectionner Camille Exemple-245', exact: true }).check();
  await counter.click();
  await expect(pagination).toContainText('Page 1 / 2');
  await expect(counter).toHaveText('26 sélectionnés');
  await rows.nth(24).getByLabel('Actions autorisées').click();
  await page.getByRole('menuitem', { name: 'Voir le contrat' }).click();
  await page.getByRole('button', { name: 'Contrat suivant' }).click();
  await expect(page).toHaveURL(/contract-245$/);
  await page.goBack();
  await expect(counter).toHaveAttribute('aria-pressed', 'true');
  await expect(pagination).toContainText('Page 2 / 2');
  await expect(rows).toHaveCount(1);
  await rows.first().getByRole('checkbox').click();
  await expect(pagination).toContainText('Page 1 / 1');
  await expect(counter).toHaveText('25 sélectionnés');
  await page.getByLabel('Contrats par page').selectOption('50');
  await page.getByRole('button', { name: 'Tout désélectionner' }).click();
  await expect(counter).toBeHidden();
  await expect(pagination).toContainText('Page 10 / 10');
  await expect(page.getByLabel('Contrats par page')).toHaveValue('25');
  await expect(rows.first()).toContainText('Exemple-225');
  await expect(page.locator('.contracts-row input:checked')).toHaveCount(0);
});

test.describe('touch selection counter', () => {
  test.use({ hasTouch: true });
  test('returns to empty results after unchecking the last contract', async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 1024, height: 780 });
    const search = page.getByRole('searchbox', { name: /Rechercher par nom/ });
    const total = page.getByRole('status', { name: 'Nombre de contrats' });
    const counter = page.locator('.selection-counter-toggle');
    const marie = page.getByRole('checkbox', { name: 'Sélectionner Marie Jean', exact: true });
    await marie.tap();
    await search.fill('Introuvable');
    await expect(total).toHaveText('0');
    await expect(counter).toHaveText('1 sélectionné 1 hors filtre');
    await expect(counter).toBeInViewport();
    await counter.tap();
    await expect(marie).toBeChecked();
    await expect(counter).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('button', { name: 'Tout désélectionner' })).toBeInViewport();
    const remove = page.locator('.selection-actions-row').getByRole('button', { name: 'Supprimer la sélection', exact: true });
    for (const width of [761, 820, 960]) {
      await page.setViewportSize({ width, height: 780 });
      const toolbar = page.locator('.contracts-controls-row');
      await expect.poll(() => toolbar.evaluate(node => node.scrollWidth <= node.clientWidth + 1
        && node.clientHeight < 60)).toBe(true);
      await expect(page.locator('.selection-actions-head')).toBeInViewport({ ratio: 1 });
      await expect(remove).toBeInViewport({ ratio: 1 });
    }
    await page.screenshot({ path: testInfo.outputPath('selected-tablet.png') });
    await page.getByRole('button', { name: 'Exporter la sélection' }).scrollIntoViewIfNeeded();
    await expect(remove).toBeInViewport({ ratio: 1 });
    await marie.tap();
    await expect(counter).toBeHidden();
    await expect(search).toHaveValue('Introuvable');
    await expect(total).toHaveText('0');
    await expect(page.locator('.contracts-row')).toHaveCount(0);
  });
});

test('moves only the confirmed selection across pages to the trash', async ({ page }) => {
  const remove = page.getByRole('button', { name: 'Supprimer la sélection', exact: true });
  await expect(remove).toBeHidden();
  await page.getByRole('checkbox', { name: 'Sélectionner Marie Jean', exact: true }).check();
  await expect(page.locator('.selection-actions-head .selection-delete-button')).toHaveCount(0);
  await expect(page.locator('.selection-actions-row .selection-delete-button')).toBeVisible();
  await page.getByLabel('Aller à la page', { exact: true }).selectOption('10');
  const last = page.getByRole('checkbox', { name: 'Sélectionner Camille Exemple-245', exact: true });
  await expect(last).toBeVisible();
  await page.getByRole('checkbox', { name: 'Sélectionner cette page' }).check();

  const selectedRow = page.locator('.contracts-row').filter({ has: last });
  await selectedRow.getByRole('button', { name: 'Actions autorisées' }).click();
  await expect(page.getByRole('menuitem')).toHaveText(['Voir le contrat']);
  await page.keyboard.press('Escape');
  await selectedRow.click({ button: 'right' });
  await expect(page.getByRole('menuitem')).toHaveText(['Voir le contrat']);
  await page.keyboard.press('Escape');
  const confirmMessage = 'Mettre les 22 contrats sélectionnés dans la corbeille ?';
  page.once('dialog', async dialog => {
    expect(dialog.message()).toBe(confirmMessage);
    await dialog.dismiss();
  });
  await remove.click();
  await expect(last).toBeChecked();
  await expect(page.getByRole('status', { name: 'Nombre de contrats' })).toHaveText('246');

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(remove).toHaveCount(0);
  await page.setViewportSize({ width: 1024, height: 844 });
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
  await page.getByLabel('Aller à la page', { exact: true }).selectOption('1');
  await expect(page.getByRole('checkbox', { name: 'Sélectionner Paul Louis', exact: true })).not.toBeChecked();
  await expect(page.getByRole('checkbox', { name: 'Sélectionner Marie Jean', exact: true })).toHaveCount(0);

  await page.goto('http://127.0.0.1:5179/app/parametres/corbeille');
  await expect(page.getByLabel('22 contrats supprimés')).toBeVisible();
  await page.getByPlaceholder('Rechercher par nom, NIF, poste ou affectation…').fill('Marie Jean');
  await expect(page.getByRole('button', { name: /Restaurer le contrat de Marie Jean/ })).toBeVisible();
});

test('keeps checks on a detail round trip and restores only search, controls and scroll on reload', async ({ page }) => {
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
  await expect(filters).toHaveAttribute('aria-expanded', 'false');
  const actionsButton = rows.nth(14).getByLabel('Actions autorisées');
  await expect.poll(() => actionsButton.evaluate(button => {
    const rect = button.getBoundingClientRect();
    return button.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2));
  })).toBe(true);
  const top = await main.evaluate(el => el.scrollTop);
  expect(top).toBeGreaterThan(500);
  for (const action of ['browser', 'button', 'reload']) {
    if (action === 'reload') await page.reload();
    else {
      await actionsButton.click();
      await page.getByRole('menuitem', { name: 'Voir le contrat' }).click();
      await expect(page).toHaveURL(/contract-42$/);
      if (action === 'browser') await page.goBack();
      else await page.getByRole('button', { name: /Retour/ }).click();
    }
    await expect(search).toHaveValue('Camille');
    await expect(filters).toHaveAttribute('aria-expanded', 'false');
    await expect(rows.first()).toContainText('Exemple-28');
    if (action === 'reload') await expect(checked).not.toBeChecked();
    else await expect(checked).toBeChecked();
    await expect.poll(() => main.evaluate(el => el.scrollTop)).toBe(top);
  }
  await expect(page.locator('.selection-resume')).toHaveCount(0);
  await checked.check();
  await search.fill('Marie');
  await expect(rows).toHaveCount(1);
  await expect(rows.first().getByRole('checkbox')).not.toBeChecked();
  await rows.first().getByRole('checkbox').check();
  await expect(page.locator('.selection-actions-head')).toContainText('2 sélectionnés 1 hors filtre');
  await search.fill('Introuvable');
  await expect(page.getByRole('status', { name: 'Nombre de contrats' })).toHaveText('0');
  await expect(page.locator('.selection-counter-toggle')).toHaveText('2 sélectionnés 2 hors filtre');
  await page.reload();
  await expect(page.locator('.selection-resume')).toHaveCount(0);
  await search.fill('Exemple-42');
  await expect(page.getByRole('checkbox', { name: 'Sélectionner Camille Exemple-42', exact: true })).not.toBeChecked();
});

test('moves across result pages and returns directly to the last contract', async ({ page }) => {
  const rows = page.locator('.contracts-row');
  await rows.nth(24).getByLabel('Actions autorisées').click();
  await page.getByRole('menuitem', { name: 'Voir le contrat' }).click();
  await page.getByRole('button', { name: 'Contrat suivant' }).click();
  await expect(page).toHaveURL(/contract-25$/);
  await page.getByRole('button', { name: 'Contrat précédent' }).click();
  await expect(page).toHaveURL(/contract-24$/);
  await page.getByRole('button', { name: 'Contrat suivant' }).click();
  await page.goBack();
  await expect(rows.first()).toContainText('Exemple-25');
  await expect(rows.first()).toBeInViewport();
});

test('Ctrl+F reprend les trois colonnes de la carte et son statut en bas', async ({ page }) => {
  await page.locator('.contracts-list .contracts-row').first().waitFor();
  await page.keyboard.press('Control+f');
  const dialog = page.getByRole('dialog', { name: 'Recherche rapide de contrats' });
  await dialog.getByRole('combobox').fill('Camille');
  const card = dialog.getByRole('option').first();
  await expect(card).toBeEnabled();
  await page.evaluate(() => document.fonts.ready);
  for (const width of [1440, 1024, 768]) {
    await page.setViewportSize({ width, height: 850 });
    await expect(card.locator('.contracts-top > svg')).toBeVisible();
    await expect(card.locator('.contract-card-pay > svg')).toBeVisible();
    expect(await card.evaluate(row => {
      const box = (selector: string) => row.querySelector(selector)!.getBoundingClientRect();
      const identity = box('.contracts-top');
      const job = box('.contracts-top-meta');
      const terms = box('.contract-terms');
      return identity.right <= job.left && job.right <= terms.left &&
        box('.contract-step').top >= Math.max(identity.bottom, job.bottom, terms.bottom) &&
        row.scrollWidth <= row.clientWidth + 1;
    })).toBe(true);
  }
  await dialog.getByRole('combobox').press('Enter');
  await expect(page).toHaveURL(/contrats\/contract-3$/);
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
  await rows.first().getByLabel('Actions autorisées').click();
  await page.getByRole('menuitem', { name: 'Voir le contrat' }).click();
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
  await page.goBack();
  await expect(page.locator('.selection-actions-head')).toContainText('1 sélectionné');
  await expect(rows.first()).toContainText('Exemple-4');
  await expect(rows.first().getByRole('checkbox')).toBeChecked();
  await expect(search).toHaveValue('Camille');
});

for (const phone of [false, true]) {
  test('feuille de route sans dossier sur deux pages · ' + (phone ? 'mobile' : 'ordinateur'), async ({ page }, info) => {
    if (phone) await page.setViewportSize({width:390,height:844});
    const row = page.locator('.contracts-row');
    const roadmap = (index: number) => row.nth(index).getByRole('button', {name:/^Feuille de route ·/});
    const dialog = page.getByRole('dialog');
    await expect(row.first().locator('.lucide-phone')).toHaveCount(0);
    await expect(roadmap(0)).toHaveCount(phone ? 1 : 0);
    await page.screenshot({path:info.outputPath('cards.png')});
    if (phone) {
      await roadmap(0).click();
      await dialog.getByText('Sélectionner plusieurs contrats').click();
    } else await row.first().getByRole('checkbox').check();
    await page.getByRole('button', {name:'Suivant',exact:true}).click();
    await expect(row.first()).toContainText('Exemple-25');
    await row.first().getByRole('checkbox').check();
    await page.screenshot({path:info.outputPath('multiple.png')});
    await page.getByRole('button', {name:phone ? 'Feuille de route (2)' : 'Feuille de route de la sélection'}).click();
    await expect(dialog).toContainText('2 contrats');
    const upload = async () => {
      await dialog.locator('input[multiple]').setInputFiles('public/icons/icon-192.png');
      await dialog.getByText('Enregistrer (1)').click();
      await expect(dialog).toBeHidden();
    };
    await upload();
    await expect(roadmap(0)).toHaveText('1');
    await expect(roadmap(0).locator(phone ? '.lucide-camera' : '.lucide-images')).toBeVisible();
    await expect(roadmap(1)).toHaveCount(phone ? 1 : 0);
    await page.reload();
    await expect(roadmap(0)).toHaveText('1');
    await roadmap(0).click();
    const image = dialog.getByRole('img');
    await expect(image).toHaveAttribute('src', /^data:image\/jpeg/);
    const original = await image.getAttribute('src');
    await upload();
    await expect(roadmap(0)).toHaveText('2');
    await page.getByRole('button', {name:'Précédent', exact:true}).click();
    await expect(row.first()).toContainText('Marie');
    await expect(roadmap(0)).toHaveText('1');
    await roadmap(0).click();
    await expect(image).toHaveAttribute('src', original!);
    await dialog.getByLabel('Fermer').click();
    await expect(roadmap(1)).toHaveCount(phone ? 1 : 0);
  });
}

test('cumule les recherches et propose la reprise après un changement de rubrique', async ({ page }, info) => {
  const search = page.getByRole('searchbox', { name: /Rechercher par nom/ });
  const marie = page.getByRole('checkbox', { name: 'Sélectionner Marie Jean', exact: true });
  const paul = page.getByRole('checkbox', { name: 'Sélectionner Paul Louis', exact: true });
  const counter = page.locator('.selection-counter-toggle');
  await marie.check();
  await search.fill('Paul');
  await expect(page.getByRole('status', { name: 'Nombre de contrats' })).toHaveText('1');
  await expect(paul).toBeVisible();
  await expect(counter).toHaveText('1 sélectionné 1 hors filtre');
  await expect(page.locator('.selection-resume')).toHaveCount(0);
  await paul.check();
  await expect(counter).toHaveText('2 sélectionnés 1 hors filtre');
  await page.screenshot({ path: info.outputPath('hors-filtre.png') });
  await page.locator('.sidebar-nav a[href$="/dossiers"]').click();
  await expect(page).toHaveURL(/\/dossiers$/);
  await page.locator('.sidebar-nav a[href$="/contrats"]').click();
  await resume(page, 2);
  await expect(paul).toBeChecked();
  await expect(counter).toHaveText('2 sélectionnés 1 hors filtre');
  await page.getByRole('button', { name: /Historique d.Impressions/i }).click();
  await page.getByRole('button', { name: 'Retour aux contrats' }).click();
  await expect(page.getByRole('button', { name: 'Reprendre les 2 contrats' })).toBeVisible();
  await page.screenshot({ path: info.outputPath('reprise.png') });
  await search.fill('Anne');
  const anne = page.getByRole('checkbox', { name: 'Sélectionner Anne Pierre', exact: true });
  await anne.check();
  await expect(counter).toHaveText('1 sélectionné');
  await expect(page.locator('.selection-resume')).toHaveCount(0);
  await counter.click();
  await expect(page.locator('.contracts-row')).toHaveCount(1);
  await expect(anne).toBeChecked();
  await counter.click();
  await search.clear();
  await expect(anne).toBeChecked();
  await page.getByRole('button', { name: 'Tout désélectionner' }).click();
  await expect(page.locator('.selection-resume')).toHaveCount(0);
  await expect(marie).not.toBeChecked();
  await expect(paul).not.toBeChecked();
  await expect(anne).not.toBeChecked();
});

test('relance le délai à chaque interaction et propose de reprendre la sélection après dix minutes d’inactivité', async ({ page }) => {
  await page.clock.install();
  await page.reload();
  const counter = page.locator('.selection-counter-toggle');
  await page.getByRole('checkbox', { name: 'Sélectionner cette page' }).check();
  await page.clock.fastForward(9 * 60_000);
  await page.getByRole('button', { name: 'Trier', exact: true }).click();
  await page.getByRole('menu').getByText('Plus anciens').click();
  await page.clock.fastForward(2 * 60_000);
  await expect(counter).toHaveText('25 sélectionnés');
  await page.clock.fastForward(8 * 60_000 + 1000);
  await expect(page.getByRole('button', { name: 'Reprendre les 25 contrats' })).toBeInViewport();
  await resume(page, 25);
  await expect(counter).toHaveText('25 sélectionnés');
  await counter.click();
  await expect(page.locator('.contracts-row input:checked')).toHaveCount(25);
  await expect(page.getByRole('checkbox', { name: 'Sélectionner Marie Jean' })).toBeChecked();
  await counter.click();
  await page.getByRole('button', { name: /Historique d.Impressions/i }).click();
  await page.getByRole('button', { name: 'Retour aux contrats' }).click();
  await expect(page.locator('.selection-resume')).toBeVisible();
  await page.clock.fastForward(10 * 60_000 + 1000);
  await expect(page.locator('.selection-resume')).toHaveCount(0);
});

test('garde les coches après un changement groupé de durée puis d’étape', async ({ page }) => {
  const check = page.getByRole('checkbox', { name: 'Sélectionner cette page' });
  await check.check();
  await page.getByLabel('Durée de la sélection en mois').fill('9');
  await page.getByRole('button', { name: 'Appliquer la durée' }).click();
  await expect(page.getByText(/mis à jour avec une durée de 9 mois/)).toBeVisible();
  await expect(check).toBeChecked();
  await page.getByRole('button', { name: 'Changer l’étape de la sélection' }).click();
  await page.getByRole('menu').getByText('Signé', { exact: true }).click();
  await expect(page.getByText(/passé.*à l’étape "Signé"/)).toBeVisible();
  await expect(check).toBeChecked();
  await expect(page.locator('.selection-counter-toggle')).toHaveText('25 sélectionnés');
  await expect(page.locator('.selection-resume')).toHaveCount(0);
});
