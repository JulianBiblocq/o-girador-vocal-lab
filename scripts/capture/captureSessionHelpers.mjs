/**
 * captureSessionHelpers.mjs
 * Utilitaires partagés du Studio HD Lot 5B : contexte anonyme strict 5177, capture .webp 1280x720
 * (deviceScaleFactor: 2 -> Lanczos) et enregistrement de boucles .webm VP9 30 fps via CDP Screencast.
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  CANTADOR_BASE_URL,
  installStrictLocalhostFirewall,
  buildSessionInitScript,
} from './captureFirewallAndServer.mjs';
import { GUIDE_CURSOR_INIT_SCRIPT, smoothMoveCursor } from './captureCursorOverlay.mjs';
import { encodeWebp1280, encodeWebmVp9 } from './ffmpegEncoder.mjs';

export const HD_VIEWPORT = { width: 1280, height: 720 };

/** Ouvre un contexte Chromium vierge (locale fr-FR unifiée avec Sequenciador, zéro compte). */
export async function openHdContext(browser, netStats, { theme, deviceScaleFactor = 2 }) {
  const context = await browser.newContext({
    storageState: undefined,
    viewport: HD_VIEWPORT,
    deviceScaleFactor,
    colorScheme: theme,
    locale: 'fr-FR',
  });
  await installStrictLocalhostFirewall(context, netStats);
  await context.addInitScript(buildSessionInitScript({ theme, lang: 'fr' }));
  await context.addInitScript(GUIDE_CURSOR_INIT_SCRIPT);
  const page = await context.newPage();
  const cursor = { x: 640, y: 360 };
  return { context, page, cursor };
}

/** Ouvre Cantador en mode démo Studio sur un livret précis. */
export async function bootDemoStudio(page, theme, livret = 'structure') {
  await page.goto(
    `${CANTADOR_BASE_URL}/?demo=1&theme=${theme}&lang=fr&livret=${livret}`,
    { waitUntil: 'domcontentloaded' }
  );
  await page.locator('header').waitFor({ state: 'visible', timeout: 15000 });
  await page.waitForTimeout(750);
}

/** Ouvre Cantador en mode démo Vue Élève (`?demo=1&mode=eleve`). */
export async function bootDemoEleve(page, theme) {
  await page.goto(
    `${CANTADOR_BASE_URL}/?demo=1&mode=eleve&theme=${theme}&lang=fr`,
    { waitUntil: 'domcontentloaded' }
  );
  await page.locator('header').waitFor({ state: 'visible', timeout: 15000 });
  await page.waitForTimeout(700);
}

/** Ferme les menus déroulants d'en-tête via l'événement Cordel dédié. */
export async function closeHeaderPopovers(page) {
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('cordel-close-popovers')));
  await page.waitForTimeout(140);
}

/** Ferme la modale supérieure active (Escape + bouton X de secours). */
export async function closeTopModal(page) {
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  const closeBtn = page.locator('.fixed.inset-0 button:has(svg.lucide-x)').last();
  if (await closeBtn.isVisible().catch(() => false)) {
    await closeBtn.click();
    await page.waitForTimeout(200);
  }
}

/** Clique un bouton d'en-tête correspondant au motif donné. */
export async function clickHeaderButton(page, matcher) {
  await closeHeaderPopovers(page);
  const btn = page.locator('header button').filter({ hasText: matcher }).first();
  if (await btn.isVisible().catch(() => false)) {
    await btn.click();
    await page.waitForTimeout(280);
    return true;
  }
  return false;
}

/** Positionne le curseur vectoriel Cordel au centre (ou décalé) d'un élément visible. */
export async function pointCursorAt(page, cursor, locator, opts = {}) {
  const { durationMs = 160, offsetX = 0, offsetY = 0 } = opts;
  const target = locator.first();
  if (!(await target.isVisible().catch(() => false))) return false;
  const box = await target.boundingBox();
  if (!box) return false;
  await page.evaluate(() => window.__setGuideCursorVisible?.(true));
  const tx = box.x + box.width / 2 + offsetX;
  const ty = box.y + box.height / 2 + offsetY;
  await smoothMoveCursor(page, cursor, tx, ty, durationMs);
  return true;
}

