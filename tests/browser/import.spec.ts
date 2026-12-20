import { LEGACY_MINISTER } from "../../src/lib/ministers";
import { expect, test, type Page } from '@playwright/test';

test('import preserves corrections and shows errors on their cells', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(() => {
    localStorage.setItem('contribution_auth', JSON.stringify({ id: 'import-ui-test', username: 'admin', name: 'Test', workspaceId: 'workspace_default', role: 'admin', taskSessionToken: 'fixture-only' }));
    localStorage.setItem('contribution_last_activity', String(Date.now()));
  });
  // Isolate the browser check from all real account data.
  await page.route('**/*.supabase.co/**', async route => {
    const path = new URL(route.request().url()).pathname;
    const body = path.endsWith('/app_users') ? { role: 'admin' } : [];
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body), headers: { 'content-range': '0-0/0' } });
  });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('http://127.0.0.1:5179/app/contrats');
  await page.getByRole('button', { name: 'Importer', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Importer depuis Excel' });
  await dialog.getByPlaceholder('Collez les lignes copiées depuis Excel').fill('NIF\tNom\tPrénom\tSexe\tAdresse\tSalaire\tPoste\tAffectation\n1234567890\tLouis\tJean\tHomme\t\t30000\tAgent\tMSPP\n123\tPierre\tAnne\tFemme\t\t30000\tAgent\tMSPP');
  await dialog.getByLabel('Durée par défaut (mois)').selectOption('7');
  await expect(dialog.getByLabel('NIF, ligne 3', { exact: true })).toHaveAttribute('aria-invalid', 'true');
  const warning = dialog.getByText(/commence généralement par 0/);
  await expect(warning).toHaveText(/Ligne 2 · Vérifiez le NIF/);
  await dialog.getByLabel('NINU, ligne 2', { exact: true }).fill('0123456789');
  await expect(warning).toHaveText(/Ligne 2 · NIF et NINU peut-être inversés/);
  await expect(dialog.getByRole('button', { name: 'Importer 1 contrat(s)' })).toBeEnabled();
  await warning.getByRole('button', { name: 'Intervertir' }).click();
  await expect(dialog.getByLabel('NIF, ligne 2', { exact: true })).toHaveValue('012-345-678-9');
  await expect(dialog.getByLabel('NINU, ligne 2', { exact: true })).toHaveValue('1234567890');
  await expect(dialog.getByLabel('NIF, ligne 3', { exact: true })).toHaveValue('123');
  await expect(warning).toHaveCount(0);
  await dialog.getByLabel('Adresse (optionnelle), ligne 2', { exact: true }).fill('Jacmel');
  await dialog.getByRole('button', { name: 'Fermer', exact: true }).last().click();
  await page.getByRole('button', { name: 'Importer', exact: true }).click();
  await expect(dialog.getByLabel('Adresse (optionnelle), ligne 2', { exact: true })).toHaveValue('Jacmel');
  await dialog.getByRole('button', { name: /^Erreurs/ }).click();
  await expect(dialog.getByLabel('NIF, ligne 2', { exact: true })).toHaveCount(0);
  await expect(dialog.getByLabel('NIF, ligne 3', { exact: true })).toBeVisible();
  const bounds = await dialog.boundingBox();
  expect(bounds?.x).toBe(0);
  expect(bounds?.y).toBe(0);
  expect(bounds?.width).toBe(1440);
  expect(bounds?.height).toBe(1000);
  const name = dialog.getByLabel('Nom, ligne 3', { exact: true });
  const before = await name.boundingBox();
  await dialog.locator('.contracts-import-preview').evaluate(element => { element.scrollLeft = 700; });
  await expect.poll(async () => Math.round((await name.boundingBox())!.x)).toBe(Math.round(before!.x));
  await expect(dialog.getByRole('button', { name: /^Importer \d/ })).toBeVisible();
  await dialog.locator('.contracts-import-preview').evaluate(element => { element.scrollLeft = 0; });
  await page.screenshot({ path: '/tmp/contribution-import-errors.png', fullPage: true });
  expect(errors).toEqual([]);
});


