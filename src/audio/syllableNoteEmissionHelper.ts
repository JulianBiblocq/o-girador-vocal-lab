/**
 * syllableNoteEmissionHelper.ts
 * Construction des émissions Prosogram/Gamme, garde-fou de noyau faible (`< 6 %` d'énergie
 * ou `< 3` trames voisées fiables), ancrage mélodique local pour les fenêtres sans voix
 * et résolution des motifs de doute pour `syllableNoteViterbiDecoder.ts` (Lot 8a).
 */
import type { DoubtReason } from '../types/vocalPack.types';
import {
  PROSOGRAM_INTONATION_TWO_SIGMA_SQ,
  type ProsogramNucleusEstimate,
  type ProsogramPreparedCurve,
} from './prosogramPitchIntegrator';
import { UNCERTAIN_PROB_RATIO_THRESHOLD } from './vowelCorePitchEstimator';
import { isCrispChromaticOutOfScale, isFrankChromaticNucleus } from './syllableChromaticGuard';

export const SCALE_PRIOR_LOG_BONUS = 3.6;
export const MIN_RELATIVE_VOWEL_ENERGY_RATIO = 0.06;
export const MIN_RELIABLE_VOICED_FRAMES = 3;
export const RELIABLE_FRAME_CONF_THRESH = 0.35;

export interface SyllableViterbiEmission {
  hasVoice: boolean;
  perceivedMidiFloat: number;
  calibratedMidiFloat: number;
  avgConfidence: number;
  twoSigmaSq: number;
  frankChromatic: boolean;
  cands: number[];
  logEmits: number[];
}

export interface PhraseEnergyReference {
  peakEnergy: number;
  peakRms: number;
  minFramesRequired: number;
}

export function computePhraseEnergyReference(prepared: ProsogramPreparedCurve): PhraseEnergyReference {
  const { pitchCurve, audioTimes, voicedMask, rawEnergy } = prepared;
  let peakEnergy = 0;
  let peakRms = 0;
  const hops: number[] = [];

  for (let i = 0; i < pitchCurve.length; i++) {
    if (i > 0) {
      const dt = audioTimes[i] - audioTimes[i - 1];
      if (dt > 0.001 && dt < 0.10) hops.push(dt);
    }
    if (!voicedMask[i]) continue;
    if (rawEnergy[i] > peakEnergy) peakEnergy = rawEnergy[i];
    const r = pitchCurve[i].rms ?? 0;
    if (r > peakRms) peakRms = r;
  }

  let medHop = 0.005;
  if (hops.length > 0) {
    hops.sort((a, b) => a - b);
    medHop = hops[hops.length >> 1];
  }
  const minFramesRequired = medHop <= 0.015 ? MIN_RELIABLE_VOICED_FRAMES : 2;
  return { peakEnergy, peakRms, minFramesRequired };
}

export function isValidVoicedNucleus(
  est: ProsogramNucleusEstimate | null,
  prepared: ProsogramPreparedCurve,
  energyRef: PhraseEnergyReference
): est is ProsogramNucleusEstimate {
  if (!est || est.voicedCount < energyRef.minFramesRequired) return false;
  const { pitchCurve, rawEnergy } = prepared;

  let reliableCount = 0;
  let winPeakEnergy = 0;
  let winPeakRms = 0;
  let hasExplicitRms = false;
  for (const idx of est.indices) {
    const pt = pitchCurve[idx];
    const conf = pt.confidence ?? 0.9;
    if (conf >= RELIABLE_FRAME_CONF_THRESH) reliableCount++;
    if (rawEnergy[idx] > winPeakEnergy) winPeakEnergy = rawEnergy[idx];
    if (pt.rms !== undefined) {
      hasExplicitRms = true;
      if (pt.rms > winPeakRms) winPeakRms = pt.rms;
    }
  }
  if (reliableCount < energyRef.minFramesRequired) return false;
  if (energyRef.peakEnergy > 0 && winPeakEnergy < energyRef.peakEnergy * MIN_RELATIVE_VOWEL_ENERGY_RATIO) {
    return false;
  }
  if (hasExplicitRms && energyRef.peakRms > 0 && winPeakRms < energyRef.peakRms * MIN_RELATIVE_VOWEL_ENERGY_RATIO) {
    return false;
  }
  return true;
}

