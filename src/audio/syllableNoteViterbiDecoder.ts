/**
 * syllableNoteViterbiDecoder.ts
 * Étage 4 : Décodage conjoint des N notes façon *Tony* (Viterbi au niveau Syllabe + Noyau
 * psychoacoustique Prosogram `sigma = 0.18 st` démodulé du vibrato + Prieur de Gamme Active
 * + Cohérence d'ambitus anti-octave + Doute strict limité à 3 cas musicaux réels).
 */
import type { PitchCurvePoint, DoubtReason } from '../types/vocalPack.types';
import type { AlignedSyllableWindow } from './syllableVocalDtwAligner';
import {
  PROSOGRAM_INTONATION_TWO_SIGMA_SQ,
  integrateProsogramNucleus,
  prepareProsogramCurve,
  type ProsogramNucleusEstimate,
  type ProsogramPreparedCurve,
} from './prosogramPitchIntegrator';
import { UNCERTAIN_PROB_RATIO_THRESHOLD } from './vowelCorePitchEstimator';

const SCALE_PRIOR_LOG_BONUS = 1.75;

export interface DecodedSyllableNote {
  chosenMidi: number;
  altMidi: number;
  originalVoiceMidi?: number;
  isUncertain: boolean;
  pitchConfidence: number;
  doubtReason?: DoubtReason;
}

function transitionLogScore(prevMidi: number, nextMidi: number): number {
  const diff = Math.abs(nextMidi - prevMidi);
  if (diff <= 4) return -0.04 * diff;
  if (diff <= 9) return -0.16 - 0.06 * (diff - 4);
  if (diff >= 11) return -2.65 - 0.25 * (diff - 11);
  return -0.60;
}

function findNearestScaleCandidate(
  targetFloat: number,
  excludeMidi: number,
  minMidi: number,
  maxMidi: number,
  inScale: (m: number) => boolean
): number | null {
  let best: number | null = null;
  let bestDist = Infinity;
  const lo = Math.max(minMidi, excludeMidi - 3);
  const hi = Math.min(maxMidi, excludeMidi + 3);
  for (let c = lo; c <= hi; c++) {
    if (c === excludeMidi || !inScale(c)) continue;
    const dist = Math.abs(targetFloat - c);
    if (dist < bestDist) {
      bestDist = dist;
      best = c;
    }
  }
  return best;
}

