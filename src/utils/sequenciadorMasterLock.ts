/**
 * sequenciadorMasterLock.ts
 * Utilitaires partagés pour l'asservissement maître à Sequenciador (`lienSequenceurId`)
 * et la sanctuarisation immuable du `recordedBpm` physique sur les motifs audio.
 */
import type { ToadaProject, VocalAudioVariant, VocalPatternItem } from '../types/toadaProject.types';
import { getEcosystemAppUrl } from './ecosystemUrls';
import { resolvePatternRecordedBpm } from './patternAudioGeometry';

/**
 * Indique si la Toada est pilotée par un morceau maître dans Sequenciador.
 */
export function isProjectDrivenBySequenciador(
  project?: Pick<ToadaProject, 'toadaMeta'> | null
): boolean {
  return Boolean(
    project?.toadaMeta?.lienSequenceurId?.trim() &&
    project?.toadaMeta?.sequenciadorPresetIsEmptyShell !== true
  );
}

/**
 * Retourne l'identifiant du preset Sequenciador maître s'il existe.
 */
export function getSequenciadorMasterPresetId(
  project?: Pick<ToadaProject, 'toadaMeta'> | null
): string | null {
  const id = project?.toadaMeta?.lienSequenceurId?.trim();
  return id || null;
}

/**
 * Construit l'URL directe d'ouverture du morceau maître dans Sequenciador.
 */
export function getSequenciadorPresetUrl(presetId: string, groupId?: string | null): string {
  const params = new URLSearchParams();
  params.set('loadPreset', presetId.trim());
  const cleanGroup = String(groupId || '').trim().toLowerCase();
  if (cleanGroup) {
    params.set('groupId', cleanGroup);
  }
  return `${getEcosystemAppUrl('sequenciador')}/?${params.toString()}`;
}

/**
 * Vérifie si un motif vocal porte déjà une prise ou un média audio existant.
 */
export function hasPatternRecordedAudio(pattern: VocalPatternItem): boolean {
  if (
    pattern.recordingResult?.pcm?.length ||
    pattern.rawAudioSamples?.length ||
    pattern.correctedAudioSamples?.length ||
    Boolean(pattern.audioUrl)
  ) {
    return true;
  }
  if (pattern.pack?.audio && (pattern.pack.audio.audioBase64 || (pattern.pack.audio.durationSec ?? 0) > 0)) {
    return true;
  }
  return Object.values(pattern.variants || {}).some((variant) => Boolean(variant?.recordingResult?.pcm?.length));
}

/**
 * Fige explicitement le `recordedBpm` physique sur un motif audio et toutes ses structures internes
 * (`recordedBpm`, `recordingResult.recordedBpm`, variantes et `pack.metadata.bpm`).
 */
export function freezePatternRecordedBpm(
  pattern: VocalPatternItem,
  fallbackBpm: number
): VocalPatternItem {
  if (!hasPatternRecordedAudio(pattern)) {
    return pattern;
  }
  const recBpm = resolvePatternRecordedBpm(pattern, fallbackBpm);
  const nextRecordingResult = pattern.recordingResult
    ? {
        ...pattern.recordingResult,
        recordedBpm: pattern.recordingResult.recordedBpm ?? recBpm,
      }
    : pattern.recordingResult;

  let nextVariants = pattern.variants;
  if (pattern.variants) {
    const updatedEntries: Record<string, VocalAudioVariant> = {};
    for (const [key, variant] of Object.entries(pattern.variants)) {
      if (variant?.recordingResult?.pcm?.length) {
        const variantRecBpm = resolvePatternRecordedBpm(pattern, fallbackBpm, variant);
        updatedEntries[key] = {
          ...variant,
          recordingResult: {
            ...variant.recordingResult,
            recordedBpm: variant.recordingResult.recordedBpm ?? variantRecBpm,
          },
        };
      } else {
        updatedEntries[key] = variant;
      }
    }
    nextVariants = updatedEntries;
  }

  const nextPack = pattern.pack
    ? {
        ...pattern.pack,
        metadata: {
          ...pattern.pack.metadata,
          bpm: recBpm,
        },
      }
    : pattern.pack;

  return {
    ...pattern,
    recordedBpm: recBpm,
    recordingResult: nextRecordingResult,
    variants: nextVariants,
    pack: nextPack,
  };
}

/**
 * Fige `recordedBpm` sur l'ensemble des motifs contenant de l'audio dans un tableau de patterns.
 */
export function freezeRecordedBpmOnProjectPatterns(
  patterns: VocalPatternItem[],
  fallbackBpm: number
): VocalPatternItem[] {
  return patterns.map((pattern) => freezePatternRecordedBpm(pattern, fallbackBpm));
}
