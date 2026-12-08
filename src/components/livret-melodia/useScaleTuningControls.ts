/**
 * useScaleTuningControls.ts
 * Contrôleur UI du bandeau Tonalité & Accordage Studio (`vocalTuningCents`, validation,
 * bascule Chromatique libre et ré-analyse asynchrone du chant) (<= 120 L utiles).
 */
import { useState, useCallback } from 'react';
import type { ToadaProject, VocalPatternItem, VoiceTuningRenderMode } from '../../types/toadaProject.types';
import type { ScaleType } from '../../audio/scaleQuantizer';
import {
  autoDetectAndApplyACappellaScaleToProject,
  applyDetectedScaleToProject,
} from '../../audio/projectScaleAnalyzer';
import {
  resolveVoiceTuningRenderMode,
  sanitizeVocalTuningCents,
} from '../../utils/projectExtractionOptions';
import { hasActiveMelodyneRenderWork } from '../../utils/melodyneRenderSignature';
import { applyDualScaleToProject } from '../../utils/scaleTranspositionHelper';

export interface UseScaleTuningControlsParams {
  project: ToadaProject;
  activePattern?: VocalPatternItem;
  loadProject: (p: ToadaProject) => void;
  tonic: string;
  scaleType: ScaleType;
  transpositionSemitones: number;
  language: 'fr' | 'br';
}

