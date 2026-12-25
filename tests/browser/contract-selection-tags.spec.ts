import { expect, test, type Page } from '@playwright/test';
import { getFiscalYearForDate } from '../../src/lib/contractDateFilters';

async function openContracts(page: Page, role = 'admin', count = 26) {
  const now = new Date();
  const workspaceId = 'workspace_default';
  const actor = { id: 'tag-user', workspaceId, username: 'test', name: 'Test', role, taskSessionToken: 'fixture' };
  const [urgent, archive, review] = ['Urgent', 'Archives', 'À revoir'].map(name => ({
    id: name.toLowerCase(), workspaceId, name, color: '#475569', createdAt: now.toISOString(), updatedAt: now.toISOString()
  }));
  const contracts = Array.from({ length: count }, (_, index) => {
    const date = new Date(now.getTime() - index * 60_000).toISOString();
    return {
      id: String(index), workspaceId, createdBy: actor.id, firstName: 'Marie', lastName: 'Jean ' + index,
      createdAt: date, updatedAt: date, status: 'saisie', nif: String(1234567800 + index),
      annee_fiscale: getFiscalYearForDate(now), durationMonths: 6, salaryNumber: 35000,
      tags: index === 0 ? [urgent, archive] : [1, 25].includes(index) ? [urgent] : index === 3 ? [review] : []
    };
  });
  const db = {
    contracts, tags: [urgent, archive, review],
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
  return { card, checkbox };
}

test('la touche # ouvre les Post-it et le clic filtre les contrats depuis la première page', async ({ page }) => {
  const { card } = await openContracts(page, 'reader');
  await page.getByRole('button', { name: 'Suivant', exact: true }).click();
  await expect(card(25)).toBeVisible();
  const menu = page.getByRole('menu', { name: 'Filtrer par Post-it' });
  await page.keyboard.press('Shift+Digit3');
  await expect(menu.getByRole('button', { name: 'Tous les Post-it' })).toBeFocused();
  const urgent = menu.getByRole('button', { name: 'Urgent' });
  await urgent.click();
  await expect(urgent).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await expect(page.getByTitle('Retirer le filtre Post-it')).toHaveAccessibleName('Urgent');
  await expect(page.locator('.contracts-row')).toHaveCount(3);
  for (const index of [0, 1, 25]) await expect(card(index)).toBeVisible();

  await page.locator('body').dispatchEvent('keydown', { key: '#', ctrlKey: true, altKey: true });
  await menu.getByRole('button', { name: 'Archives' }).click();
  await expect(menu.locator('[aria-pressed="true"]')).toHaveCount(2);
  await expect(page.locator('.contracts-row')).toHaveCount(3);
  await urgent.press('Space');
  await expect(urgent).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('.contracts-row')).toHaveCount(1);
  await expect(card(0)).toBeVisible();
  await page.keyboard.press('#');
  await expect(menu).toBeHidden();
  await page.keyboard.press('#');
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await expect(page.getByRole('button', { name: 'Post-it', exact: true })).toBeFocused();
  await page.getByTitle('Retirer le filtre Post-it').click();
  await expect(page.locator('.contracts-row')).toHaveCount(25);
});

test('les Post-it cochés combinent les résultats, persistent et se retirent séparément', async ({ page }) => {
  const { card } = await openContracts(page, 'reader');
  const trigger = page.getByRole('button', { name: 'Post-it', exact: true });
  const menu = page.getByRole('menu', { name: 'Filtrer par Post-it' });
  const chips = page.getByTitle('Retirer le filtre Post-it');
  await trigger.click();
  for (const name of ['Urgent', 'Archives', 'À revoir']) {
    await menu.getByRole('button', { name }).click();
  }
  await expect(menu.locator('[aria-pressed="true"]')).toHaveCount(3);
  await expect(page.locator('.contracts-row')).toHaveCount(4);
  for (const index of [0, 1, 3, 25]) await expect(card(index)).toBeVisible();
  await page.reload();
  await expect(chips).toHaveCount(3);
  await expect(page.locator('.contracts-row')).toHaveCount(4);
  await chips.filter({ hasText: 'Urgent' }).click();
  await expect(chips).toHaveCount(2);
  await expect(page.locator('.contracts-row')).toHaveCount(2);
  await expect(card(0)).toContainText('Urgent');
  await expect(card(3)).toBeVisible();
  await trigger.click();
  await menu.getByRole('button', { name: 'Tous les Post-it' }).click();
  await expect(chips).toHaveCount(0);
  await expect(page.locator('.contracts-row')).toHaveCount(25);
});

