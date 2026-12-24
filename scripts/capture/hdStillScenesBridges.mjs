/**
 * hdStillScenesBridges.mjs
 * Captures HD définitives (.webp 1280x720) des 5 fiches Démo & Ponts Pôle 5 :
 * ca-12 (Démo 1-clic De Norte a Sul), ca-13 (Pont Organizador -> OrganizadorToadaModal),
 * ca-14 (Pont Afinador -> Diapason La4 referencePitchHz), ca-15 (Pont Sequenciador -> Bilan Triple Sync
 * + Accompagnement Batuque), ca-16 (Pont SSO Orquestrador & Vue Élève).
 */
import {
  openHdContext,
  bootDemoStudio,
  bootDemoEleve,
  closeHeaderPopovers,
  closeTopModal,
  clickHeaderButton,
  pointCursorAt,
  snapHdWebp,
} from './captureSessionHelpers.mjs';

const BRIDGE_STILL_IDS = ['ca-12', 'ca-13', 'ca-14', 'ca-15', 'ca-16'];

async function captureStudioBridgeStills(page, cursor, ffmpegBin, outDir, tmpDir, theme, wanted) {
  await bootDemoStudio(page, theme, 'structure');

  // ca-12 : Menu Toadas avec bouton 1-clic « De Norte a Sul » en évidence
  if (wanted.includes('ca-12')) {
    await page.evaluate(() => window.scrollTo(0, 0));
    if (await clickHeaderButton(page, /De Norte a Sul|Toadas/i)) {
      const demoBtn = page.locator('[data-testid="load-demo-toada-btn"]');
      await pointCursorAt(page, cursor, demoBtn, { offsetX: 40, offsetY: 4 });
      await snapHdWebp(page, ffmpegBin, outDir, tmpDir, 'ca-12', theme, true);
      await closeHeaderPopovers(page);
    }
  }

  // ca-13 : Pont Organizador ↔ Cantador -> Modale OrganizadorToadaModal au premier plan (distinct de ca-15)
  if (wanted.includes('ca-13')) {
    await page.evaluate(() => window.scrollTo(0, 0));
    if (await clickHeaderButton(page, /De Norte a Sul|Toadas/i)) {
      const orgBtn = page.locator('header button').filter({ hasText: /Toadas Organizador/i }).first();
      if (await orgBtn.isVisible().catch(() => false)) {
        await orgBtn.click();
        await page.waitForTimeout(550);
        const searchInput = page.locator('.fixed.inset-0 input[type="text"]').first();
        await pointCursorAt(page, cursor, searchInput, { offsetX: 60, offsetY: 16 });
        await snapHdWebp(page, ffmpegBin, outDir, tmpDir, 'ca-13', theme, true);
        await closeTopModal(page);
      }
    }
  }

  // ca-14 : Pont Afinador ↔ Cantador -> Popover Tonalité & Diapason La4 [415–466 Hz]
  if (wanted.includes('ca-14')) {
    await page.evaluate(() => window.scrollTo(0, 0));
    if (await clickHeaderButton(page, /Ré|Dm|Mineur|Menor/i)) {
      const hzInput = page.locator('header input[type="text"], header input[type="number"]').last();
      await pointCursorAt(page, cursor, hzInput, { offsetX: 16, offsetY: 4 });
      await snapHdWebp(page, ffmpegBin, outDir, tmpDir, 'ca-14', theme, true);
      await closeHeaderPopovers(page);
    }
  }

  // ca-15 : Pont Sequenciador ↔ Cantador -> Bilan Triple Sync (/toada_packs & /presets) + Mode Sequenciador
  if (wanted.includes('ca-15')) {
    const toolsAccordion = page.locator('main button').filter({ hasText: /Outils de structure|Ferramentas de estrutura/i }).first();
    if (await toolsAccordion.isVisible().catch(() => false)) {
      await toolsAccordion.click();
      await page.waitForTimeout(320);
    }
    const tripleSyncSection = page.locator('section').filter({ hasText: /Triple Sync|Banque Vocale/i }).first();
    if (await tripleSyncSection.isVisible().catch(() => false)) {
      await tripleSyncSection.scrollIntoViewIfNeeded();
      await page.evaluate(() => window.scrollBy(0, 180));
      await page.waitForTimeout(350);
    }
    const seqBtn = tripleSyncSection.locator('button').filter({ hasText: /Sequenciador/i }).last();
    await pointCursorAt(page, cursor, seqBtn, { offsetX: 24, offsetY: 2 });
    await snapHdWebp(page, ffmpegBin, outDir, tmpDir, 'ca-15', theme, true);
  }
}

/** Exécute les captures HD .webp des fiches ca-12 à ca-16 pour un thème. */
export async function captureHdBridgeStills(browser, ffmpegBin, netStats, { theme, outDir, tmpDir, onlySet }) {
  const wanted = BRIDGE_STILL_IDS.filter((id) => !onlySet || onlySet.has(id));
  if (wanted.length === 0) return;

  const studioWanted = wanted.filter((id) => id !== 'ca-16');
  if (studioWanted.length > 0) {
    const { context, page, cursor } = await openHdContext(browser, netStats, {
      theme,
      deviceScaleFactor: 2,
    });
    try {
      await captureStudioBridgeStills(page, cursor, ffmpegBin, outDir, tmpDir, theme, studioWanted);
    } finally {
      await context.close();
    }
  }

  // ca-16 : Pont SSO Orquestrador (menu avatar écosystème 5 apps) sur Vue Élève (`?mode=eleve`)
  if (wanted.includes('ca-16')) {
    const { context, page, cursor } = await openHdContext(browser, netStats, {
      theme,
      deviceScaleFactor: 2,
    });
    try {
      await bootDemoEleve(page, theme);
      const avatarBtn = page.locator('header button.rounded-full').last();
      if (await avatarBtn.isVisible().catch(() => false)) {
        await avatarBtn.click();
        await page.waitForTimeout(350);
        const orqBtn = page.locator('header button').filter({ hasText: /Orquestrador/i }).first();
        await pointCursorAt(page, cursor, orqBtn, { offsetX: 32, offsetY: 2 });
      }
      await snapHdWebp(page, ffmpegBin, outDir, tmpDir, 'ca-16', theme, true);
    } finally {
      await context.close();
    }
  }
}
