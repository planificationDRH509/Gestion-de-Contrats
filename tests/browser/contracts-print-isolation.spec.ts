import { createHash } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { CONTRACT_DRAFT_IDS_2026 } from '../../src/lib/contractDrafts2026';
import { LEGACY_DRAFT } from '../../src/lib/drafts';

// Compare actual Chromium print output, not just visibility in a screen preview.
// Only the PDF timestamps may differ between two prints of the same document.
function pdfFingerprint(pdf: Buffer) {
  const content = pdf.toString('latin1').replace(
    /\/(CreationDate|ModDate) \(D:\d{14}/g,
    '/$1 (D:00000000000000'
  );
  return createHash('sha256').update(content, 'latin1').digest('hex');
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    window.print = () => { document.documentElement.dataset.printRequested = 'true'; };
    localStorage.setItem('contribution_auth', JSON.stringify({ id: 'print-isolation-user', username: 'admin', name: 'Test', workspaceId: 'workspace_default', role: 'admin', taskSessionToken: 'test-token' }));
    localStorage.setItem('contribution_last_activity', String(Date.now()));
  });
  await page.route('**/*.supabase.co/**', async route => {
    const path = new URL(route.request().url()).pathname;
    let body: unknown = [];
    if (path.endsWith('/app_users')) body = { role: 'admin' };
    if (path.endsWith('/contrat')) body = ['Jean', 'Paul'].map((nom, index) => ({
      id_contrat: `print-${index}`, nif: `123456789${index}`, workspace_id: 'workspace_default',
      status: 'saisie', duree_contrat: 6, annee_fiscale: index ? '2026-2027' : '2025-2026', salaire_en_chiffre: 35000,
      titre: 'Infirmière', lieu_affectation: 'Direction générale', created_by: 'print-isolation-user',
      created_at: '2026-10-01T12:00:00Z', updated_at: '2026-10-01T12:00:00Z', deleted_at: null,
      document_alerts: [{ document: "Pièce témoin confidentielle", status: "missing" }],
      contract_tags: [], identification: { nif: `123456789${index}`, prenom: 'Marie', nom, sexe: 'Femme', adresse: 'Delmas' }
    }));
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body), headers: {
      'content-range': `0-${Array.isArray(body) ? Math.max(0, body.length - 1) : 0}/${Array.isArray(body) ? body.length : 1}`
    } });
  });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('http://127.0.0.1:5179/app/contrats/print?ids=print-0,print-1');
  await expect(page.locator('.contract-document')).toHaveCount(2);
  await expect(page.locator('.contract-sheet')).toHaveCount(8);
  await page.evaluate(() => document.fonts.ready);
});

