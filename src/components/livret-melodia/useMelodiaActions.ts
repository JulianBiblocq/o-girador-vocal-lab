/**
 * useMelodiaActions.ts
 * Actions mélodiques 100 % asynchrones via Web Worker DSP (`[ Cadrer ]`, `[ Analyser tout ]`, `[ Ré-extraire ]`)
 * avec réutilisation de la courbe analytique pure et zéro calcul lourd sur le thread UI (< 180 lignes).
 */
import { useCallback } from 'react';
import type { PitchCurvePoint, VocalPackExport, VocalStepData, MelodyneRegion } from '../../types/vocalPack.types';
import type { ToadaProject, VocalPatternItem } from '../../types/toadaProject.types';
import type { PatternUpdateOptions } from '../../types/toadaProjectContext.types';
import { buildAllowedPitchClasses, type ScaleType } from '../../audio/scaleQuantizer';
import { shiftPitchCurveBySemitones } from '../../audio/melodynePitchCorrector';
import { buildUpdatedVocalPackExport } from '../../audio/livretResetHelper';
import { resolveFreshTimeAnchors } from '../../utils/timeAnchorParser';
import { getDefaultBeatResolutions } from '../../utils/alignmentMath';
import { resolveProjectExtractionOptions, buildPatternAnalysisFingerprint } from '../../utils/projectExtractionOptions';
import { resolvePatternRecordedBpm } from '../../utils/patternAudioGeometry';
import { buildMelodiaReanalyzeItem } from './melodiaActionBuilders';
import { simplifyStepsToMainMelody } from '../../audio/melodicSimplifier';
import { countUncertainVocalSteps } from '../../utils/vocalStepInvariants';
import { extractMelodicDataInWorker, reanalyzeSyllablesInWorker, isVocalDspCancelled } from '../../workers/vocalDspWorkerClient';
import { extractVocalSyllableAnchorsFromSteps } from '../../utils/vocalLearning/vocalSyllableAnchors';
import { eraseBrick } from './pianoRollInteractions';
import { weldAdjacentBricks } from './pianoRollBrickInteractions';

interface UseMelodiaActionsParams {
  project?: ToadaProject; loadProject?: (p: ToadaProject) => void;
  rawPCM: Float32Array; sampleRate: number; totalDurationSec: number;
  activePattern: VocalPatternItem; initialPack: VocalPackExport; beatsPerMeasure: number;
  measuresCount: number; hasAnac: boolean; t1OffsetSec: number; smoothingLevel: number;
  tonic: string; scaleType: ScaleType; customPitchClasses?: number[] | null; vocalTuningCents?: number;
  rawPitchCurve: PitchCurvePoint[]; allSteps: VocalStepData[];
  selectedRegion: MelodyneRegion | null; selectedRegionId: string | null; selectedStepIdx: number | null;
  clearAllRegions: () => void; deleteSelected: () => void;
  updatePattern: (id: string, partial: Partial<VocalPatternItem>, options?: PatternUpdateOptions) => void;
  handleUpdateSteps: (newSteps: VocalStepData[], commit?: boolean) => void;
  t: (k: any, params?: any) => string; rawTxtCode?: string;
}

