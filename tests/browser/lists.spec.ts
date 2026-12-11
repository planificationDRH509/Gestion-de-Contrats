import { expect, test, type Page } from '@playwright/test';
import { getFiscalYearForDate } from '../../src/lib/contractDateFilters';

async function signInManager(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem('contribution_auth', JSON.stringify({id:'list-ui-test',username:'admin',name:'Test',workspaceId:'workspace_default',role:'admin',taskSessionToken:'test-token-not-a-real-session'}));
    localStorage.setItem('contribution_last_activity', String(Date.now()));
    localStorage.setItem('contracts_view_all', 'true');
  });
}

function zipText(buffer: Buffer, path: string) {
  let offset = 0;
  while (buffer.readUInt32LE(offset) === 0x04034b50) {
    const size = buffer.readUInt32LE(offset + 18);
    const nameSize = buffer.readUInt16LE(offset + 26);
    const extraSize = buffer.readUInt16LE(offset + 28);
    const name = buffer.subarray(offset + 30, offset + 30 + nameSize).toString();
    const start = offset + 30 + nameSize + extraSize;
    if (name === path) return buffer.subarray(start, start + size).toString();
    offset = start + size;
  }
  throw new Error(`Missing ${path}`);
}

test('desktop list workspace and mobile consultation export the correct department and formation', async ({ page }) => {
  page.setDefaultTimeout(10000);
  const now = new Date().toISOString();
  const people = [
    { id: 'c1', firstName: 'Ana', lastName: 'Étienne', nif: '001234567', position: 'Infirmière de ligne', assignment: 'à la Direction générale', salaryNumber: 35000, durationMonths: 6 },
    { id: 'c2', firstName: 'Marie', lastName: 'Jean', nif: '002234567', position: 'Technicienne de laboratoire', assignment: 'Hôpital du Cap', salaryNumber: 30000, durationMonths: 6 },
    { id: 'c3', firstName: 'Louvens', lastName: 'Louis', nif: '003234567', position: 'Titre sans référence', assignment: 'Institution sans référence', salaryNumber: 25000, durationMonths: 6 }
  ];
  const contracts = [...people, { ...people[0], id: 'unassigned', nif: '004234567', lastName: 'Pierre', durationMonths: 9 }];
  const lists = [
    { id: 'list-main', workspaceId: 'workspace_default', durationMonths: 6, visaNumber: 'VISA-2026-042', sealedAt: null, version: 1, createdAt: now, members: people, history: [{at:now,actor:'Marie Jean',action:'create'}] },
    ...Array.from({length:7}, (_, index) => ({ id:`list-${index}`, workspaceId:'workspace_default',durationMonths: index % 2 ? 9 : 12,visaNumber:index % 2 ? `VISA-2026-0${30 + index}` : null,sealedAt:index % 2 ? now : null,version:1,createdAt:'2026-09-01',members:[{...people[index % 3],id:`other-${index}`,salaryNumber:25000}],history:[] }))
  ];
  const salary = [
    {id:'nurse',masculine:'Infirmier de ligne',feminine:'Infirmière de ligne',jobType:'Universitaire',aliases:[],category:'Soins',salaries:[35000],active:true,version:1,source:'',sourceRows:[],notes:''},
    {id:'tech',masculine:'Technicien de laboratoire',feminine:'Technicienne de laboratoire',jobType:'Technique',aliases:[],category:'Technique',salaries:[30000],active:true,version:1,source:'',sourceRows:[],notes:''}
  ];
  let mutations = 0;
  await signInManager(page);
  await page.route('**/*.supabase.co/**', async route => {
    const path = new URL(route.request().url()).pathname;
    let body: unknown = [];
    if (path.endsWith('/app_users')) body = {role:'admin'};
    if (path.endsWith('/read_contract_lists')) body = lists;
    if (path.endsWith('/read_salary_grid')) body = salary;
    if (path.endsWith('/autocompletion')) body = [
      {id:'i1',label:'Direction générale',department:'Ouest',order_index:0,address_keywords:'[]'},
      {id:'i2',label:'Hôpital du Cap',department:'Nord',order_index:1,address_keywords:'[]'}
    ];
    if (path.endsWith('/contrat')) {
      const ids = new URL(route.request().url()).searchParams.get('id_contrat');
      const included = ids?.startsWith('in.(') ? ids.slice(4, -1).split(',') : null;
      body = contracts.filter(person => !included || included.includes(person.id)).map(person => ({
        id_contrat: person.id, nif: person.nif, workspace_id: 'workspace_default', status: 'final',
        duree_contrat: person.durationMonths, annee_fiscale: getFiscalYearForDate(new Date(now)),
        salaire_en_chiffre: person.salaryNumber, titre: person.position, lieu_affectation: person.assignment,
        created_at: now, updated_at: now, deleted_at: null, contract_tags: [],
        identification: { nif: person.nif, prenom: person.firstName, nom: person.lastName, sexe: 'Femme', adresse: 'Port-au-Prince' }
      }));
    }
    if (/mutate_contract_list|save_contract_list/.test(path)) mutations++;
    await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(body),headers:{'content-range':`0-${Array.isArray(body) ? Math.max(0,body.length-1) : 0}/${Array.isArray(body) ? body.length : 1}`}});
  });
  await page.setViewportSize({width:1600,height:1000});
  await page.goto('http://127.0.0.1:5179/app/listes');
  await expect(page.getByRole('heading',{name:'LOT-3-ÉTIENNE-Ana'})).toBeVisible();
  await expect(page.getByRole('table').getByRole('row')).toHaveCount(4);
  async function expectListToFillAvailableHeight() {
    const gap = await page.locator('.lists-browser-items').evaluate(items => {
      const content = document.querySelector('.app-content')!;
      const styles = getComputedStyle(content);
      const bottom = content.getBoundingClientRect().bottom - parseFloat(styles.paddingBottom);
      return Math.abs(bottom - items.getBoundingClientRect().bottom);
    });
    expect(gap).toBeLessThanOrEqual(2);
  }
  await expectListToFillAvailableHeight();
  const search = page.getByRole('searchbox', { name: 'Rechercher un lot' });
  await search.fill('VISA-2026-042');
  await expect(page.locator('.lists-summary')).toHaveCount(1);
  await expectListToFillAvailableHeight();
  await search.fill('');
  await page.screenshot({path:'/tmp/contribution-listes-desktop.png',fullPage:true});
  await page.getByRole('button',{name:'Modifier le visa'}).click();
  await expect(page.getByRole('dialog').getByLabel('Numéro de visa')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button',{name:'Modifier le visa'})).toBeFocused();
  await page.getByLabel('Sélectionner Ana Étienne').check();
  await page.getByRole('button',{name:'Retirer',exact:true}).click();
  await expect(page.getByRole('dialog')).toContainText('1 contrat(s) seront conservés sans lot.');
  await page.keyboard.press('Escape');
  await page.getByRole('button',{name:'Annuler la sélection'}).click();
  await page.getByRole('button',{name:'Nouveau lot'}).click();
  await expect(page.getByRole('dialog').getByLabel('Durée commune')).toBeFocused();
  await page.screenshot({path:'/tmp/contribution-listes-creation.png'});
  await page.keyboard.press('Escape');
  await page.getByRole('button',{name:'Ajouter des contrats'}).click();
  await expect(page.getByRole('dialog')).toContainText('Aucun contrat disponible');
  await page.keyboard.press('Escape');
  await page.getByRole('button',{name:'Historique',exact:true}).click();
  await expect(page.getByText('Marie Jean',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Contrats 3'}).click();
  await page.setViewportSize({width:390,height:844});
  await expect(page.getByRole('heading',{name:'LOT-3-ÉTIENNE-Ana'})).toHaveCount(0);
  await expectListToFillAvailableHeight();
  await page.screenshot({path:'/tmp/contribution-listes-mobile.png',fullPage:true});
  await page.getByRole('button',{name:/LOT-3-ÉTIENNE-Ana/}).click();
  await expect(page.getByRole('button',{name:/Nouveau lot|Ajouter des contrats|Modifier le visa|Sceller le lot|Retirer|Changer de lot/})).toHaveCount(0);
  await expect(page.locator('.lists-detail input[type="checkbox"]')).toHaveCount(0);
  await expect(page.locator('.lists-detail a')).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({path:'/tmp/contribution-listes-detail-mobile.png',fullPage:true});
  const downloadEvent = page.waitForEvent('download');
  await page.getByRole('button',{name:'Exporter en Excel'}).click();
  const download = await downloadEvent;
  expect(download.suggestedFilename()).toBe('LOT-3-ÉTIENNE-Ana.xlsx');
  await download.saveAs('/tmp/contribution-listes-verification.xlsx');
  const stream = await download.createReadStream();
  const chunks: Buffer[] = []; for await (const chunk of stream!) chunks.push(chunk);
  const sheet = zipText(Buffer.concat(chunks),'xl/worksheets/sheet1.xml');
  const value = (ref: string) => sheet.match(new RegExp(`<c r="${ref}"[^>]*>(.*?)</c>`,'s'))?.[1];
  expect(value('H12')).toContain('Ouest'); expect(value('I12')).toContain('Universitaire');
  expect(value('H13')).toContain('Nord'); expect(value('I13')).toContain('Technique');
  expect(value('H14')).toContain('<t xml:space="preserve"></t>'); expect(value('I14')).toContain('<t xml:space="preserve"></t>');
  expect(mutations).toBe(0);
  await page.getByRole('button',{name:'Tous les lots',exact:true}).click();
  await expect(page.getByRole('button',{name:/LOT-3-ÉTIENNE-Ana/})).toBeVisible();
  for (const width of [390, 1600]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('http://127.0.0.1:5179/app/contrats');
    const rows = page.locator('.contracts-row');
    await expect(rows).toHaveCount(4);
    await page.getByRole('button', { name: /Filtres/ }).click();
    await page.getByRole('button', { name: 'Lots: Tous les lots' }).click();
    await page.getByRole('searchbox', { name: 'Rechercher dans Lots' }).fill('VISA-2026-042');
    await page.getByRole('checkbox', { name: /LOT-3-ÉTIENNE-Ana/ }).check();
    await expect(rows).toHaveCount(3);
    await expect(rows.filter({ hasText: 'Pierre' })).toHaveCount(0);
    await page.keyboard.press('Escape');
    await page.getByTitle('Retirer le filtre par lot').click();
    await expect(rows).toHaveCount(4);
  }
});

test('creates and completes a lot by pasting NIFs from a spreadsheet', async ({ page, context }) => {
  const origin = 'http://127.0.0.1:5179';
  const now = new Date();
  const fiscalYear = getFiscalYearForDate(now);
  const previousYear = getFiscalYearForDate(new Date(now.getFullYear() - 1, now.getMonth(), 1));
  const workspaceId = 'workspace_default';
  const people = [
    { id: 'ana', firstName: 'Ana', nif: '001-234-567-8' },
    { id: 'luc', firstName: 'Luc', nif: '0022345678' },
    { id: 'lea', firstName: 'Léa', nif: '003-234-567-8' },
    { id: 'marc', firstName: 'Marc', nif: '0042345678' },
    { id: 'david', firstName: 'David', nif: '0052345678', durationMonths: 9 },
    { id: 'paul', firstName: 'Paul', nif: '0062345678' },
    { id: 'ana-previous', firstName: 'Ana', nif: '001-234-567-8', fiscalYear: previousYear },
    { id: 'marc-previous', firstName: 'Marc', nif: '0042345678', fiscalYear: previousYear },
    { id: 'previous-only', firstName: 'Ray', nif: '0072345678', fiscalYear: previousYear }
  ].map(person => ({ durationMonths: 6, fiscalYear, lastName: 'Pierre', position: 'Agent', salaryNumber: 30000, ...person }));
  const otherLot = {
    id: 'other-lot', workspaceId, durationMonths: 6, createdAt: now.toISOString(),
    visaNumber: null, sealedAt: null, version: 1, history: [], members: people.filter(person => person.id === 'paul')
  };
  await signInManager(page);
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin });
  await page.route('**/*.supabase.co/**', async route => {
    const url = new URL(route.request().url());
    let body: unknown = [];
    if (url.pathname.endsWith('/app_users')) body = { role: 'admin' };
    if (url.pathname.endsWith('/read_contract_lists')) body = [otherLot];
    if (url.pathname.endsWith('/contrat') && url.searchParams.get('deleted_at') !== 'not.is.null') {
      body = people.map(person => ({
        id_contrat: person.id, workspace_id: workspaceId, nif: person.nif, status: 'saisie',
        duree_contrat: person.durationMonths, annee_fiscale: person.fiscalYear,
        titre: person.position, salaire_en_chiffre: person.salaryNumber, contract_tags: [],
        identification: { nif: person.nif, prenom: person.firstName, nom: person.lastName },
        created_at: now.toISOString(), updated_at: now.toISOString(), deleted_at: null
      }));
    }
    await route.fulfill({ json: body, headers: { 'content-range': `*/${Array.isArray(body) ? body.length : 1}` } });
  });
  await page.goto(origin + '/app/listes');
  await page.getByRole('button', { name: 'Nouveau lot' }).click();
  const dialog = page.getByRole('dialog');
  const source = dialog.getByRole('textbox', { name: 'Coller une colonne de NIF' });
  const paste = async (text: string) => {
    await page.evaluate(value => navigator.clipboard.writeText(value), text);
    await source.focus();
    await source.press('ControlOrMeta+a');
    await source.press('ControlOrMeta+v');
  };

  await dialog.getByLabel('Durée commune').selectOption('6');
  await paste('9999999999');
  const create = dialog.getByRole('button', { name: 'Créer le lot' });
  await expect(create).toBeEnabled();
  await paste('NIF\r\n0012345678\r\n002-234-567-8\r\n001-234-567-8\r\n\r\n9999999999\r\n0052345678\r\n0062345678\r\n0072345678');
  await expect(create).toBeEnabled();
  const unavailable = dialog.locator('summary').filter({ hasText: 'NIF à mettre en attente' });
  await expect(unavailable).toHaveText('NIF à mettre en attente (4)');
  await unavailable.click();
  for (const nif of ['9999999999', '0052345678', '0062345678', '0072345678']) {
    await expect(dialog.locator('details[open]')).toContainText(nif);
  }
  // Exercise the locally persisted assignment with the catalog already loaded.
  await context.setOffline(true);
  await create.click();
  const members = page.getByRole('region', { name: 'Lot sélectionné' }).getByRole('table');
  await expect(members.getByRole('link')).toHaveText(['PIERRE Ana', 'PIERRE Luc']);
  await expect(members.getByRole('link', { name: 'PIERRE Ana' })).toHaveAttribute('href', '/app/contrats/ana');

  await page.getByRole('button', { name: 'Ajouter des contrats' }).click();
  await dialog.getByRole('checkbox', { name: /Léa/ }).check();
  await dialog.getByRole('searchbox').fill('Léa');
  await paste('004-234-567-8\n0042345678\n0072345678\n0082345678');
  await expect(unavailable).toHaveText('NIF à mettre en attente (1)');
  await unavailable.click();
  await expect(dialog.locator('details[open]')).toContainText('0082345678');
  await dialog.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(members.getByRole('link')).toHaveText(['PIERRE Ana', 'PIERRE Léa', 'PIERRE Luc', 'PIERRE Marc']);
  await expect(members.getByRole('link', { name: 'PIERRE Marc' })).toHaveAttribute('href', '/app/contrats/marc');
  await expect(page.getByRole('button', { name: /LOT-1-PIERRE-Paul/ })).toBeVisible();
});

