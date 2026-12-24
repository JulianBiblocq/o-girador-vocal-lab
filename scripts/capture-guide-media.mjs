/**
 * capture-guide-media.mjs
 * Studio Photo & Boucles 100 % Hors-Ligne pour le Guide Interactif de Cantador (`ca-01` à `ca-16`).
 *
 * Drapeaux CLI :
 *   (défaut)                Passe 2 HD définitive dans `public/guide/` (22 .webp + 10 .webm VP9) + vérifications
 *   --scout                 Passe 1 de repérage visuel dans `.tmp-guide-scout/` (PNG haute densité)
 *   --verify-only           Audite les 32 fichiers `public/guide/` et leur lecture dans `CantadorGuideModal`
 *   --skip-modal-verify     Ignore le parcours Playwright final de `CantadorGuideModal`
 *   --only=id1,id2          Filtre les fiches (`ca-01,ca-13,ca-15`, etc.)
 *   --theme=light|dark|both Thèmes capturés (défaut : `both`)
 *
 * Sécurité Cloud : contexte anonyme (`storageState: undefined`), pare-feu localhost strict 5177
 * installé avant tout `page.goto()` et assertion bloquante `passedExternal === 0`.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { resolveFfmpegBinary } from './capture/ffmpegEncoder.mjs';
import {
  createFirewallStats,
  assertZeroExternalRequests,
  ensureLocalViteServer,
} from './capture/captureFirewallAndServer.mjs';
import { runScoutStudioScenes } from './capture/scoutStudioScenes.mjs';
import {
  runScoutEleveAndGuideScenes,
  runScoutResponsiveScenes,
} from './capture/scoutEleveAndGuideScenes.mjs';
import { captureHdCoreStills } from './capture/hdStillScenesCore.mjs';
import { captureHdBridgeStills } from './capture/hdStillScenesBridges.mjs';
import { captureHdVideoLoops } from './capture/hdVideoScenes.mjs';
import {
  auditPublicGuideMedia,
  verifyCantadorGuideModalMedia,
} from './capture/verifyGuideMediaAndModal.mjs';

const REPO_ROOT = process.cwd();
const OUT_DIR = path.join(REPO_ROOT, 'public', 'guide');
const SCOUT_DIR = path.join(REPO_ROOT, '.tmp-guide-scout');

/** Plan officiel des 16 fiches du Guide Cantador (22 .webp + 10 .webm = 32 fichiers). */
export const GUIDE_CARDS_MANIFEST = [
  { id: 'ca-01', kind: 'image', pole: 1, mode: 'studio', livret: 'structure' },
  { id: 'ca-02', kind: 'video', pole: 1, mode: 'studio', livret: 'prise' },
  { id: 'ca-03', kind: 'video', pole: 1, mode: 'studio', livret: 'calage' },
  { id: 'ca-04', kind: 'video', pole: 2, mode: 'studio', livret: 'melodia' },
  { id: 'ca-05', kind: 'image', pole: 2, mode: 'studio', livret: 'melodia' },
  { id: 'ca-06', kind: 'image', pole: 2, mode: 'studio', livret: 'melodia' },
  { id: 'ca-07', kind: 'image', pole: 3, mode: 'eleve', subtab: 'ambitus' },
  { id: 'ca-08', kind: 'video', pole: 3, mode: 'eleve', subtab: 'chanter_toada' },
  { id: 'ca-09', kind: 'video', pole: 3, mode: 'eleve', subtab: 'posture_diction' },
  { id: 'ca-10', kind: 'image', pole: 4, mode: 'studio', livret: 'structure' },
  { id: 'ca-11', kind: 'image', pole: 4, mode: 'studio', livret: 'structure' },
  { id: 'ca-12', kind: 'image', pole: 4, mode: 'studio', livret: 'structure' },
  { id: 'ca-13', kind: 'image', pole: 5, mode: 'studio', livret: 'structure' },
  { id: 'ca-14', kind: 'image', pole: 5, mode: 'studio', livret: 'structure' },
  { id: 'ca-15', kind: 'image', pole: 5, mode: 'studio', livret: 'structure' },
  { id: 'ca-16', kind: 'image', pole: 5, mode: 'eleve', subtab: 'fiche_paroles' },
];

