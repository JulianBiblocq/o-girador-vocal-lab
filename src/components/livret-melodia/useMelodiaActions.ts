/**
 * useMelodiaActions.ts
 * Actions mélodiques non-bloquantes via Web Worker DSP avec recalage `±420 ms` sur `firstActiveStepSec` (< 138 lignes).
 */
import { useCallback } from 'react';
import type { PitchCurvePoint, VocalPackExport, VocalStepData, MelodyneRegion } from '../../types/vocalPack.types';
import type { ToadaProject } from '../../types/toadaProject.types';
import { buildAllowedPitchClasses, type ScaleType } from '../../audio/scaleQuantizer';
import { applyOctaveShiftToMelodia, alignPitchCurveOctaveToBricks } from '../../audio/pitchOctaveGuider';
import { resetLivret1MelodicData, buildUpdatedVocalPackExport } from '../../audio/livretResetHelper';
import { rebuildCanonicalCleanAudio } from '../../audio/melodicExtractionHelper';
import { resolveCanonicalGridOrigin, lockVocalGridPhase } from '../../audio/vocalGridPhaseLocker';
import { resolvePhaseLockedMelodiaPcm } from '../../audio/melodiaPhaseSnapHelper';
import { resolveFreshTimeAnchors } from '../../utils/timeAnchorParser';
import { simplifyStepsToMainMelody } from '../../audio/melodicSimplifier';
import { reanalyzeSyllablesInWorker, isVocalDspCancelled } from '../../workers/vocalDspWorkerClient';
import { eraseBrick } from './pianoRollInteractions';
import { weldAdjacentBricks } from './pianoRollBrickInteractions';

interface UseMelodiaActionsParams {
  project?: ToadaProject; loadProject?: (p: ToadaProject) => void;
  rawPCM: Float32Array; sampleRate: number; totalDurationSec: number;
  activePattern: any; initialPack: VocalPackExport; beatsPerMeasure: number;
  measuresCount: number; hasAnac: boolean; t1OffsetSec: number; smoothingLevel: number;
  tonic: string; scaleType: ScaleType; customPitchClasses?: number[] | null;
  rawPitchCurve: PitchCurvePoint[]; allSteps: VocalStepData[];
  selectedRegion: MelodyneRegion | null; selectedRegionId: string | null; selectedStepIdx: number | null;
  regions: MelodyneRegion[]; clearAllRegions: () => void; deleteSelected: () => void;
  commitCurrentSnapshot: (partial?: any) => void; setAllSteps: (steps: VocalStepData[], commit?: boolean) => void;
  updatePattern: (id: string, partial: any) => void; handleUpdateSteps: (newSteps: VocalStepData[], commit?: boolean) => void;
  t: (k: any, params?: any) => string; rawTxtCode?: string;
}

