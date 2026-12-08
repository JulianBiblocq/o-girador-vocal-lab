/**
 * melodicExtractionHelper.ts
 * Pipeline unifié en une seule passe directe (Démontage de R9 & R11) :
 * 1) Tampons `cleanPCM` et `analysisPCM` alignés à l'échantillon près sur `t1OffsetSec` canonique (zéro décalage destructif)
 * 2) Extraction F0 SWIPE' ERB + pYIN-FFT + Viterbi Global + profil P-Center / segmentation Event-First
 * 3) Estimation non-destructive `(grooveOffsetSec, alphaRubato)` + alignement conjoint `HSMM` + décodage Prosogram/Viterbi.
 */
import type { VocalPackExport, PitchCurvePoint, VocalStepData, TimeSignatureString } from '../types/vocalPack.types';
import type { TessituraRange } from '../types/tessitura.types';
import type { TimeAnchor } from '../types/toadaDocument.types';
import type { EffectiveVocalBounds } from '../utils/ambitusStorage';
import { createLinearAnalysisBuffer, createPaddedPreviewBuffer, audioBufferToWavBase64 } from '../utils/wavEncoder';
import { extractContinuousPitchCurve } from './pitchExtractor';
import { computePhoneticPCenterProfile } from './pCenterPhoneticDetector';
import { segmentVocalAcousticEvents } from './vocalEventSegmenter';
import { alignAndDecodeVocalHsmm } from './vocalHsmmAligner';
import { resolveFreshTimeAnchors } from '../utils/timeAnchorParser';
import { getPatternT1OffsetSec } from '../utils/anacrusisTimingHelper';
import { computeAlignmentMeta } from '../utils/alignmentMath';
import type { ScaleType } from './scaleQuantizer';
import { resolveCanonicalGridOrigin, lockVocalGridPhase, projectPitchCurveToMetricGrid } from './vocalGridPhaseLocker';

export interface ExtractMelodicParams {
  rawPCM: Float32Array;
  sampleRate: number;
  bpm: number;
  timeSignature: TimeSignatureString;
  measuresCount: number;
  beatsPerMeasure: number;
  beatResolutions: number[];
  hasAnacrusis: boolean;
  trimStartSec?: number;
  trimEndSec?: number;
  referencePitch: string;
  referencePitchHz?: number;
  tonic?: string;
  scaleType?: ScaleType;
  allowedPitchClasses?: Set<number> | number[] | null;
  pitchShiftSemitones?: number;
  vocalTuningCents?: number;
  tessitura?: TessituraRange;
  vocalBounds?: Partial<EffectiveVocalBounds>;
  assignedLyricsText?: string;
  timeAnchors?: TimeAnchor[];
  grammarVersion?: number;
  anacrusisSteps?: VocalStepData[];
  mainSteps?: VocalStepData[];
  lowCutEnabled?: boolean;
  enableTonePolish?: boolean;
  t1OffsetSec?: number;
  referenceMidiNotes?: number[] | null;
  hardwareLatencyMs?: number;
  enablePhaseLock?: boolean;
  grooveOffsetSec?: number;
  alphaRubato?: number;
  precomputedAnalysisPcm?: Float32Array;
  isAlreadyProcessedCleanPcm?: boolean;
  createdAt?: string;
}

export interface ExtractMelodicResult {
  pack: VocalPackExport;
  cleanPCM: Float32Array;
  pitchCurve: PitchCurvePoint[];
  anacrusisSteps: VocalStepData[];
  mainSteps: VocalStepData[];
  allSteps: VocalStepData[];
  totalDurationSec: number;
  canonicalT1Sec: number;
  phaseDeltaSec: number;
  grooveOffsetSec?: number;
  alphaRubato: number;
}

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

/**
 * Extrait en une passe directe la courbe F0, l'alignement HSMM et les hauteurs Prosogram/Viterbi
 * tout en conservant `cleanPCM` et `analysisPCM` alignés sur `t1OffsetSec` sans décalage physique.
 */
