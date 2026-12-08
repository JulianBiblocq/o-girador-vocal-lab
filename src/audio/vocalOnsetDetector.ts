/**
 * vocalOnsetDetector.ts
 * Détection acoustique du P-Center vocalique (démontage complet de R10 : zéro dérivateur HF `cur - 0.95 * prev`)
 * et auto-calage de l'ancre T1 sur l'éclosion vocalique de la première syllabe active (`grammarVersion: 2`).
 */
import type { TimeAnchor } from '../types/toadaDocument.types';
import type { VocalStepData } from '../types/vocalPack.types';
import { getStepTimeWindowSec } from '../utils/tripletBeatHelper';
import {
  computePhoneticPCenterProfile,
  extractFirstSyllableText,
  locatePhoneticPCenterWindow,
} from './pCenterPhoneticDetector';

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
  if (!step || !step.active || step.isTie || step.note === '───' || step.tripletSlot === 'unused') {
    return false;
  }
  if (step.midiNumber !== null && step.midiNumber <= 0) {
    return false;
  }
  const syl = step.syllable?.trim();
  return syl !== '0' && syl !== '𝄽';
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
  const B = Math.max(1, beatsPerMeasure || 4);
  const subdiv = Math.max(1, subdivPerBeat || 4);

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
    (a) =>
      !a.isInitialRest &&
      !a.isRest &&
      !a.isSustainedHold &&
      ((a.syllables && a.syllables.length > 0) || (a.textSlice && a.textSlice.trim().length > 0))
  );

  const minLeadingRestSubdiv = Math.max(1, Math.round(subdiv / 2));

  if (hasAnacrusis) {
    if (firstSung) {
      const rawS0 = firstSung.syllableSubdivs?.[0];
      const s0 = firstSung.hasLeadingRest
        ? Math.max(minLeadingRestSubdiv, rawS0 ?? minLeadingRestSubdiv)
        : (rawS0 ?? 0);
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
    const m = Math.max(0, firstSung.measureOffset || 0);
    const b = Math.max(1, firstSung.beat || 1);
    const rawS0 = firstSung.syllableSubdivs?.[0];
    const s0 = firstSung.hasLeadingRest
      ? Math.max(minLeadingRestSubdiv, rawS0 ?? minLeadingRestSubdiv)
      : (rawS0 ?? 0);
    return (m * B + (b - 1) + s0 / subdiv) * beatDur;
  }
  return 0;
}

export function computeFirstActiveStepSec(params: Omit<AutoSnapT1Params, 'pcm' | 'sampleRate'>): number {
  return params.expectedT1Sec + computeExpectedVocalEntryOffsetSec(
    params.bpm,
    params.timeAnchors,
    params.hasAnacrusis,
    params.beatsPerMeasure,
    params.anacrusisSteps,
    params.mainSteps,
    params.subdivPerBeat
  );
}

/**
 * Détecte le P-Center vocalique réel autour de `firstActiveStepSec` et retourne le `t1OffsetSec` recalé.
 */
export function autoSnapT1ToVocalOnset(params: AutoSnapT1Params): number {
  const { pcm, sampleRate, expectedT1Sec } = params;
  if (!pcm || pcm.length === 0 || sampleRate <= 0) {
    return Math.max(0, expectedT1Sec);
  }

  const totalSec = pcm.length / sampleRate;
  const firstActiveStepSec = computeFirstActiveStepSec(params);
  const entryOffsetSec = firstActiveStepSec - expectedT1Sec;

  const searchStartSec = Math.max(0.02, firstActiveStepSec - 0.45);
  const searchEndSec = Math.min(totalSec - 0.025, firstActiveStepSec + 0.50);
  if (searchEndSec <= searchStartSec + 0.04) {
    return Math.max(0, expectedT1Sec);
  }

  const preNoiseStartSec = Math.max(0.01, searchStartSec - 0.25);
  const firstSyllableText = extractFirstSyllableText({
    hasAnacrusis: params.hasAnacrusis,
    anacrusisSteps: params.anacrusisSteps,
    mainSteps: params.mainSteps,
    timeAnchors: params.timeAnchors,
  });

  const profile = computePhoneticPCenterProfile(pcm, sampleRate, {
    startSec: preNoiseStartSec,
    endSec: searchEndSec,
  });
  const located = locatePhoneticPCenterWindow({
    profile,
    searchStartSec,
    searchEndSec,
    expectedSec: firstActiveStepSec,
    syllableText: firstSyllableText,
    mode: 'first_attack',
  });

  if (!located.found) {
    return Math.max(0, expectedT1Sec);
  }

  return Math.max(0.01, Math.round((located.pCenterSec - entryOffsetSec) * 1000) / 1000);
}
