/**
 * melodiaPhaseSnapHelper.ts
 * Construction du gabarit de briques actives (`anacrusisSteps` + `mainSteps`, pondération temps forts & sauts mélodiques)
 * et recalage `(deltaPhaseSec, alphaRubato)` pour `[ Cadrer ]`, `[ Analyser tout ]` et `[ Ré-extraire ]` (< 100 lignes).
 */
import type { TimeAnchor } from '../types/toadaDocument.types';
import type { VocalStepData } from '../types/vocalPack.types';
import { getStepTimeWindowSec, findLastTiedStepIndex } from '../utils/tripletBeatHelper';
import { alignSyllablesWithTimeAnchors } from '../utils/syllableAligner';
import { createLinearAnalysisBuffer, createPaddedPreviewBuffer } from '../utils/wavEncoder';
import { resolveCanonicalGridOrigin, lockVocalGridPhase } from './vocalGridPhaseLocker';

export interface PhaseTemplateBrick {
  relStartSec: number; relEndSec: number; bodyW: number; attackW: number; precededByGap: boolean;
}

export function buildPhaseLockTargetBricks(params: {
  beatDur: number; B: number; hasAnacrusis: boolean; subdiv: number;
  anacrusisSteps?: VocalStepData[]; mainSteps?: VocalStepData[];
  timeAnchors?: TimeAnchor[]; referenceMidiNotes?: number[] | null;
}): PhaseTemplateBrick[] {
  const { beatDur, B, hasAnacrusis, subdiv, anacrusisSteps, mainSteps, timeAnchors, referenceMidiNotes } = params;
  let steps: VocalStepData[] = [];
  const hasProvidedSteps = [...(anacrusisSteps || []), ...(mainSteps || [])].some((s) => s.active && !s.isTie && s.note !== '───');
  if (hasProvidedSteps) {
    const anacPad = hasAnacrusis && (!anacrusisSteps || anacrusisSteps.length === 0)
      ? Array.from({ length: B * subdiv }, (_, i) => ({ stepIndex: i, active: false, note: '', midiNumber: 0, velocity: 0, decay: beatDur / subdiv }))
      : (anacrusisSteps || []);
    steps = (hasAnacrusis ? [...anacPad, ...(mainSteps || [])] : [...(mainSteps || [])]).map((s, idx) => ({ ...s, stepIndex: idx }));
  } else if (timeAnchors?.length) {
    const maxM = Math.max(2, ...timeAnchors.map((a) => a.measureOffset + 1));
    const blank: VocalStepData[] = Array.from({ length: (maxM * B + 1) * subdiv }, (_, i) => ({ stepIndex: i, active: false, note: '', midiNumber: 0, velocity: 100, decay: beatDur / subdiv }));
    steps = alignSyllablesWithTimeAnchors(blank, timeAnchors, B, subdiv);
  }

  const gridRelStart = hasAnacrusis ? -B * beatDur : 0, bricks: PhaseTemplateBrick[] = [];
  let prevMidi: number | null = null, brickIdx = 0;
  for (let i = 0; i < steps.length; i++) {
    const s = steps[i];
    if (s.tripletSlot === 'unused' || !s.active || s.isTie || s.note === '───') continue;
    const endIdx = findLastTiedStepIndex(steps, i), win = getStepTimeWindowSec(steps, i, gridRelStart, beatDur);
    const beatPos = win.startSec / beatDur, fracBeat = Math.abs(beatPos - Math.round(beatPos));
    const isDownbeat = fracBeat < 0.04 && Math.round(beatPos) % B === 0, isStrongBeat = fracBeat < 0.04;
    const curMidi = (s.midiNumber && s.midiNumber > 0) ? s.midiNumber : (referenceMidiNotes?.[brickIdx] ?? null);
    const jumpSt = prevMidi !== null && curMidi !== null ? Math.abs(curMidi - prevMidi) : 0;
    const jumpBoost = jumpSt >= 3 ? 0.55 * Math.min(2.0, jumpSt / 5) : 0;
    const attackW = (isDownbeat ? 1.65 : isStrongBeat ? 1.30 : 0.92) + jumpBoost;
    bricks.push({ relStartSec: win.startSec, relEndSec: win.endSec, bodyW: isStrongBeat ? 1.15 : 0.95, attackW, precededByGap: i === 0 || !steps[i - 1]?.active });
    if (curMidi !== null) prevMidi = curMidi;
    brickIdx++; i = endIdx;
  }
  return bricks;
}

