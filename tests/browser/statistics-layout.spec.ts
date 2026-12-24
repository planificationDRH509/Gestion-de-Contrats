import { expect, test } from '@playwright/test';
import { getFiscalYearForDate } from '../../src/lib/contractDateFilters';

test('statistics keeps labels and integer axes readable on desktop and mobile', async ({ page }) => {
  const year = getFiscalYearForDate(new Date());
  const rows = Array.from({ length: 8 }, (_, index) => ({
    id_contrat: `stats-${index}`, nif: `stats-${index}`, workspace_id: 'workspace_default',
    created_by: 'stats-user', status: 'saisie', duree_contrat: index + 1,
    annee_fiscale: year, salaire_en_chiffre: 25000,
    titre: `Responsable administratif des services régionaux ${index}`,
    lieu_affectation: `Direction départementale de la planification ${index}`,
    created_at: new Date().toISOString(), updated_at: new Date().toISOString(), deleted_at: null,
    identification: { nif: `stats-${index}`, prenom: 'Marie', nom: 'Jean', sexe: 'Femme' },
  }));
  await page.addInitScript(() => {
    localStorage.setItem('contribution_auth', JSON.stringify({ id: 'stats-user', username: 'admin', name: 'Test', workspaceId: 'workspace_default', role: 'admin', taskSessionToken: 'test-token' }));
    localStorage.setItem('contribution_last_activity', String(Date.now()));
  });
  await page.route('**/*.supabase.co/**', async route => {
    const path = new URL(route.request().url()).pathname;
    const body = path.endsWith('/app_users') ? { role: 'admin' } : path.endsWith('/contrat') ? rows : [];
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body), headers: { 'content-range': `0-7/8` } });
  });
  await page.goto('http://127.0.0.1:5179/app/statistiques');
  await expect(page.getByRole('heading', { name: 'Top 8 Postes' })).toBeVisible();
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 1000 });
    const chart = page.locator('.premium-card').filter({ has: page.getByRole('heading', { name: 'Top 8 Postes' }) });
    await chart.scrollIntoViewIfNeeded();
    await expect(chart.locator('text > title')).toHaveCount(8);
    const ticks = await chart.locator('.recharts-cartesian-axis-tick-value').allTextContents();
    expect(ticks.length).toBeGreaterThan(1);
    expect(ticks.every(tick => /^\d+$/.test(tick))).toBeTruthy();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBeTruthy();
    await chart.screenshot({ path: `/tmp/statistics-layout-${width}.png` });
  }
});

