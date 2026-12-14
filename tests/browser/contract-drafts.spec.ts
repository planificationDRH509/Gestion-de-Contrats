import { devices, expect, test } from '@playwright/test';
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
    await expect(page.getByRole('tooltip')).toHaveCount(0);
    await expect(badge).toHaveAttribute('aria-label', example.tooltip);
    expect(await badge.boundingBox()).toMatchObject(dimensions);
    colors.add(await badge.evaluate(element => getComputedStyle(element).backgroundColor));
  }
  expect(colors.size).toBe(3);
  await page.mouse.move(0, 0);
  const cabinet = badges.filter({ hasText: 'MC' });
  await expect(page.getByRole('tooltip')).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath('contract-draft-badges-desktop.png') });

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator('.contract-draft-badge:visible')).toHaveCount(0);
  await expect(page.locator('.contract-card-pay strong:visible')).toHaveText(cases.map(() => '35,000.00'));

  await page.setViewportSize({ width: 1280, height: 850 });
  await expect(cabinet).toBeVisible();
  await page.getByRole('group', { name: 'Vue des contrats' }).getByRole('button').click();
  await page.getByLabel('Exercice fiscal').selectOption('2025-2026');
  await expect(badges).toHaveText(['Ancien']);
  expect(await badges.boundingBox()).toMatchObject(dimensions);
});