for (const selection of [{ name: 'complete', pages: [1, 2, 3, 4] }, { name: 'partial', pages: [2, 4] }]) {
  test(`${selection.name} contract PDF excludes all surrounding interface, including future controls`, async ({ page }, testInfo) => {
    for (const number of [1, 2, 3, 4].filter(number => !selection.pages.includes(number))) {
      await page.getByRole('button', { name: `Page ${number}`, exact: true }).click();
    }
    await page.emulateMedia({ media: 'print' });
    const sheets = page.locator('.contract-sheet:visible');
    await expect(sheets).toHaveCount(selection.pages.length * 2);
    const expectedText = await sheets.allTextContents();
    expect(expectedText.join(" ")).not.toContain("Pièce témoin confidentielle");
    const options = { preferCSSPageSize: true, printBackground: true, tagged: false };
    const clean = await page.pdf({ ...options, path: testInfo.outputPath('contracts-clean.pdf') });
    expect(clean.toString('latin1').match(/\/Type \/Page\b/g)).toHaveLength(selection.pages.length * 2);

    await page.emulateMedia({ media: 'screen' });
    await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
    await expect(page.locator('.print-status-notice, .print-resume-fab')).toHaveCount(0);
    // Reopening the preview after a status change must preserve the same PDF.
    page.once('dialog', dialog => dialog.dismiss());
    await page.locator('.sidebar-nav a[href$="/app/contrats"]').click();
    await expect(page).toHaveURL(/\/app\/contrats$/);
    await page.goBack();
    await expect(page.locator('.contract-document')).toHaveCount(2);
    await expect(page.locator('.print-resume-fab')).toHaveCount(0);
    await page.evaluate(() => document.fonts.ready);
    // These controls intentionally have no .no-print class or known UI class.
    await page.evaluate(() => {
      for (const selector of ['body', '#root', '.app-shell', '.main', '.app-content', '.print-stack', '.print-preview-layout', '.print-preview-documents']) {
        const control = document.createElement('button');
        control.dataset.printLeakProbe = selector;
        control.textContent = `INTERFACE INTERDITE ${selector}`;
        control.style.cssText = 'position:fixed;bottom:16px;left:16px;z-index:99999;background:red;color:white';
        document.querySelector(selector)!.appendChild(control);
      }
      const popover = document.createElement('div');
      popover.dataset.printLeakProbe = 'popover';
      popover.textContent = 'INFOBULLE INTERDITE';
      popover.setAttribute('popover', 'manual');
      document.body.appendChild(popover);
      popover.showPopover();
    });
    await page.addStyleTag({ content: '.print-stack::after { content: "DECORATION INTERDITE"; position: fixed; bottom: 0; right: 0; }' });
    const probes = page.locator('[data-print-leak-probe]');
    for (const probe of await probes.all()) await expect(probe).toBeVisible();
    const skip = page.getByRole('link', { name: 'Aller au contenu' });
    await skip.focus();
    await expect(skip).toBeInViewport();

    // Browser print (Ctrl/Cmd+P) must be safe without any click handler cleanup.
    await page.emulateMedia({ media: 'print' });
    await expect(skip).toBeHidden();
    await expect(page.locator('.print-resume-fab:visible')).toHaveCount(0);
    for (const probe of await probes.all()) await expect(probe).toBeHidden();
    await expect(page.locator('button:visible, [role="tooltip"]:visible')).toHaveCount(0);
    await expect(sheets).toHaveCount(selection.pages.length * 2);
    expect(await sheets.allTextContents()).toEqual(expectedText);
    const withInterface = await page.pdf({ ...options, path: testInfo.outputPath('contracts-with-interface.pdf') });
    expect(pdfFingerprint(withInterface)).toBe(pdfFingerprint(clean));

    await page.emulateMedia({ media: 'screen' });
    for (const probe of await probes.all()) await expect(probe).toBeVisible();
    await skip.focus();
    await expect(skip).toBeInViewport();
  });
}

async function printSteps(page: Page) {
  return page.evaluate(async () => {
    const { readCachedContractsByIds } = await import('/src/data/local/localContractRepository.ts');
    const contracts = readCachedContractsByIds(['print-0', 'print-1'], 'workspace_default');
    return Object.fromEntries(contracts.map(contract => [contract.id, contract.status]));
  });
}

test('one printed page marks the batch printed before leaving with no prompt', async ({ page }) => {
  const questions: string[] = [];
  page.on('dialog', async dialog => {
    questions.push(dialog.message());
    await dialog.dismiss();
  });
  await page.getByRole('button', { name: 'Ancien modèle', exact: true }).click();
  for (const number of [1, 2, 3]) await page.getByRole('button', { name: `Page ${number}`, exact: true }).click();
  await expect(page.locator('.contract-sheet:visible')).toHaveCount(2);
  await page.getByRole('button', { name: 'Imprimer', exact: true }).click();
  expect(await printSteps(page)).toEqual({ 'print-0': 'saisie', 'print-1': 'saisie' });
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
  await expect.poll(() => printSteps(page)).toEqual({ 'print-0': 'imprime', 'print-1': 'imprime' });
  await expect(page.locator('#print-contract-print-1')).toHaveAttribute('data-contract-page-selection', '4');
  await page.getByRole('button', { name: 'Retour', exact: true }).click();
  await expect(page).toHaveURL(/\/app\/contrats$/);
  expect(questions).toEqual([]);
  await expect(page.locator('.print-resume-fab')).toHaveCount(0);
});

