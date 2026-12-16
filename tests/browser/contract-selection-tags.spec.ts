import { expect, test, type Page } from '@playwright/test';
import { getFiscalYearForDate } from '../../src/lib/contractDateFilters';

async function openContracts(page: Page, role = 'admin') {
  const now = new Date();
  const workspaceId = 'workspace_default';
  const actor = { id: 'tag-user', workspaceId, username: 'test', name: 'Test', role, taskSessionToken: 'fixture' };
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
  return { card, checkbox };
}

test('la touche # ouvre les hashtags et le clic filtre les contrats depuis la première page', async ({ page }) => {
  const { card } = await openContracts(page, 'reader');
  await page.getByRole('button', { name: 'Suivant', exact: true }).click();
  await expect(card(25)).toBeVisible();
  const menu = page.getByRole('menu', { name: 'Filtrer par hashtag' });
  await page.keyboard.press('Shift+Digit3');
  await expect(menu.getByRole('button', { name: 'Tous les hashtags' })).toBeFocused();
  await menu.getByRole('button', { name: 'Urgent' }).click();
  await expect(menu).toBeHidden();
  await expect(page.getByTitle('Retirer le filtre hashtag')).toHaveAccessibleName('Urgent');
  await expect(page.locator('.contracts-row')).toHaveCount(3);
  for (const index of [0, 1, 25]) await expect(card(index)).toBeVisible();

  await page.locator('body').dispatchEvent('keydown', { key: '#', ctrlKey: true, altKey: true });
  await menu.getByRole('button', { name: 'Archives' }).click();
  await expect(page.locator('.contracts-row')).toHaveCount(1);
  await expect(card(0)).toBeVisible();
  await page.keyboard.press('#');
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await expect(page.getByRole('button', { name: 'Hashtag', exact: true })).toBeFocused();
  await page.getByTitle('Retirer le filtre hashtag').click();
  await expect(page.locator('.contracts-row')).toHaveCount(25);
});

test('le raccourci laisse saisir # dans la recherche et dans le menu d’ajout', async ({ page }) => {
  const { card } = await openContracts(page);
  const search = page.getByRole('searchbox', { name: 'Rechercher par nom, NIF ou NINU' });
  await search.press('Shift+Digit3');
  await expect(search).toHaveValue('#');
  await expect(page.getByRole('menu')).toHaveCount(0);
  await search.clear();
  await card(0).getByRole('button', { name: /Ajouter un hashtag/ }).click();
  const input = page.getByRole('textbox', { name: 'Rechercher ou créer un hashtag' });
  await input.press('Shift+Digit3');
  await expect(input).toHaveValue('#');
  await expect(input).toBeFocused();
  await expect(page.getByRole('menu', { name: 'Filtrer par hashtag' })).toHaveCount(0);
});

test('le clic sur le hashtag filtre la liste complète sans modifier la sélection ni les hashtags', async ({ page }) => {
  const { card, checkbox } = await openContracts(page);
  await checkbox(0).check();
  await page.getByRole('button', { name: '1 sélectionné', exact: true }).click();
  await expect(page.locator('.contracts-row')).toHaveCount(1);
  await card(0).getByText('Urgent', { exact: true }).click();
  await expect(page.getByTitle('Retirer le filtre hashtag')).toHaveAccessibleName('Urgent');
  await expect(page.locator('.contracts-row')).toHaveCount(3);
  for (const index of [0, 1, 25]) await expect(card(index)).toContainText('Urgent');
  await expect(checkbox(0)).toBeChecked();
  await card(0).getByRole('button', { name: 'Filtrer par hashtag Archives' }).click();
  await expect(page.getByTitle('Retirer le filtre hashtag')).toHaveAccessibleName('Archives');
  await expect(page.locator('.contracts-row')).toHaveCount(1);
  await expect(card(0)).toContainText('Archives');
  await expect(card(0)).toContainText('Urgent');
});

