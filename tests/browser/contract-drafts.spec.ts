import { expect, test } from '@playwright/test';
import { CONTRACT_DRAFTS_2026, CONTRACT_DRAFT_IDS_2026 } from '../../src/lib/contractDrafts2026';
import { LEGACY_DRAFT, type DraftRegistry } from '../../src/lib/drafts';
import { LEGACY_MINISTER } from '../../src/lib/ministers';

test('shows the applied draft beside the salary in contract cards', async ({ page }, testInfo) => {
  const cases = [
    { name: 'SOUTIEN', position: 'Brancardière', year: '2026-2027', badge: 'PS', tooltip: 'Personnels de soutien' },
    { name: 'AUTRES', position: 'Infirmière', year: '2026-2027', badge: 'AC', tooltip: 'Autres catégories' },
    { name: 'CABINET', position: 'Conseillère', year: '2026-2027', badge: 'MC', tooltip: 'Membre de cabinet' }
  ];
  await page.addInitScript(() => {
    localStorage.setItem('contribution_auth', JSON.stringify({ id: 'draft-card-test', username: 'reader', name: 'Test', role: 'reader', workspaceId: 'workspace_default', taskSessionToken: 'test-session' }));
    localStorage.setItem('contribution_last_activity', String(Date.now()));
    sessionStorage.setItem('contracts_fiscal_year_filter:workspace_default:draft-card-test', '2026-2027');
  });
  await page.route('**/*.supabase.co/**', async route => {
    const path = new URL(route.request().url()).pathname;
    let body: unknown = [];
    if (path.endsWith('/app_users')) body = { role: 'reader' };
    if (path.endsWith('/read_salary_grid')) body = [{
      id: 'counselor', masculine: 'Conseiller', feminine: 'Conseillère', category: 'Personnel de décision', jobType: 'Universitaire',
      draftId: CONTRACT_DRAFT_IDS_2026.cabinet, salaries: [35000], aliases: [], notes: '', source: '', sourceRows: [], active: true, version: 1
    }];
    if (path.endsWith('/contrat')) body = [...cases, { name: 'HISTORIQUE', position: 'Conseillère', year: '2025-2026' }].map((example, index) => ({
      id_contrat: `badge-${index}`, nif: `123456789${index}`, workspace_id: 'workspace_default',
      draft_id: LEGACY_DRAFT.id, status: 'saisie', duree_contrat: 12, annee_fiscale: example.year,
      salaire_en_chiffre: 35000, titre: example.position, lieu_affectation: 'Direction générale',
      created_at: '2026-12-01T12:00:00Z', updated_at: '2026-12-01T12:00:00Z', created_by: 'draft-card-test', deleted_at: null, contract_tags: [],
      identification: { prenom: 'Marie', nom: example.name, sexe: 'Femme', ninu: `100200300${index}` }
    }));
    const count = Array.isArray(body) ? body.length : 1;
    await route.fulfill({ json: body, headers: { 'content-range': `0-${Math.max(0, count - 1)}/${count}` } });
  });

  await page.setViewportSize({ width: 1280, height: 850 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('http://127.0.0.1:5179/app/contrats');
  const badges = page.locator('.contract-draft-badge');
  await expect(badges).toHaveCount(cases.length);
  const dimensions = { width: 32, height: 14 };
  const colors = new Set<string>();
  for (const example of cases) {
    const card = page.locator('.contracts-row').filter({ hasText: `Marie ${example.name}` });
    const salary = card.locator('.contract-card-pay');
    await expect(salary).toContainText('35,000.00');
    const badge = salary.getByText(example.badge, { exact: true });
    await badge.hover();
    await expect(page.getByRole('tooltip')).toHaveText(example.tooltip);
    expect(await badge.boundingBox()).toMatchObject(dimensions);
    colors.add(await badge.evaluate(element => getComputedStyle(element).backgroundColor));
  }
  expect(colors.size).toBe(3);
  await page.mouse.move(0, 0);
  const cabinet = badges.filter({ hasText: 'MC' });
  await cabinet.focus();
  await expect(page.getByRole('tooltip')).toHaveText('Membre de cabinet');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('tooltip')).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath('contract-draft-badges-desktop.png') });

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator('.contract-draft-badge:visible')).toHaveCount(0);
  await expect(page.locator('.contract-card-pay strong:visible')).toHaveText(cases.map(() => '35,000.00'));

  await page.setViewportSize({ width: 1280, height: 850 });
  await expect(cabinet).toBeVisible();
  await page.getByRole('button', { name: /Filtres/ }).click();
  await page.getByLabel('Exercice fiscal').selectOption('2025-2026');
  await expect(badges).toHaveText(['Ancien']);
  expect(await badges.boundingBox()).toMatchObject(dimensions);
});

