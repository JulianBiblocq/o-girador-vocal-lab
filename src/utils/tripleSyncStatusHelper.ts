/**
 * tripleSyncStatusHelper.ts
 * Calcul pur de l'état des 3 cibles de synchronisation (Organizador, Banque Vocale Cloud, Sequenciador)
 * et ré-export des aides d'avancement par phrase (< 128 L utiles).
 */
import type { ToadaProject } from '../types/toadaProject.types';
import type { TripleSyncStatusSummary, TripleSyncTargetBadgeInfo, TripleSyncTargetState } from '../types/tripleSync.types';
import { hasPatternRecordedAudio, getSequenciadorMasterPresetId, isProjectDrivenBySequenciador } from './sequenciadorMasterLock';
import { getPatternUsageCount } from './unusedPatternsPurger';
import { resolveProjectDualScale } from './scaleTranspositionHelper';
import { resolveCanonicalToadaPackId, isLegacyDefaultToadaId } from './toadaPackIdResolver';
import { VOCAL_GRAMMAR_VERSION } from './vocalGrammarV2';
import { isPatternReadyForSequenciador } from './toadaPackExporter';
import {
  buildOrganizadorTargetBadge,
  buildSequenciadorTargetBadge,
  buildVocalPackTargetBadge,
} from './tripleSyncBadgeHelper';
import {
  computePhraseProgressRows,
  findNextUnvalidatedAudioPattern,
  type PhraseProgressRow,
} from './phraseProgressHelper';

export { computePhraseProgressRows, findNextUnvalidatedAudioPattern };
export type { PhraseProgressRow, TripleSyncStatusSummary, TripleSyncTargetBadgeInfo, TripleSyncTargetState };

export function computeTripleSyncStatus(
  project: ToadaProject,
  language: 'fr' | 'br' = 'fr'
): TripleSyncStatusSummary {
  const allPatterns = project.patterns || [];
  const activePatterns = project.slots?.length
    ? allPatterns.filter((p) => getPatternUsageCount(project, p.id) > 0)
    : allPatterns;
  const effectivePatterns = activePatterns.length > 0 ? activePatterns : allPatterns;
  const totalActivePatterns = effectivePatterns.length;

  const rawDocId = project.toadaMeta?.id?.trim() || null;
  const documentId = rawDocId && !isLegacyDefaultToadaId(rawDocId) ? rawDocId : null;
  const isOrgLinked = Boolean(documentId || project.toadaMeta?.repertoireId?.trim());
  const rawLyrics = project.toadaMeta?.parolesOriginales;
  const hasMetaLyrics = typeof rawLyrics === 'string'
    ? rawLyrics.trim().length > 0
    : Array.isArray(rawLyrics) && rawLyrics.length > 0;
  const hasLyrics = Boolean(
    hasMetaLyrics ||
    allPatterns.some((p) => Boolean(p.assignedLyricsText?.trim()))
  );
  const hasSteps = effectivePatterns.some((p) =>
    Boolean(p.mainSteps?.some((s) => s.active) || p.anacrusisSteps?.some((s) => s.active))
  );
  const dualScale = resolveProjectDualScale(project, language);
  const officialBpm = Math.round(Number(project.bpm || project.toadaMeta?.bpmDefaut || 88));
  const orgCanSync = Boolean(project.title?.trim() && allPatterns.length > 0 && (hasLyrics || hasSteps));
  const orgSynced = Boolean(
    project.organizadorSyncedAt ||
    (isOrgLinked && project.toadaMeta?.cantadorValidated === true)
  );
  const orgState: TripleSyncTargetState = !orgCanSync ? 'incomplete' : orgSynced ? 'synced' : 'ready';
  const validatedNotesCount = effectivePatterns.filter((p) =>
    Boolean(p.stepStatus?.notesValidated || p.isNotesValidated)
  ).length;

  const readyAudioCount = effectivePatterns.filter(hasPatternRecordedAudio).length;
  const notesReadyCount = effectivePatterns.filter((p) =>
    Boolean(p.mainSteps?.some((s) => s.active && s.note !== '───') || p.anacrusisSteps?.some((s) => s.active && s.note !== '───'))
  ).length;
  const anchorsReadyCount = effectivePatterns.filter((p) => (p.vocalSyllableAnchors?.length ?? 0) > 0).length;
  const hasPublishedUrl = Boolean(
    project.vocalPackSyncedAt ||
    (readyAudioCount > 0 && effectivePatterns.every((p) => !hasPatternRecordedAudio(p) || Boolean(p.audioUrl)))
  );
  const packCanPublish = totalActivePatterns > 0 && (readyAudioCount > 0 || notesReadyCount > 0);
  const packState: TripleSyncTargetState =
    totalActivePatterns === 0 || readyAudioCount === 0
      ? 'incomplete'
      : readyAudioCount >= totalActivePatterns && hasPublishedUrl
        ? 'synced'
        : readyAudioCount >= totalActivePatterns
          ? 'ready'
          : 'incomplete';

  const linkedPresetId = getSequenciadorMasterPresetId(project);
  const isSeqLinked = Boolean(linkedPresetId);
  const readyPatternsCount = effectivePatterns.filter(isPatternReadyForSequenciador).length;
  const seqCanSyncDirect = Boolean(isSeqLinked && readyPatternsCount > 0);
  const seqState: TripleSyncTargetState =
    totalActivePatterns === 0 || readyPatternsCount === 0
      ? 'incomplete'
      : project.sequenciadorSyncedAt && isSeqLinked
        ? 'synced'
        : isSeqLinked || readyPatternsCount >= totalActivePatterns
          ? 'ready'
          : 'incomplete';

  const orgBadge = buildOrganizadorTargetBadge({
    state: orgState,
    canSync: orgCanSync,
    isLinked: isOrgLinked,
    validatedNotesCount,
    totalActivePatterns,
    language,
  });
  const packBadge = buildVocalPackTargetBadge({
    state: packState,
    readyAudioCount,
    anchorsReadyCount,
    totalActivePatterns,
    language,
  });
  const seqBadge = buildSequenciadorTargetBadge({
    state: seqState,
    isLinked: isSeqLinked,
    readyPatternsCount,
    totalActivePatterns,
    language,
  });

  return {
    organizador: {
      state: orgState,
      badge: orgBadge,
      documentId,
      isLinked: isOrgLinked,
      hasLyrics,
      validatedNotesCount,
      totalActivePatterns,
      grammarVersion: project.grammarVersion ?? VOCAL_GRAMMAR_VERSION,
      troupeKey: dualScale.troupeScaleLabel,
      officialBpm,
      canSync: orgCanSync,
    },
    vocalPack: {
      state: packState,
      badge: packBadge,
      packId: resolveCanonicalToadaPackId(project),
      readyAudioCount,
      notesReadyCount,
      anchorsReadyCount,
      totalActivePatterns,
      hasPublishedUrl,
      canPublish: packCanPublish,
    },
    sequenciador: {
      state: seqState,
      badge: seqBadge,
      linkedPresetId,
      isLinked: isSeqLinked,
      isMasterDriven: isProjectDrivenBySequenciador(project),
      exportMode: project.sequenciadorExportMode ?? 'rhythm_only',
      readyPatternsCount,
      totalActivePatterns,
      canSyncDirect: seqCanSyncDirect,
    },
  };
}
