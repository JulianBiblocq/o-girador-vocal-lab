/**
 * patternSinglePassDsp.ts
 * Orchestration pure du rendu vocal en une seule passe TD-PSOLA/LPC depuis le tampon brut (`rawAudioSamples`) :
 * rend physiquement impossible tout double pitch-shift (`correctedAudioSamples` + transposition Troupe)
 * et garantit un passage 100 % bit-exact sans DSP en mode `'natural_synth_match'` à `Voix === 0 %` et `shiftSt === 0`.
 */
import type { PitchCurvePoint } from '../types/vocalPack.types';
import type { VocalPatternItem, VoiceTuningRenderMode } from '../types/toadaProject.types';
import {
  DEFAULT_VOICE_TUNING_RENDER_MODE,
  sanitizeVocalTuningCents,
} from './projectExtractionOptions';
import { hasActiveMelodyneRenderWork } from './melodyneRenderSignature';
import {
  getCanonicalCleanT1Sec,
  type ResolvedPatternPlaybackBuffer,
} from './patternAudioGeometry';
import { correctAudioPitchWithMelodyne } from '../audio/melodynePitchCorrector';
import { getOrComputeTroupeTransposedPCM } from '../audio/formantPreservingPitchShifter';

export interface SinglePassVoiceRenderOptions {
  transpositionSemitones?: number;
  vocalTuningCents?: number;
  voiceTuningRenderMode?: VoiceTuningRenderMode;
  referencePitchHz?: number;
  beatsPerMeasure?: number;
}

export interface AlignedMelodyneGridFrame {
  tGridStart: number;
  alignedPitchCurve: PitchCurvePoint[];
}

/**
 * Recale `tGridStart` et `rawPitchCurve` (toujours stockée dans le Repère B `cleanPCM`)
 * sur le repère réel du tampon audio résolu (`clean_pack` ou repli `raw_recording`).
 */
export function alignPitchCurveToResolvedFrame(
  pat: VocalPatternItem,
  resolved: ResolvedPatternPlaybackBuffer,
  beatsPerMeasure = 4
): AlignedMelodyneGridFrame {
  const canonicalT1 = getCanonicalCleanT1Sec(resolved.recordedBpm, pat.hasAnacrusis, beatsPerMeasure);
  const rawCurve = pat.rawPitchCurve ?? pat.pitchCurve ?? [];

  if (resolved.coordSystem === 'clean_pack') {
    const tGridStart = pat.hasAnacrusis !== false ? 0 : canonicalT1;
    return { tGridStart, alignedPitchCurve: rawCurve };
  }

  const deltaSec = resolved.t1OffsetSec - canonicalT1;
  const tGridStart =
    pat.hasAnacrusis !== false
      ? Math.max(0, resolved.t1OffsetSec - resolved.measureDurationSec)
      : resolved.t1OffsetSec;
  if (Math.abs(deltaSec) < 1e-4 || rawCurve.length === 0) {
    return { tGridStart, alignedPitchCurve: rawCurve };
  }

  const alignedPitchCurve = rawCurve.map((pt) => ({
    ...pt,
    timeSec: pt.timeSec + deltaSec,
    ...(pt.audioTimeSec !== undefined ? { audioTimeSec: pt.audioTimeSec + deltaSec } : {}),
  }));
  return { tGridStart, alignedPitchCurve };
}

/**
 * Indique si le motif nécessite un rendu DSP (correction Melodyne, accordage vocal en mode
 * `'tune_voice_to_ref'` ou transposition Troupe `shiftSt !== 0`).
 */
export function doesPatternRequireSinglePassDsp(
  pat: VocalPatternItem,
  options: SinglePassVoiceRenderOptions = {}
): boolean {
  const allSteps = [...(pat.anacrusisSteps || []), ...(pat.mainSteps || [])];
  const regions = pat.melodyneRegions || [];
  const cents = sanitizeVocalTuningCents(options.vocalTuningCents);
  const renderMode = options.voiceTuningRenderMode ?? DEFAULT_VOICE_TUNING_RENDER_MODE;
  const shiftSt = Math.round(options.transpositionSemitones ?? 0);
  return hasActiveMelodyneRenderWork(cents, regions, allSteps, renderMode, shiftSt);
}

/**
 * Exécute le rendu vocal synchrone en une seule passe directe depuis le tampon brut résolu :
 * - Retourne `resolved.pcm` bit-exact si aucun traitement DSP n'est requis,
 * - Exécute un unique décalage formantique (`getOrComputeTroupeTransposedPCM`) si seule la transposition Troupe est active,
 * - Exécute une passe unique `correctAudioPitchWithMelodyne` combinant Melodyne + accordage + transposition sinon.
 */
export function renderPatternSinglePassPcmSync(
  pat: VocalPatternItem,
  resolved: ResolvedPatternPlaybackBuffer,
  options: SinglePassVoiceRenderOptions = {}
): Float32Array {
  const allSteps = [...(pat.anacrusisSteps || []), ...(pat.mainSteps || [])];
  const regions = pat.melodyneRegions || [];
  const cents = sanitizeVocalTuningCents(options.vocalTuningCents);
  const renderMode = options.voiceTuningRenderMode ?? DEFAULT_VOICE_TUNING_RENDER_MODE;
  const shiftSt = Math.round(options.transpositionSemitones ?? 0);

  if (!hasActiveMelodyneRenderWork(cents, regions, allSteps, renderMode, shiftSt)) {
    return resolved.pcm;
  }

  const hasMelodyneOrTuning = hasActiveMelodyneRenderWork(cents, regions, allSteps, renderMode, 0);
  if (!hasMelodyneOrTuning && shiftSt !== 0) {
    return getOrComputeTroupeTransposedPCM(resolved.pcm, resolved.sampleRate, shiftSt);
  }

  const { tGridStart, alignedPitchCurve } = alignPitchCurveToResolvedFrame(
    pat,
    resolved,
    options.beatsPerMeasure ?? 4
  );
  if (alignedPitchCurve.length === 0) {
    const tuningSt = renderMode === 'tune_voice_to_ref' && Math.abs(cents) >= 3 ? cents / 100 : 0;
    const totalSt = shiftSt + tuningSt;
    if (Math.abs(totalSt) < 0.025) {
      return resolved.pcm;
    }
    return getOrComputeTroupeTransposedPCM(resolved.pcm, resolved.sampleRate, totalSt);
  }

  return correctAudioPitchWithMelodyne(
    resolved.pcm,
    resolved.sampleRate,
    resolved.bufferDurationSec,
    alignedPitchCurve,
    allSteps,
    regions,
    tGridStart,
    undefined,
    undefined,
    undefined,
    {
      vocalTuningCents: cents,
      voiceTuningRenderMode: renderMode,
      transpositionSemitones: shiftSt,
      referencePitchHz: options.referencePitchHz,
    }
  );
}
