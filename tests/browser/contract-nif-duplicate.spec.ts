import { expect, test, type Page } from '@playwright/test';
import { LEGACY_MINISTER } from '../../src/lib/ministers';

const nif = '123-456-789-0';
const takenNif = '567-890-123-4';
const entryUrl = 'http://127.0.0.1:5179/app/contrats/nouveau';

async function openEntry(page: Page, mode: 'form' | 'sheet', withOther = false, listed = true) {
  const workspaceId = 'workspace_default';
  const user = { id: 'editor', username: 'admin', name: 'Alice Pierre', role: 'admin', workspaceId, taskSessionToken: 'fixture' };
  const dates = { createdAt: '2026-10-01T12:00:00Z', updatedAt: '2026-10-01T12:00:00Z', createdBy: user.id };
  const person = { id: nif, nif, workspaceId, firstName: 'Marie', lastName: 'JEAN', gender: 'Femme',
    address: 'Delmas', ninu: '3216549870', ...dates };
  const contract = { ...person, id: 'current', applicantId: nif, status: listed ? 'liste' : 'saisie', position: 'Comptable',
    assignment: 'Direction générale', salaryNumber: 35000, salaryText: 'TRENTE CINQ MILLE',
    auditHistory: { version: 2, createdAt: dates.createdAt, createdBy: { name: user.name },
      entries: [{ id: 'first-change', at: dates.createdAt, actor: { name: user.name }, action: 'modification', changes: [] }] },
    durationMonths: 6, annee_fiscale: '2026-2027', dossierId: 'folder', ministerId: LEGACY_MINISTER.id };
  const previous = { ...contract, id: 'previous', status: 'saisie', annee_fiscale: '2025-2026',
    position: 'Secrétaire', createdAt: '2026-11-02T12:00:00Z' };
  const other = { ...contract, id: 'other', applicantId: takenNif, nif: takenNif, firstName: 'Paul',
    createdBy: 'other-editor', status: 'saisie', ninu: '' };
  const folder = { workspaceId, name: 'Personnel', id: 'folder', defaultDurationMonths: 9, status: 'active', priority: 'normal', ...dates };
  const lot = { workspaceId, id: 'lot', durationMonths: 6, members: [contract], visaNumber: 'V-34',
    version: 1, sealedAt: null, history: [], ...dates };
  const db = { applicants: [person], contracts: withOther ? [previous, contract, other] : [previous, contract], dossiers: [folder],
    contractLists: listed ? [lot] : [], cachedListWorkspaces: [workspaceId] };
  await page.route('**/*.supabase.co/**', route => route.abort('internetdisconnected'));
  await page.addInitScript(({ db, user, mode, minister }) => {
    Object.defineProperty(navigator, 'onLine', { get: () => false });
    localStorage.setItem('contribution_auth', JSON.stringify(user));
    localStorage.setItem('contribution_last_activity', String(Date.now()));
    localStorage.setItem('contribution_fiscal_year_mode', 'local');
    localStorage.setItem('contribution_current_fiscal_year', '2026-2027');
    localStorage.setItem('new_contract_entry_mode', mode);
    localStorage.setItem('contribution_salary_grid_v1:remote', '[]');
    localStorage.setItem('contribution_ministers_v1:supabase', JSON.stringify({ ministers: [minister], currentMinisterId: minister.id }));
    localStorage.setItem('contribution_local_db', JSON.stringify(db));
  }, { db, user, mode, minister: LEGACY_MINISTER });
  await page.goto(entryUrl);
  return page.locator('.existing-entry-actions');
}

async function readContracts(page: Page) {
  return page.evaluate(async () => {
    const { loadDb } = await import('/src/data/local/localDb.ts');
    const { contracts, contractLists } = loadDb();
    return {
      rows: contracts.map(({ id, salaryNumber, assignment, status, dossierId, durationMonths, nif }) =>
        ({ id, salaryNumber, assignment, status, dossierId, durationMonths, nif })),
      history: contracts.find(item => item.id === 'current')?.auditHistory?.entries.map(entry => entry.id),
      members: contractLists[0]?.members.map(member => member.id) ?? []
    };
  });
}

