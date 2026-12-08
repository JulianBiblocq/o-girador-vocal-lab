/**
 * useScaleTuningControls.ts
 * Contrôleur UI du bandeau Tonalité & Accordage Studio (`vocalTuningCents`, validation,
 * bascule Chromatique libre et ré-analyse asynchrone du chant) (<= 120 L utiles).
 */
import { useState, useCallback } from 'react';
import type { ToadaProject } from '../../types/toadaProject.types';
import type { ScaleType } from '../../audio/scaleQuantizer';
import {
  autoDetectAndApplyACappellaScaleToProject,
  applyDetectedScaleToProject,
} from '../../audio/projectScaleAnalyzer';
import { sanitizeVocalTuningCents } from '../../utils/projectExtractionOptions';
import { applyDualScaleToProject } from '../../utils/scaleTranspositionHelper';

export interface UseScaleTuningControlsParams {
  project: ToadaProject;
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
  const vocalTuningCents = sanitizeVocalTuningCents(project.vocalTuningCents);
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

  const handleConfirmScale = useCallback(() => {
    loadProject({ ...project, pendingScaleConfirmation: false });
    setManualOpen(false);
    setDismissedSuggestion(null);
  }, [project, loadProject]);

  const handleSelectScaleAndTuning = useCallback(
    (nextTonic: string, nextMode: ScaleType, nextCents?: number) => {
      const effCents = nextCents !== undefined ? sanitizeVocalTuningCents(nextCents) : vocalTuningCents;
      const nextProj = applyDualScaleToProject(
        project,
        nextTonic,
        nextMode,
        transpositionSemitones,
        undefined,
        language,
        {
          vocalTuningCents: effCents,
          scaleLockEnabled: nextMode !== 'chromatic',
          pendingScaleConfirmation: false,
        }
      );
      loadProject(nextProj);
    },
    [project, loadProject, transpositionSemitones, language, vocalTuningCents]
  );

  const handleChangeVocalTuningCents = useCallback(
    (rawCents: number) => {
      const nextCents = sanitizeVocalTuningCents(rawCents);
      if (nextCents === vocalTuningCents) return;
      const activeMode: ScaleType = scaleLockEnabled
        ? scaleType
        : ((project.sungScaleMode as ScaleType) && project.sungScaleMode !== 'chromatic'
          ? (project.sungScaleMode as ScaleType)
          : 'natural_minor');
      const nextProj = applyDetectedScaleToProject(project, tonic, activeMode, undefined, language, {
        vocalTuningCents: nextCents,
        scaleLockEnabled,
      });
      loadProject(nextProj);
    },
    [project, loadProject, tonic, scaleType, scaleLockEnabled, vocalTuningCents, language]
  );

  const handleToggleChromaticFree = useCallback(() => {
    const nextLock = !scaleLockEnabled;
    const memorizedMode: ScaleType =
      (project.sungScaleMode as ScaleType) && project.sungScaleMode !== 'chromatic'
        ? (project.sungScaleMode as ScaleType)
        : (scaleType !== 'chromatic' ? scaleType : 'natural_minor');
    const nextProj = applyDetectedScaleToProject(project, tonic, memorizedMode, undefined, language, {
      vocalTuningCents,
      scaleLockEnabled: nextLock,
      pendingScaleConfirmation: false,
    });
    loadProject(nextProj);
  }, [project, loadProject, tonic, scaleType, scaleLockEnabled, vocalTuningCents, language]);

  const handleAutoDetectScale = useCallback(() => {
    loadProject(autoDetectAndApplyACappellaScaleToProject(project, language));
    setManualOpen(true);
    setDismissedSuggestion(null);
  }, [project, loadProject, language]);

  return {
    bannerOpen,
    setBannerOpen,
    scaleLockEnabled,
    vocalTuningCents,
    pendingConfirmation,
    handleConfirmScale,
    handleSelectScaleAndTuning,
    handleChangeVocalTuningCents,
    handleToggleChromaticFree,
    handleAutoDetectScale,
  };
}