test('only printed contracts change on browser print, including after navigation', async ({ page }) => {
  const questions: string[] = [];
  page.on('dialog', async dialog => {
    questions.push(dialog.message());
    await dialog.dismiss();
  });
  await page.getByRole('link', { name: 'Marie JEAN', exact: true }).hover();
  await page.getByRole('button', { name: 'Retirer Marie JEAN de l’impression' }).click();
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
  await expect.poll(() => printSteps(page)).toEqual({ 'print-0': 'saisie', 'print-1': 'imprime' });
  await page.getByRole('button', { name: 'Réintégrer Marie JEAN' }).click();
  await page.locator('.sidebar-nav a[href$="/app/contrats"]').click();
  await expect(page).toHaveURL(/\/app\/contrats$/);
  await page.goBack();
  await expect(page.locator('.contract-document')).toHaveCount(2);
  expect(questions).toEqual([]);
  await expect(page.getByRole('button', { name: 'Annuler le changement d’étape' })).toHaveCount(0);
  await expect(page.locator('.print-resume-fab')).toHaveCount(0);
  expect(await printSteps(page)).toEqual({ 'print-0': 'saisie', 'print-1': 'imprime' });
});

test('undo restores each step of a one-page print even after changing the selection', async ({ page }) => {
  await page.evaluate(async () => {
    Object.defineProperty(navigator, 'onLine', { get: () => false });
    const { getDataProvider } = await import('/src/data/dataProvider.ts');
    await getDataProvider().contracts.updateStatus('workspace_default', ['print-1'], 'correction');
  });
  await page.locator('.sidebar-nav a[href$="/app/contrats"]').click();
  await expect(page).toHaveURL(/\/app\/contrats$/);
  await page.goBack();
  const before = { 'print-0': 'saisie', 'print-1': 'correction' };
  await expect(page.locator('.contract-document')).toHaveCount(2);
  expect(await printSteps(page)).toEqual(before);
  const undo = page.getByRole('button', { name: 'Annuler le changement d’étape' });
  const print = page.getByRole('button', { name: 'Imprimer', exact: true });
  for (const number of [1, 2, 3]) await page.getByRole('button', { name: 'Page ' + number }).click();
  await print.click();
  await expect(undo).toHaveCount(0);
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
  await expect(undo).toBeVisible();
  await expect(page.locator('.print-step-undo + button')).toHaveText('Imprimer');
  expect(await printSteps(page)).toEqual({ 'print-0': 'imprime', 'print-1': 'imprime' });
  await page.emulateMedia({ media: 'print' });
  await expect(page.locator('.print-step-undo')).toBeHidden();
  await expect(page.locator('.contract-sheet:visible')).toHaveCount(2);
  await page.emulateMedia({ media: 'screen' });
  await page.getByRole('link', { name: 'Marie JEAN', exact: true }).hover();
  await page.getByRole('button', { name: 'Retirer Marie JEAN de l’impression' }).click();
  await undo.click();
  await expect(undo).toHaveCount(0);
  expect(await printSteps(page)).toEqual(before);
  await expect(page.locator('.contract-sheet:visible')).toHaveCount(1);
});

test('undo skips contracts whose step has since changed', async ({ page }) => {
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'onLine', { get: () => false });
    window.dispatchEvent(new Event('afterprint'));
  });
  const undo = page.getByRole('button', { name: 'Annuler le changement d’étape' });
  await expect(undo).toBeVisible();
  await page.evaluate(async () => {
    const { getDataProvider } = await import('/src/data/dataProvider.ts');
    await getDataProvider().contracts.updateStatus('workspace_default', ['print-0'], 'signe');
  });
  await undo.click();
  await expect(undo).toHaveCount(0);
  expect(await printSteps(page)).toEqual({ 'print-0': 'signe', 'print-1': 'saisie' });
});

test('editing a printed contract requires a reprint, even offline', async ({ page }) => {
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'onLine', { get: () => false });
    window.dispatchEvent(new Event('afterprint'));
  });
  await expect.poll(() => printSteps(page)).toEqual({ 'print-0': 'imprime', 'print-1': 'imprime' });
  await page.locator('.sidebar-nav a[href$="/app/contrats"]').click();
  await expect(page).toHaveURL(/\/app\/contrats$/);
  await page.evaluate(async () => {
    const { getDataProvider } = await import('/src/data/dataProvider.ts');
    await getDataProvider().contracts.update({ id: 'print-1', position: 'Archiviste' });
  });
  expect(await printSteps(page)).toEqual({ 'print-0': 'imprime', 'print-1': 'correction' });
  await page.goBack();
  await expect(page.locator('#print-contract-print-1')).toContainText(/archiviste/i);
  await page.getByRole('button', { name: 'Imprimer', exact: true }).click();
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
  await expect.poll(() => printSteps(page)).toEqual({ 'print-0': 'imprime', 'print-1': 'imprime' });
});

