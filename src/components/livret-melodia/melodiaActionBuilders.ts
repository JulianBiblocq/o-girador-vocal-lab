/**
 * melodiaActionBuilders.ts
 * Construction pure des tâches de ré-analyse Worker DSP pour le Livret 4 (Mélodie)
 * en résolvant systématiquement le `recordedBpm` physique de chaque prise audio.
 */
import type { PitchCurvePoint, VocalStepData } from '../../types/vocalPack.types';
import type { ToadaProject, VocalAudioVariant, VocalPatternItem } from '../../types/toadaProject.types';
import type { ScaleType } from '../../audio/scaleQuantizer';
import { resolveCanonicalGridOrigin } from '../../audio/vocalGridPhaseLocker';
import { resolvePatternRecordedBpm } from '../../utils/patternAudioGeometry';
import {
  buildPatternAnalysisFingerprint,
  resolveProjectExtractionOptions,
} from '../../utils/projectExtractionOptions';
import type { ReanalyzeSyllablesBatchItem } from '../../workers/vocalDspProtocol.types';
import type { TimeAnchor } from '../../types/toadaDocument.types';

export interface BuildMelodiaReanalyzeItemParams {
  project?: ToadaProject;
  pattern: VocalPatternItem;
  variant?: VocalAudioVariant | null;
  steps: VocalStepData[];
  pitchCurve: PitchCurvePoint[];
  cleanPcm: Float32Array;
  sampleRate: number;
  beatsPerMeasure: number;
  tonic: string;
  scaleType: ScaleType;
  allowedPitchClasses: number[] | null;
  vocalTuningCents?: number;
  timeAnchors?: TimeAnchor[];
  fallbackDurationSec?: number;
}

/**
 * Construit un item complet de ré-analyse syllabique/mélodique ancré sur le `recordedBpm` physique du motif.
 */
export function buildMelodiaReanalyzeItem(params: BuildMelodiaReanalyzeItemParams): {
  item: ReanalyzeSyllablesBatchItem;
  fingerprint: string;
  effectiveTuningCents: number;
  physicalBpm: number;
} {
  const {
    project,
    pattern,
    variant,
    steps,
    pitchCurve,
    cleanPcm,
    sampleRate,
    beatsPerMeasure,
    tonic,
    scaleType,
    allowedPitchClasses,
    vocalTuningCents,
    timeAnchors,
    fallbackDurationSec,
  } = params;

  const resPerBeat = pattern.pack?.metadata.beatResolutions?.[0] || 4;
  const hasAnac = pattern.hasAnacrusis !== false;
  const physicalBpm = resolvePatternRecordedBpm(pattern, project?.bpm ?? 88, variant);
  const origin = resolveCanonicalGridOrigin({
    bpm: physicalBpm,
    beatsPerMeasure,
    measuresCount: pattern.measuresCount,
    hasAnacrusis: hasAnac,
    subdivPerBeat: resPerBeat,
  });

  const recObj = variant?.recordingResult ?? pattern.recordingResult ?? pattern.variants?.[pattern.activeVariantKey]?.recordingResult;
  const effectiveSr = recObj?.sampleRate ?? sampleRate;
  const opts = resolveProjectExtractionOptions(project, pattern);
  const effectiveTuningCents = vocalTuningCents ?? opts.vocalTuningCents;
  const hasAnyPcm = Boolean(cleanPcm.length > 0 || recObj?.pcm?.length);

  const fingerprint = buildPatternAnalysisFingerprint({
    pcmLength: (recObj?.pcm ?? cleanPcm).length,
    t1OffsetSec: pattern.t1OffsetSec ?? recObj?.t1OffsetSec ?? origin.canonicalT1Sec,
    trimStartSec: pattern.trimStartSec,
    trimEndSec: pattern.trimEndSec,
    vocalBounds: opts.vocalBounds,
    referencePitchHz: opts.referencePitchHz,
  });

  const hasReusableCurve = Boolean(
    pitchCurve.length > 0 &&
    pitchCurve.some((pt) => pt.vocalState !== undefined) &&
    (!pattern.analysisFingerprint || pattern.analysisFingerprint === fingerprint)
  );

  const totalDurationSec = cleanPcm.length > 0
    ? cleanPcm.length / effectiveSr
    : (fallbackDurationSec || origin.totalDurationSec);

  const item: ReanalyzeSyllablesBatchItem = {
    id: pattern.id,
    steps,
    pitchCurve,
    reuseAnalyticalCurveIfAvailable: hasReusableCurve,
    extractCurveFromPcm: hasAnyPcm && !hasReusableCurve,
    pcm: cleanPcm.length > 0 ? cleanPcm : null,
    rawRecordingPcm: recObj?.pcm ?? null,
    recordingSampleRate: recObj?.sampleRate,
    recordingT1OffsetSec: recObj?.t1OffsetSec ?? pattern.t1OffsetSec,
    trimStartSec: pattern.trimStartSec,
    trimEndSec: pattern.trimEndSec,
    sampleRate: effectiveSr,
    totalDurationSec,
    bpm: physicalBpm,
    beatsPerMeasure,
    measuresCount: pattern.measuresCount,
    hasAnacrusis: hasAnac,
    subdivPerBeat: resPerBeat,
    tessitura: pattern.tessitura,
    vocalBounds: opts.vocalBounds,
    referencePitchHz: opts.referencePitchHz,
    gridStartSec: origin.gridStartSec,
    stepDurationSec: origin.beatDurationSec / resPerBeat,
    beatDurationSec: origin.beatDurationSec,
    tonic,
    scaleType,
    allowedPitchClasses,
    vocalTuningCents: effectiveTuningCents,
    referenceMidiNotes: pattern.referenceMidiNotes,
    timeAnchors: timeAnchors ?? pattern.timeAnchors,
    t1Sec: origin.canonicalT1Sec,
    estimateGrooveInWorker: hasAnyPcm,
  };

  return { item, fingerprint, effectiveTuningCents, physicalBpm };
}