export function useScaleTuningControls(params: UseScaleTuningControlsParams) {
  const { project, loadProject, tonic, scaleType, transpositionSemitones, language } = params;
  const pendingConfirmation = Boolean(project.pendingScaleConfirmation);
  const scaleLockEnabled = project.scaleLockEnabled !== false && scaleType !== 'chromatic';
  const globalVocalTuningCents = sanitizeVocalTuningCents(project.vocalTuningCents);
  const voiceTuningRenderMode = resolveVoiceTuningRenderMode(project);
  const hasAnyNonZeroTuning = globalVocalTuningCents !== 0;
  const [manualOpen, setManualOpen] = useState<boolean>(false);
  const [dismissedSuggestion, setDismissedSuggestion] = useState<unknown>(null);
  const pendingToken = project.pendingScaleSuggestion ?? 'pending';
  const activePending = pendingConfirmation && dismissedSuggestion !== pendingToken;
  const bannerOpen = activePending || manualOpen;
  const setBannerOpen = useCallback(
    (next: boolean | ((prev: boolean) => boolean)) => {
      const target = typeof next === 'function' ? next(bannerOpen) : next;
      setManualOpen(target);
      if (!target && pendingConfirmation) setDismissedSuggestion(pendingToken);
      else if (target) setDismissedSuggestion(null);
    },
    [bannerOpen, pendingConfirmation, pendingToken]
  );

  const resolveActiveMode = useCallback((): ScaleType => {
    if (scaleLockEnabled) return scaleType;
    return (project.sungScaleMode as ScaleType) && project.sungScaleMode !== 'chromatic'
      ? (project.sungScaleMode as ScaleType)
      : 'natural_minor';
  }, [scaleLockEnabled, scaleType, project.sungScaleMode]);

  const handleConfirmScale = useCallback(() => {
    loadProject({ ...project, pendingScaleConfirmation: false });
    setManualOpen(false);
    setDismissedSuggestion(null);
  }, [project, loadProject]);

  const handleSelectScaleAndTuning = useCallback(
    (nextTonic: string, nextMode: ScaleType, nextCents?: number) => {
      const effCents = nextCents !== undefined ? sanitizeVocalTuningCents(nextCents) : globalVocalTuningCents;
      const scaleChanged = nextTonic !== tonic || (nextMode !== 'chromatic' && nextMode !== scaleType);
      const nextProj = applyDualScaleToProject(
        project,
        nextTonic,
        nextMode,
        transpositionSemitones,
        undefined,
        language,
        {
          vocalTuningCents: effCents,
          phraseTuningMode: scaleChanged ? 'recompute' : 'preserve',
          scaleLockEnabled: nextMode !== 'chromatic',
          pendingScaleConfirmation: false,
        }
      );
      loadProject(nextProj);
    },
    [project, loadProject, tonic, scaleType, transpositionSemitones, language, globalVocalTuningCents]
  );

  const handleAdjustVocalTuningDelta = useCallback(
    (deltaCents: number) => {
      const delta = Math.round(deltaCents);
      if (!delta) return;
      const nextProj = applyDetectedScaleToProject(project, tonic, resolveActiveMode(), undefined, language, {
        tuningDeltaCents: delta,
        phraseTuningMode: 'shift_delta',
        scaleLockEnabled,
      });
      loadProject(nextProj);
    },
    [project, loadProject, tonic, resolveActiveMode, scaleLockEnabled, language]
  );

  const handleResetVocalTuningRaw = useCallback(() => {
    if (!hasAnyNonZeroTuning) return;
    const nextProj = applyDetectedScaleToProject(project, tonic, resolveActiveMode(), undefined, language, {
      vocalTuningCents: 0,
      phraseTuningMode: 'reset_zero',
      scaleLockEnabled,
    });
    loadProject(nextProj);
  }, [project, loadProject, tonic, resolveActiveMode, scaleLockEnabled, hasAnyNonZeroTuning, language]);

  const handleChangeVocalTuningCents = useCallback(
    (rawCents: number) => {
      const target = sanitizeVocalTuningCents(rawCents);
      if (target === 0 && rawCents === 0) {
        handleResetVocalTuningRaw();
        return;
      }
      handleAdjustVocalTuningDelta(target - globalVocalTuningCents);
    },
    [globalVocalTuningCents, handleAdjustVocalTuningDelta, handleResetVocalTuningRaw]
  );

  const handleChangeVoiceTuningRenderMode = useCallback(
    (nextMode: VoiceTuningRenderMode) => {
      if (nextMode === voiceTuningRenderMode) return;
      const nextPatterns = project.patterns.map((pat) => {
        const allSteps = [...(pat.anacrusisSteps || []), ...(pat.mainSteps || [])];
        const regions = pat.melodyneRegions ?? [];
        const keepCorrected =
          nextMode === 'natural_synth_match' &&
          hasActiveMelodyneRenderWork(globalVocalTuningCents, regions, allSteps, nextMode, 0);
        return {
          ...pat,
          correctedAudioSamples: keepCorrected ? pat.correctedAudioSamples : null,
        };
      });
      loadProject({
        ...project,
        voiceTuningRenderMode: nextMode,
        patterns: nextPatterns,
      });
    },
    [project, loadProject, voiceTuningRenderMode, globalVocalTuningCents]
  );

  const handleToggleChromaticFree = useCallback(() => {
    const nextLock = !scaleLockEnabled;
    const memorizedMode: ScaleType =
      (project.sungScaleMode as ScaleType) && project.sungScaleMode !== 'chromatic'
        ? (project.sungScaleMode as ScaleType)
        : (scaleType !== 'chromatic' ? scaleType : 'natural_minor');
    const nextProj = applyDetectedScaleToProject(project, tonic, memorizedMode, undefined, language, {
      vocalTuningCents: globalVocalTuningCents,
      phraseTuningMode: 'preserve',
      scaleLockEnabled: nextLock,
      pendingScaleConfirmation: false,
    });
    loadProject(nextProj);
  }, [project, loadProject, tonic, scaleType, scaleLockEnabled, globalVocalTuningCents, language]);

  const handleAutoDetectScale = useCallback(() => {
    loadProject(autoDetectAndApplyACappellaScaleToProject(project, language));
    setManualOpen(true);
    setDismissedSuggestion(null);
  }, [project, loadProject, language]);

  return {
    bannerOpen,
    setBannerOpen,
    scaleLockEnabled,
    vocalTuningCents: globalVocalTuningCents,
    globalVocalTuningCents,
    voiceTuningRenderMode,
    hasAnyNonZeroTuning,
    pendingConfirmation,
    handleConfirmScale,
    handleSelectScaleAndTuning,
    handleAdjustVocalTuningDelta,
    handleResetVocalTuningRaw,
    handleChangeVocalTuningCents,
    handleChangeVoiceTuningRenderMode,
    handleToggleChromaticFree,
    handleAutoDetectScale,
  };
}