test('proposes newly synchronized contracts and keeps deferred decisions in the chosen lot', async ({ page, context }) => {
  const workspaceId = 'workspace_default';
  const now = new Date();
  const year = getFiscalYearForDate(now);
  const nif = '0012345678', second = '0022345678';
  const lots = ['VISA-A', 'VISA-B'].map((visaNumber, i) => ({
    id: 'waiting-' + i, workspaceId, durationMonths: 6, createdAt: now.toISOString(),
    visaNumber, sealedAt: null, version: 1, history: [], members: [], pendingNifs: i ? [nif] : [nif, second],
  }));
  let arrived = false;
  const contract = (id: string, value: string, firstName: string, duration: number, fiscalYear: string) => ({
    id_contrat: id, workspace_id: workspaceId, nif: value, status: 'saisie', duree_contrat: duration,
    annee_fiscale: fiscalYear, titre: 'Agent', salaire_en_chiffre: 30000, contract_tags: [],
    identification: { nif: value, prenom: firstName, nom: 'Pierre' },
    created_at: now.toISOString(), updated_at: now.toISOString(), deleted_at: null
  });
  await signInManager(page);
  await page.route('**/*.supabase.co/**', async route => {
    const url = new URL(route.request().url());
    let body: unknown = [];
    if (url.pathname.endsWith('/app_users')) body = { role: 'admin' };
    if (url.pathname.endsWith('/get_offline_workspace_revision')) body = arrived ? 'second' : 'first';
    if (url.pathname.endsWith('/read_contract_lists')) body = lots;
    if (url.pathname.endsWith('/contrat') && url.searchParams.get('deleted_at') !== 'not.is.null') {
      body = [contract('old', nif, 'Ana', 6, '2019-2020'), contract('short', second, 'Luc', 3, year),
        ...(arrived ? [contract('ana', nif, 'Ana', 6, year), contract('luc', second, 'Luc', 6, year)] : [])];
    }
    await route.fulfill({ json: body, headers: { 'content-range': `*/${Array.isArray(body) ? body.length : 1}` } });
  });
  await page.goto('http://127.0.0.1:5179/app/listes?liste=waiting-0');
  const waits = page.locator('details.lists-wait-panel');
  await waits.locator('summary').click();
  await expect(waits.getByText(nif)).toBeVisible();
  const prompt = page.getByRole('complementary', { name:'Contrats disponibles pour les lots' });
  await expect(prompt).toHaveCount(0);
  arrived = true;
  await expect(async () => {
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await expect(prompt).toBeVisible({ timeout:1200 });
  }).toPass({ timeout:15000 });
  await expect(prompt.getByRole('button', {name:'Ajouter au lot'})).toHaveCount(3);
  await context.setOffline(true);
  await prompt.getByRole('button', {name:'Fermer les propositions'}).click();
  const row = (value: string) => waits.getByRole('listitem').filter({ hasText:value });
  await row(nif).getByRole('button', {name:'Ajouter au lot'}).click();
  await expect(page.getByRole('table').getByRole('link', {name:'PIERRE Ana'})).toHaveAttribute('href','/app/contrats/ana');
  await row(second).getByRole('button', {name:'Retirer le NIF de l’attente'}).click();
  await expect(waits).toHaveCount(0);
  await page.getByRole('button', {name:/VISA-B/}).click();
  await waits.locator('summary').click();
  await expect(row(nif)).toBeVisible();
  await expect(row(nif).getByRole('button', {name:'Ajouter au lot'})).toHaveCount(0);
});
