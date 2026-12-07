/**
 * syllableVocalDtwScorer.ts
 * Fonctions de coût DTW Semi-Markov pour l'aligneur syllabique verrouillé (`syllableVocalDtwAligner.ts`) :
 * évaluation de segment acoustique, cibles de référence avec repli d'octave et garde anti-vol
 * de trames sur finale atone portugaise apocopée.
 */
import { DTW_HOP_SEC, type AcousticStream5ms } from './vocalAcousticStreamBuilder';

function mod12Dist(a: number, b: number): number {
  const d = Math.abs(a - b) % 12;
  return Math.min(d, 12 - d);
}

/**
 * Construit les hauteurs MIDI cibles alignées en octave sur le registre médian du chanteur.
 */
export function buildDtwRefTargets(
  brickCount: number,
  refs: number[] | null | undefined,
  st: AcousticStream5ms
): Array<number | null> {
  const valid = (refs || []).filter((m) => Number.isFinite(m) && m >= 24 && m <= 108);
  if (!valid.length || brickCount === 0) return new Array(brickCount).fill(null);
  const voicedMidis: number[] = [];
  for (let i = 0; i < st.count; i++) if (st.voiced[i]) voicedMidis.push(st.midiFloat[i]);
  voicedMidis.sort((a, b) => a - b);
  const medVoice = voicedMidis.length ? voicedMidis[Math.floor(voicedMidis.length / 2)] : valid[0];
  const sortedRefs = [...valid].sort((a, b) => a - b);
  const medRef = sortedRefs[Math.floor(sortedRefs.length / 2)];
  const octShift = Math.abs(medVoice - medRef) >= 9.5 ? Math.round((medVoice - medRef) / 12) * 12 : 0;
  return Array.from({ length: brickCount }, (_, k) => {
    const idx =
      valid.length === brickCount
        ? k
        : Math.min(valid.length - 1, Math.round((k * (valid.length - 1)) / Math.max(1, brickCount - 1)));
    return valid[idx] + octShift;
  });
}

/**
 * Évalue le coût d'un segment acoustique `[f0, f1]` pour une brique syllabique donnée.
 */
export function scoreDtwSegment(
  st: AcousticStream5ms,
  f0: number,
  f1: number,
  gStart: number,
  gEnd: number,
  maxElSec: number,
  refMidi: number | null
): number {
  const frames = Math.max(1, f1 - f0);
  const vFrames = st.prefVoiced[f1] - st.prefVoiced[f0];
  const wSum = st.prefW[f1] - st.prefW[f0];
  const sSec = f0 * DTW_HOP_SEC;
  const eSec = f1 * DTW_HOP_SEC;
  const dtS = sSec - gStart;
  const dtE = eSec - gEnd;
  const nomDur = Math.max(0.06, gEnd - gStart);
  const dur = eSec - sSec;
  const elasticCost =
    0.72 * Math.pow(dtS / maxElSec, 2) +
    0.28 * Math.pow(dtE / maxElSec, 2) +
    0.25 * Math.pow((dur - nomDur) / Math.max(0.09, nomDur), 2);
  if (vFrames < 3 || wSum < 1e-4) return 6.8 + elasticCost;

  const mu = (st.prefWMidi[f1] - st.prefWMidi[f0]) / wSum;
  const variance = Math.max(0, (st.prefWMidiSq[f1] - st.prefWMidiSq[f0]) / wSum - mu * mu);
  const inner0 = Math.min(f1, f0 + 3);
  const inner1 = Math.max(inner0, f1 - 3);
  const innerValleys = inner1 > inner0 ? st.prefValley[inner1] - st.prefValley[inner0] : 0;
  const hasSplitValley =
    innerValleys >= 2 && st.prefVoiced[inner0] > st.prefVoiced[f0] && st.prefVoiced[f1] > st.prefVoiced[inner1];
  const valleyPen = hasSplitValley ? 1.8 + innerValleys * 0.22 : 0;
  const unvoicedRatio = (frames - vFrames) / frames;
  const captureReward = -1.95 * Math.min(1.4, wSum / Math.max(3.5, frames * 0.36)) - 0.16 * Math.min(28, wSum);
  const pCenterBonus =
    -0.58 *
    (st.pCenterNorm[f0] + (f0 > 0 && st.valley[f0 - 1] ? 0.5 : 0) + Math.min(1.6, st.pitchStep[f0] * 0.55));
  const relBonus = f1 < st.count && st.valley[f1] ? -0.22 : 0;
  const refCost =
    refMidi != null ? mod12Dist(mu, refMidi) * 0.85 + Math.min(2.4, Math.abs(mu - refMidi) * 0.12) : 0;
  return (
    captureReward +
    1.35 * Math.min(8.5, variance) +
    1.15 * unvoicedRatio +
    valleyPen +
    pCenterBonus +
    relBonus +
    refCost +
    elasticCost
  );
}

/**
 * Détecte si la trame `f0` coupe en plein cœur d'un plateau vocalique continu sans creux,
 * sans vallée et sans saut de hauteur (protection anti-vol de trames sur apocope PT-BR).
 */
export function isStealingPreviousNucleusTail(st: AcousticStream5ms, f0: number): boolean {
  if (f0 <= 1) return false;
  if (st.voiced[f0 - 1] === 0 || st.voiced[f0 - 2] === 0) return false;
  const vLo = Math.max(0, f0 - 4);
  const vHi = Math.min(st.count, f0 + 2);
  if (st.prefValley[vHi] - st.prefValley[vLo] > 0) return false;

  for (let k = Math.max(0, f0 - 1); k < Math.min(st.count, f0 + 3); k++) {
    if (st.pitchStep[k] >= 0.75) return false;
  }

  let minDipIdx = f0;
  let minDipBefore = Infinity;
  for (let k = Math.max(0, f0 - 6); k <= f0; k++) {
    if (st.rmsNorm[k] < minDipBefore) {
      minDipBefore = st.rmsNorm[k];
      minDipIdx = k;
    }
  }
  let peakBeforeDip = 0;
  for (let k = Math.max(0, minDipIdx - 16); k < minDipIdx; k++) {
    if (st.rmsNorm[k] > peakBeforeDip) peakBeforeDip = st.rmsNorm[k];
  }
  if (peakBeforeDip > 0.15 && minDipBefore < peakBeforeDip * 0.80) return false;

  return true;
}
