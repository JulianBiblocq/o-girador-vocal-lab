/**
 * livretResetHelper.ts
 * Réinitialisation complète du Livret 4 sur origine `t1OffsetSec` avec estimation `alphaRubato`,
 * lissage perceptif continu et projection visuelle sur grille métrique (< 132 lignes).
 */
import type { VocalStepData, PitchCurvePoint, VocalPackExport } from '../types/vocalPack.types';
import type { VocalPatternItem } from '../types/toadaProject.types';
import { extractContinuousPitchCurve } from './pitchExtractor';
import { computePhoneticPCenterProfile } from './pCenterPhoneticDetector';
import { segmentVocalAcousticEvents } from './vocalEventSegmenter';
import { alignAndDecodeVocalHsmm } from './vocalHsmmAligner';
import { quantizePitchToSteps } from './pitchToStepsQuantizer';
import { recalibrateBricksToLocalPitchCurve } from './pitchStepSegmentation';
import { applyLyricsSyllablesToSteps } from '../utils/syllableAligner';
import { resolveFreshTimeAnchors } from '../utils/timeAnchorParser';
import { resolveCanonicalGridOrigin, lockVocalGridPhase, projectPitchCurveToMetricGrid } from './vocalGridPhaseLocker';
import type { ScaleType } from './scaleQuantizer';

export interface ResetLivret1Params {
  rawAudio: Float32Array; analysisAudio?: Float32Array; sampleRate: number; totalDurationSec: number;
  activePattern: VocalPatternItem; initialPack: VocalPackExport; beatsPerMeasure: number;
  measuresCount: number; hasAnacrusis: boolean; t1OffsetSec: number;
  smoothingLevel: number; tonic: string; scaleType: ScaleType; rawTxtCode?: string;
  hardwareLatencyMs?: number; grooveOffsetSec?: number; alphaRubato?: number;
}

export interface ResetLivret1Result {
  freshCurve: PitchCurvePoint[]; newSteps: VocalStepData[];
  anacrusisSteps: VocalStepData[]; mainSteps: VocalStepData[];
  freshAnchors?: import('../types/toadaDocument.types').TimeAnchor[];
}

export function extractProjectRawLyricsSource(project?: any, pat?: VocalPatternItem): string | undefined {
  if (pat?.rawLineCode && /\[(?:M\d+[•·.:])?([1-9]|1[0-2])\]/i.test(pat.rawLineCode)) return pat.rawLineCode;
  const sheetLines: string[] = Array.isArray(project?.sheetLines) ? project.sheetLines.map((s: any) => s?.rawLineCode).filter(Boolean) : [];
  const metaOrig = typeof project?.toadaMeta?.parolesOriginales === 'string' ? project.toadaMeta.parolesOriginales : '';
  const metaRaw = project?.toadaMeta?.rawTxtCode || '';
  return [pat?.rawLineCode, ...sheetLines, metaRaw, metaOrig].filter(Boolean).join('\n') || undefined;
}

export function resetLivret1MelodicData(params: ResetLivret1Params): ResetLivret1Result {
  const { rawAudio, sampleRate, totalDurationSec, activePattern, initialPack, beatsPerMeasure, measuresCount, hasAnacrusis, t1OffsetSec, tonic, scaleType, rawTxtCode } = params;
  const bpm = initialPack.metadata.bpm || 88;
  const beatResolutions = initialPack.metadata.beatResolutions || [4, 4, 4, 4];
  const stepsPerBeat = beatResolutions[0] || 4;
  const origin = resolveCanonicalGridOrigin({ bpm, beatsPerMeasure, measuresCount, hasAnacrusis, explicitT1OffsetSec: t1OffsetSec, subdivPerBeat: stepsPerBeat });
  const freshAnchors = resolveFreshTimeAnchors(activePattern.rawLineCode, activePattern.timeAnchors, beatsPerMeasure, !hasAnacrusis, activePattern.assignedLyricsText, rawTxtCode);

  const hasLinearAnalysis = Boolean(params.analysisAudio && params.analysisAudio.length > 0);
  const f0Source = hasLinearAnalysis ? params.analysisAudio! : rawAudio;
  const analyticalCurve = extractContinuousPitchCurve(f0Source, {
    sampleRate,
    totalDurationSec,
    trimStartSec: 0,
    trimEndSec: totalDurationSec,
    tessitura: activePattern.tessitura,
    isLinearPreConditioned: hasLinearAnalysis,
  });

  const pCenterProfile = computePhoneticPCenterProfile(f0Source, sampleRate, {
    hopSec: 0.005,
    pitchCurve: analyticalCurve,
  });
  const vocalEvents = segmentVocalAcousticEvents(f0Source, sampleRate, analyticalCurve, { pCenterProfile });

  const lock = params.alphaRubato !== undefined || params.grooveOffsetSec !== undefined
    ? { grooveOffsetSec: params.grooveOffsetSec ?? 0, alphaRubato: params.alphaRubato ?? 1 }
    : lockVocalGridPhase({
        pcm: f0Source,
        sampleRate,
        nominalT1Sec: origin.effectiveT1Sec,
        bpm,
        beatsPerMeasure,
        hasAnacrusis,
        timeAnchors: freshAnchors,
        referenceMidiNotes: activePattern.referenceMidiNotes,
        subdivPerBeat: stepsPerBeat,
        vocalEvents,
      });

  const freshCurve = projectPitchCurveToMetricGrid(analyticalCurve, origin.effectiveT1Sec, lock.grooveOffsetSec, lock.alphaRubato);
  const hsmm = alignAndDecodeVocalHsmm({
    analyticalCurve,
    vocalEvents,
    pCenterProfile,
    pcm: f0Source,
    sampleRate,
    bpm,
    beatsPerMeasure,
    measuresCount,
    beatResolutions,
    hasAnacrusis,
    t1OffsetSec: origin.effectiveT1Sec,
    grooveOffsetSec: lock.grooveOffsetSec,
    alphaRubato: lock.alphaRubato,
    trimStartSec: 0,
    trimEndSec: totalDurationSec,
    tonic,
    scaleType,
    referenceMidiNotes: activePattern.referenceMidiNotes,
    timeAnchors: freshAnchors,
    assignedLyricsText: activePattern.assignedLyricsText,
  });

  return {
    freshCurve,
    newSteps: hsmm.allSteps,
    anacrusisSteps: hsmm.anacrusisSteps,
    mainSteps: hsmm.mainSteps,
    freshAnchors,
  };
}

