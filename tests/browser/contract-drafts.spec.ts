import { expect, test } from '@playwright/test';
import { LEGACY_DRAFT, type DraftRegistry } from '../../src/lib/drafts';
import { LEGACY_MINISTER } from '../../src/lib/ministers';

test('saves drafts, selects the current draft and prints mixed versions without crossing their styles', async ({ page }) => {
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
      status: 'saisie', duree_contrat: 12, annee_fiscale: '2026-2027', salaire_en_chiffre: 35000,
      titre: 'Agent administratif', lieu_affectation: 'Direction générale', created_at: now, updated_at: now,
      deleted_at: null, contract_tags: [], identification: { prenom: 'Jean', nom: index ? 'NOUVEAU' : 'ANCIEN', sexe: 'Homme', adresse: 'Delmas' }
    }));
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body), headers: { 'content-range': `0-${Array.isArray(body) ? Math.max(0, body.length - 1) : 0}/${Array.isArray(body) ? body.length : 1}` } });
  });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('http://127.0.0.1:5179/app/parametres/draft-html');
  await expect(page.getByLabel('Draft', { exact: true })).toHaveValue(LEGACY_DRAFT.id);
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
  await expect(old).not.toContainText('CONTRAT VERSION DEUX');
  await expect(newer).toContainText('CONTRAT VERSION DEUX');
  await expect(old.locator('.contract-title')).toHaveCSS('font-style', 'normal');
  await expect(newer.locator('.contract-title')).toHaveCSS('font-style', 'italic');
  await expect(old.locator('.contract-title')).toHaveCSS('letter-spacing', 'normal');
  await expect(newer.locator('.contract-title')).toHaveCSS('letter-spacing', '1px');
  await page.emulateMedia({ media: 'print' });
  await expect(newer.locator('.contract-title')).toHaveCSS('font-style', 'italic');
  await expect(old.locator('.contract-title')).toHaveCSS('font-style', 'normal');
  await page.pdf({ path: '/tmp/contribution-mixed-drafts.pdf', preferCSSPageSize: true });
  await page.emulateMedia({ media: 'screen' });
  // Cached versions remain available without another catalogue response.
  await page.route('**/rest/v1/rpc/read_contract_drafts', route => route.abort());
  await page.reload();
  await expect(old).toContainText('CONTRAT DE SERVICE');
  await expect(newer).toContainText('CONTRAT VERSION DEUX');
});
