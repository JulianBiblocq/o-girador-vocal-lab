/**
 * verifyGuideMediaAndModal.mjs
 * Contrôle qualité automatisé Lot 5B :
 * 1) Audit FFmpeg des 32 fichiers dans `public/guide/` (1280x720, VP9 ~30 fps, durée 5,0–10,0 s).
 * 2) Vérification réelle dans `CantadorGuideModal` (thèmes `light` et `dark`) via la Boussole XiloCompass.
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { CANTADOR_BASE_URL } from './captureFirewallAndServer.mjs';
import { openHdContext } from './captureSessionHelpers.mjs';

function parseDurationSec(stderr) {
  const m = stderr.match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/);
  if (!m) return null;
  return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
}

function inspectSingleMedia(ffmpegBin, filePath, kind) {
  const stat = fs.statSync(filePath);
  const res = spawnSync(ffmpegBin, ['-hide_banner', '-i', filePath], { encoding: 'utf8' });
  const stderr = String(res.stderr || '');
  const dimMatch = stderr.match(/Stream #\d+:\d+.*?Video:.*?(\d{3,4})x(\d{3,4})/);
  const width = dimMatch ? Number(dimMatch[1]) : 0;
  const height = dimMatch ? Number(dimMatch[2]) : 0;
  const isVp9 = /Video:\s*vp9\b/i.test(stderr);
  const isWebp = /Video:\s*webp\b/i.test(stderr);
  const fpsMatch = stderr.match(/(\d+(?:\.\d+)?)\s*(?:fps|tbr)/);
  const fps = fpsMatch ? Number(fpsMatch[1]) : null;
  const durationSec = kind === 'video' ? parseDurationSec(stderr) : null;
  return { sizeBytes: stat.size, width, height, isVp9, isWebp, fps, durationSec };
}

/** Audite tous les médias attendus dans `public/guide/` et affiche le tableau récapitulatif. */
export function auditPublicGuideMedia(ffmpegBin, outDir, manifest, onlySet = null) {
  const targetCards = onlySet ? manifest.filter((c) => onlySet.has(c.id)) : manifest;
  const rows = [];
  const errors = [];
  let totalBytes = 0;

  for (const card of targetCards) {
    const ext = card.kind === 'video' ? 'webm' : 'webp';
    for (const theme of ['light', 'dark']) {
      const filename = `${card.id}-${theme}.${ext}`;
      const fullPath = path.join(outDir, filename);
      if (!fs.existsSync(fullPath)) {
        errors.push(`Manquant : ${filename}`);
        continue;
      }
      const info = inspectSingleMedia(ffmpegBin, fullPath, card.kind);
      totalBytes += info.sizeBytes;
      rows.push({ filename, kind: card.kind, ext, ...info });

      if (info.sizeBytes <= 1024) errors.push(`Taille trop faible : ${filename} (${info.sizeBytes} o)`);
      if (info.width !== 1280 || info.height !== 720) {
        errors.push(`Dimensions invalides : ${filename} (${info.width}x${info.height})`);
      }
      if (card.kind === 'image' && !info.isWebp) errors.push(`Codec non-WebP : ${filename}`);
      if (card.kind === 'video') {
        if (!info.isVp9) errors.push(`Codec non-VP9 : ${filename}`);
        if (!info.fps || info.fps < 28 || info.fps > 32) errors.push(`FPS hors cible : ${filename} (${info.fps})`);
        if (!info.durationSec || info.durationSec < 5.0 || info.durationSec > 10.0) {
          errors.push(`Durée hors [5,0s..10,0s] : ${filename} (${info.durationSec?.toFixed(2)}s)`);
        }
      }
    }
  }

  console.log(`\n=== AUDIT TECHNIQUE public/guide/ (${rows.length} fichiers · ${(totalBytes / 1024 / 1024).toFixed(2)} Mo) ===`);
  for (const r of rows) {
    const dur = r.kind === 'video' ? `${r.durationSec?.toFixed(2)}s @ ${r.fps}fps` : 'fixe';
    console.log(
      `  ✅ ${r.filename.padEnd(20)} | ${r.ext.toUpperCase().padEnd(4)} | ${r.width}x${r.height} | ${dur.padEnd(16)} | ${(r.sizeBytes / 1024).toFixed(1)} Ko`
    );
  }
  if (errors.length > 0) {
    throw new Error(`Audit média échoué :\n  - ${errors.join('\n  - ')}`);
  }
  return { rows, totalBytes };
}

/** Vérifie le chargement réel des 16 fiches dans CantadorGuideModal en thèmes light et dark. */
export async function verifyCantadorGuideModalMedia(browser, netStats, manifest, themes = ['light', 'dark']) {
  const summary = [];
  for (const theme of themes) {
    const { context, page } = await openHdContext(browser, netStats, { theme, deviceScaleFactor: 1 });
    try {
      await page.goto(`${CANTADOR_BASE_URL}/?demo=1&theme=${theme}&lang=fr`, { waitUntil: 'domcontentloaded' });
      await page.locator('[data-testid="guide-compass-btn"]').waitFor({ state: 'visible', timeout: 15000 });
      await page.locator('[data-testid="guide-compass-btn"]').click();
      const modal = page.locator('[data-testid="cantador-guide-modal"]');
      await modal.waitFor({ state: 'visible', timeout: 8000 });

      for (let poleIdx = 1; poleIdx <= 5; poleIdx++) {
        await modal.locator('aside button').nth(poleIdx).click();
        await page.waitForTimeout(250);
        const poleCards = manifest.filter((c) => c.pole === poleIdx);
        for (const card of poleCards) {
          const article = modal.locator(`[data-testid="guide-card-${card.id}"]`);
          await article.scrollIntoViewIfNeeded();
          const result = await article.evaluate(async (el, expectedKind) => {
            const deadline = Date.now() + 8000;
            while (Date.now() < deadline) {
              if (expectedKind === 'image') {
                const img = el.querySelector('img');
                if (img && img.complete && img.naturalWidth === 1280) {
                  return { ok: true, w: img.naturalWidth, h: img.naturalHeight, readyState: null };
                }
              } else {
                const vid = el.querySelector('video');
                if (vid && vid.readyState >= 2 && vid.videoWidth === 1280) {
                  return { ok: true, w: vid.videoWidth, h: vid.videoHeight, readyState: vid.readyState };
                }
                if (vid && vid.readyState === 0) vid.load();
              }
              await new Promise((r) => setTimeout(r, 120));
            }
            const img = el.querySelector('img');
            const vid = el.querySelector('video');
            const hasFallback = !img && !vid;
            return {
              ok: false,
              hasFallback,
              w: img ? img.naturalWidth : vid ? vid.videoWidth : 0,
              h: img ? img.naturalHeight : vid ? vid.videoHeight : 0,
              readyState: vid ? vid.readyState : null,
            };
          }, card.kind);

          if (!result.ok) {
            throw new Error(
              `[CantadorGuideModal ${theme}] Échec chargement ${card.id} (${card.kind}) : ${JSON.stringify(result)}`
            );
          }
          summary.push({ theme, id: card.id, kind: card.kind, ...result });
        }
      }
      console.log(`  ✅ CantadorGuideModal (${theme.toUpperCase()}) : 16/16 fiches chargées (1280x720, 0 fallback)`);
    } finally {
      await context.close();
    }
  }
  return summary;
}