test('the old model toggle also controls the printed pages in a mixed batch', async ({ page }) => {
  const old = page.locator('#print-contract-print-0');
  const recent = page.locator('#print-contract-print-1');
  await expect(old).toHaveAttribute('data-contract-draft', LEGACY_DRAFT.id);
  await expect(recent).toHaveAttribute('data-contract-draft', CONTRACT_DRAFT_IDS_2026.other);
  const toggle = page.getByRole('button', { name: 'Ancien modèle', exact: true });
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await expect(recent).toHaveAttribute('data-contract-draft', LEGACY_DRAFT.id);
  for (const number of [1, 3]) await page.getByRole('button', { name: `Page ${number}`, exact: true }).click();
  await page.getByRole('button', { name: 'Imprimer', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('data-print-requested', 'true');
  await page.emulateMedia({ media: 'print' });
  await expect(toggle).toBeHidden();
  await expect(page.locator('.contract-sheet:visible')).toHaveCount(4);
  const pdf = await page.pdf({ preferCSSPageSize: true, tagged: false });
  expect(pdf.toString('latin1').match(/\/Type \/Page\b/g)).toHaveLength(4);
  await page.emulateMedia({ media: 'screen' });
  await toggle.click();
  await expect(recent).toHaveAttribute('data-contract-draft', CONTRACT_DRAFT_IDS_2026.other);
  await expect(recent).toHaveAttribute('data-contract-page-selection', '2 4');
});

test('an empty print selection never falls back to printing the application', async ({ page }) => {
  for (const name of ['Marie JEAN', 'Marie PAUL']) {
    const index = page.getByRole('navigation', { name: 'Contrats sélectionnés' });
    await index.getByRole('link', { name, exact: true }).hover();
    await page.getByRole('button', { name: `Retirer ${name} de l’impression`, exact: true }).click();
  }
  await expect(page.locator('.contract-document')).toHaveCount(0);
  await page.emulateMedia({ media: 'print' });
  expect(await page.locator('body').innerText()).toBe('');
  await expect(page.locator('button:visible, a:visible')).toHaveCount(0);
});

test('an open synchronization dialog leaves the contract PDF unchanged', async ({ page }, testInfo) => {
  const options = { preferCSSPageSize: true, printBackground: true, tagged: false };
  const clean = await page.pdf({ ...options, path: testInfo.outputPath('before-sync-dialog.pdf') });
  await page.getByRole('button', { name: 'Afficher la synchronisation' }).click();
  const dialog = page.getByRole('dialog', { name: 'Synchronisation' });
  await expect(dialog).toBeVisible();
  await page.emulateMedia({ media: 'print' });
  await expect(dialog).toBeHidden();
  await expect(page.locator('button:visible')).toHaveCount(0);
  await expect(page.locator('.contract-sheet:visible')).toHaveCount(8);
  const opened = await page.pdf({ ...options, path: testInfo.outputPath('with-sync-dialog.pdf') });
  expect(pdfFingerprint(opened)).toBe(pdfFingerprint(clean));
  await page.emulateMedia({ media: 'screen' });
  await expect(dialog).toBeVisible();
});

test('loading and missing contracts never print application messages', async ({ page }) => {
  let respond!: () => void;
  const responseReady = new Promise<void>(resolve => { respond = resolve; });
  await page.route(url => url.hostname.endsWith('.supabase.co') && url.pathname.endsWith('/contrat'), async route => {
    await responseReady;
    await route.fulfill({ status: 200, contentType: 'application/json', body: '[]', headers: { 'content-range': '0-0/0' } });
  });
  await page.goto('http://127.0.0.1:5179/app/contrats/print?ids=missing');
  try {
    await expect(page.getByText('Chargement des contrats…', { exact: true })).toBeVisible();
    await page.emulateMedia({ media: 'print' });
    expect(await page.locator('body').innerText()).toBe('');
    await expect(page.locator('button:visible, a:visible')).toHaveCount(0);
  } finally {
    respond();
  }
  await page.emulateMedia({ media: 'screen' });
  await expect(page.getByText('Aucun contrat à imprimer.', { exact: true })).toBeVisible();
  await page.emulateMedia({ media: 'print' });
  expect(await page.locator('body').innerText()).toBe('');
  await expect(page.locator('button:visible, a:visible')).toHaveCount(0);
});
