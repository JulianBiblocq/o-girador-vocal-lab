/**
 * useGlobalUndoShortcuts.ts — Raccourcis clavier Studio Undo / Redo (Ctrl+Z, Ctrl+Y, Ctrl+Shift+Z) (< 65 lignes).
 * Préserve l'annulation native des champs texte, ignore ?mode=eleve et supporte la surcharge Slicer.
 */
import { useEffect } from 'react';
import { useToadaProject } from '../context/ToadaProjectContext';
import { isTextEditingElement } from './useGlobalTransportShortcuts';
import { useVocalTransportStore } from '../stores/useVocalTransportStore';

export interface UndoShortcutOverride {
  undo: () => void;
  redo: () => void;
}

const overrideStack: UndoShortcutOverride[] = [];

export function registerUndoShortcutOverride(override: UndoShortcutOverride): () => void {
  overrideStack.push(override);
  return () => {
    const idx = overrideStack.lastIndexOf(override);
    if (idx !== -1) overrideStack.splice(idx, 1);
  };
}

function isStudentModeActive(): boolean {
  if (useVocalTransportStore.getState().viewRoleMode === 'eleve') return true;
  return typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('mode') === 'eleve';
}

export function useGlobalUndoShortcuts(): void {
  const { undo, redo } = useToadaProject();

  useEffect(() => {
    const runUndo = () => (overrideStack[overrideStack.length - 1]?.undo ?? undo)();
    const runRedo = () => (overrideStack[overrideStack.length - 1]?.redo ?? redo)();
    const unregisterStore = useVocalTransportStore.getState().registerHandlers({ undo: runUndo, redo: runRedo });

    const handleKeyDown = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      if (isTextEditingElement(e.target as Element | null) || isTextEditingElement(document.activeElement)) return;
      if (isStudentModeActive() || useVocalTransportStore.getState().isRecording) return;

      const key = e.key.toLowerCase();
      if (!e.shiftKey && key === 'z') {
        e.preventDefault();
        e.stopPropagation();
        runUndo();
      } else if ((e.shiftKey && key === 'z') || (!e.shiftKey && key === 'y')) {
        e.preventDefault();
        e.stopPropagation();
        runRedo();
      }
    };

    window.addEventListener('keydown', handleKeyDown, { capture: true });
    return () => {
      unregisterStore();
      window.removeEventListener('keydown', handleKeyDown, { capture: true });
    };
  }, [undo, redo]);
}
