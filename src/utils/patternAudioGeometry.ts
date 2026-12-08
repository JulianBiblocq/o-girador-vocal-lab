/**
 * patternAudioGeometry.ts
 * Source unique de vérité (SSOT) pour la résolution du tampon audio d'un motif vocal :
 * 1) Résolution unifiée de `recordedBpm` (indépendante de `useCorrected`),
 * 2) Priorité au tampon canonique normalisé `-16 dBFS` (`cleanPCM` / Repère B) avant repli sur `rec.pcm` (Repère A),
 * 3) Couplage atomique `(pcm, coordSystem, t1OffsetSec, trimStartSec, trimEndSec)` garantissant un `offsetFromT1Sec`
 *    identique à l'échantillon près (`0.0 ms`) dans les deux repères, y compris sur coupe liée post-T1.
 */
import type { AudioRecordingResult, VocalAudioVariant, VocalPatternItem } from '../types/toadaProject.types';
import { NO_ANACRUSIS_PRE_MARGIN_SEC, getPatternT1OffsetSec } from './anacrusisTimingHelper';
import { selectBestAudioVariant } from './variantMatcher';

export type AudioCoordSystem = 'clean_pack' | 'raw_recording';

export interface ResolvePatternPlaybackOptions {
  /** Nombre de temps par mesure (défaut : `4`). */
  beatsPerMeasure?: number;
  /** Force la source brute non corrigée pour un rendu DSP en 1 passe unique. */
  preferRawForSinglePass?: boolean;
  /** Autorise l'utilisation de `correctedAudioSamples` lorsqu'il est présent (défaut : `true`). */
  allowCorrected?: boolean;
  /** Force la lecture dans le Repère A (`recordingResult.pcm`) pour comparaison ou diagnostic. */
  forceRawRecordingFrame?: boolean;
  /** Variante audio explicitement ciblée (sinon sélection de la variante principale `1.0x / 0st`). */
  variant?: VocalAudioVariant | null;
  /** Fréquence d'échantillonnage de repli en Hz (défaut : `44100`). */
  fallbackSampleRate?: number;
}

export interface ResolvedPatternPlaybackBuffer {
  pcm: Float32Array;
  sampleRate: number;
  coordSystem: AudioCoordSystem;
  isCorrected: boolean;
  recordedBpm: number;
  measureDurationSec: number;
  t1OffsetSec: number;
  trimStartSec: number;
  trimEndSec: number;
  offsetFromT1Sec: number;
  activeDurationSec: number;
  bufferDurationSec: number;
  residualSemitones: number;
}

const finiteNumber = (v: unknown): number | undefined =>
  typeof v === 'number' && Number.isFinite(v) ? v : undefined;

function pickPositive(values: Array<unknown>, fallback: number): number {
  for (const val of values) {
    if (typeof val === 'number' && Number.isFinite(val) && val > 0) return val;
  }
  return Number.isFinite(fallback) && fallback > 0 ? fallback : 88;
}

/**
 * Retourne la position canonique du Temps 1 (`T1`) dans le Repère B (`cleanPCM`) :
 * `measureDur(recordedBpm)` si le bloc possède une anacrouse, sinon `0.15 s`.
 */
export function getCanonicalCleanT1Sec(recordedBpm: number, hasAnacrusis?: boolean, beatsPerMeasure = 4): number {
  const safeBpm = pickPositive([recordedBpm], 88);
  const safeBeats = pickPositive([beatsPerMeasure], 4);
  return hasAnacrusis === false ? NO_ANACRUSIS_PRE_MARGIN_SEC : safeBeats * (60 / safeBpm);
}

function resolveMainVariant(pat: VocalPatternItem, projectBpm: number, explicit?: VocalAudioVariant | null) {
  if (explicit !== undefined) return { variant: explicit, residualSemitones: 0 };
  const variants = pat.variants;
  if (!variants || Object.keys(variants).length === 0) return { variant: null, residualSemitones: 0 };
  const hintBpm = pickPositive([pat.recordedBpm, pat.pack?.metadata?.bpm, pat.baseBpm, pat.bpm], projectBpm);
  const match = selectBestAudioVariant(variants, 1.0, 0, hintBpm);
  const activeVar = pat.activeVariantKey ? variants[pat.activeVariantKey] : undefined;
  return { variant: match?.variant ?? variants.norm_norm ?? activeVar ?? null, residualSemitones: match?.residualSemitones ?? 0 };
}

/**
 * Résout de manière unifiée le BPM physique d'enregistrement d'un motif vocal,
 * indépendamment de l'usage ou non de `correctedAudioSamples`.
 */
export function resolvePatternRecordedBpm(pat: VocalPatternItem, projectBpm: number, variant?: VocalAudioVariant | null): number {
  const targetVar = variant !== undefined ? variant : resolveMainVariant(pat, projectBpm).variant;
  const recordedVar = targetVar?.recordingResult?.pcm?.length ? targetVar : null;
  const rec = recordedVar?.recordingResult ?? pat.recordingResult ?? null;
  return pickPositive([rec?.recordedBpm, pat.recordedBpm, pat.pack?.metadata?.bpm, pat.baseBpm, pat.bpm, projectBpm], 88);
}

