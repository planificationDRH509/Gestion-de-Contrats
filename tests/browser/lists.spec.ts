import { expect, test, type Locator, type Page } from '@playwright/test';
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

test('mobile lot consultation and desktop export with department and formation', async ({ page }) => {
  page.setDefaultTimeout(10000);
  const now = new Date().toISOString();
  const people = [
    { id: 'c1', firstName: 'Ana', lastName: 'Étienne', nif: '001234567', position: 'Infirmière de ligne', assignment: 'à la Direction générale', salaryNumber: 35000, durationMonths: 6 },
    { id: 'c2', firstName: 'Marie', lastName: 'Jean', nif: '002234567', position: 'Technicienne de laboratoire', assignment: 'Hôpital du Cap', salaryNumber: 30000, durationMonths: 6 },
    { id: 'c3', firstName: 'Louvens', lastName: 'Louis', nif: '003234567', position: 'Titre sans référence', assignment: 'Institution sans référence', salaryNumber: 25000, durationMonths: 6 }
  ];
  const contracts = [...people, { ...people[0], id: 'unassigned', nif: '004234567', lastName: 'Pierre', durationMonths: 9 }];
  const names = ['Bernard Luc', 'Charles Léa', 'Dorvil Nadia', 'François Jean', 'Joseph Carine', 'Laurent Samuel',
    'Michel Rose', 'Noël Pierre', 'Paul André', 'Richard Anne', 'Simon Marc', 'Thomas Alice',
    'Toussaint Claire', 'Valcin Daniel', 'Vincent Jules', 'Zéphyr Emma',
    'Gabriel Paul', 'Henry Yves', 'Jacques Sarah', 'Louis Maria', 'Martin Yves', 'Petit Anne',
    'Renaud Jean', 'Saintil Pierre', 'Valentin Marie', 'Vernet Luc', 'Wolff Guy'];
  const lists = [
    { id: 'list-main', workspaceId: 'workspace_default', durationMonths: 6, visaNumber: 'VISA-2026-042', sealedAt: null, version: 1, createdAt: now, members: people, history: [{at:now,actor:'Marie Jean',action:'create'}] },
    ...names.slice(0, 12).map((_, index) => {
      const durationMonths = [12, 9, 6][index % 3];
      return {
        id: `other-list-${String(index).padStart(2, "0")}`, workspaceId: 'workspace_default', durationMonths,
        visaNumber: `VISA-2026-0${41 - index}`, sealedAt: index % 3 ? now : null, version: 1,
        createdAt: now, history: [],
        members: names.slice(index, index + (index === 3 ? 24 : 4 + index % 5)).map((name, n) => {
          const [lastName, firstName] = name.split(' ');
          return { ...people[n % 2], id: `other-${index}-${n}`, firstName, lastName, durationMonths,
            nif: String(101234567 + index * 100 + n) };
        })
      };
    })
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
      const area = content.getBoundingClientRect();
      const list = items.getBoundingClientRect();
      return Math.max(Math.abs(area.top - list.top), Math.abs(area.bottom - list.bottom));
    });
    expect(gap).toBeLessThanOrEqual(2);
  }
  await expectListToFillAvailableHeight();
  const search = page.getByRole('searchbox', { name: 'Rechercher un lot' });
  await search.fill('VISA-2026-042');
  await expect(page.locator('.lists-summary')).toHaveCount(1);
  await expectListToFillAvailableHeight();
  await search.fill('');
  await expect(page.locator('.lists-summary')).toHaveCount(lists.length);
  await page.locator('.lists-page-heading [data-frame]').waitFor({state:'detached'});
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
  await page.locator('.lists-summary').last().scrollIntoViewIfNeeded();
  await expect(page.locator('.lists-summary').last()).toBeInViewport({ratio: 1});
  await expect(page.locator('.lists-page-heading')).not.toBeInViewport();
  await page.getByRole('button', {name: /LOT-24-FRANÇOIS-Jean/}).click();
  await expect(page.getByRole('table').getByRole('row')).toHaveCount(25);
  await expect(page.locator('.lists-summary.is-selected')).toBeInViewport();
  await expect(page.locator('.lists-browser-controls')).not.toBeInViewport();
  await page.screenshot({path:'/tmp/contribution-listes-hauteur.png', animations:'disabled'});
  for (const width of [1280, 1024, 768]) {
    await page.setViewportSize({width, height: 800});
    await expectListToFillAvailableHeight();
    const table = page.locator('.lists-table-scroll');
    expect(await table.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
    const workspace = page.locator('.lists-workspace');
    await workspace.evaluate(node => node.scrollTop = 0);
    if (width === 1280) {
      await page.screenshot({path:'/tmp/contribution-listes-portable.png', fullPage:true});
      await expect(table.locator('tbody tr').nth(9)).toBeInViewport({ratio: 1});
    }
    await table.locator('tbody tr').last().scrollIntoViewIfNeeded();
    await expect(page.locator('.lists-detail-heading')).not.toBeInViewport();
    await expect(table.locator('tbody tr').last()).toBeInViewport({ratio: 1});
    await expect(table.locator('thead th').first()).toBeInViewport();
    if (width === 1280) {
      const namesInView = await table.evaluate(node => {
        const headerBottom = node.querySelector('thead')!.getBoundingClientRect().bottom;
        return Array.from(node.querySelectorAll('tbody tr')).filter(row => {
          const { top, bottom } = row.getBoundingClientRect();
          return top >= headerBottom && bottom <= window.innerHeight;
        }).length;
      });
      expect(namesInView).toBeGreaterThanOrEqual(15);
    }
    await page.screenshot({path:`/tmp/contribution-listes-${width}.png`, fullPage:true});
    const checkbox = table.locator('tbody tr').last().getByRole('checkbox');
    await checkbox.check();
    await expect(checkbox).toBeInViewport();
    await expect(page.getByRole('button', {name:'Changer de lot'})).toBeInViewport();
    await expect(table.locator('thead th').first()).toBeInViewport();
    await page.getByRole('button', {name:'Annuler la sélection'}).click();
  }
  await page.setViewportSize({width:1600,height:1000});
  await page.goBack();
  await page.locator('.lists-browser-items').evaluate(node => node.scrollTop = 0);
  await page.setViewportSize({width:390,height:844});
  await expect(page.getByRole('heading',{name:'LOT-3-ÉTIENNE-Ana'})).toHaveCount(0);
  await expectListToFillAvailableHeight();
  await page.getByRole('button', { name: 'Filtres', exact: true }).click();
  await expect(page.getByRole('dialog').getByLabel('Durée des lots')).toBeVisible();
  await page.screenshot({path:'/tmp/contribution-listes-filtres.png'});
  await page.getByRole('button', { name: 'Fermer' }).click();
  await page.locator('.lists-page-heading [data-frame]').waitFor({state:'detached'});
  await page.screenshot({path:'/tmp/contribution-listes-mobile.png',fullPage:true});
  await page.getByRole('button',{name:/LOT-3-ÉTIENNE-Ana/}).click();
  await expect(page.getByRole('button',{name:/Nouveau lot|Ajouter des contrats|Modifier le visa|Sceller le lot|Retirer|Changer de lot/})).toHaveCount(0);
  await expect(page.locator('.lists-detail input[type="checkbox"]')).toHaveCount(0);
  await expect(page.locator('.lists-detail a')).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({path:'/tmp/contribution-listes-detail-mobile.png',fullPage:true});
  await expect(page.getByRole('button',{name:'Exporter en Excel'})).toHaveCount(0);
  await page.setViewportSize({width:1280,height:900});
  const downloadEvent = page.waitForEvent('download');
  await page.getByRole('button',{name:'Exporter en Excel'}).click();
  const download = await downloadEvent;
  expect(download.suggestedFilename()).toBe('LOT-3-ÉTIENNE-Ana.xlsx');
  await download.saveAs('/tmp/contribution-listes-verification.xlsx');
  const stream = await download.createReadStream();
  const chunks: Buffer[] = []; for await (const chunk of stream!) chunks.push(chunk);
  const sheet = zipText(Buffer.concat(chunks),'xl/worksheets/sheet1.xml');
  const value = (ref: string) => sheet.match(new RegExp(`<c r="${ref}"[^>]*?(?:/>|>(.*?)</c>)`,'s'))?.[1] ?? '';
  expect(value('H10')).toContain('Ouest'); expect(value('I10')).toContain('Universitaire');
  expect(value('H11')).toContain('Nord'); expect(value('I11')).toContain('Technique');
  expect(value('H12')).toBe(''); expect(value('I12')).toContain('Technique');
  expect(value('J10')).toContain('Nouveau'); expect(value('K12')).toContain('Doc. En Annexe');
  expect(value('L10')).toContain('Avril'); expect(value('M10')).toContain('30 Septembre');
  expect(value('N13')).toBe('<f>SUM(N10:N12)</f><v>90000</v>');
  expect(value('B16')).toContain('Dr. Bertrand SINAL'); expect(value('G16')).toContain('Visa du Controleur Financier');
  expect(value('B17')).toContain('Ministre');
  expect(mutations).toBe(0);
  await page.setViewportSize({width:390,height:844});
  await page.getByRole('button',{name:'Tous les lots',exact:true}).click();
  await expect(page.getByRole('button',{name:/LOT-3-ÉTIENNE-Ana/})).toBeVisible();
  const lastLot = page.locator('.lists-summary').last();
  await lastLot.click();
  await page.getByRole('button', {name:'Tous les lots', exact:true}).click();
  await expect(lastLot).toBeInViewport({ratio: 1});
  for (const width of [390, 1600]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('http://127.0.0.1:5179/app/contrats');
    const rows = page.locator('.contracts-row');
    await expect(rows).toHaveCount(4);
    const filters = page.locator('[aria-controls="contract-advanced-filters"]');
    await expect(filters).toHaveAttribute('aria-expanded', String(width === 1600));
    if (width === 390) await filters.click();
    await page.locator('#contract-advanced-filters').getByRole('button', { name: 'Lots', exact: true }).click();
    await page.getByRole('searchbox', { name: 'Rechercher dans Lots' }).fill('VISA-2026-042');
    await page.getByRole('checkbox', { name: /LOT-3-ÉTIENNE-Ana/ }).check();
    await expect(rows).toHaveCount(3);
    await expect(rows.filter({ hasText: 'Pierre' })).toHaveCount(0);
    await page.keyboard.press('Escape');
    await filters.click();
    await page.getByTitle('Retirer le filtre par lot').click();
    await expect(rows).toHaveCount(4);
    await filters.click();

    await page.goto('http://127.0.0.1:5179/app/listes?liste=list-main');
    const viewContracts = page.getByRole('button', { name: 'Voir les contrats', exact: true });
    await expect(viewContracts).toBeInViewport({ ratio: 1 });
    await viewContracts.click();
    await expect(page.getByTitle('Retirer le filtre par lot')).toContainText('VISA-2026-042');
    await expect(rows).toHaveCount(3);
    await expect(rows.filter({ hasText: 'Pierre' })).toHaveCount(0);
    await page.goBack();
    await expect(page.getByRole('heading', { name: 'LOT-3-ÉTIENNE-Ana' })).toBeVisible();
  }
});

