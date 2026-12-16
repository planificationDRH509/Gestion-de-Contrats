import { devices, expect, test, type Locator, type Page } from '@playwright/test';
import { getFiscalYearForDate } from '../../src/lib/contractDateFilters';

async function openCard(page: Page, role = 'admin', lot?: 'open' | 'sealed', position = 'Secrétaire') {
  const date = new Date();
  const workspaceId = 'workspace_default';
  const user = { id: 'card-editor', workspaceId, role, name: 'Test', username: 'test', taskSessionToken: 'fixture' };
  const person = {
    id: '123-456-789-0', nif: '123-456-789-0', ninu: '9876543210', workspaceId, createdBy: user.id,
    firstName: 'Marie Anne', lastName: 'JEAN LOUIS', gender: 'Femme', address: 'Delmas', phone: '37000000',
    createdAt: date.toISOString(), updatedAt: date.toISOString()
  };
  const contract = {
    ...person, id: 'test-card', applicantId: person.id, status: 'saisie', position,
    assignment: 'Direction sanitaire', annee_fiscale: getFiscalYearForDate(date),
    durationMonths: 6, salaryNumber: 35000, salaryText: 'TRENTE CINQ MILLE'
  };
  await page.addInitScript(({ user, person, contract, lot }) => {
    Object.defineProperty(navigator, 'onLine', { get: () => false });
    localStorage.setItem('contribution_auth', JSON.stringify(user));
    localStorage.setItem('contribution_last_activity', String(Date.now()));
    const contractLists = lot ? [{ id: 'lot-1', workspaceId: user.workspaceId, createdAt: contract.createdAt,
      history: [], members: [contract], durationMonths: contract.durationMonths, version: 1,
      sealedAt: lot === 'sealed' ? contract.createdAt : null }] : [];
    const other = { ...person, id: '321-654-987-0', nif: '321-654-987-0', ninu: '1234567890', firstName: 'Paul' };
    const outside = { ...contract, ...other, id: 'outside-lot', applicantId: other.id };
    localStorage.setItem('contribution_local_db', JSON.stringify({
      contracts: lot ? [contract, outside] : [contract], applicants: lot ? [person, other] : [person], contractLists
    }));
  }, { user, person, contract, lot });
  await page.route('**/*.supabase.co/**', route => route.abort('internetdisconnected'));
  await page.goto('http://127.0.0.1:5179/app/contrats');
  const cards = page.locator('.contracts-row');
  const card = lot ? cards.filter({ has: page.locator('.contracts-name', { hasText: 'Marie Anne' }) }) : cards;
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
    await card.locator('.contracts-top-meta [data-contract-field="position"]').dblclick();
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
  const position = card.locator('.contracts-top-meta [data-contract-field="position"]');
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
  await expect(card.locator('.contracts-top-meta [data-contract-field="assignment"]')).toHaveText('Direction générale sanitaire');
  await expect(card.getByRole('textbox')).toHaveCount(0);
  await expect(card.locator('.contract-card-pay strong')).toHaveText('35,000.00');
  await expect(card.getByRole('button', { name: 'Modifier le contrat', exact: true })).toBeVisible();
});

