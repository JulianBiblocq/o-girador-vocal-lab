/**
 * useVocalSyllableAnchorsBackfill.ts
 * Hook silencieux, non bloquant et idempotent qui complète les ancres P-Center manquantes
 * à l'ouverture d'un projet existant sans bloquer le rendu ni polluer l'historique Undo (< 55 L utiles).
 */
import { useEffect, useRef, type Dispatch, type SetStateAction } from 'react';
import type { ToadaProject } from '../types/toadaProject.types';
import {
  ensureProjectVocalSyllableAnchors,
  hasPendingVocalSyllableAnchorsBackfill,
} from '../utils/vocalSyllableAnchorsBackfill';

function buildBackfillAttemptSignature(project: ToadaProject): string {
  const parts = (project.patterns || []).map((p) => {
    const variantPcmLen = Object.values(p.variants || {}).reduce(
      (sum, v) => sum + (v?.recordingResult?.pcm?.length || 0),
      0
    );
    const pcmLen =
      p.correctedAudioSamples?.length ||
      p.rawAudioSamples?.length ||
      p.recordingResult?.pcm?.length ||
      variantPcmLen;
    const activeCount =
      (p.anacrusisSteps || []).filter((s) => s.active && !s.isTie).length +
      (p.mainSteps || []).filter((s) => s.active && !s.isTie).length;
    return `${p.id}:${pcmLen}:${activeCount}:${p.vocalSyllableAnchors?.length ?? 0}`;
  });
  return `${project.id}|${project.bpm}|${project.timeSignature}|${parts.join(',')}`;
}

export function useVocalSyllableAnchorsBackfill(
  project: ToadaProject,
  setProjectSilent: Dispatch<SetStateAction<ToadaProject>>
): void {
  const attemptedSigRef = useRef<string>('');

  useEffect(() => {
    if (!hasPendingVocalSyllableAnchorsBackfill(project)) {
      return;
    }
    const sig = buildBackfillAttemptSignature(project);
    if (attemptedSigRef.current === sig) {
      return;
    }
    attemptedSigRef.current = sig;

    let cancelled = false;
    const runBackfill = () => {
      if (cancelled) return;
      setProjectSilent((prev) => {
        const { project: next, backfilledCount } = ensureProjectVocalSyllableAnchors(prev);
        return backfilledCount > 0 ? next : prev;
      });
    };

    const win = typeof window !== 'undefined' ? (window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    }) : null;

    if (win?.requestIdleCallback) {
      const idleId = win.requestIdleCallback(runBackfill, { timeout: 250 });
      return () => {
        cancelled = true;
        win.cancelIdleCallback?.(idleId);
      };
    }

    const timerId = setTimeout(runBackfill, 0);
    return () => {
      cancelled = true;
      clearTimeout(timerId);
    };
  }, [project, setProjectSilent]);
}