test('saves drafts and applies the fiscal rule independently of the selected editor draft', async ({ page }, testInfo) => {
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
  await expect(page).toHaveURL(/\/app\/parametres\/drafts$/);
  await expect(page.getByRole('heading', { name: 'DRAFTS', exact: true })).toBeVisible();
  for (const name of [...CONTRACT_DRAFTS_2026.map(d => d.name), 'Ancien', "Lettre d'affectation", 'Nomination']) {
    await expect(page.getByRole('link', { name, exact: true })).toBeVisible();
  }
  await page.screenshot({ path: testInfo.outputPath('catalogue-desktop.png') });
  await page.getByRole('link', { name: 'Personnels de soutien', exact: true }).click();
  const preview = page.frameLocator('iframe[title="Aperçu du draft"]');
  await expect(preview.locator('.contract-sheet')).toHaveCount(4);
  await expect(preview.locator('body')).toContainText('Madame Nadine PIERRE');
  await page.getByLabel('Sexe pour l’aperçu').selectOption('Homme');
  await expect(preview.locator('body')).toContainText('Monsieur Jean PIERRE');
  await page.screenshot({ path: testInfo.outputPath('apercu-desktop.png') });
  await page.getByRole('link', { name: 'Tous les drafts' }).click();
  await page.getByRole('link', { name: 'Nouveau draft', exact: true }).click();
  await page.getByLabel('Nom du draft', { exact: true }).fill('Contrat — deuxième version');
  await page.getByLabel('HTML du draft').fill(LEGACY_DRAFT.html.replace('CONTRAT DE SERVICE', 'CONTRAT VERSION DEUX') + '<style>.contract-title { letter-spacing: 1px; }</style>');
  await page.getByRole('button', { name: 'CSS', exact: true }).click();
  await page.getByLabel('CSS du draft').fill(LEGACY_DRAFT.css + '\n.draft-doc[data-contract-layout] .contract-sheet p.contract-title { font-style: italic; }');
  await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Contrat — deuxième version' })).toBeVisible();
  await expect(preview.locator('body')).toContainText('CONTRAT VERSION DEUX');
  await expect.poll(() => registry.drafts.length).toBe(2);
  expect(registry.currentDraftId).toBe(LEGACY_DRAFT.id);
  await page.getByRole('button', { name: 'Définir par défaut sans exercice fiscal' }).click();
  await expect(page.getByText('Par défaut sans exercice fiscal', { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByText('Par défaut sans exercice fiscal', { exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Tous les drafts' }).click();
  await expect(page.getByRole('link', { name: 'Contrat — deuxième version' })).toBeVisible();

  await page.getByRole('link', { name: 'Nomination', exact: true }).click();
  await page.getByRole('button', { name: 'HTML', exact: true }).click();
  await page.getByLabel('HTML du draft').fill('<p>Nomination de {{first_name}}</p>');
  await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Draft enregistré.' })).toBeVisible();
  await page.reload();
  await expect(preview.locator('body')).toHaveText('Nomination de Nadine');
  expect(registry.drafts).toHaveLength(2);

  await page.goto('http://127.0.0.1:5179/app/parametres/general');
  await expect(page.getByRole('heading', { name: 'Année fiscale', exact: true })).toBeVisible();
  await expect(page.getByLabel('Ministre actuel', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Draft actuel', { exact: true })).toHaveCount(0);
  await page.getByRole('link', { name: /Retour/ }).click();
  await page.getByRole('link', { name: /DRAFTS/ }).click();
  await expect(page.getByRole('heading', { name: 'DRAFTS', exact: true })).toBeVisible();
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

test('keeps shipped contracts and documents saved on this device available without a shared catalogue', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('contribution_auth', JSON.stringify({ id: 'legacy-admin', username: 'admin', name: 'Test', role: 'admin', workspaceId: 'workspace_default', taskSessionToken: 'test-session' }));
    localStorage.setItem('contribution_last_activity', String(Date.now()));
    localStorage.setItem('contribution_contract_template', JSON.stringify({ html: '<p>Contrat local de {{first_name}}</p>', css: '' }));
  });
  await page.route('**/*.supabase.co/**', async route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/read_contract_drafts')) {
      await route.fulfill({ status: 404, json: { code: 'PGRST202', message: 'Catalogue indisponible' } });
      return;
    }
    await route.fulfill({ json: path.endsWith('/app_users') ? { role: 'admin' } : [] });
  });
  await page.goto('http://127.0.0.1:5179/app/parametres/drafts');
  for (const draft of [LEGACY_DRAFT, ...CONTRACT_DRAFTS_2026]) {
    await expect(page.getByRole('link', { name: draft.name, exact: true })).toBeVisible();
  }
  await page.getByRole('link', { name: 'Membre de cabinet', exact: true }).click();
  await expect(page.frameLocator('iframe').locator('.contract-sheet')).toHaveCount(4);
  await page.getByRole('button', { name: 'HTML', exact: true }).click();
  await expect(page.getByLabel('HTML du draft')).toHaveJSProperty('readOnly', true);
  await page.getByRole('link', { name: 'Tous les drafts' }).click();
  await page.getByRole('link', { name: 'Contrat personnalisé (local)' }).click();
  await expect(page.frameLocator('iframe').locator('body')).toHaveText('Contrat local de Nadine');
});

test.describe('DRAFTS on phones', () => {
  test.use({ userAgent: devices['Pixel 7'].userAgent, hasTouch: true, isMobile: true });

  test('hides the settings entry and redirects direct links in portrait and landscape', async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem('contribution_auth', JSON.stringify({ id: 'phone-admin', username: 'admin', name: 'Test', role: 'admin', workspaceId: 'workspace_default', taskSessionToken: 'test-session' }));
      localStorage.setItem('contribution_last_activity', String(Date.now()));
    });
    await page.route('**/*.supabase.co/**', route => route.fulfill({ json: route.request().url().includes('/app_users') ? { role: 'admin' } : [] }));
    for (const viewport of [{ width: 390, height: 844 }, { width: 844, height: 390 }]) {
      await page.setViewportSize(viewport);
      for (const path of ['drafts', 'drafts?contrat=' + LEGACY_DRAFT.id, 'draft-html']) {
        await page.goto('http://127.0.0.1:5179/app/parametres/' + path);
        await expect(page).toHaveURL(/\/app\/parametres$/);
        await expect(page.getByRole('heading', { name: 'Paramètres', exact: true })).toBeVisible();
        await expect(page.getByRole('link', { name: /DRAFTS/ })).toHaveCount(0);
        await expect(page.getByRole('link', { name: /Général/ })).toBeVisible();
      }
    }
  });
});

test('prints each 2026 draft and its gender variants on four pages with no orphaned headings', async ({ page }, testInfo) => {
  const registry = { drafts: [LEGACY_DRAFT, ...CONTRACT_DRAFTS_2026], currentDraftId: LEGACY_DRAFT.id };
  const names = [
    { prenom: 'Camille Dominique', nom: 'MARTIN JEAN BAPTISTE' },
    { prenom: 'Claude', nom: 'PIERRE' },
    { prenom: 'Dominique Jean-François', nom: 'SAINT-FLEUR DESROSIERS JEAN-BAPTISTE' }
  ];
  const salaryGrid = CONTRACT_DRAFTS_2026.map((draft, index) => ({
    id: `grade-${index}`, masculine: ['Messager 2', 'Conseiller 2', 'Assistant administratif 2'][index],
    feminine: ['Messagère 2', 'Conseillère 2', 'Assistante administrative 2'][index],
    category: draft.name, jobType: 'Technique', draftId: draft.id, salaries: [45500.75],
    aliases: [], notes: '', source: '', sourceRows: [], active: true, version: 1, showLevelInContract: true
  }));
  const contracts = CONTRACT_DRAFTS_2026.flatMap((draft, index) => ['Femme', 'Homme'].map((gender, variant) => ({
    id_contrat: `draft-${index}-${variant}`,
    workspace_id: 'workspace_default', nif: `100-200-30${index}-${variant}`, draft_id: LEGACY_DRAFT.id, ministre_id: LEGACY_MINISTER.id,
    status: 'saisie', duree_contrat: 6, annee_fiscale: '2026-2027', salaire_en_chiffre: 45500.75,
    titre: salaryGrid[index].masculine,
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
    if (path.endsWith('/read_salary_grid')) body = salaryGrid;
    if (path.endsWith('/contrat')) body = contracts;
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body), headers: { 'content-range': `0-${Array.isArray(body) ? Math.max(0, body.length - 1) : 0}/${Array.isArray(body) ? body.length : 1}` } });
  });

  await page.goto('http://127.0.0.1:5179/app/parametres/drafts');
  for (const draft of registry.drafts) {
    await expect(page.getByRole('link', { name: draft.name, exact: true })).toHaveCount(1);
  }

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
    const draftId = await document.getAttribute('data-contract-draft');
    if (draftId === CONTRACT_DRAFT_IDS_2026.cabinet) {
      await expect(sheets.nth(1).locator(':scope > :first-child')).toHaveText(/^Article 2\./);
      await expect(sheets.nth(2).locator(':scope > :first-child')).toHaveText(/^Il est interdit/);
      await expect(sheets.nth(3).locator(':scope > :first-child li')).toHaveCount(2);
    } else if (draftId === CONTRACT_DRAFT_IDS_2026.support || draftId === CONTRACT_DRAFT_IDS_2026.other) {
      const pages = await sheets.evaluateAll(sheets => sheets.map(sheet => {
        const content = Array.from(sheet.children).filter(child => !child.matches('.contract-page-number'));
        const first = content[0];
        const last = content[content.length - 1];
        return {
          headings: Array.from(sheet.querySelectorAll('.contract-article'), title => Number(title.textContent?.match(/^Article (\d+)/)?.[1])),
          first: first.textContent, last: last.textContent,
          openingPoints: first.querySelectorAll('li').length, closingPoints: last.querySelectorAll('li').length
        };
      }));
      expect(pages[1].first).toMatch(/^Article 3\./);
      if (draftId === CONTRACT_DRAFT_IDS_2026.other) {
        expect(pages[0].closingPoints).toBe(6);
        expect(pages[0].headings).toEqual([1, 2]);
        expect(pages[1].headings.at(-1)).toBe(11);
        expect(pages[1].last).toMatch(contract.identification.sexe === 'Femme' ? /en bonne mère de famille\.$/ : /en bon père de famille\.$/);
        expect(pages[2].first).toMatch(/^(Elle|Il) engage sa responsabilité/);
        expect(pages[2].headings.at(-1)).toBe(17);
        expect(pages[2].closingPoints).toBe(9);
        expect(pages[3].first).toMatch(/^Article 18-/);
      } else {
        expect(pages.map(page => page.headings)).toEqual([[1, 2], [3, 4, 5, 6, 7, 8, 9, 10], [11, 12, 13, 14, 15, 16, 17, 18], [19, 20, 21, 22]]);
        expect(pages[0].closingPoints).toBe(5);
        expect(pages[2].first).toMatch(/^Article 11\./);
        expect(pages[2].last).toMatch(/sans aucune responsabilité pour aucune des parties :$/);
        expect(pages[3].openingPoints).toBe(4);
      }
    }
    const feminine = contract.identification.sexe === 'Femme';
    await expect(sheets.first()).toContainText(`${feminine ? 'Madame' : 'Monsieur'} ${contract.identification.prenom} ${contract.identification.nom}`);
    const salaryEntry = salaryGrid.find(entry => entry.masculine === contract.titre)!;
    const titleWithLevel = (feminine ? salaryEntry.feminine : salaryEntry.masculine).replace(' 2', ' II');
    await expect(sheets.first().getByText(/^L’Employeur engage /)).toContainText(titleWithLevel);
    if (draftId === CONTRACT_DRAFT_IDS_2026.cabinet) {
      const title = sheets.first().getByText(/^L’Employeur engage /).locator('strong');
      await expect(title).toContainText(titleWithLevel);
      await expect(title).toHaveCSS('font-weight', '700');
    } else {
      const subjectAndVerb = feminine ? 'la Direction de l’Organisation des Services de Santé a besoin' : 'les Services départementaux de santé ont besoin';
      const complement = feminine ? 'de la Direction de l’Organisation des Services de Santé' : 'des Services départementaux de santé';
      await expect(sheets.first()).toContainText(`Considérant que ${subjectAndVerb}`);
      await expect(sheets.first().getByText(/^L’Employeur engage /)).toContainText(`au sein ${complement}.`);
      await expect(document).toContainText(`avec la mission ${complement} ou`);
    }
    if (draftId === CONTRACT_DRAFT_IDS_2026.other) {
      await expect(sheets.first().getByText(/^L’Employeur engage /)).toHaveText(
        /à titre d['’]Assistant(?:e)? administrati(?:f|ve) II, au sein /
      );
    }
    await expect(sheets.getByText('QUARANTE HEURES (40 HEURES)', { exact: true })).toHaveCSS('font-weight', '700');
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
