/**
 * melodiaPhaseSnapHelper.ts
 * Construction du gabarit de briques actives (`anacrusisSteps` + `mainSteps`, pondération temps forts & sauts mélodiques)
 * et estimation paramétrique non-destructive `(grooveOffsetSec, alphaRubato)` sans jamais décaler `cleanPCM` (Démontage R11).
 */
import type { TimeAnchor } from '../types/toadaDocument.types';
import type { VocalStepData } from '../types/vocalPack.types';
import { getStepTimeWindowSec, findLastTiedStepIndex } from '../utils/tripletBeatHelper';
import { alignSyllablesWithTimeAnchors } from '../utils/syllableAligner';
import { createLinearAnalysisBuffer } from '../utils/wavEncoder';
import { resolveCanonicalGridOrigin, lockVocalGridPhase } from './vocalGridPhaseLocker';
import type { VocalAcousticEvent } from './vocalEventTypes';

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
 * Construit le tampon linéaire d'analyse F0 aligné sur `canonicalT1Sec` à partir du PCM brut
 * de prise (`recObj.pcm`), sans jamais altérer ni décaler `cleanPCM`.
 */
export function buildLinearMelodiaAnalysisPcm(params: {
  cleanPCM?: Float32Array | null;
  sampleRate: number;
  recPcm?: Float32Array | null;
  recSampleRate?: number;
  recT1OffsetSec?: number;
  bpm: number;
  beatsPerMeasure: number;
  measuresCount: number;
  hasAnacrusis: boolean;
  subdivPerBeat?: number;
  patternT1Sec?: number;
  trimStartSec?: number;
  trimEndSec?: number;
}): {
  analysisPcm: Float32Array;
  isLinearAnalysis: boolean;
  canonicalT1Sec: number;
  totalDurationSec: number;
} {
  const origin = resolveCanonicalGridOrigin({
    bpm: params.bpm,
    beatsPerMeasure: params.beatsPerMeasure,
    measuresCount: params.measuresCount,
    hasAnacrusis: params.hasAnacrusis,
    subdivPerBeat: params.subdivPerBeat,
  });
  if (params.recPcm?.length) {
    const sr = params.recSampleRate || params.sampleRate;
    const nomT1 = params.patternT1Sec ?? params.recT1OffsetSec ?? origin.canonicalT1Sec;
    const tStart = Math.max(0, params.trimStartSec ?? 0);
    const tEnd =
      params.trimEndSec && params.trimEndSec > 0
        ? params.trimEndSec
        : params.recPcm.length / sr;
    const analysisPcm = createLinearAnalysisBuffer(
      params.recPcm,
      sr,
      origin.totalDurationSec,
      tStart,
      tEnd,
      0,
      nomT1,
      origin.canonicalT1Sec
    );
    return {
      analysisPcm,
      isLinearAnalysis: true,
      canonicalT1Sec: origin.canonicalT1Sec,
      totalDurationSec: origin.totalDurationSec,
    };
  }
  return {
    analysisPcm: params.cleanPCM ?? new Float32Array(0),
    isLinearAnalysis: false,
    canonicalT1Sec: origin.canonicalT1Sec,
    totalDurationSec: origin.totalDurationSec,
  };
}

/**
 * Estime de façon non-destructive `(grooveOffsetSec, alphaRubato)` sur le tampon d'analyse
 * aligné sur `canonicalT1Sec` (appelé exclusivement côté Worker DSP).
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
  allSteps: VocalStepData[];
  timeAnchors?: TimeAnchor[];
  referenceMidiNotes?: number[] | null;
  vocalEvents?: VocalAcousticEvent[];
}): {
  analysisPcm: Float32Array;
  isLinearAnalysis: boolean;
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
    vocalEvents,
  } = params;
  const built = buildLinearMelodiaAnalysisPcm({
    cleanPCM,
    sampleRate,
    recPcm: recObj?.pcm,
    recSampleRate: recObj?.sampleRate,
    recT1OffsetSec: recObj?.t1OffsetSec,
    bpm,
    beatsPerMeasure,
    measuresCount,
    hasAnacrusis,
    subdivPerBeat,
    patternT1Sec: params.patternT1Sec,
    trimStartSec: params.trimStartSec,
    trimEndSec: params.trimEndSec,
  });
  const anacLen = hasAnacrusis ? beatsPerMeasure * subdivPerBeat : 0;
  const anacSteps = hasAnacrusis ? allSteps.slice(0, anacLen) : [];
  const mainSteps = hasAnacrusis ? allSteps.slice(anacLen) : allSteps;
  const effectiveSr = built.isLinearAnalysis ? (recObj?.sampleRate || sampleRate) : sampleRate;

  if (!built.analysisPcm.length) {
    return {
      analysisPcm: built.analysisPcm,
      isLinearAnalysis: built.isLinearAnalysis,
      grooveOffsetSec: 0,
      deltaPhaseSec: 0,
      alphaRubato: 1,
      canonicalT1Sec: built.canonicalT1Sec,
    };
  }

  const locked = lockVocalGridPhase({
    pcm: built.analysisPcm,
    sampleRate: effectiveSr,
    nominalT1Sec: built.canonicalT1Sec,
    bpm,
    beatsPerMeasure,
    hasAnacrusis,
    timeAnchors,
    anacrusisSteps: anacSteps,
    mainSteps,
    referenceMidiNotes,
    subdivPerBeat,
    vocalEvents,
  });

  return {
    analysisPcm: built.analysisPcm,
    isLinearAnalysis: built.isLinearAnalysis,
    grooveOffsetSec: locked.grooveOffsetSec,
    deltaPhaseSec: locked.grooveOffsetSec,
    alphaRubato: locked.alphaRubato,
    canonicalT1Sec: built.canonicalT1Sec,
  };
}
