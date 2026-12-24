/**
 * scoutEleveAndGuideScenes.mjs
 * Passe 1 (--scout) : captures de la Vue Élève (`?demo=1&mode=eleve`), `⚙️ Réglages`,
 * Modale Guide Interactif (`CantadorGuideModal`) et contrôles Responsive Tablette / Mobile.
 */
import { CANTADOR_BASE_URL } from './captureFirewallAndServer.mjs';
import { openScoutContext, snapScout, shouldRunScout } from './scoutHelpers.mjs';

/** Capture les 5 volets Élève, Réglages et les 3 vues du Guide Interactif pour un thème. */
export async function runScoutEleveAndGuideScenes(browser, netStats, { theme, outDir, onlySet, diagnostics }) {
  const { context, page } = await openScoutContext(browser, netStats, {
    theme,
    viewport: { width: 1280, height: 720 },
  });
  try {
    await page.goto(`${CANTADOR_BASE_URL}/?demo=1&mode=eleve&theme=${theme}&lang=fr`, { waitUntil: 'domcontentloaded' });
    await page.locator('header').waitFor({ state: 'visible', timeout: 15000 });
    await page.waitForTimeout(700);

    if (shouldRunScout(onlySet, 'eleve-volets')) {
      await snapScout(page, outDir, `eleve-1-fiche-${theme}`, diagnostics, { fullPage: true });

      const tabBtns = page.locator('main > div > div.flex.flex-wrap button');
      await tabBtns.nth(1).click();
      await page.waitForTimeout(550);
      await snapScout(page, outDir, `eleve-2-karaoke-${theme}`, diagnostics);

      const stepBtn = page.getByRole('button', { name: /Pas-à-pas|Passo a passo/i }).first();
      if (await stepBtn.isVisible().catch(() => false)) {
        await stepBtn.click();
        await page.waitForTimeout(450);
        await snapScout(page, outDir, `eleve-2b-accordeur-lent-${theme}`, diagnostics);
      }

      await tabBtns.nth(2).click();
      await page.waitForTimeout(450);
      await snapScout(page, outDir, `eleve-3-diction-${theme}`, diagnostics, { fullPage: true });

      await tabBtns.nth(3).click();
      await page.waitForTimeout(450);
      await snapScout(page, outDir, `eleve-4-ambitus-${theme}`, diagnostics);

      await tabBtns.nth(4).click();
      await page.waitForTimeout(450);
      await snapScout(page, outDir, `eleve-5-jeux-${theme}`, diagnostics);

      const regBtn = page.locator('header button').filter({ hasText: /Micro|Réglages|Ajustes|Fone/i }).first();
      if (await regBtn.isVisible().catch(() => false)) {
        await regBtn.click();
        await page.waitForTimeout(450);
        await snapScout(page, outDir, `eleve-reglages-${theme}`, diagnostics);
      }
    }

    if (shouldRunScout(onlySet, 'guide-modal')) {
      const compassBtn = page.locator('[data-testid="guide-compass-btn"]');
      await compassBtn.click();
      await page.locator('[data-testid="cantador-guide-modal"]').waitFor({ state: 'visible', timeout: 8000 });
      const modal = page.locator('[data-testid="cantador-guide-modal"]');

      await modal.locator('aside button').first().click();
      await page.waitForTimeout(350);
      await snapScout(page, outDir, `guide-panorama-${theme}`, diagnostics);

      await modal.locator('aside button').nth(2).click();
      await page.waitForTimeout(350);
      await snapScout(page, outDir, `guide-pole2-melodia-${theme}`, diagnostics);

      await modal.locator('aside button').nth(5).click();
      await page.waitForTimeout(350);
      await snapScout(page, outDir, `guide-pole5-ponts-${theme}`, diagnostics);

      await page.keyboard.press('Escape');
    }
  } finally {
    await context.close();
  }
}

/** Contrôle responsive Tablette (768x1024) et Mobile (390x844) en mode clair. */
export async function runScoutResponsiveScenes(browser, netStats, { outDir, onlySet, diagnostics }) {
  if (!shouldRunScout(onlySet, 'responsive')) return;

  const tablet = await openScoutContext(browser, netStats, {
    theme: 'light',
    viewport: { width: 768, height: 1024 },
  });
  try {
    await tablet.page.goto(`${CANTADOR_BASE_URL}/?demo=1&theme=light&lang=fr&livret=structure`, { waitUntil: 'domcontentloaded' });
    await tablet.page.locator('header').waitFor({ state: 'visible', timeout: 15000 });
    await snapScout(tablet.page, outDir, 'responsive-tablet-studio-light', diagnostics);

    await tablet.page.goto(`${CANTADOR_BASE_URL}/?demo=1&mode=eleve&theme=light&lang=fr`, { waitUntil: 'domcontentloaded' });
    await tablet.page.locator('header').waitFor({ state: 'visible', timeout: 15000 });
    await snapScout(tablet.page, outDir, 'responsive-tablet-eleve-light', diagnostics);
  } finally {
    await tablet.context.close();
  }

  const mobile = await openScoutContext(browser, netStats, {
    theme: 'light',
    viewport: { width: 390, height: 844 },
  });
  try {
    await mobile.page.goto(`${CANTADOR_BASE_URL}/?demo=1&mode=eleve&theme=light&lang=fr`, { waitUntil: 'domcontentloaded' });
    await mobile.page.locator('header').waitFor({ state: 'visible', timeout: 15000 });
    await snapScout(mobile.page, outDir, 'responsive-mobile-eleve-light', diagnostics);

    await mobile.page.locator('[data-testid="guide-compass-btn"]').click();
    await mobile.page.locator('[data-testid="cantador-guide-modal"]').waitFor({ state: 'visible', timeout: 8000 });
    await snapScout(mobile.page, outDir, 'responsive-mobile-guide-light', diagnostics);
  } finally {
    await mobile.context.close();
  }
}