test('statistics uses the same filtered contracts for the summary, daily activity and locations', async ({ browser }) => {
  const page = await browser.newPage({ timezoneId: 'UTC', reducedMotion: 'reduce', viewport: { width: 1440, height: 960 } });
  await page.clock.setFixedTime(new Date('2026-12-12T03:00:00Z'));
  const rows = Array.from({ length: 13 }, (_, i) => {
    const date = i < 10 ? '2026-12-12T02:00:00Z' : '2026-12-09T10:00:00Z';
    const nif = 'stats-' + i;
    return {
      id_contrat: nif, nif, workspace_id: 'workspace_default', created_by: 'agent-' + (i % 10),
      status: [4, 5, 6, 12].includes(i) ? 'liste' : i < 4 ? 'imprime' : i < 10 ? 'impression_partiel' : 'signe',
      duree_contrat: 6, annee_fiscale: i === 12 ? '2025-2026' : '2026-2027', salaire_en_chiffre: 25000,
      titre: 'Analyste', lieu_affectation: i < 10 ? 'Direction A' : i === 12 ? 'Direction C' : 'Direction B',
      created_at: date, updated_at: date, deleted_at: null,
      identification: { nif, prenom: 'Marie', nom: 'Jean', sexe: i < 6 ? 'Femme' : 'Homme' }
    };
  });
  const institutions = [
    { id: 'a', label: 'Direction A', department: 'Ouest', commune: 'Delmas' },
    { id: 'b', label: 'Direction B', department: 'Nord', commune: 'Cap-Haïtien' }
  ];
  const lots = [[4, 5], [6], [12]].map((indices, index) => ({
    id: 'lot-' + index, workspaceId: 'workspace_default', durationMonths: 6,
    sealedAt: index ? '2026-12-11T15:00:00Z' : null, pendingNifs: index ? [] : ['1234567890'],
    members: indices.map(i => ({ id: rows[i].id_contrat, nif: rows[i].nif }))
  }));
  await page.addInitScript(() => {
    localStorage.setItem('contribution_auth', JSON.stringify({ id: 'agent-0', username: 'admin', name: 'Test', workspaceId: 'workspace_default', role: 'admin', taskSessionToken: 'test-token' }));
    localStorage.setItem('contribution_last_activity', String(Date.now()));
  });
  await page.route('**/*.supabase.co/**', async route => {
    const url = new URL(route.request().url());
    const body = url.pathname.endsWith('/app_users') && url.searchParams.has('id') ? { role: 'admin' }
      : url.pathname.endsWith('/read_contract_lists') ? lots
      : url.pathname.endsWith('/contrat') && url.searchParams.get('deleted_at') !== 'not.is.null' ? rows
      : url.pathname.endsWith('/autocompletion') && url.searchParams.get('type') === 'eq.institution' ? institutions : [];
    const n = Array.isArray(body) ? body.length : 1;
    await route.fulfill({ json: body, headers: { 'content-range': n ? `0-${n - 1}/${n}` : '*/0' } });
  });
  await page.goto('http://127.0.0.1:5179/app/statistiques');
  const summary = page.locator('.statistics-summary');
  const metric = (label: string) => summary.locator('.premium-card').filter({ hasText: label }).locator('.result-count').first();
  const locations = page.getByRole('region', { name: 'Départements et communes' });
  await expect(metric('Total Contrats')).toHaveText('12');
  const totalCard = summary.locator('.premium-card').filter({ hasText: 'Total Contrats' });
  await expect(totalCard).toContainText('3 déjà en lot · 2 lots');
  await expect(totalCard).not.toContainText('validés & signés');
  await expect(metric('Affectations')).toHaveText('2');
  await expect(metric('Collaborateurs')).toHaveText('10');
  await expect(metric('En attente de signature')).toHaveText('7');
  await expect(summary.getByTitle('1 800 000 HTG')).toBeVisible();
  await expect(locations.locator('h4')).toHaveText(['Ouest10', 'Nord2']);
  await expect(locations.locator('dt')).toHaveText(['Delmas', 'Cap-Haïtien']);
  await expect(page.locator('.premium-card').filter({ hasText: 'Saisies par Employé' }).locator('text > title')).toHaveCount(8);
  await expect(page.getByText('Plus grand nombre de saisies')).toBeVisible();
  await expect(page.getByText(/Mixité Générale|Fins calculs|Collaborateur Vedette/)).toHaveCount(0);
  await page.locator('.fiscal-year-control select').selectOption('2025-2026');
  await expect(totalCard).toContainText('1 déjà en lot · 1 lot');
  await page.locator('.fiscal-year-control select').selectOption('2026-2027');
  await page.getByRole('button', { name: "Aujourd'hui" }).click();
  await expect(metric('Total Contrats')).toHaveText('10');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('combobox', { name: 'Période' }).selectOption('custom');
  await expect(page.locator('.statistics-advanced-panel')).toHaveCount(0);
  await expect(page.getByLabel('Date de début')).toHaveValue('2026-12-11');
  await expect(page.getByLabel('Date de fin')).toHaveValue('2026-12-11');
  await expect(metric('Total Contrats')).toHaveText('10');
  await expect(metric('Affectations')).toHaveText('1');
  await expect(summary.getByTitle('1 500 000 HTG')).toBeVisible();
  await expect(locations.locator('h4')).toHaveText(['Ouest10']);
  const ratio = await summary.locator('.parity-progress-bar').evaluate(el =>
    Array.from(el.children, child => Math.round(100 * child.getBoundingClientRect().width / el.getBoundingClientRect().width)));
  expect(ratio).toEqual([40, 60]);
  await page.getByLabel('Date de début').fill('2026-12-09');
  await expect(metric('Total Contrats')).toHaveText('12');
  await page.locator('.statistics-advanced-toggle').click();
  await page.locator('.statistics-advanced-panel select').selectOption('signe');
  await expect(metric('Total Contrats')).toHaveText('2');
  await expect(totalCard).toContainText('0 déjà en lot · 0 lot');
  await expect(metric('Collaborateurs')).toHaveText('2');
  await expect(metric('En attente de signature')).toHaveText('0');
  await expect(locations.locator('h4')).toHaveText(['Nord2']);
  await expect(page.locator('.statistics-custom-range input')).toHaveCount(2);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
  await page.close();
});
