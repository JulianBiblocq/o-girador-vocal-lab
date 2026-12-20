/**
 * melodicExtractionPostHelper.ts
 * Construction finale du `VocalPackExport`, extraction des ancres fines `vocalSyllableAnchors`
 * et capture silencieuse du cliché initial `initialAutoSnapshot`.
 */
import type {
  PitchCurvePoint,
  TimeSignatureString,
  VocalPackExport,
  VocalStepData,
  VocalSyllableAnchor,
} from '../types/vocalPack.types';
import type { InitialAutoSnapshot } from '../types/puxadorVocalProfile.types';
import { computeAlignmentMeta } from '../utils/alignmentMath';
import { getPatternT1OffsetSec } from '../utils/anacrusisTimingHelper';
import { audioBufferToWavBase64, createPaddedPreviewBuffer } from '../utils/wavEncoder';
import { extractVocalSyllableAnchorsFromSteps } from '../utils/vocalLearning/vocalSyllableAnchors';
import { captureInitialAutoSnapshot } from '../utils/vocalLearning/autoSnapshotCapture';
import { resolveCanonicalGridOrigin } from './vocalGridPhaseLocker';

export function rebuildCanonicalCleanAudio(params: {
  rawPCM: Float32Array;
  sampleRate: number;
  bpm: number;
  measuresCount: number;
  beatsPerMeasure: number;
  hasAnacrusis: boolean;
  trimStartSec?: number;
  trimEndSec?: number;
  t1OffsetSec?: number;
  lowCutEnabled?: boolean;
  enableTonePolish?: boolean;
  hardwareLatencyMs?: number;
}): Float32Array {
  const origin = resolveCanonicalGridOrigin({
    bpm: params.bpm,
    beatsPerMeasure: params.beatsPerMeasure,
    measuresCount: params.measuresCount,
    hasAnacrusis: params.hasAnacrusis,
  });
  const rawT1OffsetSec = getPatternT1OffsetSec(params.hasAnacrusis, origin.measureDurationSec, params.t1OffsetSec);
  const rawTrimStart = Math.max(0, params.trimStartSec ?? 0);
  const rawTrimEnd = params.trimEndSec && params.trimEndSec > 0 ? params.trimEndSec : params.rawPCM.length / params.sampleRate;
  return createPaddedPreviewBuffer(
    params.rawPCM,
    params.sampleRate,
    origin.totalDurationSec,
    rawTrimStart,
    rawTrimEnd,
    0,
    params.lowCutEnabled ?? true,
    true,
    params.enableTonePolish ?? true,
    rawT1OffsetSec,
    origin.canonicalT1Sec
  );
}

export function buildExtractionPackAndMetadata(params: {
  patternId?: string;
  cleanPCM: Float32Array;
  analysisPCM: Float32Array;
  sampleRate: number;
  bpm: number;
  timeSignature: TimeSignatureString;
  measuresCount: number;
  beatsPerMeasure: number;
  beatResolutions: number[];
  hasAnacrusis: boolean;
  referencePitch: string;
  referencePitchHz?: number;
  createdAt?: string;
  cleanT1OffsetSec: number;
  cleanTrimStart: number;
  cleanTrimEnd: number;
  totalDurationSec: number;
  grooveOffsetSec: number;
  alphaRubato: number;
  pitchCurve: PitchCurvePoint[];
  analyticalCurve: PitchCurvePoint[];
  anacrusisSteps: VocalStepData[];
  mainSteps: VocalStepData[];
}): {
  pack: VocalPackExport;
  vocalSyllableAnchors: VocalSyllableAnchor[];
  initialAutoSnapshot: InitialAutoSnapshot;
} {
  const {
    patternId,
    cleanPCM,
    analysisPCM,
    sampleRate,
    bpm,
    timeSignature,
    measuresCount,
    beatsPerMeasure,
    beatResolutions,
    hasAnacrusis,
    referencePitch,
    referencePitchHz,
    createdAt,
    cleanT1OffsetSec,
    cleanTrimStart,
    cleanTrimEnd,
    totalDurationSec,
    grooveOffsetSec,
    alphaRubato,
    pitchCurve,
    analyticalCurve,
    anacrusisSteps,
    mainSteps,
  } = params;

  const vocalSyllableAnchors = extractVocalSyllableAnchorsFromSteps({
    anacrusisSteps,
    mainSteps,
    hasAnacrusis,
    bpm,
    beatsPerMeasure,
    t1OffsetSec: cleanT1OffsetSec,
    beatResolutions,
  });

  const initialAutoSnapshot = captureInitialAutoSnapshot({
    patternId,
    anacrusisSteps,
    mainSteps,
    analyticalCurve,
    pcm: analysisPCM,
    sampleRate,
    bpm,
    beatsPerMeasure,
    measuresCount,
    hasAnacrusis,
    t1OffsetSec: cleanT1OffsetSec,
    grooveOffsetSec,
    alphaRubato,
    beatResolutions,
    referencePitchHz,
  });

  const alignment = computeAlignmentMeta(cleanT1OffsetSec, cleanTrimStart, cleanTrimEnd, bpm, hasAnacrusis);
  const audioBase64 = audioBufferToWavBase64(cleanPCM, sampleRate);
  const pack: VocalPackExport = {
    schemaVersion: '1.0',
    metadata: {
      bpm,
      timeSignature,
      measuresCount,
      beatResolutions,
      referencePitch,
      ...(referencePitchHz ? { referencePitchHz } : {}),
      createdAt: createdAt ?? new Date().toISOString(),
    },
    alignment: {
      startOffsetSec: alignment.startOffsetSec,
      anacrusis: { ...alignment.anacrusis, steps: anacrusisSteps },
      nudgeMs: 0,
    },
    grid: {
      steps: mainSteps,
      totalSteps: mainSteps.length,
      ...(vocalSyllableAnchors.length > 0 ? { vocalSyllableAnchors } : {}),
    },
    pitchCurve,
    audio: {
      format: 'wav',
      sampleRate,
      channels: 1,
      durationSec: totalDurationSec,
      audioBase64,
      nudgeMs: 0,
      trim: { startSec: cleanTrimStart, endSec: cleanTrimEnd },
    },
  };

  return { pack, vocalSyllableAnchors, initialAutoSnapshot };
}