test('fullscreen import pins context and displays differences beside the table', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('contribution_auth', JSON.stringify({ id: 'import-ui-test', username: 'admin', name: 'Test', workspaceId: 'workspace_default', role: 'admin', taskSessionToken: 'fixture-only' }));
    localStorage.setItem('contribution_last_activity', String(Date.now()));
  });
  await page.route('**/*.supabase.co/**', async route => {
    const path = new URL(route.request().url()).pathname;
    const identity = { nif: '123-456-789-0', nom: 'Louis', prenom: 'Jean', sexe: 'Homme', adresse: 'Delmas', workspace_id: 'workspace_default', created_at: '2025-01-01', updated_at: '2025-01-01' };
    const body = path.endsWith('/app_users') ? { role: 'admin' } : path.endsWith('/identification') ? [identity] : [];
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body), headers: { 'content-range': `0-0/${Array.isArray(body) ? body.length : 1}` } });
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('http://127.0.0.1:5179/app/contrats');
  await page.getByRole('button', { name: 'Importer', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Importer depuis Excel' });
  const rows = Array.from({ length: 60 }, (_, index) => `${1234567890 + index}\tLouis\tJean\tHomme\tJacmel\t30000\tAgent\tMSPP`);
  await dialog.getByPlaceholder('Collez les lignes copiées depuis Excel').fill(['NIF\tNom\tPrénom\tSexe\tAdresse\tSalaire\tPoste\tAffectation', ...rows].join('\n'));
  await dialog.getByLabel('Durée par défaut (mois)').selectOption('7');
  await expect(dialog.locator('.import-source')).not.toHaveAttribute('open');
  const header = dialog.getByRole('columnheader', { name: 'Nom', exact: true });
  const before = await header.boundingBox();
  await dialog.locator('.contracts-import-preview').evaluate(element => { element.scrollTop = 800; });
  await expect.poll(async () => Math.round((await header.boundingBox())!.y)).toBe(Math.round(before!.y));
  await expect(dialog.getByRole('button', { name: 'Suivant' })).toBeVisible();
  await expect(dialog.getByRole('button', { name: /^Importer \d/ })).toBeVisible();
  await dialog.locator('.contracts-import-preview').evaluate(element => { element.scrollTop = 0; });
  await dialog.getByRole('button', { name: 'Voir les différences de la ligne 2', exact: true }).click();
  const panel = dialog.getByRole('complementary', { name: 'Différences de la ligne 2' });
  await expect(panel.getByText('Delmas', { exact: true })).toBeVisible();
  await expect(panel.getByText('Jacmel', { exact: true })).toBeVisible();
  await page.screenshot({ path: '/tmp/contribution-import-fullscreen.png' });
  await panel.getByRole('button', { name: /Reprendre l’ancienne valeur : Adresse/ }).click();
  await expect(dialog.getByLabel('Adresse (optionnelle), ligne 2', { exact: true })).toHaveValue('Delmas');
  await page.setViewportSize({ width: 768, height: 844 });
  await expect(panel).toBeVisible();
  const tabletPanel = await panel.boundingBox();
  expect(tabletPanel!.x).toBeGreaterThanOrEqual(0);
  expect(tabletPanel!.x + tabletPanel!.width).toBeLessThanOrEqual(768);
  await expect(dialog.getByRole('button', { name: /^Importer \d/ })).toBeVisible();
  await page.screenshot({ path: '/tmp/contribution-import-tablet.png' });
  await panel.getByRole('button', { name: 'Fermer les différences' }).click();
  await expect(panel).toHaveCount(0);
});

