/**
 * aCappellaKeyScoringCore.ts
 * Noyau théorique et acoustique de l'analyseur a cappella :
 * - Calcul d'armure sur le cycle des quintes (`getKeySignatureInfo`)
 * - Profils modaux continus et pondération cadentielle de fin de phrase
 * - Prieur de lisibilité musicale et sélection des 2 meilleures alternatives.
 */
import { formatProjectScaleLabel } from './projectScaleFormatter';
import type { ScaleType } from './scaleQuantizer';

export interface AcousticNucleus {
  perceivedMidiFloat: number;
  weight: number;
  durationSec: number;
  isCadence: boolean;
}

export interface ACappellaKeyCandidate {
  root: string;
  rootPitchClass: number;
  mode: ScaleType;
  vocalTuningCents: number;
  confidence: number;
  accidentalsCount: number;
  keySignatureBadge: string;
  label: string;
  score: number;
}

export const CANDIDATE_MODES: Array<'natural_minor' | 'major' | 'dorian' | 'mixolydian'> = [
  'natural_minor',
  'major',
  'dorian',
  'mixolydian',
];

const MAJOR_KEY_SIGNATURE: ReadonlyArray<{ count: number; symbol: '♯' | '♭' | '' }> = [
  { count: 0, symbol: '' }, { count: 7, symbol: '♯' }, { count: 2, symbol: '♯' },
  { count: 3, symbol: '♭' }, { count: 4, symbol: '♯' }, { count: 1, symbol: '♭' },
  { count: 6, symbol: '♯' }, { count: 1, symbol: '♯' }, { count: 4, symbol: '♭' },
  { count: 3, symbol: '♯' }, { count: 2, symbol: '♭' }, { count: 5, symbol: '♯' },
];

const MODAL_DEGREE_WEIGHTS: Record<'natural_minor' | 'major' | 'dorian' | 'mixolydian', Array<[number, number]>> = {
  natural_minor: [[0, 1.38], [2, 0.90], [3, 1.18], [5, 1.00], [7, 1.26], [8, 0.96], [10, 1.05], [11, 0.42]],
  major: [[0, 1.38], [2, 0.95], [4, 1.18], [5, 1.00], [7, 1.26], [9, 0.96], [11, 0.92]],
  dorian: [[0, 1.32], [2, 0.95], [3, 1.16], [5, 1.00], [7, 1.22], [9, 1.00], [10, 1.04]],
  mixolydian: [[0, 1.32], [2, 0.95], [4, 1.16], [5, 1.00], [7, 1.22], [9, 0.95], [10, 1.06]],
};

export const PHRASE_TUNING_MAX_CENTS = 80;

const PHRASE_SCALE_DEGREE_WEIGHTS: Record<Exclude<ScaleType, 'chromatic'>, Array<[number, number]>> = {
  natural_minor: [[0, 1.25], [2, 0.95], [3, 1.15], [5, 1.00], [7, 1.22], [8, 0.98], [10, 1.05]],
  minor: [[0, 1.25], [2, 0.95], [3, 1.15], [5, 1.00], [7, 1.22], [8, 0.98], [10, 1.05]],
  major: [[0, 1.25], [2, 0.95], [4, 1.15], [5, 1.00], [7, 1.22], [9, 0.98], [11, 0.95]],
  dorian: [[0, 1.24], [2, 0.95], [3, 1.15], [5, 1.00], [7, 1.20], [9, 1.00], [10, 1.04]],
  mixolydian: [[0, 1.24], [2, 0.95], [4, 1.15], [5, 1.00], [7, 1.20], [9, 0.96], [10, 1.05]],
  harmonic_minor: [[0, 1.25], [2, 0.95], [3, 1.15], [5, 1.00], [7, 1.22], [8, 0.98], [11, 1.02]],
  pentatonic_minor: [[0, 1.25], [3, 1.15], [5, 1.05], [7, 1.22], [10, 1.08]],
  pentatonic_major: [[0, 1.25], [2, 1.00], [4, 1.15], [7, 1.22], [9, 1.05]],
};

const CHROMATIC_DEGREE_WEIGHTS: Array<[number, number]> = Array.from({ length: 12 }, (_, d) => [d, 1.0]);