test('un titre suggéré prévisualise puis enregistre le salaire du palier choisi', async ({ page }) => {
  await page.addInitScript(() => {
    const positions = ['Infirmière', 'Infirmière de ligne', 'Infirmière auxiliaire', 'Infirmière retraitée'].map((feminine, i) => ({
      id: 'poste-' + i, feminine, masculine: feminine.replace('Infirmière', 'Infirmier'),
      active: i < 3, category: 'Soins', jobType: 'Technique', aliases: [], salaries: i ? [40000] : [35000, 45000]
    }));
    localStorage.setItem('contribution_salary_grid_v1:remote', JSON.stringify(positions));
  });
  const card = await openCard(page);
  const before = await card.boundingBox();
  const title = card.locator('.contracts-top-meta [data-contract-field="position"]');
  await doubleClickAt(page, title, 4);
  const input = card.getByRole('textbox', { name: 'Poste' });
  const menu = page.getByRole('listbox', { name: 'Poste' });
  await checkCaret(input, 4);
  await expect(menu).toHaveCount(0);
  await input.fill('i');
  await expect(menu).toHaveCount(0);
  await input.fill('infirmiere');
  await expect(menu.getByRole('option')).toHaveCount(4);
  await expect(menu.locator('.autocomplete-item-label')).toHaveText([
    'Infirmière', 'Infirmière', 'Infirmière de ligne', 'Infirmière auxiliaire'
  ]);
  await expect(menu).not.toContainText('retraitée');
  await expect(menu).toBeInViewport({ ratio: 1 });
  expect(await card.boundingBox()).toEqual(before);
  await input.press('Escape');
  await expect(menu).toHaveCount(0);
  await expect(input).toHaveValue('infirmiere');
  await input.fill('infirm');
  await input.press('ArrowDown');
  await input.press('ArrowDown');
  await input.press('Enter');
  await expect(menu).toHaveCount(0);
  await expect(input).toHaveValue('Infirmière de ligne');
  await expect(input).toBeFocused();
  const salary = card.locator('.contract-card-pay strong');
  await expect(salary).toHaveText('40,000.00');
  await expect(salary.locator('.contract-auto-change')).toHaveCSS('animation-iteration-count', '3');
  await expect(salary.locator('.contract-auto-change')).toHaveCSS('animation-duration', '1s');
  expect(await card.boundingBox()).toEqual(before);
  await card.getByRole('button', { name: 'Valider' }).click();
  await expect(title).toHaveText('Infirmière de ligne');
  await expect(salary).toHaveText('40,000.00');
  await expect(input).toHaveCount(0);
  await page.reload();
  await expect(title).toHaveText('Infirmière de ligne');
  await expect(salary).toHaveText('40,000.00');
});

async function openGradedCard(page: Page, position = 'Opératrice informatique 1') {
  await page.addInitScript(() => {
    const grid = [35000, 42000, 28000, 23500].map((price, index) => ({
      id: String(index), masculine: 'Opérateur informatique ' + (index + 1),
      feminine: 'Opératrice informatique ' + (index + 1), category: 'Administration',
      jobType: 'Technique', active: index !== 3, aliases: [], salaries: [price]
    }));
    grid.push({ ...grid[0], id: 'ing', masculine: 'Ingénieur', feminine: 'Ingénieure', salaries: [35000, 75000] });
    localStorage.setItem('contribution_salary_grid_v1:remote', JSON.stringify(grid));
  });
  return openCard(page, 'admin', undefined, position);
}

test('un autre salaire adapte le numéro du titre sans imposer un montant à la saisie libre', async ({ page }) => {
  const card = await openGradedCard(page);
  const title = card.locator('.contracts-top-meta [data-contract-field="position"]');
  const salary = card.locator('.contract-card-pay strong');
  const menu = page.getByRole('listbox', { name: 'Salaire' });
  const input = card.getByRole('textbox', { name: 'Salaire' });
  await doubleClickAt(page, salary, 3);
  await checkCaret(input, 3);
  await expect(menu.locator('.autocomplete-item-label')).toHaveText(['42,000.00', '28,000.00']);
  await menu.getByRole('option', { name: /28,000/ }).click();
  await expect(title).toHaveText('Opératrice informatique 3');
  await expect(title.locator('.contract-auto-change')).toHaveCSS('animation-iteration-count', '3');
  await expect(input).toHaveValue('28,000.00');
  await card.hover();
  await card.getByRole('button', { name: 'Annuler' }).click();
  await expect(title).toHaveText('Opératrice informatique 1');
  await expect(salary).toHaveText('35,000.00');
  await salary.dblclick();
  await menu.getByRole('option', { name: /42,000/ }).click();
  await card.hover();
  await card.getByRole('button', { name: 'Valider' }).click();
  await expect(input).toHaveCount(0);
  await page.reload();
  await expect(title).toHaveText('Opératrice informatique 2');
  await expect(salary).toHaveText('42,000.00');
  await salary.dblclick();
  await input.fill('39123.45');
  await expect(menu).toHaveCount(0);
  await card.getByRole('button', { name: 'Valider' }).click();
  await expect(salary).toHaveText('39,123.45');
  await expect(title).toHaveText('Opératrice informatique 2');
});

