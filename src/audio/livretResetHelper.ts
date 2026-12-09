/**
 * livretResetHelper.ts
 * Délégation canonique de la ré-extraction du Livret 4 vers `extractPatternMelodicData`
 * et normalisation pure des pas d'affichage sans aucun recalcul DSP synchrone au rendu.
 */
import type { VocalStepData, PitchCurvePoint, VocalPackExport } from '../types/vocalPack.types';
import type { VocalPatternItem } from '../types/toadaProject.types';
import type { TimeAnchor } from '../types/toadaDocument.types';
import type { PuxadorVocalProfile } from '../types/puxadorVocalProfile.types';
import type { EffectiveVocalBounds } from '../utils/ambitusStorage';
import { resolveFreshTimeAnchors } from '../utils/timeAnchorParser';
import { sanitizeVocalStepsInvariants } from '../utils/vocalStepInvariants';
import { resolvePatternRecordedBpm } from '../utils/patternAudioGeometry';
import { extractPatternMelodicData } from './melodicExtractionHelper';
import type { ScaleType } from './scaleQuantizer';

export interface ResetLivret1Params {
  rawAudio: Float32Array;
  analysisAudio?: Float32Array;
  rawRecordingPcm?: Float32Array;
  recordingSampleRate?: number;
  recordingT1OffsetSec?: number;
  sampleRate: number;
  totalDurationSec: number;
  activePattern: VocalPatternItem;
  initialPack: VocalPackExport;
  projectBpm?: number;
  beatsPerMeasure: number;
  measuresCount: number;
  hasAnacrusis: boolean;
  t1OffsetSec: number;
  smoothingLevel: number;
  tonic: string;
  scaleType: ScaleType;
  allowedPitchClasses?: Set<number> | number[] | null;
  vocalBounds?: Partial<EffectiveVocalBounds>;
  referencePitchHz?: number;
  rawTxtCode?: string;
  grammarVersion?: number;
  hardwareLatencyMs?: number;
  grooveOffsetSec?: number;
  alphaRubato?: number;
  puxadorProfile?: PuxadorVocalProfile | null;
}

export interface ResetLivret1Result {
  freshCurve: PitchCurvePoint[];
  newSteps: VocalStepData[];
  anacrusisSteps: VocalStepData[];
  mainSteps: VocalStepData[];
  freshAnchors?: TimeAnchor[];
  cleanPCM?: Float32Array;
  pack?: VocalPackExport;
  grooveOffsetSec?: number;
  alphaRubato?: number;
  puxadorProfile?: PuxadorVocalProfile | null;
}

export function extractProjectRawLyricsSource(project?: any, pat?: VocalPatternItem): string | undefined {
  if (pat?.rawLineCode && /\[(?:M\d+[•·.:])?([1-9]|1[0-2])\]/i.test(pat.rawLineCode)) {
    return pat.rawLineCode;
  }
  const sheetLines: string[] = Array.isArray(project?.sheetLines)
    ? project.sheetLines.map((s: any) => s?.rawLineCode).filter(Boolean)
    : [];
  const metaOrig =
    typeof project?.toadaMeta?.parolesOriginales === 'string'
      ? project.toadaMeta.parolesOriginales
      : '';
  const metaRaw = project?.toadaMeta?.rawTxtCode || '';
  return [pat?.rawLineCode, ...sheetLines, metaRaw, metaOrig].filter(Boolean).join('\n') || undefined;
}

/**
 * Ré-extrait un bloc du Livret 4 en déléguant intégralement au pipeline canonique v3.0
 * (`extractPatternMelodicData`) pour garantir 100 % d'identité avec la Cabine et le Slicer.
 */
