/**
 * melodynePitchCorrector.ts
 * Processeur DSP non-destructif Melodyne Studio / VariAudio sur [audioStartSec, audioEndSec] :
 * Résolution locale par brique (0..100%), transitions Hermite 25 ms et protection intégrale des consonnes (< 130 lignes).
 */
import type { PitchCurvePoint, VocalStepData, MelodyneRegion } from '../types/vocalPack.types';
import { getStepTimeWindowSec, findLastTiedStepIndex } from '../utils/tripletBeatHelper';
import { isVoicedPitchPoint } from './pitchCurveCleaner';
import {
  foldOctaveDistance, resolveMelodyneGridGeometry, computeIntervalMedianPitch, buildNoteBrickSpans,
  resolveLocalBrickTargetAtTime, decomposePitchAtTime, computeTargetMidiAtTime, type NoteBrickSpan,
} from './melodynePitchDecomposer';
import { analyzeVoicingAndEpochs, type TdPsolaAnalysis } from './tdPsolaEpochDetector';
import { applyTdPsolaPitchCorrection, smoothShiftFramesZeroPhase, type TdPsolaRegionTarget } from './tdPsolaPitchShifter';

export { foldOctaveDistance };

export interface BrickPitchOffset {
  startSec: number; endSec: number; holdStartSec: number;
  targetMidi: number; sungMedian: number; deltaSemitones: number; effectiveShift: number;
}

export function buildBrickVariAudioRegions(
  allSteps: VocalStepData[], totalDurationSec: number, tGridStart?: number, gridDur?: number, useGridBounds = false
): MelodyneRegion[] {
  if (!allSteps?.length || totalDurationSec <= 0) return [];
  const geom = resolveMelodyneGridGeometry(allSteps, totalDurationSec, tGridStart, gridDur);
  const beatDur = (geom.gridDur / allSteps.length) * 4, out: MelodyneRegion[] = [];
  for (let i = 0; i < allSteps.length; i++) {
    const st = allSteps[i];
    if (st.tripletSlot === 'unused' || !st.active || st.note === '───' || st.isTie) continue;
    const endIdx = findLastTiedStepIndex(allSteps, i), pull = Math.max(0, Math.min(100, Math.round(st.melodynePullPct ?? 0)));
    if (pull > 0) {
      const nom = getStepTimeWindowSec(allSteps, i, geom.tGridStart, beatDur);
      const hasAudio = !useGridBounds && st.audioStartSec !== undefined && st.audioEndSec !== undefined && st.audioEndSec > st.audioStartSec;
      const bStart = Math.max(0, Math.round((hasAudio ? st.audioStartSec! : nom.startSec) * 1000) / 1000);
      const bEnd = Math.min(totalDurationSec, Math.round((hasAudio ? st.audioEndSec! : nom.endSec) * 1000) / 1000);
      out.push({
        id: `variaudio_brk_${i}`, startSec: bStart, endSec: Math.max(bStart + 0.03, bEnd),
        pitchCenterPct: pull, driftCorrectionPct: Math.round(pull * 0.85), flattenPct: Math.round(pull * 0.45),
        targetMidiOverride: st.midiNumber ?? undefined,
      });
    }
    i = endIdx;
  }
  return out;
}

export function findTargetMidiForRegion(
  r: MelodyneRegion, allSteps: VocalStepData[], totalDurationSec: number,
  fallbackMidi = 60, tGridStart?: number, gridDur?: number, queryTimeSec?: number
): number {
  if (r.targetMidiOverride && r.targetMidiOverride > 0) return r.targetMidiOverride;
  if (!allSteps?.length || totalDurationSec <= 0) return fallbackMidi;
  const bricks = buildNoteBrickSpans(allSteps, [], totalDurationSec, tGridStart, gridDur);
  return resolveLocalBrickTargetAtTime(bricks, queryTimeSec ?? (r.startSec + r.endSec) / 2, fallbackMidi, r.targetMidiOverride).targetMidi;
}

export function computeRegionMedianPitch(rawPitchCurve: PitchCurvePoint[], startSec: number, endSec: number, fallbackMidi = 60): number {
  return computeIntervalMedianPitch(rawPitchCurve, startSec, endSec, fallbackMidi);
}

const isRegionActive = (r: MelodyneRegion) => (r.pitchCenterPct ?? 0) > 0 || (r.driftCorrectionPct ?? 0) > 0 || (r.flattenPct ?? 0) > 0;

function hermiteBorderWeight(t: number, s: number, e: number, ramp = 0.025, hasPrev = false, hasNext = false): number {
  const dur = e - s, eff = Math.min(ramp, dur * 0.35);
  if (dur <= 0 || t < s || t > e) return 0;
  if (eff <= 1e-4) return 1;
  if (!hasPrev && t < s + eff) { const u = (t - s) / eff; return u * u * (3 - 2 * u); }
  if (!hasNext && t > e - eff) { const u = (e - t) / eff; return u * u * (3 - 2 * u); }
  return 1;
}

