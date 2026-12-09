/**
 * masterTakeExtractor.ts
 * Extraction canonique v3.0 d'un pattern vocal depuis le Banc de Découpe Mono-Tranche
 * après `piecewiseTimeWarp`, déléguant intégralement au Worker (`extractMelodicDataInWorker`)
 * avec repli synchrone pur (`extractPatternMelodicData`) pour les environnements Node.js (< 145 lignes).
 */
import type { TimeSignatureString, VocalPackExport, VocalStepData, PitchCurvePoint, VocalSyllableAnchor } from '../types/vocalPack.types';
import type { InitialAutoSnapshot } from '../types/puxadorVocalProfile.types';
import type { VocalRole, TessituraRange } from '../types/toadaProject.types';
import type { TimeAnchor } from '../types/toadaDocument.types';
import type { EffectiveVocalBounds } from './ambitusStorage';
import type { ScaleType } from '../audio/scaleQuantizer';
import { getPatternT1OffsetSec } from './anacrusisTimingHelper';
import { resolveFreshTimeAnchors } from './timeAnchorParser';
import { piecewiseTimeWarp } from '../audio/piecewiseTimeWarper';
import { extractPatternMelodicData, type ExtractMelodicParams, type ExtractMelodicResult } from '../audio/melodicExtractionHelper';
import { extractMelodicDataInWorker } from '../workers/vocalDspWorkerClient';

export interface MasterExtractParams {
  rawAudio: Float32Array;
  sampleRate: number;
  trimInSec: number;
  trimOutSec: number;
  beatPegs: number[];
  warpPct: number;
  phraseBpm: number;
  role: VocalRole;
  patternName: string;
  measuresCount: 1 | 2 | 3 | 4;
  hasAnacrusis: boolean;
  beatsPerMeasure: number;
  beatResolutions: number[];
  referencePitch: string;
  timeSignature?: TimeSignatureString;
  lyricsText?: string;
  phoneticText?: string;
  rawLineCode?: string;
  grammarVersion?: number;
  timeAnchors?: TimeAnchor[];
  vocalBounds?: Partial<EffectiveVocalBounds>;
  referencePitchHz?: number;
  tonic?: string;
  scaleType?: ScaleType;
  allowedPitchClasses?: Set<number> | number[] | null;
  referenceMidiNotes?: number[] | null;
  tessitura?: TessituraRange;
  lowCutEnabled?: boolean;
  enableTonePolish?: boolean;
  createdAt?: string;
}

export interface ExtractedPatternResult {
  cleanPCM: Float32Array;
  warpedSlice: Float32Array;
  rawT1Sec: number;
  totalDurationSec: number;
  anacrusisDurationSec: number;
  pitchCurve: PitchCurvePoint[];
  anacrusisSteps: VocalStepData[];
  mainSteps: VocalStepData[];
  pack: VocalPackExport;
  role: VocalRole;
  name: string;
  measuresCount: 1 | 2 | 3 | 4;
  hasAnacrusis: boolean;
  phraseBpm: number;
  recordedBpm: number;
  t1OffsetSec: number;
  grooveOffsetSec?: number;
  alphaRubato?: number;
  effectiveAnchors?: TimeAnchor[];
  assignedLyricsText?: string;
  assignedPhoneticText?: string;
  vocalSyllableAnchors?: VocalSyllableAnchor[];
  initialAutoSnapshot?: InitialAutoSnapshot;
}

