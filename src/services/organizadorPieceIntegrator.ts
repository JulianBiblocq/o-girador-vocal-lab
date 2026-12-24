/**
 * organizadorPieceIntegrator.ts
 * Intégration multi-tenant d'une Toada Cantador dans un morceau du répertoire Sequenciador (`presets`)
 * avec ID canonique et rétrocompatibilité 100 % Firestore (< 130 L utiles).
 */
import { collection, doc, setDoc, updateDoc, addDoc } from 'firebase/firestore';
import { db } from '../firebase/config';
import type { ToadaProject } from '../types/toadaProject.types';
import { publishToadaToSequencer } from './cloudToadaPublisher';
import { cleanupLegacyDefaultPackIfUnreferenced } from './cloudToadaStorageCleaner';
import { encodeSequenciadorPresetData } from '../utils/lzStringCodec';
import {
  type GroupPieceSummary,
  injectToadaPackIntoSequenciadorPreset,
  applySequenciadorBpmBackToProject,
} from '../utils/sequenciadorPresetBuilder';
import type { VocalPlacementMode } from '../utils/sequenciadorVocalPlacementHelper';
import { getEcosystemAppUrl } from '../utils/ecosystemUrls';
import { resolveActiveTenantContext } from './activeTenantResolver';
import { isLegacyDefaultToadaId, resolveCanonicalToadaPackId } from '../utils/toadaPackIdResolver';
import { resolvePatternRecordedBpm } from '../utils/patternAudioGeometry';
import { isEmptySequenciadorPreset } from '../utils/sequenciadorPresetStateDetector';
import { ensureProjectVocalSyllableAnchors } from '../utils/vocalSyllableAnchorsBackfill';
import { stripUndefinedFirestoreDeep } from '../utils/firestorePayloadSanitizer';

export { fetchGroupSavedPieces } from './organizadorPieceFetcher';

export interface IntegrateMorceauOptions {
  targetMorceau?: GroupPieceSummary | null;
  createNewMorceau?: { name: string; bpm: number; ritmo?: string };
  placementMode?: VocalPlacementMode;
}

export interface IntegrateMorceauResult {
  presetId: string;
  morceauName: string;
  sequenciadorBpm: number;
  recordedBpm: number;
  sequenciadorMorceauUrl: string;
  exportedPatternsCount: number;
  uploadedWavsCount: number;
  purgedCloudFilesCount: number;
  savedMegabytes: string;
  updatedProject: ToadaProject;
}

