/**
 * useTripleSyncRunner.ts
 * Orchestrateur des 3 synchronisations de Cantador (Organizador, Banque Vocale Cloud, Sequenciador)
 * pour le panneau « Bilan Triple Sync » du Livret 1 (< 125 L utiles).
 */
import { useCallback, useState } from 'react';
import type { ToadaProject } from '../types/toadaProject.types';
import { useLanguage } from '../i18n/LanguageContext';
import { publishToadaToOrganizador } from '../services/organizadorToadaPublisher';
import { publishToadaToSequencer } from '../services/cloudToadaPublisher';
import { fetchGroupSavedPieces, integrateToadaIntoGroupPiece } from '../services/organizadorPieceIntegrator';
import { hasExistingCustomVocalPlacement } from '../utils/sequenciadorVocalPlacementHelper';
import { computeTripleSyncStatus } from '../utils/tripleSyncStatusHelper';
import { ensureProjectVocalSyllableAnchors } from '../utils/vocalSyllableAnchorsBackfill';
import { saveProjectToIndexedDB } from '../utils/projectAutoSave';
import { saveToadaToLibrary } from '../utils/toadaLibraryStorage';

export type SyncStepStatus = 'idle' | 'running' | 'done' | 'error' | 'awaiting_modal';

export interface TripleSyncRunState {
  organizador: SyncStepStatus;
  vocalPack: SyncStepStatus;
  sequenciador: SyncStepStatus;
}

export interface TripleSyncStepErrors {
  organizador?: string;
  vocalPack?: string;
  sequenciador?: string;
}

const INITIAL_RUN_STATE: TripleSyncRunState = {
  organizador: 'idle',
  vocalPack: 'idle',
  sequenciador: 'idle',
};

