/**
 * syllableNoteViterbiDecoder.ts
 * Étage 4 : Décodage conjoint des N notes façon *Tony* (Viterbi au niveau Syllabe + Noyau KDE
 * sigma = 0.14 st + Prieur doux de Gamme Active respectant les notes chromatiques < 20 cents
 * + Cohérence d'ambitus anti-octave + Doute strict ratio < 0.68) (< 128 lignes).
 */
import type { PitchCurvePoint, DoubtReason } from '../types/vocalPack.types';
import type { AlignedSyllableWindow } from './syllableVocalDtwAligner';
import {
  estimateVowelPlateauKdeMode,
  computeSemitoneAcousticLikelihood,
  UNCERTAIN_PROB_RATIO_THRESHOLD,
} from './vowelCorePitchEstimator';

export interface DecodedSyllableNote {
  chosenMidi: number; altMidi: number; originalVoiceMidi?: number;
  isUncertain: boolean; pitchConfidence: number; doubtReason?: DoubtReason;
}

function transitionLogScore(prevMidi: number, nextMidi: number): number {
  const diff = Math.abs(nextMidi - prevMidi);
  if (diff <= 4) return -0.04 * diff;
  if (diff <= 9) return -0.16 - 0.06 * (diff - 4);
  if (diff >= 11) return -2.65 - 0.25 * (diff - 11);
  return -0.60;
}