test('saves drafts and applies the fiscal rule independently of the selected editor draft', async ({ page }) => {
  const registry: DraftRegistry = { drafts: [{ ...LEGACY_DRAFT }], currentDraftId: LEGACY_DRAFT.id };
  const now = new Date().toISOString();
  await page.addInitScript(() => {
    localStorage.setItem('contribution_auth', JSON.stringify({ id: 'draft-test-admin', username: 'admin', name: 'Test', role: 'admin', workspaceId: 'workspace_default', taskSessionToken: 'test-session' }));
    localStorage.setItem('contribution_last_activity', String(Date.now()));
    window.print = () => { document.documentElement.dataset.printRequested = 'true'; };
  });
  await page.route('**/*.supabase.co/**', async route => {
    const path = new URL(route.request().url()).pathname;
    let body: unknown = [];
    if (path.endsWith('/app_users')) body = { role: 'admin' };
    if (path.endsWith('/read_ministers')) body = { ministers: [LEGACY_MINISTER], currentMinisterId: LEGACY_MINISTER.id };
    if (path.endsWith('/manage_contract_drafts')) {
      const input = route.request().postDataJSON().p_input;
      if (input.action === 'add') registry.drafts.push(input.draft);
      else {
        expect(input.expectedDraftId).toBe(registry.currentDraftId);
        registry.currentDraftId = input.draftId;
      }
    }
    if (path.endsWith('/read_contract_drafts') || path.endsWith('/manage_contract_drafts')) body = registry;
    if (path.endsWith('/contrat')) body = ['old', 'new'].map((id, index) => ({
      id_contrat: id, workspace_id: 'workspace_default', nif: `123456789${index}`,
      draft_id: index ? registry.currentDraftId : LEGACY_DRAFT.id, ministre_id: LEGACY_MINISTER.id,
      status: 'saisie', duree_contrat: 12, annee_fiscale: index ? '2027-2028' : '2025-2026', salaire_en_chiffre: 35000,
      titre: 'Agent administratif', lieu_affectation: 'Direction générale', created_at: now, updated_at: now,
      deleted_at: null, contract_tags: [], identification: { prenom: 'Jean', nom: index ? 'NOUVEAU' : 'ANCIEN', sexe: 'Homme', adresse: 'Delmas' }
    }));
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body), headers: { 'content-range': `0-${Array.isArray(body) ? Math.max(0, body.length - 1) : 0}/${Array.isArray(body) ? body.length : 1}` } });
  });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('http://127.0.0.1:5179/app/parametres/draft-html');
  await expect(page.getByLabel('Draft', { exact: true })).toHaveValue(LEGACY_DRAFT.id);
  await expect(page.getByLabel('Nom du draft', { exact: true })).toHaveValue('Ancien');
  await page.getByRole('button', { name: 'Nouveau draft', exact: true }).click();
  await page.getByLabel('Nom du draft', { exact: true }).fill('Contrat — deuxième version');
  await page.locator('textarea.code-editor').fill(LEGACY_DRAFT.html.replace('CONTRAT DE SERVICE', 'CONTRAT VERSION DEUX') + '<style>.contract-title { letter-spacing: 1px; }</style>');
  await page.getByRole('button', { name: 'CSS', exact: true }).click();
  await page.getByLabel('CSS du draft').fill(LEGACY_DRAFT.css + '\n.draft-doc[data-contract-layout] .contract-sheet p.contract-title { font-style: italic; }');
  await page.getByRole('button', { name: /Enregistrer$/ }).click();
  await expect(page.getByLabel('Draft', { exact: true }).locator('option')).toHaveCount(2);
  await expect.poll(() => registry.drafts.length).toBe(2);
  expect(registry.currentDraftId).toBe(LEGACY_DRAFT.id);
  await page.goto('http://127.0.0.1:5179/app/parametres/general');
  await expect(page.getByRole('heading', { name: 'Année fiscale', exact: true })).toBeVisible();
  await expect(page.getByLabel('Ministre actuel', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Draft actuel', { exact: true })).toHaveValue(LEGACY_DRAFT.id);
  await page.getByLabel('Draft actuel', { exact: true }).selectOption(registry.drafts[1].id);
  await page.getByRole('button', { name: 'Définir comme draft actuel', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Définir comme draft actuel', exact: true })).toBeDisabled();
  await page.reload();
  await expect(page.getByLabel('Draft actuel', { exact: true })).toHaveValue(registry.drafts[1].id);
  await page.goto('http://127.0.0.1:5179/app/parametres/draft-html');
  await page.reload();
  await expect(page.getByLabel('Draft', { exact: true })).toHaveValue(registry.currentDraftId);
  await page.screenshot({ path: '/tmp/contribution-drafts-editor.png' });
  await page.goto('http://127.0.0.1:5179/app/contrats/print?ids=old,new');
  const old = page.locator('#print-contract-old');
  const newer = page.locator('#print-contract-new');
  await expect(old).toContainText('CONTRAT DE SERVICE');
  await expect(old).toHaveAttribute('data-contract-draft', LEGACY_DRAFT.id);
  await expect(newer).toHaveAttribute('data-contract-draft', CONTRACT_DRAFT_IDS_2026.other);
  await expect(newer).not.toContainText('CONTRAT VERSION DEUX');
  // The shipped models also work when the server catalogue is unavailable.
  await page.route('**/rest/v1/rpc/read_contract_drafts', route => route.abort());
  await page.reload();
  await expect(old).toHaveAttribute('data-contract-draft', LEGACY_DRAFT.id);
  await expect(newer).toHaveAttribute('data-contract-draft', CONTRACT_DRAFT_IDS_2026.other);
});

test('prints each 2026 draft and its gender variants on four pages with no orphaned headings', async ({ page }, testInfo) => {
  const registry = { drafts: [LEGACY_DRAFT, ...CONTRACT_DRAFTS_2026], currentDraftId: LEGACY_DRAFT.id };
  const names = [
    { prenom: 'Camille Dominique', nom: 'MARTIN JEAN BAPTISTE' },
    { prenom: 'Claude', nom: 'PIERRE' },
    { prenom: 'Dominique Jean-François', nom: 'SAINT-FLEUR DESROSIERS JEAN-BAPTISTE' }
  ];
  const contracts = CONTRACT_DRAFTS_2026.flatMap((draft, index) => ['Femme', 'Homme'].map((gender, variant) => ({
    id_contrat: `draft-${index}-${variant}`,
    workspace_id: 'workspace_default', nif: `100-200-30${index}-${variant}`, draft_id: LEGACY_DRAFT.id, ministre_id: LEGACY_MINISTER.id,
    status: 'saisie', duree_contrat: 6, annee_fiscale: '2026-2027', salaire_en_chiffre: 45500.75,
    titre: [variant ? 'Messager' : 'Messagère', 'Membre de cabinet', 'Assistant administratif'][index],
    lieu_affectation: variant ? 'aux Services départementaux de santé' : 'Direction de l’Organisation des Services de Santé',
    created_at: '2026-12-01T12:00:00Z', updated_at: '2026-12-01T12:00:00Z', deleted_at: null, contract_tags: [],
    identification: { ...names[(index + variant) % names.length], sexe: gender, ninu: `10020030${index}${variant}`, adresse: '12, Rue des Palmes, Port-au-Prince' }
  })));

  await page.addInitScript(() => {
    localStorage.setItem('contribution_auth', JSON.stringify({ id: 'draft-test-admin', username: 'admin', name: 'Test', role: 'admin', workspaceId: 'workspace_default', taskSessionToken: 'test-session' }));
    localStorage.setItem('contribution_last_activity', String(Date.now()));
  });
  await page.route('**/*.supabase.co/**', async route => {
    const path = new URL(route.request().url()).pathname;
    let body: unknown = [];
    if (path.endsWith('/app_users')) body = { role: 'admin' };
    if (path.endsWith('/read_ministers')) body = { ministers: [LEGACY_MINISTER], currentMinisterId: LEGACY_MINISTER.id };
    if (path.endsWith('/read_contract_drafts')) body = registry;
    if (path.endsWith('/contrat')) body = contracts;
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body), headers: { 'content-range': `0-${Array.isArray(body) ? Math.max(0, body.length - 1) : 0}/${Array.isArray(body) ? body.length : 1}` } });
  });

  await page.goto('http://127.0.0.1:5179/app/parametres/general');
  const current = page.getByLabel('Draft actuel', { exact: true });
  await expect(current).toHaveValue(LEGACY_DRAFT.id);
  await expect(current.locator('option')).toHaveText(['Ancien', 'Personnels de soutien', 'Membre de cabinet', 'Autres catégories']);

  await page.goto(`http://127.0.0.1:5179/app/contrats/print?ids=${contracts.map(contract => contract.id_contrat).join(',')}`);
  for (const media of ['screen', 'print'] as const) {
    await page.emulateMedia({ media });
    await expect(page.locator('.contract-sheet:visible')).toHaveCount(24);
    await page.evaluate(() => document.fonts.ready);
    for (const contract of contracts) {
      const signatures = page.locator(`#print-contract-${contract.id_contrat} .contract-signatures`);
      const { prenom, nom } = contract.identification;
      await expect(signatures.locator('> div:last-child > p:first-child')).toHaveText(`${prenom} ${nom}`);
      const signature = await signatures.evaluate(grid => {
        const name = grid.querySelector('div:last-child > p:first-child > strong')!;
        const text = document.createRange();
        text.selectNodeContents(name);
        const bounds = text.getBoundingClientRect();
        return {
          lines: text.getClientRects().length,
          inside: bounds.right <= grid.getBoundingClientRect().right + 0.1,
          separated: bounds.left > grid.firstElementChild!.getBoundingClientRect().right,
          fontSize: parseFloat(getComputedStyle(name).fontSize),
          normalSize: parseFloat(getComputedStyle(grid).fontSize)
        };
      });
      expect(signature.lines).toBe(1);
      expect(signature.inside && signature.separated).toBe(true);
      if (nom === names[2].nom) expect(signature.fontSize).toBeLessThan(signature.normalSize);
      else expect(signature.fontSize).toBe(signature.normalSize);
    }
  }

  for (const contract of contracts) {
    const document = page.locator(`#print-contract-${contract.id_contrat}`);
    await expect(document).toHaveAttribute('data-contract-draft', CONTRACT_DRAFTS_2026[Number(contract.id_contrat.split('-')[1])].id);
    const sheets = document.locator('.contract-sheet');
    await expect(sheets).toHaveCount(4);
    const feminine = contract.identification.sexe === 'Femme';
    await expect(sheets.first()).toContainText(`${feminine ? 'Madame' : 'Monsieur'} ${contract.identification.prenom} ${contract.identification.nom}`);
    if (contract.titre !== 'Membre de cabinet') {
      const subjectAndVerb = feminine ? 'la Direction de l’Organisation des Services de Santé a besoin' : 'les Services départementaux de santé ont besoin';
      const complement = feminine ? 'de la Direction de l’Organisation des Services de Santé' : 'des Services départementaux de santé';
      await expect(sheets.first()).toContainText(`Considérant que ${subjectAndVerb}`);
      await expect(sheets.first().getByText(/^L’Employeur engage /)).toContainText(`au sein ${complement}.`);
      await expect(document).toContainText(`avec la mission ${complement} ou`);
    }
    if (contract.titre === 'Assistant administratif') {
      await expect(sheets.first().getByText(/^L’Employeur engage /)).toHaveText(
        /à titre d['’]Assistant(?:e)? administrati(?:f|ve), au sein /
      );
    }
    await expect(sheets.last()).toContainText('45,500.75');
    await expect(sheets.last().locator('.contract-signatures')).toContainText(feminine ? /Contractante\b/ : /Contractant\b/);
    const signatureLines = await sheets.last().locator('.contract-signatures > div').evaluateAll(blocks =>
      blocks.map(block => ({
        fullBorder: getComputedStyle(block).borderTopWidth,
        width: parseFloat(getComputedStyle(block, '::before').width)
      }))
    );
    expect(signatureLines).toHaveLength(2);
    for (const line of signatureLines) {
      expect(line.fullBorder).toBe('0px');
      expect(line.width).toBeCloseTo(112 * 96 / 72, 1);
    }

    const layout = await sheets.evaluateAll(elements => elements.map(sheet => {
      const footer = sheet.querySelector('.contract-page-number')!;
      const content = [...sheet.children].filter(child => child !== footer);
      return {
        page: sheet.getAttribute('data-page'),
        startsInsideArticle: !content[0].matches('.contract-header, .contract-article'),
        headingsHaveBody: [...sheet.querySelectorAll('.contract-article')].every(title => title.nextElementSibling?.matches('p:not(.contract-article)')),
        footerClearance: footer.getBoundingClientRect().top - Math.max(...content.map(child => child.getBoundingClientRect().bottom))
      };
    }));
    expect(layout.map(sheet => sheet.page)).toEqual(['1', '2', '3', '4']);
    expect(layout.slice(1).some(sheet => sheet.startsInsideArticle)).toBe(true);
    for (const sheet of layout) {
      expect(sheet.headingsHaveBody, `${contract.id_contrat} page ${sheet.page}`).toBe(true);
      expect(sheet.footerClearance, `${contract.id_contrat} page ${sheet.page}`).toBeGreaterThan(10);
      expect(sheet.footerClearance, `${contract.id_contrat} page ${sheet.page}`).toBeLessThan(100);
    }
  }

  const full = await page.pdf({ path: testInfo.outputPath('drafts-complets.pdf'), preferCSSPageSize: true, tagged: false });
  expect(full.toString('latin1').match(/\/Type \/Page\b/g)).toHaveLength(24);

  await page.emulateMedia({ media: 'screen' });
  for (const number of [1, 3]) await page.getByRole('button', { name: `Page ${number}`, exact: true }).click();
  await page.emulateMedia({ media: 'print' });
  await expect(page.locator('.contract-sheet:visible')).toHaveCount(12);
  const partial = await page.pdf({ path: testInfo.outputPath('drafts-pages-2-et-4.pdf'), preferCSSPageSize: true, tagged: false });
  expect(partial.toString('latin1').match(/\/Type \/Page\b/g)).toHaveLength(12);
});