test('un retour au palier initial ne laisse pas de modification en attente', async ({ page }) => {
  const card = await openGradedCard(page);
  const salary = card.locator('.contract-card-pay strong');
  await salary.dblclick();
  await page.getByRole('option', { name: /28,000/ }).click();
  await card.getByRole('textbox', { name: 'Salaire' }).dblclick();
  await expect(page.getByRole('listbox').locator('.autocomplete-item-label')).toHaveText(['35,000.00', '42,000.00']);
  await page.getByRole('option', { name: /35,000/ }).click();
  await page.mouse.wheel(0, 40);
  await expect(card.getByRole('textbox')).toHaveCount(0);
  await expect(card.locator('.contracts-top-meta [data-contract-field="position"]')).toHaveText('Opératrice informatique 1');
  await expect(salary).toHaveText('35,000.00');
});

test('une suggestion à titre identique peut modifier seulement le salaire', async ({ page }) => {
  const card = await openGradedCard(page, 'Ingénieure');
  const title = card.locator('.contracts-top-meta [data-contract-field="position"]');
  const salary = card.locator('.contract-card-pay strong');
  await title.dblclick();
  await page.getByRole('listbox', { name: 'Poste' }).getByRole('option', { name: /Ingénieure/ }).click();
  await expect(salary).toHaveText('75,000.00');
  await card.hover();
  await card.getByRole('button', { name: 'Valider' }).click();
  await expect(title).toHaveText('Ingénieure');
  await expect(salary).toHaveText('75,000.00');
});

test('le palier peut être ajusté avant validation et une correction libre retire le salaire suggéré', async ({ page }) => {
  const card = await openGradedCard(page, 'Secrétaire');
  const title = card.locator('.contracts-top-meta [data-contract-field="position"]');
  const salary = card.locator('.contract-card-pay strong');
  await title.dblclick();
  const field = card.getByRole('textbox', { name: 'Poste' });
  await field.fill('opéra');
  await page.getByRole('option', { name: /informatique 2/ }).click();
  await expect(salary).toHaveText('42,000.00');
  await field.fill('Saisie libre');
  await expect(salary).toHaveText('35,000.00');
  await field.fill('opéra');
  await page.getByRole('option', { name: /informatique 2/ }).click();
  await salary.dblclick();
  await page.getByRole('listbox', { name: 'Salaire' }).getByRole('option', { name: /28,000/ }).click();
  await expect(title).toHaveText('Opératrice informatique 3');
  await card.hover();
  await card.getByRole('button', { name: 'Valider' }).click();
  await expect(salary).toHaveText('28,000.00');
  await expect(title).toHaveText('Opératrice informatique 3');
});

test('les affectations restent facultatives et se choisissent à la souris dans la carte et ses détails', async ({ page }) => {
  await page.addInitScript(() => {
    const institutions = ['Hôpital de Delmas', 'Hôpital du Cap', 'Hôpital de Jacmel'].map((label, i) => ({
      id: 'lieu-' + i, label, order: i, addressKeywords: [],
      commune: ['Delmas', 'Cap-Haïtien', 'Jacmel'][i], department: ['Ouest', 'Nord', 'Sud-Est'][i]
    }));
    localStorage.setItem('contribution_suggestions_db:workspace_default:institutions', JSON.stringify(institutions));
  });
  await page.setViewportSize({ width: 820, height: 620 });
  const card = await openCard(page);
  const assignment = card.locator('.contracts-top-meta [data-contract-field="assignment"]');
  const field = card.getByRole('textbox', { name: 'Affectation' });
  const menu = page.getByRole('listbox', { name: 'Affectation' });
  await assignment.dblclick();
  await field.fill('Saisie libre');
  await expect(menu).toHaveCount(0);
  await field.fill('hop');
  await expect(menu.getByRole('option')).toHaveCount(3);
  await expect(menu.getByRole('option').first()).toContainText('Delmas · Ouest');
  await expect(menu).toBeInViewport({ ratio: 1 });
  await menu.getByRole('option', { name: /Jacmel/ }).click();
  await expect(field).toHaveValue('Hôpital de Jacmel');
  await expect(menu).toHaveCount(0);
  await card.hover();
  await card.getByRole('button', { name: 'Annuler' }).click();
  await expect(assignment).toHaveText('Direction sanitaire');
  await card.getByRole('button', { name: 'Actions autorisées' }).click();
  await page.getByText('Afficher les informations', { exact: true }).click();
  await card.locator('.contracts-meta [data-contract-field="assignment"]').dblclick();
  await field.fill('hop');
  await menu.getByRole('option', { name: /Delmas/ }).click();
  await card.hover();
  await card.getByRole('button', { name: 'Valider' }).click();
  await expect(assignment).toHaveText('Hôpital de Delmas');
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
  await expect(card.locator('.contracts-top-meta [data-contract-field="position"]')).toHaveText('Secrétaire');
});

