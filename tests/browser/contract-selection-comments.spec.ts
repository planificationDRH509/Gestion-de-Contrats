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
      commentaire: index < 2 ? 'Note originale\n***\nAutre note' : null
    };
  });
  const db = { contracts, dossiers: [{
    id: 'folder', workspaceId, name: 'Dossier du Nord', status: 'active', createdBy: 'other',
    updatedAt: now.toISOString(), createdAt: now.toISOString(),
    comment: JSON.stringify([
      { id: 'my-folder-comment', text: 'Ma note de dossier', kind: 'user', authorId: actor.id, authorName: actor.name, createdAt: now.toISOString() },
      { id: 'other', text: 'Autre personne', kind: 'user', authorId: 'colleague', authorName: actor.name, createdAt: now.toISOString() },
      { id: 'auto', text: 'Commentaire automatique', kind: 'system', authorId: null, authorName: 'Système', createdAt: now.toISOString() }
    ])
  }] };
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
  await expect(field).toBeHidden();
  await page.getByRole('button', { name: 'Resélectionner (3)' }).click();
  await expect(field).toHaveValue('');
  await page.setViewportSize({ width: 1024, height: 844 });
  await field.fill('Second passage');
  await apply.click();
  await expect(page.getByRole('button', { name: 'Resélectionner (3)' })).toBeVisible();
  await expect(field).toBeHidden();

  const dialog = page.getByRole('dialog');
  const open = async (index: number) => {
    await card(index).getByRole('button', { name: 'Voir ou modifier le commentaire' }).click();
    await expect(dialog.getByRole('textbox', { name: 'Commentaire', exact: true })).toHaveValue('');
  };
  const entries = dialog.locator('article p');
  async function readComment(index: number, expected: string[]) {
    await open(index);
    await expect(entries).toHaveText(expected);
    await dialog.getByRole('button', { name: 'Annuler' }).click();
  }
  const both = ['Premier passage', 'Second passage'];
  const old = ['Note originale', 'Autre note'];
  await readComment(25, both);
  await page.reload();
  await expect(card(25)).toBeVisible();
  await page.getByLabel('Aller à la page', { exact: true }).selectOption('1');
  await readComment(0, [...old, ...both]);
  await readComment(1, old);
  await readComment(2, both);
  await open(2);
  await expect(dialog.getByText('Test', { exact: true })).toHaveCount(2);
  const input = dialog.getByRole('textbox', { name: 'Commentaire', exact: true });
  await input.fill('Texte littéral\n***\nFin');
  await input.press('Control+Enter');
  await expect(dialog).toBeHidden();
  await open(2);
  await expect(entries).toHaveText([...both, 'Texte littéral *** Fin']);
  await dialog.getByRole('button', { name: 'Modifier le commentaire' }).first().click();
  await dialog.getByRole('textbox', { name: 'Modifier le commentaire' }).fill('Passage corrigé');
  await dialog.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(dialog).toBeHidden();
  await readComment(2, ['Passage corrigé', 'Second passage', 'Texte littéral *** Fin']);

  await page.goto('http://127.0.0.1:5179/app/taches');
  await page.getByRole('link', { name: 'Commentaires', exact: true }).click();
  const comments = page.getByRole('region', { name: 'Mes commentaires' });
  await expect(comments.getByRole('article')).toHaveCount(8);
  await expect(comments.getByText('Passage corrigé')).toBeVisible();
  await expect(comments.getByText('Ma note de dossier')).toBeVisible();
  await expect(comments.getByText('Second passage')).toHaveCount(3);
  await expect(comments).not.toContainText('Note originale');
  await expect(comments).not.toContainText('Autre personne');
  await expect(comments).not.toContainText('Commentaire automatique');
  await expect(comments).not.toContainText('authorId');
  for (const width of [768, 1024, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await expect(comments.getByText('Passage corrigé')).toBeVisible();
  }
  await page.reload();
  await expect(comments.getByRole('article')).toHaveCount(8);
  await expect(comments.getByText('Passage corrigé').locator('..').getByRole('link')).toHaveAttribute('href', /[?]id=2$/);
});
