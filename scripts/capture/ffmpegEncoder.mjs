/**
 * ffmpegEncoder.mjs
 * Résolution automatique de l'exécutable FFmpeg (FFMPEG_PATH, PATH, emplacements Windows standards)
 * et encodage média HD pour le Guide Interactif Cantador (.webp 1280x720, .webm VP9 30 fps).
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';

const STANDARD_WINDOWS_FFMPEG_CANDIDATES = [
  'C:\\Program Files\\Steinberg\\Cubase 15\\Externals\\FFmpeg\\5.1.1\\ffmpeg.exe',
  'C:\\ffmpeg\\bin\\ffmpeg.exe',
  'C:\\Program Files\\ffmpeg\\bin\\ffmpeg.exe',
  'C:\\Program Files (x86)\\ffmpeg\\bin\\ffmpeg.exe',
];

function findWingetFfmpegCandidates() {
  const base = path.join(process.env.LOCALAPPDATA || '', 'Microsoft', 'WinGet', 'Packages');
  if (!base || !fs.existsSync(base)) return [];
  const results = [];
  for (const entry of fs.readdirSync(base, { withFileTypes: true })) {
    if (!entry.isDirectory() || !entry.name.toLowerCase().includes('ffmpeg')) continue;
    const pkgDir = path.join(base, entry.name);
    const stack = [pkgDir];
    while (stack.length > 0) {
      const cur = stack.pop();
      for (const child of fs.readdirSync(cur, { withFileTypes: true })) {
        const full = path.join(cur, child.name);
        if (child.isDirectory()) stack.push(full);
        else if (child.name.toLowerCase() === 'ffmpeg.exe') results.push(full);
      }
    }
  }
  return results;
}

/** Vérifie qu'un binaire FFmpeg supporte les encodeurs requis (libvpx-vp9 et libwebp). */
export function inspectFfmpegCapabilities(ffmpegBin) {
  const res = spawnSync(ffmpegBin, ['-hide_banner', '-encoders'], { encoding: 'utf8' });
  if (res.status !== 0) {
    return { ok: false, hasVp9: false, hasWebp: false };
  }
  const stdout = String(res.stdout || '');
  const hasVp9 = /\blibvpx-vp9\b/.test(stdout);
  const hasWebp = /\blibwebp\b/.test(stdout);
  return { ok: hasVp9 && hasWebp, hasVp9, hasWebp };
}

/** Résout le chemin FFmpeg sur le poste et confirme le support VP9 + WebP. */
export function resolveFfmpegBinary() {
  const candidates = [];
  if (process.env.FFMPEG_PATH) candidates.push(process.env.FFMPEG_PATH);
  candidates.push('ffmpeg');
  candidates.push(...STANDARD_WINDOWS_FFMPEG_CANDIDATES);
  candidates.push(...findWingetFfmpegCandidates());

  for (const candidate of candidates) {
    const isCommand = candidate === 'ffmpeg';
    if (!isCommand && !fs.existsSync(candidate)) continue;
    const caps = inspectFfmpegCapabilities(candidate);
    if (caps.ok) {
      return { binary: candidate, ...caps };
    }
  }
  throw new Error(
    'Aucun exécutable FFmpeg avec libvpx-vp9 et libwebp trouvé. Définissez FFMPEG_PATH vers ffmpeg.exe.'
  );
}

/** Encode une capture PNG haute densité en image .webp 1280x720 nette (filtre Lanczos). */
export function encodeWebp1280(ffmpegBin, pngPath, outWebpPath, quality = 82) {
  fs.mkdirSync(path.dirname(outWebpPath), { recursive: true });
  execFileSync(
    ffmpegBin,
    [
      '-y',
      '-i', pngPath,
      '-vf', 'scale=1280:720:flags=lanczos',
      '-c:v', 'libwebp',
      '-q:v', String(quality),
      outWebpPath,
    ],
    { stdio: 'pipe' }
  );
}

/** Encode une séquence d'images JPEG en boucle muette .webm VP9 1280x720 à 30 fps. */
export function encodeWebmVp9(ffmpegBin, framesDir, outWebmPath, fps = 30) {
  fs.mkdirSync(path.dirname(outWebmPath), { recursive: true });
  execFileSync(
    ffmpegBin,
    [
      '-y',
      '-framerate', String(fps),
      '-i', path.join(framesDir, 'frame_%04d.jpg'),
      '-an',
      '-r', String(fps),
      '-vf', 'scale=1280:720:flags=lanczos',
      '-c:v', 'libvpx-vp9',
      '-crf', '30',
      '-b:v', '0',
      '-pix_fmt', 'yuv420p',
      outWebmPath,
    ],
    { stdio: 'pipe' }
  );
}

/** Vérifie la lisibilité d'un média généré via FFmpeg. */
export function probeMediaInfo(ffmpegBin, mediaPath) {
  const res = spawnSync(
    ffmpegBin,
    ['-v', 'info', '-i', mediaPath, '-frames:v', '2', '-f', 'null', '-'],
    { encoding: 'utf8' }
  );
  return { ok: res.status === 0, stderr: String(res.stderr || '') };
}