for (const mode of ['form', 'sheet'] as const) {
  test(`${mode} flags a possible NIF/NINU swap only for complete new entries`, async ({ page }) => {
    const actions = await openEntry(page, mode);
    const field = (name: string, col: number) => mode === 'form'
      ? page.locator(`.contract-quick-form [name="${name}"]`)
      : page.locator(`.contracts-sheet-row-new [data-sheet-col="${col}"]`).first();
    const warning = page.getByText(/commence généralement par 0/);
    await field('nif', 0).fill('912345678');
    await expect(warning).toHaveCount(0);
    await field('nif', 0).fill('9123456789');
    await expect(warning).toContainText('Vérifiez le NIF');
    const swap = page.getByRole('button', { name: 'Intervertir', exact: true });
    await expect(swap).toHaveCount(0);
    await field('firstName', 1).fill('Lucie');
    await field('ninu', 4).fill('0123456789');
    await expect(warning).toContainText('NIF et NINU peut-être inversés');
    await expect(field('nif', 0)).toHaveValue('912-345-678-9');
    await expect(field('ninu', 4)).toHaveValue('0123456789');
    await swap.click();
    await expect(field('nif', 0)).toHaveValue('012-345-678-9');
    await expect(field('ninu', 4)).toHaveValue('9123456789');
    await expect(field('firstName', 1)).toHaveValue('Lucie');
    await expect(warning).toHaveCount(0);
    if (mode === 'sheet') {
      await page.getByRole('button', { name: 'Annuler la saisie', exact: true }).click();
      await expect(field('nif', 0)).toHaveValue('912-345-678-9');
      await expect(field('ninu', 4)).toHaveValue('0123456789');
    }
    await field('nif', 0).fill(nif);
    await expect(actions).toBeVisible();
    await expect(warning).toHaveCount(0);
  });
}

async function openSwapPreview(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem('contract_unsaved_draft:form:workspace_default:editor:new:default', JSON.stringify({
      updatedAt: new Date().toISOString(),
      value: { nif: '912-345-678-9', ninu: '0123456789', firstName: 'Lucie', lastName: 'Pierre',
        gender: 'Femme', address: 'Delmas', position: 'Agent', assignment: 'MSPP',
        salaryNumber: '30000', salaryText: 'Trente mille', durationMonths: 9 }
    }));
  });
  await openEntry(page, 'form');
  await page.getByRole('button', { name: /Aperçu/ }).click();
  await expect(page).toHaveURL(/contrats\/preview/);
}

test('a preview can still save a confirmed exception without swapping', async ({ page }) => {
  await openSwapPreview(page);
  await page.getByRole('button', { name: /Enregistrer/ }).click();
  await expect(page).not.toHaveURL(/contrats\/preview/);
  expect(await page.evaluate(async () => {
    const { loadDb } = await import('/src/data/local/localDb.ts');
    const db = loadDb();
    const contract = db.contracts.find(item => item.nif === '912-345-678-9');
    return db.applicants.find(person => person.id === contract?.applicantId);
  })).toMatchObject({ nif: '912-345-678-9', ninu: '0123456789' });
});

test('a preview swaps both identifiers without registering the reversed identity', async ({ page }) => {
  await openSwapPreview(page);
  await page.getByRole('button', { name: 'Intervertir' }).click();
  await expect(page.locator('.contract-quick-form [name="nif"]')).toHaveValue('012-345-678-9');
  await expect(page.locator('.contract-quick-form [name="ninu"]')).toHaveValue('9123456789');
  await expect(page.locator('.contract-quick-form [name="firstName"]')).toHaveValue('Lucie');
  expect(await page.evaluate(async () => {
    const { loadDb } = await import('/src/data/local/localDb.ts');
    return loadDb().applicants.map(person => person.nif);
  })).toEqual([nif]);
});

