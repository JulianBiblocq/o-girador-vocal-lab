/**
 * cloudMasterSyncHelpers.ts
 * Fonctions pures de réconciliation SSOT (sans dépendance Firebase) entre
 * Sequenciador (`/presets`), Organizador (`/documents`) et Cantador (`ToadaProject`).
 */
import type { ToadaProject } from '../types/toadaProject.types';
import { parseSequenciadorPresetData } from './lzStringCodec';
import { parseStoredScaleString } from '../audio/projectScaleAnalyzer';
import {
  applyDualScaleToProject,
  clampTranspositionSemitones,
  computeSemitoneDistance,
  resolveProjectDualScale,
} from './scaleTranspositionHelper';
import { freezeRecordedBpmOnProjectPatterns } from './sequenciadorMasterLock';
import { LEGACY_DEFAULT_TOADA_ID } from './toadaPackIdResolver';
import { normalizeSongTitle } from './varalSongFilter';
import { isEmptySequenciadorPreset } from './sequenciadorPresetStateDetector';
import { isPatternSectionTempoDivergent } from './slotEffectiveBpmResolver';
import { applySnapshotPitchHzToProject, toValidPitchHz } from './cloudMasterPitchSyncHelper';

export { toValidPitchHz };

export interface CloudMasterSnapshot {
  officialBpm?: number;
  isEmptyShell?: boolean;
  troupeKey?: string;
  sungKey?: string;
  transpositionSemitones?: number;
  referencePitchHz?: number;
  lienSequenceurId?: string;
  toadaDocId?: string;
  source: 'preset' | 'document' | 'toada_pack';
}

function toValidBpm(value: unknown): number | undefined {
  const num = Number(value);
  return Number.isFinite(num) && num >= 30 && num <= 260 ? Math.round(num) : undefined;
}

function toValidTransposition(value: unknown): number | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  const num = Number(value);
  return Number.isFinite(num) ? clampTranspositionSemitones(num) : undefined;
}

/**
 * Extrait les métadonnées maîtresses d'un document `/presets/{presetId}`
 * (champs racine SSOT Lot 1 Sequenciador avec repli sur décompression LZString de `data`).
 */
export function extractMasterMetadataFromPresetDoc(
  presetId: string,
  rawDoc: Record<string, any> | null | undefined
): CloudMasterSnapshot | null {
  if (!rawDoc || typeof rawDoc !== 'object') {
    return null;
  }
  const parsed = parseSequenciadorPresetData(rawDoc.data);
  const toadaDocId = typeof rawDoc.toadaDocId === 'string' && rawDoc.toadaDocId.trim()
    ? rawDoc.toadaDocId.trim()
    : (typeof parsed?.metadata?.toadaDocId === 'string' && parsed.metadata.toadaDocId.trim() ? parsed.metadata.toadaDocId.trim() : undefined);

  if (isEmptySequenciadorPreset(rawDoc, parsed)) {
    return {
      officialBpm: undefined,
      isEmptyShell: true,
      lienSequenceurId: presetId,
      toadaDocId,
      source: 'preset',
    };
  }

  const meta = parsed?.metadata && typeof parsed.metadata === 'object' ? parsed.metadata : {};
  const officialBpm = toValidBpm(rawDoc.bpm ?? meta.officialBpm ?? parsed?.bpm);
  const troupeKey = typeof rawDoc.troupeKey === 'string' && rawDoc.troupeKey.trim()
    ? rawDoc.troupeKey.trim()
    : (typeof meta.troupeKey === 'string' && meta.troupeKey.trim() ? meta.troupeKey.trim() : undefined);
  const sungKey = typeof rawDoc.sungKey === 'string' && rawDoc.sungKey.trim()
    ? rawDoc.sungKey.trim()
    : (typeof meta.sungKey === 'string' && meta.sungKey.trim() ? meta.sungKey.trim() : undefined);
  const transpositionSemitones = toValidTransposition(
    rawDoc.transpositionSemitones ??
    meta.transpositionSemitones ??
    meta.packTranspositionSemitones ??
    parsed?.vocalTransposeSteps
  );
  const referencePitchHz = toValidPitchHz(
    rawDoc.referencePitchHz ??
    meta.referencePitchHz ??
    parsed?.referencePitchHz
  );

  return {
    officialBpm,
    isEmptyShell: false,
    troupeKey,
    sungKey,
    transpositionSemitones,
    referencePitchHz,
    lienSequenceurId: presetId,
    toadaDocId,
    source: 'preset',
  };
}

/**
 * Garde-fou anti-collision critique (notamment sur l'ancien ID partagé `toada-default`) :
 * vérifie que le document `/toada_packs/{packId}` appartient bien au même chant avant toute lecture/fusion.
 */
