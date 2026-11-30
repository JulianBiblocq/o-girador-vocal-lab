/**
 * melodicExtractionHelper.ts
 * Pipeline unifié d'extraction pYIN 5 ms + LPC, estimation conjointe `(deltaPhaseSec, alphaRubato)`,
 * lissage perceptif continu (`vocalPerceptualCurveSmoother`), DTW rubato et projection grille métrique (< 130 lignes).
 */
import type { VocalPackExport, PitchCurvePoint, VocalStepData, TimeSignatureString } from '../types/vocalPack.types';
import type { TessituraRange } from '../types/tessitura.types';
import type { TimeAnchor } from '../types/toadaDocument.types';
import type { EffectiveVocalBounds } from '../utils/ambitusStorage';
import { createPaddedPreviewBuffer, audioBufferToWavBase64 } from '../utils/wavEncoder';
import { extractContinuousPitchCurve } from './pitchExtractor';
import { quantizePitchToSteps } from './pitchToStepsQuantizer';
import { reanalyzeNotesOnAlignedSyllables } from './syllableGuidedPitchReanalyzer';
import { applyLyricsSyllablesToSteps } from '../utils/syllableAligner';
import { resolveFreshTimeAnchors } from '../utils/timeAnchorParser';
import { getPatternT1OffsetSec } from '../utils/anacrusisTimingHelper';
import { computeAlignmentMeta } from '../utils/alignmentMath';
import { maskSibilantsInPitchCurve } from './sibilantBreathMasker';
import { smoothPerceptualPitchCurve } from './vocalPerceptualCurveSmoother';
import { resolveCanonicalGridOrigin, lockVocalGridPhase, projectPitchCurveToMetricGrid } from './vocalGridPhaseLocker';

export interface ExtractMelodicParams {
  rawPCM: Float32Array; sampleRate: number; bpm: number; timeSignature: TimeSignatureString;
  measuresCount: number; beatsPerMeasure: number; beatResolutions: number[]; hasAnacrusis: boolean;
  trimStartSec?: number; trimEndSec?: number; referencePitch: string; pitchShiftSemitones?: number;
  tessitura?: TessituraRange; vocalBounds?: Partial<EffectiveVocalBounds>; assignedLyricsText?: string; timeAnchors?: TimeAnchor[];
  anacrusisSteps?: VocalStepData[]; mainSteps?: VocalStepData[];
  lowCutEnabled?: boolean; enableTonePolish?: boolean; t1OffsetSec?: number; referenceMidiNotes?: number[] | null;
  hardwareLatencyMs?: number; enablePhaseLock?: boolean; createdAt?: string;
}

export interface ExtractMelodicResult {
  pack: VocalPackExport; cleanPCM: Float32Array; pitchCurve: PitchCurvePoint[];
  anacrusisSteps: VocalStepData[]; mainSteps: VocalStepData[]; allSteps: VocalStepData[];
  totalDurationSec: number; canonicalT1Sec: number; phaseDeltaSec: number; alphaRubato: number;
}

export function rebuildCanonicalCleanAudio(params: {
  rawPCM: Float32Array; sampleRate: number; bpm: number; measuresCount: number;
  beatsPerMeasure: number; hasAnacrusis: boolean; trimStartSec?: number; trimEndSec?: number;
  t1OffsetSec?: number; lowCutEnabled?: boolean; enableTonePolish?: boolean; hardwareLatencyMs?: number;
}): Float32Array {
  const origin = resolveCanonicalGridOrigin({
    bpm: params.bpm, beatsPerMeasure: params.beatsPerMeasure, measuresCount: params.measuresCount, hasAnacrusis: params.hasAnacrusis,
  });
  const rawT1OffsetSec = getPatternT1OffsetSec(params.hasAnacrusis, origin.measureDurationSec, params.t1OffsetSec);
  const rawTrimStart = Math.max(0, params.trimStartSec ?? 0);
  const rawTrimEnd = params.trimEndSec && params.trimEndSec > 0 ? params.trimEndSec : (params.rawPCM.length / params.sampleRate);
  return createPaddedPreviewBuffer(
    params.rawPCM, params.sampleRate, origin.totalDurationSec, rawTrimStart, rawTrimEnd, 0,
    params.lowCutEnabled ?? true, true, params.enableTonePolish ?? true, rawT1OffsetSec, origin.canonicalT1Sec
  );
}

