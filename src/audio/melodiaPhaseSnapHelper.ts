/**
 * melodiaPhaseSnapHelper.ts
 * Construction du gabarit de briques actives (`anacrusisSteps` + `mainSteps`, pondération temps forts & sauts mélodiques)
 * et estimation paramétrique non-destructive `(grooveOffsetSec, alphaRubato)` sans jamais décaler `cleanPCM` (Démontage R11).
 */
import type { TimeAnchor } from '../types/toadaDocument.types';
import type { VocalStepData } from '../types/vocalPack.types';
import { getStepTimeWindowSec, findLastTiedStepIndex } from '../utils/tripletBeatHelper';
import { alignSyllablesWithTimeAnchors } from '../utils/syllableAligner';
import { createLinearAnalysisBuffer, createPaddedPreviewBuffer } from '../utils/wavEncoder';
import { resolveCanonicalGridOrigin, lockVocalGridPhase } from './vocalGridPhaseLocker';

export interface PhaseTemplateBrick {
  relStartSec: number;
  relEndSec: number;
  bodyW: number;
  attackW: number;
  precededByGap: boolean;
}

export function buildPhaseLockTargetBricks(params: {
  beatDur: number;
  B: number;
  hasAnacrusis: boolean;
  subdiv: number;
  anacrusisSteps?: VocalStepData[];
  mainSteps?: VocalStepData[];
  timeAnchors?: TimeAnchor[];
  referenceMidiNotes?: number[] | null;
}): PhaseTemplateBrick[] {
  const { beatDur, B, hasAnacrusis, subdiv, anacrusisSteps, mainSteps, timeAnchors, referenceMidiNotes } = params;
  let steps: VocalStepData[] = [];
  const hasProvidedSteps = [...(anacrusisSteps || []), ...(mainSteps || [])].some(
    (s) => s.active && !s.isTie && s.note !== '───'
  );
  if (hasProvidedSteps) {
    const anacPad =
      hasAnacrusis && (!anacrusisSteps || anacrusisSteps.length === 0)
        ? Array.from({ length: B * subdiv }, (_, i) => ({
            stepIndex: i,
            active: false,
            note: '',
            midiNumber: 0,
            velocity: 0,
            decay: beatDur / subdiv,
          }))
        : anacrusisSteps || [];
    steps = (hasAnacrusis ? [...anacPad, ...(mainSteps || [])] : [...(mainSteps || [])]).map((s, idx) => ({
      ...s,
      stepIndex: idx,
    }));
  } else if (timeAnchors?.length) {
    const maxM = Math.max(2, ...timeAnchors.map((a) => a.measureOffset + 1));
    const blank: VocalStepData[] = Array.from({ length: (maxM * B + 1) * subdiv }, (_, i) => ({
      stepIndex: i,
      active: false,
      note: '',
      midiNumber: 0,
      velocity: 100,
      decay: beatDur / subdiv,
    }));
    steps = alignSyllablesWithTimeAnchors(blank, timeAnchors, B, subdiv);
  }

  const gridRelStart = hasAnacrusis ? -B * beatDur : 0;
  const bricks: PhaseTemplateBrick[] = [];
  let prevMidi: number | null = null;
  let brickIdx = 0;

  for (let i = 0; i < steps.length; i++) {
    const s = steps[i];
    if (s.tripletSlot === 'unused' || !s.active || s.isTie || s.note === '───') continue;
    const endIdx = findLastTiedStepIndex(steps, i);
    const win = getStepTimeWindowSec(steps, i, gridRelStart, beatDur);
    const beatPos = win.startSec / beatDur;
    const fracBeat = Math.abs(beatPos - Math.round(beatPos));
    const isDownbeat = fracBeat < 0.04 && Math.round(beatPos) % B === 0;
    const isStrongBeat = fracBeat < 0.04;
    const curMidi = s.midiNumber && s.midiNumber > 0 ? s.midiNumber : referenceMidiNotes?.[brickIdx] ?? null;
    const jumpSt = prevMidi !== null && curMidi !== null ? Math.abs(curMidi - prevMidi) : 0;
    const jumpBoost = jumpSt >= 3 ? 0.55 * Math.min(2.0, jumpSt / 5) : 0;
    const attackW = (isDownbeat ? 1.65 : isStrongBeat ? 1.30 : 0.92) + jumpBoost;
    bricks.push({
      relStartSec: win.startSec,
      relEndSec: win.endSec,
      bodyW: isStrongBeat ? 1.15 : 0.95,
      attackW,
      precededByGap: i === 0 || !steps[i - 1]?.active,
    });
    if (curMidi !== null) prevMidi = curMidi;
    brickIdx++;
    i = endIdx;
  }
  return bricks;
}

