import { expect, test } from '@playwright/test';

test('filters contracts by several users on desktop and mobile', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('contribution_auth', JSON.stringify({ id: 'me', username: 'admin', name: 'Test', role: 'admin', workspaceId: 'workspace_default', taskSessionToken: 'filter-test-token' }));
    localStorage.setItem('contribution_last_activity', String(Date.now()));
  });
  const now = new Date();
  const year = now.getMonth() >= 9 ? now.getFullYear() : now.getFullYear() - 1;
  const rows = ['me', 'alice', 'bob', 'charlie'].map((creator, index) => ({
    id_contrat: `contract-${index}`, created_by: creator, workspace_id: 'workspace_default', nif: `111-222-333-${index}`,
    titre: 'Analyste', lieu_affectation: 'Direction', salaire_en_chiffre: 30000, duree_contrat: index === 2 ? 12 : 6,
    annee_fiscale: `${year}-${year + 1}`, status: 'saisie', created_at: now.toISOString(), updated_at: now.toISOString(),
    deleted_at: null, contract_tags: [], identification: { nom: 'LOUIS', prenom: `Jean ${index}`, sexe: 'Homme', adresse: 'Delmas' }
  }));
  await page.route('**/*.supabase.co/**', async route => {
    const url = new URL(route.request().url());
    let body: unknown = [];
    if (url.pathname.endsWith('/app_users')) {
      body = url.searchParams.has('id') ? { role: 'admin' } : [
        { id: 'me', username: 'admin', full_name: 'Test' },
        { id: 'alice', username: 'alice', full_name: 'Alice Jean' },
        { id: 'bob', username: 'bob', full_name: 'Robert Pierre' },
        { id: 'charlie', username: 'charlie', full_name: 'Charles Louis' }
      ];
    }
    if (url.pathname.endsWith('/contrat')) {
      body = rows.filter(row => [...url.searchParams].every(([key, value]) => {
        if (!(key in row)) return true;
        const actual = String(row[key as keyof typeof row]);
        if (value.startsWith('eq.')) return actual === value.slice(3);
        if (value.startsWith('in.(')) return value.slice(4, -1).split(',').includes(actual);
        return true;
      }));
    }
    const count = Array.isArray(body) ? body.length : 1;
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body), headers: { 'content-range': `0-${Math.max(0, count - 1)}/${count}` } });
  });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('http://127.0.0.1:5179/app/contrats');
  const total = page.getByRole('status', { name: 'Nombre de contrats' });
  const counter = page.locator('.selection-actions-head').getByRole('status');
  const checks = page.locator('.contracts-row').getByRole('checkbox');
  await expect(total).toHaveText('1');
  await checks.first().check();
  const filters = page.locator('[aria-controls="contract-advanced-filters"]');
  const shortcuts = page.locator('#contract-advanced-filters');
  const scope = page.getByRole('group', { name: 'Vue des contrats' }).getByRole('button');
  const users = page.getByRole('button', { name: 'Sélectionner des personnes' });
  const userRows = () => page.getByRole('dialog', { name: 'Utilisateurs' }).locator('.multi-select-options label')
    .evaluateAll(labels => new Set(labels.map(label => label.getBoundingClientRect().top)).size);
  await scope.click();
  await users.click();
  const menu = page.locator('.contracts-scope-menu');
  await expect(menu.getByRole('searchbox')).toHaveCount(0);
  await expect(menu).not.toContainText('Exercice fiscal');
  const period = menu.locator('.contracts-fiscal-filter:last-child');
  await expect(period.locator('span')).toHaveText(`${String(year).slice(-2)}–${String(year + 1).slice(-2)}`);
  await expect(period.locator('svg')).toHaveCount(0);
  const leftInset = await period.evaluate(row =>
    row.querySelector('span')!.getBoundingClientRect().left - row.getBoundingClientRect().left);
  expect(leftInset).toBeGreaterThanOrEqual(0);
  expect(leftInset).toBeLessThanOrEqual(12);
  await expect(period).toHaveCSS('border-top-width', '0px');
  await page.getByRole('checkbox', { name: 'Alice Jean', exact: true }).check();
  await expect(scope).toHaveAccessibleName('Alice Jean');
  await expect(scope).not.toContainText(`${year}-${year + 1}`);
  await expect(scope.locator('.contracts-scope-label')).toHaveText('Alice Jean');
  await page.getByRole('checkbox', { name: 'Robert Pierre', exact: true }).check();
  await expect.poll(userRows).toBe(2);
  await expect(total).toHaveText('2');
  await expect(page.getByRole('button', { name: 'Reprendre le contrat' })).toBeVisible();
  await expect(checks.first()).not.toBeChecked();
  await expect(scope).toHaveAccessibleName('2 personnes');
  await expect(scope.locator('.contracts-scope-label')).toHaveText('2 personnes');
  await expect(scope).not.toContainText(`${year}-${year + 1}`);
  await expect(menu.getByRole('combobox', { name: 'Exercice fiscal' })).toHaveValue(`${year}-${year + 1}`);
  await expect(users).toHaveAttribute('aria-expanded', 'true');
  await expect(menu.getByRole('menuitemradio')).toHaveCount(2);
  await expect(menu.getByRole('menuitemradio', { name: 'Tous les contrats' })).toHaveAttribute('aria-checked', 'true');
  await page.screenshot({ path: '/tmp/contribution-users-filter-desktop.png', fullPage: true });
  await page.keyboard.press('Escape');
  await filters.click();
  await expect(shortcuts.getByRole('button', { name: 'Utilisateurs' })).toHaveCount(0);
  await shortcuts.getByRole('button', { name: 'Contrat', exact: true }).click();
  await page.getByRole('dialog', { name: 'Contrat' }).getByRole('button', { name: 'Durée' }).click();
  await page.getByRole('checkbox', { name: '6 mois', exact: true }).check();
  await expect(total).toHaveText('1');
  await page.keyboard.press('Escape');
  await page.setViewportSize({ width: 390, height: 844 });
  await scope.click();
  await users.click();
  await expect.poll(userRows).toBe(2);
  await expect(page.getByRole('checkbox', { name: 'Alice Jean', exact: true })).toBeChecked();
  await expect(page.getByRole('checkbox', { name: 'Robert Pierre', exact: true })).toBeChecked();
  await page.screenshot({ path: '/tmp/contribution-users-filter-mobile.png', fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.getByRole('checkbox', { name: 'Robert Pierre', exact: true }).uncheck();
  await expect(scope).toHaveAccessibleName('Alice Jean');
  await page.getByRole('checkbox', { name: 'Robert Pierre', exact: true }).check();
  await expect(scope).toHaveAccessibleName('2 personnes');
  await page.keyboard.press('Escape');
  await expect(checks).toHaveCount(0);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.getByRole('button', { name: 'Reprendre le contrat' }).click();
  await checks.first().check();
  await expect(counter).toHaveText('2 sélectionnés 1 hors filtre');
  await filters.click();
  await scope.click();
  await page.getByRole('menuitemradio', { name: 'Tous les contrats' }).click();
  await expect(scope).toHaveAccessibleName('Tous les contrats');
  await expect(total).toHaveText('3');
  await page.getByRole('button', { name: 'Réinitialiser', exact: true }).click();
  await expect(total).toHaveText('4');
  await page.getByRole('button', { name: 'Reprendre les 2 contrats' }).click();
  await expect(counter).toHaveText('2 sélectionnés');
  await expect(page.getByRole('checkbox', { name: /Sélectionner Jean 0/ })).toBeChecked();
  await expect(page.getByRole('checkbox', { name: /Sélectionner Jean 1/ })).toBeChecked();
});
