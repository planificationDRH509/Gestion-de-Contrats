import { expect, test, type Locator } from '@playwright/test';
import { getFiscalYearForDate } from '../../src/lib/contractDateFilters';

async function checkErrors(position: Locator, assignment: Locator) {
  await expect(position).toHaveText('Medecin de securite');
  await expect(assignment).toHaveText('Hopital Sainte-Marie');
  await expect(position.locator('.contract-spelling-error')).toHaveText(['Medecin', 'securite']);
  await expect(assignment.locator('.contract-spelling-error')).toHaveText(['Hopital']);
  for (const field of [position, assignment]) {
    await expect.poll(() => field.evaluate(element => {
      const errors = [...element.querySelectorAll('.contract-spelling-error')];
      return errors.length > 0 && errors.every(word => {
        const color = getComputedStyle(word).color;
        const [red, green, blue] = color.match(/\d+/g)!.map(Number);
        return color !== getComputedStyle(element).color && red > green && red > blue;
      });
    })).toBe(true);
  }
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(fiscalYear => {
    Object.defineProperty(navigator, 'onLine', { get: () => false });
    const workspaceId = 'workspace_default';
    const now = new Date().toISOString();
    const user = { id: 'test', name: 'Test', username: 'admin', role: 'admin', workspaceId, taskSessionToken: 'fixture' };
    const applicants = Array.from({ length: 5 }, (_, i) => ({
      workspaceId, id: '123-456-780-' + i, nif: '123-456-780-' + i, firstName: 'Marie',
      lastName: 'TEST' + i, gender: 'Femme', address: 'Delmas', createdAt: now, updatedAt: now, createdBy: user.id
    }));
    const contracts = applicants.map((person, i) => ({
      ...person, id: 'card-' + i, applicantId: person.id, status: 'saisie', salaryNumber: 35000,
      durationMonths: 6, annee_fiscale: fiscalYear, position: i ? 'Médecin de sécurité' : 'Medecin de securite',
      assignment: i ? 'Hôpital Sainte-Marie' : 'Hopital Sainte-Marie'
    }));
    contracts[4].position = 'Agent de Protocole II';
    contracts[4].assignment = 'Centre de Santé de Bas-Fond Philomène';
    localStorage.setItem('contribution_auth', JSON.stringify(user));
    localStorage.setItem('contribution_last_activity', String(Date.now()));
    localStorage.setItem('contribution_local_db', JSON.stringify({
      contracts, applicants, syncMetadata: { [workspaceId]: { snapshotVersion: 1, lastFullSyncedAt: now, lastSyncedAt: now } }
    }));
    localStorage.setItem('contribution_salary_grid_v1:remote', JSON.stringify([{
      id: 'medecin', masculine: 'Medecin de securite', feminine: 'Medecin de securite',
      active: true, category: 'Soins', jobType: 'Universitaire', aliases: [], salaries: [35000, 42000]
    }]));
    localStorage.setItem('contribution_suggestions_db:' + workspaceId + ':positions', '[]');
    localStorage.setItem('contribution_suggestions_db:' + workspaceId + ':institutions', '[]');
  }, getFiscalYearForDate(new Date()));
  await page.route('**/*.supabase.co/**', route => route.abort('internetdisconnected'));
});

