import { expect, test } from '@playwright/test';
import { getFiscalYearForDate } from '../../src/lib/contractDateFilters';

test('appends a comment to each checked contract across pages and preserves earlier entries', async ({ page }) => {
  const now = new Date();
  const workspaceId = 'workspace_default';
  const actor = { id: 'comment-user', workspaceId, username: 'test', name: 'Test', role: 'admin', taskSessionToken: 'fixture' };
  const contracts = Array.from({ length: 26 }, (_, index) => {
    const date = new Date(now.getTime() - index * 60_000).toISOString();
    return {
      id: String(index), workspaceId, createdBy: actor.id, firstName: 'Marie', lastName: 'Jean ' + index,
      createdAt: date, updatedAt: date, status: 'saisie', nif: String(1234567800 + index),
      annee_fiscale: getFiscalYearForDate(now), durationMonths: 6, salaryNumber: 35000,
      commentaire: index < 2 ? 'Note originale' : null
    };
  });
  const db = { contracts };
  await page.addInitScript(({ actor, db }) => {
    Object.defineProperty(navigator, 'onLine', { get: () => false });
    localStorage.setItem('contribution_auth', JSON.stringify(actor));
    localStorage.setItem('contribution_last_activity', String(Date.now()));
    if (!sessionStorage.getItem('seeded-comments')) {
      localStorage.setItem('contribution_local_db', JSON.stringify(db));
      sessionStorage.setItem('seeded-comments', '1');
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

  const field = page.getByRole('textbox', { name: 'Commentaire', exact: true });
  const apply = page.getByRole('button', { name: 'Ajouter le commentaire à la sélection' });
  await field.fill('  ');
  await expect(apply).toBeDisabled();
  await field.fill('Premier passage');
  await field.press('Enter');
  await expect(page.getByText('Commentaire ajouté à 3 contrats.')).toBeVisible();
  await expect(field).toHaveValue('');
  await page.setViewportSize({ width: 390, height: 844 });
  await field.fill('Second passage');
  await apply.click();
  await expect(field).toHaveValue('');

  async function readComment(index: number, expected: string) {
    await card(index).getByRole('button', { name: 'Voir ou modifier le commentaire' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('textbox')).toHaveValue(expected);
    await dialog.getByRole('button', { name: 'Annuler' }).click();
  }
  const both = 'Premier passage\n***\nSecond passage';
  await readComment(25, both);
  await page.reload();
  await expect(card(25)).toBeVisible();
  await page.getByRole('button', { name: 'Première page' }).click();
  await readComment(0, 'Note originale\n***\n' + both);
  await readComment(1, 'Note originale');
  await readComment(2, both);
});
