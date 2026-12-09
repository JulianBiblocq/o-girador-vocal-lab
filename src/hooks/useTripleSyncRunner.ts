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
import { fetchSamambaiaSavedMorceaux, integrateToadaIntoSamambaiaMorceau } from '../services/samambaiaMorceauIntegrator';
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

  const syncOrganizador = useCallback(async (baseProj: ToadaProject): Promise<ToadaProject> => {
    setRunState((prev) => ({ ...prev, organizador: 'running' }));
    try {
      const readyProj = prepareAnchoredProject(baseProj);
      const res = await publishToadaToOrganizador(readyProj, readyProj.toadaMeta?.groupId || groupId || undefined);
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
      setRunState((prev) => ({ ...prev, organizador: 'error' }));
      window.dispatchEvent(new CustomEvent('app-toast', { detail: { type: 'error', message: t('publishOrganizadorErrorToast', { err: err?.message || 'err' }) } }));
      throw err;
    }
  }, [groupId, loadProject, prepareAnchoredProject, t]);

  const publishVocalPack = useCallback(async (baseProj: ToadaProject): Promise<ToadaProject> => {
    setRunState((prev) => ({ ...prev, vocalPack: 'running' }));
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
      setRunState((prev) => ({ ...prev, vocalPack: 'error' }));
      window.dispatchEvent(new CustomEvent('app-toast', { detail: { type: 'error', message: err?.message || 'Pack error' } }));
      throw err;
    }
  }, [loadProject, prepareAnchoredProject, t]);

  const syncAllThreeTargets = useCallback(async () => {
    if (isRunningAll) return;
    setIsRunningAll(true);
    setRunState(INITIAL_RUN_STATE);
    setProgressMsg('');
    let working = prepareAnchoredProject(project);
    let doneCount = 0;

    try {
      const initialStatus = computeTripleSyncStatus(working, language);
      if (initialStatus.organizador.canSync) {
        working = await syncOrganizador(working);
        doneCount++;
      }

      const seqId = initialStatus.sequenciador.linkedPresetId;
      if (seqId) {
        setRunState((prev) => ({ ...prev, vocalPack: 'running', sequenciador: 'running' }));
        const list = await fetchSamambaiaSavedMorceaux(working.toadaMeta?.groupId || groupId);
        const linked = list.find((m) => m.id === seqId) || null;
        if (linked) {
          const hasPlaced = hasExistingCustomVocalPlacement(linked.parsedPreset?.tracks || []);
          const res = await integrateToadaIntoSamambaiaMorceau(
            working,
            { targetMorceau: linked, ...(!linked.isEmptyShell ? { placementMode: hasPlaced ? 'preserve_existing' : 'bank_only' } : {}) },
            setProgressMsg
          );
          working = { ...res.updatedProject, vocalPackSyncedAt: Date.now() };
          loadProject(working);
          await Promise.all([saveProjectToIndexedDB(working), saveToadaToLibrary(working)]);
          setRunState((prev) => ({ ...prev, vocalPack: 'done', sequenciador: 'done' }));
          doneCount += 2;
        } else {
          if (initialStatus.vocalPack.canPublish) {
            working = await publishVocalPack(working);
            doneCount++;
          }
          setRunState((prev) => ({ ...prev, sequenciador: 'awaiting_modal' }));
          setIsSeqModalOpen(true);
          window.dispatchEvent(new CustomEvent('app-toast', { detail: { type: 'info', message: t('tripleSyncAwaitingSeqModalToast') } }));
          return;
        }
      } else {
        if (initialStatus.vocalPack.canPublish) {
          working = await publishVocalPack(working);
          doneCount++;
        }
        setRunState((prev) => ({ ...prev, sequenciador: 'awaiting_modal' }));
        setIsSeqModalOpen(true);
        window.dispatchEvent(new CustomEvent('app-toast', { detail: { type: 'info', message: t('tripleSyncAwaitingSeqModalToast') } }));
        return;
      }

      window.dispatchEvent(new CustomEvent('app-toast', {
        detail: { type: 'success', message: t('tripleSyncMasterDoneToast', { done: doneCount }) },
      }));
    } catch {
      // Les toasts d'erreur ciblés ont déjà été émis par chaque étape.
    } finally {
      setIsRunningAll(false);
      setProgressMsg('');
    }
  }, [groupId, isRunningAll, language, loadProject, prepareAnchoredProject, project, publishVocalPack, syncOrganizador, t]);

  return {
    runState,
    isRunningAll,
    progressMsg,
    isSeqModalOpen,
    setIsSeqModalOpen,
    syncOrganizador: () => void syncOrganizador(project).catch(() => {}),
    publishVocalPack: () => void publishVocalPack(project).catch(() => {}),
    syncAllThreeTargets,
  };
}
