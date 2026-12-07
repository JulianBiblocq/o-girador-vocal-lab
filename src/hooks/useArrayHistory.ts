/**
 * useArrayHistory.ts — Historique Undo / Redo sur tableau (12 pas, coalescence glissante 450 ms) (< 60 lignes).
 */
import { useState, useCallback } from 'react';
import { MAX_HISTORY_STEPS, HISTORY_COALESCE_MS } from '../utils/projectHistoryEngine';

export interface ArrayHistoryState<T> {
  current: T[];
  past: T[][];
  future: T[][];
  lastMutationTime: number;
}

export function applyArrayMutation<T>(
  state: ArrayHistoryState<T>,
  next: T[],
  maxSteps = MAX_HISTORY_STEPS,
  now = Date.now()
): ArrayHistoryState<T> {
  if (next === state.current) return state;
  const cloneList = (arr: T[]) => arr.map((item) => (item && typeof item === 'object' ? { ...item } : item));
  const isCoalesced = now - state.lastMutationTime < HISTORY_COALESCE_MS && state.past.length > 0;
  const nextPast = isCoalesced ? state.past : [...state.past, cloneList(state.current)].slice(-maxSteps);
  return { current: next, past: nextPast, future: [], lastMutationTime: now };
}

export function useArrayHistory<T>(maxSteps = MAX_HISTORY_STEPS) {
  const [state, setState] = useState<ArrayHistoryState<T>>({ current: [], past: [], future: [], lastMutationTime: -Infinity });
  const setItems = useCallback((next: T[]) => setState((prev) => applyArrayMutation(prev, next, maxSteps)), [maxSteps]);
  const resetItems = useCallback((initial: T[]) => setState({ current: initial, past: [], future: [], lastMutationTime: -Infinity }), []);

  const undo = useCallback(() => {
    setState((prev) => {
      if (prev.past.length === 0) return prev;
      return { current: prev.past[prev.past.length - 1], past: prev.past.slice(0, -1), future: [prev.current, ...prev.future].slice(0, maxSteps), lastMutationTime: -Infinity };
    });
  }, [maxSteps]);

  const redo = useCallback(() => {
    setState((prev) => {
      if (prev.future.length === 0) return prev;
      return { current: prev.future[0], past: [...prev.past, prev.current].slice(-maxSteps), future: prev.future.slice(1), lastMutationTime: -Infinity };
    });
  }, [maxSteps]);

  return {
    items: state.current, setItems, resetItems, undo, redo,
    canUndo: state.past.length > 0, canRedo: state.future.length > 0,
    undoCount: state.past.length, redoCount: state.future.length,
  };
}
