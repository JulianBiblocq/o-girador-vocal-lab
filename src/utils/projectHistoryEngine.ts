/**
 * projectHistoryEngine.ts
 * Automate pur d'historique Undo / Redo (12 pas), coalescence glissante (450 ms),
 * protection d'état initial de geste (pendingGestureSnapshot) et canal silencieux DSP (< 110 lignes).
 */
import type { SetStateAction } from 'react';
import type { ToadaProject } from '../types/toadaProject.types';
import { cloneProjectSnapshot } from './projectHistorySnapshot';

export const MAX_HISTORY_STEPS = 12;
export const HISTORY_COALESCE_MS = 450;

export interface ProjectHistoryState {
  current: ToadaProject;
  past: ToadaProject[];
  future: ToadaProject[];
  pendingGestureSnapshot: ToadaProject | null;
  lastMutationTime: number;
}

export interface HistoryMutationOptions {
  commit?: boolean;
  now?: number;
}

function resolveNextProject(current: ToadaProject, updater: SetStateAction<ToadaProject>): ToadaProject {
  return typeof updater === 'function' ? updater(current) : updater;
}

function pushCappedSnapshot(stack: ToadaProject[], snapshot: ToadaProject): ToadaProject[] {
  const next = [...stack, snapshot];
  return next.length > MAX_HISTORY_STEPS ? next.slice(next.length - MAX_HISTORY_STEPS) : next;
}

export function createProjectHistoryState(initial: ToadaProject): ProjectHistoryState {
  return {
    current: initial,
    past: [],
    future: [],
    pendingGestureSnapshot: null,
    lastMutationTime: -Infinity,
  };
}

export function applyHistoryMutation(
  state: ProjectHistoryState,
  updater: SetStateAction<ToadaProject>,
  options?: HistoryMutationOptions
): ProjectHistoryState {
  const commit = options?.commit !== false;
  const now = options?.now ?? Date.now();
  const next = resolveNextProject(state.current, updater);

  if (!commit) {
    if (next === state.current) return state;
    return {
      ...state,
      current: next,
      future: [],
      pendingGestureSnapshot: state.pendingGestureSnapshot ?? cloneProjectSnapshot(state.current),
    };
  }

  if (state.pendingGestureSnapshot !== null) {
    return {
      current: next,
      past: pushCappedSnapshot(state.past, state.pendingGestureSnapshot),
      future: [],
      pendingGestureSnapshot: null,
      lastMutationTime: now,
    };
  }

  if (next === state.current) return state;

  const isCoalesced = now - state.lastMutationTime < HISTORY_COALESCE_MS && state.past.length > 0;
  return {
    current: next,
    past: isCoalesced ? state.past : pushCappedSnapshot(state.past, cloneProjectSnapshot(state.current)),
    future: [],
    pendingGestureSnapshot: null,
    lastMutationTime: now,
  };
}

export function applySilentProjectUpdate(
  state: ProjectHistoryState,
  updater: SetStateAction<ToadaProject>
): ProjectHistoryState {
  const next = resolveNextProject(state.current, updater);
  return next === state.current ? state : { ...state, current: next };
}

export function commitPendingGestureSnapshot(
  state: ProjectHistoryState,
  now = Date.now()
): ProjectHistoryState {
  if (state.pendingGestureSnapshot === null) return state;
  return {
    current: state.current,
    past: pushCappedSnapshot(state.past, state.pendingGestureSnapshot),
    future: [],
    pendingGestureSnapshot: null,
    lastMutationTime: now,
  };
}

export function applyHistoryUndo(state: ProjectHistoryState): ProjectHistoryState {
  if (state.pendingGestureSnapshot !== null) {
    return {
      current: cloneProjectSnapshot(state.pendingGestureSnapshot),
      past: state.past,
      future: [cloneProjectSnapshot(state.current), ...state.future].slice(0, MAX_HISTORY_STEPS),
      pendingGestureSnapshot: null,
      lastMutationTime: -Infinity,
    };
  }
  if (state.past.length === 0) return state;
  const previous = state.past[state.past.length - 1];
  return {
    current: cloneProjectSnapshot(previous),
    past: state.past.slice(0, -1),
    future: [cloneProjectSnapshot(state.current), ...state.future].slice(0, MAX_HISTORY_STEPS),
    pendingGestureSnapshot: null,
    lastMutationTime: -Infinity,
  };
}

export function applyHistoryRedo(state: ProjectHistoryState): ProjectHistoryState {
  if (state.future.length === 0) return state;
  const restored = state.future[0];
  return {
    current: cloneProjectSnapshot(restored),
    past: pushCappedSnapshot(state.past, cloneProjectSnapshot(state.current)),
    future: state.future.slice(1),
    pendingGestureSnapshot: null,
    lastMutationTime: -Infinity,
  };
}