export function doesToadaPackMatchProject(
  project: Pick<ToadaProject, 'id' | 'title' | 'toadaMeta'>,
  packId: string,
  packData: Record<string, any> | null | undefined
): boolean {
  if (!packData || typeof packData !== 'object') {
    return false;
  }
  const docId = project.toadaMeta?.id?.trim();
  const packDocId = typeof packData.documentId === 'string' && packData.documentId.trim()
    ? packData.documentId.trim()
    : (typeof packData.toadaMeta?.id === 'string' ? packData.toadaMeta.id.trim() : '');

  if (packId === LEGACY_DEFAULT_TOADA_ID) {
    return Boolean(docId && packDocId && packDocId === docId);
  }
  if (docId && packDocId) {
    return packDocId === docId;
  }
  const projTitle = normalizeSongTitle(project.title || project.toadaMeta?.titre);
  const packTitle = normalizeSongTitle(packData.title || packData.metadata?.title || packData.toadaMeta?.titre);
  if (projTitle && packTitle) {
    return projTitle === packTitle;
  }
  return Boolean(packId && packId === project.id);
}

/**
 * Applique de manière pure et non destructive un snapshot maître Cloud sur le projet local,
 * tout en sanctuarisant le `recordedBpm` physique de chaque prise audio.
 */
export function applyCloudMasterSnapshotToProject(
  project: ToadaProject,
  snapshot: CloudMasterSnapshot
): { updatedProject: ToadaProject; changed: boolean } {
  let nextProj: ToadaProject = project;
  let changed = false;

  const nextLink = snapshot.lienSequenceurId?.trim();
  if (nextLink && nextLink !== (project.toadaMeta?.lienSequenceurId || '')) {
    nextProj = {
      ...nextProj,
      toadaMeta: { ...(nextProj.toadaMeta || {}), lienSequenceurId: nextLink },
    };
    changed = true;
  }

  if (snapshot.source === 'preset') {
    const nextEmptyFlag = Boolean(snapshot.isEmptyShell);
    if (Boolean(nextProj.toadaMeta?.sequenciadorPresetIsEmptyShell) !== nextEmptyFlag) {
      nextProj = {
        ...nextProj,
        toadaMeta: { ...(nextProj.toadaMeta || {}), sequenciadorPresetIsEmptyShell: nextEmptyFlag },
      };
      changed = true;
    }
  }

  const nextBpm = snapshot.isEmptyShell ? undefined : toValidBpm(snapshot.officialBpm);
  if (nextBpm && Math.round(nextBpm) !== Math.round(nextProj.bpm || 88)) {
    const frozenPatterns = freezeRecordedBpmOnProjectPatterns(nextProj.patterns || [], nextProj.bpm || nextBpm);
    nextProj = {
      ...nextProj,
      bpm: nextBpm,
      toadaMeta: { ...(nextProj.toadaMeta || {}), bpmDefaut: nextBpm },
      patterns: frozenPatterns.map((pattern) => {
        const refPatBpm = pattern.recordedBpm ?? pattern.bpm ?? pattern.baseBpm;
        if (isPatternSectionTempoDivergent(refPatBpm, nextBpm)) {
          return pattern;
        }
        return {
          ...pattern,
          bpm: nextBpm,
          baseBpm: nextBpm,
        };
      }),
    };
    changed = true;
  }

  const currentDual = resolveProjectDualScale(nextProj, 'fr');
  const parsedTroupe = parseStoredScaleString(snapshot.troupeKey);
  const parsedSung = parseStoredScaleString(snapshot.sungKey);
  const sungRoot = (!nextProj.sungScaleRoot && !nextProj.toadaMeta?.tonaliteChanteeOrigine && parsedSung?.tonic)
    ? parsedSung.tonic
    : currentDual.sungScaleRoot;

  if (parsedTroupe) {
    const targetSt = clampTranspositionSemitones(computeSemitoneDistance(sungRoot, parsedTroupe.tonic));
    const targetMode = parsedTroupe.scaleType || currentDual.sungScaleMode;
    const scaleDiffers =
      parsedTroupe.tonic !== currentDual.troupeScaleRoot ||
      targetSt !== currentDual.transpositionSemitones ||
      targetMode !== currentDual.sungScaleMode;
    if (scaleDiffers) {
      nextProj = applyDualScaleToProject(
        nextProj,
        sungRoot,
        targetMode,
        targetSt,
        currentDual.sungReferencePitch,
        'fr',
        { phraseTuningMode: 'preserve' }
      );
      changed = true;
    }
  } else if (snapshot.transpositionSemitones !== undefined) {
    const targetSt = clampTranspositionSemitones(snapshot.transpositionSemitones);
    if (targetSt !== currentDual.transpositionSemitones) {
      nextProj = applyDualScaleToProject(
        nextProj,
        sungRoot,
        currentDual.sungScaleMode,
        targetSt,
        currentDual.sungReferencePitch,
        'fr',
        { phraseTuningMode: 'preserve' }
      );
      changed = true;
    }
  }

  const pitchResult = applySnapshotPitchHzToProject(nextProj, snapshot.referencePitchHz, snapshot.isEmptyShell);
  if (pitchResult.changed) {
    nextProj = pitchResult.updatedProject;
    changed = true;
  }

  return { updatedProject: nextProj, changed };
}
