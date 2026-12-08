/**
 * useProjectBatchActions.ts
 * Actions groupées (BPM, mesures, anacrouse, diapason, signature, tessiture, repli notes, mode export)
 * extraites de ToadaProjectContext (< 55 lignes).
 */
import { useCallback, type Dispatch, type SetStateAction } from 'react';
import type { ToadaProject, SequenciadorExportMode, PatternStepStatus } from '../types/toadaProject.types';
import type { TimeSignatureString } from '../types/vocalPack.types';
import {
  type MetricApplyScope,
  batchUpdateProjectBpm,
  batchUpdateProjectMeasures,
  batchUpdateProjectAnacrusis,
  batchUpdateProjectPitch,
  batchUpdateProjectTimeSignature,
  batchUpdateProjectTessitura,
  applyTogglePatternFoldNotes,
  applySetAllPatternsFoldNotes,
  applySetSequenciadorExportMode,
} from '../utils/projectBatchOps';
import { applyUpdatePatternStepStatus } from '../utils/projectProgressTracker';

export function useProjectBatchActions(
  setProjectWithHistory: Dispatch<SetStateAction<ToadaProject>>,
  applyScope: MetricApplyScope,
  selectedPatternIds: string[]
) {
  const updateScopedBpm = useCallback(
    (
      bpm: number,
      scopeOverride?: MetricApplyScope,
      options?: { preserveProjectMasterBpm?: boolean }
    ) =>
      setProjectWithHistory((prev) =>
        batchUpdateProjectBpm(prev, scopeOverride ?? applyScope, selectedPatternIds, bpm, options)
      ),
    [setProjectWithHistory, applyScope, selectedPatternIds]
  );
  const updateScopedMeasuresCount = useCallback((count: 1 | 2 | 3 | 4) => setProjectWithHistory((prev) => batchUpdateProjectMeasures(prev, applyScope, selectedPatternIds, count)), [setProjectWithHistory, applyScope, selectedPatternIds]);
  const updateScopedHasAnacrusis = useCallback((has: boolean) => setProjectWithHistory((prev) => batchUpdateProjectAnacrusis(prev, applyScope, selectedPatternIds, has)), [setProjectWithHistory, applyScope, selectedPatternIds]);
  const updateScopedReferencePitch = useCallback((p: string) => setProjectWithHistory((prev) => batchUpdateProjectPitch(prev, applyScope, selectedPatternIds, p)), [setProjectWithHistory, applyScope, selectedPatternIds]);
  const updateScopedTimeSignature = useCallback((s: TimeSignatureString) => setProjectWithHistory((prev) => batchUpdateProjectTimeSignature(prev, applyScope, selectedPatternIds, s)), [setProjectWithHistory, applyScope, selectedPatternIds]);
  const updateScopedTessitura = useCallback((t: import('../types/tessitura.types').TessituraRange) => setProjectWithHistory((prev) => batchUpdateProjectTessitura(prev, applyScope, selectedPatternIds, t)), [setProjectWithHistory, applyScope, selectedPatternIds]);
  const updateHarmonyConfig = useCallback((cfg: import('../types/harmony.types').HarmonyConfig) => setProjectWithHistory((prev) => ({ ...prev, harmonyConfig: cfg })), [setProjectWithHistory]);
  const updateToadaMeta = useCallback((meta: Partial<import('../types/toadaDocument.types').ToadaDocument>) => setProjectWithHistory((prev) => ({ ...prev, toadaMeta: { ...(prev.toadaMeta || {}), ...meta } })), [setProjectWithHistory]);
  const togglePatternFoldNotes = useCallback((patternId: string, folded?: boolean) => setProjectWithHistory((prev) => applyTogglePatternFoldNotes(prev, patternId, folded)), [setProjectWithHistory]);
  const setAllPatternsFoldNotes = useCallback((folded: boolean) => setProjectWithHistory((prev) => applySetAllPatternsFoldNotes(prev, folded)), [setProjectWithHistory]);
  const setSequenciadorExportMode = useCallback((mode: SequenciadorExportMode) => setProjectWithHistory((prev) => applySetSequenciadorExportMode(prev, mode)), [setProjectWithHistory]);
  const updatePatternStepStatus = useCallback((patternId: string, partial: Partial<PatternStepStatus>) => setProjectWithHistory((prev) => applyUpdatePatternStepStatus(prev, patternId, partial)), [setProjectWithHistory]);

  return {
    updateScopedBpm, updateScopedMeasuresCount, updateScopedHasAnacrusis, updateScopedReferencePitch,
    updateScopedTimeSignature, updateScopedTessitura, updateHarmonyConfig, updateToadaMeta,
    togglePatternFoldNotes, setAllPatternsFoldNotes, setSequenciadorExportMode, updatePatternStepStatus,
  };
}