export function extractPatternMelodicData(params: ExtractMelodicParams): ExtractMelodicResult {
  const {
    rawPCM, sampleRate, bpm, timeSignature, measuresCount, beatsPerMeasure,
    beatResolutions, hasAnacrusis, referencePitch, pitchShiftSemitones = 0,
    tessitura, assignedLyricsText, timeAnchors, lowCutEnabled = true, enableTonePolish = true, referenceMidiNotes,
  } = params;

  const origin = resolveCanonicalGridOrigin({ bpm, beatsPerMeasure, measuresCount, hasAnacrusis });
  const cleanT1OffsetSec = origin.canonicalT1Sec, totalDurationSec = origin.totalDurationSec;
  const nominalRawT1 = getPatternT1OffsetSec(hasAnacrusis, origin.measureDurationSec, params.t1OffsetSec);
  const effectiveAnchors = resolveFreshTimeAnchors(undefined, timeAnchors, beatsPerMeasure, !hasAnacrusis, assignedLyricsText);
  const stepsPerBeat = beatResolutions[0] || 4;
  const phaseLock = params.enablePhaseLock !== false
    ? lockVocalGridPhase({ pcm: rawPCM, sampleRate, nominalT1Sec: nominalRawT1, bpm, beatsPerMeasure, hasAnacrusis, timeAnchors: effectiveAnchors, anacrusisSteps: params.anacrusisSteps, mainSteps: params.mainSteps, referenceMidiNotes, subdivPerBeat: stepsPerBeat })
    : { deltaPhaseSec: 0, lockedT1Sec: nominalRawT1, alphaRubato: 1, confidence: 1 };
  const rawT1OffsetSec = phaseLock.lockedT1Sec, alphaRubato = phaseLock.alphaRubato;

  const rawTrimStart = Math.max(0, params.trimStartSec ?? 0);
  const rawTrimEnd = params.trimEndSec && params.trimEndSec > 0 ? params.trimEndSec : (rawPCM.length / sampleRate);
  const deltaT = cleanT1OffsetSec - rawT1OffsetSec;
  const cleanTrimStart = Math.max(0, rawTrimStart + deltaT);
  const cleanTrimEnd = Math.min(totalDurationSec, Math.max(cleanTrimStart + 0.1, rawTrimEnd + deltaT));

  const cleanPCM = createPaddedPreviewBuffer(
    rawPCM, sampleRate, totalDurationSec, rawTrimStart, rawTrimEnd, 0,
    lowCutEnabled, true, enableTonePolish, rawT1OffsetSec, cleanT1OffsetSec
  );

  const rawCurve = extractContinuousPitchCurve(cleanPCM, { sampleRate, totalDurationSec, trimStartSec: cleanTrimStart, trimEndSec: cleanTrimEnd, tessitura, vocalBounds: params.vocalBounds });
  const audioPerceptualCurve = smoothPerceptualPitchCurve(maskSibilantsInPitchCurve(rawCurve, cleanPCM, sampleRate));
  const pitchCurve = projectPitchCurveToMetricGrid(audioPerceptualCurve, cleanT1OffsetSec, 0, alphaRubato);

  const q = quantizePitchToSteps({
    pitchCurve, bpm, beatsPerMeasure, measuresCount, beatResolutions,
    trimStartSec: cleanTrimStart, trimEndSec: cleanTrimEnd, pcm: cleanPCM, sampleRate,
    hasAnacrusis, t1OffsetSec: cleanT1OffsetSec, pitchOffsetSemitones: pitchShiftSemitones, timeAnchors: effectiveAnchors,
  });

  const rawSteps = hasAnacrusis ? [...q.anacrusisSteps, ...q.gridSteps] : q.gridSteps;
  const alignedSteps = (assignedLyricsText || (effectiveAnchors && effectiveAnchors.length > 0))
    ? applyLyricsSyllablesToSteps(rawSteps, assignedLyricsText, effectiveAnchors, beatsPerMeasure, stepsPerBeat)
    : rawSteps;
  const allSteps = reanalyzeNotesOnAlignedSyllables({
    steps: alignedSteps, pitchCurve: audioPerceptualCurve, gridStartSec: origin.gridStartSec,
    stepDurationSec: origin.beatDurationSec / stepsPerBeat, beatDurationSec: origin.beatDurationSec,
    tonic: referencePitch.replace(/\d+$/, '') || 'C', scaleType: 'chromatic',
    vocalBounds: params.vocalBounds, referenceMidiNotes, pcm: cleanPCM, sampleRate,
    t1Sec: cleanT1OffsetSec, deltaT0Sec: 0, alphaRubato,
  });

  const anacCount = hasAnacrusis ? q.anacrusisSteps.length : 0;
  const anacrusisSteps = hasAnacrusis ? allSteps.slice(0, anacCount) : [];
  const mainSteps = (hasAnacrusis ? allSteps.slice(anacCount) : allSteps).map((s, idx) => ({ ...s, stepIndex: idx }));
  const alignment = computeAlignmentMeta(cleanT1OffsetSec, cleanTrimStart, cleanTrimEnd, bpm, hasAnacrusis);
  const audioBase64 = audioBufferToWavBase64(cleanPCM, sampleRate);
  const pack: VocalPackExport = {
    schemaVersion: '1.0',
    metadata: { bpm, timeSignature, measuresCount, beatResolutions, referencePitch, createdAt: params.createdAt ?? new Date().toISOString() },
    alignment: { startOffsetSec: alignment.startOffsetSec, anacrusis: { ...alignment.anacrusis, steps: anacrusisSteps }, nudgeMs: 0 },
    grid: { steps: mainSteps, totalSteps: mainSteps.length },
    pitchCurve,
    audio: { format: 'wav', sampleRate, channels: 1, durationSec: totalDurationSec, audioBase64, nudgeMs: 0, trim: { startSec: cleanTrimStart, endSec: cleanTrimEnd } },
  };
  return { pack, cleanPCM, pitchCurve, anacrusisSteps, mainSteps, allSteps, totalDurationSec, canonicalT1Sec: cleanT1OffsetSec, phaseDeltaSec: phaseLock.deltaPhaseSec, alphaRubato };
}
