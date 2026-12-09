/**
 * patternAudioCloner.ts
 * Clonage profond et sans perte de tous les champs audio, géométriques et métadonnées d'un motif vocal
 * (partagé entre la copie modulaire « Envoyer vers la cible » et les miroirs Puxador <-> Coro).
 * Réinitialise systématiquement `correctedAudioSamples` et `phraseTuningCents` sur la cible afin de
 * garantir un rendu en 1 passe unique depuis `rawAudioSamples`.
 */
import type { VocalPackExport } from '../types/vocalPack.types';
import type {
  AudioRecordingResult,
  VocalAudioVariant,
  VocalPatternItem,
} from '../types/toadaProject.types';
import { resolvePatternRecordedBpm } from './patternAudioGeometry';

/**
 * Clone profondément un `VocalPackExport` en préservant `metadata.bpm`, `alignment`,
 * `audio.trim` et `audio.audioBase64` (garantissant l'intégrité des sauvegardes `.json`).
 */
export function cloneVocalPackDeep(
  pack: VocalPackExport | null | undefined,
  recordedBpm?: number
): VocalPackExport | null | undefined {
  if (!pack) {
    return pack;
  }
  const hasValidBpm = typeof recordedBpm === 'number' && Number.isFinite(recordedBpm) && recordedBpm > 0;
  return {
    ...pack,
    metadata: {
      ...pack.metadata,
      ...(hasValidBpm ? { bpm: recordedBpm } : {}),
      beatResolutions: pack.metadata?.beatResolutions ? [...pack.metadata.beatResolutions] : [],
    },
    alignment: pack.alignment
      ? {
          ...pack.alignment,
          anacrusis: pack.alignment.anacrusis
            ? {
                ...pack.alignment.anacrusis,
                steps: pack.alignment.anacrusis.steps
                  ? pack.alignment.anacrusis.steps.map((s) => ({ ...s }))
                  : [],
              }
            : pack.alignment.anacrusis,
        }
      : pack.alignment,
    grid: pack.grid
      ? {
          ...pack.grid,
          steps: pack.grid.steps ? pack.grid.steps.map((s) => ({ ...s })) : [],
          ...(pack.grid.vocalSyllableAnchors
            ? { vocalSyllableAnchors: pack.grid.vocalSyllableAnchors.map((a) => ({ ...a })) }
            : {}),
        }
      : pack.grid,
    pitchCurve: pack.pitchCurve ? pack.pitchCurve.map((pt) => ({ ...pt })) : [],
    audio: pack.audio
      ? {
          ...pack.audio,
          trim: {
            startSec: pack.audio.trim?.startSec ?? 0,
            endSec: pack.audio.trim?.endSec ?? pack.audio.durationSec,
          },
        }
      : pack.audio,
  };
}

/**
 * Clone profondément un `AudioRecordingResult` en préservant intégralement `t1OffsetSec` et `recordedBpm`.
 */
export function cloneRecordingResultDeep(
  rec: AudioRecordingResult | null | undefined,
  fallbackRecordedBpm?: number
): AudioRecordingResult | null {
  if (!rec) {
    return null;
  }
  const resolvedBpm = rec.recordedBpm ?? fallbackRecordedBpm;
  return {
    ...rec,
    pcm: new Float32Array(rec.pcm),
    ...(resolvedBpm !== undefined ? { recordedBpm: resolvedBpm } : {}),
  };
}

/**
 * Clone profondément le dictionnaire `variants` en conservant `t1OffsetSec` et `recordedBpm` sur chaque variante.
 */
export function cloneVariantsMapDeep(
  variants: Record<string, VocalAudioVariant> | undefined,
  fallbackRecordedBpm?: number
): Record<string, VocalAudioVariant> {
  if (!variants) {
    return {};
  }
  return Object.fromEntries(
    Object.entries(variants).map(([key, variant]) => [
      key,
      {
        ...variant,
        coverage: variant.coverage ? { ...variant.coverage } : variant.coverage,
        recordingResult: cloneRecordingResultDeep(variant.recordingResult, fallbackRecordedBpm),
      },
    ])
  );
}

/**
 * Construit le patch complet des champs audio/timing clonés profondément depuis `source`.
 * Efface `correctedAudioSamples` et `phraseTuningCents` pour empêcher tout double traitement DSP.
 */
export function buildClonedPatternAudioPatch(
  source: VocalPatternItem,
  fallbackBpm = 88
): Partial<VocalPatternItem> {
  const hasNumericBpm = Boolean(
    source.recordingResult?.recordedBpm ||
    source.recordedBpm ||
    source.pack?.metadata?.bpm ||
    source.baseBpm ||
    source.bpm
  );
  const recBpm = hasNumericBpm
    ? resolvePatternRecordedBpm(source, fallbackBpm)
    : undefined;

  return {
    pack: cloneVocalPackDeep(source.pack, recBpm),
    rawAudioSamples: source.rawAudioSamples ? new Float32Array(source.rawAudioSamples) : source.rawAudioSamples,
    recordingResult: cloneRecordingResultDeep(source.recordingResult, recBpm),
    variants: cloneVariantsMapDeep(source.variants, recBpm),
    activeVariantKey: source.activeVariantKey,
    melodyneRegions: source.melodyneRegions ? source.melodyneRegions.map((r) => ({ ...r })) : [],
    rawPitchCurve: source.rawPitchCurve ? source.rawPitchCurve.map((pt) => ({ ...pt })) : source.rawPitchCurve,
    pitchCurve: source.pitchCurve ? source.pitchCurve.map((pt) => ({ ...pt })) : source.pitchCurve,
    ...(recBpm !== undefined ? { recordedBpm: recBpm, baseBpm: source.baseBpm ?? recBpm, bpm: source.bpm ?? recBpm } : {}),
    t1OffsetSec: source.t1OffsetSec,
    trimStartSec: source.trimStartSec,
    trimEndSec: source.trimEndSec,
    hasAnacrusis: source.hasAnacrusis,
    anacrusisBeats: source.anacrusisBeats,
    measuresCount: source.measuresCount,
    grooveOffsetSec: source.grooveOffsetSec,
    alphaRubato: source.alphaRubato,
    lowCutEnabled: source.lowCutEnabled,
    enableTonePolish: source.enableTonePolish,
    hasCanonicalAlignment: source.hasCanonicalAlignment,
    analysisFingerprint: source.analysisFingerprint,
    correctedAudioSamples: null,
    troupeTransposedPCM: null,
    troupeTransposedSemitones: undefined,
    phraseTuningCents: undefined,
  };
}
