/**
 * ToadaProjectContext.tsx
 * Contexte global du projet Toada : patterns, variantes, conducteur et historique Undo/Redo 12 pas (< 130 lignes).
 */
import React, { createContext, useContext, useState, useCallback, useMemo, useEffect } from 'react';
import {
  type VocalPatternItem, type VocalRole, type VocalAudioVariant,
  DEFAULT_TOADA_BPM, createDefaultToadaProject, createDefaultVocalPattern, createDefaultVariant,
} from '../types/toadaProject.types';
import type { ToadaProjectContextValue, PatternUpdateOptions } from '../types/toadaProjectContext.types';
import { propagateSourceUpdatesToLinkedPatterns, unlinkPattern } from '../utils/patternMirrorHelper';
import { swapProjectRoles, duplicatePatternAsVariation } from '../utils/projectRoleOps';
import { appendNewPatternToProject, mirrorPatternInProject, injectPatternInProject, removePatternFromProject, findPreviousConductorPattern } from '../utils/projectPatternOps';
import { applySetActiveVariantKey, applyUpdateVariant, applyEnsureVariantExists } from '../utils/variantContextOps';
import { usePatternSelection } from '../hooks/usePatternSelection';
import { useSlotActions } from '../hooks/useSlotActions';
import { useProjectBatchActions } from '../hooks/useProjectBatchActions';
import { useProjectAutoSave } from '../hooks/useProjectAutoSave';
import { useProjectHistory } from '../hooks/useProjectHistory';
import { useVocalSyllableAnchorsBackfill } from '../hooks/useVocalSyllableAnchorsBackfill';
import { useTroupeDiapasonAutoInit } from '../hooks/useTroupeDiapason';

const ToadaContext = createContext<ToadaProjectContextValue | null>(null);
const FALLBACK_PATTERN = createDefaultVocalPattern('puxador', 'Puxador 1', 2, DEFAULT_TOADA_BPM, 'C4');
const FALLBACK_VARIANT = createDefaultVariant(1.0, 0);

