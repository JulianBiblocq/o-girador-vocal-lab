/**
 * organizadorToadaPublisher.ts
 * Publication et synchronisation bidirectionnelle Cantador -> Organizador vers Firestore /documents (< 120 L utiles).
 * Délègue la construction/assainissement du payload à `organizadorDocumentPayloadBuilder.ts`.
 */
import { doc, collection, addDoc, getDoc, updateDoc } from 'firebase/firestore';
import { db } from '../firebase/config';
import type { ToadaProject } from '../types/toadaProject.types';
import { resolveProjectDualScale } from '../utils/scaleTranspositionHelper';
import { resolveActiveTenantContext } from './activeTenantResolver';
import { isLegacyDefaultToadaId, resolveCanonicalToadaPackId } from '../utils/toadaPackIdResolver';
import { getSequenciadorMasterPresetId, isProjectDrivenBySequenciador } from '../utils/sequenciadorMasterLock';
import { fetchSequenciadorMasterSnapshot } from './cloudMasterSyncService';
import { syncLightweightToadaPackToFirestore } from './lightToadaPackPublisher';
import { stripUndefinedFirestoreDeep } from '../utils/firestorePayloadSanitizer';
import {
  buildOrganizadorDocumentPayload,
  prepareOrganizadorDocumentWritePayload,
  type OrganizadorPublishPayloadResult,
  type PrepareOrganizadorWriteOptions,
} from '../utils/organizadorDocumentPayloadBuilder';

export {
  buildOrganizadorDocumentPayload,
  prepareOrganizadorDocumentWritePayload,
  type OrganizadorPublishPayloadResult,
  type PrepareOrganizadorWriteOptions,
};

export interface PublishOrganizadorOptions {
  skipLightPackSync?: boolean;
}

export async function syncTonaliteToOrganizadorFirestore(project: ToadaProject): Promise<boolean> {
  if (isProjectDrivenBySequenciador(project)) return false;
  const docId = project.toadaMeta?.id;
  const repId = project.toadaMeta?.repertoireId;
  if (!docId && !repId) return false;
  try {
    const dual = resolveProjectDualScale(project, 'fr');
    const fields = stripUndefinedFirestoreDeep({
      tonaliteDefaut: dual.troupeScaleLabel,
      tonaliteChanteeOrigine: dual.sungScaleLabel,
      transpositionSemitones: dual.transpositionSemitones,
      sungScaleRoot: dual.sungScaleRoot,
      sungScaleMode: dual.sungScaleMode,
      troupeScaleRoot: dual.troupeScaleRoot,
      scaleRoot: dual.troupeScaleRoot,
      scaleMode: dual.troupeScaleMode,
      dateMaj: new Date().toISOString(),
    });
    if (docId) {
      await updateDoc(doc(db, 'documents', docId), fields).catch((err) => {
        console.warn(`[organizadorToadaPublisher] Mise à jour secondaire tonalité /documents/${docId} échouée :`, err);
      });
    }
    if (repId) {
      const resolved = await resolveActiveTenantContext(project.toadaMeta?.groupId);
      const gId = String(resolved.groupId || '').trim().toLowerCase();
      if (gId) {
        await updateDoc(doc(db, 'associations', gId, 'repertoire', repId), fields).catch((err) => {
          console.warn(`[organizadorToadaPublisher] Mise à jour secondaire tonalité répertoire (${gId}/${repId}) échouée :`, err);
        });
      }
    }
    return true;
  } catch {
    return false;
  }
}

