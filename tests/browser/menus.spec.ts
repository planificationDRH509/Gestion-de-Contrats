import { expect, test, type Locator } from '@playwright/test';
import { getFiscalYearForDate } from '../../src/lib/contractDateFilters';

for (const touch of [false, true]) {
  test.describe(touch ? 'Menus tactiles' : 'Menus à la souris', () => {
    test.use({ hasTouch: touch, viewport: touch ? { width: 390, height: 844 } : { width: 1440, height: 900 } });

    test('le même bouton referme son menu et un autre ouvre le sien', async ({ page }) => {
      const date = new Date();
      const workspaceId = 'workspace_default';
      const user = { id: 'menu-user', workspaceId, name: 'Test', username: 'test', role: 'admin', taskSessionToken: 'fixture' };
      const contract = {
        id: 'contract1', workspaceId, createdBy: user.id, firstName: 'Marie', lastName: 'Jean',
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
        localStorage.setItem('contribution_local_db', JSON.stringify({ contracts: [contract, assigned], dossiers: [dossier] }));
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
      const toolbar = page.getByRole('group', { name: 'Filtres et tri' });
      const sort = toolbar.getByRole('button', { name: /Trier/ });
      await checkToggle(sort);
      await checkToggle(toolbar.getByRole('button', { name: /Tag/ }));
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
      const filters = toolbar.getByRole('button', { name: /Filtres/ });
      await activate(filters);
      const shortcuts = page.locator('#contract-advanced-filters');
      const shortcut = (name: string) => shortcuts.getByRole('button', { name, exact: true });
      const panel = page.locator('.contract-filter-popover');
      const option = (name: string) => panel.getByRole('button', { name, exact: true });
      await checkToggle(shortcut('Contrat'), panel);
      await checkToggle(shortcut('Utilisateurs'), panel.getByRole('searchbox', { name: 'Rechercher dans Utilisateurs' }));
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
      for (const name of ['Étape', 'Date']) {
        await activate(option(name));
        await expect(panel).toHaveAccessibleName(name);
        await activate(option('Retour'));
        await expect(panel).toHaveAccessibleName('Contrat');
      }
      await activate(option('Durée'));
      const list = panel.locator('.multi-select-options');
      await expect(panel).toBeInViewport({ ratio: 1 });
      await activate(list.getByText('1 mois', { exact: true }));
      await list.evaluate(el => { el.scrollTop = el.scrollHeight; });
      await expect.poll(() => list.evaluate(el => el.scrollTop)).toBeGreaterThan(0);
      const offset = await list.evaluate(el => el.scrollTop);
      await activate(list.getByText('12 mois', { exact: true }));
      await expect(list.getByRole('checkbox', { checked: true })).toHaveCount(2);
      await expect.poll(() => list.evaluate(el => el.scrollTop)).toBe(offset);
      const chosen = panel.getByRole('button', { name: 'Afficher la sélection' });
      await activate(chosen);
      await expect(list.getByRole('checkbox')).toHaveCount(2);
      await activate(chosen);
      await expect.poll(() => list.evaluate(el => el.scrollTop)).toBe(offset);
      await activate(panel.getByRole('button', { name: 'Aucun' }));
      await page.keyboard.press('Escape');
      await activate(filters);

      const card = page.locator('.contracts-row').filter({ hasText: 'Marie' });
      const dossier = card.getByRole('button', { name: 'Ajouter au dossier' });
      const tags = card.getByRole('button', { name: 'Ajouter un tag au contrat de Marie Jean' });
      await expect(dossier).toHaveText('Dossier');
      await expect(card.locator('.contracts-main').getByRole('button', { name: 'Saisie' })).toBeVisible();
      await expect(card.locator('.contracts-actions').getByRole('button', { name: 'Ajouter au dossier' })).toBeVisible();
      const picker = page.getByRole('dialog', { name: 'Déplacer 1 contrat' });
      await activate(dossier);
      await expect(picker.getByRole('button', { name: 'Campagne' })).toBeVisible();
      await activate(picker.getByRole('button', { name: 'Fermer', exact: true }));
      await expect(picker).toBeHidden();
      await checkToggle(card.getByRole('button', { name: /Saisie/ }));
      const actions = card.getByRole('button', { name: 'Actions autorisées' });
      await activate(actions);
      await expect(menu.getByRole('menuitem', { name: 'Alertes' })).toBeEnabled();
      await expect(menu.getByRole('menuitem')).toHaveCount(4);
      await expect(menu.getByRole('menuitem', { name: 'Afficher les informations' })).toBeEnabled();
      await expect(menu.getByRole('menuitem', { name: 'Lettre d’affectation' })).toBeDisabled();
      await expect(menu.getByRole('menuitem', { name: 'Supprimer le contrat…' })).toBeEnabled();
      await activate(actions);
      await expect(menu).toBeHidden();

      const assignedCard = page.locator('.contracts-row').filter({ hasText: 'Paul Louis' });
      const assignedDossier = assignedCard.getByRole('button', { name: 'Filtrer par dossier' });
      await expect(assignedDossier).toContainText('Campagne');
      await activate(assignedCard.getByRole('button', { name: 'Changer de dossier' }));
      await expect(picker.getByRole('button', { name: 'Retirer du dossier Campagne' })).toBeEnabled();
      await activate(picker.getByRole('button', { name: 'Fermer', exact: true }));
      await expect(assignedCard.locator('.contracts-main').getByRole('button', { name: 'Saisie' })).toBeVisible();
      await expect(assignedCard.locator('.contracts-actions').getByRole('button', { name: 'Filtrer par dossier' })).toBeVisible();
      await expect(assignedCard.getByText('1 alerte', { exact: true })).toBeVisible();
      await expect(assignedCard.getByText('9876543210', { exact: true })).toBeVisible();
      const layout = (row: Locator) => row.evaluate(element => {
        const job = element.querySelector('.contracts-top-meta')!.getBoundingClientRect();
        const [nif, ninu] = Array.from(element.querySelectorAll('.contracts-ids strong'), number => number.getBoundingClientRect());
        return {
          sameLine: nif.top < job.bottom && nif.bottom > job.top,
          aligned: Math.abs(nif.top - ninu.top) < 1 && nif.right < ninu.left,
          fits: element.scrollWidth <= element.clientWidth + 1
        };
      });
      await expect.poll(() => layout(assignedCard)).toEqual({ sameLine: !touch, aligned: true, fits: true });
      if (!touch) {
        await page.setViewportSize({ width: 1024, height: 900 });
        await expect.poll(() => layout(card)).toEqual({ sameLine: true, aligned: true, fits: true });
        await expect.poll(() => layout(assignedCard)).toEqual({ sameLine: false, aligned: true, fits: true });
        await page.setViewportSize({ width: 1440, height: 900 });
      }
      const assignedActions = assignedCard.getByRole('button', { name: 'Actions autorisées' });
      await activate(assignedActions);
      await expect(menu.getByRole('menuitem', { name: 'Alertes (1)', exact: true })).toBeEnabled();
      await expect(menu.getByRole('menuitem')).toHaveCount(4);
      for (const name of ['Attribuer à un dossier', 'Créer un dossier…', 'Retirer du dossier']) {
        await expect(menu.getByRole('menuitem', { name })).toHaveCount(0);
      }
      await activate(assignedActions);
      await expect(menu).toBeHidden();
      await activate(tags);
      await expect(menu.getByText('Tags du contrat')).toBeVisible();
      await activate(tags);
      await expect(menu).toBeHidden();

      await activate(card.getByRole('checkbox'));
      if (!touch) {
        await card.getByText('Marie Jean', { exact: true }).click({ button: 'right' });
        await expect(menu.getByRole('menuitem', { name: 'Attribuer à un dossier' })).toBeVisible();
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
      for (const trigger of [button('Gérer les tags de la sélection'), button('Exporter la sélection')]) {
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
