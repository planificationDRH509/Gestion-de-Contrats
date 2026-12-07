import { expect, test } from '@playwright/test';
import { getFiscalYearForDate } from '../../src/lib/contractDateFilters';

for (const scenario of ['desktop', 'mobile', 'reduced motion']) {
  test(`search updates counts and rows while preserving focus · ${scenario}`, async ({ page }) => {
    const reduced = scenario === 'reduced motion';
    await page.setViewportSize(scenario !== 'desktop' ? { width: 390, height: 844 } : { width: 1440, height: 900 });
    await page.emulateMedia({ reducedMotion: reduced ? 'reduce' : 'no-preference' });
    const now = new Date();
    const workspaceId = 'workspace_default';
    const actor = { id: 'search-user', username: 'test', name: 'Test', role: 'admin', workspaceId, taskSessionToken: 'fixture' };
    const contracts = Array.from({ length: 40 }, (_, i) => ({
      id: String(i), workspaceId, createdBy: actor.id, firstName: i % 4 === 1 ? 'Marie' : 'René', lastName: 'Jean ' + i,
      gender: 'Femme', address: 'Delmas', position: 'Analyste', assignment: 'Direction', status: 'saisie',
      durationMonths: 6, salaryNumber: 30000, nif: String(1234567800 + i), annee_fiscale: getFiscalYearForDate(now),
      createdAt: new Date(+now - i * 60000).toISOString(), updatedAt: now.toISOString()
    }));
    await page.addInitScript(({ actor, contracts }) => {
      Object.defineProperty(navigator, 'onLine', { get: () => false });
      localStorage.setItem('contribution_auth', JSON.stringify(actor));
      localStorage.setItem('contribution_last_activity', String(Date.now()));
      localStorage.setItem('contribution_local_db', JSON.stringify({ contracts }));
    }, { actor, contracts });
    await page.route('**/*.supabase.co/**', route => route.abort('internetdisconnected'));
    await page.goto('http://127.0.0.1:5179/app/contrats');
    const count = page.getByRole('status', { name: 'Nombre de contrats' });
    const search = page.getByRole('searchbox', { name: 'Rechercher par nom, NIF ou NINU' });
    const rows = page.locator('.contracts-row');
    await expect(count).toHaveText('40');
    await expect(count).toHaveAttribute('aria-busy', 'false');
    await expect(rows).toHaveCount(25);
    await search.focus();
    const frames = await count.evaluateHandle(badge => {
      const samples = { counts: [] as number[], rowMovement: false, blank: false };
      const observe = () => {
        const frame = badge.querySelector<HTMLElement>('[data-frame]')?.dataset.frame;
        if (frame) samples.counts.push(Number(frame));
        const rows = document.querySelectorAll('.contracts-row');
        if (!rows.length) samples.blank = true;
        for (const row of rows) {
          if (row.getAnimations().some(a => a instanceof Animation && a.effect instanceof KeyframeEffect
            && a.effect.getKeyframes().some(key => key.translate))) samples.rowMovement = true;
        }
        requestAnimationFrame(observe);
      };
      requestAnimationFrame(observe);
      return samples;
    });
    await search.pressSequentially('Marie', { delay: 15 });
    await expect(count).toHaveText('10');
    await expect(rows).toHaveCount(10);
    await expect(rows.first()).toContainText('Marie');
    await expect(search).toBeFocused();
    if (!reduced) {
      await expect.poll(() => frames.evaluate(s => s.counts.some(n => n > 10 && n < 40))).toBe(true);
      await expect.poll(() => frames.evaluate(s => s.rowMovement)).toBe(true);
    } else {
      expect(await frames.evaluate(s => s.counts)).toEqual([]);
      expect(await frames.evaluate(s => s.rowMovement)).toBe(false);
    }
    expect(await frames.evaluate(s => s.blank)).toBe(false);
    await search.fill('introuvable');
    await expect(page.getByText('Aucun contrat trouvé.', { exact: true })).toBeVisible();
    await expect(count).toHaveText('0');
    await search.fill('');
    await expect(rows).toHaveCount(25);
    await expect(count).toHaveText('40');
    await expect(search).toBeFocused();
    await page.screenshot({ path: '/tmp/contribution-search-motion-' + scenario.replace(' ', '-') + '.png' });
  });
}
