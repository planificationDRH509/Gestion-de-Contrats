import { expect, test, type Locator } from '@playwright/test';
import { getFiscalYearForDate } from '../../src/lib/contractDateFilters';

for (const touch of [false, true]) {
  test.describe(touch ? 'Menus tactiles' : 'Menus à la souris', () => {
    test.use({ hasTouch: touch, viewport: touch ? { width: 390, height: 844 } : { width: 1440, height: 900 } });

    test('le défilement des contrats replie la barre et les menus sans perdre les filtres, celui des options les garde ouverts', async ({ page }) => {
      const now = new Date();
      const user = { id: 'menu-user', workspaceId: 'workspace_default', name: 'Test', username: 'test', role: 'admin', taskSessionToken: 'fixture' };
      const base = { workspaceId: user.workspaceId, createdBy: user.id, createdAt: now.toISOString(), updatedAt: now.toISOString() };
      const dossiers = Array.from({ length: 40 }, (_, i) => ({
        ...base, id: 'dossier-' + i, name: 'Dossier ' + i, status: 'active', priority: 'normal'
      }));
      const contracts = dossiers.map((dossier, i) => ({
        ...base, id: 'contrat-' + i, firstName: 'Marie', lastName: 'Jean ' + i, nif: String(1234567800 + i),
        status: 'saisie', annee_fiscale: getFiscalYearForDate(now), durationMonths: 6, salaryNumber: 35000,
        dossierId: i < 30 ? dossiers[0].id : dossier.id
      }));
      await page.addInitScript(({ user, contracts, dossiers }) => {
        Object.defineProperty(navigator, 'onLine', { get: () => false });
        localStorage.setItem('contribution_auth', JSON.stringify(user));
        localStorage.setItem('contribution_last_activity', String(Date.now()));
        localStorage.setItem('contribution_local_db', JSON.stringify({ contracts, dossiers }));
      }, { user, contracts, dossiers });
      await page.route('**/*.supabase.co/**', route => route.abort('internetdisconnected'));
      await page.goto('http://127.0.0.1:5179/app/contrats');
      const activate = (button: Locator) => touch ? button.tap() : button.click();
      const main = page.locator('.main');
      const filters = page.locator('[aria-controls="contract-advanced-filters"]');
      const shortcuts = page.locator('#contract-advanced-filters');
      const folders = shortcuts.getByRole('button', { name: 'Dossiers' });
      const total = page.getByRole('status', { name: 'Nombre de contrats' });
      const scrollPage = async (menu: Locator) => {
        await expect(menu).toBeVisible();
        await main.evaluate(el => { el.scrollTop = el.scrollTop > 0 ? 0 : 320; });
        await expect(menu).toBeHidden();
      };
      await expect(total).toHaveText('40');
      await activate(filters);
      await activate(folders);
      const panel = page.getByRole('dialog', { name: 'Dossiers' });
      const firstFolder = panel.getByRole('checkbox', { name: 'Dossier 0', exact: true });
      await activate(firstFolder);
      await expect(total).toHaveText('30');
      const options = panel.locator('.multi-select-options');
      const top = await main.evaluate(el => el.scrollTop);
      if (touch) await options.evaluate(el => { el.scrollTop = 150; });
      else {
        await options.hover();
        await page.mouse.wheel(0, 150);
      }
      await expect.poll(() => options.evaluate(el => el.scrollTop)).toBeGreaterThan(0);
      await expect(panel).toBeVisible();
      await expect(filters).toHaveAttribute('aria-expanded', 'true');
      expect(await main.evaluate(el => el.scrollTop)).toBe(top);
      await scrollPage(panel);
      await expect(filters).toHaveAttribute('aria-expanded', 'false');
      await expect(page.getByTitle('Retirer le filtre dossier')).toContainText('Dossier 0');
      await expect(total).toHaveText('30');
      await activate(filters);
      await activate(folders);
      await expect(firstFolder).toBeChecked();
      await activate(folders);
      await expect(panel).toBeHidden();
      await scrollPage(shortcuts);
      await expect(total).toHaveText('30');

      if (touch) await activate(filters);
      await activate(page.getByRole('button', { name: 'Trier', exact: true }));
      await scrollPage(page.getByRole('menu'));
      await activate(page.getByRole('button', { name: 'Mes contrats', exact: true }));
      await activate(page.getByRole('button', { name: 'Sélectionner des personnes' }));
      await scrollPage(page.getByRole('dialog', { name: 'Utilisateurs' }));
      await expect(page.getByRole('menu')).toBeHidden();
      if (!touch) {
        await activate(page.getByRole('button', { name: 'Actions autorisées' }).nth(3));
        await scrollPage(page.getByRole('menu'));
      }
    });

    test('le même bouton referme son menu et un autre ouvre le sien', async ({ page }) => {
      const date = new Date();
      const workspaceId = 'workspace_default';
      const user = { id: 'menu-user', workspaceId, name: 'Test', username: 'test', role: 'admin', taskSessionToken: 'fixture' };
      const postIt = { id: 'urgent', workspaceId, name: 'Urgent', color: '#df3355', createdAt: date.toISOString(), updatedAt: date.toISOString() };
      const contract = {
        id: 'contract1', workspaceId, createdBy: user.id, firstName: 'Marie', lastName: 'Jean',
        tags: [postIt],
        gender: 'Femme', address: 'Delmas', position: 'Infirmière', assignment: 'Direction',
        status: 'saisie', nif: '1234567890', ninu: '9876543211', annee_fiscale: getFiscalYearForDate(date), durationMonths: 6,
        salaryNumber: 35000, salaryText: 'Trente-cinq mille', createdAt: date.toISOString(), updatedAt: date.toISOString()
      };
      await page.addInitScript(({ user, contract }) => {
        Object.defineProperty(navigator, 'onLine', { get: () => false });
        localStorage.setItem('contribution_auth', JSON.stringify(user));
        localStorage.setItem('contribution_last_activity', String(Date.now()));
        const dossier = { id: 'campagne', name: 'Campagne', workspaceId: user.workspaceId, createdBy: 'collègue',
          status: 'active', priority: 'normal', createdAt: contract.createdAt, updatedAt: contract.updatedAt };
        const assigned = { ...contract, id: 'contract2', firstName: 'Paul', lastName: 'Louis', nif: '1234567891', ninu: '9876543210',
          position: 'Responsable de la planification et du suivi', assignment: 'Direction départementale de la santé de l’Ouest',
          dossierId: dossier.id, documentAlerts: [{ document: 'CV', status: 'missing' }] };
        const contracts = [contract, assigned];
        localStorage.setItem('contribution_local_db', JSON.stringify({ contracts, dossiers: [dossier], tags: contract.tags,
          contractTags: contracts.map(row => ({ contractId: row.id, tagId: contract.tags[0].id, createdAt: row.createdAt })) }));
      }, { user, contract });
      await page.route('**/*.supabase.co/**', route => route.abort('internetdisconnected'));
      await page.goto('http://127.0.0.1:5179/app/contrats');
      const activate = (button: Locator) => touch ? button.tap() : button.click();
      const menu = page.getByRole('menu');
      async function checkToggle(button: Locator, panel = menu) {
        await activate(button);
        await expect(panel).toBeVisible();
        await activate(button);
        await expect(panel).toBeHidden();
      }
      const button = (name: string | RegExp) => page.getByRole('button', { name, exact: true });
      const toolbar = page.getByRole('group', { name: 'Filtres', exact: true });
      const sort = button('Trier');
      if (touch) await activate(toolbar.getByRole('button', { name: /Filtres/ }));
      await checkToggle(sort);
      await checkToggle(toolbar.getByRole('button', { name: 'Post-it' }));
      await activate(sort);
      await activate(page.getByRole('searchbox', { name: 'Rechercher par nom, NIF ou NINU' }));
      await expect(menu).toBeHidden();
      if (!touch) {
        await sort.press('Enter');
        await expect(menu).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(menu).toBeHidden();
        await expect(sort).toBeFocused();
      }
      await checkToggle(button('Mes contrats'));
      await activate(button('Mes contrats'));
      await expect(page.getByRole('combobox', { name: 'Exercice fiscal' })).toBeVisible();
      await checkToggle(page.getByRole('button', { name: 'Sélectionner des personnes' }), page.getByRole('dialog', { name: 'Utilisateurs' }));
      await activate(button('Mes contrats'));
      const filters = toolbar.getByRole('button', { name: /Filtres/ });
      if (!touch) await activate(filters);
      const shortcuts = page.locator('#contract-advanced-filters');
      const shortcut = (name: string) => shortcuts.getByRole('button', { name, exact: true });
      const panel = page.locator('.contract-filter-popover');
      const option = (name: string) => panel.getByRole('button', { name, exact: true });
      await checkToggle(shortcut('Contrat'), panel);
      await checkToggle(shortcut('Lots'), panel);
      await checkToggle(shortcut('Étape'), panel);
      await expect(shortcut('Utilisateurs')).toHaveCount(0);
      await activate(shortcut('Dossiers'));
      await activate(panel.getByRole('checkbox', { name: 'Campagne' }));
      await expect(page.locator('.contracts-row .contracts-name')).toHaveText(['Paul Louis']);
      await activate(option('Sans'));
      await expect(page.locator('.contracts-row .contracts-name')).toHaveText(['Marie Jean']);
      await activate(option('Effacer ce filtre'));
      await expect(page.locator('.contracts-row')).toHaveCount(2);
      await activate(shortcut('Affectation'));
      await activate(option('Institution'));
      await expect(panel.getByRole('searchbox', { name: 'Rechercher dans Institution' })).toBeVisible();
      await activate(option('Retour'));
      await expect(panel).toHaveAccessibleName('Affectation');
      await activate(shortcut('Alertes'));
      await activate(option('Avec'));
      await activate(option('Motifs'));
      await expect(panel.getByRole('checkbox', { name: 'Illisible' })).toBeVisible();
      await activate(option('Effacer ce filtre'));
      await activate(shortcut('Commentaire'));
      await expect(panel.getByRole('searchbox', { name: 'Commentaire' })).toBeFocused();
      await activate(shortcut('Contrat'));
      for (const name of ['Date', 'Sexe', 'Salaire']) {
        await activate(option(name));
        await expect(panel).toHaveAccessibleName(name);
        await activate(option('Retour'));
        await expect(panel).toHaveAccessibleName('Contrat');
      }
      await activate(option('Durée'));
      const list = panel.locator('.multi-select-options');
      await expect(panel).toBeInViewport({ ratio: 1 });
      const month = (n: number) => list.getByRole('checkbox', { name: n + ' mois', exact: true });
      await expect(list.getByRole('checkbox')).toHaveCount(12);
      await expect.poll(() => list.evaluate(el => ({
        rows: new Set([...el.querySelectorAll('label')].map(label => label.offsetTop)).size,
        fits: el.scrollHeight <= el.clientHeight + 1 && el.scrollWidth <= el.clientWidth + 1
      }))).toEqual({ rows: 3, fits: true });
      await activate(month(1));
      if (!touch) {
        await month(1).press('ArrowRight');
        await expect(month(2)).toBeFocused();
        await page.keyboard.press('ArrowDown');
        await expect(month(6)).toBeFocused();
      }
      await activate(month(12));
      await expect(list.getByRole('checkbox', { checked: true })).toHaveCount(2);
      const chosen = panel.getByRole('button', { name: 'Afficher la sélection' });
      await activate(chosen);
      await expect(list.getByRole('checkbox')).toHaveCount(2);
      await activate(chosen);
      await expect(month(12)).toBeInViewport();
      await activate(panel.getByRole('button', { name: 'Aucun' }));
      await page.keyboard.press('Escape');
      await activate(filters);

      const card = page.locator('.contracts-row').filter({ hasText: 'Marie' });
      if (touch) {
        await checkToggle(card.locator('.mobile-contract-toggle'), card.locator('.mobile-contract-detail'));
        await expect(card.getByRole('checkbox')).toHaveCount(0);
        await page.setViewportSize({ width: 1120, height: 1000 });
      }
      const dossier = card.getByRole('button', { name: 'Ajouter au dossier' });
      const tags = card.getByRole('button', { name: 'Ajouter un Post-it au contrat de Marie Jean' });
      await expect(dossier).toHaveText('Dossier');
      const stepArea = touch ? '.contracts-main' : '.contracts-actions';
      await expect(card.locator(stepArea).getByRole('button', { name: 'Saisie' })).toBeVisible();
      if (!touch) await expect(card.locator('.contracts-badges .contract-step ~ .dossier-badge')).toBeVisible();
      await expect(card.locator('.contracts-badges + .contract-post-its .post-it')).toHaveText('Urgent');
      await expect(card.locator('.contract-post-its + .icon-actions .contract-tag-add')).toBeVisible();
      await expect(card.locator('.contracts-actions').getByRole('button', { name: 'Ajouter au dossier' })).toBeVisible();
      const picker = page.getByRole('dialog', { name: 'Déplacer 1 contrat' });
      await activate(dossier);
      await expect(picker.getByRole('button', { name: 'Campagne' })).toBeVisible();
      await activate(picker.getByRole('button', { name: 'Fermer', exact: true }));
      await expect(picker).toBeHidden();
      await checkToggle(card.getByRole('button', { name: /Saisie/ }));
      const actions = card.getByRole('button', { name: 'Actions autorisées' });
      await activate(actions);
      const menuStyle = () => menu.evaluate(element => {
        const { width, borderRadius, boxShadow, animationName } = getComputedStyle(element);
        const group = getComputedStyle(element.querySelector('.contract-menu-group')!);
        return { width, borderRadius, boxShadow, animationName, reveal: group.animationName };
      });
      const buttonMenuStyle = await menuStyle();
      await expect(menu.getByRole('menuitem', { name: 'Alertes' })).toBeEnabled();
      await expect(menu.getByRole('menuitem', { name: 'Téléphone' })).toBeEnabled();
      await expect(menu.getByRole('menuitem')).toHaveCount(5);
      await expect(menu.getByRole('menuitem', { name: 'Afficher les informations' })).toBeEnabled();
      await expect(menu.getByRole('menuitem').first()).toHaveAccessibleName('Voir le contrat');
      await expect(menu.getByRole('menuitem', { name: /Lettre d’affectation|Imprimer|Modifier le contrat|Post-it|étape/ })).toHaveCount(0);
      await expect(actions).toHaveAttribute('aria-expanded', 'true');
      await expect(menu.getByRole('menuitem', { name: 'Supprimer le contrat…' })).toBeEnabled();
      await activate(actions);
      await expect(menu).toBeHidden();

      const assignedCard = page.locator('.contracts-row').filter({ hasText: 'Paul Louis' });
      const assignedDossier = assignedCard.getByRole('button', { name: 'Filtrer par dossier' });
      await expect(assignedDossier).toContainText('Campagne');
      await expect(assignedCard.getByRole('button', { name: 'Changer de dossier' })).toHaveCount(0);
      if (touch) {
        await activate(assignedCard.getByRole('button', { name: 'Actions autorisées' }));
        await activate(menu.getByRole('menuitem', { name: 'Changer de dossier' }));
      } else {
        await assignedDossier.dblclick();
      }
      await expect(picker.getByRole('button', { name: 'Retirer du dossier Campagne' })).toBeEnabled();
      await activate(picker.getByRole('button', { name: 'Fermer', exact: true }));
      await expect(assignedCard.locator(stepArea).getByRole('button', { name: 'Saisie' })).toBeVisible();
      if (!touch) await expect(assignedCard.locator('.contracts-badges .contract-step ~ .dossier-badge')).toBeVisible();
      if (!touch) {
        await expect(assignedCard.locator('.contract-pay-label')).toBeHidden();
        await expect(assignedCard.getByRole('img', { name: 'Salaire' })).toBeVisible();
      }
      await expect(assignedCard.locator('.contracts-actions').getByRole('button', { name: 'Filtrer par dossier' })).toBeVisible();
      await expect(assignedCard.getByText('1 alerte', { exact: true })).toBeVisible();
      await expect(assignedCard.getByText('9876543210', { exact: true })).toBeVisible();
      for (const field of ['nif', 'ninu']) {
        const number = assignedCard.locator(`.contract-numbers [data-contract-field="${field}"]`);
        await expect(number).toHaveCSS('font-weight', touch ? '500' : '700');
      }
      await expect(assignedCard.locator('.contract-pin-button + .contract-sync-indicator')).toHaveCount(1);
      await expect(assignedCard.locator('[title], [data-tooltip]')).toHaveCount(0);
      const layout = (row: Locator) => row.evaluate(element => {
        const rect = (selector: string) => {
          const part = element.querySelector(selector);
          if (!part) throw new Error(selector + " absent à " + innerWidth + " px");
          return part.getBoundingClientRect();
        };
        const name = rect('.contracts-name');
        const gender = rect('.contract-gender');
        const [nif, ninu] = Array.from(element.querySelectorAll('.contracts-ids strong'), number => number.getBoundingClientRect());
        const job = rect('.contracts-top-meta');
        const terms = rect('.contract-terms');
        const step = rect('.contract-step');
        const dossier = rect('.dossier-badge');
        const person = rect('.contracts-top > svg');
        const payIcon = rect('.contract-card-pay > svg[aria-label="Salaire"]');
        const alert = element.querySelector('.contract-alert-count')?.getBoundingClientRect();
        return {
          idsBelowName: name.bottom <= Math.min(nif.top, ninu.top),
          genderAfterName: name.right < gender.left && name.top < gender.bottom && gender.top < name.bottom,
          genderAfterIds: ninu.right < gender.left && Math.abs(ninu.top - gender.top) < 1,
          idsAligned: Math.abs(nif.top - ninu.top) < 1 && nif.right < ninu.left,
          columns: Math.max(gender.right, nif.right, ninu.right) < job.left && job.right < terms.left &&
            job.top < ninu.bottom && terms.top < job.bottom && terms.bottom > job.top,
          stacked: ninu.bottom <= job.top && job.bottom <= terms.top,
          stepBeforeDossier: step.right < dossier.left && step.top < dossier.bottom && step.bottom > dossier.top,
          icons: person.width === 16 && person.right < name.left && payIcon.width === 16 &&
            payIcon.left === rect('.contract-duration svg').left &&
            payIcon.right < rect('.contract-card-pay strong').left && !rect('.contract-pay-label').width,
          alertClear: !alert || (terms.right <= alert.left || terms.bottom <= alert.top),
          fits: [element, ...element.querySelectorAll('.contracts-ids, .contract-numbers, .contracts-top-meta, .contract-terms, .contract-step')]
            .every(part => part.scrollWidth <= part.clientWidth + 1)
        };
      });
      if (touch) {
        await expect.poll(() => layout(assignedCard)).toMatchObject({
          genderAfterIds: true, idsAligned: true, fits: true
        });
      } else {
        for (const width of [761, 961, 1024, 1280, 1920, 1440]) {
          await page.setViewportSize({ width, height: 900 });
          for (const row of [card, assignedCard]) {
            await expect.poll(() => layout(row)).toMatchObject({
              idsBelowName: true, genderAfterName: true, columns: true, icons: true,
              alertClear: true, stepBeforeDossier: true, fits: true,
              ...(width >= 1280 && { idsAligned: true })
            });
          }
        }
      }
      const assignedActions = assignedCard.getByRole('button', { name: 'Actions autorisées' });
      await activate(assignedActions);
      await expect(menu.getByRole('menuitem', { name: 'Alertes (1)', exact: true })).toBeEnabled();
      await expect(menu.getByRole('menuitem', { name: 'Changer de dossier' })).toHaveCount(touch ? 1 : 0);
      await expect(menu.getByRole('menuitem', { name: 'Téléphone' })).toBeEnabled();
      await expect(menu.getByRole('menuitem')).toHaveCount(touch ? 6 : 5);
      for (const name of ['Attribuer à un dossier', 'Créer un dossier…', 'Retirer du dossier']) {
        await expect(menu.getByRole('menuitem', { name })).toHaveCount(0);
      }
      await activate(assignedActions);
      await expect(menu).toBeHidden();
      await activate(tags);
      await expect(menu.getByText('Post-it du contrat')).toBeVisible();
      await activate(tags);
      await expect(menu).toBeHidden();

      if (!touch) {
        await card.getByText('Marie Jean', { exact: true }).click({ button: 'right' });
        await expect(menu.getByRole('menuitem')).toHaveText([
          'Voir le contrat', 'Afficher les informations', 'Lettre d’affectation', 'Alertes', 'Supprimer le contrat…'
        ]);
        await page.keyboard.press('Escape');
      }
      await activate(card.getByRole('checkbox'));
      if (!touch) {
        await card.getByText('Marie Jean', { exact: true }).click({ button: 'right' });
        await expect(menu.getByRole('menuitem')).toHaveText([
          'Voir le contrat', 'Afficher les informations', 'Lettre d’affectation', 'Alertes'
        ]);
        expect(await menuStyle()).toEqual(buttonMenuStyle);
        await expect(menu.getByRole('menuitem').first()).toBeFocused();
        await expect(menu.locator('[role="menuitem"] > svg:first-child')).toHaveCount(await menu.getByRole('menuitem').count());
        await expect(menu.getByRole('menuitem', { name: 'Téléphone' })).toHaveCount(0);
        await page.keyboard.press('Escape');
        await expect(menu).toBeHidden();
      }
      const selectionDossier = button('Changer le dossier de la sélection');
      const selectionStatus = button('Changer l’étape de la sélection');
      await activate(selectionDossier);
      await expect(picker.getByRole('searchbox', { name: 'Rechercher un dossier' })).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(picker).toBeHidden();
      await activate(selectionStatus);
      await expect(menu.getByText("Changer l’étape")).toBeVisible();
      await activate(selectionStatus);
      await expect(menu).toBeHidden();
      for (const trigger of [button('Gérer les Post-it de la sélection'), button('Exporter la sélection')]) {
        await checkToggle(trigger);
      }

      await page.goto('http://127.0.0.1:5179/app/statistiques');
      await activate(page.locator('.statistics-advanced-toggle'));
      await checkToggle(button(/Toutes les affectations/), page.getByRole('searchbox', { name: 'Rechercher dans Affectation' }));
      if (!touch) {
        await checkToggle(page.locator('.user-card-btn'), button(/Changer d'utilisateur/));
        await page.evaluate(() => localStorage.setItem('new_contract_entry_mode', 'sheet'));
        await page.goto('http://127.0.0.1:5179/app/contrats/nouveau');
        await checkToggle(button('Actions de la ligne').first());
      }
    });
  });
}