function buildMasterExtractContext(params: MasterExtractParams): {
  warpedSlice: Float32Array;
  rawT1Sec: number;
  effectiveAnchors: TimeAnchor[];
  extractParams: ExtractMelodicParams;
} {
  const {
    rawAudio, sampleRate, trimInSec, trimOutSec, beatPegs, warpPct, phraseBpm,
    measuresCount, hasAnacrusis, beatsPerMeasure, beatResolutions, referencePitch, lyricsText,
  } = params;
  const actualTrimInSec = Math.max(0, Math.floor(trimInSec * sampleRate)) / sampleRate;
  const warpedSlice = piecewiseTimeWarp(rawAudio, sampleRate, trimInSec, trimOutSec, beatPegs, warpPct, phraseBpm);
  const measureDurationSec = beatsPerMeasure * (60 / Math.max(30, phraseBpm));
  const rawT1Sec = beatPegs.length > 0
    ? Math.max(0, beatPegs[0] - actualTrimInSec)
    : getPatternT1OffsetSec(hasAnacrusis, measureDurationSec);
  const effectiveAnchors = resolveFreshTimeAnchors(
    params.rawLineCode,
    params.timeAnchors,
    beatsPerMeasure,
    !hasAnacrusis,
    lyricsText,
    undefined,
    params.grammarVersion ?? 2
  ) ?? [];
  const timeSignature: TimeSignatureString = params.timeSignature ?? (beatsPerMeasure === 3 ? '3/4' : '4/4');
  const extractParams: ExtractMelodicParams = {
    rawPCM: warpedSlice,
    sampleRate,
    bpm: Math.round(phraseBpm),
    timeSignature,
    measuresCount,
    beatsPerMeasure,
    beatResolutions,
    hasAnacrusis,
    trimStartSec: 0,
    trimEndSec: warpedSlice.length / sampleRate,
    t1OffsetSec: rawT1Sec,
    referencePitch,
    referencePitchHz: params.referencePitchHz,
    tonic: params.tonic,
    scaleType: params.scaleType,
    allowedPitchClasses: params.allowedPitchClasses,
    tessitura: params.tessitura,
    vocalBounds: params.vocalBounds,
    assignedLyricsText: lyricsText,
    timeAnchors: effectiveAnchors,
    grammarVersion: params.grammarVersion ?? 2,
    lowCutEnabled: params.lowCutEnabled ?? true,
    enableTonePolish: params.enableTonePolish ?? true,
    referenceMidiNotes: params.referenceMidiNotes,
    createdAt: params.createdAt,
  };
  return { warpedSlice, rawT1Sec, effectiveAnchors, extractParams };
}

function formatMasterExtractResult(
  params: MasterExtractParams,
  warpedSlice: Float32Array,
  rawT1Sec: number,
  effectiveAnchors: TimeAnchor[],
  melodic: ExtractMelodicResult
): ExtractedPatternResult {
  const roundedBpm = Math.round(params.phraseBpm);
  return {
    cleanPCM: melodic.cleanPCM,
    warpedSlice,
    rawT1Sec,
    totalDurationSec: melodic.totalDurationSec,
    anacrusisDurationSec: melodic.canonicalT1Sec,
    pitchCurve: melodic.pitchCurve,
    anacrusisSteps: melodic.anacrusisSteps,
    mainSteps: melodic.mainSteps,
    pack: melodic.pack ? { ...melodic.pack, metadata: { ...melodic.pack.metadata, bpm: roundedBpm } } : melodic.pack,
    role: params.role,
    name: params.patternName,
    measuresCount: params.measuresCount,
    hasAnacrusis: params.hasAnacrusis,
    phraseBpm: params.phraseBpm,
    recordedBpm: roundedBpm,
    t1OffsetSec: melodic.canonicalT1Sec,
    grooveOffsetSec: melodic.grooveOffsetSec,
    alphaRubato: melodic.alphaRubato,
    effectiveAnchors,
    assignedLyricsText: params.lyricsText,
    assignedPhoneticText: params.phoneticText,
    vocalSyllableAnchors: melodic.vocalSyllableAnchors,
    initialAutoSnapshot: melodic.initialAutoSnapshot,
  };
}

/**
 * Exécute l'extraction mono-tranche canonique v3.0 en mode synchrone (tests & repli Node.js).
 */
export function extractPatternFromMaster(params: MasterExtractParams): ExtractedPatternResult {
  const ctx = buildMasterExtractContext(params);
  const melodic = extractPatternMelodicData(ctx.extractParams);
  return formatMasterExtractResult(params, ctx.warpedSlice, ctx.rawT1Sec, ctx.effectiveAnchors, melodic);
}

/**
 * Exécute l'extraction mono-tranche canonique v3.0 de façon asynchrone via le Web Worker DSP.
 */
export async function extractPatternFromMasterAsync(params: MasterExtractParams): Promise<ExtractedPatternResult> {
  const ctx = buildMasterExtractContext(params);
  const melodic = await extractMelodicDataInWorker(ctx.extractParams);
  return formatMasterExtractResult(params, ctx.warpedSlice, ctx.rawT1Sec, ctx.effectiveAnchors, melodic);
}