export function computeCorrectedPitchCurve(
  rawPitchCurve: PitchCurvePoint[], allSteps: VocalStepData[], totalDurationSec: number,
  regions: MelodyneRegion[] = [], tGridStart?: number, gridDur?: number
): PitchCurvePoint[] {
  if (!rawPitchCurve?.length) return rawPitchCurve;
  const isWarped = rawPitchCurve.some((p) => p.audioTimeSec !== undefined && Math.abs(p.audioTimeSec - p.timeSec) > 0.006);
  const stepsForCurve = isWarped
    ? allSteps.map((s) => ({ ...s, audioStartSec: undefined, audioEndSec: undefined, physicalOnsetSec: undefined, pCenterSec: undefined }))
    : allSteps;
  const activeRegions = [...buildBrickVariAudioRegions(stepsForCurve, totalDurationSec, tGridStart, gridDur, isWarped), ...(regions || [])].filter(isRegionActive);
  if (!activeRegions.length) return rawPitchCurve;
  const bricks = buildNoteBrickSpans(stepsForCurve, rawPitchCurve, totalDurationSec, tGridStart, gridDur);
  const rawShifts = new Float32Array(rawPitchCurve.length), activeMask = new Uint8Array(rawPitchCurve.length);
  for (let i = 0; i < rawPitchCurve.length; i++) {
    const pt = rawPitchCurve[i];
    if (!isVoicedPitchPoint(pt)) continue;
    const r = activeRegions.find((reg) => pt.timeSec >= reg.startSec && pt.timeSec <= reg.endSec);
    if (!r) continue;
    activeMask[i] = 1;
    const hasPrev = activeRegions.some((o) => o !== r && Math.abs(o.endSec - r.startSec) <= 0.035);
    const hasNext = activeRegions.some((o) => o !== r && Math.abs(o.startSec - r.endSec) <= 0.035);
    const decomp = decomposePitchAtTime(rawPitchCurve, bricks, pt.timeSec, Math.round(pt.midiFloat), r.targetMidiOverride);
    rawShifts[i] = computeTargetMidiAtTime(decomp, r).shiftSemitones * hermiteBorderWeight(pt.timeSec, r.startSec, r.endSec, 0.025, hasPrev, hasNext);
  }
  const smoothed = smoothShiftFramesZeroPhase(rawShifts, 1);
  return rawPitchCurve.map((pt, i) => {
    if (!isVoicedPitchPoint(pt) || !activeMask[i]) return pt;
    const m = Math.round((pt.midiFloat + smoothed[i]) * 100) / 100;
    return { ...pt, midiFloat: m, midi: m, voiced: true };
  });
}

export function correctAudioPitchWithMelodyne(
  rawAudio: Float32Array, sampleRate: number, totalDurationSec: number,
  rawPitchCurve: PitchCurvePoint[], allSteps: VocalStepData[], regions: MelodyneRegion[],
  tGridStart?: number, gridDur?: number, precomputedAnalysis?: TdPsolaAnalysis, precomputedBricks?: NoteBrickSpan[]
): Float32Array {
  if (!rawAudio?.length) return new Float32Array(rawAudio);
  const audioCurve = rawPitchCurve.some((p) => p.audioTimeSec !== undefined)
    ? rawPitchCurve.map((p) => (p.audioTimeSec !== undefined ? { ...p, timeSec: p.audioTimeSec } : p))
    : rawPitchCurve;
  const activeRegions = [...buildBrickVariAudioRegions(allSteps, totalDurationSec, tGridStart, gridDur), ...(regions || [])].filter(isRegionActive);
  if (!activeRegions.length) return new Float32Array(rawAudio);
  const bricks = precomputedBricks ?? buildNoteBrickSpans(allSteps, audioCurve, totalDurationSec, tGridStart, gridDur);
  const analysis = precomputedAnalysis ?? analyzeVoicingAndEpochs(rawAudio, sampleRate, audioCurve, bricks);
  const targets: TdPsolaRegionTarget[] = activeRegions.map((r) => {
    const hasPrev = activeRegions.some((o) => o !== r && Math.abs(o.endSec - r.startSec) <= 0.035);
    const hasNext = activeRegions.some((o) => o !== r && Math.abs(o.startSec - r.endSec) <= 0.035);
    return {
      startSec: r.startSec, endSec: r.endSec,
      shiftSemitonesAt: (tSec: number) => computeTargetMidiAtTime(decomposePitchAtTime(audioCurve, bricks, tSec, 60, r.targetMidiOverride), r).shiftSemitones * hermiteBorderWeight(tSec, r.startSec, r.endSec, 0.025, hasPrev, hasNext),
    };
  });
  return applyTdPsolaPitchCorrection(rawAudio, sampleRate, analysis, targets);
}

export function ensureRegionForMovedBrick(regions: MelodyneRegion[], allSteps: VocalStepData[], rootIdx: number, totalDurationSec: number, tGridStart?: number, gridDur?: number): MelodyneRegion[] {
  if (!allSteps || rootIdx < 0 || rootIdx >= allSteps.length || totalDurationSec <= 0) return regions;
  return buildBrickVariAudioRegions(allSteps, totalDurationSec, tGridStart, gridDur);
}