test('le double-clic après le nom permet d’annuler ou de valider le sexe', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('contribution_salary_grid_v1:remote', JSON.stringify([{
      id: 'soins', feminine: 'Infirmière', masculine: 'Infirmier', active: true,
      category: 'Soins', jobType: 'Technique', aliases: [], salaries: [35000]
    }]));
  });
  const card = await openCard(page, 'admin', undefined, 'Infirmière');
  const gender = card.locator('.contract-gender');
  const select = card.getByRole('combobox', { name: 'Sexe' });
  const position = card.locator('.contracts-top-meta [data-contract-field="position"]');
  const before = await card.boundingBox();
  await gender.dblclick();
  await expect(select).toBeFocused();
  await expect(select).toHaveValue('Femme');
  expect(await card.boundingBox()).toEqual(before);
  await select.selectOption('Homme');
  await card.getByRole('button', { name: 'Annuler' }).click();
  await expect(gender).toHaveText('Femme');
  await expect(position).toHaveText('Infirmière');

  await gender.dblclick();
  await select.selectOption('Homme');
  await card.getByRole('button', { name: 'Valider' }).click();
  await expect(gender).toHaveText('Homme');
  await expect(position).toHaveText('Infirmier');
  await expect(card.locator('.contract-card-pay strong')).toHaveText('35,000.00');
  await expect(card.locator('.contracts-name')).toHaveText('Marie Anne JEAN LOUIS');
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

test('une saisie intacte se ferme au défilement ou en passant à autre chose', async ({ page }) => {
  const card = await openCard(page);
  const position = card.locator('.contracts-top-meta [data-contract-field="position"]');
  const field = card.getByRole('textbox', { name: 'Poste' });
  await position.dblclick();
  await expect(field).toBeFocused();
  await page.mouse.move(20, 20);
  await page.mouse.wheel(0, 120);
  await expect(field).toHaveCount(0);
  await position.dblclick();
  await field.fill('Autre');
  await field.fill('Secrétaire');
  await page.getByRole('searchbox', { name: 'Rechercher par nom, NIF ou NINU' }).click();
  await expect(field).toHaveCount(0);
  await expect(position).toHaveText('Secrétaire');
});

test('la saisie non validée survit au défilement et au refus de quitter la page', async ({ page }) => {
  const card = await openCard(page);
  const dossiers = page.locator('.sidebar-nav').getByRole('link', { name: 'Dossiers', exact: true });
  await dossiers.click();
  await page.locator('.sidebar-nav').getByRole('link', { name: 'Contrats', exact: true }).click();
  await card.locator('.contracts-top-meta [data-contract-field="position"]').dblclick();
  const field = card.getByRole('textbox', { name: 'Poste' });
  await field.fill('Secrétaire de direction');
  await page.mouse.move(20, 20);
  await page.mouse.wheel(0, 120);
  const dialogs: string[] = [];
  page.on('dialog', async dialog => {
    dialogs.push(dialog.type());
    if (dialog.type() === 'confirm') expect(dialog.message()).toContain('pas été validée');
    await dialog.dismiss();
  });
  await dossiers.click();
  await expect.poll(() => dialogs).toEqual(['confirm']);
  await expect(field).toHaveValue('Secrétaire de direction');
  await page.evaluate(() => history.back());
  await expect.poll(() => dialogs).toEqual(['confirm', 'confirm']);
  await expect(page).toHaveURL(/\/app\/contrats$/);
  await page.evaluate(() => location.reload());
  await expect.poll(() => dialogs).toEqual(['confirm', 'confirm', 'beforeunload']);
  await expect(field).toHaveValue('Secrétaire de direction');
  await card.hover();
  await card.getByRole('button', { name: 'Valider' }).click();
  await expect(field).toHaveCount(0);
  await dossiers.click();
  await expect(page).toHaveURL(/\/app\/dossiers$/);
  expect(dialogs).toHaveLength(3);
});