export function extractPatternMelodicData(params: ExtractMelodicParams): ExtractMelodicResult {
  const {
    rawPCM,
    sampleRate,
    bpm,
    timeSignature,
    measuresCount,
    beatsPerMeasure,
    beatResolutions,
    hasAnacrusis,
    referencePitch,
    pitchShiftSemitones = 0,
    tessitura,
    assignedLyricsText,
    timeAnchors,
    lowCutEnabled = true,
    enableTonePolish = true,
    referenceMidiNotes,
  } = params;

  const origin = resolveCanonicalGridOrigin({ bpm, beatsPerMeasure, measuresCount, hasAnacrusis });
  const cleanT1OffsetSec = origin.canonicalT1Sec;
  const totalDurationSec = origin.totalDurationSec;
  const nominalRawT1 = getPatternT1OffsetSec(hasAnacrusis, origin.measureDurationSec, params.t1OffsetSec);
  const effectiveAnchors = resolveFreshTimeAnchors(
    undefined, timeAnchors, beatsPerMeasure, !hasAnacrusis, assignedLyricsText, undefined, params.grammarVersion ?? 2
  );
  const stepsPerBeat = beatResolutions[0] || 4;

  const rawTrimStart = Math.max(0, params.trimStartSec ?? 0);
  const rawTrimEnd = params.trimEndSec && params.trimEndSec > 0 ? params.trimEndSec : rawPCM.length / sampleRate;
  const deltaT = cleanT1OffsetSec - nominalRawT1;
  const cleanTrimStart = Math.max(0, rawTrimStart + deltaT);
  const cleanTrimEnd = Math.min(totalDurationSec, Math.max(cleanTrimStart + 0.1, rawTrimEnd + deltaT));

  const cleanPCM = params.isAlreadyProcessedCleanPcm
    ? new Float32Array(rawPCM)
    : createPaddedPreviewBuffer(
        rawPCM,
        sampleRate,
        totalDurationSec,
        rawTrimStart,
        rawTrimEnd,
        0,
        lowCutEnabled,
        true,
        enableTonePolish,
        nominalRawT1,
        cleanT1OffsetSec
      );
  const analysisPCM = params.precomputedAnalysisPcm?.length
    ? params.precomputedAnalysisPcm
    : createLinearAnalysisBuffer(
        rawPCM,
        sampleRate,
        totalDurationSec,
        rawTrimStart,
        rawTrimEnd,
        0,
        nominalRawT1,
        cleanT1OffsetSec
      );

  const analyticalCurve = extractContinuousPitchCurve(analysisPCM, {
    sampleRate,
    totalDurationSec,
    trimStartSec: cleanTrimStart,
    trimEndSec: cleanTrimEnd,
    tessitura,
    vocalBounds: params.vocalBounds,
    referencePitchHz: params.referencePitchHz,
    isLinearPreConditioned: true,
  });

  const pCenterProfile = computePhoneticPCenterProfile(analysisPCM, sampleRate, {
    hopSec: 0.005,
    pitchCurve: analyticalCurve,
  });
  const vocalEvents = segmentVocalAcousticEvents(analysisPCM, sampleRate, analyticalCurve, {
    pCenterProfile,
  });

  const hasExplicitGroove =
    params.grooveOffsetSec !== undefined || params.alphaRubato !== undefined;
  const phaseLock = hasExplicitGroove
    ? {
        grooveOffsetSec: params.grooveOffsetSec ?? 0,
        deltaPhaseSec: params.grooveOffsetSec ?? 0,
        lockedT1Sec: cleanT1OffsetSec,
        alphaRubato: params.alphaRubato ?? 1,
        confidence: 1,
      }
    : params.enablePhaseLock !== false
      ? lockVocalGridPhase({
          pcm: analysisPCM,
          sampleRate,
          nominalT1Sec: cleanT1OffsetSec,
          bpm,
          beatsPerMeasure,
          hasAnacrusis,
          timeAnchors: effectiveAnchors,
          anacrusisSteps: params.anacrusisSteps,
          mainSteps: params.mainSteps,
          referenceMidiNotes,
          subdivPerBeat: stepsPerBeat,
          vocalEvents,
        })
      : { grooveOffsetSec: 0, deltaPhaseSec: 0, lockedT1Sec: cleanT1OffsetSec, alphaRubato: 1, confidence: 1 };

  const grooveOffsetSec = phaseLock.grooveOffsetSec;
  const alphaRubato = phaseLock.alphaRubato;
  const pitchCurve = projectPitchCurveToMetricGrid(analyticalCurve, cleanT1OffsetSec, grooveOffsetSec, alphaRubato);

  const hsmm = alignAndDecodeVocalHsmm({
    analyticalCurve,
    vocalEvents,
    pCenterProfile,
    pcm: analysisPCM,
    sampleRate,
    bpm,
    beatsPerMeasure,
    measuresCount,
    beatResolutions,
    hasAnacrusis,
    t1OffsetSec: cleanT1OffsetSec,
    grooveOffsetSec,
    alphaRubato,
    trimStartSec: cleanTrimStart,
    trimEndSec: cleanTrimEnd,
    tonic: params.tonic ?? (referencePitch.replace(/\d+$/, '') || 'C'),
    scaleType: params.scaleType ?? 'chromatic',
    allowedPitchClasses: params.allowedPitchClasses,
    vocalBounds: params.vocalBounds,
    referenceMidiNotes,
    timeAnchors: effectiveAnchors,
    assignedLyricsText,
    pitchOffsetSemitones: pitchShiftSemitones,
    vocalTuningCents: params.vocalTuningCents,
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
      ...(params.referencePitchHz ? { referencePitchHz: params.referencePitchHz } : {}),
      createdAt: params.createdAt ?? new Date().toISOString(),
    },
    alignment: {
      startOffsetSec: alignment.startOffsetSec,
      anacrusis: { ...alignment.anacrusis, steps: hsmm.anacrusisSteps },
      nudgeMs: 0,
    },
    grid: { steps: hsmm.mainSteps, totalSteps: hsmm.mainSteps.length },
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

  return {
    pack,
    cleanPCM,
    pitchCurve,
    anacrusisSteps: hsmm.anacrusisSteps,
    mainSteps: hsmm.mainSteps,
    allSteps: hsmm.allSteps,
    totalDurationSec,
    canonicalT1Sec: cleanT1OffsetSec,
    phaseDeltaSec: grooveOffsetSec,
    grooveOffsetSec,
    alphaRubato,
  };
}
