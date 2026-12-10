/**
 * projectBackupPatternHydrator.ts
 * Hydratation d'un pattern vocal issu d'une sauvegarde `.json` Cantador ou d'un `ToadaPackExport` v2.
 * Reconstruit `rawAudioSamples`, `variants` et `recordingResult` en Repère B (`clean_pack`) ou assainit sans crash.
 */
import {
  type AudioRecordingResult,
  type VocalPatternItem,
  type VocalRole,
  createDefaultVocalPattern,
} from '../types/toadaProject.types';
import type { VocalPackExport } from '../types/vocalPack.types';
import { getCanonicalCleanT1Sec } from './patternAudioGeometry';
import { decodeWavBase64Safe } from './wavBase64Decoder';
import {
  type BackupAudioWarning,
  buildRestoredVariants,
  clamp,
  finiteNumber,
  isRecord,
  nonEmptyString,
  normalizeMeasures,
  pickPositive,
  sanitizePackAudioBase64,
} from './projectBackupHelpers';

export interface HydratedPatternResult {
  pattern: VocalPatternItem;
  audioState: 'restored' | 'sanitized' | 'missing';
  warning?: BackupAudioWarning;
}

function resolveAudioCandidate(rawPat: Record<string, unknown>, rawPack: VocalPackExport | null) {
  const packB64 = isRecord(rawPack?.audio) ? rawPack.audio.audioBase64 : undefined;
  if (typeof packB64 === 'string' && packB64.trim().length > 0) {
    return { sourceKind: 'pack' as const, candidate: packB64, v2NormVar: null };
  }
  const v2NormVar =
    isRecord(rawPat.variants) && isRecord(rawPat.variants.norm_norm) ? rawPat.variants.norm_norm : null;
  const exportB64 = rawPat.audioBase64 ?? v2NormVar?.audioBase64;
  if (typeof exportB64 === 'string' && exportB64.trim().length > 0) {
    return { sourceKind: 'export' as const, candidate: exportB64, v2NormVar };
  }
  return { sourceKind: null, candidate: undefined, v2NormVar };
}

