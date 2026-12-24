/**
 * scoutHelpers.mjs
 * Fonctions utilitaires partagées par les scènes de repérage visuel Passe 1 (--scout).
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  installStrictLocalhostFirewall,
  buildSessionInitScript,
} from './captureFirewallAndServer.mjs';
import { GUIDE_CURSOR_INIT_SCRIPT } from './captureCursorOverlay.mjs';

/** Ouvre un contexte Chromium anonyme avec pare-feu strict port 5177 installé avant navigation. */
export async function openScoutContext(browser, netStats, { theme, lang = 'fr', viewport }) {
  const context = await browser.newContext({
    storageState: undefined,
    viewport: viewport || { width: 1280, height: 720 },
    deviceScaleFactor: 2,
    colorScheme: theme,
    locale: lang === 'br' ? 'pt-BR' : 'fr-FR',
  });
  await installStrictLocalhostFirewall(context, netStats);
  await context.addInitScript(buildSessionInitScript({ theme, lang }));
  await context.addInitScript(GUIDE_CURSOR_INIT_SCRIPT);
  const page = await context.newPage();
  return { context, page };
}

/** Relève les métriques de débordement, chevauchement d'en-tête et présence des contrôles clés. */
export async function measureScoutPage(page, label) {
  return page.evaluate((tag) => {
    const docOverflowX = Math.round(document.documentElement.scrollWidth - window.innerWidth);
    const header = document.querySelector('header');
    const hRect = header ? header.getBoundingClientRect() : null;
    const clippedItems = [];
    const overlaps = [];
    if (header && hRect) {
      const boxes = [];
      for (const el of header.querySelectorAll('button, a')) {
        if (el.closest('.absolute, .fixed')) continue;
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) continue;
        const name = (el.textContent || el.getAttribute('title') || 'btn').trim().slice(0, 22);
        if (r.right > hRect.right + 2 || r.bottom > hRect.bottom + 2) clippedItems.push(name);
        for (const prev of boxes) {
          const sameRow = Math.abs(prev.r.top - r.top) < 12;
          const horizOverlap = prev.r.right > r.left + 2 && r.right > prev.r.left + 2;
          if (sameRow && horizOverlap && !prev.el.contains(el) && !el.contains(prev.el)) {
            overlaps.push(`${prev.name}<>${name}`);
          }
        }
        boxes.push({ el, r, name });
      }
    }
    return {
      label: tag,
      viewport: `${window.innerWidth}x${window.innerHeight}`,
      docOverflowX,
      headerHeightPx: hRect ? Math.round(hRect.height) : 0,
      headerOverflowX: header ? Math.round(header.scrollWidth - header.clientWidth) : 0,
      clippedItems,
      overlaps,
      fanionsCount: document.querySelectorAll('nav[aria-label="Bandeirolas Studio"]').length,
      hasCompass: Boolean(document.querySelector('[data-testid="guide-compass-btn"]')),
    };
  }, label);
}

/** Capture une vue PNG de repérage dans `.tmp-guide-scout/` et enregistre son diagnostic. */
export async function snapScout(page, outDir, name, diagnostics, opts = {}) {
  fs.mkdirSync(outDir, { recursive: true });
  await page.waitForTimeout(opts.waitMs ?? 350);
  await page.screenshot({ path: path.join(outDir, `${name}.png`), fullPage: Boolean(opts.fullPage) });
  diagnostics.push(await measureScoutPage(page, name));
  console.log(`  [SCOUT] ${name}.png`);
}

/** Vérifie si un identifiant de scène correspond au filtre `--only=`. */
export function shouldRunScout(onlySet, id) {
  return !onlySet || onlySet.has(id);
}