async function dragByTouch(page: Page, handle: Locator, destination: Locator) {
  await expect(handle).toHaveCSS('touch-action', 'none');
  await page.evaluate(() => document.fonts.ready);
  await handle.scrollIntoViewIfNeeded();
  const touch = await page.context().newCDPSession(page);
  const source = (await handle.boundingBox())!;
  const target = (await destination.boundingBox())!;
  const x = source.x + source.width / 2;
  await touch.send('Input.dispatchTouchEvent', {type:'touchStart', touchPoints:[{x, y:source.y + 10}]});
  await touch.send('Input.dispatchTouchEvent', {type:'touchMove', touchPoints:[{x, y:target.y + 30}]});
  await touch.send('Input.dispatchTouchEvent', {type:'touchEnd', touchPoints:[]});
  await touch.detach();
}

test('syncs magnets between devices and keeps the group and individual contract views separate', async ({page, browser}) => {
  await signInManager(page);
  const now = new Date().toISOString();
  const lists = ['A', 'B', 'C', 'D'].map((id, index) => {
    const durationMonths = index + 6;
    return {
      id, workspaceId: 'workspace_default', durationMonths, visaNumber: 'Visa ' + id,
      sealedAt: id === 'B' ? now : null, version: 1, createdAt: now, history: [],
      members: [{id: 'contract-' + id, firstName: 'Anne', lastName: ['Charles', 'Pierre', 'Jean', 'Joseph'][index],
        nif: String(100000000 + index), position: 'Technicienne', salaryNumber: 35000, durationMonths}]
    };
  });
  const mutations: string[] = [];
  let stored: { revision: string; fiscal_year: string; document: { magnets: { ids: string[]; name: string }[] } } | undefined;
  const connect = (device: Page) => device.route('**/*.supabase.co/**', route => {
    const { pathname, searchParams } = new URL(route.request().url());
    if (pathname.endsWith('/private_lot_magnets')) {
      const request = route.request();
      if (request.method() === 'POST') {
        if (stored) return route.fulfill({status:409, json:{code:'23505'}});
        stored = request.postDataJSON();
      } else if (request.method() === 'PATCH') {
        if (!stored || searchParams.get('revision') !== 'eq.' + stored.revision) return route.fulfill({json:[]});
        stored = {...stored, ...request.postDataJSON()};
      }
      return route.fulfill({json:stored ? [stored] : []});
    }
    if (/mutate_contract_list|save_contract_list/.test(pathname)) mutations.push(pathname);
    if (pathname.endsWith('/contrat')) {
      const ids = searchParams.get('id_contrat')?.slice(4, -1).split(',');
      const json = lists.flatMap(list => list.members).filter(m => !ids || ids.includes(m.id)).map(m => ({
        id_contrat: m.id, workspace_id: 'workspace_default', nif: m.nif, status: 'final',
        duree_contrat: m.durationMonths, annee_fiscale: getFiscalYearForDate(new Date(now)),
        titre: m.position, salaire_en_chiffre: m.salaryNumber, created_at: now, updated_at: now, contract_tags: [],
        identification: { nif: m.nif, prenom: m.firstName, nom: m.lastName, sexe: 'Femme' }
      }));
      return route.fulfill({json, headers: {'content-range': `0-${json.length - 1}/${json.length}`}});
    }
    const json = pathname.endsWith('/read_contract_lists') ? lists : pathname.endsWith('/app_users') ? {role:'admin'} : [];
    return route.fulfill({json});
  });
  await connect(page);
  await page.setViewportSize({width: 1440, height: 950});
  await page.goto('http://127.0.0.1:5179/app/listes');
  const controls = (id: string) => page.locator(`[data-lot-id="${id}"] + .lot-magnet-controls`);
  const order = page.locator('.lists-summary-reference');
  const tabs = page.locator('.lot-magnet-tab');
  await controls('A').getByRole('button').click();
  await tabs.click();
  await page.getByLabel('Nom de l’aimant').fill('Renouvellements Ouest');
  await page.getByLabel('Nom de l’aimant').press('Enter');
  await controls('C').getByRole('button').click();
  await controls('B').getByRole('button').click();
  await expect(order).toHaveText(['Visa A', 'Visa C', 'Visa B', 'Visa D']);
  await expect(page.locator('.lists-summary.is-selected')).toContainText('Visa A');
  await expect.poll(() => stored?.document.magnets[0].ids).toEqual(['A', 'C', 'B']);
  const phone = await browser.newPage({viewport:{width:390,height:844}, hasTouch:true});
  try {
    await signInManager(phone);
    await connect(phone);
    await phone.goto('http://127.0.0.1:5179/app/listes');
    const all = phone.getByRole('button', {name: /Voir tous les contrats de l’aimant Renouvellements Ouest/});
    await expect(all).toContainText('3');
    await phone.getByRole('searchbox', {name:'Rechercher un lot'}).fill('Visa B');
    await expect(phone.locator('.lists-summary-reference')).toHaveText(['Visa B']);
    await all.tap();
    await expect(phone.getByTitle('Retirer le filtre par lot')).toContainText('3 lots');
    await expect(phone.locator('.contracts-row')).toHaveCount(3);
    await expect(phone.locator('.contracts-row').filter({hasText:/Joseph/i})).toHaveCount(0);
  } finally { await phone.close(); }
  await page.reload();
  await expect(tabs).toHaveText('Renouvellements Ouest');
  await page.getByRole('button', {name: /Visa B/}).click();
  await expect(page.getByRole('button', {name:'Rouvrir le lot'})).toBeVisible();
  await expect(page.locator('.lists-detail tbody tr')).toHaveCount(1);
  await expect(page.locator('.lists-view-contracts span')).toHaveText('1');
  await page.locator('.lists-view-contracts').click();
  await expect(page.getByTitle('Retirer le filtre par lot')).toContainText('Visa B');
  await expect(page.locator('.contracts-row')).toHaveCount(1);
  await expect(page.locator('.contracts-row')).toContainText(/Pierre/i);
  await page.goBack();
  await page.locator('.lot-magnet-heading .lists-grip').dragTo(page.locator('[data-lot-id="D"]'));
  await expect(order).toHaveText(['Visa D', 'Visa A', 'Visa C', 'Visa B']);
  await expect(page.locator('.lists-summary.is-selected')).toContainText('Visa B');
  await page.getByRole('searchbox', {name:'Rechercher un lot'}).fill('ouest');
  await expect(order).toHaveText(['Visa A', 'Visa C', 'Visa B']);
  await page.getByRole('button', {name:'Effacer la recherche'}).click();
  await controls('D').getByRole('combobox').selectOption('new');
  await expect(tabs).toHaveCount(2);
  await controls('C').getByRole('button').click();
  await expect(page.locator('.lot-single .lists-summary-reference')).toHaveText('Visa C');
  await controls('C').getByRole('combobox').selectOption({label: 'Aimant 2'});
  await expect(page.locator('.lot-magnet').first().locator('.lists-summary-reference')).toHaveText(['Visa D', 'Visa C']);
  await page.getByRole('button', {name: /Voir tous les contrats de l’aimant Renouvellements Ouest/}).click();
  await expect(page.locator('.contracts-row')).toHaveCount(2);
  await expect(page.locator('.contracts-row').filter({hasText:/Joseph|Jean/i})).toHaveCount(0);
  await page.goBack();
  await page.setViewportSize({width: 390, height: 900});
  await page.getByRole('button', {name:'Tous les lots', exact:true}).click();
  await expect(page.locator('.lists-grip,.lot-magnet-controls')).toHaveCount(0);
  await page.getByRole('button', {name: /Visa A/}).click();
  await expect(page.locator('.lists-view-contracts span')).toHaveText('1');
  await page.locator('.lists-view-contracts').click();
  await expect(page.getByTitle('Retirer le filtre par lot')).toContainText('Visa A');
  await expect(page.locator('.contracts-row')).toHaveCount(1);
  await expect(page.locator('.contracts-row')).toContainText(/Charles/i);
  await page.goBack();
  await page.getByRole('button', {name:'Tous les lots', exact:true}).click();
  await page.setViewportSize({width:1200,height:900});
  await controls('A').getByRole('button').click();
  await controls('B').getByRole('button').click();
  await expect(tabs).toHaveCount(1);
  await page.reload();
  await expect(page.locator('.lot-magnet .lists-summary-reference')).toHaveText(['Visa D', 'Visa C']);
  await expect(page.locator('.lot-single .lists-summary-reference')).toHaveText(['Visa B', 'Visa A']);
  const handle = page.locator('.lot-magnet-heading .lists-grip');
  await dragByTouch(page, handle, page.locator('[data-lot-id="B"]'));
  await expect(order).toHaveText(['Visa B', 'Visa D', 'Visa C', 'Visa A']);
  await handle.press('Alt+ArrowUp');
  await expect(order).toHaveText(['Visa D', 'Visa C', 'Visa B', 'Visa A']);
  await expect.poll(() => stored?.document.magnets.map(magnet => magnet.ids)).toEqual([['D','C']]);
  await page.context().setOffline(true);
  await tabs.click();
  await page.getByLabel('Nom de l’aimant').fill('Nord');
  await page.getByLabel('Nom de l’aimant').press('Enter');
  await expect(tabs).toHaveText('Nord');
  expect(stored?.document.magnets[0].name).not.toBe('Nord');
  await page.context().setOffline(false);
  await expect.poll(() => stored?.document.magnets[0].name).toBe('Nord');
  expect(mutations).toEqual([]);
});

