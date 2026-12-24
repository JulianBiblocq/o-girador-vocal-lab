/**
 * hdStillScenesCore.mjs
 * Captures HD définitives (.webp 1280x720) des 6 fiches statiques cœur :
 * ca-01 (Structure), ca-05 (Cherche-Notes Arbitre), ca-06 (Accords MIDI & Lexique),
 * ca-07 (Mon Ambitus), ca-10 (Partition 2 portées & Tablature 4E), ca-11 (Packs Cloud & Export).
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

const CORE_STILL_IDS = ['ca-01', 'ca-05', 'ca-06', 'ca-07', 'ca-10', 'ca-11'];

async function captureStudioCoreStills(page, cursor, ffmpegBin, outDir, tmpDir, theme, wanted) {
  // ca-01 : Livret 1 Structure, Conducteur 12 blocs Puxador/Coro & paramètres du motif
  if (wanted.includes('ca-01')) {
    await bootDemoStudio(page, theme, 'structure');
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(300);
    const conductorCard = page.locator('button').filter({ hasText: /Puxador|Coro/i }).first();
    await pointCursorAt(page, cursor, conductorCard, { offsetX: 16, offsetY: 10 });
    await snapHdWebp(page, ffmpegBin, outDir, tmpDir, 'ca-01', theme, true);
  }

  // ca-10 : Partition 2 portées & Tablature 4E (modale Atelier Papier -> onglet Partitions)
  if (wanted.includes('ca-10')) {
    if (!wanted.includes('ca-01')) await bootDemoStudio(page, theme, 'structure');
    if (await clickHeaderButton(page, /Sync|Salvar/i)) {
      const scoresItem = page.locator('header button').filter({ hasText: /Partitions|Partituras|MuseScore/i }).first();
      if (await scoresItem.isVisible().catch(() => false)) {
        await scoresItem.click();
        await page.waitForTimeout(650);
        const printBtn = page.locator('.fixed.inset-0 button').filter({ hasText: /Imprimer A4|Exporter MuseScore/i }).first();
        await pointCursorAt(page, cursor, printBtn, { offsetX: 12, offsetY: 2 });
        await snapHdWebp(page, ffmpegBin, outDir, tmpDir, 'ca-10', theme, true);
        await closeTopModal(page);
      }
    }
  }

  // ca-11 : Menu Sync & Export (Sauvegarde, Pack Toada Cloud, WAV, restauration)
  if (wanted.includes('ca-11')) {
    if (!wanted.includes('ca-01') && !wanted.includes('ca-10')) {
      await bootDemoStudio(page, theme, 'structure');
    }
    await page.evaluate(() => window.scrollTo(0, 0));
    if (await clickHeaderButton(page, /Sync|Salvar/i)) {
      const saveBtn = page.locator('header button').filter({ hasText: /Sauvegarder|Ctrl\+S/i }).first();
      await pointCursorAt(page, cursor, saveBtn, { offsetX: 48, offsetY: 2 });
      await snapHdWebp(page, ffmpegBin, outDir, tmpDir, 'ca-11', theme, true);
      await closeHeaderPopovers(page);
    }
  }

  // ca-05 : Livret 4 Piano Roll + tiroir Cherche-Notes Arbitre & bijection syllabique
  if (wanted.includes('ca-05') || wanted.includes('ca-06')) {
    await bootDemoStudio(page, theme, 'melodia');
    await page.waitForTimeout(500);
  }

  if (wanted.includes('ca-05')) {
    const arbiterBtn = page.getByRole('button', { name: /Cherche-Notes|Busca-Notas/i }).first();
    if (await arbiterBtn.isVisible().catch(() => false)) {
      await arbiterBtn.click();
      await page.waitForTimeout(450);
    }
    await pointCursorAt(page, cursor, arbiterBtn, { offsetX: 12, offsetY: 8 });
    await snapHdWebp(page, ffmpegBin, outDir, tmpDir, 'ca-05', theme, true);
    if (await arbiterBtn.isVisible().catch(() => false)) {
      await arbiterBtn.click();
      await page.waitForTimeout(250);
    }
  }

  // ca-06 : Grille d'accords MIDI (`Dm`, `Gm`, `A7`) + modale Lexique culturel & QCM
  if (wanted.includes('ca-06')) {
    const chordsBtn = page.getByRole('button', { name: /Accords|Acordes/i }).first();
    if (await chordsBtn.isVisible().catch(() => false)) {
      await chordsBtn.click();
      await page.waitForTimeout(350);
    }
    if (await clickHeaderButton(page, /Sync|Salvar/i)) {
      const lexItem = page.locator('header button').filter({ hasText: /Lexique|Léxico/i }).first();
      if (await lexItem.isVisible().catch(() => false)) {
        await lexItem.click();
        await page.waitForTimeout(500);
        const termBtn = page.locator('.fixed.inset-0 button').filter({ hasText: /Quiz|QCM|Ajouter|Fermer/i }).first();
        await pointCursorAt(page, cursor, termBtn, { offsetX: 10, offsetY: 4 });
        await snapHdWebp(page, ffmpegBin, outDir, tmpDir, 'ca-06', theme, true);
        await closeTopModal(page);
      }
    }
  }
}

/** Exécute les captures HD .webp des fiches ca-01, ca-05, ca-06, ca-07, ca-10, ca-11 pour un thème. */
export async function captureHdCoreStills(browser, ffmpegBin, netStats, { theme, outDir, tmpDir, onlySet }) {
  const wanted = CORE_STILL_IDS.filter((id) => !onlySet || onlySet.has(id));
  if (wanted.length === 0) return;

  const studioWanted = wanted.filter((id) => id !== 'ca-07');
  if (studioWanted.length > 0) {
    const { context, page, cursor } = await openHdContext(browser, netStats, {
      theme,
      deviceScaleFactor: 2,
    });
    try {
      await captureStudioCoreStills(page, cursor, ffmpegBin, outDir, tmpDir, theme, studioWanted);
    } finally {
      await context.close();
    }
  }

  // ca-07 : Vue Élève -> Atelier Mon Ambitus & jauge de compatibilité démo
  if (wanted.includes('ca-07')) {
    const { context, page, cursor } = await openHdContext(browser, netStats, {
      theme,
      deviceScaleFactor: 2,
    });
    try {
      await bootDemoEleve(page, theme);
      const ambitusTab = page.locator('main button').filter({ hasText: /Ambitus|Âmbito/i }).first();
      await ambitusTab.click();
      await page.waitForTimeout(550);
      await page.evaluate(() => window.scrollTo(0, 118));
      await page.waitForTimeout(250);
      const actionBtn = page.locator('main button').filter({ hasText: /Balayage Bas|Étape 2/i }).first();
      await pointCursorAt(page, cursor, actionBtn, { offsetX: 24, offsetY: 2 });
      await snapHdWebp(page, ffmpegBin, outDir, tmpDir, 'ca-07', theme, true);
    } finally {
      await context.close();
    }
  }
}