test('confirmer la sortie abandonne la modification', async ({ page }) => {
  const card = await openCard(page);
  await card.locator('.contract-card-pay strong').dblclick();
  await card.getByRole('textbox', { name: 'Salaire' }).fill('90000');
  const prompt = page.waitForEvent('dialog');
  page.once('dialog', dialog => dialog.accept());
  await page.locator('.sidebar-nav').getByRole('link', { name: 'Dossiers', exact: true }).click();
  expect((await prompt).type()).toBe('confirm');
  await expect(page).toHaveURL(/\/app\/dossiers$/);
  await page.goBack();
  await expect(card.locator('.contract-card-pay strong')).toHaveText('35,000.00');
});

test('le nom filtre par lot sans croix, l’icône ouvre le lot et le double-clic permet de le changer', async ({ page }) => {
  const card = await openCard(page, 'admin', 'open');
  const badge = card.getByRole('button', { name: /Filtrer par lot/ });
  const dialog = page.getByRole('dialog', { name: 'Attribuer la sélection à un lot' });
  await expect(page.locator('.contracts-row')).toHaveCount(2);
  await badge.hover();
  await expect(card.locator('.list-contract-badge button')).toHaveCount(2);
  await badge.dblclick();
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Annuler' }).click();
  await expect(page.getByTitle('Retirer le filtre par lot')).toHaveCount(0);
  await card.getByRole('button', { name: 'Actions autorisées' }).click();
  await page.getByRole('menuitem', { name: 'Changer de lot' }).click();
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Annuler' }).click();
  await badge.click();
  await expect(page.getByTitle('Retirer le filtre par lot')).toContainText('LOT-1');
  await expect(page.locator('.contracts-row')).toHaveCount(1);
  await expect(card).toBeVisible();
  await page.getByTitle('Retirer le filtre par lot').click();
  await expect(page.locator('.contracts-row')).toHaveCount(2);
  await card.getByRole('button', { name: /Ouvrir le lot/ }).click();
  await expect(page).toHaveURL(/\/app\/listes\?liste=lot-1$/);
});

test('un lot scellé peut être filtré mais ne peut pas être changé depuis le menu', async ({ page }) => {
  const card = await openCard(page, 'admin', 'sealed');
  await card.getByRole('button', { name: /Filtrer par lot/ }).press('Enter');
  await expect(page.locator('.contracts-row')).toHaveCount(1);
  await card.getByRole('button', { name: 'Actions autorisées' }).click();
  await expect(page.getByRole('menuitem', { name: 'Changer de lot' })).toBeDisabled();
});

test('un lecteur ne peut pas ouvrir la saisie', async ({ page }) => {
  const card = await openCard(page, 'reader');
  await card.locator('.contracts-name').dblclick();
  await expect(card.getByRole('textbox')).toHaveCount(0);
  await card.locator('.contract-gender').dblclick();
  await expect(card.getByRole('combobox', { name: 'Sexe' })).toHaveCount(0);
  await expect(card.getByRole('button', { name: 'Valider' })).toHaveCount(0);
});

test.describe('téléphone', () => {
  test.use({ userAgent: devices['Pixel 7'].userAgent, hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });
  test('le toucher filtre sur le lot sans commande de réaffectation', async ({ page }) => {
    const card = await openCard(page, 'admin', 'open');
    await card.locator('.mobile-contract-toggle').tap();
    await card.getByRole('button', { name: /Filtrer par lot/ }).tap();
    await expect(page.locator('.contracts-row')).toHaveCount(1);
    await expect(page.getByTitle('Retirer le filtre par lot')).toBeVisible();
    await expect(card.getByRole('button', { name: 'Actions autorisées' })).toHaveCount(0);
  });

  test('aucune saisie directe en portrait ni en paysage', async ({ page }) => {
    const card = await openCard(page);
    for (const viewport of [{ width: 390, height: 844 }, { width: 844, height: 390 }]) {
      await page.setViewportSize(viewport);
      const position = card.locator('.mobile-contract-post');
      await position.tap();
      await position.tap();
      await position.dblclick();
      await expect(card.getByRole('textbox')).toHaveCount(0);
      await expect(card.getByRole('checkbox')).toHaveCount(0);
      await expect(card.getByRole('combobox', { name: 'Sexe' })).toHaveCount(0);
      await expect(card.getByRole('button', { name: 'Modifier le contrat', exact: true })).toHaveCount(0);
    }
  });
});
