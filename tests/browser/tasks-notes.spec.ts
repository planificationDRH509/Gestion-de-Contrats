import { expect, test, type Page } from '@playwright/test';

async function signIn(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem('contribution_auth', JSON.stringify({ id: 'ux-test', username: 'admin', name: 'Test', workspaceId: 'workspace_default', role: 'admin', taskSessionToken: 'test-token' }));
    localStorage.setItem('contribution_last_activity', String(Date.now()));
  });
}

test('tasks and independent notes remain usable on desktop and mobile', async ({ page }) => {
  await signIn(page);
  await page.route('**/*.supabase.co/**', async route => {
    const path = new URL(route.request().url()).pathname;
    const base = { status: 'todo', completed: false, completed_at: null, created_at: '2026-10-06T12:00:00Z', updated_at: '2026-10-06T12:00:00Z', created_by: 'ux-test', created_by_name: 'Test', created_by_username: 'admin' };
    const body = path.endsWith('/app_users') ? { role: 'admin' } : path.endsWith('/list_private_tasks') ? [
      { ...base, id: 'task-ux', kind: 'task', content: 'Préparer les contrats', notes: '- [x] Rassembler les pièces\n- [ ] Vérifier les signatures\n- [ ] Numériser\n- [ ] Archiver' },
      { ...base, id: 'task-working', kind: 'task', content: 'Vérifier le dossier de renouvellement', status: 'in_progress', created_by: 'colleague', created_by_name: 'Marie Noël' },
      { ...base, id: 'task-done', kind: 'task', content: 'Transmettre la liste pour signature', status: 'done' },
      { ...base, id: 'note-ux', kind: 'note', content: 'Réunion du lundi', notes: 'Vérifier les dossiers avant la prochaine réunion.\nAppeler le service administratif.\n\n- [x] Convoquer\n- [x] Confirmer\n- [x] Préparer\n- [ ] Relancer' }
    ] : [];
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
  });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('http://127.0.0.1:5179/app/taches');
  const task = page.getByRole('button', { name: 'Préparer les contrats', exact: true });
  const board = page.getByRole('group', { name: 'Tableau de suivi' });
  const notesLink = page.getByRole('link', { name: /^Notes/ });
  const tasksLink = page.getByRole('link', { name: /^Tâches/ });
  await expect(board).toBeVisible();
  await expect(task).toBeVisible();
  await expect(board.getByRole('checkbox')).toHaveCount(1);
  await expect(board.getByRole('checkbox', { name: 'Vérifier les signatures' })).toBeVisible();
  await board.getByRole('button', { name: 'Déplier la liste à cocher, 1 sur 4' }).click();
  await expect(board.getByRole('checkbox')).toHaveCount(4);
  await board.getByRole('button', { name: 'Replier la liste à cocher, 1 sur 4' }).click();
  await expect(page.getByRole('button', { name: /^Réunion du lundi/ })).toHaveCount(0);
  await page.screenshot({ path: '/tmp/tasks-notes-desktop.png', fullPage: true });

  await page.getByRole('button', { name: 'Liste', exact: true }).click();
  await page.getByRole('button', { name: /^En cours/ }).click();
  await expect(task).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Vérifier le dossier de renouvellement', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Tableau', exact: true }).click();
  await expect(task).toBeVisible();
  const search = page.getByRole('searchbox', { name: 'Rechercher les tâches' });
  await search.click();
  await expect(search).toHaveCSS('outline-color', 'rgba(0, 0, 0, 0)');
  await search.press('Tab');
  await page.keyboard.press('Shift+Tab');
  await expect(search).toBeFocused();
  await expect(search).toHaveCSS('box-shadow', /0px -2px 0px 0px inset/);
  await search.fill('renouvellement');
  await expect(task).toHaveCount(0);
  await notesLink.click();
  await expect(page.getByRole('searchbox', { name: 'Rechercher les notes' })).toHaveValue('');
  await tasksLink.click();
  await expect(search).toHaveValue('renouvellement');
  await search.fill('');

  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await expect(board).toBeVisible();
    await expect(task).toBeInViewport();
    const lanes = await board.getByRole('region').all();
    const first = await lanes[0].boundingBox();
    const second = await lanes[1].boundingBox();
    expect(second!.y).toBeGreaterThanOrEqual(first!.y + first!.height);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.screenshot({ path: `/tmp/tasks-notes-mobile-${width}.png` });

    await page.getByRole('button', { name: 'Nouvelle tâche', exact: true }).click();
    const composer = page.getByRole('textbox', { name: 'Description de la tâche' });
    await expect(composer).toBeFocused();
    await composer.click();
    await expect(composer).toHaveCSS('outline-color', 'rgba(0, 0, 0, 0)');
    await expect(composer).toHaveCSS('box-shadow', /0px -2px 0px 0px inset/);
    await composer.fill('À vérifier');
    await page.getByRole('button', { name: 'Lier un contrat' }).click();
    await expect(composer).toHaveValue('À vérifier #');
    await expect(page.getByRole('listbox', { name: 'Contrats par NIF' })).toBeVisible();
    await composer.press('Escape');
    await expect(page.getByRole('dialog')).toBeVisible();
    await composer.fill('');
    await page.getByRole('button', { name: 'Fermer', exact: true }).click();

    await notesLink.click();
    await page.getByRole('button', { name: /^Réunion du lundi/ }).click();
    await expect(page.getByRole('textbox', { name: 'Notes' })).toContainText('Réunion du lundi');
    await expect(page.getByRole('button', { name: 'Enregistrer', exact: true })).toBeInViewport();
    await page.screenshot({ path: `/tmp/tasks-notes-editor-${width}.png` });
    await page.getByRole('button', { name: 'Annuler', exact: true }).click();
    await tasksLink.click();
  }

  await page.context().setOffline(true);
  await expect(page.getByText('Hors ligne', { exact: true }).last()).toBeVisible();
  await page.getByRole('combobox', { name: 'Étape de la tâche : Préparer les contrats' }).selectOption('in_progress');
  const active = board.getByRole('region', { name: 'Colonne En cours' });
  await expect(active.getByRole('button', { name: 'Préparer les contrats', exact: true })).toBeVisible();
  await active.getByRole('checkbox', { name: 'Vérifier les signatures' }).click();
  await expect(active.getByRole('button', { name: 'Déplier la liste à cocher, 2 sur 4' })).toBeVisible();
  await expect(active.getByRole('checkbox', { name: 'Numériser' })).toBeVisible();

  await page.getByRole('button', { name: 'Nouvelle tâche', exact: true }).click();
  await page.getByRole('textbox', { name: 'Description de la tâche' }).fill('Relire le courrier');
  await page.getByRole('dialog').getByLabel('Échéance', { exact: true }).fill('2001-02-03');
  await page.getByRole('button', { name: 'Liste à cocher', exact: true }).click();
  await page.getByRole('textbox', { name: 'Élément 1' }).fill('Vérifier la date');
  await page.getByRole('textbox', { name: 'Élément 1' }).press('Enter');
  await expect(page.getByRole('textbox', { name: 'Élément 2' })).toBeFocused();
  await page.getByRole('textbox', { name: 'Élément 2' }).fill('Joindre les pièces');
  await page.getByRole('button', { name: 'Ajouter', exact: true }).click();
  const added = board.getByRole('region', { name: 'Colonne À faire' }).getByRole('button', { name: 'Relire le courrier', exact: true });
  await expect(added).toBeVisible();
  await expect(board.getByText(/En retard ·/)).toBeVisible();
  const todayFilter = page.getByRole('button', { name: 'À traiter aujourd’hui' });
  await todayFilter.click();
  await expect(task).toHaveCount(0);
  await board.getByRole('checkbox', { name: 'Joindre les pièces' }).check();
  await expect(board.getByRole('checkbox', { name: 'Joindre les pièces' })).toBeChecked();
  await page.getByRole('button', { name: 'Liste', exact: true }).click();
  await page.getByRole('button', { name: /^Toutes/ }).click();
  await expect(page.getByRole('checkbox', { name: 'Joindre les pièces' })).toBeChecked();
  await page.getByRole('button', { name: 'Tableau', exact: true }).click();
  await added.click();
  await expect(page.getByRole('dialog').getByLabel('Échéance', { exact: true })).toHaveValue('2001-02-03');
  await page.getByRole('button', { name: 'Retirer l’échéance' }).click();
  await expect(page.getByRole('dialog').getByRole('checkbox', { name: 'Joindre les pièces' })).toBeChecked();
  await page.getByRole('button', { name: 'Retirer l’élément 1' }).click();
  await page.getByRole('textbox', { name: 'Tâche', exact: true }).fill('Envoyer le courrier');
  await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  await expect(page.getByText('Aucune tâche à traiter aujourd’hui')).toBeVisible();
  await todayFilter.click();
  await expect(board.getByRole('button', { name: 'Envoyer le courrier', exact: true })).toBeVisible();
  page.once('dialog', dialog => dialog.accept());
  await board.getByRole('button', { name: 'Supprimer la tâche Envoyer le courrier' }).click();
  await expect(board.getByRole('button', { name: 'Envoyer le courrier', exact: true })).toHaveCount(0);

  await notesLink.click();
  await page.getByRole('checkbox', { name: 'Relancer' }).click();
  await expect(page.getByRole('button', { name: 'Déplier la liste à cocher, 4 sur 4' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Notes', exact: true }).getByRole('checkbox')).toHaveCount(0);
  await page.getByRole('button', { name: 'Déplier la liste à cocher, 4 sur 4' }).click();
  await expect(page.getByRole('checkbox', { name: 'Relancer' })).toBeChecked();
  await page.getByRole('button', { name: 'Nouvelle note' }).click();
  await page.getByRole('button', { name: 'Liste à cocher', exact: true }).click();
  await page.getByRole('textbox', { name: 'Élément 1' }).fill('Appeler le secrétariat');
  await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const noteCheck = page.getByRole('region', { name: 'Notes', exact: true }).getByRole('checkbox', { name: 'Appeler le secrétariat' });
  await noteCheck.check();
  await tasksLink.click();
  await notesLink.click();
  await expect(noteCheck).toBeChecked();
  await noteCheck.uncheck();
  await expect(noteCheck).not.toBeChecked();
});

test('contract tags open the selected fiscal year and resolve older links on desktop and mobile', async ({ page }) => {
  await signIn(page);
  const nif = '1234567890';
  const tag = '#123-456-789-0';
  const years = ['2024-2025', '2025-2026'];
  const rows = years.map((year, index) => ({
    id_contrat: 'contract-' + index, nif, workspace_id: 'workspace_default', created_by: 'ux-test',
    annee_fiscale: year, status: 'saisie', duree_contrat: 6, titre: 'Analyste', lieu_affectation: 'Direction',
    salaire_en_chiffre: 35000, created_at: year.slice(0, 4) + '-10-06T12:00:00Z',
    updated_at: '2026-10-06T12:00:00Z', deleted_at: null, contract_tags: [],
    identification: { nif, prenom: 'Marie', nom: 'Louis', sexe: 'Femme', adresse: 'Delmas' }
  }));
  const task = { kind: 'task', status: 'todo', completed: false, completed_at: null, created_at: '2026-10-06T12:00:00Z',
    updated_at: '2026-10-06T12:00:00Z', created_by: 'ux-test', created_by_name: 'Test', created_by_username: 'admin' };
  await page.route('**/*.supabase.co/**', async route => {
    const url = new URL(route.request().url());
    let body: unknown = [];
    if (url.pathname.endsWith('/app_users') && url.searchParams.has('id')) body = { role: 'admin' };
    if (url.pathname.endsWith('/list_private_tasks')) body = [
      { ...task, id: 'old', content: 'Relire (' + tag + ').', notes: '' },
      { ...task, id: 'bound', content: 'Signer ' + tag, notes: '@mes-taches/1 ' + JSON.stringify({ dueDate: '', contracts: [{ nif, id: rows[0].id_contrat }] }) }
    ];
    if (url.pathname.endsWith('/contrat')) {
      const filter = url.searchParams.get('id_contrat') ?? '';
      body = filter.startsWith('eq.') ? rows.find(row => row.id_contrat === filter.slice(3)) :
        filter.startsWith('in.(') ? rows.filter(row => filter.slice(4, -1).split(',').includes(row.id_contrat)) : rows;
    }
    const count = Array.isArray(body) ? body.length : 1;
    await route.fulfill({ json: body, headers: { 'content-range': '0-' + Math.max(0, count - 1) + '/' + count } });
  });

  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('http://127.0.0.1:5179/app/taches');
  const bound = page.getByRole('article', { name: 'Tâche : Signer ' + tag });
  await bound.getByRole('link', { name: 'Ouvrir le contrat ' + tag }).click();
  await expect(page).toHaveURL(/\/app\/contrats\/contract-0$/);
  await expect(page.getByRole('heading', { name: 'Aperçu du contrat' })).toBeVisible();
  await page.goBack();

  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('article', { name: 'Tâche : Relire (' + tag + ').' }).getByRole('link').click();
  const choices = page.getByRole('list', { name: 'Contrats par exercice fiscal' });
  await expect(choices.getByRole('link')).toHaveCount(2);
  await choices.getByRole('link', { name: /2025-2026/ }).click();
  await expect(page.getByRole('heading', { name: 'Marie Louis' })).toBeVisible();
  await expect(page.getByText('2025-2026', { exact: true })).toBeVisible();
  await page.locator('.task-contract-page').getByRole('link', { name: 'Mes tâches' }).click();
  await bound.getByRole('link').click();
  await expect(page.getByText('2024-2025', { exact: true })).toBeVisible();
});

test('restores an unfinished task with its due date and checklist', async ({ page }) => {
  await signIn(page);
  await page.route('**/*.supabase.co/**', route => route.fulfill({
    json: new URL(route.request().url()).pathname.endsWith('/app_users') ? { role: 'admin' } : []
  }));
  await page.goto('http://127.0.0.1:5179/app/taches');
  await page.getByRole('button', { name: 'Nouvelle tâche', exact: true }).click();
  await page.getByRole('textbox', { name: 'Description de la tâche' }).fill('Relire le courrier');
  await page.getByRole('dialog').getByLabel('Échéance', { exact: true }).fill('2001-02-03');
  await page.getByRole('button', { name: 'Liste à cocher', exact: true }).click();
  await page.getByRole('textbox', { name: 'Élément 1' }).fill('Vérifier la date');
  await page.getByRole('textbox', { name: 'Élément 1' }).press('Enter');
  await expect(page.getByRole('textbox', { name: 'Élément 2' })).toBeFocused();
  await page.getByRole('textbox', { name: 'Élément 2' }).fill('Joindre les pièces');
  await page.reload();
  await expect(page.getByRole('textbox', { name: 'Description de la tâche' })).toHaveValue('Relire le courrier');
  await expect(page.getByRole('dialog').getByLabel('Échéance', { exact: true })).toHaveValue('2001-02-03');
  await expect(page.getByRole('textbox', { name: 'Élément 2' })).toHaveValue('Joindre les pièces');
});
