/**
 * projectBackupRestorer.ts
 * Validation et restauration complète d'une sauvegarde locale `.json` de Cantador
 * (format `buildProjectBackupPayload` et rétrocompatibilité `ToadaPackExport` v2) vers `ToadaProject`.
 */
import {
  DEFAULT_TOADA_BPM,
  type SequenciadorExportMode,
  type ToadaProject,
  type VocalPatternItem,
  type VoiceTuningRenderMode,
} from '../types/toadaProject.types';
import type { ToadaDocument } from '../types/toadaDocument.types';
import { getBeatsPerMeasure } from './musicalMath';
import { sanitizePitchHz } from './pitchHzContract';
import { generateFreshToadaPackId } from './toadaPackIdResolver';
import { sanitizeProjectStepsInvariants } from './vocalStepInvariants';
import {
  type BackupAudioWarning,
  finiteNumber,
  isRecord,
  nonEmptyString,
  normalizeBackupSlots,
  resolveTimeSignature,
} from './projectBackupHelpers';
import { hydrateBackupPattern } from './projectBackupPatternHydrator';

export type { BackupAudioWarning };
export type RestoreBackupErrorCode = 'invalid_json' | 'invalid_backup_structure';

export interface RestoreBackupResult {
  project: ToadaProject;
  restoredAudioCount: number;
  sanitizedAudioCount: number;
  missingAudioCount: number;
  warnings: BackupAudioWarning[];
}

export type RestoreBackupOutcome =
  | ({ ok: true } & RestoreBackupResult)
  | { ok: false; errorCode: RestoreBackupErrorCode };

function extractOptionalScaleFields(
  projNode: Record<string, unknown>,
  parsed: Record<string, unknown>,
  rawMeta?: Partial<ToadaDocument>
): Partial<ToadaProject> {
  const sungScaleRoot = nonEmptyString(projNode.sungScaleRoot) ?? nonEmptyString(rawMeta?.sungScaleRoot);
  const sungScaleMode = nonEmptyString(projNode.sungScaleMode) ?? nonEmptyString(rawMeta?.sungScaleMode);
  const troupeScaleRoot = nonEmptyString(projNode.troupeScaleRoot) ?? nonEmptyString(rawMeta?.troupeScaleRoot);
  const transposition =
    finiteNumber(projNode.transpositionSemitones) ??
    finiteNumber(parsed.transpositionSemitones) ??
    finiteNumber(rawMeta?.transpositionSemitones);
  const rawPitchHz = projNode.referencePitchHz ?? parsed.referencePitchHz ?? rawMeta?.referencePitchHz;
  return {
    ...(sungScaleRoot ? { sungScaleRoot } : {}),
    ...(sungScaleMode ? { sungScaleMode } : {}),
    ...(troupeScaleRoot ? { troupeScaleRoot } : {}),
    ...(transposition !== undefined ? { transpositionSemitones: transposition } : {}),
    ...(rawPitchHz !== undefined ? { referencePitchHz: sanitizePitchHz(rawPitchHz) } : {}),
  };
}

export function restoreProjectFromBackupJson(rawText: string): RestoreBackupOutcome {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return { ok: false, errorCode: 'invalid_json' };
  }
  if (!isRecord(parsed)) return { ok: false, errorCode: 'invalid_backup_structure' };

  const projNode = isRecord(parsed.project) ? parsed.project : parsed;
  const rawPatterns = Array.isArray(parsed.patterns) ? parsed.patterns : null;
  if (!rawPatterns || rawPatterns.length === 0) {
    return { ok: false, errorCode: 'invalid_backup_structure' };
  }
  const validRawPatterns = rawPatterns.filter((p): p is Record<string, unknown> => isRecord(p));
  if (validRawPatterns.length === 0 || !validRawPatterns.some((p) => nonEmptyString(p.id) || nonEmptyString(p.name))) {
    return { ok: false, errorCode: 'invalid_backup_structure' };
  }

  const rawMeta = isRecord(projNode.toadaMeta)
    ? ({ ...projNode.toadaMeta } as Partial<ToadaDocument>)
    : isRecord(parsed.toadaMeta)
      ? ({ ...parsed.toadaMeta } as Partial<ToadaDocument>)
      : undefined;

  const rawBpm = finiteNumber(projNode.bpm) ?? finiteNumber(rawMeta?.bpmDefaut);
  const bpm = rawBpm && rawBpm >= 30 ? rawBpm : DEFAULT_TOADA_BPM;
  const timeSignature = resolveTimeSignature(projNode.timeSignature ?? rawMeta?.timeSignature ?? rawMeta?.signature);
  const beatsPerMeasure = getBeatsPerMeasure(timeSignature);

  const patterns: VocalPatternItem[] = [];
  const warnings: BackupAudioWarning[] = [];
  let restoredAudioCount = 0;
  let sanitizedAudioCount = 0;
  let missingAudioCount = 0;

  for (const rawPat of validRawPatterns) {
    const res = hydrateBackupPattern(rawPat, bpm, beatsPerMeasure);
    patterns.push(res.pattern);
    if (res.audioState === 'restored') restoredAudioCount++;
    else if (res.audioState === 'sanitized') sanitizedAudioCount++;
    else missingAudioCount++;
    if (res.warning) warnings.push(res.warning);
  }

  const slots = normalizeBackupSlots(parsed.slots ?? parsed.arrangementSlots, patterns);
  const metaDocId = nonEmptyString(rawMeta?.id);
  const id =
    nonEmptyString(projNode.id) ??
    nonEmptyString(rawMeta?.cantadorToadaId) ??
    (metaDocId ? `toada-${metaDocId}` : generateFreshToadaPackId());
  const title = nonEmptyString(projNode.title) ?? nonEmptyString(rawMeta?.titre) ?? 'Toada';
  const requestedActive = nonEmptyString(parsed.activePatternId) ?? nonEmptyString(projNode.activePatternId);
  const activePatternId =
    requestedActive && patterns.some((p) => p.id === requestedActive) ? requestedActive : patterns[0].id;
  const exportMode = (projNode.sequenciadorExportMode ?? parsed.sequenciadorExportMode) as SequenciadorExportMode | undefined;
  const renderMode = (projNode.voiceTuningRenderMode ?? parsed.voiceTuningRenderMode) as VoiceTuningRenderMode | undefined;

  const project: ToadaProject = sanitizeProjectStepsInvariants({
    id, title, bpm, timeSignature, patterns, slots, activePatternId,
    source: parsed.source === 'local' || parsed.source === 'organizador' ? parsed.source : metaDocId ? 'organizador' : 'local',
    ...(rawMeta ? { toadaMeta: rawMeta } : {}),
    ...extractOptionalScaleFields(projNode, parsed, rawMeta),
    ...(isRecord(parsed.harmonyConfig) ? { harmonyConfig: parsed.harmonyConfig as unknown as ToadaProject['harmonyConfig'] } : {}),
    ...(isRecord(parsed.globalHarmonyGrid) ? { globalHarmonyGrid: parsed.globalHarmonyGrid as unknown as ToadaProject['globalHarmonyGrid'] } : {}),
    voiceTuningRenderMode: renderMode === 'tune_voice_to_ref' ? 'tune_voice_to_ref' : 'natural_synth_match',
    sequenciadorExportMode: exportMode === 'full_notes' ? 'full_notes' : 'rhythm_only',
  });

  return { ok: true, project, restoredAudioCount, sanitizedAudioCount, missingAudioCount, warnings };
}