export function decodeSyllableNotesViterbi(params: {
  windows: AlignedSyllableWindow[];
  pitchCurve: PitchCurvePoint[];
  tuningOffset: number;
  scaleSet: Set<number> | null;
  preparedProsogram?: ProsogramPreparedCurve;
  pcm?: Float32Array | null;
  sampleRate?: number;
  minMidi?: number;
  maxMidi?: number;
  comfortMidi?: number;
  existingMidis?: Array<number | null>;
}): DecodedSyllableNote[] {
  const {
    windows,
    pitchCurve,
    tuningOffset,
    scaleSet,
    preparedProsogram,
    pcm,
    sampleRate = 48000,
    minMidi = 36,
    maxMidi = 96,
    comfortMidi = 60,
    existingMidis = [],
  } = params;
  const K = windows.length;
  if (K === 0) return [];

  const prepared = preparedProsogram ?? prepareProsogramCurve(pitchCurve, pcm, sampleRate);
  const hasScale = Boolean(scaleSet && scaleSet.size > 0 && scaleSet.size < 12);
  const inScale = (m: number) => !hasScale || scaleSet!.has(((m % 12) + 12) % 12);

  const rawCalMidis: number[] = [];
  const estList: Array<ProsogramNucleusEstimate | null> = windows.map((w) => {
    const est = w.hasVoicedIsland
      ? integrateProsogramNucleus(prepared, w.audioStartSec, w.audioEndSec, tuningOffset)
      : null;
    if (est && est.voicedCount >= 2) rawCalMidis.push(est.calibratedMidiFloat);
    return est;
  });
  rawCalMidis.sort((a, b) => a - b);
  const phraseAnchor = rawCalMidis.length > 0 ? rawCalMidis[Math.floor(rawCalMidis.length / 2)] : comfortMidi;

  const emissions = windows.map((_, k) => {
    const est = estList[k];
    if (!est || est.voicedCount === 0) {
      const fb = Math.max(minMidi, Math.min(maxMidi, Math.round(existingMidis[k] || phraseAnchor || comfortMidi)));
      return {
        hasVoice: false,
        perceivedMidiFloat: fb,
        calibratedMidiFloat: fb,
        avgConfidence: 0.2,
        twoSigmaSq: PROSOGRAM_INTONATION_TWO_SIGMA_SQ,
        frankChromatic: false,
        cands: [fb],
        logEmits: [-0.5],
      };
    }

    const mCal = est.calibratedMidiFloat;
    let weightedVar = 0;
    for (let i = 0; i < est.frameDemodMidis.length; i++) {
      const d = Math.min(1.5, Math.abs((est.frameDemodMidis[i] - tuningOffset) - mCal));
      weightedVar += est.frameWeights[i] * d * d;
    }
    const twoSigmaSq = PROSOGRAM_INTONATION_TWO_SIGMA_SQ + 0.35 * Math.min(0.45, weightedVar);

    const center = Math.max(minMidi, Math.min(maxMidi, Math.round(mCal)));
    const candSet = new Set<number>();
    for (let m = Math.max(minMidi, center - 3); m <= Math.min(maxMidi, center + 3); m++) candSet.add(m);
    const cands = Array.from(candSet).sort((a, b) => a - b);

    const frankChromatic =
      hasScale &&
      !inScale(center) &&
      Math.abs(mCal - center) <= 0.12 &&
      est.durationSec >= 0.085 &&
      est.avgConfidence >= 0.45;

    const rawLikes = new Map<number, number>();
    let sumL = 0;
    for (const m of cands) {
      const scaleFactor = hasScale && !frankChromatic && inScale(m) ? Math.exp(SCALE_PRIOR_LOG_BONUS) : 1;
      const diff = mCal - m;
      const baseL = Math.exp(-(diff * diff) / twoSigmaSq) * scaleFactor;
      rawLikes.set(m, baseL);
      sumL += baseL;
    }

    const logEmits = cands.map((m) => {
      let score = Math.log(Math.max(1e-9, (rawLikes.get(m) ?? 0) / Math.max(1e-12, sumL)));
      const ambDev = Math.abs(m - phraseAnchor);
      if (ambDev > 8.5) score -= (ambDev - 8.5) * 0.22;
      return score;
    });

    return {
      hasVoice: true,
      perceivedMidiFloat: est.perceivedMidiFloat,
      calibratedMidiFloat: mCal,
      avgConfidence: est.avgConfidence,
      twoSigmaSq,
      frankChromatic,
      cands,
      logEmits,
    };
  });

  const dp: number[][] = [emissions[0].logEmits.slice()];
  const back: number[][] = [emissions[0].cands.map(() => 0)];
  for (let k = 1; k < K; k++) {
    const prevE = emissions[k - 1];
    const curE = emissions[k];
    dp[k] = new Array(curE.cands.length).fill(-Infinity);
    back[k] = new Array(curE.cands.length).fill(0);
    for (let ci = 0; ci < curE.cands.length; ci++) {
      let bestScore = -Infinity;
      let bestPi = 0;
      for (let pi = 0; pi < prevE.cands.length; pi++) {
        const s = dp[k - 1][pi] + transitionLogScore(prevE.cands[pi], curE.cands[ci]) + curE.logEmits[ci];
        if (s > bestScore) {
          bestScore = s;
          bestPi = pi;
        }
      }
      dp[k][ci] = bestScore;
      back[k][ci] = bestPi;
    }
  }

  let bestLast = 0;
  let maxFinal = -Infinity;
  for (let ci = 0; ci < dp[K - 1].length; ci++) {
    if (dp[K - 1][ci] > maxFinal) {
      maxFinal = dp[K - 1][ci];
      bestLast = ci;
    }
  }
  const optIdx = new Array<number>(K);
  let cur = bestLast;
  for (let k = K - 1; k >= 0; k--) {
    optIdx[k] = cur;
    cur = back[k][cur];
  }

  return emissions.map((em, k) => {
    const chosenMidi = em.cands[optIdx[k]];
    if (!em.hasVoice) {
      return {
        chosenMidi,
        altMidi: chosenMidi + 1 <= maxMidi ? chosenMidi + 1 : chosenMidi - 1,
        isUncertain: true,
        pitchConfidence: 0.2,
        doubtReason: 'short_or_noisy',
      };
    }

    const mCal = em.calibratedMidiFloat;
    const acousticMidi = Math.max(minMidi, Math.min(maxMidi, Math.round(mCal)));
    const stepDir: 1 | -1 = mCal >= chosenMidi ? 1 : -1;
    const est = estList[k]!;
    const evalPosteriorLike = (m: number): number => {
      const scaleFactor = hasScale && !em.frankChromatic && inScale(m) ? Math.exp(SCALE_PRIOR_LOG_BONUS) : 1;
      const diff = mCal - m;
      return Math.exp(-(diff * diff) / em.twoSigmaSq) * scaleFactor;
    };

    const isCrispChromaticOut =
      hasScale &&
      !inScale(acousticMidi) &&
      chosenMidi !== acousticMidi &&
      Math.abs(mCal - acousticMidi) <= 0.22 &&
      est.durationSec >= 0.085 &&
      est.avgConfidence >= 0.45;
    const frankOutOfScale = hasScale && !inScale(chosenMidi);

    let altMidi = Math.max(minMidi, Math.min(maxMidi, chosenMidi + stepDir));
    let isUncertain: boolean;
    let doubtReason: DoubtReason | undefined;
    let certaintyRatio = 1;

    if (isCrispChromaticOut) {
      altMidi = acousticMidi;
      isUncertain = true;
      doubtReason = 'out_of_scale';
      const lChosen = evalPosteriorLike(chosenMidi);
      const lAlt = evalPosteriorLike(altMidi);
      certaintyRatio = lChosen / Math.max(1e-9, lChosen + lAlt);
    } else if (frankOutOfScale) {
      altMidi = findNearestScaleCandidate(mCal, chosenMidi, minMidi, maxMidi, inScale) ?? altMidi;
      isUncertain = true;
      doubtReason = 'out_of_scale';
      const lChosen = evalPosteriorLike(chosenMidi);
      const lAlt = evalPosteriorLike(altMidi);
      certaintyRatio = lChosen / Math.max(1e-9, lChosen + lAlt);
    } else {
      if (hasScale) {
        altMidi = findNearestScaleCandidate(mCal, chosenMidi, minMidi, maxMidi, inScale) ?? altMidi;
      }
      const lChosen = evalPosteriorLike(chosenMidi);
      const lAlt = evalPosteriorLike(altMidi);
      certaintyRatio = lChosen / Math.max(1e-9, lChosen + lAlt);
      isUncertain = certaintyRatio < UNCERTAIN_PROB_RATIO_THRESHOLD && Math.abs(mCal - chosenMidi) > 0.36;
      doubtReason = isUncertain ? 'between_notes' : undefined;
    }

    return {
      chosenMidi,
      altMidi,
      originalVoiceMidi: Math.round(em.perceivedMidiFloat * 100) / 100,
      isUncertain,
      pitchConfidence: Math.round(Math.min(1, Math.max(0.18, certaintyRatio * em.avgConfidence)) * 100) / 100,
      doubtReason,
    };
  });
}
