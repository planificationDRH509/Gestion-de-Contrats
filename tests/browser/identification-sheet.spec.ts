import { expect, test } from '@playwright/test';

test('Identification suit la colonne active et rattache les erreurs à la bonne fiche', async ({ page }) => {
  await page.setViewportSize({ width: 1180, height: 850 });
  await page.addInitScript(() => {
    localStorage.setItem('contribution_auth', JSON.stringify({
      id: 'identity-sheet', username: 'admin', name: 'Test', workspaceId: 'workspace_default',
      role: 'admin', taskSessionToken: 'fixture'
    }));
    localStorage.setItem('contribution_last_activity', String(Date.now()));
    localStorage.setItem('sidebar-width', '318');
  });
  await page.route('**/*.supabase.co/**', route => {
    const path = new URL(route.request().url()).pathname;
    const body = path.endsWith('/app_users') ? { role: 'admin' } : path.endsWith('/identification') ? [{
      nif: '123-456-789-0', prenom: 'Marie', nom: 'Jean', sexe: 'Femme', adresse: 'Delmas',
      workspace_id: 'workspace_default', created_at: new Date().toISOString(), deleted_at: null
    }] : [];
    return route.fulfill({ json: body, headers: { 'content-range': Array.isArray(body) && !body.length ? '*/0' : '0-0/1' } });
  });

  await page.goto('http://127.0.0.1:5179/app/identification');
  const sheet = page.locator('.identification-sheet-wrapper');
  const sidebar = page.locator('.sidebar');
  const rows = sheet.locator('.contracts-sheet-row-shell');
  const first = rows.first();
  const existing = rows.filter({ hasText: 'Marie' });
  const header = sheet.locator('.contracts-sheet-head-cell.is-active-column');
  await expect(existing).toBeVisible();
  await expect(sidebar).toHaveCSS('width', '76px');
  await first.locator('[data-sheet-col="0"]').fill('9876543210');
  const name = first.locator('[data-sheet-col="1"]');
  await expect(name).toBeFocused();
  await expect(header).toHaveText('Prénom');
  await name.fill('Rose');
  await name.press('Enter');
  await expect(header).toHaveText('Nom');
  const error = first.locator('.sheet-row-messages');
  await expect(error).toContainText('Le nom est obligatoire.');
  await expect(rows.nth(1).locator('.sheet-row-messages')).toHaveCount(0);
  const tint = await first.locator('[data-field="lastName"]').evaluate(el => getComputedStyle(el).backgroundColor);
  await expect(existing.locator('[data-field="lastName"]')).toHaveCSS('background-color', tint);
  await expect(existing.locator('[data-field="firstName"]')).not.toHaveCSS('background-color', tint);

  await sheet.getByLabel('Zoom du tableur').selectOption('150');
  const scroll = sheet.locator('.contracts-sheet-scroll');
  await scroll.evaluate(el => { el.scrollLeft = el.scrollWidth; });
  await expect(sheet.locator('.contracts-sheet-head-cell').last()).toBeInViewport();
  await expect(error.locator('.contracts-sheet-inline-error')).toBeInViewport({ ratio: 1 });
  await sheet.getByRole('button', { name: 'Ajuster les colonnes' }).click();
  await expect.poll(() => scroll.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);

  await existing.hover();
  await existing.getByRole('button', { name: 'Modifier' }).click();
  const editing = sheet.locator('.is-editing');
  const editName = editing.locator('[data-sheet-col="1"]');
  await editName.fill('');
  await editing.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(editing.locator('.sheet-row-messages')).toContainText('Le prénom est obligatoire.');
  await editName.focus();
  await expect(header).toHaveText('Prénom');
  await editName.press('Escape');
  await expect(header).toHaveCount(0);
  await expect(existing).toBeVisible();
  await expect(existing.locator('.sheet-row-messages')).toHaveCount(0);
  await sidebar.getByRole('link', { name: 'Contrats', exact: true }).click();
  await expect(sidebar).toHaveCSS('width', '318px');
});