function parseCliArgs(argv) {
  const isScout = argv.includes('--scout');
  const isVerifyOnly = argv.includes('--verify-only');
  const skipModalVerify = argv.includes('--skip-modal-verify');
  const onlyArg = argv.find((a) => a.startsWith('--only='));
  const onlySet = onlyArg
    ? new Set(onlyArg.slice('--only='.length).split(',').map((s) => s.trim()).filter(Boolean))
    : null;
  const themeArg = argv.find((a) => a.startsWith('--theme='));
  const rawTheme = themeArg ? themeArg.slice('--theme='.length).trim().toLowerCase() : 'both';
  const themes = rawTheme === 'light' ? ['light'] : rawTheme === 'dark' ? ['dark'] : ['light', 'dark'];
  return { isScout, isVerifyOnly, skipModalVerify, onlySet, themes };
}

function logFirewallSummary(netStats) {
  assertZeroExternalRequests(netStats);
  console.log('\n=== BILAN PARE-FEU HORS-LIGNE ===');
  console.log(
    `allowedLocal=${netStats.allowedLocal} | blockedExternal=${netStats.blockedExternal} | ` +
    `passedExternal=${netStats.passedExternal}`
  );
  if (netStats.blockedHosts.size > 0) {
    console.log(`Hôtes externes bloqués : ${Array.from(netStats.blockedHosts).join(', ')}`);
  }
}

async function runScoutPass(browser, netStats, { themes, onlySet }) {
  const diagnostics = [];
  fs.mkdirSync(SCOUT_DIR, { recursive: true });
  for (const theme of themes) {
    console.log(`\n=== PASSE 1 SCOUT (${theme.toUpperCase()}) ===`);
    await runScoutStudioScenes(browser, netStats, { theme, outDir: SCOUT_DIR, onlySet, diagnostics });
    await runScoutEleveAndGuideScenes(browser, netStats, { theme, outDir: SCOUT_DIR, onlySet, diagnostics });
  }
  await runScoutResponsiveScenes(browser, netStats, { outDir: SCOUT_DIR, onlySet, diagnostics });
  fs.writeFileSync(path.join(SCOUT_DIR, '_diagnostics.json'), JSON.stringify(diagnostics, null, 2), 'utf8');
}

async function main() {
  const args = parseCliArgs(process.argv.slice(2));
  const ffmpeg = resolveFfmpegBinary();
  console.log(`[STUDIO] FFmpeg prêt : ${ffmpeg.binary} (VP9=${ffmpeg.hasVp9}, WebP=${ffmpeg.hasWebp})`);

  const netStats = createFirewallStats();
  const server = await ensureLocalViteServer(REPO_ROOT);
  const browser = await chromium.launch({ headless: true });
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'og-cantador-hd-'));

  try {
    if (args.isScout) {
      await runScoutPass(browser, netStats, args);
    } else {
      fs.mkdirSync(OUT_DIR, { recursive: true });
      if (!args.isVerifyOnly) {
        for (const theme of args.themes) {
          console.log(`\n=== PASSE 2 HD (${theme.toUpperCase()}) ===`);
          await captureHdCoreStills(browser, ffmpeg.binary, netStats, {
            theme, outDir: OUT_DIR, tmpDir, onlySet: args.onlySet,
          });
          await captureHdBridgeStills(browser, ffmpeg.binary, netStats, {
            theme, outDir: OUT_DIR, tmpDir, onlySet: args.onlySet,
          });
          await captureHdVideoLoops(browser, ffmpeg.binary, netStats, {
            theme, outDir: OUT_DIR, tmpDir, onlySet: args.onlySet,
          });
        }
      }
      auditPublicGuideMedia(ffmpeg.binary, OUT_DIR, GUIDE_CARDS_MANIFEST, args.onlySet);
      if (!args.skipModalVerify && !args.onlySet) {
        console.log('\n=== VÉRIFICATION RÉELLE CantadorGuideModal ===');
        await verifyCantadorGuideModalMedia(browser, netStats, GUIDE_CARDS_MANIFEST, args.themes);
      }
    }
  } finally {
    await browser.close();
    server.stop();
    fs.rmSync(tmpDir, { recursive: true, force: true });
    if (!args.isScout && fs.existsSync(SCOUT_DIR)) {
      fs.rmSync(SCOUT_DIR, { recursive: true, force: true });
    }
  }

  logFirewallSummary(netStats);
}

main().catch((err) => {
  console.error('❌ [STUDIO] Erreur :', err);
  process.exit(1);
});