export const ToadaProjectProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const {
    project, setProjectWithHistory, setProjectSilent, loadProjectWithHistory,
    resetHistory, undo, redo, canUndo, canRedo, undoCount, redoCount,
  } = useProjectHistory(createDefaultToadaProject);
  const [cueMode, setCueMode] = useState<string>('auto_previous');

  useProjectAutoSave(project, resetHistory, setProjectSilent);
  useVocalSyllableAnchorsBackfill(project, setProjectSilent);
  useTroupeDiapasonAutoInit(project, setProjectSilent);
  const patternIds = useMemo(() => project.patterns.map((p) => p.id), [project.patterns]);
  const { applyScope, setApplyScope, selectedPatternIds, toggleSelectPattern, selectAllPatterns, clearSelectedPatterns } = usePatternSelection(patternIds);

  const activePattern = useMemo(() => project.patterns.find((p) => p.id === project.activePatternId) ?? project.patterns[0] ?? FALLBACK_PATTERN, [project.patterns, project.activePatternId]);
  const activeVariant = useMemo(() => activePattern.variants?.[activePattern.activeVariantKey] ?? Object.values(activePattern.variants || {})[0] ?? FALLBACK_VARIANT, [activePattern]);

  useEffect(() => {
    if (project.patterns.length > 0 && !project.patterns.some((p) => p.id === project.activePatternId)) {
      setProjectSilent((prev) => ({ ...prev, activePatternId: prev.patterns[0]?.id ?? prev.activePatternId }));
    }
  }, [project.patterns, project.activePatternId, setProjectSilent]);

  const setActivePatternId = useCallback((id: string) => {
    setProjectSilent((prev) => (prev.activePatternId === id ? prev : { ...prev, activePatternId: id }));
  }, [setProjectSilent]);

  const setActiveVariantKey = useCallback((patternId: string, variantKey: string) => setProjectWithHistory((prev) => applySetActiveVariantKey(prev, patternId, variantKey)), [setProjectWithHistory]);
  const updateVariant = useCallback((patternId: string, variantKey: string, partial: Partial<VocalAudioVariant>) => setProjectWithHistory((prev) => applyUpdateVariant(prev, patternId, variantKey, partial)), [setProjectWithHistory]);
  const updatePatternAndVariant = useCallback((patternId: string, variantKey: string, patternPartial: Partial<VocalPatternItem>, variantPartial: Partial<VocalAudioVariant>) => {
    setProjectWithHistory((prev) => {
      const withVar = applyUpdateVariant(prev, patternId, variantKey, variantPartial);
      return { ...withVar, patterns: propagateSourceUpdatesToLinkedPatterns(withVar.patterns.map((p) => (p.id === patternId ? { ...p, ...patternPartial } : p)), patternId) };
    });
  }, [setProjectWithHistory]);

  const ensureVariantExists = useCallback((patternId: string, speedRatio: number, pitchShiftSemitones: number): string => {
    let key = '';
    setProjectWithHistory((prev) => {
      const res = applyEnsureVariantExists(prev, patternId, speedRatio, pitchShiftSemitones);
      key = res.variantKey;
      return res.updatedProject;
    });
    return key;
  }, [setProjectWithHistory]);

  const addPattern = useCallback((role: VocalRole, name?: string): string => {
    const newPat = createDefaultVocalPattern(role, name || '', 2, DEFAULT_TOADA_BPM, 'C4');
    setProjectWithHistory((prev) => appendNewPatternToProject(prev, newPat, role, name));
    return newPat.id;
  }, [setProjectWithHistory]);

  const updatePattern = useCallback((id: string, partial: Partial<VocalPatternItem>, options?: PatternUpdateOptions) => {
    const applyPatch = (prev: typeof project) => ({
      ...prev,
      patterns: propagateSourceUpdatesToLinkedPatterns(prev.patterns.map((p) => (p.id === id ? { ...p, ...partial } : p)), id),
    });
    if (options?.silent) setProjectSilent(applyPatch);
    else setProjectWithHistory(applyPatch, { commit: options?.commit });
  }, [setProjectSilent, setProjectWithHistory]);

  const mirrorPatternToRole = useCallback((sourcePatternId: string, targetRole: VocalRole): string => {
    let createdId = '';
    setProjectWithHistory((prev) => {
      const res = mirrorPatternInProject(prev, sourcePatternId, targetRole);
      createdId = res.newId;
      return res.updatedProject;
    });
    return createdId;
  }, [setProjectWithHistory]);

  const injectPatternIntoTarget = useCallback((sourceId: string, targetId: string) => setProjectWithHistory((prev) => injectPatternInProject(prev, sourceId, targetId)), [setProjectWithHistory]);
  const handleUnlink = useCallback((patternId: string) => setProjectWithHistory((prev) => ({ ...prev, patterns: prev.patterns.map((p) => (p.id === patternId ? unlinkPattern(p) : p)) })), [setProjectWithHistory]);
  const removePattern = useCallback((id: string) => setProjectWithHistory((prev) => removePatternFromProject(prev, id)), [setProjectWithHistory]);
  const { addSlot, insertSlotAt, removeSlot, updateSlot, reorderSlots } = useSlotActions(setProjectWithHistory);
  const batchActions = useProjectBatchActions(setProjectWithHistory, applyScope, selectedPatternIds);
  const swapAllRoles = useCallback(() => setProjectWithHistory((prev) => swapProjectRoles(prev)), [setProjectWithHistory]);
  const duplicateVariation = useCallback((patternId: string): string => {
    let createdId = '';
    setProjectWithHistory((prev) => {
      const res = duplicatePatternAsVariation(prev, patternId);
      createdId = res.newId;
      return res.updatedProject;
    });
    return createdId;
  }, [setProjectWithHistory]);
  const getPreviousConductorPattern = useCallback(() => findPreviousConductorPattern(project), [project]);

  const value = useMemo(() => ({
    project, activePattern, activeVariant, cueMode, undo, redo, canUndo, canRedo, undoCount, redoCount, resetHistory,
    setActivePatternId, setActiveVariantKey, updateVariant, updatePatternAndVariant, ensureVariantExists,
    addPattern, updatePattern, removePattern, mirrorPatternToRole, injectPatternIntoTarget, unlinkPattern: handleUnlink,
    loadProject: loadProjectWithHistory, setProjectSilent, addSlot, insertSlotAt, removeSlot, updateSlot, reorderSlots, setCueMode,
    getPreviousConductorPattern, swapAllRoles, duplicateVariation, applyScope, setApplyScope, selectedPatternIds,
    toggleSelectPattern, selectAllPatterns, clearSelectedPatterns, ...batchActions,
  }), [project, activePattern, activeVariant, cueMode, undo, redo, canUndo, canRedo, undoCount, redoCount, resetHistory, setActivePatternId, setActiveVariantKey, updateVariant, updatePatternAndVariant, ensureVariantExists, addPattern, updatePattern, removePattern, mirrorPatternToRole, injectPatternIntoTarget, handleUnlink, loadProjectWithHistory, setProjectSilent, addSlot, insertSlotAt, removeSlot, updateSlot, reorderSlots, getPreviousConductorPattern, swapAllRoles, duplicateVariation, applyScope, setApplyScope, selectedPatternIds, toggleSelectPattern, selectAllPatterns, clearSelectedPatterns, batchActions]);

  return <ToadaContext.Provider value={value}>{children}</ToadaContext.Provider>;
};

export function useToadaProject(): ToadaProjectContextValue {
  const ctx = useContext(ToadaContext);
  if (!ctx) throw new Error('useToadaProject must be used within a ToadaProjectProvider');
  return ctx;
}
