/**
 * vocalOnsetDetector.ts
 * Détection automatique du P-Center / Onset Vocal et auto-calage de l'ancre T1 sur `firstActiveStepSec` (< 125 lignes).
 * Ne prend jamais le début brut d'un temps d'anacrouse (`T3.0`) s'il débute par un silence ou contretemps (`[3]_`).
 */
import type { TimeAnchor } from '../types/toadaDocument.types';
import type { VocalStepData } from '../types/vocalPack.types';
import { getStepTimeWindowSec } from '../utils/tripletBeatHelper';

export interface AutoSnapT1Params {
  pcm: Float32Array;
  sampleRate: number;
  bpm: number;
  timeAnchors?: TimeAnchor[];
  anacrusisSteps?: VocalStepData[];
  mainSteps?: VocalStepData[];
  subdivPerBeat?: number;
  hasAnacrusis: boolean;
  beatsPerMeasure: number;
  expectedT1Sec: number;
}

function isStepVocalAttack(step?: VocalStepData): boolean {
  return Boolean(step && step.active && !step.isTie && step.note !== '───' && step.tripletSlot !== 'unused');
}

/**
 * Calcule le décalage exact (en secondes) entre `M1 • T1` et le 1er pas syllabique actif (`firstActiveStepSec - T1`).
 */
export function computeExpectedVocalEntryOffsetSec(
  bpm: number,
  timeAnchors: TimeAnchor[] | undefined,
  hasAnacrusis: boolean,
  beatsPerMeasure: number,
  anacrusisSteps?: VocalStepData[],
  mainSteps?: VocalStepData[],
  subdivPerBeat = 4
): number {
  const beatDur = 60 / Math.max(30, bpm || 88);
  const B = Math.max(1, beatsPerMeasure || 4), subdiv = Math.max(1, subdivPerBeat || 4);

  if (hasAnacrusis && anacrusisSteps && anacrusisSteps.length > 0) {
    const idxA = anacrusisSteps.findIndex(isStepVocalAttack);
    if (idxA >= 0) {
      const anacBeats = (anacrusisSteps.length / subdiv) || B;
      return getStepTimeWindowSec(anacrusisSteps, idxA, -anacBeats * beatDur, beatDur).startSec;
    }
  }
  if (mainSteps && mainSteps.length > 0) {
    const hasAnyActive = mainSteps.some(isStepVocalAttack) || (anacrusisSteps?.some(isStepVocalAttack) ?? false);
    const idxM = mainSteps.findIndex(isStepVocalAttack);
    if (hasAnyActive && idxM >= 0) {
      return getStepTimeWindowSec(mainSteps, idxM, 0, beatDur).startSec;
    }
  }

  const firstSung = timeAnchors?.find(
    (a) => !a.isInitialRest && !a.isRest && !a.isSustainedHold && ((a.syllables && a.syllables.length > 0) || (a.textSlice && a.textSlice.trim().length > 0))
  );

  if (hasAnacrusis) {
    if (firstSung) {
      const defSub = firstSung.hasLeadingRest ? ((firstSung.syllables?.length ?? 1) >= 2 ? 1 : 2) : 0;
      const s0 = firstSung.syllableSubdivs?.[0] ?? defSub;
      if (firstSung.measureOffset === 0) {
        const b = Math.max(1, Math.min(B, firstSung.beat));
        return (-(B - (b - 1)) + s0 / subdiv) * beatDur;
      }
      const mAfterT1 = Math.max(0, firstSung.measureOffset - 1);
      return (mAfterT1 * B + Math.max(0, firstSung.beat - 1) + s0 / subdiv) * beatDur;
    }
    return -1 * beatDur;
  }

  if (firstSung) {
    const m = Math.max(0, firstSung.measureOffset || 0), b = Math.max(1, firstSung.beat || 1);
    const s0 = firstSung.syllableSubdivs?.[0] ?? (firstSung.hasLeadingRest ? 2 : 0);
    return (m * B + (b - 1) + s0 / subdiv) * beatDur;
  }
  return 0;
}

export function computeFirstActiveStepSec(params: Omit<AutoSnapT1Params, 'pcm' | 'sampleRate'>): number {
  return params.expectedT1Sec + computeExpectedVocalEntryOffsetSec(
    params.bpm, params.timeAnchors, params.hasAnacrusis, params.beatsPerMeasure,
    params.anacrusisSteps, params.mainSteps, params.subdivPerBeat
  );
}

/**
 * Détecte l'attaque vocale réelle autour de `firstActiveStepSec` et retourne le `t1OffsetSec` recalé.
 */
export function autoSnapT1ToVocalOnset(params: AutoSnapT1Params): number {
  const { pcm, sampleRate, expectedT1Sec } = params;
  if (!pcm || pcm.length === 0 || sampleRate <= 0) return Math.max(0, expectedT1Sec);

  const totalSec = pcm.length / sampleRate;
  const firstActiveStepSec = computeFirstActiveStepSec(params);
  const entryOffsetSec = firstActiveStepSec - expectedT1Sec;

  const searchStartSec = Math.max(0.02, firstActiveStepSec - 0.45);
  const searchEndSec = Math.min(totalSec - 0.03, firstActiveStepSec + 0.50);
  if (searchEndSec <= searchStartSec + 0.04) return Math.max(0, expectedT1Sec);

  const winSamples = Math.max(64, Math.round(sampleRate * 0.01));
  const hopSamples = Math.max(32, Math.round(sampleRate * 0.005));
  const preNoiseStartSec = Math.max(0.01, searchStartSec - 0.25);
  const startSample = Math.floor(preNoiseStartSec * sampleRate);
  const endSample = Math.min(pcm.length - winSamples, Math.floor(searchEndSec * sampleRate));
  if (endSample <= startSample) return Math.max(0, expectedT1Sec);

  const frames: { timeSec: number; rms: number; inSearchWindow: boolean }[] = [];
  for (let s = startSample; s <= endSample; s += hopSamples) {
    let sumSq = 0, prev = pcm[Math.max(0, s - 1)];
    for (let i = 0; i < winSamples; i++) {
      const cur = pcm[s + i], hp = cur - 0.95 * prev;
      prev = cur; sumSq += hp * hp;
    }
    const timeSec = (s + winSamples * 0.5) / sampleRate;
    frames.push({ timeSec, rms: Math.sqrt(sumSq / winSamples), inSearchWindow: timeSec >= searchStartSec && timeSec <= searchEndSec });
  }

  const searchFrames = frames.filter((f) => f.inSearchWindow);
  if (searchFrames.length < 4) return Math.max(0, expectedT1Sec);

  const sortedAll = [...frames].map((f) => f.rms).sort((a, b) => a - b);
  const sortedSearch = [...searchFrames].map((f) => f.rms).sort((a, b) => a - b);
  const noiseRms = sortedAll[Math.floor(sortedAll.length * 0.15)] ?? 0;
  const peakRms = sortedSearch[Math.floor(sortedSearch.length * 0.95)] ?? 0;
  if (peakRms < Math.max(0.012, noiseRms * 3.0)) return Math.max(0, expectedT1Sec);

  const threshold = noiseRms + 0.22 * (peakRms - noiseRms);
  for (let i = 0; i < searchFrames.length - 1; i++) {
    if (searchFrames[i].rms >= threshold && searchFrames[i + 1].rms >= threshold) {
      return Math.max(0.01, Math.round((searchFrames[i].timeSec - entryOffsetSec) * 1000) / 1000);
    }
  }
  return Math.max(0, expectedT1Sec);
}