export async function integrateToadaIntoGroupPiece(
  project: ToadaProject,
  options: IntegrateMorceauOptions,
  onProgress?: (msg: string) => void
): Promise<IntegrateMorceauResult> {
  const { project: anchoredProject } = ensureProjectVocalSyllableAnchors(project);
  const target = options.targetMorceau;
  const wasTargetLegacyDefault = target?.toadaPackId === 'toada-default';
  const targetIsEmptyShell = Boolean(
    target && (target.isEmptyShell ?? isEmptySequenciadorPreset(target.rawDoc, target.parsedPreset))
  );
  const canonicalProject: ToadaProject = { ...anchoredProject, id: resolveCanonicalToadaPackId(anchoredProject) };
  const sequenciadorBpm = target
    ? (targetIsEmptyShell
      ? Math.max(30, Math.round(Number(project.bpm || project.toadaMeta?.bpmDefaut || target.bpm || 96)))
      : target.bpm)
    : Math.max(30, Math.round(Number(options.createNewMorceau?.bpm || project.bpm || 96)));
  const morceauName = target ? target.name : (options.createNewMorceau?.name?.trim() || project.title || 'Nouvelle Toada');
  const firstPat = canonicalProject.patterns[0];
  const recordedBpm = Math.round(
    firstPat ? resolvePatternRecordedBpm(firstPat, project.bpm || sequenciadorBpm) : (project.bpm || sequenciadorBpm)
  );

  const pubRes = await publishToadaToSequencer(canonicalProject, onProgress, sequenciadorBpm, { purgeStorageOrphans: true });

  onProgress?.(`Intégration dans le morceau "${morceauName}" (${sequenciadorBpm} BPM)...`);
  const basePreset = target?.parsedPreset || {
    version: 3, bpm: sequenciadorBpm, timeSig: project.timeSignature || '4/4', totalMeasures: 8, tracks: [],
    metadata: { toada: morceauName, nacao: project.toadaMeta?.nacao || 'Nagô', ritmo: options.createNewMorceau?.ritmo || 'Baque Virado' },
  };
  const tenant = await resolveActiveTenantContext(project.toadaMeta?.groupId);
  const resolvedUid = target?.rawDoc?.ownerId || tenant.uid;
  if (!resolvedUid) throw new Error('Session authentifiée requise pour intégrer un morceau dans Sequenciador.');
  const resolvedGroupId = String(target?.rawDoc?.groupId || project.toadaMeta?.groupId || tenant.groupId || '').trim().toLowerCase();
  if (!resolvedGroupId) throw new Error('Aucun groupe actif identifié pour ce morceau.');
  let finalPresetId = target?.id || '';
  const docId = project.toadaMeta?.id;
  const resolvedToadaDocId = docId && !isLegacyDefaultToadaId(docId) ? docId : undefined;
  const mergedPreset = injectToadaPackIntoSequenciadorPreset(
    basePreset,
    pubRes.publishedPack,
    sequenciadorBpm,
    finalPresetId || undefined,
    {
      isEmptyShell: targetIsEmptyShell || !target,
      placementMode: options.placementMode,
      toadaDocId: resolvedToadaDocId,
    }
  );
  const presetPayload: Record<string, any> = {
    name: morceauName,
    data: encodeSequenciadorPresetData(mergedPreset),
    bpm: sequenciadorBpm,
    officialBpm: sequenciadorBpm,
    toadaPackId: pubRes.toadaId,
    ...(resolvedToadaDocId ? { toadaDocId: resolvedToadaDocId } : {}),
    sungKey: pubRes.publishedPack.sungKey,
    troupeKey: pubRes.publishedPack.troupeKey,
    transpositionSemitones: pubRes.publishedPack.transpositionSemitones ?? 0,
    groupId: resolvedGroupId,
    mestreId: target?.rawDoc?.mestreId || tenant.uid || resolvedUid,
    visibility: target?.rawDoc?.visibility || 'mestre_group',
    ownerId: resolvedUid,
    updatedAt: Date.now(),
  };

  if (finalPresetId) await setDoc(doc(db, 'presets', finalPresetId), stripUndefinedFirestoreDeep(presetPayload), { merge: true });
  else {
    presetPayload.createdAt = Date.now();
    finalPresetId = (await addDoc(collection(db, 'presets'), stripUndefinedFirestoreDeep(presetPayload))).id;
  }

  let extraPurged = 0;
  if (wasTargetLegacyDefault && !isLegacyDefaultToadaId(pubRes.toadaId)) {
    extraPurged = await cleanupLegacyDefaultPackIfUnreferenced(pubRes.toadaId, resolvedGroupId);
  }

  if (docId && !isLegacyDefaultToadaId(docId)) {
    await updateDoc(doc(db, 'documents', docId), stripUndefinedFirestoreDeep({
      cantadorToadaId: pubRes.toadaId,
      cantadorValidated: true,
      bpmDefaut: sequenciadorBpm,
      bpm: sequenciadorBpm,
      lienSequenceurId: finalPresetId,
      sequenciadorPresetIsEmptyShell: false,
      tonaliteDefaut: pubRes.publishedPack.troupeKey,
      updatedAt: new Date().toISOString(),
    })).catch((err) => {
      console.warn(`[organizadorPieceIntegrator] Mise à jour secondaire /documents/${docId} après intégration échouée :`, err);
    });
  }

  const synced = applySequenciadorBpmBackToProject(canonicalProject, sequenciadorBpm, finalPresetId);
  const updatedProject: ToadaProject = { ...synced, id: pubRes.toadaId, toadaMeta: { ...(synced.toadaMeta || {}), cantadorToadaId: pubRes.toadaId } };
  return {
    presetId: finalPresetId, morceauName, sequenciadorBpm, recordedBpm,
    sequenciadorMorceauUrl: `${getEcosystemAppUrl('sequenciador')}/?loadPreset=${encodeURIComponent(finalPresetId)}`,
    exportedPatternsCount: pubRes.exportedPatternsCount, uploadedWavsCount: pubRes.uploadedWavsCount,
    purgedCloudFilesCount: pubRes.purgedCloudFilesCount + extraPurged, savedMegabytes: pubRes.savedMegabytes, updatedProject,
  };
}
