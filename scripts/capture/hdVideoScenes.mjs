/**
 * hdVideoScenes.mjs
 * Tournage HD définitif des 5 boucles vidéo muettes .webm VP9 1280x720 @ 30 fps (durée 6,2–6,8 s) :
 * ca-02 (Cabine), ca-03 (Trim T1 & Slicer), ca-04 (Piano Roll 60 FPS & Melodyne),
 * ca-08 (Letra ao Vivo & Accordeur Vocal Lent), ca-09 (6 Cartes phonétiques PT-BR & Miroir).
 */
import { smoothMoveCursor, clickLocatorCenter } from './captureCursorOverlay.mjs';
import { bootDemoStudio, bootDemoEleve, recordHdLoop } from './captureSessionHelpers.mjs';

const VIDEO_IDS = ['ca-02', 'ca-03', 'ca-04', 'ca-08', 'ca-09'];

async function safeClick(page, cursor, locator, durationMs = 420) {
  if (await locator.first().isVisible().catch(() => false)) {
    await clickLocatorCenter(page, cursor, locator.first(), durationMs);
    return true;
  }
  return false;
}

/** Exécute les 5 tournages vidéo HD .webm pour un thème (`light` ou `dark`). */
export async function captureHdVideoLoops(browser, ffmpegBin, netStats, { theme, outDir, tmpDir, onlySet }) {
  const wanted = VIDEO_IDS.filter((id) => !onlySet || onlySet.has(id));
  if (wanted.length === 0) return;

  // ca-02 : Livret 2 Cabine — bascule Bloc actif / Prise continue, lecture réécoute & bobines A Fita
  if (wanted.includes('ca-02')) {
    await recordHdLoop(
      browser, ffmpegBin, netStats, outDir, tmpDir, 'ca-02', theme,
      async (page, cursor) => {
        await bootDemoStudio(page, theme, 'prise');
        await smoothMoveCursor(page, cursor, 420, 210, 120);
      },
      async (page, cursor) => {
        await page.waitForTimeout(350);
        const contBtn = page.locator('main button').filter({ hasText: /Tout le Puxador|Puxador inteiro/i });
        await safeClick(page, cursor, contBtn, 460);
        await page.waitForTimeout(950);
        const blockBtn = page.locator('main button').filter({ hasText: /Ce pattern seul|Apenas este/i });
        await safeClick(page, cursor, blockBtn, 440);
        await page.waitForTimeout(350);
        const replayBtn = page.locator('main button').filter({ hasText: /Réécouter|Ouvir/i });
        await safeClick(page, cursor, replayBtn, 480);
        await page.waitForTimeout(1600);
        const bpmPlus = page.locator('main button').filter({ hasText: /^\+1$/i });
        await safeClick(page, cursor, bpmPlus, 440);
        await page.waitForTimeout(700);
      },
      6400
    );
  }

  // ca-03 : Livret 3 Calage — ajustement ancre T1 (+/- 10 ms), zoom forme d'onde & ouverture Slicer
  if (wanted.includes('ca-03')) {
    await recordHdLoop(
      browser, ffmpegBin, netStats, outDir, tmpDir, 'ca-03', theme,
      async (page, cursor) => {
        await bootDemoStudio(page, theme, 'calage');
        await smoothMoveCursor(page, cursor, 620, 320, 120);
      },
      async (page, cursor) => {
        await page.waitForTimeout(300);
        const plus10 = page.getByRole('button', { name: /\+10ms/i });
        await safeClick(page, cursor, plus10, 400);
        await page.waitForTimeout(300);
        const minus10 = page.getByRole('button', { name: /-10ms/i });
        await safeClick(page, cursor, minus10, 340);
        await page.waitForTimeout(300);
        const snapT1 = page.getByRole('button', { name: /Auto-caler|Recaler|Voz/i });
        await safeClick(page, cursor, snapT1, 420);
        await page.waitForTimeout(350);
        const slicerBtn = page.getByRole('button', { name: /^Slicer$/i });
        await safeClick(page, cursor, slicerBtn, 460);
        await page.waitForTimeout(2100);
      },
      6500
    );
  }

  // ca-04 : Livret 4 Piano Roll 60 FPS — grille d'accords, outils & curseur Melodyne VariAudio
  if (wanted.includes('ca-04')) {
    await recordHdLoop(
      browser, ffmpegBin, netStats, outDir, tmpDir, 'ca-04', theme,
      async (page, cursor) => {
        await bootDemoStudio(page, theme, 'melodia');
        await page.waitForTimeout(400);
        await smoothMoveCursor(page, cursor, 360, 260, 120);
      },
      async (page, cursor) => {
        await page.waitForTimeout(400);
        const retouchBtn = page.locator('main button').filter({ hasText: /Retoucher|Corrigir|Melodyne/i });
        await safeClick(page, cursor, retouchBtn, 520);
        await page.waitForTimeout(750);
        const chordsBtn = page.getByRole('button', { name: /Accords|Acordes/i });
        await safeClick(page, cursor, chordsBtn, 520);
        await page.waitForTimeout(700);
        const pencilBtn = page.locator('main button[title="Crayon"], main button[title="Lápis"]');
        await safeClick(page, cursor, pencilBtn, 460);
        await smoothMoveCursor(page, cursor, 520, 470, 620);
        await smoothMoveCursor(page, cursor, 840, 420, 720);
        await page.waitForTimeout(900);
      },
      6600
    );
  }

  // ca-08 : Vue Élève — Letra ao Vivo (paliers 75/88/100 %) puis bascule Accordeur Vocal Lent
  if (wanted.includes('ca-08')) {
    await recordHdLoop(
      browser, ffmpegBin, netStats, outDir, tmpDir, 'ca-08', theme,
      async (page, cursor) => {
        await bootDemoEleve(page, theme);
        const karaokeTab = page.locator('main button').filter({ hasText: /Letra ao Vivo|Karaok/i }).first();
        await karaokeTab.click();
        await page.waitForTimeout(550);
        await smoothMoveCursor(page, cursor, 480, 260, 120);
      },
      async (page, cursor) => {
        await page.waitForTimeout(300);
        const tier88 = page.locator('main button').filter({ hasText: /88 %|88%/i });
        await safeClick(page, cursor, tier88, 420);
        await page.waitForTimeout(550);
        const tier100 = page.locator('main button').filter({ hasText: /100 %|100%/i });
        await safeClick(page, cursor, tier100, 400);
        await page.waitForTimeout(550);
        const stepByStep = page.getByRole('button', { name: /Pas-à-pas|Passo a passo/i });
        await safeClick(page, cursor, stepByStep, 480);
        await page.waitForTimeout(700);
        await smoothMoveCursor(page, cursor, 640, 440, 520);
        await page.waitForTimeout(1600);
      },
      6500
    );
  }

  // ca-09 : Vue Élève — 6 Cartes phonétiques PT-BR, surlignage Toada & filtre « Présents dans cette Toada »
  if (wanted.includes('ca-09')) {
    await recordHdLoop(
      browser, ffmpegBin, netStats, outDir, tmpDir, 'ca-09', theme,
      async (page, cursor) => {
        await bootDemoEleve(page, theme);
        const dictionTab = page.locator('main button').filter({ hasText: /Diction|Dicção/i }).first();
        await dictionTab.click();
        await page.waitForTimeout(550);
        await page.evaluate(() => window.scrollTo(0, 110));
        await page.waitForTimeout(250);
        await smoothMoveCursor(page, cursor, 340, 290, 120);
      },
      async (page, cursor) => {
        await page.waitForTimeout(300);
        const card1Title = page.locator('main .grid').getByText(/1\.\s*ão/i).first();
        await safeClick(page, cursor, card1Title, 440);
        await page.waitForTimeout(800);
        await page.evaluate(() => window.scrollTo({ top: 340, behavior: 'smooth' }));
        await page.waitForTimeout(1050);
        await page.evaluate(() => window.scrollTo({ top: 110, behavior: 'smooth' }));
        await page.waitForTimeout(500);
        const card2Title = page.locator('main .grid').getByText(/2\.\s*nh/i).first();
        await safeClick(page, cursor, card2Title, 460);
        await page.waitForTimeout(750);
        const filterBtn = page.locator('main button').filter({ hasText: /Toutes les cartes|Présents|Presentes/i });
        await safeClick(page, cursor, filterBtn, 460);
        await page.waitForTimeout(800);
      },
      6400
    );
  }
}