test('the form shows the correct year, protects the draft and saves only on confirmation', async ({ page }) => {
  const actions = await openEntry(page, 'form');
  const form = page.locator('.contract-quick-form');
  const field = (name: string) => form.locator('[name="' + name + '"]');
  await field('assignment').fill('Travail en cours');
  await field('address').fill('Pétion-Ville');
  await field('nif').fill(nif);
  await expect(actions).toContainText('Alice Pierre');
  await expect(actions).toContainText('En lot');
  await expect(field('firstName')).toHaveValue('Marie');
  await expect(field('address')).toHaveValue('Delmas');
  await expect(field('position')).toHaveValue('Comptable');
  await expect(field('assignment')).toHaveValue('Direction générale');
  await expect(field('dossierId')).toHaveValue('folder');
  await expect(field('durationMonths')).toHaveValue('6');
  await expect(field('firstName')).not.toBeEditable();
  await expect(field('assignment')).not.toBeEditable();
  await expect(form.locator('[type=submit], .form-actions')).toHaveCount(0);
  await page.emulateMedia({ media: 'print' });
  await expect(page.locator('button:visible, .existing-entry-actions:visible, .contract-document')).toHaveCount(0);
  await page.emulateMedia({ media: 'screen' });

  const before = await readContracts(page);
  await actions.getByText('Modifier l’existant').click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await field('assignment').fill('Changement annulé');
  await field('durationMonths').press('Enter');
  expect(await readContracts(page)).toEqual(before);
  await actions.getByText('Annuler').click();
  await expect(field('assignment')).toHaveValue('Direction générale');
  await field('nif').fill('999');
  await expect(actions).toHaveCount(0);
  await expect(field('assignment')).toHaveValue('Travail en cours');
  await expect(field('address')).toHaveValue('Pétion-Ville');
  await field('nif').fill(nif);
  await actions.getByText('Modifier l’existant').click();
  await expect(field('nif')).toHaveValue(nif);
  await field('salaryNumber').fill('45000');
  await actions.getByText('Enregistrer les modifications').click();
  await expect(actions).toHaveCount(0);
  await expect(field('nif')).toHaveValue('');
  await expect(field('assignment')).toHaveValue('Travail en cours');
  await expect(field('address')).toHaveValue('Pétion-Ville');
  await expect(page).toHaveURL(entryUrl);
  expect(await readContracts(page)).toEqual({
    rows: [before.rows[0], { ...before.rows[1], salaryNumber: 45000 }],
    history: ['first-change', expect.any(String)], members: ['current']
  });
});

test('a spreadsheet row can be edited in place without autosave or losing either draft', async ({ page }) => {
  const actions = await openEntry(page, 'sheet');
  await page.getByRole('button', { name: 'Agrandir le tableur' }).click();
  const cell = (row: number, col: number) => page.locator('.contracts-sheet-row-new [data-sheet-col="' + col + '"]').nth(row);
  await cell(1, 1).fill('Autre ligne');
  await cell(0, 1).fill('Brouillon');
  await cell(0, 0).fill(nif);
  await expect(actions).toContainText('En lot');
  await expect(actions).toContainText('Alice Pierre');
  await expect(cell(0, 1)).toHaveValue('Marie');
  await expect(cell(0, 1)).not.toBeEditable();
  await expect(cell(0, 7)).not.toBeEditable();
  await expect(cell(0, 6)).toHaveValue('Comptable');
  await expect(cell(0, 9)).toHaveValue('6');
  const before = await readContracts(page);
  await actions.getByText('Modifier l’existant').press('Enter');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await cell(0, 7).fill('Changement annulé');
  await cell(0, 9).press('Enter');
  await cell(0, 9).press('Tab');
  expect(await readContracts(page)).toEqual(before);
  await actions.getByText('Annuler').click();
  await expect(cell(0, 7)).toHaveValue('Direction générale');
  await cell(0, 0).fill('999');
  await expect(cell(0, 1)).toHaveValue('Brouillon');
  await cell(0, 0).fill(nif);
  await actions.getByText('Modifier l’existant').click();
  await cell(0, 7).fill('Direction sanitaire');
  await actions.getByText('Enregistrer les modifications').click();
  await expect(actions).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Réduire le tableur' })).toBeVisible();
  await expect(cell(0, 0)).toHaveValue('');
  await expect(cell(0, 1)).toHaveValue('Brouillon');
  await expect(cell(1, 1)).toHaveValue('Autre ligne');
  await expect(page).toHaveURL(entryUrl);
  expect(await readContracts(page)).toEqual({
    rows: [before.rows[0], { ...before.rows[1], assignment: 'Direction sanitaire' }],
    history: ['first-change', expect.any(String)], members: ['current']
  });
});