/** Capture une image fixe HD 1280x720 en .webp (Lanczos) puis supprime le PNG temporaire. */
export async function snapHdWebp(page, ffmpegBin, outDir, tmpDir, cardId, theme, showCursor = true) {
  await page.evaluate((vis) => window.__setGuideCursorVisible?.(vis), showCursor);
  await page.waitForTimeout(180);
  const pngPath = path.join(tmpDir, `${cardId}-${theme}.png`);
  const outWebp = path.join(outDir, `${cardId}-${theme}.webp`);
  await page.screenshot({ path: pngPath, type: 'png' });
  encodeWebp1280(ffmpegBin, pngPath, outWebp, 84);
  if (fs.existsSync(pngPath)) fs.unlinkSync(pngPath);
  const kb = (fs.statSync(outWebp).size / 1024).toFixed(1);
  console.log(`  [WEBP] ${cardId}-${theme}.webp (${kb} Ko)`);
}

/** Enregistre une boucle vidéo muette .webm VP9 1280x720 à 30 fps (durée 5,5–7,5 s). */
export async function recordHdLoop(
  browser,
  ffmpegBin,
  netStats,
  outDir,
  tmpDir,
  cardId,
  theme,
  setupFn,
  actionFn,
  durationMs = 6400
) {
  const framesDir = fs.mkdtempSync(path.join(tmpDir, `vid-${cardId}-${theme}-`));
  const { context, page, cursor } = await openHdContext(browser, netStats, {
    theme,
    deviceScaleFactor: 1,
  });
  const fps = 30;
  const totalOutFrames = Math.round((durationMs / 1000) * fps);
  const captured = [];

  try {
    await setupFn(page, cursor);
    await page.evaluate(() => window.__setGuideCursorVisible?.(true));
    await page.waitForTimeout(200);

    const cdp = await context.newCDPSession(page);
    const startMs = performance.now();
    const first = await cdp.send('Page.captureScreenshot', { format: 'jpeg', quality: 92 });
    captured.push({ relMs: 0, buf: Buffer.from(first.data, 'base64') });

    cdp.on('Page.screencastFrame', (evt) => {
      const relMs = Math.max(0, performance.now() - startMs);
      captured.push({ relMs, buf: Buffer.from(evt.data, 'base64') });
      cdp.send('Page.screencastFrameAck', { sessionId: evt.sessionId }).catch(() => {});
    });

    await cdp.send('Page.startScreencast', {
      format: 'jpeg',
      quality: 92,
      maxWidth: 1280,
      maxHeight: 720,
      everyNthFrame: 1,
    });

    await actionFn(page, cursor);

    const elapsedMs = performance.now() - startMs;
    if (elapsedMs < durationMs) {
      await page.waitForTimeout(Math.round(durationMs - elapsedMs));
    }
    await cdp.send('Page.stopScreencast').catch(() => {});
    await cdp.detach().catch(() => {});
  } finally {
    await context.close();
  }

  let srcIdx = 0;
  for (let k = 0; k < totalOutFrames; k++) {
    const targetMs = (k / fps) * 1000;
    while (srcIdx + 1 < captured.length && captured[srcIdx + 1].relMs <= targetMs) {
      srcIdx++;
    }
    const frameFile = path.join(framesDir, `frame_${String(k).padStart(4, '0')}.jpg`);
    fs.writeFileSync(frameFile, captured[srcIdx].buf);
  }

  const outWebm = path.join(outDir, `${cardId}-${theme}.webm`);
  encodeWebmVp9(ffmpegBin, framesDir, outWebm, fps);
  fs.rmSync(framesDir, { recursive: true, force: true });
  const kb = (fs.statSync(outWebm).size / 1024).toFixed(1);
  console.log(
    `  [WEBM] ${cardId}-${theme}.webm (${kb} Ko · ${captured.length} trames -> ${(durationMs / 1000).toFixed(1)}s @ 30fps)`
  );
}