test('le raccourci laisse saisir # dans la recherche et dans le menu d’ajout', async ({ page }) => {
  const { card } = await openContracts(page);
  const search = page.getByRole('searchbox', { name: 'Rechercher par nom, NIF ou NINU' });
  await search.press('Shift+Digit3');
  await expect(search).toHaveValue('#');
  await expect(page.getByRole('menu')).toHaveCount(0);
  await search.clear();
  await card(0).getByRole('button', { name: /Ajouter un Post-it/ }).click();
  const input = page.getByRole('textbox', { name: 'Rechercher ou créer un Post-it' });
  await input.press('Shift+Digit3');
  await expect(input).toHaveValue('#');
  await expect(input).toBeFocused();
  await expect(page.getByRole('menu', { name: 'Filtrer par Post-it' })).toHaveCount(0);
});

test('un Post-it de 15 caractères reste dans la barre du bas sans agrandir la carte', async ({ page }) => {
  const { card } = await openContracts(page);
  const target = card(2);
  const footer = target.locator('.contracts-actions');
  await expect(footer).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  const height = await target.evaluate(row => row.offsetHeight);
  const name = 'À vérifier 2026';
  await footer.getByRole('button', { name: /Ajouter un Post-it/ }).click();
  const input = page.getByRole('textbox', { name: 'Rechercher ou créer un Post-it' });
  await input.fill(name + ' en priorité');
  await expect(input).toHaveValue(name);
  await input.press('Enter');
  const note = footer.getByRole('button', { name: 'Filtrer par Post-it ' + name, exact: true });
  await expect(note).toBeVisible();
  await expect(target.locator('.contracts-main .post-it')).toHaveCount(0);
  expect(await target.evaluate(row => row.offsetHeight)).toBe(height);
  await page.reload();
  await expect(note).toBeVisible();
});