test('un clic sur un mot rouge propose la correction en premier et conserve le salaire', async ({ page }) => {
  await page.goto('http://127.0.0.1:5179/app/contrats');
  const card = page.locator('.contracts-row').filter({ hasText: 'TEST0' });
  const correct = page.locator('.contracts-row').filter({ hasText: 'TEST1' });
  const position = card.locator('[data-contract-field="position"]');
  const assignment = card.locator('[data-contract-field="assignment"]');
  const salary = card.locator('.contract-card-pay strong');
  await checkErrors(position, assignment);
  await expect(correct.locator('[data-contract-field="position"]')).toHaveText('Médecin de sécurité');
  await expect(correct.locator('[data-contract-field="assignment"]')).toHaveText('Hôpital Sainte-Marie');
  await expect(correct.locator('.contract-spelling-error')).toHaveCount(0);

  await assignment.locator('.contract-spelling-error').click();
  const hospital = page.getByRole('listbox', { name: 'Affectation' }).getByRole('option').first();
  await expect(hospital).toContainText('Hôpital Sainte-Marie');
  await expect(card.getByRole('textbox', { name: 'Affectation' })).toHaveValue('Hopital Sainte-Marie');
  await hospital.click();
  await expect(card.getByRole('textbox', { name: 'Affectation' })).toHaveValue('Hôpital Sainte-Marie');
  await card.hover();
  await card.getByRole('button', { name: 'Annuler', exact: true }).click();
  await checkErrors(position, assignment);

  await position.locator('.contract-spelling-error').last().click();
  const input = card.getByRole('textbox', { name: 'Poste' });
  const choices = page.getByRole('listbox', { name: 'Poste' }).getByRole('option');
  await expect(input).toHaveValue('Medecin de securite');
  await expect(choices.first()).toContainText('Médecin de sécurité');
  await expect(choices.first()).not.toContainText('HTG');
  await expect(choices.nth(1)).toContainText(/42\D?000/);
  await choices.first().click();
  await expect(input).toHaveValue('Médecin de sécurité');
  await expect(salary).toHaveText('35,000.00');
  await card.hover();
  await card.getByRole('button', { name: 'Valider', exact: true }).click();
  await expect(position).toHaveText('Médecin de sécurité');
  await expect(position.locator('.contract-spelling-error')).toHaveCount(0);
  await expect(salary).toHaveText('35,000.00');
  await page.reload();
  await expect(position).toHaveText('Médecin de sécurité');
  await expect(salary).toHaveText('35,000.00');
  await expect(assignment.locator('.contract-spelling-error')).toHaveText('Hopital');
});

test('les mots fautifs restent rouges et en lecture seule sur téléphone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('http://127.0.0.1:5179/app/contrats');
  const card = page.locator('.mobile-contract').filter({ hasText: 'TEST0' });
  const correct = page.locator('.mobile-contract').filter({ hasText: 'TEST1' });
  await card.locator('.mobile-contract-toggle').click();
  await checkErrors(card.locator('.mobile-contract-post'), card.locator('.mobile-contract-detail dd').first());
  await expect(card.locator('input, textarea, select')).toHaveCount(0);
  await correct.locator('.mobile-contract-toggle').click();
  await expect(correct).toContainText('Hôpital Sainte-Marie');
  await expect(correct.locator('.contract-spelling-error')).toHaveCount(0);
});

test('les majuscules superflues sont signalées en préservant le niveau et les noms propres', async ({ page }) => {
  await page.goto('http://127.0.0.1:5179/app/contrats');
  const card = page.locator('.contracts-row').filter({ hasText: 'TEST4' });
  await expect(card.locator('.contract-spelling-error')).toHaveText(['Protocole', 'Santé']);
  // Le défilement ferme l’éditeur. Afficher la carte avant de cliquer sur le mot.
  await card.scrollIntoViewIfNeeded();
  await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  for (const [word, name, expected] of [
    ['Protocole', 'Poste', 'Agent de protocole II'],
    ['Santé', 'Affectation', 'Centre de santé de Bas-Fond Philomène']
  ]) {
    await card.locator('.contract-spelling-error').filter({ hasText: word }).click();
    const first = page.getByRole('listbox', { name }).getByRole('option').first();
    await expect(first.locator('.autocomplete-item-label')).toHaveText(expected);
    await first.click();
    await expect(card.getByRole('textbox', { name })).toHaveValue(expected);
    await card.getByRole('button', { name: 'Annuler', exact: true }).click();
  }
});