function resolvePhraseScaleDegrees(mode: ScaleType): Array<[number, number]> {
  if (mode === 'chromatic') return CHROMATIC_DEGREE_WEIGHTS;
  return PHRASE_SCALE_DEGREE_WEIGHTS[mode] ?? PHRASE_SCALE_DEGREE_WEIGHTS.natural_minor;
}

function circularMod12Dist(a: number, b: number): number {
  const d = Math.abs((((a - b) % 12) + 12) % 12);
  return Math.min(d, 12 - d);
}

/**
 * Calcule le nombre d'altérations à l'armure sur le cycle des quintes pour un couple `(Tonique, Mode)`.
 */
export function getKeySignatureInfo(
  rootPitchClass: number,
  mode: ScaleType
): { accidentalsCount: number; accidentalSymbol: '♯' | '♭' | ''; badge: string } {
  const r = ((rootPitchClass % 12) + 12) % 12;
  let relMajor = r;
  if (mode === 'natural_minor' || mode === 'minor' || mode === 'harmonic_minor' || mode === 'pentatonic_minor') {
    relMajor = (r + 3) % 12;
  } else if (mode === 'dorian') {
    relMajor = (r + 10) % 12;
  } else if (mode === 'mixolydian') {
    relMajor = (r + 5) % 12;
  }
  const info = MAJOR_KEY_SIGNATURE[relMajor] ?? { count: 0, symbol: '' };
  const badge = info.count === 0 ? '0 alt.' : `${info.count}${info.symbol}`;
  return { accidentalsCount: info.count, accidentalSymbol: info.symbol, badge };
}

/**
 * Évalue la log-vraisemblance continue d'un couple `(Tonique, Mode)` au décalage `deltaCents`,
 * avec poids cadentiel final et prieur explicite de lisibilité d'armure.
 */
export function scoreACappellaKeyCandidate(
  root: number,
  mode: 'natural_minor' | 'major' | 'dorian' | 'mixolydian',
  deltaCents: number,
  nuclei: AcousticNucleus[],
  cadences: AcousticNucleus[],
  accCount: number
): number {
  const deltaSt = deltaCents / 100;
  const degWeights = MODAL_DEGREE_WEIGHTS[mode];
  const invTwoSigmaSq = 1 / (2 * 0.24 * 0.24);
  const invTwoCadSq = 1 / (2 * 0.28 * 0.28);

  let acoustSum = 0;
  let totalW = 0;
  for (const nuc of nuclei) {
    const pc = (((nuc.perceivedMidiFloat + deltaSt) % 12) + 12) % 12;
    let likelihood = 1e-4;
    for (const [deg, dw] of degWeights) {
      const dist = circularMod12Dist(pc, (root + deg) % 12);
      likelihood += dw * Math.exp(-(dist * dist) * invTwoSigmaSq);
    }
    const effW = nuc.isCadence ? nuc.weight * 2.2 : nuc.weight;
    acoustSum += effW * Math.log(likelihood);
    totalW += effW;
  }
  const acoustAvg = acoustSum / Math.max(1e-9, totalW);

  let cadBonus = 0;
  let cadW = 0;
  const thirdInterval = mode === 'natural_minor' || mode === 'dorian' ? 3 : 4;
  for (const c of cadences) {
    const pc = (((c.perceivedMidiFloat + deltaSt) % 12) + 12) % 12;
    const d0 = circularMod12Dist(pc, root);
    const d5 = circularMod12Dist(pc, (root + 7) % 12);
    const d3 = circularMod12Dist(pc, (root + thirdInterval) % 12);
    const bonus = 0.36 * Math.exp(-(d0 * d0) * invTwoCadSq)
      + 0.16 * Math.exp(-(d5 * d5) * invTwoCadSq)
      + 0.15 * Math.exp(-(d3 * d3) * invTwoCadSq);
    cadBonus += c.weight * bonus;
    cadW += c.weight;
  }
  const cadAvg = cadW > 0 ? cadBonus / cadW : 0;

  const accPenalty = accCount === 0 ? 0 : accCount === 1 ? 0.01 : accCount === 2 ? 0.04 : 0.06 + 0.05 * (accCount - 2);
  const absDelta = Math.abs(deltaSt);
  const shiftPenalty = 0.10 * Math.pow(absDelta, 1.6)
    + (deltaSt < 0 ? 0.04 * absDelta : 0)
    + (absDelta > 0.75 ? 0.45 * (absDelta - 0.75) : 0);

  return acoustAvg + cadAvg - accPenalty - shiftPenalty;
}