export function resetLivret1MelodicData(params: ResetLivret1Params): ResetLivret1Result {
  const {
    rawAudio,
    analysisAudio,
    sampleRate,
    totalDurationSec,
    activePattern,
    initialPack,
    beatsPerMeasure,
    measuresCount,
    hasAnacrusis,
    t1OffsetSec,
    tonic,
    scaleType,
    rawTxtCode,
  } = params;
  const bpm = resolvePatternRecordedBpm(activePattern, params.projectBpm ?? initialPack.metadata.bpm ?? 88);
  const beatResolutions = initialPack.metadata.beatResolutions || [4, 4, 4, 4];
  const freshAnchors = resolveFreshTimeAnchors(
    activePattern.rawLineCode,
    activePattern.timeAnchors,
    beatsPerMeasure,
    !hasAnacrusis,
    activePattern.assignedLyricsText,
    rawTxtCode,
    activePattern.grammarVersion ?? params.grammarVersion ?? 2
  );
  const recObj =
    activePattern.recordingResult ??
    activePattern.variants?.[activePattern.activeVariantKey]?.recordingResult;
  const rawRecPcm = params.rawRecordingPcm?.length
    ? params.rawRecordingPcm
    : recObj?.pcm?.length
      ? recObj.pcm
      : undefined;
  const sourceSr = rawRecPcm
    ? params.recordingSampleRate || recObj?.sampleRate || sampleRate
    : sampleRate;
  const sourceT1 = rawRecPcm
    ? params.recordingT1OffsetSec ?? activePattern.t1OffsetSec ?? recObj?.t1OffsetSec ?? t1OffsetSec
    : t1OffsetSec;

  const melodic = extractPatternMelodicData({
    rawPCM: rawRecPcm ?? rawAudio,
    sampleRate: sourceSr,
    bpm,
    timeSignature: initialPack.metadata.timeSignature || (beatsPerMeasure === 3 ? '3/4' : '4/4'),
    measuresCount,
    beatsPerMeasure,
    beatResolutions,
    hasAnacrusis,
    trimStartSec: rawRecPcm ? activePattern.trimStartSec ?? 0 : 0,
    trimEndSec: rawRecPcm ? activePattern.trimEndSec : totalDurationSec,
    t1OffsetSec: sourceT1,
    referencePitch: activePattern.referencePitch || initialPack.metadata.referencePitch || 'C4',
    referencePitchHz: params.referencePitchHz ?? initialPack.metadata.referencePitchHz,
    tonic,
    scaleType,
    allowedPitchClasses: params.allowedPitchClasses,
    tessitura: activePattern.tessitura,
    vocalBounds: params.vocalBounds,
    assignedLyricsText: activePattern.assignedLyricsText,
    timeAnchors: freshAnchors,
    lowCutEnabled: activePattern.lowCutEnabled !== false,
    enableTonePolish: activePattern.enableTonePolish !== false,
    referenceMidiNotes: activePattern.referenceMidiNotes,
    grooveOffsetSec: params.grooveOffsetSec,
    alphaRubato: params.alphaRubato,
    precomputedAnalysisPcm: analysisAudio,
    isAlreadyProcessedCleanPcm: !rawRecPcm,
    createdAt: initialPack.metadata.createdAt,
    patternId: activePattern.id,
    puxadorProfile: params.puxadorProfile,
  });

  return {
    freshCurve: melodic.pitchCurve,
    newSteps: melodic.allSteps,
    anacrusisSteps: melodic.anacrusisSteps,
    mainSteps: melodic.mainSteps,
    freshAnchors,
    cleanPCM: melodic.cleanPCM,
    pack: melodic.pack,
    grooveOffsetSec: melodic.grooveOffsetSec,
    alphaRubato: melodic.alphaRubato,
  };
}

/**
 * Normalise purement les pas d'affichage du Piano Roll (zéro recalcul DSP synchrone).
 */
export function normalizePatternDisplaySteps(params: {
  rawDefaultSteps: VocalStepData[];
  expectedStepsCount: number;
  activePattern: Pick<VocalPatternItem, 'anacrusisSteps' | 'mainSteps'>;
  beatsPerMeasure: number;
  hasAnac: boolean;
  resPerBeat: number;
  stepDur: number;
}): VocalStepData[] {
  const { rawDefaultSteps, expectedStepsCount, activePattern, beatsPerMeasure, hasAnac, resPerBeat, stepDur } = params;
  const anacLen = hasAnac ? beatsPerMeasure * resPerBeat : 0;
  let cleanedSteps = rawDefaultSteps;
  if (
    hasAnac &&
    (activePattern.anacrusisSteps?.length || 0) === anacLen &&
    (activePattern.mainSteps?.length || 0) >= expectedStepsCount - resPerBeat
  ) {
    cleanedSteps = [
      ...(activePattern.anacrusisSteps || []),
      ...(activePattern.mainSteps || []).slice(anacLen),
    ];
  }
  const sanitized = sanitizeVocalStepsInvariants(cleanedSteps);
  const normalized = sanitized.some((s, idx) => s.stepIndex !== idx)
    ? sanitized.map((s, idx) => ({ ...s, stepIndex: idx }))
    : sanitized;
  if (normalized.length >= expectedStepsCount || normalized.length === 0) {
    return normalized;
  }
  const padding: VocalStepData[] = Array.from(
    { length: expectedStepsCount - normalized.length },
    (_, k) => ({
      stepIndex: normalized.length + k,
      active: false,
      note: '',
      midiNumber: 0,
      isTie: false,
      isUncertain: false,
      velocity: 0,
      decay: stepDur,
    })
  );
  return [...normalized, ...padding];
}