/**
 * Prépare les tampons audio alignés strictement sur `t1OffsetSec` canonique (zéro décalage physique
 * destructif) tout en retournant les paramètres `(grooveOffsetSec, alphaRubato)` estimés.
 */
export function resolvePhaseLockedMelodiaPcm(params: {
  cleanPCM: Float32Array;
  sampleRate: number;
  recObj?: { pcm?: Float32Array; sampleRate?: number; t1OffsetSec?: number } | null;
  bpm: number;
  beatsPerMeasure: number;
  measuresCount: number;
  hasAnacrusis: boolean;
  subdivPerBeat: number;
  patternT1Sec?: number;
  trimStartSec?: number;
  trimEndSec?: number;
  lowCutEnabled?: boolean;
  enableTonePolish?: boolean;
  allSteps: VocalStepData[];
  timeAnchors?: TimeAnchor[];
  referenceMidiNotes?: number[] | null;
}): {
  pcm: Float32Array;
  analysisPcm: Float32Array;
  isLinearAnalysis: boolean;
  phaseShifted: boolean;
  grooveOffsetSec: number;
  deltaPhaseSec: number;
  alphaRubato: number;
  canonicalT1Sec: number;
} {
  const {
    cleanPCM,
    sampleRate,
    recObj,
    bpm,
    beatsPerMeasure,
    measuresCount,
    hasAnacrusis,
    subdivPerBeat,
    allSteps,
    timeAnchors,
    referenceMidiNotes,
  } = params;
  const origin = resolveCanonicalGridOrigin({ bpm, beatsPerMeasure, measuresCount, hasAnacrusis, subdivPerBeat });
  const anacLen = hasAnacrusis ? beatsPerMeasure * subdivPerBeat : 0;
  const anacSteps = hasAnacrusis ? allSteps.slice(0, anacLen) : [];
  const mainSteps = hasAnacrusis ? allSteps.slice(anacLen) : allSteps;

  if (recObj?.pcm?.length) {
    const sr = recObj.sampleRate || sampleRate;
    const nomT1 = params.patternT1Sec ?? recObj.t1OffsetSec ?? origin.canonicalT1Sec;
    const locked = lockVocalGridPhase({
      pcm: recObj.pcm,
      sampleRate: sr,
      nominalT1Sec: nomT1,
      bpm,
      beatsPerMeasure,
      hasAnacrusis,
      timeAnchors,
      anacrusisSteps: anacSteps,
      mainSteps,
      referenceMidiNotes,
      subdivPerBeat,
    });
    const tStart = Math.max(0, params.trimStartSec ?? 0);
    const tEnd = params.trimEndSec && params.trimEndSec > 0 ? params.trimEndSec : recObj.pcm.length / sr;
    const analysisPcm = createLinearAnalysisBuffer(
      recObj.pcm,
      sr,
      origin.totalDurationSec,
      tStart,
      tEnd,
      0,
      nomT1,
      origin.canonicalT1Sec
    );
    const pcm = cleanPCM?.length
      ? cleanPCM
      : createPaddedPreviewBuffer(
          recObj.pcm,
          sr,
          origin.totalDurationSec,
          tStart,
          tEnd,
          0,
          params.lowCutEnabled ?? true,
          true,
          params.enableTonePolish !== false,
          nomT1,
          origin.canonicalT1Sec
        );
    return {
      pcm,
      analysisPcm,
      isLinearAnalysis: true,
      phaseShifted: false,
      grooveOffsetSec: locked.grooveOffsetSec,
      deltaPhaseSec: locked.grooveOffsetSec,
      alphaRubato: locked.alphaRubato,
      canonicalT1Sec: origin.canonicalT1Sec,
    };
  }

  if (cleanPCM?.length) {
    const locked = lockVocalGridPhase({
      pcm: cleanPCM,
      sampleRate,
      nominalT1Sec: origin.canonicalT1Sec,
      bpm,
      beatsPerMeasure,
      hasAnacrusis,
      timeAnchors,
      anacrusisSteps: anacSteps,
      mainSteps,
      referenceMidiNotes,
      subdivPerBeat,
    });
    return {
      pcm: cleanPCM,
      analysisPcm: cleanPCM,
      isLinearAnalysis: false,
      phaseShifted: false,
      grooveOffsetSec: locked.grooveOffsetSec,
      deltaPhaseSec: locked.grooveOffsetSec,
      alphaRubato: locked.alphaRubato,
      canonicalT1Sec: origin.canonicalT1Sec,
    };
  }

  return {
    pcm: cleanPCM,
    analysisPcm: cleanPCM,
    isLinearAnalysis: false,
    phaseShifted: false,
    grooveOffsetSec: 0,
    deltaPhaseSec: 0,
    alphaRubato: 1,
    canonicalT1Sec: origin.canonicalT1Sec,
  };
}