export async function publishToadaToOrganizador(
  project: ToadaProject,
  groupId?: string | null,
  options?: PublishOrganizadorOptions
): Promise<{ success: boolean; documentId: string; cantadorToadaId: string; bpm: number; scaleLabel: string }> {
  const rawExistingId = project.toadaMeta?.id?.trim() || '';
  const existingDocId = rawExistingId && !isLegacyDefaultToadaId(rawExistingId) ? rawExistingId : '';
  const existingSnap = existingDocId ? await getDoc(doc(db, 'documents', existingDocId)).catch(() => null) : null;
  const existingDocData = existingSnap?.exists() ? existingSnap.data() : null;
  const existingDocGroupId = typeof existingDocData?.groupId === 'string' ? existingDocData.groupId.trim() : '';

  const resolvedCtx = await resolveActiveTenantContext(groupId || project.toadaMeta?.groupId || existingDocGroupId);
  const effectiveGroupId = resolvedCtx.groupId || groupId || project.toadaMeta?.groupId || existingDocGroupId || '';
  if (!effectiveGroupId) {
    throw new Error('Aucun groupe actif identifié pour publier dans Organizador.');
  }

  const {
    payload,
    resolvedBpm,
    formattedScaleLabel,
    tonaliteChanteeOrigine,
    transpositionSemitones,
    targetGroupId,
  } = buildOrganizadorDocumentPayload(project, effectiveGroupId);

  if (existingDocId && (existingSnap === null || existingSnap.exists())) {
    const packId = resolveCanonicalToadaPackId(project, {
      id: existingDocId,
      cantadorToadaId: project.toadaMeta?.cantadorToadaId,
    });
    const presetId = isProjectDrivenBySequenciador(project) ? getSequenciadorMasterPresetId(project) : null;
    const masterSnap = presetId ? await fetchSequenciadorMasterSnapshot(presetId) : null;
    const updatePayload = prepareOrganizadorDocumentWritePayload(project, payload, {
      isExistingDoc: true,
      existingDocHasGroupId: existingSnap === null ? true : Boolean(existingDocGroupId),
      masterSnap,
      canonicalPackId: packId,
    });
    try {
      await updateDoc(doc(db, 'documents', existingDocId), stripUndefinedFirestoreDeep(updatePayload));
      if (!options?.skipLightPackSync) {
        await syncLightweightToadaPackToFirestore(
          { ...project, id: packId },
          existingDocId,
          existingDocGroupId || targetGroupId
        ).catch((err) => {
          console.warn(`[organizadorToadaPublisher] Synchronisation secondaire du pack léger (${packId}) échouée :`, err);
        });
      }
      return {
        success: true,
        documentId: existingDocId,
        cantadorToadaId: packId,
        bpm: Number(updatePayload.bpmDefaut ?? resolvedBpm),
        scaleLabel: String(updatePayload.tonaliteDefaut ?? formattedScaleLabel),
      };
    } catch (err: any) {
      if (err?.code !== 'not-found') throw err;
    }
  }

  const createPayload = prepareOrganizadorDocumentWritePayload(project, payload, {
    isExistingDoc: false,
    existingDocHasGroupId: false,
  });
  const newDocRef = await addDoc(collection(db, 'documents'), stripUndefinedFirestoreDeep(createPayload));
  const newPackId = resolveCanonicalToadaPackId(project, {
    id: newDocRef.id,
    cantadorToadaId: project.toadaMeta?.cantadorToadaId,
  });
  if (!options?.skipLightPackSync) {
    await syncLightweightToadaPackToFirestore({ ...project, id: newPackId }, newDocRef.id, targetGroupId).catch((err) => {
      console.warn(`[organizadorToadaPublisher] Synchronisation secondaire du pack léger après création (${newPackId}) échouée :`, err);
    });
  }
  const repId = project.toadaMeta?.repertoireId;
  if (repId) {
    try {
      await updateDoc(doc(db, 'associations', targetGroupId, 'repertoire', repId), stripUndefinedFirestoreDeep({
        cantadorToadaId: newPackId,
        toadaDocId: newDocRef.id,
        bpmDefaut: resolvedBpm,
        tonaliteDefaut: formattedScaleLabel,
        tonaliteChanteeOrigine,
        transpositionSemitones,
      }));
    } catch (err) {
      console.warn(`[organizadorToadaPublisher] Liaison secondaire au répertoire (${targetGroupId}/${repId}) échouée :`, err);
    }
  }
  return {
    success: true,
    documentId: newDocRef.id,
    cantadorToadaId: newPackId,
    bpm: resolvedBpm,
    scaleLabel: formattedScaleLabel,
  };
}

export const publishProjectToOrganizador = publishToadaToOrganizador;