function resolveFrameAGeometry(
  pat: VocalPatternItem,
  recordedVar: VocalAudioVariant | null,
  rec: AudioRecordingResult | null,
  measureDur: number,
  bufDur: number
) {
  const explicitT1 = finiteNumber(recordedVar?.t1OffsetSec) ?? finiteNumber(pat.t1OffsetSec) ?? finiteNumber(rec?.t1OffsetSec);
  const explicitStart = finiteNumber(recordedVar?.trimStartSec) ?? finiteNumber(pat.trimStartSec);
  const explicitEnd = finiteNumber(recordedVar?.trimEndSec) ?? finiteNumber(pat.trimEndSec);
  const hasExplicit = explicitT1 !== undefined || explicitStart !== undefined || (explicitEnd !== undefined && explicitEnd > 0);
  const t1OffsetSec = getPatternT1OffsetSec(pat.hasAnacrusis, measureDur, explicitT1);
  const trimStartSec = Math.max(0, Math.min(bufDur, explicitStart ?? 0));
  const trimEndSec = explicitEnd !== undefined && explicitEnd > trimStartSec ? Math.min(bufDur, explicitEnd) : bufDur;
  return { t1OffsetSec, trimStartSec, trimEndSec, hasExplicit };
}

function resolveCleanGeometry(
  pat: VocalPatternItem,
  recordedVar: VocalAudioVariant | null,
  rec: AudioRecordingResult | null,
  recordedBpm: number,
  beatsPerMeasure: number,
  measureDur: number,
  bufDur: number,
  sampleRate: number
) {
  const t1OffsetSec = getCanonicalCleanT1Sec(recordedBpm, pat.hasAnacrusis, beatsPerMeasure);
  const packTrim = pat.pack?.audio?.trim;
  if (packTrim && finiteNumber(packTrim.startSec) !== undefined) {
    const trimStartSec = Math.max(0, Math.min(bufDur, packTrim.startSec));
    const packEnd = finiteNumber(packTrim.endSec);
    return { t1OffsetSec, trimStartSec, trimEndSec: packEnd !== undefined && packEnd > trimStartSec ? Math.min(bufDur, packEnd) : bufDur };
  }
  const frameABufDur = rec?.pcm?.length ? rec.pcm.length / pickPositive([rec.sampleRate], sampleRate) : bufDur;
  const frameA = resolveFrameAGeometry(pat, recordedVar, rec, measureDur, frameABufDur);
  if (!frameA.hasExplicit) return { t1OffsetSec, trimStartSec: 0, trimEndSec: bufDur };
  const deltaT = t1OffsetSec - frameA.t1OffsetSec;
  const trimStartSec = Math.max(0, Math.min(bufDur, frameA.trimStartSec + deltaT));
  const mappedEnd = Math.min(bufDur, frameA.trimEndSec + deltaT);
  return { t1OffsetSec, trimStartSec, trimEndSec: mappedEnd > trimStartSec ? mappedEnd : bufDur };
}

/**
 * Résout de manière pure et atomique le tampon de lecture/export et son repère temporel couplé.
 * Retourne `null` si le motif ne contient aucun échantillon audio exploitable.
 */
export function resolvePatternPlaybackBuffer(
  pat: VocalPatternItem,
  projectBpm: number,
  options: ResolvePatternPlaybackOptions = {}
): ResolvedPatternPlaybackBuffer | null {
  const beatsPerMeasure = pickPositive([options.beatsPerMeasure], 4);
  const fallbackSr = pickPositive([options.fallbackSampleRate], 44100);
  const { variant, residualSemitones } = resolveMainVariant(pat, projectBpm, options.variant);
  const recordedVar = variant?.recordingResult?.pcm?.length ? variant : null;
  const rec = recordedVar?.recordingResult ?? pat.recordingResult ?? null;
  const isMainVar = !recordedVar || ((recordedVar.speedRatio ?? 1) === 1 && (recordedVar.pitchShiftSemitones ?? 0) === 0);

  const allowCorrected = options.allowCorrected !== false && !options.preferRawForSinglePass && !options.forceRawRecordingFrame;
  const rawIsTemporaryFrameA = Boolean(rec?.pcm && pat.rawAudioSamples === rec.pcm && !pat.pack?.audio?.trim);
  const hasCorrected = Boolean(allowCorrected && isMainVar && pat.correctedAudioSamples?.length);
  const hasCleanRaw = Boolean(isMainVar && !options.forceRawRecordingFrame && !rawIsTemporaryFrameA && pat.rawAudioSamples?.length);

  const pcm = hasCorrected ? pat.correctedAudioSamples! : (hasCleanRaw ? pat.rawAudioSamples! : (rec?.pcm?.length ? rec.pcm : null));
  if (!pcm || pcm.length === 0) return null;

  const coordSystem: AudioCoordSystem = hasCorrected || hasCleanRaw ? 'clean_pack' : 'raw_recording';
  const recordedBpm = resolvePatternRecordedBpm(pat, projectBpm, variant);
  const measureDurationSec = beatsPerMeasure * (60 / recordedBpm);
  const sampleRate = coordSystem === 'clean_pack'
    ? pickPositive([pat.pack?.audio?.sampleRate, rec?.sampleRate], fallbackSr)
    : pickPositive([rec?.sampleRate, pat.pack?.audio?.sampleRate], fallbackSr);
  const bufferDurationSec = pcm.length / sampleRate;
  const geo = coordSystem === 'clean_pack'
    ? resolveCleanGeometry(pat, recordedVar, rec, recordedBpm, beatsPerMeasure, measureDurationSec, bufferDurationSec, sampleRate)
    : resolveFrameAGeometry(pat, recordedVar, rec, measureDurationSec, bufferDurationSec);

  return {
    pcm,
    sampleRate,
    coordSystem,
    isCorrected: hasCorrected,
    recordedBpm,
    measureDurationSec,
    t1OffsetSec: geo.t1OffsetSec,
    trimStartSec: geo.trimStartSec,
    trimEndSec: geo.trimEndSec,
    offsetFromT1Sec: geo.trimStartSec - geo.t1OffsetSec,
    activeDurationSec: Math.max(0, geo.trimEndSec - geo.trimStartSec),
    bufferDurationSec,
    residualSemitones: coordSystem === 'clean_pack' ? 0 : residualSemitones,
  };
}