export function findNearestScaleCandidate(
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

/**
 * Construit les candidats d'une fenêtre sans voix en l'ancrant sur le voisinage mélodique local
 * (notes voisées précédente / suivante dans la phrase), jamais sur un saut arbitraire vers une tonique grave.
 */
export function buildUnvoicedLocalEmission(params: {
  index: number;
  validEstList: Array<ProsogramNucleusEstimate | null>;
  phraseAnchor: number;
  comfortMidi: number;
  minMidi: number;
  maxMidi: number;
  hasScale: boolean;
  inScale: (m: number) => boolean;
}): SyllableViterbiEmission {
  const { index, validEstList, phraseAnchor, comfortMidi, minMidi, maxMidi, hasScale, inScale } = params;
  const clampM = (v: number) => Math.max(minMidi, Math.min(maxMidi, Math.round(v)));

  let prevMidi: number | null = null;
  for (let j = index - 1; j >= 0; j--) {
    if (validEstList[j]) {
      prevMidi = clampM(validEstList[j]!.calibratedMidiFloat);
      break;
    }
  }
  let nextMidi: number | null = null;
  for (let j = index + 1; j < validEstList.length; j++) {
    if (validEstList[j]) {
      nextMidi = clampM(validEstList[j]!.calibratedMidiFloat);
      break;
    }
  }

  const anchor = prevMidi !== null && nextMidi !== null
    ? clampM(0.5 * (prevMidi + nextMidi))
    : (prevMidi ?? nextMidi ?? clampM(phraseAnchor || comfortMidi));

  const candSet = new Set<number>();
  const addNeighborhood = (center: number) => {
    for (let d = -2; d <= 2; d++) {
      const m = clampM(center + d);
      if (!hasScale || inScale(m)) candSet.add(m);
    }
  };
  addNeighborhood(anchor);
  if (prevMidi !== null) addNeighborhood(prevMidi);
  if (nextMidi !== null) addNeighborhood(nextMidi);
  if (candSet.size === 0) candSet.add(anchor);

  const cands = Array.from(candSet).sort((a, b) => a - b);
  const prefRef = prevMidi ?? anchor;
  const logEmits = cands.map((m) => -0.5 - 0.04 * Math.abs(m - prefRef));

  return {
    hasVoice: false,
    perceivedMidiFloat: anchor,
    calibratedMidiFloat: anchor,
    avgConfidence: 0.2,
    twoSigmaSq: PROSOGRAM_INTONATION_TWO_SIGMA_SQ,
    frankChromatic: false,
    cands,
    logEmits,
  };
}

export function buildVoicedNucleusEmission(params: {
  est: ProsogramNucleusEstimate;
  tuningOffset: number;
  phraseAnchor: number;
  phrasePeakVowelEnergy?: number;
  minMidi: number;
  maxMidi: number;
  hasScale: boolean;
  inScale: (m: number) => boolean;
}): SyllableViterbiEmission {
  const { est, tuningOffset, phraseAnchor, phrasePeakVowelEnergy = 0, minMidi, maxMidi, hasScale, inScale } = params;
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

  const frankChromatic = isFrankChromaticNucleus({
    est,
    centerMidi: center,
    hasScale,
    inScale,
    phrasePeakVowelEnergy,
  });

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
}

export function resolveSyllableDoubtMetadata(params: {
  em: SyllableViterbiEmission;
  est: ProsogramNucleusEstimate;
  chosenMidi: number;
  phrasePeakVowelEnergy?: number;
  minMidi: number;
  maxMidi: number;
  hasScale: boolean;
  inScale: (m: number) => boolean;
}): { altMidi: number; isUncertain: boolean; doubtReason?: DoubtReason; certaintyRatio: number } {
  const { em, est, chosenMidi, phrasePeakVowelEnergy = 0, minMidi, maxMidi, hasScale, inScale } = params;
  const mCal = em.calibratedMidiFloat;
  const acousticMidi = Math.max(minMidi, Math.min(maxMidi, Math.round(mCal)));
  const stepDir: 1 | -1 = mCal >= chosenMidi ? 1 : -1;

  const evalPosteriorLike = (m: number): number => {
    const scaleFactor = hasScale && !em.frankChromatic && inScale(m) ? Math.exp(SCALE_PRIOR_LOG_BONUS) : 1;
    const diff = mCal - m;
    return Math.exp(-(diff * diff) / em.twoSigmaSq) * scaleFactor;
  };

  const isCrispChromaticOut = isCrispChromaticOutOfScale({
    est,
    acousticMidi,
    chosenMidi,
    hasScale,
    inScale,
    phrasePeakVowelEnergy,
  });
  const frankOutOfScale = hasScale && !inScale(chosenMidi);

  let altMidi = Math.max(minMidi, Math.min(maxMidi, chosenMidi + stepDir));
  if (isCrispChromaticOut) {
    altMidi = acousticMidi;
    const lChosen = evalPosteriorLike(chosenMidi);
    const lAlt = evalPosteriorLike(altMidi);
    return { altMidi, isUncertain: true, doubtReason: 'out_of_scale', certaintyRatio: lChosen / Math.max(1e-9, lChosen + lAlt) };
  }
  if (frankOutOfScale) {
    altMidi = findNearestScaleCandidate(mCal, chosenMidi, minMidi, maxMidi, inScale) ?? altMidi;
    const lChosen = evalPosteriorLike(chosenMidi);
    const lAlt = evalPosteriorLike(altMidi);
    return { altMidi, isUncertain: true, doubtReason: 'out_of_scale', certaintyRatio: lChosen / Math.max(1e-9, lChosen + lAlt) };
  }

  if (hasScale) {
    altMidi = findNearestScaleCandidate(mCal, chosenMidi, minMidi, maxMidi, inScale) ?? altMidi;
  }
  const lChosen = evalPosteriorLike(chosenMidi);
  const lAlt = evalPosteriorLike(altMidi);
  const certaintyRatio = lChosen / Math.max(1e-9, lChosen + lAlt);
  const isUncertain = certaintyRatio < UNCERTAIN_PROB_RATIO_THRESHOLD && Math.abs(mCal - chosenMidi) > 0.36;
  return {
    altMidi,
    isUncertain,
    doubtReason: isUncertain ? 'between_notes' : undefined,
    certaintyRatio,
  };
}
