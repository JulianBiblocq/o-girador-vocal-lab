/**
 * syllableChromaticGuard.ts
 * Garde chromatique stricte (Lot 8d) : empêche les scoops courts, glissandos Rossi et levées faibles
 * de lever le prieur diatonique de la gamme active (`SCALE_PRIOR_LOG_BONUS`).
 */
import type { ProsogramNucleusEstimate } from './prosogramPitchIntegrator';

export const FRANK_CHROMATIC_MIN_DURATION_SEC = 0.200;
export const FRANK_CHROMATIC_MIN_CONFIDENCE = 0.72;
export const FRANK_CHROMATIC_MIN_ENERGY_RATIO = 0.30;
export const FRANK_CHROMATIC_MAX_CENTS_DEV_ST = 0.10;

export interface FrankChromaticCheckParams {
  est: ProsogramNucleusEstimate;
  centerMidi: number;
  hasScale: boolean;
  inScale: (midi: number) => boolean;
  phrasePeakVowelEnergy: number;
}

/**
 * Vérifie si un noyau vocalique hors-gamme est une note chromatique franche et intentionnelle
 * autorisée à lever `SCALE_PRIOR_LOG_BONUS` :
 * 1) Régime stationnaire (`est.regime === 'stationary'`, jamais un `'glissando_rossi'`)
 * 2) Durée soutenue (`durationSec >= 0.200`)
 * 3) Confiance élevée (`avgConfidence >= 0.72`)
 * 4) Énergie vocalique significative (`meanVowelEnergy >= 0.30 * phrasePeakVowelEnergy`)
 * 5) Centrage fin à `<= 10 cents` du demi-ton chromatique (`|mCal - center| <= 0.10`).
 */
export function isFrankChromaticNucleus(params: FrankChromaticCheckParams): boolean {
  const { est, centerMidi, hasScale, inScale, phrasePeakVowelEnergy } = params;
  if (!hasScale || inScale(centerMidi)) {
    return false;
  }
  if (est.regime !== 'stationary') {
    return false;
  }
  if (est.durationSec < FRANK_CHROMATIC_MIN_DURATION_SEC) {
    return false;
  }
  if (est.avgConfidence < FRANK_CHROMATIC_MIN_CONFIDENCE) {
    return false;
  }
  if (
    phrasePeakVowelEnergy > 0 &&
    est.meanVowelEnergy < FRANK_CHROMATIC_MIN_ENERGY_RATIO * phrasePeakVowelEnergy
  ) {
    return false;
  }
  return Math.abs(est.calibratedMidiFloat - centerMidi) <= FRANK_CHROMATIC_MAX_CENTS_DEV_ST;
}

/**
 * Vérifie si une note hors-gamme ramenée sur un degré diatonique doit lever un doute
 * `'out_of_scale'` légitime (uniquement sur noyau stationnaire, énergique et soutenu,
 * jamais sur un scoop `'glissando_rossi'` ni sur une levée faible `< 30 %` d'énergie).
 */
export function isCrispChromaticOutOfScale(params: {
  est: ProsogramNucleusEstimate;
  acousticMidi: number;
  chosenMidi: number;
  hasScale: boolean;
  inScale: (midi: number) => boolean;
  phrasePeakVowelEnergy: number;
}): boolean {
  const { est, acousticMidi, chosenMidi, hasScale, inScale, phrasePeakVowelEnergy } = params;
  if (!hasScale || inScale(acousticMidi) || chosenMidi === acousticMidi) {
    return false;
  }
  if (est.regime !== 'stationary') {
    return false;
  }
  if (
    phrasePeakVowelEnergy > 0 &&
    est.meanVowelEnergy < FRANK_CHROMATIC_MIN_ENERGY_RATIO * phrasePeakVowelEnergy
  ) {
    return false;
  }
  return (
    Math.abs(est.calibratedMidiFloat - acousticMidi) <= 0.22 &&
    est.durationSec >= 0.120 &&
    est.avgConfidence >= 0.55
  );
}