export function useTripleSyncRunner(params: {
  project: ToadaProject;
  groupId: string | null;
  loadProject: (next: ToadaProject) => void;
}) {
  const { project, groupId, loadProject } = params;
  const { t, language } = useLanguage();
  const [runState, setRunState] = useState<TripleSyncRunState>(INITIAL_RUN_STATE);
  const [stepErrors, setStepErrors] = useState<TripleSyncStepErrors>({});
  const [isRunningAll, setIsRunningAll] = useState(false);
  const [progressMsg, setProgressMsg] = useState('');
  const [isSeqModalOpen, setIsSeqModalOpen] = useState(false);

  const prepareAnchoredProject = useCallback((baseProj: ToadaProject): ToadaProject => {
    const { project: anchored, backfilledCount } = ensureProjectVocalSyllableAnchors(baseProj);
    if (backfilledCount > 0) {
      loadProject(anchored);
    }
    return anchored;
  }, [loadProject]);

  const syncOrganizador = useCallback(async (
    baseProj: ToadaProject,
    options?: { skipLightPackSync?: boolean }
  ): Promise<ToadaProject> => {
    setRunState((prev) => ({ ...prev, organizador: 'running' }));
    setStepErrors((prev) => ({ ...prev, organizador: undefined }));
    try {
      const readyProj = prepareAnchoredProject(baseProj);
      const res = await publishToadaToOrganizador(
        readyProj,
        readyProj.toadaMeta?.groupId || groupId || undefined,
        options
      );
      const nextProj: ToadaProject = {
        ...readyProj,
        id: res.cantadorToadaId,
        organizadorSyncedAt: Date.now(),
        toadaMeta: {
          ...(readyProj.toadaMeta || {}),
          id: res.documentId,
          cantadorToadaId: res.cantadorToadaId,
          cantadorValidated: true,
          bpmDefaut: res.bpm,
          tonaliteDefaut: res.scaleLabel,
        },
      };
      loadProject(nextProj);
      setRunState((prev) => ({ ...prev, organizador: 'done' }));
      return nextProj;
    } catch (err: any) {
      const errText = err?.message || 'err';
      setRunState((prev) => ({ ...prev, organizador: 'error' }));
      setStepErrors((prev) => ({ ...prev, organizador: errText }));
      window.dispatchEvent(new CustomEvent('app-toast', { detail: { type: 'error', message: t('publishOrganizadorErrorToast', { err: errText }) } }));
      throw err;
    }
  }, [groupId, loadProject, prepareAnchoredProject, t]);

  const publishVocalPack = useCallback(async (baseProj: ToadaProject): Promise<ToadaProject> => {
    setRunState((prev) => ({ ...prev, vocalPack: 'running' }));
    setStepErrors((prev) => ({ ...prev, vocalPack: undefined }));
    try {
      const readyProj = prepareAnchoredProject(baseProj);
      const res = await publishToadaToSequencer(readyProj, setProgressMsg);
      const urlByPatId = new Map<string, string>();
      for (const pat of res.publishedPack?.patterns || []) {
        if (pat?.id && pat?.audioUrl) urlByPatId.set(pat.id, pat.audioUrl);
      }
      const nextProj: ToadaProject = {
        ...readyProj,
        id: res.toadaId,
        vocalPackSyncedAt: Date.now(),
        toadaMeta: { ...(readyProj.toadaMeta || {}), cantadorToadaId: res.toadaId },
        patterns: readyProj.patterns.map((p) => (urlByPatId.has(p.id) ? { ...p, audioUrl: urlByPatId.get(p.id) } : p)),
      };
      loadProject(nextProj);
      await Promise.all([saveProjectToIndexedDB(nextProj), saveToadaToLibrary(nextProj)]);
      setRunState((prev) => ({ ...prev, vocalPack: 'done' }));
      window.dispatchEvent(new CustomEvent('app-toast', {
        detail: { type: 'success', message: t('tripleSyncPackSuccessToast', { count: res.exportedPatternsCount, wavs: res.uploadedWavsCount }) },
      }));
      return nextProj;
    } catch (err: any) {
      const errText = err?.message || 'Pack error';
      setRunState((prev) => ({ ...prev, vocalPack: 'error' }));
      setStepErrors((prev) => ({ ...prev, vocalPack: errText }));
      window.dispatchEvent(new CustomEvent('app-toast', { detail: { type: 'error', message: errText } }));
      throw err;
    }
  }, [loadProject, prepareAnchoredProject, t]);

  const syncAllThreeTargets = useCallback(async () => {
    if (isRunningAll) return;
    setIsRunningAll(true);
    setRunState(INITIAL_RUN_STATE);
    setStepErrors({});
    setProgressMsg('');
    let working = prepareAnchoredProject(project);
    let doneCount = 0;
    let orgFailed = false;
    let packRunning = false;
    let seqRunning = false;

    try {
      const initialStatus = computeTripleSyncStatus(working, language);
      const seqId = initialStatus.sequenciador.linkedPresetId;
      const willRunFullPack = Boolean(seqId || initialStatus.vocalPack.canPublish);

      if (initialStatus.organizador.canSync) {
        try {
          working = await syncOrganizador(working, { skipLightPackSync: willRunFullPack });
          doneCount++;
        } catch {
          orgFailed = true;
        }
      }

      let integratedLinkedMorceau = false;
      if (seqId) {
        packRunning = true;
        seqRunning = true;
        setRunState((prev) => ({ ...prev, vocalPack: 'running', sequenciador: 'running' }));
        const list = await fetchGroupSavedPieces(working.toadaMeta?.groupId || groupId);
        const linked = list.find((m) => m.id === seqId) || null;
        if (linked) {
          const hasPlaced = hasExistingCustomVocalPlacement(linked.parsedPreset?.tracks || []);
          const res = await integrateToadaIntoGroupPiece(
            working,
            { targetMorceau: linked, ...(!linked.isEmptyShell ? { placementMode: hasPlaced ? 'preserve_existing' : 'bank_only' } : {}) },
            setProgressMsg
          );
          const now = Date.now();
          working = { ...res.updatedProject, vocalPackSyncedAt: now, sequenciadorSyncedAt: now };
          loadProject(working);
          await Promise.all([saveProjectToIndexedDB(working), saveToadaToLibrary(working)]);
          packRunning = false;
          seqRunning = false;
          setRunState((prev) => ({ ...prev, vocalPack: 'done', sequenciador: 'done' }));
          doneCount += 2;
          integratedLinkedMorceau = true;
        } else {
          packRunning = false;
          seqRunning = false;
        }
      }

      if (!integratedLinkedMorceau) {
        if (initialStatus.vocalPack.canPublish) {
          working = await publishVocalPack(working);
          doneCount++;
        }
        setRunState((prev) => ({ ...prev, sequenciador: 'awaiting_modal' }));
        setIsSeqModalOpen(true);
        window.dispatchEvent(new CustomEvent('app-toast', { detail: { type: 'info', message: t('tripleSyncAwaitingSeqModalToast') } }));
        return;
      }

      if (!orgFailed && doneCount > 0) {
        window.dispatchEvent(new CustomEvent('app-toast', {
          detail: { type: 'success', message: t('tripleSyncMasterDoneToast', { done: doneCount }) },
        }));
      }
    } catch (err: any) {
      const errText = err?.message || 'Sync error';
      setRunState((prev) => ({
        ...prev,
        ...(seqRunning ? { sequenciador: 'error' } : {}),
        ...(packRunning ? { vocalPack: 'error' } : {}),
      }));
      setStepErrors((prev) => ({
        ...prev,
        ...(seqRunning ? { sequenciador: errText } : {}),
        ...(packRunning ? { vocalPack: errText } : {}),
      }));
    } finally {
      setIsRunningAll(false);
      setProgressMsg('');
    }
  }, [groupId, isRunningAll, language, loadProject, prepareAnchoredProject, project, publishVocalPack, syncOrganizador, t]);

  return {
    runState,
    stepErrors,
    isRunningAll,
    progressMsg,
    isSeqModalOpen,
    setIsSeqModalOpen,
    syncOrganizador: () => void syncOrganizador(project).catch((err) => {
      console.warn('[useTripleSyncRunner] Échec de synchronisation Organizador :', err);
    }),
    publishVocalPack: () => void publishVocalPack(project).catch((err) => {
      console.warn('[useTripleSyncRunner] Échec de publication de la banque vocale Cloud :', err);
    }),
    syncAllThreeTargets,
  };
}