test('la croix au survol retire le hashtag de cette carte uniquement, même en sélection multiple', async ({ page }) => {
  const { card, checkbox } = await openContracts(page);
  const first = card(0);
  const add = first.getByRole('button', { name: 'Ajouter un hashtag au contrat de Marie Jean 0' });
  await expect(first.locator('.person-attachments-trigger + .contract-tag-add + .comment-trigger')).toBeVisible();
  await expect(add.locator('svg.lucide-hash')).toBeVisible();
  await checkbox(0).check();
  await checkbox(1).check();
  const urgent = first.locator('.contract-hashtag').filter({ hasText: 'Urgent' });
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
  await expect(page.getByTitle('Retirer le filtre hashtag')).toHaveCount(0);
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

test('un lecteur peut filtrer au clavier sans pouvoir modifier les hashtags', async ({ page }) => {
  const { card } = await openContracts(page, 'reader');
  await card(0).getByText('Urgent').hover();
  await expect(card(0).getByRole('button', { name: /Retirer Urgent|Ajouter un hashtag/ })).toHaveCount(0);
  await card(0).getByRole('button', { name: 'Filtrer par hashtag Urgent' }).press('Enter');
  await expect(page.locator('.contracts-row')).toHaveCount(3);
  await expect(page.getByTitle('Retirer le filtre hashtag')).toHaveAccessibleName('Urgent');
});

test.describe('sur écran tactile', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 360, height: 800 } });
  test('le toucher filtre par hashtag, la croix retire seulement le hashtag visé', async ({ page }) => {
    const { card } = await openContracts(page);
    const first = page.locator('.mobile-contract').first();
    await first.locator('.mobile-contract-toggle').tap();
    await expect(first.getByRole('button', { name: 'Retirer Urgent' })).toHaveCount(0);
    await first.getByRole('button', { name: 'Filtrer par hashtag Archives' }).tap();
    await expect(page.locator('.contracts-row')).toHaveCount(1);
    await page.setViewportSize({ width: 1280, height: 1000 });
    const remove = card(0).getByRole('button', { name: 'Retirer Urgent' });
    await expect(remove).toHaveCSS('opacity', '1');
    await remove.tap();
    await expect(card(0)).not.toContainText('Urgent');
    await expect(card(0)).toContainText('Archives');
    await expect(page.getByTitle('Retirer le filtre hashtag')).toHaveAccessibleName('Archives');
    await page.getByTitle('Retirer le filtre hashtag').tap();
    await expect(card(1)).toContainText('Urgent');
  });
});

test('removes a shared tag across pages only from selected contracts that carry it', async ({ page }) => {
  const { card, checkbox } = await openContracts(page);
  await checkbox(0).check();
  await checkbox(2).check();
  await page.getByRole('button', { name: 'Suivant', exact: true }).click();
  await checkbox(25).check();

  const manageTags = page.getByRole('button', { name: 'Gérer les hashtags de la sélection' });
  await manageTags.click();
  const menu = page.getByRole('menu');
  await expect(menu.getByRole('button', { name: 'Retirer Archives' })).toBeVisible();
  await expect(menu.getByRole('button', { name: 'Ajouter Urgent' })).toBeVisible();
  await menu.getByRole('button', { name: 'Retirer Urgent' }).click();
  await expect(page.getByText('Hashtag « Urgent » retiré de 2 contrats.')).toBeVisible();
  await expect(checkbox(25)).toBeChecked();
  await expect(card(25)).not.toContainText('Urgent');

  await page.setViewportSize({ width: 1024, height: 844 });
  await manageTags.click();
  await expect(menu.getByRole('button', { name: 'Retirer Urgent' })).toHaveCount(0);
  await expect(menu.getByRole('button', { name: 'Ajouter Urgent' })).toBeEnabled();
  await expect(menu.getByRole('button', { name: 'Retirer Archives' })).toBeVisible();
  await menu.getByRole('button', { name: 'Ajouter Archives' }).click();
  await expect(page.getByText('Hashtag « Archives » ajouté à 2 contrats.')).toBeVisible();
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
