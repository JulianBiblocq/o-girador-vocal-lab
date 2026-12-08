/**
 * slotEffectiveBpmResolver.ts
 * Résolution pure des tempos de section (ex. chant à 58 BPM dans un projet à 110 BPM)
 * sans écrasement ni saturation WSOLA, pour Conducteur, Livret 4 et Livret 5 (< 80 lignes utiles).
 */
import type { ToadaArrangementSlot, VocalPatternItem } from '../types/toadaProject.types';

/** Seuil relatif au-delà duquel un motif est considéré comme appartenant à une section de tempo propre (`> 25 %`). */
export const SECTION_TEMPO_DIVERGENCE_THRESHOLD = 0.25;

function toPositiveBpm(val: unknown): number | undefined {
  return typeof val === 'number' && Number.isFinite(val) && val > 20 ? val : undefined;
}

/**
 * Indique si le tempo propre d'un motif ou d'une prise diverge de plus de `25 %` du tempo global du projet.
 */
export function isPatternSectionTempoDivergent(
  patternBpm: number | undefined,
  projectBpm: number
): boolean {
  const safePat = toPositiveBpm(patternBpm);
  const safeProj = toPositiveBpm(projectBpm);
  if (!safePat || !safeProj) {
    return false;
  }
  return Math.abs(safePat - safeProj) / safeProj > SECTION_TEMPO_DIVERGENCE_THRESHOLD;
}

/**
 * Résout le tempo cible effectif d'un motif vocal :
 * - Si `patBpm` diverge de `> 25 %` de `projectBpm` (ex. `58 BPM` vs `110 BPM`), conserve la section `patBpm`
 *   modulée proportionnellement au curseur live (`liveBpm / projectBpm`), sans accélération vers `110 BPM`.
 * - Sinon (`<= 25 %`, ex. `88 BPM` dans `92 BPM`), retourne `liveBpm` pour le calage WSOLA 0 cent normal.
 */
export function resolvePatternSectionTargetBpm(
  pattern: VocalPatternItem | null | undefined,
  projectBpm: number,
  liveBpm = projectBpm
): number {
  const safeProject = toPositiveBpm(projectBpm) ?? 88;
  const safeLive = toPositiveBpm(liveBpm) ?? safeProject;
  if (!pattern) {
    return safeLive;
  }
  const patBpm =
    toPositiveBpm(pattern.recordedBpm) ??
    toPositiveBpm(pattern.recordingResult?.recordedBpm) ??
    toPositiveBpm(pattern.pack?.metadata?.bpm) ??
    toPositiveBpm(pattern.bpm) ??
    toPositiveBpm(pattern.baseBpm);
  if (patBpm && isPatternSectionTempoDivergent(patBpm, safeProject)) {
    return Math.max(30, Math.min(240, patBpm * (safeLive / safeProject)));
  }
  return safeLive;
}

/**
 * Résout le tempo cible effectif d'un slot Conducteur (Puxador prioritaire si les deux rôles sont présents).
 */
export function resolveConductorSlotTargetBpm(
  slot: ToadaArrangementSlot | null | undefined,
  patterns: VocalPatternItem[],
  projectBpm: number,
  liveBpm = projectBpm
): number {
  const safeProject = toPositiveBpm(projectBpm) ?? 88;
  const safeLive = toPositiveBpm(liveBpm) ?? safeProject;
  if (!slot) {
    return safeLive;
  }
  const pux = slot.puxadorPatternId
    ? patterns.find((p) => p.id === slot.puxadorPatternId)
    : undefined;
  const coro = slot.coroPatternId
    ? patterns.find((p) => p.id === slot.coroPatternId)
    : undefined;
  if (!pux && !coro) {
    return safeLive;
  }
  const candidates = [pux, coro].filter((p): p is VocalPatternItem => Boolean(p));
  for (const pat of candidates) {
    const target = resolvePatternSectionTargetBpm(pat, safeProject, safeLive);
    if (Math.abs(target - safeLive) > 0.25) {
      return target;
    }
  }
  return safeLive;
}
