/**
 * useProjectHistory.ts
 * Hook React d'historique global du projet Toada (12 pas) avec sécurité audio et micro (< 95 lignes).
 */
import { useState, useCallback, useRef, useEffect, type SetStateAction } from 'react';
import type { ToadaProject } from '../types/toadaProject.types';
import {
  MAX_HISTORY_STEPS,
  HISTORY_COALESCE_MS,
  createProjectHistoryState,
  applyHistoryMutation,
  applySilentProjectUpdate,
  commitPendingGestureSnapshot,
  applyHistoryUndo,
  applyHistoryRedo,
  type ProjectHistoryState,
  type HistoryMutationOptions,
} from '../utils/projectHistoryEngine';
import { stopAllActiveAudioEngines } from '../audio/sharedAudioContext';
import { sanitizeProjectStepsInvariants } from '../utils/vocalStepInvariants';
import { useVocalTransportStore } from '../stores/useVocalTransportStore';

export { MAX_HISTORY_STEPS, HISTORY_COALESCE_MS, type HistoryMutationOptions };

export function useProjectHistory(initialFactory: () => ToadaProject) {
  const [history, setHistory] = useState<ProjectHistoryState>(() => createProjectHistoryState(initialFactory()));
  const stateRef = useRef(history);
  useEffect(() => {
    stateRef.current = history;
  }, [history]);

  const setProjectWithHistory = useCallback(
    (updater: SetStateAction<ToadaProject>, options?: HistoryMutationOptions) => {
      setHistory((prev) => applyHistoryMutation(prev, updater, options));
    },
    []
  );

  const setProjectSilent = useCallback((updater: SetStateAction<ToadaProject>) => {
    setHistory((prev) => applySilentProjectUpdate(prev, updater));
  }, []);

  const resetHistory = useCallback((nextProject?: ToadaProject) => {
    setHistory((prev) =>
      createProjectHistoryState(nextProject ? sanitizeProjectStepsInvariants(nextProject) : prev.current)
    );
  }, []);

  const loadProjectWithHistory = useCallback((nextProject: ToadaProject) => {
    stopAllActiveAudioEngines();
    const sanitized = sanitizeProjectStepsInvariants(nextProject);
    const validActiveId = sanitized.patterns.some((p) => p.id === sanitized.activePatternId)
      ? sanitized.activePatternId
      : (sanitized.patterns[0]?.id ?? '');
    const normalized: ToadaProject =
      validActiveId === sanitized.activePatternId ? sanitized : { ...sanitized, activePatternId: validActiveId };
    setHistory((prev) =>
      normalized.id !== prev.current.id
        ? createProjectHistoryState(normalized)
        : applyHistoryMutation(prev, normalized, { commit: true })
    );
  }, []);

  const undo = useCallback(() => {
    if (useVocalTransportStore.getState().isRecording) return;
    if (stateRef.current.past.length === 0 && stateRef.current.pendingGestureSnapshot === null) return;
    stopAllActiveAudioEngines();
    setHistory(applyHistoryUndo);
  }, []);

  const redo = useCallback(() => {
    if (useVocalTransportStore.getState().isRecording) return;
    if (stateRef.current.future.length === 0) return;
    stopAllActiveAudioEngines();
    setHistory(applyHistoryRedo);
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onPointerEnd = () => {
      if (stateRef.current.pendingGestureSnapshot === null) return;
      queueMicrotask(() => {
        setHistory((prev) => commitPendingGestureSnapshot(prev));
      });
    };
    window.addEventListener('pointerup', onPointerEnd);
    window.addEventListener('pointercancel', onPointerEnd);
    return () => {
      window.removeEventListener('pointerup', onPointerEnd);
      window.removeEventListener('pointercancel', onPointerEnd);
    };
  }, []);

  const undoCount = Math.min(
    MAX_HISTORY_STEPS,
    history.past.length + (history.pendingGestureSnapshot ? 1 : 0)
  );
  const redoCount = history.future.length;

  return {
    project: history.current,
    setProjectWithHistory,
    setProjectSilent,
    loadProjectWithHistory,
    resetHistory,
    undo,
    redo,
    canUndo: undoCount > 0,
    canRedo: redoCount > 0,
    undoCount,
    redoCount,
  };
}
