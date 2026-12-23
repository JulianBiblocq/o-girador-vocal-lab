/**
 * sequenciadorDeepLinkHelpers.ts
 * Fonctions pures d'analyse des liens profonds Sequenciador -> Cantador
 * (priorité `baqueAudioUrl`, liaison `lienSequenceurId`, message `unsavedPreset=1`).
 */
import type { ToadaProject } from '../types/toadaProject.types';
import type { BackingTrackStemKind } from '../utils/backingTrackStorage';
import { sanitizePitchHz } from '../utils/pitchHzContract';

export interface PreferredPresetAudioSource {
  audioUrl: string | null;
  storagePath: string | null;
  selectedStem: BackingTrackStemKind;
  hasBothStems: boolean;
  baqueAudioUrl: string | null;
  fullMixAudioUrl: string | null;
  baqueStoragePath: string | null;
}

const DEFAULT_UNTITLED_SET = new Set(['', 'toada sem titulo', 'nouvelle toada', 'toada']);

export function cleanDeepLinkStr(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function resolveUnsavedPresetToast(locale: 'fr' | 'br'): { type: 'info'; message: string } {
  return {
    type: 'info',
    message:
      locale === 'br'
        ? 'O ritmo atual no Sequenciador ainda não estava salvo na nuvem: nenhum Baque foi pré-carregado.'
        : 'Le rythme en cours dans Sequenciador n’était pas encore sauvegardé dans le Cloud : aucun Baque n’a été pré-chargé.',
  };
}

/**
 * Choisit la piste audio prioritaire d'un preset Sequenciador : `baqueAudioUrl` (percussions seules)
 * en priorité, puis `audioUrl` (mix témoin) en repli.
 */
export function selectPreferredPresetAudioSource(
  rawPreset: Record<string, any> | null | undefined
): PreferredPresetAudioSource | null {
  if (!rawPreset || typeof rawPreset !== 'object') return null;
  const baqueAudioUrl = cleanDeepLinkStr(rawPreset.baqueAudioUrl);
  const fullMixAudioUrl = cleanDeepLinkStr(rawPreset.audioUrl);
  const baqueStoragePath = cleanDeepLinkStr(rawPreset.baqueStoragePath);
  const fullStoragePath = cleanDeepLinkStr(rawPreset.storagePath);

  if (!baqueAudioUrl && !fullMixAudioUrl && !baqueStoragePath && !fullStoragePath) {
    return null;
  }

  const useBaque = Boolean(baqueAudioUrl || baqueStoragePath);
  return {
    audioUrl: useBaque ? baqueAudioUrl : fullMixAudioUrl,
    storagePath: useBaque ? baqueStoragePath : fullStoragePath,
    selectedStem: useBaque ? 'baque' : 'full_mix',
    hasBothStems: Boolean(baqueAudioUrl && fullMixAudioUrl && baqueAudioUrl !== fullMixAudioUrl),
    baqueAudioUrl,
    fullMixAudioUrl,
    baqueStoragePath,
  };
}

/**
 * Relie canoniquement le projet Cantador au preset Sequenciador (`toadaMeta.lienSequenceurId`)
 * et complète titre (si vierge), BPM, `referencePitchHz` et `groupId` normalisé en minuscules.
 */
export function applySequenciadorPresetLinkToProject(
  baseProject: ToadaProject,
  presetId: string,
  rawPreset: Record<string, any>,
  fallbackGroupId?: string | null
): ToadaProject {
  const cleanPresetId = presetId.trim();
  const presetName =
    cleanDeepLinkStr(rawPreset.name) ||
    cleanDeepLinkStr(rawPreset.title) ||
    cleanDeepLinkStr(rawPreset.metadata?.toada);
  const currentTitleNorm = String(baseProject.title || '').trim().toLowerCase();
  const nextTitle =
    DEFAULT_UNTITLED_SET.has(currentTitleNorm) && presetName ? presetName : baseProject.title;

  const rawBpm = Number(rawPreset.bpm ?? rawPreset.metadata?.officialBpm);
  const nextBpm =
    Number.isFinite(rawBpm) && rawBpm >= 30 && rawBpm <= 260 ? Math.round(rawBpm) : baseProject.bpm;

  const nextPitchHz = sanitizePitchHz(
    rawPreset.referencePitchHz ?? rawPreset.metadata?.referencePitchHz ?? baseProject.referencePitchHz
  );
  const normalizedGroupId =
    String(rawPreset.groupId || fallbackGroupId || baseProject.toadaMeta?.groupId || '')
      .trim()
      .toLowerCase() || undefined;

  return {
    ...baseProject,
    title: nextTitle,
    bpm: nextBpm,
    referencePitchHz: nextPitchHz,
    toadaMeta: {
      ...(baseProject.toadaMeta || {}),
      lienSequenceurId: cleanPresetId,
      bpmDefaut: nextBpm,
      referencePitchHz: nextPitchHz,
      ...(normalizedGroupId ? { groupId: normalizedGroupId } : {}),
    },
  };
}