export function useMelodiaActions(p: UseMelodiaActionsParams) {
  const handleSnapToGreenLine = useCallback((ton = p.tonic, sc: ScaleType = p.scaleType, cust: number[] | null = p.customPitchClasses ?? null) => {
    const resPerBeat = p.initialPack.metadata.beatResolutions?.[0] || 4, bpm = p.initialPack.metadata.bpm || 88;
    const origin = resolveCanonicalGridOrigin({ bpm, beatsPerMeasure: p.beatsPerMeasure, measuresCount: p.measuresCount, hasAnacrusis: p.hasAnac, explicitT1OffsetSec: p.t1OffsetSec, subdivPerBeat: resPerBeat });
    const allowed = sc !== 'chromatic' || (cust && cust.length < 12) ? buildAllowedPitchClasses(ton, sc, cust) : null;
    const recObj = p.activePattern.recordingResult ?? p.activePattern.variants?.[p.activePattern.activeVariantKey]?.recordingResult;
    const locked = resolvePhaseLockedMelodiaPcm({ cleanPCM: p.rawPCM, sampleRate: p.sampleRate, recObj, bpm, beatsPerMeasure: p.beatsPerMeasure, measuresCount: p.measuresCount, hasAnacrusis: p.hasAnac, subdivPerBeat: resPerBeat, patternT1Sec: p.activePattern.t1OffsetSec, trimStartSec: p.activePattern.trimStartSec, trimEndSec: p.activePattern.trimEndSec, lowCutEnabled: p.activePattern.lowCutEnabled, enableTonePolish: p.activePattern.enableTonePolish, allSteps: p.allSteps, timeAnchors: p.activePattern.timeAnchors, referenceMidiNotes: p.activePattern.referenceMidiNotes });
    const workingPcm = locked.pcm, hasPcm = Boolean(workingPcm && workingPcm.length > 0);
    reanalyzeSyllablesInWorker([{
      id: p.activePattern.id, steps: p.allSteps, pitchCurve: p.rawPitchCurve, extractCurveFromPcm: hasPcm,
      pcm: workingPcm, sampleRate: p.sampleRate, totalDurationSec: hasPcm ? workingPcm.length / p.sampleRate : p.totalDurationSec,
      tessitura: p.activePattern.tessitura, gridStartSec: origin.gridStartSec, stepDurationSec: origin.beatDurationSec / resPerBeat,
      tonic: ton, scaleType: sc, allowedPitchClasses: allowed, referenceMidiNotes: p.activePattern.referenceMidiNotes,
      t1Sec: locked.canonicalT1Sec, alphaRubato: locked.alphaRubato,
    }], { dedupeKey: `melodia_snap_${p.activePattern.id}` }).then((res) => {
      const out = res.items[0];
      if (!out) return;
      p.commitCurrentSnapshot({ steps: out.steps, rawPitchCurve: out.pitchCurve }); p.handleUpdateSteps(out.steps, true);
      if (hasPcm) p.updatePattern(p.activePattern.id, { ...(locked.phaseShifted ? { rawAudioSamples: workingPcm, correctedAudioSamples: null } : {}), rawPitchCurve: out.pitchCurve, pitchCurve: out.pitchCurve });
    }).catch((err) => { if (!isVocalDspCancelled(err)) console.warn('[useMelodiaActions] Snap error:', err); });
  }, [p]);

  const handleAnalyzeFullSongMelody = useCallback(() => {
    if (!p.project || !p.loadProject) { handleSnapToGreenLine(); return; }
    const proj = p.project, loadProj = p.loadProject;
    const allowed = p.scaleType !== 'chromatic' || (p.customPitchClasses && p.customPitchClasses.length < 12) ? buildAllowedPitchClasses(p.tonic, p.scaleType, p.customPitchClasses ?? null) : null;
    const canonPcmById = new Map<string, Float32Array>();
    const batchItems = proj.patterns.flatMap((pat) => {
      const recObj = pat.recordingResult ?? pat.variants?.[pat.activeVariantKey]?.recordingResult;
      const sr = recObj?.sampleRate ?? p.sampleRate, bpm = pat.bpm ?? pat.baseBpm ?? proj.bpm ?? 88;
      const resPerBeat = pat.pack?.metadata.beatResolutions?.[0] || 4, hasAnac = pat.hasAnacrusis !== false;
      const origin = resolveCanonicalGridOrigin({ bpm, beatsPerMeasure: p.beatsPerMeasure, measuresCount: pat.measuresCount, hasAnacrusis: hasAnac, subdivPerBeat: resPerBeat });
      const combinedSteps = pat.id === p.activePattern.id ? p.allSteps : [...(pat.anacrusisSteps || []), ...(pat.mainSteps || [])];
      if (combinedSteps.length === 0) return [];
      const locked = resolvePhaseLockedMelodiaPcm({ cleanPCM: pat.rawAudioSamples ?? new Float32Array(0), sampleRate: sr, recObj, bpm, beatsPerMeasure: p.beatsPerMeasure, measuresCount: pat.measuresCount, hasAnacrusis: hasAnac, subdivPerBeat: resPerBeat, patternT1Sec: pat.t1OffsetSec, trimStartSec: pat.trimStartSec, trimEndSec: pat.trimEndSec, lowCutEnabled: pat.lowCutEnabled, enableTonePolish: pat.enableTonePolish, allSteps: combinedSteps, timeAnchors: pat.timeAnchors, referenceMidiNotes: pat.referenceMidiNotes });
      if (locked.phaseShifted && locked.pcm.length > 0) canonPcmById.set(pat.id, locked.pcm);
      const pcm = locked.pcm.length > 0 ? locked.pcm : null, hasPcm = Boolean(pcm && pcm.length > 0);
      if (!hasPcm && !pat.rawPitchCurve?.length) return [];
      return [{ id: pat.id, steps: combinedSteps, pitchCurve: pat.rawPitchCurve || pat.pitchCurve || [], extractCurveFromPcm: hasPcm, pcm, sampleRate: sr, totalDurationSec: hasPcm ? pcm!.length / sr : origin.totalDurationSec, tessitura: pat.tessitura, gridStartSec: origin.gridStartSec, stepDurationSec: origin.beatDurationSec / resPerBeat, tonic: p.tonic, scaleType: p.scaleType, allowedPitchClasses: allowed, referenceMidiNotes: pat.referenceMidiNotes, t1Sec: locked.canonicalT1Sec, alphaRubato: locked.alphaRubato }];
    });
    if (batchItems.length === 0) return;

    reanalyzeSyllablesInWorker(batchItems, { dedupeKey: `melodia_full_song_${proj.id}` }).then((res) => {
      const byId = new Map(res.items.map((it) => [it.id, it]));
      let totalDoubts = 0;
      const updatedPatterns = proj.patterns.map((pat) => {
        const hit = byId.get(pat.id);
        if (!hit) return pat;
        const resPerBeat = pat.pack?.metadata.beatResolutions?.[0] || 4, hasAnac = pat.hasAnacrusis !== false, anacLen = hasAnac ? p.beatsPerMeasure * resPerBeat : 0;
        totalDoubts += hit.steps.filter((s) => s.active && !s.isTie && s.note !== '───' && s.isUncertain).length;
        if (pat.id === p.activePattern.id) { p.commitCurrentSnapshot({ steps: hit.steps, rawPitchCurve: hit.pitchCurve }); p.setAllSteps(hit.steps, true); }
        const anacSteps = hasAnac ? hit.steps.slice(0, anacLen) : [], mainSteps = (hasAnac ? hit.steps.slice(anacLen) : hit.steps).map((s, idx) => ({ ...s, stepIndex: idx }));
        const updatedPack = pat.pack ? buildUpdatedVocalPackExport(pat.pack, hit.steps, hasAnac, p.beatsPerMeasure, hit.pitchCurve) : pat.pack;
        return { ...pat, ...(canonPcmById.has(pat.id) ? { rawAudioSamples: canonPcmById.get(pat.id), correctedAudioSamples: null } : {}), rawPitchCurve: hit.pitchCurve, pitchCurve: hit.pitchCurve, anacrusisSteps: anacSteps, mainSteps, pack: updatedPack, isMidiInitialized: true };
      });
      loadProj({ ...proj, patterns: updatedPatterns });
      window.dispatchEvent(new CustomEvent('app-toast', { detail: { type: 'success', message: p.t('melodiaFullSongAnalyzedToast', { phrases: byId.size, doubts: totalDoubts }) } }));
    }).catch((err) => { if (!isVocalDspCancelled(err)) console.warn('[useMelodiaActions] Batch error:', err); });
  }, [p, handleSnapToGreenLine]);

  const handleReset = useCallback(() => {
    p.clearAllRegions();
    const recObj = p.activePattern.recordingResult ?? p.activePattern.variants?.[p.activePattern.activeVariantKey]?.recordingResult;
    const bpm = p.initialPack.metadata.bpm || 88, resPerBeat = p.initialPack.metadata.beatResolutions?.[0] || 4;
    let workingAudio = p.rawPCM, workingT1 = p.t1OffsetSec, alphaRubato: number | undefined;
    if (recObj?.pcm?.length) {
      const anchors = resolveFreshTimeAnchors(p.activePattern.rawLineCode, p.activePattern.timeAnchors, p.beatsPerMeasure, !p.hasAnac, p.activePattern.assignedLyricsText, p.rawTxtCode);
      const nomT1 = p.activePattern.t1OffsetSec ?? recObj.t1OffsetSec ?? p.t1OffsetSec, anacLen = p.hasAnac ? p.beatsPerMeasure * resPerBeat : 0;
      const locked = lockVocalGridPhase({ pcm: recObj.pcm, sampleRate: recObj.sampleRate || p.sampleRate, nominalT1Sec: nomT1, bpm, beatsPerMeasure: p.beatsPerMeasure, hasAnacrusis: p.hasAnac, timeAnchors: anchors, anacrusisSteps: p.hasAnac ? p.allSteps.slice(0, anacLen) : [], mainSteps: p.hasAnac ? p.allSteps.slice(anacLen) : p.allSteps, referenceMidiNotes: p.activePattern.referenceMidiNotes, subdivPerBeat: resPerBeat });
      workingAudio = rebuildCanonicalCleanAudio({ rawPCM: recObj.pcm, sampleRate: recObj.sampleRate || p.sampleRate, bpm, measuresCount: p.measuresCount, beatsPerMeasure: p.beatsPerMeasure, hasAnacrusis: p.hasAnac, trimStartSec: p.activePattern.trimStartSec, trimEndSec: p.activePattern.trimEndSec, t1OffsetSec: locked.lockedT1Sec, lowCutEnabled: p.activePattern.lowCutEnabled, enableTonePolish: p.activePattern.enableTonePolish });
      workingT1 = p.hasAnac ? p.beatsPerMeasure * (60 / bpm) : 0.15; alphaRubato = locked.alphaRubato;
    }
    const res = resetLivret1MelodicData({ rawAudio: workingAudio, sampleRate: p.sampleRate, totalDurationSec: workingAudio.length / p.sampleRate, activePattern: p.activePattern, initialPack: p.initialPack, beatsPerMeasure: p.beatsPerMeasure, measuresCount: p.measuresCount, hasAnacrusis: p.hasAnac, t1OffsetSec: workingT1, smoothingLevel: p.smoothingLevel, tonic: p.tonic, scaleType: p.scaleType, rawTxtCode: p.rawTxtCode, alphaRubato });
    p.commitCurrentSnapshot({ steps: res.newSteps, rawPitchCurve: res.freshCurve, melodyneRegions: [] });
    p.setAllSteps(res.newSteps, false);
    p.updatePattern(p.activePattern.id, { rawAudioSamples: workingAudio, rawPitchCurve: res.freshCurve, pitchCurve: res.freshCurve, anacrusisSteps: res.anacrusisSteps, mainSteps: res.mainSteps, timeAnchors: res.freshAnchors ?? p.activePattern.timeAnchors, correctedAudioSamples: null, melodyneRegions: [], isMidiInitialized: true, midiLocked: false });
    window.dispatchEvent(new CustomEvent('app-toast', { detail: { message: p.t('reExtractSuccessToast'), type: 'success' } }));
  }, [p]);

  const handleShiftOctave = useCallback((delta: -1 | 1) => {
    const { newCurve, newSteps } = applyOctaveShiftToMelodia(p.rawPitchCurve, p.allSteps, p.selectedRegion, p.totalDurationSec, delta, p.hasAnac, p.beatsPerMeasure, p.initialPack.metadata.beatResolutions?.[0] || 4);
    p.commitCurrentSnapshot({ steps: newSteps, rawPitchCurve: newCurve }); p.handleUpdateSteps(newSteps, false);
    p.updatePattern(p.activePattern.id, { rawPitchCurve: newCurve, pitchCurve: newCurve });
  }, [p]);
  const handleAlignOctaveToBricks = useCallback(() => {
    const tGridStart = p.hasAnac ? 0 : 0.15, gridDur = Math.max(0.05, p.totalDurationSec - tGridStart - 0.25);
    const stepDur = (p.allSteps[0]?.decay > 0 && p.allSteps[0]?.decay < 5) ? p.allSteps[0].decay : (gridDur / (p.allSteps.length || 1));
    const newCurve = alignPitchCurveOctaveToBricks(p.rawPitchCurve, p.allSteps, stepDur, 0, tGridStart);
    p.commitCurrentSnapshot({ rawPitchCurve: newCurve }); p.updatePattern(p.activePattern.id, { rawPitchCurve: newCurve, pitchCurve: newCurve });
  }, [p]);
  const handleDeleteSelected = useCallback(() => {
    if (p.selectedRegionId) { p.commitCurrentSnapshot({ melodyneRegions: p.regions.filter((r) => r.id !== p.selectedRegionId) }); p.deleteSelected(); }
    else if (p.selectedStepIdx !== null) { const next = eraseBrick(p.allSteps, p.selectedStepIdx); p.commitCurrentSnapshot({ steps: next }); p.handleUpdateSteps(next, false); }
  }, [p]);
  const handleSimplifyMelody = useCallback(() => { const s = simplifyStepsToMainMelody(p.allSteps, p.activePattern.timeAnchors, p.initialPack.metadata.beatResolutions?.[0] || 4, p.beatsPerMeasure, p.hasAnac); p.commitCurrentSnapshot({ steps: s }); p.handleUpdateSteps(s, true); }, [p]);
  const handleWeldSelected = useCallback(() => { const idx = p.selectedStepIdx ?? p.allSteps.findIndex((s) => s.active && s.note !== '───'); if (idx !== null && idx >= 0) { const w = weldAdjacentBricks(p.allSteps, idx, 12); p.commitCurrentSnapshot({ steps: w }); p.handleUpdateSteps(w, true); } }, [p]);
  return { handleSnapToGreenLine, handleAnalyzeFullSongMelody, handleReset, handleShiftOctave, handleAlignOctaveToBricks, handleDeleteSelected, handleSimplifyMelody, handleWeldSelected };
}