test('plusieurs Post-it laissent les commandes sur la même ligne aux largeurs intermédiaires', async ({ page }) => {
  const { card } = await openContracts(page);
  await expect(card(0).locator('.contracts-actions .post-it')).toHaveCount(2);
  await page.evaluate(() => document.fonts.ready);
  for (const width of [961, 1024, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    const height = await card(2).evaluate(row => row.offsetHeight);
    expect(await card(0).evaluate(row => row.offsetHeight)).toBe(height);
    await expect(card(0).getByRole('button', { name: 'Actions autorisées' })).toBeInViewport();
    const last = card(0).getByRole('button', { name: 'Filtrer par Post-it Archives' });
    await last.focus();
    await expect(last).toBeInViewport();
  }
});

test('le formulaire limite aussi le nom du Post-it à 15 caractères', async ({ page }) => {
  await openContracts(page);
  await page.evaluate(() => localStorage.setItem('new_contract_entry_mode', 'form'));
  await page.goto('http://127.0.0.1:5179/app/contrats/nouveau');
  const input = page.getByRole('textbox', { name: 'Ajouter un Post-it' });
  await input.pressSequentially('Révision finale suite');
  await expect(input).toHaveValue('Révision finale');
  await page.getByRole('button', { name: 'Créer le Post-it « Révision finale »' }).click();
  await expect(page.locator('.contract-tag-selector-selected .post-it')).toHaveText('Révision finale');
});

test('le clic sur le Post-it filtre la liste et conserve les coches', async ({ page }) => {
  const { card, checkbox } = await openContracts(page);
  await checkbox(0).check();
  await page.getByRole('button', { name: '1 sélectionné', exact: true }).click();
  await expect(page.locator('.contracts-row')).toHaveCount(1);
  await card(0).getByText('Urgent', { exact: true }).click();
  await expect(page.getByTitle('Retirer le filtre Post-it')).toHaveAccessibleName('Urgent');
  await expect(page.locator('.contracts-row')).toHaveCount(3);
  for (const index of [0, 1, 25]) await expect(card(index)).toContainText('Urgent');
  await expect(checkbox(0)).toBeChecked();
  await card(0).getByRole('button', { name: 'Filtrer par Post-it Archives' }).click();
  await expect(page.getByTitle('Retirer le filtre Post-it')).toHaveAccessibleName('Archives');
  await expect(page.locator('.contracts-row')).toHaveCount(1);
  await expect(card(0)).toContainText('Archives');
  await expect(card(0)).toContainText('Urgent');
});

test('la croix au survol retire le Post-it de cette carte uniquement, même en sélection multiple', async ({ page }) => {
  const { card, checkbox } = await openContracts(page);
  const first = card(0);
  const add = first.getByRole('button', { name: 'Ajouter un Post-it au contrat de Marie Jean 0' });
  await expect(first.locator('.person-attachments-trigger + .contract-tag-add + .comment-trigger')).toBeVisible();
  await expect(add.locator('svg.lucide-sticky-note')).toBeVisible();
  await checkbox(0).check();
  await checkbox(1).check();
  const urgent = first.locator('.post-it').filter({ hasText: 'Urgent' });
  const remove = urgent.getByRole('button', { name: 'Retirer Urgent' });
  const other = first.getByRole('button', { name: 'Retirer Archives' });
  await expect(remove).toHaveCSS('opacity', '0');
  const before = await first.boundingBox();
  await urgent.hover();
  await expect(remove).toHaveCSS('opacity', '1');
  await expect(other).toHaveCSS('opacity', '0');
  expect(await first.boundingBox()).toEqual(before);
  await remove.click();
  await expect(urgent).toHaveCount(0);
  await expect(page.getByTitle('Retirer le filtre Post-it')).toHaveCount(0);
  await expect(page.locator('.contracts-row')).toHaveCount(25);
  await expect(first).toContainText('Archives');
  await expect(card(1)).toContainText('Urgent');
  await expect(checkbox(0)).toBeChecked();
  await expect(checkbox(1)).toBeChecked();
  await page.reload();
  await expect(first).toContainText('Archives');
  await expect(first).not.toContainText('Urgent');
  await expect(card(1)).toContainText('Urgent');
  await add.click();
  await page.getByRole('menu').getByRole('button', { name: 'Ajouter Urgent' }).click();
  await expect(urgent).toBeVisible();
  await other.focus();
  await expect(other).toHaveCSS('opacity', '1');
  await page.keyboard.press('Enter');
  await expect(first).not.toContainText('Archives');
});

test('un lecteur peut filtrer au clavier sans pouvoir modifier les Post-it', async ({ page }) => {
  const { card } = await openContracts(page, 'reader');
  await card(0).getByText('Urgent').hover();
  await expect(card(0).getByRole('button', { name: /Retirer Urgent|Ajouter un Post-it/ })).toHaveCount(0);
  await card(0).getByRole('button', { name: 'Filtrer par Post-it Urgent' }).press('Enter');
  await expect(page.locator('.contracts-row')).toHaveCount(3);
  await expect(page.getByTitle('Retirer le filtre Post-it')).toHaveAccessibleName('Urgent');
});

test.describe('sur écran tactile', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 360, height: 800 } });
  test('le menu permet de cocher et décocher plusieurs Post-it sans se refermer', async ({ page }) => {
    await openContracts(page, 'reader');
    await page.locator('[aria-controls="contract-advanced-filters"]').tap();
    const trigger = page.getByRole('button', { name: 'Post-it', exact: true });
    await trigger.tap();
    const menu = page.getByRole('menu', { name: 'Filtrer par Post-it' });
    await menu.getByRole('button', { name: 'Archives' }).tap();
    await menu.getByRole('button', { name: 'À revoir' }).tap();
    await expect(menu).toBeInViewport({ ratio: 1 });
    await expect(page.locator('.mobile-contract')).toHaveCount(2);
    await menu.getByRole('button', { name: 'Archives' }).tap();
    await trigger.tap();
    await expect(menu).toBeHidden();
    await expect(page.getByTitle('Retirer le filtre Post-it')).toHaveAccessibleName('À revoir');
    await expect(page.locator('.mobile-contract')).toHaveCount(1);
  });

  test('le toucher filtre par Post-it, la croix retire seulement le Post-it visé', async ({ page }) => {
    const { card } = await openContracts(page);
    const first = page.locator('.mobile-contract').first();
    await first.locator('.mobile-contract-toggle').tap();
    await expect(first.getByRole('button', { name: 'Retirer Urgent' })).toHaveCount(0);
    await first.getByRole('button', { name: 'Filtrer par Post-it Archives' }).tap();
    await expect(page.locator('.contracts-row')).toHaveCount(1);
    await page.setViewportSize({ width: 1280, height: 1000 });
    const remove = card(0).getByRole('button', { name: 'Retirer Urgent' });
    await expect(remove).toHaveCSS('opacity', '1');
    await remove.tap();
    await expect(card(0)).not.toContainText('Urgent');
    await expect(card(0)).toContainText('Archives');
    await expect(page.getByTitle('Retirer le filtre Post-it')).toHaveAccessibleName('Archives');
    await page.getByTitle('Retirer le filtre Post-it').tap();
    await expect(card(1)).toContainText('Urgent');
  });
});