test('a new contract moves below without flashing the existing contract actions', async ({ page }) => {
  await openEntry(page, 'sheet');
  const sheet = page.locator('.contracts-data-sheet');
  const cell = (row: number, col: number) => sheet.locator(`.contracts-sheet-row-new [data-sheet-col="${col}"]`).nth(row);
  await cell(0, 0).fill('0123456789');
  await cell(0, 1).fill('Lucie');
  await cell(0, 2).fill('TEST');
  await cell(0, 3).fill('F');
  await cell(0, 5).fill('Delmas');
  await cell(0, 6).fill('Comptable');
  await cell(0, 7).fill('Direction');
  await cell(0, 8).fill('50000');
  await cell(0, 9).fill('6');
  await sheet.evaluate(root => {
    // A final visibility assertion alone would miss a warning lasting just one render.
    new MutationObserver(records => {
      for (const record of records) {
        for (const node of record.addedNodes) {
          if (!(node instanceof Element)) continue;
          if (node.matches('.existing-entry-actions') || node.querySelector('.existing-entry-actions')) root.setAttribute('data-flashed', 'yes');
          if (node.matches('[aria-busy="true"]') && node.closest('#sheet-recent-contracts')) root.setAttribute('data-saving-below', 'yes');
        }
      }
    }).observe(root, { childList: true, subtree: true });
  });
  await cell(0, 9).press('Enter');
  await expect(cell(1, 0)).toBeFocused();
  await page.keyboard.type('0456');
  await expect(sheet).toHaveAttribute('data-saving-below', 'yes');
  await expect(sheet.locator('#sheet-recent-contracts [aria-busy="true"]')).toHaveCount(0);
  await expect(cell(0, 0)).toHaveValue('');
  await expect(cell(1, 0)).toHaveValue('045-6');
  await expect(sheet).not.toHaveAttribute('data-flashed', 'yes');
  expect((await readContracts(page)).rows.filter(row => row.nif === '012-345-678-9')).toHaveLength(1);
});

test('a pasted duplicate stays blocked across modes and follows the fiscal year', async ({ page }) => {
  const actions = await openEntry(page, 'sheet');
  const row = page.locator('.contracts-sheet-row-new').first();
  const field = row.locator('[data-sheet-col="0"]');
  await field.click();
  await field.evaluate(input => {
    const data = new DataTransfer();
    data.setData('text/plain', '1234567890\tLucie\tTEST\tF\t\tDelmas\tComptable\tDirection\t50000\t6');
    input.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  });
  await expect(actions).toBeVisible();
  const before = await readContracts(page);
  await page.getByRole('button', { name: /Enregistrer les lignes collées/ }).click();
  expect(await readContracts(page)).toEqual(before);
  await page.getByRole('button', { name: /Formulaire/ }).click();
  await page.getByRole('button', { name: /Tableur/ }).click();
  await expect(row.locator('[data-sheet-col="6"]')).toHaveValue('Comptable');
  await page.evaluate(() => {
    localStorage.setItem('contribution_current_fiscal_year', '2025-2026');
    window.dispatchEvent(new Event('fiscal-year-changed'));
  });
  await expect(row.locator('[data-sheet-col="6"]')).toHaveValue('Secrétaire');
  await field.fill('123');
  await expect(row.locator('[data-sheet-col="1"]')).toHaveValue('Lucie');
  await expect(row.locator('[data-sheet-col="8"]')).toHaveValue('50000');
});

