/**
 * syllableNoteViterbiDecoder.ts
 * Étage 4 : Décodage conjoint des N notes façon *Tony* (Viterbi au niveau Syllabe + Noyau
 * psychoacoustique Prosogram `sigma = 0.18 st` démodulé du vibrato + Prieur doux de Gamme Active
 * + Cohérence d'ambitus anti-octave + Doute strict ratio < 0.68).
 */
import type { PitchCurvePoint, DoubtReason } from '../types/vocalPack.types';
import type { AlignedSyllableWindow } from './syllableVocalDtwAligner';
import {
  integrateProsogramNucleus,
  prepareProsogramCurve,
  type ProsogramNucleusEstimate,
  type ProsogramPreparedCurve,
} from './prosogramPitchIntegrator';
import { UNCERTAIN_PROB_RATIO_THRESHOLD } from './vowelCorePitchEstimator';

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
        cands: [fb],
        rawLikes: new Map([[fb, 1]]),
        logEmits: [-0.5],
      };
    }

    const mCal = est.calibratedMidiFloat;
    const center = Math.max(minMidi, Math.min(maxMidi, Math.round(mCal)));
    const candSet = new Set<number>();
    for (let m = Math.max(minMidi, center - 3); m <= Math.min(maxMidi, center + 3); m++) candSet.add(m);
    const cands = Array.from(candSet).sort((a, b) => a - b);
    const rawLikes = new Map<number, number>();
    let sumL = 0;
    for (const m of cands) {
      const baseL = est.semitoneLikelihood(m, tuningOffset);
      rawLikes.set(m, baseL);
      sumL += baseL;
    }

    const frankChromatic = !inScale(center) && Math.abs(mCal - center) < 0.20 && est.voicedCount >= 3 && est.avgConfidence >= 0.30;
    const logEmits = cands.map((m) => {
      let score = Math.log(Math.max(1e-6, (rawLikes.get(m) ?? 0) / Math.max(1e-9, sumL)));
      if (hasScale && !frankChromatic && inScale(m)) score += 0.62;
      const ambDev = Math.abs(m - phraseAnchor);
      if (ambDev > 8.5) score -= (ambDev - 8.5) * 0.22;
      return score;
    });

    return {
      hasVoice: true,
      perceivedMidiFloat: est.perceivedMidiFloat,
      calibratedMidiFloat: mCal,
      avgConfidence: est.avgConfidence,
      cands,
      rawLikes,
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
    const pulledOffAcoustic = hasScale && chosenMidi !== acousticMidi;
    const frankOutOfScale = hasScale && !inScale(chosenMidi);

    let altMidi = Math.max(minMidi, Math.min(maxMidi, chosenMidi + stepDir));
    let isUncertain: boolean;
    let doubtReason: DoubtReason | undefined;
    let certaintyRatio = 1;

    if (pulledOffAcoustic) {
      altMidi = acousticMidi;
      isUncertain = true;
      doubtReason = 'out_of_scale';
      const lChosen = em.rawLikes.get(chosenMidi) ?? est.semitoneLikelihood(chosenMidi, tuningOffset);
      const lAlt = em.rawLikes.get(altMidi) ?? est.semitoneLikelihood(altMidi, tuningOffset);
      certaintyRatio = lChosen / Math.max(1e-9, lChosen + lAlt);
    } else if (frankOutOfScale) {
      const scaleNeighbor = [chosenMidi + stepDir, chosenMidi - stepDir, chosenMidi + 2 * stepDir, chosenMidi - 2 * stepDir]
        .find((c) => c >= minMidi && c <= maxMidi && inScale(c));
      altMidi = scaleNeighbor ?? altMidi;
      isUncertain = true;
      doubtReason = 'out_of_scale';
      const lChosen = em.rawLikes.get(chosenMidi) ?? est.semitoneLikelihood(chosenMidi, tuningOffset);
      const lAlt = em.rawLikes.get(altMidi) ?? est.semitoneLikelihood(altMidi, tuningOffset);
      certaintyRatio = lChosen / Math.max(1e-9, lChosen + lAlt);
    } else {
      const lChosen = em.rawLikes.get(chosenMidi) ?? est.semitoneLikelihood(chosenMidi, tuningOffset);
      const lAlt = em.rawLikes.get(altMidi) ?? est.semitoneLikelihood(altMidi, tuningOffset);
      certaintyRatio = lChosen / Math.max(1e-9, lChosen + lAlt);
      isUncertain = certaintyRatio < UNCERTAIN_PROB_RATIO_THRESHOLD;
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