test('ajoute et retire un Post-it sur 1 000 contrats avec une seule notification par action', async ({ page }) => {
  const { card } = await openContracts(page, 'admin', 1000);
  await page.getByRole('checkbox', { name: 'Sélectionner cette page' }).check();
  await page.getByRole('button', { name: /^Sélectionner 1\s?000$/ }).click();
  const manage = page.getByRole('button', { name: 'Gérer les Post-it de la sélection' });
  const menu = page.getByRole('menu');
  await manage.click();
  await page.evaluate(() => {
    let count = 0;
    window.addEventListener('contribution-offline-sync', event => {
      if ((event as CustomEvent).detail?.queued) document.body.dataset.queued = String(++count);
    });
  });
  await menu.getByRole('button', { name: 'Ajouter Urgent' }).click();
  await expect(page.getByText('Post-it « Urgent » ajouté à 997 contrats.')).toBeVisible();
  await expect(page.locator('body')).toHaveAttribute('data-queued', '1');
  await manage.click();
  await expect(menu.getByRole('button', { name: 'Ajouter Urgent' })).toHaveCount(0);
  await menu.getByRole('button', { name: 'Retirer Urgent' }).click();
  await expect(page.getByText('Post-it « Urgent » retiré de 1000 contrats.')).toBeVisible();
  await expect(page.locator('body')).toHaveAttribute('data-queued', '2');
  await expect(page.locator('.selection-counter-toggle')).toHaveText(/1\s?000 sélectionnés/);
  await page.reload();
  await expect(card(0)).toContainText('Archives');
  await expect(card(0)).not.toContainText('Urgent');
  await expect(card(3)).toContainText('À revoir');
});

test('removes a shared tag across pages only from selected contracts that carry it', async ({ page }) => {
  const { card, checkbox } = await openContracts(page);
  await checkbox(0).check();
  await checkbox(2).check();
  await page.getByRole('button', { name: 'Suivant', exact: true }).click();
  await checkbox(25).check();

  const manageTags = page.getByRole('button', { name: 'Gérer les Post-it de la sélection' });
  await manageTags.click();
  const menu = page.getByRole('menu');
  await expect(menu.getByRole('button', { name: 'Retirer Archives' })).toBeVisible();
  await expect(menu.getByRole('button', { name: 'Ajouter Urgent' })).toBeVisible();
  await menu.getByRole('button', { name: 'Retirer Urgent' }).click();
  await expect(page.getByText('Post-it « Urgent » retiré de 2 contrats.')).toBeVisible();
  await expect(checkbox(25)).toBeChecked();
  await expect(card(25)).not.toContainText('Urgent');

  await page.setViewportSize({ width: 1024, height: 844 });
  await manageTags.click();
  await expect(menu.getByRole('button', { name: 'Retirer Urgent' })).toHaveCount(0);
  await expect(menu.getByRole('button', { name: 'Ajouter Urgent' })).toBeEnabled();
  await expect(menu.getByRole('button', { name: 'Retirer Archives' })).toBeVisible();
  await menu.getByRole('button', { name: 'Ajouter Archives' }).click();
  await expect(page.getByText('Post-it « Archives » ajouté à 2 contrats.')).toBeVisible();
  await expect(page.locator('.selection-counter-toggle')).toHaveText('3 sélectionnés');
  await manageTags.click();
  await expect(menu.getByRole('button', { name: 'Ajouter Archives' })).toHaveCount(0);
  await expect(menu.getByRole('button', { name: 'Retirer Archives' })).toBeVisible();
  await page.reload();
  await expect(card(25)).toBeVisible();
  await page.getByLabel('Aller à la page', { exact: true }).selectOption('1');
  await expect(card(0)).toContainText('Archives');
  await expect(card(0)).not.toContainText('Urgent');
  await expect(card(1)).toContainText('Urgent');
  await expect(card(1)).not.toContainText('Archives');
  await expect(card(2)).toContainText('Archives');
  await expect(card(2)).not.toContainText('Urgent');
});