test('reorders lots while keeping the open lot and the filtered-out positions', async ({page}) => {
  await signInManager(page);
  const now = new Date().toISOString();
  const lists = ['A', 'B', 'C', 'D'].map(id => ({
    id, workspaceId: 'workspace_default', durationMonths: 6, visaNumber: 'Visa ' + id,
    sealedAt: id === 'B' ? now : null, version: 1, createdAt: now, members: [], history: []
  }));
  await page.route('**/*.supabase.co/**', route => {
    const path = new URL(route.request().url()).pathname;
    const json = path.endsWith('/read_contract_lists') ? lists : path.endsWith('/app_users') ? {role:'admin'} : [];
    return route.fulfill({json});
  });
  await page.goto('http://127.0.0.1:5179/app/listes');
  const rows = page.locator('.lists-summary');
  const order = page.locator('.lists-summary-reference');
  await expect(order).toHaveText(['Visa A', 'Visa B', 'Visa C', 'Visa D']);
  await rows.nth(2).locator('.lists-grip').dragTo(rows.first());
  await expect(order).toHaveText(['Visa C', 'Visa A', 'Visa B', 'Visa D']);
  await expect(page.locator('.lists-summary.is-selected')).toContainText('Visa A');
  await page.reload();
  await expect(order).toHaveText(['Visa C', 'Visa A', 'Visa B', 'Visa D']);
  const filters = page.getByRole('button', {name:'Filtres', exact:true});
  await filters.click();
  await page.getByRole('dialog').getByRole('button', {name:/En préparation/}).click();
  await page.getByRole('button', {name:'Voir 3 lots'}).click();
  await expect(order).toHaveText(['Visa C', 'Visa A', 'Visa D']);
  await rows.first().dragTo(rows.last());
  await expect(order).toHaveText(['Visa A', 'Visa D', 'Visa C']);
  await filters.click();
  await page.getByRole('button', {name:'Réinitialiser', exact:true}).click();
  await page.getByRole('button', {name:'Voir 4 lots'}).click();
  await expect(order).toHaveText(['Visa A', 'Visa D', 'Visa B', 'Visa C']);
  await rows.nth(1).press('Alt+ArrowUp');
  await expect(order).toHaveText(['Visa D', 'Visa A', 'Visa B', 'Visa C']);
  await page.setViewportSize({width:390, height:844});
  await page.getByRole('button', {name:'Tous les lots', exact:true}).click();
  await expect(page.locator('.lists-grip,.lot-magnet-controls')).toHaveCount(0);
  await page.setViewportSize({width:1200,height:900});
  const handle = rows.first().locator('.lists-grip');
  await dragByTouch(page, handle, rows.nth(2));
  await expect(order).toHaveText(['Visa A', 'Visa B', 'Visa D', 'Visa C']);
  await expect(rows.first()).toBeVisible();
  await page.setViewportSize({width: 1200, height: 360});
  await handle.hover();
  const panel = (await page.locator('.lists-browser-items').boundingBox())!;
  await page.mouse.down();
  await page.mouse.move(panel.x + panel.width / 2, panel.y + panel.height - 10, {steps: 4});
  await expect(rows.last()).toBeInViewport({ratio: 1});
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await expect(order).toHaveText(['Visa A', 'Visa B', 'Visa D', 'Visa C']);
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
  await page.reload();
  await expect(source).toHaveValue('9999999999');
  await expect(dialog.getByLabel('Durée commune')).toHaveValue('6');
  const create = dialog.getByRole('button', { name: 'Créer le lot' });
  await expect(create).toBeEnabled();
  await paste('NIF\r\n0012345678\r\n002-234-567-8\r\n001-234-567-8\r\n\r\n9999999999\r\n0052345678\r\n0062345678\r\n0072345678');
  await expect(create).toBeEnabled();
  const unavailable = dialog.locator('summary').filter({ hasText: 'NIF à mettre en attente' });
  await expect(unavailable).toHaveText('NIF à mettre en attente (4)');
  await unavailable.click();
  const reasons = [
    ['9999999999', 'Aucun contrat trouvé pour ce NIF'],
    ['0052345678', 'Durée incompatible (9 mois au lieu de 6 mois)'],
    ['0062345678', 'Contrat déjà dans un autre lot (réf. other-lo)'],
    ['0072345678', `Aucun contrat pour l’exercice ${fiscalYear}`],
  ];
  for (const [nif, reason] of reasons) {
    await expect(dialog.getByRole('listitem').filter({ hasText: nif })).toContainText(reason);
  }
  // Exercise the locally persisted assignment with the catalog already loaded.
  await context.setOffline(true);
  await create.click();
  const members = page.getByRole('region', { name: 'Lot sélectionné' }).getByRole('table');
  await expect(members.getByRole('link')).toHaveText(['PIERRE Ana', 'PIERRE Luc']);
  await expect(members.getByRole('link', { name: 'PIERRE Ana' })).toHaveAttribute('href', '/app/contrats/ana');
  const waits = page.locator('details.lists-wait-panel');
  await waits.locator('summary').click();
  for (const [nif, reason] of reasons) {
    await expect(waits.getByRole('listitem').filter({ hasText: nif })).toContainText(reason);
  }

  await page.getByRole('button', { name: 'Ajouter des contrats' }).click();
  await dialog.getByRole('checkbox', { name: /Léa/ }).check();
  await dialog.getByRole('searchbox').fill('Léa');
  await paste('004-234-567-8\n0042345678\n0072345678\n0082345678');
  await expect(unavailable).toHaveText('NIF à mettre en attente (1)');
  await unavailable.click();
  await expect(dialog.getByRole('listitem').filter({ hasText: '0082345678' })).toContainText('Aucun contrat trouvé pour ce NIF');
  await dialog.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(members.getByRole('link')).toHaveText(['PIERRE Ana', 'PIERRE Léa', 'PIERRE Luc', 'PIERRE Marc']);
  await expect(members.getByRole('link', { name: 'PIERRE Marc' })).toHaveAttribute('href', '/app/contrats/marc');
  await expect(page.getByRole('button', { name: /LOT-1-PIERRE-Paul/ })).toBeVisible();
  await page.setViewportSize({ width: 375, height: 812 });
  for (const [nif, reason] of reasons) {
    await expect(waits.getByRole('listitem').filter({ hasText: nif })).toContainText(reason);
  }
  await expect(waits.getByRole('button')).toHaveCount(0);
  expect(await waits.evaluate(panel => panel.scrollWidth <= panel.clientWidth)).toBe(true);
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
  const row = (value: string) => waits.getByRole('listitem').filter({ hasText:value });
  await expect(row(nif)).toContainText(`Aucun contrat pour l’exercice ${year}`);
  await expect(row(second)).toContainText('Durée incompatible (3 mois au lieu de 6 mois)');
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
  await expect(row(nif)).toContainText('Contrat disponible, ajout à confirmer');
  await row(nif).getByRole('button', {name:'Ajouter au lot'}).click();
  await expect(page.getByRole('table').getByRole('link', {name:'PIERRE Ana'})).toHaveAttribute('href','/app/contrats/ana');
  await row(second).getByRole('button', {name:'Retirer le NIF de l’attente'}).click();
  await expect(waits).toHaveCount(0);
  await page.getByRole('button', {name:/VISA-B/}).click();
  await waits.locator('summary').click();
  await expect(row(nif)).toContainText('Contrat déjà dans un autre lot (visa VISA-A)');
  await expect(row(nif).getByRole('button', {name:'Ajouter au lot'})).toHaveCount(0);
});