export function hydrateBackupPattern(
  rawPat: Record<string, unknown>,
  projectBpm: number,
  beatsPerMeasure: number
): HydratedPatternResult {
  const { pcmSamplesCount: _pc, sampleRate: _sr, audioBase64: _ab, variants: _rv, ...rest } = rawPat;
  const role: VocalRole = rawPat.role === 'coro' ? 'coro' : 'puxador';
  const name = nonEmptyString(rawPat.name) ?? 'Pattern';
  const measuresCount = normalizeMeasures(rawPat.measuresCount);
  const referencePitch = nonEmptyString(rawPat.referencePitch) ?? 'C4';
  const rawPack = isRecord(rawPat.pack) ? (rawPat.pack as unknown as VocalPackExport) : null;
  const bpm = pickPositive([rawPat.bpm], projectBpm);
  const baseBpm = pickPositive([rawPat.baseBpm, rawPat.bpm], projectBpm);
  const recordedBpm = pickPositive([rawPat.recordedBpm, rawPack?.metadata?.bpm, rawPat.baseBpm, rawPat.bpm], projectBpm);
  const hasAnacrusis = rawPat.hasAnacrusis !== false;
  const lowCutEnabled = rawPat.lowCutEnabled !== false;
  const enableTonePolish = rawPat.enableTonePolish !== false;
  const activeKey = nonEmptyString(rawPat.activeVariantKey) ?? 'spd100_pit+0';
  const id =
    nonEmptyString(rawPat.id) ??
    createDefaultVocalPattern(role, name, measuresCount, baseBpm, referencePitch).id;

  const variants = buildRestoredVariants(
    role, name, measuresCount, baseBpm, referencePitch, activeKey, lowCutEnabled, enableTonePolish
  );

  const basePattern: VocalPatternItem = {
    ...(rest as Partial<VocalPatternItem>),
    id, name, role, measuresCount, bpm, baseBpm, recordedBpm, referencePitch,
    hasAnacrusis, lowCutEnabled, enableTonePolish, activeVariantKey: activeKey, variants,
    recordingResult: null, rawAudioSamples: null, correctedAudioSamples: null, troupeTransposedPCM: null,
    trimStartSec: finiteNumber(rawPat.trimStartSec) ?? 0,
    trimEndSec: finiteNumber(rawPat.trimEndSec) ?? 0,
    t1OffsetSec: finiteNumber(rawPat.t1OffsetSec),
    anacrusisSteps: Array.isArray(rawPat.anacrusisSteps) ? rawPat.anacrusisSteps : [],
    mainSteps: Array.isArray(rawPat.mainSteps) ? rawPat.mainSteps : [],
    pitchCurve: Array.isArray(rawPat.pitchCurve) ? rawPat.pitchCurve : [],
    melodyneRegions: Array.isArray(rawPat.melodyneRegions) ? rawPat.melodyneRegions : [],
    pack: rawPack,
  };

  const { sourceKind, candidate, v2NormVar } = resolveAudioCandidate(rawPat, rawPack);
  if (!sourceKind) return { pattern: basePattern, audioState: 'missing' };

  const { decoded, reason } = decodeWavBase64Safe(candidate);
  if (!decoded) {
    return {
      pattern: { ...basePattern, pack: sanitizePackAudioBase64(rawPack) },
      audioState: 'sanitized',
      warning: { patternId: id, patternName: name, reason: reason ?? 'invalid_base64' },
    };
  }

  const canonicalT1 = getCanonicalCleanT1Sec(recordedBpm, hasAnacrusis, beatsPerMeasure);
  if (sourceKind === 'pack') {
    const rawTrim = isRecord(rawPack?.audio?.trim) ? rawPack.audio.trim : null;
    const rawStart = finiteNumber(rawTrim?.startSec);
    const rawEnd = finiteNumber(rawTrim?.endSec);
    const trimStart = rawStart !== undefined ? clamp(rawStart, 0, decoded.durationSec) : 0;
    const trimEnd = rawEnd !== undefined && rawEnd > trimStart ? clamp(rawEnd, trimStart, decoded.durationSec) : decoded.durationSec;
    const rec: AudioRecordingResult = { pcm: decoded.pcm, sampleRate: decoded.sampleRate, t1OffsetSec: canonicalT1, recordedBpm };
    variants[activeKey] = { ...variants[activeKey], recordingResult: rec, trimStartSec: trimStart, trimEndSec: trimEnd, t1OffsetSec: canonicalT1 };
    const cleanPack = rawPack
      ? { ...rawPack, audio: { ...rawPack.audio, sampleRate: decoded.sampleRate, durationSec: decoded.durationSec, trim: { startSec: trimStart, endSec: trimEnd } } }
      : null;
    return {
      pattern: { ...basePattern, rawAudioSamples: decoded.pcm, recordingResult: rec, trimStartSec: trimStart, trimEndSec: trimEnd, t1OffsetSec: canonicalT1, pack: cleanPack },
      audioState: 'restored',
    };
  }

  const exportT1 = finiteNumber(rawPat.t1OffsetSec) ?? finiteNumber(v2NormVar?.t1OffsetSec) ?? canonicalT1;
  const trimStart = clamp(finiteNumber(rawPat.trimStartSec) ?? 0, 0, decoded.durationSec);
  const rawEnd = finiteNumber(rawPat.trimEndSec);
  const trimEnd = rawEnd !== undefined && rawEnd > trimStart ? clamp(rawEnd, trimStart, decoded.durationSec) : decoded.durationSec;
  const rec: AudioRecordingResult = { pcm: decoded.pcm, sampleRate: decoded.sampleRate, t1OffsetSec: exportT1, recordedBpm };
  variants[activeKey] = { ...variants[activeKey], recordingResult: rec, trimStartSec: trimStart, trimEndSec: trimEnd, t1OffsetSec: exportT1 };
  return {
    pattern: { ...basePattern, recordingResult: rec, trimStartSec: trimStart, trimEndSec: trimEnd, t1OffsetSec: exportT1 },
    audioState: 'restored',
  };
}
