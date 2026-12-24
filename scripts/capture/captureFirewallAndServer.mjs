/**
 * captureFirewallAndServer.mjs
 * Pare-feu localhost strict (port 5177 uniquement + data: / blob:), gestion du serveur Vite local
 * avec DISABLE_HMR=true et script d'initialisation thème/langue/papier peint pour Cantador.
 */
import net from 'node:net';
import path from 'node:path';
import { spawn } from 'node:child_process';

export const CANTADOR_PORT = 5177;
export const CANTADOR_BASE_URL = `http://127.0.0.1:${CANTADOR_PORT}`;

/** Initialise les compteurs d'audit réseau du pare-feu hors-ligne. */
export function createFirewallStats() {
  return {
    allowedLocal: 0,
    blockedExternal: 0,
    passedExternal: 0,
    blockedHosts: new Set(),
  };
}

function isAllowedOfflineUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol === 'data:' || parsed.protocol === 'blob:') return true;
    const isHttp = parsed.protocol === 'http:' || parsed.protocol === 'https:';
    const isLocalHost = parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost';
    const port = parsed.port || (parsed.protocol === 'https:' ? '443' : '80');
    return isHttp && isLocalHost && port === String(CANTADOR_PORT);
  } catch {
    return false;
  }
}

/**
 * Installe le pare-feu strict AVANT tout page.goto().
 * Toute requête hors 127.0.0.1:5177, localhost:5177, data: et blob: est immédiatement bloquée.
 */
export async function installStrictLocalhostFirewall(context, stats) {
  await context.route('**/*', async (route) => {
    const rawUrl = route.request().url();
    if (isAllowedOfflineUrl(rawUrl)) {
      stats.allowedLocal++;
      await route.continue();
      return;
    }
    stats.blockedExternal++;
    try {
      const parsed = new URL(rawUrl);
      stats.blockedHosts.add(parsed.hostname || parsed.protocol);
    } catch {
      stats.blockedHosts.add('malformed-url');
    }
    await route.abort('blockedbyclient');
  });

  context.on('response', (response) => {
    if (!isAllowedOfflineUrl(response.url())) {
      stats.passedExternal++;
    }
  });
}

/** Vérifie en fin de session que zéro requête externe n'a franchi le pare-feu. */
export function assertZeroExternalRequests(stats) {
  if (stats.passedExternal !== 0) {
    throw new Error(
      `Violation du pare-feu hors-ligne : passedExternal=${stats.passedExternal} (attendu 0).`
    );
  }
}

function checkPortListening(port, host = '127.0.0.1') {
  return new Promise((resolve) => {
    const sock = new net.Socket();
    sock.setTimeout(800);
    sock.once('connect', () => { sock.destroy(); resolve(true); });
    sock.once('error', () => { sock.destroy(); resolve(false); });
    sock.once('timeout', () => { sock.destroy(); resolve(false); });
    sock.connect(port, host);
  });
}

/** Démarre ou réutilise le serveur Vite local de Cantador sur 127.0.0.1:5177 (DISABLE_HMR=true). */
export async function ensureLocalViteServer(repoRoot) {
  if (await checkPortListening(CANTADOR_PORT)) {
    console.log(`[STUDIO] Serveur Vite déjà actif sur 127.0.0.1:${CANTADOR_PORT}`);
    return { stop: () => {} };
  }
  console.log(`[STUDIO] Démarrage temporaire de Vite sur 127.0.0.1:${CANTADOR_PORT} (DISABLE_HMR=true)...`);
  const viteBin = path.join(repoRoot, 'node_modules', 'vite', 'bin', 'vite.js');
  const child = spawn(
    process.execPath,
    [viteBin, `--port=${CANTADOR_PORT}`, '--host=127.0.0.1', '--strictPort'],
    {
      cwd: repoRoot,
      env: { ...process.env, DISABLE_HMR: 'true' },
      stdio: 'ignore',
    }
  );

  for (let i = 0; i < 60; i++) {
    if (await checkPortListening(CANTADOR_PORT)) {
      console.log(`[STUDIO] Vite prêt sur 127.0.0.1:${CANTADOR_PORT}`);
      return {
        stop: () => {
          try { child.kill(); } catch {}
        },
      };
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  try { child.kill(); } catch {}
  throw new Error(`Impossible de démarrer Vite sur le port ${CANTADOR_PORT}.`);
}

/** Prépare le thème, la langue et le papier peint damas dans le contexte anonyme avant navigation. */
export function buildSessionInitScript({ theme = 'light', lang = 'fr' }) {
  const locale = lang === 'pt' || lang === 'br' ? 'br' : 'fr';
  return `
    try {
      localStorage.setItem('ogirador_vocal_lab_theme', '${theme}');
      localStorage.setItem('ogirador_vocal_lab_locale', '${locale}');
      localStorage.setItem('ogirador-wallpaper', 'damas');
      document.documentElement.setAttribute('data-theme', '${theme}');
    } catch (_) {}
  `;
}
