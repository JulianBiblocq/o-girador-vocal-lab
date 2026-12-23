/**
 * sequenciadorDeepLinkPreloader.ts
 * Orchestrateur async du pré-chargement SSO à l'arrivée depuis Sequenciador (`?presetId=...`).
 */
import type { Dispatch, SetStateAction } from 'react';
import { doc, getDoc } from 'firebase/firestore';
import { db } from '../firebase/config';
import type { ToadaProject } from '../types/toadaProject.types';
import { parseToadaDocument } from '../utils/toadaSheetParser';
import { generateToadaFromSheet } from '../utils/toadaConductorGenerator';
import { resolveActiveTenantContext } from './activeTenantResolver';
import { isAuthorizedCloudBackingDoc } from './cloudCabineBackingsFetcher';
import { loadCloudBackingTrackToActive } from './cloudBackingAudioLoader';
import { scheduleSilentCloudMasterReconcile } from './cloudMasterSyncService';
import { fetchOrganizadorToadaById, fetchToadaPackById } from './firebaseClient';
import {
  applySequenciadorPresetLinkToProject,
  cleanDeepLinkStr,
  resolveUnsavedPresetToast,
  selectPreferredPresetAudioSource,
  type PreferredPresetAudioSource,
} from './sequenciadorDeepLinkHelpers';

export {
  applySequenciadorPresetLinkToProject,
  resolveUnsavedPresetToast,
  selectPreferredPresetAudioSource,
  type PreferredPresetAudioSource,
};

export interface PreloadSequenciadorDeepLinkParams {
  presetId: string;
  groupId: string | null;
  toadaId: string | null;
  songId: string | null;
  currentProject: ToadaProject;
  locale: 'fr' | 'br';
  loadProject: (project: ToadaProject) => void;
  setProjectSilent: Dispatch<SetStateAction<ToadaProject>>;
}

function emitToast(type: 'success' | 'info' | 'error' | 'warning', message: string): void {
  window.dispatchEvent(new CustomEvent('app-toast', { detail: { type, message } }));
}

function unauthorizedMessage(locale: 'fr' | 'br'): string {
  return locale === 'br'
    ? 'Acesso negado ou música do Sequenciador não encontrada para o seu grupo.'
    : 'Accès refusé ou morceau Sequenciador introuvable pour votre groupe.';
}

export async function preloadSequenciadorDeepLink(
  params: PreloadSequenciadorDeepLinkParams
): Promise<boolean> {
  const { presetId, groupId, toadaId, songId, currentProject, locale, loadProject, setProjectSilent } = params;
  const tenant = await resolveActiveTenantContext(groupId);
  const snap = await getDoc(doc(db, 'presets', presetId));

  if (!snap.exists()) {
    emitToast('warning', unauthorizedMessage(locale));
    return false;
  }

  const rawPreset = (snap.data() || {}) as Record<string, any>;
  if (!isAuthorizedCloudBackingDoc(rawPreset, tenant.groupId, tenant.uid)) {
    emitToast('warning', unauthorizedMessage(locale));
    return false;
  }

  const linkedToadaId = toadaId || cleanDeepLinkStr(rawPreset.toadaPackId);
  const linkedDocId = songId || cleanDeepLinkStr(rawPreset.toadaDocId);
  let baseProject: ToadaProject = currentProject;

  if (linkedToadaId) {
    const pack = await fetchToadaPackById(linkedToadaId).catch(() => null);
    if (pack) baseProject = pack;
  } else if (linkedDocId) {
    const toadaDoc = await fetchOrganizadorToadaById(linkedDocId, tenant.groupId).catch(() => null);
    if (toadaDoc) {
      baseProject = generateToadaFromSheet(currentProject, parseToadaDocument(toadaDoc, 'puxador'));
    }
  }

  const nextProject = applySequenciadorPresetLinkToProject(
    baseProject,
    snap.id,
    rawPreset,
    tenant.groupId || groupId
  );
  loadProject(nextProject);
  scheduleSilentCloudMasterReconcile(nextProject, setProjectSilent);

  const audioSource = selectPreferredPresetAudioSource(rawPreset);
  const displayName = cleanDeepLinkStr(rawPreset.name) || nextProject.title;
  if (audioSource && (audioSource.audioUrl || audioSource.storagePath)) {
    try {
      await loadCloudBackingTrackToActive({
        projectId: nextProject.id,
        sourceKind: 'cloud_preset',
        cloudSourceId: snap.id,
        fileName: displayName,
        storagePath: audioSource.storagePath,
        audioUrl: audioSource.audioUrl,
        referenceBpm: nextProject.bpm,
        isLoop: false,
        selectedStem: audioSource.selectedStem,
        hasBothStems: audioSource.hasBothStems,
        baqueAudioUrl: audioSource.baqueAudioUrl,
        fullMixAudioUrl: audioSource.fullMixAudioUrl,
        baqueStoragePath: audioSource.baqueStoragePath,
        timeSignature: cleanDeepLinkStr(rawPreset.timeSignature) || nextProject.timeSignature,
      });
      const stemLabel =
        audioSource.selectedStem === 'baque'
          ? (locale === 'br' ? 'Apenas percussão' : 'Percussions seules')
          : (locale === 'br' ? 'Mix guia' : 'Mix témoin');
      emitToast(
        'success',
        locale === 'br'
          ? `Música « ${displayName} » vinculada ao Sequenciador com acompanhamento Cloud (${stemLabel}).`
          : `Morceau « ${displayName} » relié à Sequenciador avec accompagnement Cloud (${stemLabel}).`
      );
      return true;
    } catch (err) {
      console.warn('[sequenciadorDeepLinkPreloader] Échec pré-chargement audio Cloud :', err);
    }
  }

  emitToast(
    'success',
    locale === 'br'
      ? `Música « ${displayName} » vinculada ao Sequenciador (${nextProject.bpm} BPM).`
      : `Morceau « ${displayName} » relié à Sequenciador (${nextProject.bpm} BPM).`
  );
  return true;
}