test('a different fiscal year still allows one renewal without changing the prior contracts', async ({ page }) => {
  const actions = await openEntry(page, 'form');
  const form = page.locator('.contract-quick-form');
  await form.getByLabel('NIF', { exact: true }).fill(nif);
  await expect(actions).toBeVisible();
  const before = await readContracts(page);
  await page.evaluate(() => {
    localStorage.setItem('contribution_current_fiscal_year', '2027-2028');
    window.dispatchEvent(new Event('fiscal-year-changed'));
  });
  await expect(actions).toHaveCount(0);
  await expect(form.locator('[name="firstName"]')).toHaveValue('Marie');
  await expect(form.locator('[name="position"]')).toBeEditable();
  await form.locator('[type=submit]').click();
  await expect(form.getByLabel('NIF', { exact: true })).toHaveValue('');
  const after = await readContracts(page);
  expect(after.rows).toHaveLength(3);
  expect(after.rows.slice(0, 2)).toEqual(before.rows);
  await form.getByLabel('NIF', { exact: true }).fill(nif);
  await expect(actions).toBeVisible();
  await expect(form.locator('[type=submit]')).toHaveCount(0);
});

for (const mode of ['form', 'sheet'] as const) {
  test(mode + ' rejects a conflicting NIF without saving or losing the edit', async ({ page }) => {
    const actions = await openEntry(page, mode, true);
    const field = (name: string, col: number) => mode === 'form'
      ? page.locator('.contract-quick-form [name="' + name + '"]')
      : page.locator('.contracts-sheet-row-new [data-sheet-col="' + col + '"]').first();
    await field('nif', 0).fill(nif);
    await actions.getByText('Modifier l’existant').click();
    const before = await readContracts(page);
    await field('salaryNumber', 8).fill('44000');
    await field('nif', 0).fill(takenNif);
    await actions.getByText('Enregistrer les modifications').click();
    await expect(page.getByText('Un contrat existe déjà pour ce NIF en 2026-2027.')).toBeVisible();
    await expect(field('salaryNumber', 8)).toHaveValue('44000');
    expect(await readContracts(page)).toEqual(before);
    await actions.getByText('Annuler').click();
    await expect(field('nif', 0)).toHaveValue(nif);
    await expect(field('salaryNumber', 8)).toHaveValue('35000');
  });
}

test('quick print, edit and reprint change only the selected contract’s step', async ({ page }) => {
  const actions = await openEntry(page, 'form', false, false);
  await page.evaluate(() => {
    window.print = () => { window.dispatchEvent(new Event('afterprint')); };
  });
  const field = (name: string) => page.locator('.contract-quick-form [name="' + name + '"]');
  const print = actions.getByRole('button', { name: 'Imprimer', exact: true });
  await field('nif').fill(nif);
  await expect(actions).toContainText('Saisie');
  await print.click();
  await expect(actions).toContainText('Imprimé');
  await actions.getByText('Modifier l’existant').click();
  await field('salaryNumber').fill('45000');
  await actions.getByText('Enregistrer les modifications').click();
  await expect(field('nif')).toHaveValue('');
  await field('nif').fill(nif);
  await expect(actions).toContainText('Correction');
  await print.click();
  await expect(actions).toContainText('Imprimé');
  const undo = actions.getByRole('button', { name: 'Annuler le changement d’étape' });
  await undo.click();
  await expect(actions).toContainText('Correction');
  await expect(undo).toHaveCount(0);
  await print.click();
  await expect(actions).toContainText('Imprimé');
  expect((await readContracts(page)).rows).toMatchObject([
    { id: 'previous', status: 'saisie' }, { id: 'current', status: 'imprime', salaryNumber: 45000 }
  ]);
});