export function resolvePhaseLockedMelodiaPcm(params: {
  cleanPCM: Float32Array; sampleRate: number; recObj?: { pcm?: Float32Array; sampleRate?: number; t1OffsetSec?: number } | null;
  bpm: number; beatsPerMeasure: number; measuresCount: number; hasAnacrusis: boolean; subdivPerBeat: number;
  patternT1Sec?: number; trimStartSec?: number; trimEndSec?: number; lowCutEnabled?: boolean; enableTonePolish?: boolean;
  allSteps: VocalStepData[]; timeAnchors?: TimeAnchor[]; referenceMidiNotes?: number[] | null;
}): {
  pcm: Float32Array;
  analysisPcm: Float32Array;
  isLinearAnalysis: boolean;
  phaseShifted: boolean;
  alphaRubato: number;
  canonicalT1Sec: number;
} {
  const { cleanPCM, sampleRate, recObj, bpm, beatsPerMeasure, measuresCount, hasAnacrusis, subdivPerBeat, allSteps, timeAnchors, referenceMidiNotes } = params;
  const origin = resolveCanonicalGridOrigin({ bpm, beatsPerMeasure, measuresCount, hasAnacrusis, subdivPerBeat });
  const anacLen = hasAnacrusis ? beatsPerMeasure * subdivPerBeat : 0;
  const anacSteps = hasAnacrusis ? allSteps.slice(0, anacLen) : [], mainSteps = hasAnacrusis ? allSteps.slice(anacLen) : allSteps;

  if (recObj?.pcm?.length) {
    const sr = recObj.sampleRate || sampleRate, nomT1 = params.patternT1Sec ?? recObj.t1OffsetSec ?? origin.canonicalT1Sec;
    const locked = lockVocalGridPhase({ pcm: recObj.pcm, sampleRate: sr, nominalT1Sec: nomT1, bpm, beatsPerMeasure, hasAnacrusis, timeAnchors, anacrusisSteps: anacSteps, mainSteps, referenceMidiNotes, subdivPerBeat });
    const tStart = Math.max(0, params.trimStartSec ?? 0);
    const tEnd = params.trimEndSec && params.trimEndSec > 0 ? params.trimEndSec : recObj.pcm.length / sr;
    const analysisPcm = createLinearAnalysisBuffer(recObj.pcm, sr, origin.totalDurationSec, tStart, tEnd, 0, locked.lockedT1Sec, origin.canonicalT1Sec);
    if (Math.abs(locked.deltaPhaseSec) >= 0.012 || !cleanPCM?.length) {
      const pcm = createPaddedPreviewBuffer(recObj.pcm, sr, origin.totalDurationSec, tStart, tEnd, 0, params.lowCutEnabled ?? true, true, params.enableTonePolish !== false, locked.lockedT1Sec, origin.canonicalT1Sec);
      return { pcm, analysisPcm, isLinearAnalysis: true, phaseShifted: true, alphaRubato: locked.alphaRubato, canonicalT1Sec: origin.canonicalT1Sec };
    }
    return { pcm: cleanPCM, analysisPcm, isLinearAnalysis: true, phaseShifted: false, alphaRubato: locked.alphaRubato, canonicalT1Sec: origin.canonicalT1Sec };
  }
  if (cleanPCM?.length) {
    const locked = lockVocalGridPhase({ pcm: cleanPCM, sampleRate, nominalT1Sec: origin.canonicalT1Sec, bpm, beatsPerMeasure, hasAnacrusis, timeAnchors, anacrusisSteps: anacSteps, mainSteps, referenceMidiNotes, subdivPerBeat });
    if (Math.abs(locked.deltaPhaseSec) >= 0.015) {
      const pcm = createPaddedPreviewBuffer(cleanPCM, sampleRate, origin.totalDurationSec, 0, cleanPCM.length / sampleRate, 0, false, false, false, locked.lockedT1Sec, origin.canonicalT1Sec);
      return { pcm, analysisPcm: pcm, isLinearAnalysis: false, phaseShifted: true, alphaRubato: locked.alphaRubato, canonicalT1Sec: origin.canonicalT1Sec };
    }
    return { pcm: cleanPCM, analysisPcm: cleanPCM, isLinearAnalysis: false, phaseShifted: false, alphaRubato: locked.alphaRubato, canonicalT1Sec: origin.canonicalT1Sec };
  }
  return { pcm: cleanPCM, analysisPcm: cleanPCM, isLinearAnalysis: false, phaseShifted: false, alphaRubato: 1, canonicalT1Sec: origin.canonicalT1Sec };
}