export function useMelodiaActions(p: UseMelodiaActionsParams) {
  const handleSnapToGreenLine = useCallback((ton = p.tonic, sc: ScaleType = p.scaleType, cust: number[] | null = p.customPitchClasses ?? null) => {
    const allowed = sc !== 'chromatic' || (cust && cust.length < 12) ? Array.from(buildAllowedPitchClasses(ton, sc, cust)) : null;
    const grammarVersion = p.activePattern.grammarVersion ?? p.project?.grammarVersion ?? 2;
    const freshAnchors = resolveFreshTimeAnchors(
      p.activePattern.rawLineCode, p.activePattern.timeAnchors, p.beatsPerMeasure, !p.hasAnac, p.activePattern.assignedLyricsText, p.rawTxtCode, grammarVersion
    );
    const { item, fingerprint, effectiveTuningCents } = buildMelodiaReanalyzeItem({
      project: p.project, pattern: p.activePattern, steps: p.allSteps, pitchCurve: p.rawPitchCurve,
      cleanPcm: p.rawPCM, sampleRate: p.sampleRate, beatsPerMeasure: p.beatsPerMeasure,
      tonic: ton, scaleType: sc, allowedPitchClasses: allowed, vocalTuningCents: p.vocalTuningCents,
      timeAnchors: freshAnchors, fallbackDurationSec: p.totalDurationSec,
    });

    reanalyzeSyllablesInWorker([item], { dedupeKey: `melodia_snap_${p.activePattern.id}` }).then((res) => {
      const out = res.items[0];
      if (!out) return;
      p.handleUpdateSteps(out.steps, true);
      const resPerBeat = p.initialPack.metadata.beatResolutions?.[0] || 4;
      const anacLen = p.hasAnac ? p.beatsPerMeasure * resPerBeat : 0;
      const anchors = extractVocalSyllableAnchorsFromSteps({
        anacrusisSteps: p.hasAnac ? out.steps.slice(0, anacLen) : [],
        mainSteps: p.hasAnac ? out.steps.slice(anacLen) : out.steps,
        hasAnacrusis: p.hasAnac, bpm: resolvePatternRecordedBpm(p.activePattern, p.project?.bpm ?? 88),
        beatsPerMeasure: p.beatsPerMeasure, t1OffsetSec: p.t1OffsetSec,
      });
      p.updatePattern(p.activePattern.id, {
        rawPitchCurve: out.pitchCurve,
        pitchCurve: shiftPitchCurveBySemitones(out.pitchCurve, effectiveTuningCents / 100),
        grooveOffsetSec: out.grooveOffsetSec, alphaRubato: out.alphaRubato,
        ...(anchors.length > 0 ? { vocalSyllableAnchors: anchors } : {}),
        analysisFingerprint: fingerprint, hasCanonicalAlignment: true,
      }, { silent: true });
    }).catch((err) => { if (!isVocalDspCancelled(err)) console.warn('[useMelodiaActions] Snap error:', err); });
  }, [p]);

  const handleAnalyzeFullSongMelody = useCallback(() => {
    if (!p.project || !p.loadProject) { handleSnapToGreenLine(); return; }
    const proj = p.project, loadProj = p.loadProject;
    const allowed = p.scaleType !== 'chromatic' || (p.customPitchClasses && p.customPitchClasses.length < 12)
      ? Array.from(buildAllowedPitchClasses(p.tonic, p.scaleType, p.customPitchClasses ?? null))
      : null;
    const fpById = new Map<string, string>();
    const batchItems = proj.patterns.flatMap((pat) => {
      const recObj = pat.recordingResult ?? pat.variants?.[pat.activeVariantKey]?.recordingResult;
      const combinedSteps = pat.id === p.activePattern.id ? p.allSteps : [...(pat.anacrusisSteps || []), ...(pat.mainSteps || [])];
      if (combinedSteps.length === 0) return [];
      const cleanPcm = pat.rawAudioSamples ?? new Float32Array(0);
      const hasAnyPcm = Boolean(cleanPcm.length > 0 || recObj?.pcm?.length);
      const curve = pat.rawPitchCurve?.length ? pat.rawPitchCurve : (pat.pitchCurve || []);
      if (!hasAnyPcm && curve.length === 0) return [];
      const built = buildMelodiaReanalyzeItem({
        project: proj, pattern: pat, steps: combinedSteps, pitchCurve: curve,
        cleanPcm, sampleRate: recObj?.sampleRate ?? p.sampleRate, beatsPerMeasure: p.beatsPerMeasure,
        tonic: p.tonic, scaleType: p.scaleType, allowedPitchClasses: allowed,
      });
      fpById.set(pat.id, built.fingerprint);
      return [built.item];
    });
    if (batchItems.length === 0) return;

    reanalyzeSyllablesInWorker(batchItems, { dedupeKey: `melodia_full_song_${proj.id}` }).then((res) => {
      const byId = new Map(res.items.map((it) => [it.id, it]));
      let totalDoubts = 0;
      const updatedPatterns = proj.patterns.map((pat) => {
        const hit = byId.get(pat.id);
        if (!hit) return pat;
        const resPerBeat = pat.pack?.metadata.beatResolutions?.[0] || 4, hasAnac = pat.hasAnacrusis !== false, anacLen = hasAnac ? p.beatsPerMeasure * resPerBeat : 0;
        totalDoubts += countUncertainVocalSteps(hit.steps);
        const anacSteps = hasAnac ? hit.steps.slice(0, anacLen) : [], mainSteps = (hasAnac ? hit.steps.slice(anacLen) : hit.steps).map((s, idx) => ({ ...s, stepIndex: idx }));
        const patCents = resolveProjectExtractionOptions(proj, pat).vocalTuningCents;
        const tunedCurve = shiftPitchCurveBySemitones(hit.pitchCurve, patCents / 100);
        const updatedPack = pat.pack ? buildUpdatedVocalPackExport(pat.pack, hit.steps, hasAnac, p.beatsPerMeasure, tunedCurve) : pat.pack;
        const anchors = extractVocalSyllableAnchorsFromSteps({
          anacrusisSteps: anacSteps, mainSteps, hasAnacrusis: hasAnac,
          bpm: resolvePatternRecordedBpm(pat, proj.bpm), beatsPerMeasure: p.beatsPerMeasure, t1OffsetSec: pat.t1OffsetSec,
        });
        return {
          ...pat, rawPitchCurve: hit.pitchCurve, pitchCurve: tunedCurve, anacrusisSteps: anacSteps, mainSteps,
          pack: updatedPack, grooveOffsetSec: hit.grooveOffsetSec, alphaRubato: hit.alphaRubato,
          ...(anchors.length > 0 ? { vocalSyllableAnchors: anchors } : {}),
          analysisFingerprint: fpById.get(pat.id) ?? pat.analysisFingerprint, hasCanonicalAlignment: true, isMidiInitialized: true,
        };
      });
      loadProj({ ...proj, patterns: updatedPatterns });
      window.dispatchEvent(new CustomEvent('app-toast', { detail: { type: 'success', message: p.t('melodiaFullSongAnalyzedToast', { phrases: byId.size, doubts: totalDoubts }) } }));
    }).catch((err) => { if (!isVocalDspCancelled(err)) console.warn('[useMelodiaActions] Batch error:', err); });
  }, [p, handleSnapToGreenLine]);

  const handleReset = useCallback(() => {
    p.clearAllRegions();
    const recObj = p.activePattern.recordingResult ?? p.activePattern.variants?.[p.activePattern.activeVariantKey]?.recordingResult;
    const hasRecPcm = Boolean(recObj?.pcm?.length);
    const sourcePcm = hasRecPcm ? recObj!.pcm : p.rawPCM;
    if (!sourcePcm || sourcePcm.length === 0) return;

    const physicalBpm = resolvePatternRecordedBpm(p.activePattern, p.project?.bpm ?? 88);
    const timeSignature = p.initialPack.metadata.timeSignature || (p.beatsPerMeasure === 3 ? '3/4' : '4/4');
    const beatResolutions = p.initialPack.metadata.beatResolutions || getDefaultBeatResolutions(timeSignature);
    const sr = hasRecPcm ? (recObj?.sampleRate || p.sampleRate) : p.sampleRate;
    const grammarVersion = p.activePattern.grammarVersion ?? p.project?.grammarVersion ?? 2;
    const freshAnchors = resolveFreshTimeAnchors(
      p.activePattern.rawLineCode, p.activePattern.timeAnchors, p.beatsPerMeasure, !p.hasAnac, p.activePattern.assignedLyricsText, p.rawTxtCode, grammarVersion
    );
    const opts = resolveProjectExtractionOptions(p.project, p.activePattern);
    const allowed = p.scaleType !== 'chromatic' || (p.customPitchClasses && p.customPitchClasses.length < 12)
      ? Array.from(buildAllowedPitchClasses(p.tonic, p.scaleType, p.customPitchClasses ?? null))
      : null;
    const t1 = hasRecPcm ? (p.activePattern.t1OffsetSec ?? recObj?.t1OffsetSec ?? p.t1OffsetSec) : p.t1OffsetSec;

    extractMelodicDataInWorker({
      rawPCM: sourcePcm, sampleRate: sr, bpm: physicalBpm, timeSignature, measuresCount: p.measuresCount, beatsPerMeasure: p.beatsPerMeasure,
      beatResolutions, hasAnacrusis: p.hasAnac, trimStartSec: hasRecPcm ? (p.activePattern.trimStartSec ?? 0) : 0,
      trimEndSec: hasRecPcm ? p.activePattern.trimEndSec : p.totalDurationSec, t1OffsetSec: t1,
      referencePitch: p.activePattern.referencePitch || p.initialPack.metadata.referencePitch || 'C4',
      referencePitchHz: opts.referencePitchHz, tonic: p.tonic, scaleType: p.scaleType, allowedPitchClasses: allowed,
      vocalTuningCents: p.vocalTuningCents ?? opts.vocalTuningCents,
      tessitura: p.activePattern.tessitura, vocalBounds: opts.vocalBounds, assignedLyricsText: p.activePattern.assignedLyricsText,
      timeAnchors: freshAnchors, lowCutEnabled: p.activePattern.lowCutEnabled !== false,
      enableTonePolish: p.activePattern.enableTonePolish !== false, referenceMidiNotes: p.activePattern.referenceMidiNotes,
      isAlreadyProcessedCleanPcm: !hasRecPcm, patternId: p.activePattern.id,
    }, { dedupeKey: `melodia_reset_${p.activePattern.id}` }).then((res) => {
      const fp = buildPatternAnalysisFingerprint({
        pcmLength: sourcePcm.length, t1OffsetSec: t1 ?? res.canonicalT1Sec,
        trimStartSec: hasRecPcm ? p.activePattern.trimStartSec : 0, trimEndSec: hasRecPcm ? p.activePattern.trimEndSec : p.totalDurationSec,
        vocalBounds: opts.vocalBounds, referencePitchHz: opts.referencePitchHz,
      });
      const resetCents = p.vocalTuningCents ?? opts.vocalTuningCents;
      const packWithPhysicalBpm = { ...res.pack, metadata: { ...res.pack.metadata, bpm: physicalBpm } };
      p.updatePattern(p.activePattern.id, {
        recordedBpm: physicalBpm,
        pack: packWithPhysicalBpm, rawAudioSamples: res.cleanPCM, rawPitchCurve: res.pitchCurve,
        pitchCurve: shiftPitchCurveBySemitones(res.pitchCurve, resetCents / 100),
        anacrusisSteps: res.anacrusisSteps, mainSteps: res.mainSteps, timeAnchors: freshAnchors,
        ...(res.vocalSyllableAnchors.length > 0 ? { vocalSyllableAnchors: res.vocalSyllableAnchors } : {}),
        initialAutoSnapshot: res.initialAutoSnapshot,
        correctedAudioSamples: null, melodyneRegions: [], grooveOffsetSec: res.grooveOffsetSec, alphaRubato: res.alphaRubato,
        analysisFingerprint: fp, hasCanonicalAlignment: true, isMidiInitialized: true, midiLocked: false,
      });
      window.dispatchEvent(new CustomEvent('app-toast', { detail: { message: p.t('reExtractSuccessToast'), type: 'success' } }));
    }).catch((err) => { if (!isVocalDspCancelled(err)) console.warn('[useMelodiaActions] Reset error:', err); });
  }, [p]);

  const handleDeleteSelected = useCallback(() => {
    if (p.selectedRegionId) p.deleteSelected();
    else if (p.selectedStepIdx !== null) p.handleUpdateSteps(eraseBrick(p.allSteps, p.selectedStepIdx), true);
  }, [p]);

  const handleSimplifyMelody = useCallback(() => p.handleUpdateSteps(simplifyStepsToMainMelody(p.allSteps, p.activePattern.timeAnchors, p.initialPack.metadata.beatResolutions?.[0] || 4, p.beatsPerMeasure, p.hasAnac), true), [p]);
  const handleWeldSelected = useCallback(() => { const idx = p.selectedStepIdx ?? p.allSteps.findIndex((s) => s.active && s.note !== '───'); if (idx !== null && idx >= 0) p.handleUpdateSteps(weldAdjacentBricks(p.allSteps, idx, 12), true); }, [p]);
  return { handleSnapToGreenLine, handleAnalyzeFullSongMelody, handleReset, handleDeleteSelected, handleSimplifyMelody, handleWeldSelected };
}