/**
 * Indique si un très vieux bloc hérité nécessite une mise à niveau asynchrone initiale via le Worker.
 * Retourne `false` dès que le bloc possède un marqueur ou des métadonnées v3.0.
 */
export function doesPatternNeedLegacyUpgrade(
  activePattern: VocalPatternItem,
  steps: VocalStepData[],
  rawPitchCurve: PitchCurvePoint[],
  rawPCM?: Float32Array | null
): boolean {
  if (activePattern.hasCanonicalAlignment || activePattern.midiLocked) {
    return false;
  }
  const hasAnyAudioOrCurve = Boolean((rawPCM && rawPCM.length > 0) || rawPitchCurve.length > 0);
  if (!hasAnyAudioOrCurve) {
    return false;
  }
  const hasV3StepMetadata = steps.some(
    (s) =>
      s.manualPitchMoved === true ||
      s.pCenterSec !== undefined ||
      s.physicalOnsetSec !== undefined ||
      (s.waveEnvelopeBins?.length ?? 0) > 0
  );
  if (hasV3StepMetadata) {
    return false;
  }
  const hasActiveBricks = steps.some((s) => s.active && !s.isTie && s.note !== '───');
  return hasActiveBricks || rawPitchCurve.length > 0;
}

/**
 * Alias de compatibilité pure (zéro DSP synchrone) vers `normalizePatternDisplaySteps`.
 */
export function upgradeStalePatternStepsIfNeeded(params: {
  rawDefaultSteps: VocalStepData[];
  expectedStepsCount: number;
  activePattern: VocalPatternItem;
  beatsPerMeasure: number;
  hasAnac: boolean;
  resPerBeat: number;
  initialPack?: VocalPackExport;
  measuresCount?: number;
  rawPitchCurve?: PitchCurvePoint[];
  t1OffsetSec?: number;
  totalDurationSec?: number;
  tonic?: string;
  scaleType?: ScaleType;
  rawPCM?: Float32Array;
  sampleRate?: number;
  rawTxtCode?: string;
}): VocalStepData[] {
  const bpm = resolvePatternRecordedBpm(params.activePattern, params.initialPack?.metadata?.bpm ?? 88);
  const stepDur = 60 / Math.max(30, bpm) / Math.max(1, params.resPerBeat || 4);
  return normalizePatternDisplaySteps({
    rawDefaultSteps: params.rawDefaultSteps,
    expectedStepsCount: params.expectedStepsCount,
    activePattern: params.activePattern,
    beatsPerMeasure: params.beatsPerMeasure,
    hasAnac: params.hasAnac,
    resPerBeat: params.resPerBeat,
    stepDur,
  });
}

export function buildUpdatedVocalPackExport(
  initialPack: VocalPackExport,
  allSteps: VocalStepData[],
  hasAnacrusis: boolean,
  beatsPerMeasure: number,
  displayedCurve: PitchCurvePoint[]
): VocalPackExport {
  const cleanSteps = sanitizeVocalStepsInvariants(allSteps);
  const anacrusisCount = hasAnacrusis
    ? beatsPerMeasure * (initialPack.metadata.beatResolutions[0] || 4)
    : 0;
  return {
    ...initialPack,
    pitchCurve: displayedCurve,
    alignment: {
      ...initialPack.alignment,
      anacrusis: {
        ...initialPack.alignment.anacrusis,
        hasAnacrusis,
        steps: hasAnacrusis ? cleanSteps.slice(0, anacrusisCount) : [],
      },
    },
    grid: {
      steps: (hasAnacrusis ? cleanSteps.slice(anacrusisCount) : cleanSteps).map((s, idx) => ({
        ...s,
        stepIndex: idx,
      })),
      totalSteps: cleanSteps.length - anacrusisCount,
    },
  };
}