export function decodeSyllableNotesViterbi(params: {
  windows: AlignedSyllableWindow[]; pitchCurve: PitchCurvePoint[]; weights: number[];
  tuningOffset: number; scaleSet: Set<number> | null;
  minMidi?: number; maxMidi?: number; comfortMidi?: number; existingMidis?: Array<number | null>;
}): DecodedSyllableNote[] {
  const { windows, pitchCurve, weights, tuningOffset, scaleSet, minMidi = 36, maxMidi = 96, comfortMidi = 60, existingMidis = [] } = params;
  const K = windows.length;
  if (K === 0) return [];
  const hasScale = Boolean(scaleSet && scaleSet.size > 0 && scaleSet.size < 12);
  const inScale = (m: number) => !hasScale || scaleSet!.has(((m % 12) + 12) % 12);

  const rawModes: number[] = [];
  const kdeList = windows.map((w) => {
    const kde = w.hasVoicedIsland ? estimateVowelPlateauKdeMode(pitchCurve, w.audioStartSec, w.audioEndSec, weights) : null;
    if (kde && kde.voicedCount >= 2) rawModes.push(kde.modeMidiFloat - tuningOffset);
    return kde;
  });
  rawModes.sort((a, b) => a - b);
  const phraseAnchor = rawModes.length > 0 ? rawModes[Math.floor(rawModes.length / 2)] : comfortMidi;

  const emissions = windows.map((_, k) => {
    const kde = kdeList[k];
    if (!kde || kde.voicedCount === 0) {
      const fb = Math.max(minMidi, Math.min(maxMidi, Math.round(existingMidis[k] || phraseAnchor || comfortMidi)));
      return { hasVoice: false, modeMidiFloat: fb, avgConfidence: 0.2, cands: [fb], rawLikes: new Map([[fb, 1]]), logEmits: [-0.5] };
    }
    const mCal = kde.modeMidiFloat - tuningOffset, center = Math.max(minMidi, Math.min(maxMidi, Math.round(mCal)));
    const candSet = new Set<number>();
    for (let m = Math.max(minMidi, center - 3); m <= Math.min(maxMidi, center + 3); m++) candSet.add(m);
    if (Math.abs(mCal - phraseAnchor) >= 9.5) {
      const folded = center + (mCal < phraseAnchor ? 12 : -12);
      if (folded >= minMidi && folded <= maxMidi) candSet.add(folded);
    }
    const cands = Array.from(candSet).sort((a, b) => a - b), rawLikes = new Map<number, number>();
    let sumL = 0;
    for (const m of cands) {
      const isFolded = Math.abs(m - center) >= 10;
      const baseL = isFolded
        ? computeSemitoneAcousticLikelihood(pitchCurve, kde.indices, weights, m + (m > center ? -12 : 12), tuningOffset) * 0.22
        : computeSemitoneAcousticLikelihood(pitchCurve, kde.indices, weights, m, tuningOffset);
      rawLikes.set(m, baseL); sumL += baseL;
    }
    const frankChromatic = !inScale(center) && Math.abs(mCal - center) < 0.20 && kde.voicedCount >= 3 && kde.avgConfidence >= 0.62;
    const logEmits = cands.map((m) => {
      let score = Math.log(Math.max(1e-6, (rawLikes.get(m) ?? 0) / Math.max(1e-9, sumL)));
      if (hasScale && !frankChromatic && inScale(m)) score += 0.62;
      const ambDev = Math.abs(m - phraseAnchor);
      if (ambDev > 8.5) score -= (ambDev - 8.5) * 0.22;
      return score;
    });
    return { hasVoice: true, modeMidiFloat: kde.modeMidiFloat, avgConfidence: kde.avgConfidence, cands, rawLikes, logEmits };
  });

  const dp: number[][] = [emissions[0].logEmits.slice()], back: number[][] = [emissions[0].cands.map(() => 0)];
  for (let k = 1; k < K; k++) {
    const prevE = emissions[k - 1], curE = emissions[k];
    dp[k] = new Array(curE.cands.length).fill(-Infinity); back[k] = new Array(curE.cands.length).fill(0);
    for (let ci = 0; ci < curE.cands.length; ci++) {
      let bestScore = -Infinity, bestPi = 0;
      for (let pi = 0; pi < prevE.cands.length; pi++) {
        const s = dp[k - 1][pi] + transitionLogScore(prevE.cands[pi], curE.cands[ci]) + curE.logEmits[ci];
        if (s > bestScore) { bestScore = s; bestPi = pi; }
      }
      dp[k][ci] = bestScore; back[k][ci] = bestPi;
    }
  }

  let bestLast = 0, maxFinal = -Infinity;
  for (let ci = 0; ci < dp[K - 1].length; ci++) if (dp[K - 1][ci] > maxFinal) { maxFinal = dp[K - 1][ci]; bestLast = ci; }
  const optIdx = new Array<number>(K);
  let cur = bestLast;
  for (let k = K - 1; k >= 0; k--) { optIdx[k] = cur; cur = back[k][cur]; }

  return emissions.map((em, k) => {
    const chosenMidi = em.cands[optIdx[k]];
    if (!em.hasVoice) {
      return { chosenMidi, altMidi: chosenMidi + 1 <= maxMidi ? chosenMidi + 1 : chosenMidi - 1, isUncertain: true, pitchConfidence: 0.2, doubtReason: 'short_or_noisy' };
    }
    const mCal = em.modeMidiFloat - tuningOffset, stepDir: 1 | -1 = mCal >= chosenMidi ? 1 : -1;
    let altMidi = Math.max(minMidi, Math.min(maxMidi, chosenMidi + stepDir));
    if (hasScale && !inScale(altMidi) && Math.abs(mCal - Math.round(mCal)) >= 0.20) {
      altMidi = [chosenMidi + stepDir, chosenMidi + 2 * stepDir, chosenMidi - stepDir, chosenMidi - 2 * stepDir].find((c) => c !== chosenMidi && c >= minMidi && c <= maxMidi && inScale(c)) ?? altMidi;
    }
    const lChosen = em.rawLikes.get(chosenMidi) ?? computeSemitoneAcousticLikelihood(pitchCurve, kdeList[k]!.indices, weights, chosenMidi, tuningOffset);
    const lAlt = em.rawLikes.get(altMidi) ?? computeSemitoneAcousticLikelihood(pitchCurve, kdeList[k]!.indices, weights, altMidi, tuningOffset);
    const ratio = lChosen / Math.max(1e-9, lChosen + lAlt), isUncertain = ratio < UNCERTAIN_PROB_RATIO_THRESHOLD;
    return {
      chosenMidi, altMidi, originalVoiceMidi: em.modeMidiFloat,
      isUncertain, pitchConfidence: Math.round(Math.min(1, Math.max(0.18, ratio * em.avgConfidence)) * 100) / 100,
      doubtReason: isUncertain ? 'between_notes' : undefined,
    };
  });
}