/**
 * Sélectionne les 2 meilleures alternatives utiles (armure voisine à demi-ton et relatif/mode concurrent).
 */
export function selectTwoBestKeyAlternatives(
  best: ACappellaKeyCandidate,
  ranked: ACappellaKeyCandidate[],
  lang: 'fr' | 'br'
): ACappellaKeyCandidate[] {
  const neighborRoot = best.vocalTuningCents >= 0 ? (best.rootPitchClass + 11) % 12 : (best.rootPitchClass + 1) % 12;
  const neighbor = ranked.find((c) => c.rootPitchClass === neighborRoot && c.mode === best.mode);
  const out: ACappellaKeyCandidate[] = [];
  if (neighbor && (neighbor.rootPitchClass !== best.rootPitchClass || neighbor.mode !== best.mode)) {
    out.push(neighbor);
  }
  for (const cand of ranked) {
    if (out.length >= 2) break;
    if (cand.rootPitchClass === best.rootPitchClass && cand.mode === best.mode) continue;
    if (out.some((x) => x.rootPitchClass === cand.rootPitchClass && x.mode === cand.mode)) continue;
    out.push(cand);
  }
  return out.map((c) => ({ ...c, label: formatProjectScaleLabel(c.root, c.mode, lang) }));
}

/**
 * Estime le décalage d'accordage optimal `phraseTuningCents ∈ [-80, +80]` (pas 2 cents)
 * d'une phrase vocale isolée ancré spécifiquement sur les degrés de la tonalité globale `(root, mode)`,
 * avec régularisation gaussienne douce vers la moyenne globale `globalTuningCents` (`σ_reg ≈ 0.45 ST` dès 4 noyaux).
 */
export function estimatePhraseScaleAnchoredTuningCents(
  nuclei: AcousticNucleus[],
  rootPitchClass: number,
  mode: ScaleType,
  globalTuningCents = 0
): number {
  const clampCents = (c: number) => Math.max(-PHRASE_TUNING_MAX_CENTS, Math.min(PHRASE_TUNING_MAX_CENTS, Math.round(c)));
  const priorCents = clampCents(Number.isFinite(globalTuningCents) ? globalTuningCents : 0);
  if (!nuclei || nuclei.length === 0) return priorCents;

  const normRoot = ((Math.round(rootPitchClass) % 12) + 12) % 12;
  const degWeights = resolvePhraseScaleDegrees(mode);
  const invTwoSigmaSq = 1 / (2 * 0.22 * 0.22);
  const outlierFloor = 0.08;

  const reliableCount = nuclei.filter((n) => n.durationSec >= 0.060).length || nuclei.length;
  const sigmaRegSt = reliableCount >= 4 ? 0.45 : reliableCount === 3 ? 0.28 : 0.16;
  const regWeight = reliableCount >= 4 ? 0.12 : reliableCount === 3 ? 0.42 : 0.85;
  const priorSt = priorCents / 100;

  let bestDeltaCents = priorCents;
  let bestScore = -Infinity;

  for (let dCents = -PHRASE_TUNING_MAX_CENTS; dCents <= PHRASE_TUNING_MAX_CENTS; dCents += 2) {
    const dSt = dCents / 100;
    let logSum = 0;
    let totalW = 0;
    for (const nuc of nuclei) {
      const pc = (((nuc.perceivedMidiFloat + dSt) % 12) + 12) % 12;
      let lik = outlierFloor;
      for (const [deg, dw] of degWeights) {
        const dist = circularMod12Dist(pc, (normRoot + deg) % 12);
        lik += dw * Math.exp(-(dist * dist) * invTwoSigmaSq);
      }
      logSum += nuc.weight * Math.log(lik);
      totalW += nuc.weight;
    }
    const avgLogLik = logSum / Math.max(1e-9, totalW);
    const diffReg = (dSt - priorSt) / sigmaRegSt;
    const score = avgLogLik - regWeight * 0.5 * diffReg * diffReg;
    if (score > bestScore) {
      bestScore = score;
      bestDeltaCents = dCents;
    }
  }

  return clampCents(bestDeltaCents);
}