test('duplicate choices remain visible and selected on desktop and tablet', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('contribution_auth', JSON.stringify({ id: 'import-ui-test', username: 'admin', name: 'Test', workspaceId: 'workspace_default', role: 'admin', taskSessionToken: 'fixture-only' }));
    localStorage.setItem('contribution_last_activity', String(Date.now()));
    localStorage.setItem('contribution_current_fiscal_year', '2026-2027');
  });
  await page.route('**/*.supabase.co/**', async route => {
    const path = new URL(route.request().url()).pathname;
    const identity = { nif: '123-456-789-0', nom: 'Louis', prenom: 'Jean', sexe: 'Homme', adresse: 'Delmas', workspace_id: 'workspace_default', created_at: '2026-10-01', updated_at: '2026-10-01' };
    const contract = { id_contrat: 'old-contract', workspace_id: 'workspace_default', nif: identity.nif, identification: identity, titre: 'Agent', lieu_affectation: 'MSPP', salaire_en_chiffre: 30000, duree_contrat: 12, annee_fiscale: '2026-2027', created_at: '2026-10-01', updated_at: '2026-10-01', status: 'saisie', deleted_at: null, dossier_id: null, contract_tags: [] };
    const body = path.endsWith('/app_users') ? { role: 'admin' } : path.endsWith('/identification') ? [identity] : path.endsWith('/contrat') ? [contract] : [];
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body), headers: { 'content-range': `0-0/${Array.isArray(body) ? body.length : 1}` } });
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('http://127.0.0.1:5179/app/contrats');
  await page.getByRole('button', { name: 'Importer', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Importer depuis Excel' });
  await dialog.getByPlaceholder('Collez les lignes copiées depuis Excel').fill('NIF\tNom\tPrénom\tSexe\tAdresse\tSalaire\tPoste\tAffectation\n1234567890\tLouis\tJean\tHomme\tJacmel\t50000\tDirecteur\tMSPP');
  await dialog.getByLabel('Durée par défaut (mois)').selectOption('7');
  const keep = dialog.getByRole('button', { name: 'Garder l’ancien' });
  await expect(keep).toBeVisible();
  await keep.click();
  await expect(keep).toHaveAttribute('aria-pressed', 'true');
  await expect(dialog.getByRole('button', { name: 'Importer 1 contrat(s)' })).toBeEnabled();
  await dialog.getByRole('button', { name: 'Remplacer par le nouveau' }).click();
  await expect(keep).toHaveAttribute('aria-pressed', 'false');
  await page.screenshot({ path: '/tmp/contribution-import-duplicate-desktop.png' });
  await page.setViewportSize({ width: 768, height: 844 });
  await expect(keep).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Remplacer par le nouveau' })).toBeVisible();
  await page.screenshot({ path: '/tmp/contribution-import-duplicate-tablet.png' });
});

async function mockImportData(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem('contribution_auth', JSON.stringify({ id: 'import-ui-test', username: 'admin', name: 'Test', workspaceId: 'workspace_default', role: 'admin', taskSessionToken: 'fixture-only' }));
    localStorage.setItem('contribution_last_activity', String(Date.now()));
  });
  const identities: Record<string, any>[] = [];
  const contracts: Record<string, any>[] = [];
  await page.route('**/*.supabase.co/**', async route => {
    const request = route.request(); const url = new URL(request.url());
    const table = url.pathname.split('/').at(-1);
    let rows: any[] = [];
    if (table === 'read_restriction_snapshot') return route.fulfill({ json: { revision: 'empty', rows: [] } });
    const source = table === 'identification' ? identities : table === 'contrat' ? contracts : null;
    if (source) {
      const idField = table === 'contrat' ? 'id_contrat' : 'nif';
      if (request.method() === 'POST') {
        const body = request.postDataJSON();
        for (const item of Array.isArray(body) ? body : [body]) {
          const saved = { created_at: new Date().toISOString(), updated_at: new Date().toISOString(), deleted_at: null, ...item };
          source.push(saved); rows.push(saved);
        }
      } else {
        rows = source.filter(item => {
          for (const [key, value] of url.searchParams) {
            if (value.startsWith('eq.') && String(item[key]) !== value.slice(3)) return false;
            if (key === 'deleted_at' && value === 'is.null' && item.deleted_at) return false;
            if (key === idField && value.startsWith('in.(') && !value.slice(4, -1).split(',').map(s => s.replaceAll('"', '')).includes(item[key])) return false;
          }
          return true;
        });
        if (request.method() === 'PATCH') rows.forEach(item => Object.assign(item, request.postDataJSON(), { updated_at: new Date().toISOString() }));
      }
      if (table === 'contrat') rows = rows.map(item => ({ ...item, identification: identities.find(person => person.nif === item.nif), contract_tags: [] }));
    } else if (table === 'dossiers') rows = [{ id: 'folder', workspace_id: 'workspace_default', name: 'Lot de test', created_at: '2026-10-01', updated_at: '2026-10-01', deleted_at: null }];
    const body = table === 'read_ministers' ? { ministers: [LEGACY_MINISTER], currentMinisterId: LEGACY_MINISTER.id } : table === 'app_users' ? { role: 'admin' } : request.headers().accept?.includes('object+json') ? rows[0] ?? null : rows;
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body), headers: { 'content-range': `0-${Math.max(0, rows.length - 1)}/${rows.length}` } });
  });
}