for (const mode of ['form', 'sheet'] as const) {
  test(mode + ' prints only the saved contract for the selected year without leaving entry', async ({ page }) => {
    const actions = await openEntry(page, mode);
    if (mode === 'sheet') await page.getByRole('button', { name: 'Agrandir le tableur' }).click();
    const field = (name: string, column: number) => mode === 'form'
      ? page.locator('.contract-quick-form [name="' + name + '"]')
      : page.locator('.contracts-sheet-row-new [data-sheet-col="' + column + '"]').first();
    const print = actions.getByRole('button', { name: 'Imprimer', exact: true });
    await field('firstName', 1).fill('Brouillon');
    await field('nif', 0).fill(nif);
    await expect(print).toBeEnabled();
    await actions.getByText('Modifier l’existant').click();
    await expect(print).toHaveCount(0);
    await actions.getByText('Annuler').click();
    const before = await readContracts(page);
    const questions: string[] = [];
    page.on('dialog', async dialog => {
      questions.push(dialog.type() + ' ' + dialog.message());
      await dialog.dismiss();
    });
    await page.evaluate(() => {
      window.print = () => {
        window.dispatchEvent(new Event('beforeprint'));
        const documents = document.querySelectorAll('.contract-document');
        document.body.dataset.printed = Array.from(documents, item => item.id).join(',');
      };
    });
    await print.click();
    await expect(page.locator('body')).toHaveAttribute('data-printed', 'print-contract-current');
    await expect(page).toHaveURL(entryUrl);
    await page.emulateMedia({ media: 'print' });
    await expect(page.locator('.contract-sheet:visible')).toHaveCount(4);
    await expect(page.locator('.contract-document')).toContainText('Marie');
    await expect(page.locator('.contract-document')).not.toContainText('Brouillon');
    await expect(page.locator('button:visible, .existing-entry-actions:visible, .contracts-data-sheet:visible')).toHaveCount(0);
    const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true, tagged: false });
    expect(pdf.toString('latin1').match(/\/Type \/Page\b/g)).toHaveLength(4);
    await page.emulateMedia({ media: 'screen' });
    await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
    await expect(page.locator('.contract-document')).toHaveCount(0);
    expect(questions).toEqual([]);
    await expect(page.getByRole('button', { name: 'Revenir à l’impression' })).toHaveCount(0);
    await expect(page.locator('.print-status-notice')).toHaveCount(0);
    await expect(print).toBeEnabled();
    await expect(field('nif', 0)).toHaveValue(nif);
    await field('nif', 0).fill('123');
    await expect(field('firstName', 1)).toHaveValue('Brouillon');
    expect(await readContracts(page)).toEqual(before);
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('contribution_print_history:editor:workspace_default')!)))
      .toMatchObject([{ contractId: 'current', partial: false }]);
  });
}

test.describe('tablet entry', () => {
  test.use({ hasTouch: true, viewport: { width: 768, height: 812 } });
  for (const mode of ['form', 'sheet'] as const) {
    test(mode + ' keeps the actions accessible by touch', async ({ page }) => {
      const actions = await openEntry(page, mode);
      const field = mode === 'form' ? page.getByLabel('NIF', { exact: true })
        : page.locator('.contracts-sheet-row-new [data-sheet-col="0"]').first();
      await field.fill(nif);
      await actions.getByText('Modifier l’existant').tap();
      await expect(actions.getByText('Enregistrer les modifications')).toBeVisible();
      expect(await actions.evaluate(el => el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().right <= innerWidth && el.getBoundingClientRect().left >= 0)).toBe(true);
      await actions.getByText('Annuler').tap();
      await expect(field).toHaveValue(nif);
      await expect(actions.getByText('Modifier l’existant')).toBeVisible();
    });
  }
});
