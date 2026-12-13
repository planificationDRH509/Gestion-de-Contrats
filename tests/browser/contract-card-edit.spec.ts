import { expect, test, type Locator, type Page } from '@playwright/test';
import { getFiscalYearForDate } from '../../src/lib/contractDateFilters';

async function openCard(page: Page, role = 'admin') {
  const date = new Date();
  const workspaceId = 'workspace_default';
  const user = { id: 'card-editor', workspaceId, role, name: 'Test', username: 'test', taskSessionToken: 'fixture' };
  const person = {
    id: '123-456-789-0', nif: '123-456-789-0', ninu: '9876543210', workspaceId, createdBy: user.id,
    firstName: 'Marie Anne', lastName: 'JEAN LOUIS', gender: 'Femme', address: 'Delmas', phone: '37000000',
    createdAt: date.toISOString(), updatedAt: date.toISOString()
  };
  const contract = {
    ...person, id: 'test-card', applicantId: person.id, status: 'saisie', position: 'Secrétaire',
    assignment: 'Direction sanitaire', annee_fiscale: getFiscalYearForDate(date),
    durationMonths: 6, salaryNumber: 35000, salaryText: 'TRENTE CINQ MILLE'
  };
  await page.addInitScript(({ user, person, contract }) => {
    Object.defineProperty(navigator, 'onLine', { get: () => false });
    localStorage.setItem('contribution_auth', JSON.stringify(user));
    localStorage.setItem('contribution_last_activity', String(Date.now()));
    localStorage.setItem('contribution_local_db', JSON.stringify({ contracts: [contract], applicants: [person] }));
  }, { user, person, contract });
  await page.route('**/*.supabase.co/**', route => route.abort('internetdisconnected'));
  await page.goto('http://127.0.0.1:5179/app/contrats');
  const card = page.locator('.contracts-row');
  await expect(card).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  return card;
}

async function doubleClickAt(page: Page, value: Locator, offset: number) {
  const point = await value.evaluate((element, offset) => {
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const length = node.textContent!.length;
      if (offset <= length) {
        const range = document.createRange();
        range.setStart(node, offset);
        range.collapse(true);
        const rect = range.getBoundingClientRect();
        return { x: rect.x, y: rect.y + rect.height / 2 };
      }
      offset -= length;
    }
    throw new Error('Position absente');
  }, offset);
  await page.mouse.dblclick(point.x, point.y);
}

async function checkCaret(field: Locator, offset: number) {
  await expect(field).toBeFocused();
  expect(await field.evaluate((input: HTMLInputElement) => [input.selectionStart, input.selectionEnd])).toEqual([offset, offset]);
}

test('les commandes flottent au survol sans déplacer la carte ni son pied', async ({ page }) => {
  const card = await openCard(page);
  const footer = card.locator('.contracts-actions');
  const controls = card.locator('.contract-inline-actions');
  for (const width of [1440, 820]) {
    await page.setViewportSize({ width, height: 900 });
    const before = await card.boundingBox();
    const footerBefore = await footer.boundingBox();
    await card.getByTitle('Poste', { exact: true }).dblclick();
    await expect(controls).toHaveCSS('opacity', '1');
    await expect(controls).toHaveCSS('position', 'absolute');
    expect(await card.boundingBox()).toEqual(before);
    expect(await footer.boundingBox()).toEqual(footerBefore);
    await page.mouse.move(1, 1);
    await expect(controls).toHaveCSS('opacity', '0');
    await expect(controls).toHaveCSS('pointer-events', 'none');
    await card.hover();
    await expect(controls).toHaveCSS('opacity', '1');
    const box = (await controls.boundingBox())!;
    expect(box.y).toBeGreaterThanOrEqual(footerBefore!.y);
    expect(box.y + box.height).toBeLessThanOrEqual(footerBefore!.y + footerBefore!.height);
    const field = card.getByRole('textbox', { name: 'Poste' });
    await field.fill('Responsable de la planification, de la coordination et du suivi des activités départementales');
    expect(await card.boundingBox()).toEqual(before);
    await field.fill('');
    await card.getByRole('button', { name: 'Valider' }).click();
    await expect(controls.getByRole('alert')).toBeVisible();
    expect(await card.boundingBox()).toEqual(before);
    await card.getByRole('button', { name: 'Annuler' }).click();
    await expect(controls).toHaveCount(0);
    expect(await card.boundingBox()).toEqual(before);
  }
});