export function upgradeStalePatternStepsIfNeeded(params: {
  rawDefaultSteps: VocalStepData[]; expectedStepsCount: number; rawPitchCurve: PitchCurvePoint[];
  activePattern: VocalPatternItem; initialPack: VocalPackExport; beatsPerMeasure: number;
  measuresCount: number; hasAnac: boolean; t1OffsetSec: number; resPerBeat: number;
  totalDurationSec: number; tonic: string; scaleType: ScaleType; rawPCM: Float32Array;
  sampleRate: number; rawTxtCode?: string;
}): VocalStepData[] {
  const { rawDefaultSteps, expectedStepsCount, rawPitchCurve, activePattern, initialPack, beatsPerMeasure, measuresCount, hasAnac, t1OffsetSec, resPerBeat, totalDurationSec, tonic, scaleType, rawPCM, sampleRate, rawTxtCode } = params;
  const anacLen = hasAnac ? beatsPerMeasure * resPerBeat : 0;
  let cleanedSteps = rawDefaultSteps;
  if (hasAnac && (activePattern.anacrusisSteps?.length || 0) === anacLen && (activePattern.mainSteps?.length || 0) >= expectedStepsCount - resPerBeat) {
    cleanedSteps = [...(activePattern.anacrusisSteps || []), ...(activePattern.mainSteps || []).slice(anacLen)];
  }
  const normalizedExisting = cleanedSteps.map((s, idx) => ({ ...s, stepIndex: idx, isTie: s.active ? s.note === '───' : false }));
  const bpm = initialPack.metadata.bpm || 88;
  const origin = resolveCanonicalGridOrigin({ bpm, beatsPerMeasure, measuresCount, hasAnacrusis: hasAnac, explicitT1OffsetSec: t1OffsetSec, subdivPerBeat: resPerBeat });
  const stepDur = origin.beatDurationSec / resPerBeat;

  if (activePattern.midiLocked || normalizedExisting.some((s) => s.active && s.note !== '───')) {
    if (!activePattern.midiLocked && rawPitchCurve.length > 0 && normalizedExisting.every((s) => !s.manualPitchMoved)) {
      return recalibrateBricksToLocalPitchCurve(normalizedExisting, rawPitchCurve, origin.gridStartSec, stepDur, tonic, scaleType);
    }
    return normalizedExisting;
  }
  const anchors = resolveFreshTimeAnchors(activePattern.rawLineCode, activePattern.timeAnchors, beatsPerMeasure, !hasAnac, activePattern.assignedLyricsText, rawTxtCode);
  if (rawPitchCurve.length > 0) {
    const q = quantizePitchToSteps({ pitchCurve: rawPitchCurve, bpm, beatsPerMeasure, measuresCount, beatResolutions: initialPack.metadata.beatResolutions, trimStartSec: 0, trimEndSec: totalDurationSec, hasAnacrusis: hasAnac, t1OffsetSec: origin.effectiveT1Sec, smoothingLevel: 0.15, tonic, scaleType, pcm: rawPCM, sampleRate, timeAnchors: anchors });
    const rawS = hasAnac ? [...q.anacrusisSteps, ...q.gridSteps] : q.gridSteps;
    const aligned = applyLyricsSyllablesToSteps(rawS, activePattern.assignedLyricsText, anchors, beatsPerMeasure, resPerBeat);
    return recalibrateBricksToLocalPitchCurve(aligned, rawPitchCurve, origin.gridStartSec, stepDur, tonic, scaleType).map((s, idx) => ({ ...s, stepIndex: idx }));
  }
  const baseSteps = (normalizedExisting.length >= expectedStepsCount || normalizedExisting.length === 0)
    ? normalizedExisting
    : [...normalizedExisting, ...Array.from({ length: expectedStepsCount - normalizedExisting.length }, (_, k) => ({ stepIndex: normalizedExisting.length + k, active: false, note: '', midiNumber: 0, velocity: 0, decay: stepDur }))];
  return baseSteps.map((s, idx) => ({ ...s, stepIndex: idx }));
}

export function buildUpdatedVocalPackExport(
  initialPack: VocalPackExport, allSteps: VocalStepData[], hasAnacrusis: boolean, beatsPerMeasure: number, displayedCurve: PitchCurvePoint[]
): VocalPackExport {
  const anacrusisCount = hasAnacrusis ? beatsPerMeasure * (initialPack.metadata.beatResolutions[0] || 4) : 0;
  return {
    ...initialPack, pitchCurve: displayedCurve,
    alignment: { ...initialPack.alignment, anacrusis: { ...initialPack.alignment.anacrusis, hasAnacrusis, steps: hasAnacrusis ? allSteps.slice(0, anacrusisCount) : [] } },
    grid: { steps: (hasAnacrusis ? allSteps.slice(anacrusisCount) : allSteps).map((s, idx) => ({ ...s, stepIndex: idx })), totalSteps: allSteps.length - anacrusisCount },
  };
}