test('swaps only suspected NIF/NINU pairs across pages and filters, regardless of selection', async ({ page }) => {
  await mockImportData(page);
  await page.goto('http://127.0.0.1:5179/app/contrats');
  await page.getByRole('button', { name: 'Importer', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Importer depuis Excel' });
  const rows = Array.from({ length: 51 }, (_, i) => {
    const nif = [0, 1, 2, 50].includes(i) ? String(9123456700 + i) : String(123456700 + i).padStart(10, '0');
    const ninu = i === 2 ? '7654321098' : '0' + (223456700 + i);
    return [nif, ninu, 'Louis', 'Jean', 'Homme', i === 0 ? 'invalide' : '30000', 'Agent', 'MSPP'].join('\t');
  });
  await dialog.getByPlaceholder('Collez les lignes copiées depuis Excel').fill(
    ['NIF\tNINU\tNom\tPrénom\tSexe\tSalaire\tPoste\tAffectation', ...rows].join('\n'));
  await dialog.getByLabel('Durée par défaut (mois)').selectOption('7');
  const bulk = dialog.getByRole('button', { name: /^Intervertir tous/ });
  await expect(bulk).toContainText('(3)');
  await dialog.getByLabel('Sélectionner toutes les lignes importées').uncheck();
  await dialog.getByLabel('Sélectionner la ligne 3', { exact: true }).check();
  await dialog.getByRole('button', { name: 'Retirer sélection' }).click();
  await dialog.getByLabel('Sélectionner la ligne 2', { exact: true }).uncheck();
  await dialog.getByRole('button', { name: /^Erreurs/ }).click();
  await expect(bulk).toContainText('(2)');
  await page.setViewportSize({ width: 768, height: 844 });
  await expect(bulk).toBeInViewport({ ratio: 1 });
  await bulk.click();
  await expect(bulk).toHaveCount(0);
  await dialog.getByRole('button', { name: /^Toutes/ }).click();
  const pair = async (line: number, nif: string, ninu: string) => {
    await expect(dialog.getByLabel(`NIF, ligne ${line}`, { exact: true })).toHaveValue(nif);
    await expect(dialog.getByLabel(`NINU, ligne ${line}`, { exact: true })).toHaveValue(ninu);
  };
  await pair(2, '022-345-670-0', '9123456700');
  await expect(dialog.getByLabel('Sélectionner la ligne 2', { exact: true })).not.toBeChecked();
  await pair(3, '912-345-670-1', '0223456701');
  await pair(4, '912-345-670-2', '7654321098');
  await pair(5, '012-345-670-3', '0223456703');
  await dialog.getByRole('button', { name: 'Suivant' }).click();
  await pair(52, '022-345-675-0', '9123456750');
});

test('imports valid rows, resumes the remainder and cancels the saved batch', async ({ page }) => {
  await mockImportData(page);
  await page.goto('http://127.0.0.1:5179/app/contrats');
  await page.getByRole('button', { name: 'Importer', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Importer depuis Excel' });
  await dialog.getByPlaceholder('Collez les lignes copiées depuis Excel').fill('NIF\tNom\tPrénom\tSexe\tAdresse\tSalaire\tPoste\tAffectation\n1234567890\tLouis\tJean\tHomme\tDelmas\t30.000\tAgent\tMSPP\n123\tPierre\tAnne\tFemme\tDelmas\t30000\tAgent\tMSPP');
  await dialog.getByLabel('Durée par défaut (mois)').selectOption('7');
  await dialog.getByLabel('Dossier', { exact: true }).selectOption('folder');
  await dialog.getByRole('button', { name: 'Importer 1 contrat(s)' }).click();
  await expect(dialog.getByText('1 importée(s)', { exact: true })).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Restantes 1' })).toHaveAttribute('aria-pressed', 'true');
  await expect(dialog.getByLabel('NIF, ligne 2', { exact: true })).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Fermer', exact: true }).last().click();
  await page.getByRole('button', { name: 'Importer', exact: true }).click();
  await expect(dialog.getByRole('button', { name: 'Restantes 1' })).toHaveAttribute('aria-pressed', 'true');
  await dialog.getByRole('button', { name: 'Annuler le lot', exact: true }).click();
  await expect(dialog.getByText('0 importée(s)', { exact: true })).toBeVisible();
  await expect(dialog.getByLabel('NIF, ligne 2', { exact: true })).toBeEnabled();
  await expect(dialog.getByRole('button', { name: 'Annuler le lot', exact: true })).toHaveCount(0);
  await page.setViewportSize({ width: 768, height: 844 });
  await expect(dialog.getByRole('button', { name: 'Importer 1 contrat(s)' })).toBeVisible();
  await page.screenshot({ path: '/tmp/contribution-import-partial-tablet.png' });
});

test('saves import errors, corrects them from Reports and preserves a subsequent import', async ({ page }) => {
  await mockImportData(page);
  const headers = 'NIF\tNom\tPrénom\tSexe\tAdresse\tSalaire\tPoste\tAffectation';
  await page.goto('http://127.0.0.1:5179/app/contrats');
  await page.getByRole('button', { name: 'Importer', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Importer depuis Excel' });
  const source = dialog.getByPlaceholder('Collez les lignes copiées depuis Excel');
  await source.fill([headers, '1234567890\tLouis\tJean\tHomme\tDelmas\t30000\tAgent\tMSPP',
    '123\tPierre\tAnne\tFemme\tDelmas\t30000\tAgent\tMSPP'].join('\n'));
  await dialog.getByLabel('Durée par défaut (mois)').selectOption('7');
  await dialog.getByLabel('Dossier', { exact: true }).selectOption('folder');
  await dialog.getByRole('button', { name: 'Importer 1 contrat(s)' }).click();
  await expect(dialog.getByText('1 importée(s)', { exact: true })).toBeVisible();
  await dialog.getByLabel('Adresse (optionnelle), ligne 3', { exact: true }).fill('Jacmel');
  await dialog.getByRole('button', { name: 'Enregistrer le rapport' }).click();
  await expect(dialog.getByRole('button', { name: 'Rapport enregistré' })).toBeVisible();
  await dialog.locator('.import-source summary').click();
  await source.fill(headers + '\n9876543210\tNouveau\tLuc\tHomme\tDelmas\t30000\tAgent\tMSPP');
  await expect(dialog.getByLabel('Nom, ligne 2', { exact: true })).toHaveValue('Nouveau');
  await dialog.getByRole('button', { name: 'Fermer', exact: true }).last().click();

  await expect(dialog).toHaveCount(0);
  await page.getByRole('link', { name: /Mes tâches/ }).click();
  await page.getByRole('link', { name: 'Rapports' }).click();
  await page.reload();
  await page.setViewportSize({ width: 768, height: 844 });
  const section = page.getByRole('region', { name: 'Rapports' });
  await section.getByText('1 ligne en erreur').click();
  await expect(section.getByText('Ligne 3 · Anne Pierre')).toBeVisible();
  await expect(section.getByText('Le NIF doit contenir 10 chiffres.')).toBeVisible();
  await section.getByRole('button', { name: 'Reprendre l’import' }).click();
  const report = page.getByRole('dialog', { name: 'Reprendre le rapport d’import' });
  await expect(report.getByLabel('NIF, ligne 2', { exact: true })).toHaveCount(0);
  await expect(report.getByLabel('Dossier', { exact: true })).toHaveValue('folder');
  await expect(report.getByLabel('Adresse (optionnelle), ligne 3', { exact: true })).toHaveValue('Jacmel');
  await report.getByLabel('NIF, ligne 3', { exact: true }).fill('1234567891');
  await report.getByRole('button', { name: 'Fermer', exact: true }).last().click();
  await section.getByRole('button', { name: 'Reprendre l’import' }).click();
  await report.getByRole('button', { name: 'Importer 1 contrat(s)' }).click();
  await expect(report.getByText('1 importée(s)', { exact: true })).toBeVisible();
  await report.getByRole('button', { name: 'Fermer', exact: true }).last().click();
  await section.getByRole('button', { name: 'Reprendre l’import' }).click();
  await expect(report.getByRole('button', { name: 'Importer 0 contrat(s)' })).toBeDisabled();
  await expect(report.getByText('1 importée(s)', { exact: true })).toBeVisible();
  await report.getByRole('button', { name: 'Fermer', exact: true }).last().click();
  await expect(report).toHaveCount(0);
  await page.getByRole('navigation').getByRole('link', { name: /\bContrats$/ }).click();
  await expect(page.getByRole('status', { name: 'Nombre de contrats' })).toHaveText('2');
  await expect(page.getByRole('checkbox', { name: 'Sélectionner Anne PIERRE' })).toBeVisible();
  await page.getByRole('button', { name: 'Importer', exact: true }).click();
  await expect(dialog.getByLabel('Nom, ligne 2', { exact: true })).toHaveValue('Nouveau');
});

test('synchronizes an offline report and its corrections between two browsers', async ({ page, browser }) => {
  type CloudRow = { report_id: string; revision: string; document: { draft: { editableRows: { address: string }[] } } };
  const cloud = new Map<string, CloudRow>();
  async function connect(client: Page) {
    await mockImportData(client);
    await client.route('**/rest/v1/private_import_reports?**', async route => {
      const request = route.request();
      const params = new URL(request.url()).searchParams;
      const id = params.get('report_id')?.slice(3);
      const revision = params.get('revision')?.slice(3);
      let body: unknown;
      if (request.method() === 'POST') {
        const row = request.postDataJSON() as CloudRow;
        expect(request.headers()['x-app-session']).toBe('fixture-only');
        cloud.set(row.report_id, row);
        body = { report_id: row.report_id };
      } else if (request.method() === 'PATCH' && id && cloud.get(id)?.revision === revision) {
        cloud.set(id, { ...cloud.get(id)!, ...request.postDataJSON() });
        body = { report_id: id };
      } else if (params.get('select') === 'revision,document') {
        body = cloud.get(id!);
      } else {
        body = [...cloud.values()].map(row => ({ report_id: row.report_id, revision: row.revision }));
      }
      await route.fulfill({ json: body });
    });
  }
  await connect(page);
  await page.goto('http://127.0.0.1:5179/app/contrats');
  await page.getByRole('button', { name: 'Importer', exact: true }).click();
  const modal = page.getByRole('dialog', { name: 'Importer depuis Excel' });
  await modal.getByPlaceholder('Collez les lignes copiées depuis Excel').fill(
    'NIF\tNom\tPrénom\tSexe\tSalaire\tPoste\tAffectation\n123\tPierre\tAnne\tFemme\t30000\tAgent\tMSPP');
  await page.context().setOffline(true);
  await modal.getByRole('button', { name: 'Enregistrer le rapport' }).click();
  await expect(modal.getByRole('button', { name: 'Rapport enregistré' })).toBeVisible();
  await expect(page.locator('.offline-notice')).toContainText('1 modification en attente');
  await expect(page.locator('.sidebar-mode')).not.toContainText('Données synchronisées');
  expect(cloud.size).toBe(0);
  await page.context().setOffline(false);
  await expect.poll(() => cloud.size).toBe(1);
  await expect(page.locator('.sidebar-mode')).toContainText('Données synchronisées');

  const second = await browser.newContext();
  try {
    const other = await second.newPage();
    await connect(other);
    await other.goto('http://127.0.0.1:5179/app/taches#rapports-heading');
    await other.getByRole('button', { name: 'Reprendre l’import' }).click();
    const resumed = other.getByRole('dialog', { name: 'Reprendre le rapport d’import' });
    const address = resumed.getByLabel('Adresse (optionnelle), ligne 2', { exact: true });
    await expect(resumed.getByLabel('NIF, ligne 2', { exact: true })).toHaveValue('123');
    await address.fill('Jacmel');
    await resumed.getByRole('button', { name: 'Fermer', exact: true }).last().click();
    await expect(resumed).toHaveCount(0);
    await expect.poll(() => [...cloud.values()][0].document.draft.editableRows[0].address).toBe('Jacmel');
    await page.goto('http://127.0.0.1:5179/app/taches#rapports-heading');
    await page.getByRole('button', { name: 'Reprendre l’import' }).click();
    await expect(page.getByLabel('Adresse (optionnelle), ligne 2', { exact: true })).toHaveValue('Jacmel');
    expect(cloud.size).toBe(1);
  } finally { await second.close(); }
});