test('le curseur suit le double-clic et seul Valider enregistre la correction', async ({ page }) => {
  const card = await openCard(page);
  const position = card.getByTitle('Poste', { exact: true });
  await position.click();
  await expect(card.getByRole('textbox')).toHaveCount(0);
  await doubleClickAt(page, position, 4);
  const input = card.getByRole('textbox', { name: 'Poste' });
  await checkCaret(input, 4);
  await page.keyboard.type('X');
  await expect(input).toHaveValue('SecrXétaire');
  await input.press('Enter');
  await input.blur();
  await expect(input).toHaveValue('SecrXétaire');
  await card.getByRole('button', { name: 'Annuler' }).click();
  await expect(position).toHaveText('Secrétaire');
  await doubleClickAt(page, card.getByText('Direction sanitaire', { exact: true }).first(), 10);
  await checkCaret(card.getByRole('textbox', { name: 'Affectation' }), 10);
  await page.keyboard.type('générale ');
  await card.getByRole('button', { name: 'Valider' }).click();
  await expect(card.getByTitle('Lieu d’affectation')).toHaveText('Direction générale sanitaire');
  await expect(card.getByRole('textbox')).toHaveCount(0);
  await expect(card.locator('.contract-card-pay strong')).toHaveText('35,000.00');
  await expect(card.getByRole('button', { name: 'Modifier le contrat', exact: true })).toBeVisible();
});

test('les noms composés et les montants formatés conservent la position cliquée', async ({ page }) => {
  const card = await openCard(page);
  const name = card.locator('.contracts-name');
  await doubleClickAt(page, name, 8);
  await checkCaret(card.getByRole('textbox', { name: 'Prénom' }), 8);
  await page.keyboard.press('Escape');
  await doubleClickAt(page, name, 'Marie Anne '.length + 6);
  await checkCaret(card.getByRole('textbox', { name: 'Nom', exact: true }), 6);
  await page.keyboard.press('Escape');
  const salary = card.locator('.contract-card-pay strong');
  await doubleClickAt(page, salary, 3);
  const input = card.getByRole('textbox', { name: 'Salaire' });
  await checkCaret(input, 3);
  await expect(page.getByRole('tooltip')).toHaveCount(0);
  await input.fill('35,000abc');
  const save = card.getByRole('button', { name: 'Valider' });
  await save.click();
  await expect(card.getByRole('alert')).toBeVisible();
  await expect(input).toHaveValue('35,000abc');
  await input.fill('42,500.25');
  await save.click();
  await expect(salary).toHaveText('42,500.25');
  await expect(card.getByTitle('Poste', { exact: true })).toHaveText('Secrétaire');
});

test('le double-clic cible un chiffre sans effacer les autres identifiants', async ({ page }) => {
  const card = await openCard(page);
  const identifiers = card.locator('.contracts-ids strong');
  await doubleClickAt(page, identifiers.first(), 5);
  const nif = card.getByRole('textbox', { name: 'NIF', exact: true });
  await checkCaret(nif, 5);
  await page.keyboard.type('9');
  await expect(nif).toHaveValue('123-496-789-0');
  await page.keyboard.press('Escape');
  await doubleClickAt(page, identifiers.last(), 6);
  const ninu = card.getByRole('textbox', { name: 'NINU' });
  await checkCaret(ninu, 6);
  await ninu.fill('555 444 333-2');
  await card.getByRole('button', { name: 'Valider' }).click();
  await expect(identifiers).toHaveText(['123-456-789-0', '5554443332']);
});

test('la durée et les détails dépliés se modifient sur place après contrôle', async ({ page }) => {
  const card = await openCard(page);
  await card.getByRole('button', { name: 'Actions autorisées' }).click();
  await page.getByText('Afficher les informations', { exact: true }).click();
  const details = card.locator('.contracts-meta');
  await details.getByText('6 mois', { exact: true }).dblclick();
  const duration = details.getByRole('textbox', { name: 'Durée en mois' });
  await duration.fill('13');
  const save = card.getByRole('button', { name: 'Valider' });
  await save.click();
  await expect(card.getByRole('alert')).toContainText('12 mois');
  await duration.fill('8');
  await save.click();
  await expect(card.locator('.contract-duration')).toHaveText('8 mois');
  await details.getByText('Delmas', { exact: true }).dblclick();
  await details.getByRole('textbox', { name: 'Adresse' }).fill('Delmas 33');
  await save.click();
  await expect(details.getByText('Delmas 33', { exact: true })).toBeVisible();
});

test('un lecteur ne peut pas ouvrir la saisie', async ({ page }) => {
  const card = await openCard(page, 'reader');
  await card.locator('.contracts-name').dblclick();
  await expect(card.getByRole('textbox')).toHaveCount(0);
  await expect(card.getByRole('button', { name: 'Valider' })).toHaveCount(0);
});

test.describe('téléphone', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });
  test('aucune saisie directe en portrait ni en paysage', async ({ page }) => {
    const card = await openCard(page);
    for (const viewport of [{ width: 390, height: 844 }, { width: 844, height: 390 }]) {
      await page.setViewportSize(viewport);
      const position = card.getByTitle('Poste', { exact: true });
      await position.tap();
      await position.tap();
      await position.dblclick();
      await expect(card.getByRole('textbox')).toHaveCount(0);
      await expect(card.getByRole('button', { name: 'Modifier le contrat', exact: true })).toBeVisible();
    }
  });
});
