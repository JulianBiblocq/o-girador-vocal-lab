/**
 * LivretMelodiaWorkspace.tsx — Espace Piano Roll & VariAudio unifié sur l'historique global ToadaProject (< 130 lignes).
 */
import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { Music, Compass, Loader2 } from 'lucide-react';
import type { MelodyneRegion, PitchCurvePoint, VocalPackExport, VocalStepData } from '../../types/vocalPack.types';
import { EMPTY_MELODYNE_REGIONS } from '../../utils/melodyneRenderSignature';
import { useToadaProject } from '../../context/ToadaProjectContext';
import { useMelodyneAudioProcessor } from '../../hooks/useMelodyneAudioProcessor';
import { useAsyncTroupePlaybackPcm } from '../../hooks/useAsyncTroupePlaybackPcm';
import { useLivretMelodiaPlayback } from './useLivretMelodiaPlayback';
import { buildAllowedPitchClasses, detectBestScaleFromPitchCurve, type ScaleType } from '../../audio/scaleQuantizer';
import { shiftPitchCurveBySemitones } from '../../audio/projectScaleAnalyzer';
import { resolveProjectDualScale } from '../../utils/scaleTranspositionHelper';
import { downloadToadaPackJson } from '../../utils/toadaPackExporter';
import { checkPatternIsAligned } from '../../utils/patternStatusHelper';
import { useVocalTransportStore } from '../../stores/useVocalTransportStore';
import { AFitaCompassStrip } from '../fita/AFitaCompassStrip';
import { PianoRollEditor } from './PianoRollEditor';
import { MelodicControls } from './MelodicControls';
import { MelodiaNextStepFooter } from './MelodiaNextStepFooter';
import { MelodiaAdvancedDrawer } from './MelodiaAdvancedDrawer';
import { DEFAULT_HARMONY_CONFIG } from '../../types/harmony.types';
import { moveBrick, setAllBricksMelodynePullPct, type PianoRollTool } from './pianoRollInteractions';
import { buildUpdatedVocalPackExport, normalizePatternDisplaySteps, doesPatternNeedLegacyUpgrade, extractProjectRawLyricsSource } from '../../audio/livretResetHelper';
import { sanitizeVocalStepsInvariants } from '../../utils/vocalStepInvariants';
import { resolveProjectExtractionOptions } from '../../utils/projectExtractionOptions';
import { resolveFreshTimeAnchors } from '../../utils/timeAnchorParser';
import { resolvePatternRecordedBpm } from '../../utils/patternAudioGeometry';
import { buildMelodiaReanalyzeItem } from './melodiaActionBuilders';
import { reanalyzeSyllablesInWorker, isVocalDspCancelled } from '../../workers/vocalDspWorkerClient';
import { useMelodiaActions } from './useMelodiaActions';
import { useScaleTuningControls } from './useScaleTuningControls';
import { ScaleTuningBanner } from './ScaleTuningBanner';
import { VoiceVsScoreControlBar } from './VoiceVsScoreControlBar';
import { CopyScoreToSiblingsPopover } from './CopyScoreToSiblingsPopover';
import { NoteSeekerArbiterDrawer } from '../dictation/NoteSeekerArbiterDrawer';
import { useNoteSeekerArbiter } from '../dictation/useNoteSeekerArbiter';
import { useLanguage } from '../../i18n/LanguageContext';
import { extractVocalSyllableAnchorsFromSteps } from '../../utils/vocalLearning/vocalSyllableAnchors';

export interface LivretMelodiaWorkspaceProps {
  initialPack: VocalPackExport; cleanPCM?: Float32Array; sampleRate?: number; totalDurationSec?: number;
  anacrusisDurationSec?: number; beatsPerMeasure?: number; measuresCount?: number; pitchCurve?: PitchCurvePoint[];
  initialSteps?: VocalStepData[]; outputDeviceId?: string; pitchShiftSemitones?: number;
  onBackToPrise?: () => void; onPackUpdated?: (pack: VocalPackExport) => void; onAnalyzeFullProjectScale?: () => void;
}
export const LivretMelodiaWorkspace: React.FC<LivretMelodiaWorkspaceProps> = ({
  initialPack, cleanPCM, sampleRate = 44100, totalDurationSec = 4, anacrusisDurationSec = 0, beatsPerMeasure = 4,
  measuresCount = 2, pitchCurve = [], initialSteps, outputDeviceId, pitchShiftSemitones = 0, onBackToPrise, onPackUpdated,
}) => {
  const { t, language } = useLanguage(), isBr = language === 'br';
  const {
    activePattern, activeVariant, updatePattern, project, loadProject, updateHarmonyConfig,
    togglePatternFoldNotes, setAllPatternsFoldNotes, undo, redo, canUndo, canRedo, undoCount,
  } = useToadaProject();
  const [activeTool, setActiveTool] = useState<PianoRollTool>('pointer'), [selectedStepIdx, setSelectedStepIdx] = useState<number | null>(null);
  const [showChordGrid, setShowChordGrid] = useState(false), [smoothingLevel, setSmoothingLevel] = useState(0);
  const [arbiterOpen, setArbiterOpen] = useState(false);
  const rawPitchCurve = useMemo(() => activePattern.rawPitchCurve ?? pitchCurve, [activePattern.rawPitchCurve, pitchCurve]);
  const dualScale = useMemo(() => resolveProjectDualScale(project, language), [project, language]);
  const initialScale = useMemo(() => detectBestScaleFromPitchCurve(rawPitchCurve, project.toadaMeta?.tonaliteChanteeOrigine || project.toadaMeta?.tonaliteDefaut || initialPack.metadata.referencePitch), [rawPitchCurve, project.toadaMeta?.tonaliteChanteeOrigine, project.toadaMeta?.tonaliteDefaut, initialPack.metadata.referencePitch]);
  const hasStoredScale = Boolean(project.sungScaleRoot || project.toadaMeta?.tonaliteDefaut);
  const tonic = hasStoredScale ? dualScale.sungScaleRoot : initialScale.tonic;
  const scaleType: ScaleType = hasStoredScale ? (project.scaleLockEnabled === false ? 'chromatic' : dualScale.sungScaleMode) : 'chromatic';
  const customPitchClasses = project.customPitchClasses ?? null;
  const transpositionSemitones = dualScale.transpositionSemitones, listenTarget: 'sung' | 'troupe' = project.previewListenTarget ?? (transpositionSemitones !== 0 ? 'troupe' : 'sung');
  const alignedCount = useMemo(() => project.patterns.filter(checkPatternIsAligned).length, [project.patterns]);
  const scaleCtrl = useScaleTuningControls({ project, activePattern, loadProject, tonic, scaleType, transpositionSemitones, language });
  const allowedPitchClasses = useMemo(() => (scaleType !== 'chromatic' || (customPitchClasses && customPitchClasses.length < 12) ? buildAllowedPitchClasses(tonic, scaleType, customPitchClasses) : null), [tonic, scaleType, customPitchClasses]);
  const rawPCM = useMemo(() => activePattern.rawAudioSamples ?? cleanPCM ?? new Float32Array(0), [activePattern.rawAudioSamples, cleanPCM]);
  const hasAnac = activePattern.hasAnacrusis !== false, resPerBeat = initialPack.metadata.beatResolutions?.[0] || 4;
  const effectiveBpm = resolvePatternRecordedBpm(activePattern, project.bpm, activeVariant);
  const beatDurationSec = 60 / Math.max(30, effectiveBpm);
  const anacLen = hasAnac ? beatsPerMeasure * resPerBeat : 0, t1OffsetSec = hasAnac ? beatsPerMeasure * beatDurationSec : 0.15;
  const extractionOpts = useMemo(() => resolveProjectExtractionOptions(project, activePattern), [project, activePattern]);
  const activePCM = activePattern.correctedAudioSamples ?? rawPCM, harmonyConfig = project.harmonyConfig ?? DEFAULT_HARMONY_CONFIG;
  const effectivePlayShift = pitchShiftSemitones + (listenTarget === 'troupe' ? transpositionSemitones : 0);
  const rawDefaultSteps = useMemo(() => initialSteps ?? [...(activePattern.anacrusisSteps || []), ...(activePattern.mainSteps || [])], [initialSteps, activePattern.anacrusisSteps, activePattern.mainSteps]);
  const expectedStepsCount = ((hasAnac ? beatsPerMeasure : 0) + measuresCount * beatsPerMeasure + 1) * resPerBeat;
  const rawTxtCode = useMemo(() => extractProjectRawLyricsSource(project, activePattern), [project, activePattern]);
  const allSteps = useMemo(() => normalizePatternDisplaySteps({
    rawDefaultSteps, expectedStepsCount,
    activePattern: { anacrusisSteps: activePattern.anacrusisSteps, mainSteps: activePattern.mainSteps },
    beatsPerMeasure, hasAnac, resPerBeat, stepDur: beatDurationSec / resPerBeat,
  }), [
    activePattern.anacrusisSteps, activePattern.mainSteps,
    rawDefaultSteps, expectedStepsCount, beatsPerMeasure, hasAnac, resPerBeat, beatDurationSec,
  ]);
  const patternRegions = activePattern.melodyneRegions ?? EMPTY_MELODYNE_REGIONS;
  const handleMelodyneRegionsChanged = useCallback(
    (updatedRegions: MelodyneRegion[], meta?: { silent?: boolean }) => {
      updatePattern(activePattern.id, { melodyneRegions: updatedRegions }, meta?.silent ? { silent: true } : undefined);
    },
    [activePattern.id, updatePattern]
  );
  const handleMelodyneAudioUpdated = useCallback(
    (pcm: Float32Array | null) => {
      updatePattern(activePattern.id, { correctedAudioSamples: pcm }, { silent: true });
    },
    [activePattern.id, updatePattern]
  );

  const tGridStart = hasAnac ? 0 : t1OffsetSec;
  const gridDur = ((allSteps.length || expectedStepsCount) / resPerBeat) * beatDurationSec;
  const { playbackPCM, isDspBusy } = useAsyncTroupePlaybackPcm(activePattern.id, activePCM, sampleRate, listenTarget, transpositionSemitones, {
    rawPCM, rawPitchCurve, allSteps, regions: patternRegions, totalDurationSec,
    tGridStart, gridDur, vocalTuningCents: scaleCtrl.vocalTuningCents,
    voiceTuningRenderMode: scaleCtrl.voiceTuningRenderMode, referencePitchHz: extractionOpts.referencePitchHz,
  });
  const upgradedLegacyIdsRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (upgradedLegacyIdsRef.current.has(activePattern.id)) return;
    if (!doesPatternNeedLegacyUpgrade(activePattern, allSteps, rawPitchCurve, rawPCM)) return;
    upgradedLegacyIdsRef.current.add(activePattern.id);
    const grammarVersion = activePattern.grammarVersion ?? project?.grammarVersion ?? 2;
    const freshAnchors = resolveFreshTimeAnchors(
      activePattern.rawLineCode, activePattern.timeAnchors, beatsPerMeasure, !hasAnac, activePattern.assignedLyricsText, rawTxtCode, grammarVersion
    );
    const { item, fingerprint } = buildMelodiaReanalyzeItem({
      project, pattern: activePattern, variant: activeVariant, steps: allSteps, pitchCurve: rawPitchCurve,
      cleanPcm: rawPCM, sampleRate, beatsPerMeasure, tonic, scaleType,
      allowedPitchClasses: allowedPitchClasses ? Array.from(allowedPitchClasses) : null,
      vocalTuningCents: scaleCtrl.vocalTuningCents, timeAnchors: freshAnchors, fallbackDurationSec: totalDurationSec,
    });
    let cancelled = false;
    reanalyzeSyllablesInWorker([item], { dedupeKey: `melodia_legacy_upgrade_${activePattern.id}` }).then((res) => {
      const out = res.items[0];
      if (cancelled || !out) return;
      const updatedPack = buildUpdatedVocalPackExport(initialPack, out.steps, hasAnac, beatsPerMeasure, out.pitchCurve);
      const tunedLegacyCurve = shiftPitchCurveBySemitones(out.pitchCurve, scaleCtrl.vocalTuningCents / 100);
      updatePattern(activePattern.id, {
        pack: updatedPack, anacrusisSteps: hasAnac ? out.steps.slice(0, anacLen) : [],
        mainSteps: (hasAnac ? out.steps.slice(anacLen) : out.steps).map((s, idx) => ({ ...s, stepIndex: idx })),
        rawPitchCurve: out.pitchCurve, pitchCurve: tunedLegacyCurve,
        grooveOffsetSec: out.grooveOffsetSec, alphaRubato: out.alphaRubato,
        analysisFingerprint: fingerprint, hasCanonicalAlignment: true, isMidiInitialized: true,
      }, { silent: true });
    }).catch((err) => { if (!isVocalDspCancelled(err)) console.warn('[LivretMelodiaWorkspace] Legacy upgrade error:', err); });
    return () => { cancelled = true; };
  }, [activePattern, activeVariant, allSteps, rawPitchCurve, rawPCM, beatsPerMeasure, hasAnac, rawTxtCode, project, sampleRate, totalDurationSec, tonic, scaleType, allowedPitchClasses, scaleCtrl.vocalTuningCents, initialPack, anacLen, updatePattern]);
  const { regions, selectedRegionId, selectedRegion, displayedCurve, isProcessing: melodyneBusy, syncMovedBrickRegion, deleteSelected, clearAllRegions } = useMelodyneAudioProcessor({
    patternId: activePattern.id, initialRegions: patternRegions, rawAudio: rawPCM, sampleRate, totalDurationSec, rawPitchCurve, allSteps, tGridStart, gridDur,
    vocalTuningCents: scaleCtrl.vocalTuningCents, voiceTuningRenderMode: scaleCtrl.voiceTuningRenderMode,
    referencePitchHz: extractionOpts.referencePitchHz,
    hasExistingCorrectedAudio: Boolean(activePattern.correctedAudioSamples?.length),
    onRegionsChanged: handleMelodyneRegionsChanged,
    onAudioUpdated: handleMelodyneAudioUpdated,
  });
  const tunedBaseCurve = useMemo(() => shiftPitchCurveBySemitones(rawPitchCurve, scaleCtrl.vocalTuningCents / 100), [rawPitchCurve, scaleCtrl.vocalTuningCents]);

  const { player, playMode, setPlayMode, clickEnabled, setClickEnabled, isPlaying, setIsPlaying, seekStartSec, handleTogglePlay, handleSeek } = useLivretMelodiaPlayback({
    cleanPCM: playbackPCM, sampleRate, totalDurationSec, allSteps, bpm: effectiveBpm, beatsPerMeasure, measuresCount,
    pitchShiftSemitones: effectivePlayShift, referencePitchHz: project.referencePitchHz,
    vocalTuningCents: scaleCtrl.vocalTuningCents, voiceTuningRenderMode: scaleCtrl.voiceTuningRenderMode,
    hasAnacrusis: hasAnac, t1OffsetSec, outputDeviceId, harmonyGrid: activePattern.harmonyGrid, harmonyConfig,
  });

  useEffect(() => {
    if (activePattern.foldNotesView && playMode !== 'voice') { setPlayMode('voice'); player.setPlayMode('voice', clickEnabled); }
  }, [activePattern.foldNotesView, playMode, clickEnabled, setPlayMode, player]);

  const handleUpdateSteps = useCallback((newSteps: VocalStepData[], commit = true) => {
    const norm = sanitizeVocalStepsInvariants(newSteps).map((s, idx) => ({ ...s, stepIndex: idx }));
    let nextLyrics = activePattern.assignedLyricsText;
    if (commit && nextLyrics) {
      for (const st of norm) { const syl = (st.syllable || '').trim(); if (syl.includes("'")) nextLyrics = nextLyrics.replace(new RegExp(`\\b${syl.replace(/'/g, '\\s+')}\\b`, 'gi'), syl); }
    }
    const updatedPack = buildUpdatedVocalPackExport(initialPack, norm, hasAnac, beatsPerMeasure, displayedCurve);
    const nextAnacSteps = hasAnac ? norm.slice(0, anacLen) : [];
    const nextMainSteps = (hasAnac ? norm.slice(anacLen) : norm).map((s, idx) => ({ ...s, stepIndex: idx }));
    const nextAnchors = extractVocalSyllableAnchorsFromSteps({
      anacrusisSteps: nextAnacSteps, mainSteps: nextMainSteps, hasAnacrusis: hasAnac,
      bpm: effectiveBpm, beatsPerMeasure, t1OffsetSec, beatResolutions: initialPack.metadata.beatResolutions,
    });
    updatePattern(activePattern.id, {
      pack: updatedPack, anacrusisSteps: nextAnacSteps, mainSteps: nextMainSteps,
      ...(nextAnchors.length > 0 ? { vocalSyllableAnchors: nextAnchors } : {}),
      isMidiInitialized: true,
      ...(commit ? { midiLocked: true, ...(nextLyrics !== activePattern.assignedLyricsText ? { assignedLyricsText: nextLyrics } : {}) } : {}),
    }, { commit });
  }, [initialPack, hasAnac, beatsPerMeasure, displayedCurve, anacLen, activePattern.id, activePattern.assignedLyricsText, effectiveBpm, t1OffsetSec, updatePattern]);

  const { handleSnapToGreenLine, handleAnalyzeFullSongMelody, handleReset, handleDeleteSelected, handleSimplifyMelody } = useMelodiaActions({
    project, loadProject, rawPCM, sampleRate, totalDurationSec, activePattern, initialPack, beatsPerMeasure, measuresCount, hasAnac, t1OffsetSec, smoothingLevel, tonic, scaleType, customPitchClasses, vocalTuningCents: scaleCtrl.vocalTuningCents, rawPitchCurve, allSteps, selectedRegion, selectedRegionId, selectedStepIdx, clearAllRegions, deleteSelected, updatePattern, handleUpdateSteps, t, rawTxtCode,
  });

  const arbiter = useNoteSeekerArbiter({
    isOpen: arbiterOpen, pattern: activePattern, projectBpm: project.bpm, beatsPerMeasure, allSteps, rawPitchCurve,
    tGridStart, beatDurationSec, totalDurationSec, tonic, referencePitchHz: extractionOpts.referencePitchHz,
    onStopMainPlayback: () => { if (isPlaying) { player.stop(); setIsPlaying(false); } },
    onUpdateSteps: handleUpdateSteps,
  });

  const handleOpenSlowArbiterFromDoubt = useCallback(() => {
    arbiter.activateUncertainPreset();
    setArbiterOpen(true);
  }, [arbiter]);

  const globalVariAudioPct = useMemo(() => {
    const roots = allSteps.filter((s) => s.active && s.note !== '───');
    return roots.length === 0 ? 0 : Math.round(roots.reduce((acc, s) => acc + (s.melodynePullPct ?? 0), 0) / roots.length);
  }, [allSteps]);

  useEffect(() => useVocalTransportStore.getState().registerHandlers({
    togglePlay: handleTogglePlay, stop: () => { player.stop(); setIsPlaying(false); }, deleteSelected: handleDeleteSelected,
    seekRelative: (d: number) => handleSeek(Math.max(0, Math.min(totalDurationSec, seekStartSec + d))),
    onMidiNote: (m: number) => { if (selectedStepIdx !== null && !activePattern.foldNotesView) { const nextSteps = moveBrick(allSteps, selectedStepIdx, m); handleUpdateSteps(nextSteps); syncMovedBrickRegion(selectedStepIdx, nextSteps); } },
  }), [handleTogglePlay, player, handleDeleteSelected, handleSeek, totalDurationSec, seekStartSec, selectedStepIdx, activePattern.foldNotesView, allSteps, handleUpdateSteps, syncMovedBrickRegion, setIsPlaying]);
  useEffect(() => { useVocalTransportStore.getState().setIsPlaying(isPlaying); }, [isPlaying]);

  return (
    <div className="flex flex-col gap-3.5 w-full">
      <AFitaCompassStrip isPlaying={isPlaying} headerRight={<div className="inline-flex items-center gap-1.5">{(isDspBusy || melodyneBusy) && <span className="px-2 py-0.5 rounded text-[10.5px] font-mono font-bold inline-flex items-center gap-1 cordel-card-sm text-theme-accent"><Loader2 className="w-3 h-3 animate-spin" /><span>{t('dspWorkerBusyBadge')}</span></span>}<button type="button" onClick={() => setArbiterOpen((v) => !v)} title={t('dialOpenDictationTitle')} className={`px-2 py-0.5 rounded text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer border ${arbiterOpen ? 'bg-[#9a3412] text-[#f4ecd8] border-[#9a3412]' : 'cordel-card-sm text-theme-ink hover:border-amber-500/60'}`}><Compass className="w-3 h-3" /><span>{activePattern.referenceMidiNotes?.length ? t('dialRefNotesBadge', { count: activePattern.referenceMidiNotes.length }) : t('dialOpenDictationBtn')}</span></button><button type="button" onClick={() => setShowChordGrid((v) => !v)} className={`px-2 py-0.5 rounded text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer border ${showChordGrid ? 'bg-theme-wood text-[#f4ecd8] border-amber-500' : 'cordel-card-sm text-theme-ink'}`}><Music className="w-3 h-3" /><span>{isBr ? 'Acordes' : 'Accords'}</span></button></div>} />
      <PianoRollEditor allSteps={allSteps} pitchCurve={displayedCurve} rawPitchCurve={tunedBaseCurve} unshiftedPitchCurve={rawPitchCurve} vocalTuningCents={scaleCtrl.vocalTuningCents} scaleLockEnabled={scaleCtrl.scaleLockEnabled} scaleBannerOpen={scaleCtrl.bannerOpen} pendingScaleConfirmation={scaleCtrl.pendingConfirmation} onToggleScaleBanner={() => scaleCtrl.setBannerOpen((v) => !v)} onQuickToggleChromatic={scaleCtrl.handleToggleChromaticFree} copyScoreSlot={<CopyScoreToSiblingsPopover />} arbiterOpen={arbiterOpen} onToggleArbiter={() => setArbiterOpen((v) => !v)} onOpenSlowArbiter={handleOpenSlowArbiterFromDoubt} uncertainCount={arbiter.uncertainCount} arbiterDrawerSlot={<NoteSeekerArbiterDrawer isOpen={arbiterOpen} onClose={() => setArbiterOpen(false)} arbiter={arbiter} />} voiceVsScoreSlot={<VoiceVsScoreControlBar voiceTuningRenderMode={scaleCtrl.voiceTuningRenderMode} referencePitchHz={extractionOpts.referencePitchHz} vocalTuningCents={scaleCtrl.globalVocalTuningCents} globalVariAudioPct={globalVariAudioPct} playMode={playMode} foldNotesView={Boolean(activePattern.foldNotesView)} onChangeVoiceTuningRenderMode={scaleCtrl.handleChangeVoiceTuningRenderMode} onChangeGlobalVariAudioPct={(pct) => handleUpdateSteps(setAllBricksMelodynePullPct(allSteps, pct), true)} onPurgeVariAudio={() => { clearAllRegions(); handleUpdateSteps(setAllBricksMelodynePullPct(allSteps, 0), true); }} onSetPlayMode={(m) => { setPlayMode(m); player.setPlayMode(m, clickEnabled); }} />} scaleBannerSlot={<ScaleTuningBanner isOpen={scaleCtrl.bannerOpen} tonic={tonic} scaleType={scaleType} scaleLockEnabled={scaleCtrl.scaleLockEnabled} vocalTuningCents={scaleCtrl.globalVocalTuningCents} voiceTuningRenderMode={scaleCtrl.voiceTuningRenderMode} referencePitchHz={extractionOpts.referencePitchHz} hasAnyNonZeroTuning={scaleCtrl.hasAnyNonZeroTuning} pendingConfirmation={scaleCtrl.pendingConfirmation} suggestion={project.pendingScaleSuggestion} onConfirm={scaleCtrl.handleConfirmScale} onSelectScale={scaleCtrl.handleSelectScaleAndTuning} onChangeVocalTuningCents={scaleCtrl.handleChangeVocalTuningCents} onAdjustVocalTuningDelta={scaleCtrl.handleAdjustVocalTuningDelta} onResetVocalTuningRaw={scaleCtrl.handleResetVocalTuningRaw} onChangeVoiceTuningRenderMode={scaleCtrl.handleChangeVoiceTuningRenderMode} onToggleChromaticFree={scaleCtrl.handleToggleChromaticFree} onAutoDetect={scaleCtrl.handleAutoDetectScale} onOpen={() => scaleCtrl.setBannerOpen(true)} onClose={() => scaleCtrl.setBannerOpen(false)} />} rawPCM={rawPCM} sampleRate={sampleRate} vocalBounds={extractionOpts.vocalBounds} referenceMidiNotes={activePattern.referenceMidiNotes} grooveOffsetSec={activePattern.grooveOffsetSec} alphaRubato={activePattern.alphaRubato} referencePitchHz={extractionOpts.referencePitchHz} regions={regions} t1OffsetSec={t1OffsetSec} totalDurationSec={totalDurationSec} anacrusisDurationSec={anacrusisDurationSec} beatsPerMeasure={beatsPerMeasure} measuresCount={measuresCount} beatResolutions={initialPack.metadata.beatResolutions} seekStartSec={seekStartSec} isPlaying={isPlaying || arbiter.isSlowActive} tonic={tonic} scaleType={scaleType} smoothingLevel={smoothingLevel} canUndo={canUndo} canRedo={canRedo} historyCount={undoCount} allowedPitchClasses={allowedPitchClasses} hasAnacrusis={hasAnac} bpm={effectiveBpm} activeTool={activeTool} onSelectTool={setActiveTool} foldNotesView={Boolean(activePattern.foldNotesView)} onToggleFoldNotes={(folded) => { togglePatternFoldNotes(activePattern.id, folded); if (folded) { setPlayMode('voice'); player.setPlayMode('voice', clickEnabled); } }} onApplyFoldToAllPatterns={(folded) => { setAllPatternsFoldNotes(folded); if (folded) { setPlayMode('voice'); player.setPlayMode('voice', clickEnabled); } }} alignedPatternsCount={alignedCount} totalPatternsCount={project.patterns.length} selectedStepIdx={selectedStepIdx} onSelectStep={setSelectedStepIdx} getPlayheadSec={() => (arbiter.isSlowActive ? arbiter.getSlowPlayheadSec() : player.getCurrentPlayheadSec())} onSeek={handleSeek} onUndo={undo} onRedo={redo} onSetTonic={(ton) => scaleCtrl.handleSelectScaleAndTuning(ton, scaleType)} onSetScaleType={(st) => scaleCtrl.handleSelectScaleAndTuning(tonic, st)} onSetSmoothingLevel={setSmoothingLevel} onUpdateSteps={handleUpdateSteps} onBrickMoved={syncMovedBrickRegion} onPlayNotePreview={(m, dur) => player.playNotePreview(m + (listenTarget === 'troupe' ? transpositionSemitones : 0), project.referencePitchHz, dur)} onSnapToGreenLine={() => handleSnapToGreenLine(tonic, scaleType, customPitchClasses)} onAnalyzeFullSongMelody={handleAnalyzeFullSongMelody} onReExtractNotes={handleReset} globalVariAudioPct={globalVariAudioPct} onChangeGlobalVariAudioPct={(pct) => handleUpdateSteps(setAllBricksMelodynePullPct(allSteps, pct), true)} onPurgeVariAudio={() => { clearAllRegions(); handleUpdateSteps(setAllBricksMelodynePullPct(allSteps, 0), true); }} harmonyGrid={activePattern.harmonyGrid} onUpdateHarmonyGrid={(g) => updatePattern(activePattern.id, { harmonyGrid: g })} showChordGrid={showChordGrid} pitchShiftSemitones={pitchShiftSemitones} patternId={activePattern.id} />
      <MelodicControls isPlaying={isPlaying} playMode={playMode} clickEnabled={clickEnabled} onTogglePlay={handleTogglePlay} onResetSeek={() => handleSeek(0)} onSetPlayMode={(m) => { setPlayMode(m); player.setPlayMode(m, clickEnabled); }} onToggleClick={() => setClickEnabled((p) => { const n = !p; player.setPlayMode(playMode, n); return n; })} onBackToPrise={onBackToPrise ?? (() => useVocalTransportStore.getState().setActiveLivret('prise'))} onDownloadPack={() => { const u = buildUpdatedVocalPackExport(initialPack, allSteps, hasAnac, beatsPerMeasure, displayedCurve); onPackUpdated?.(u); downloadToadaPackJson(project, u); }} />
      <MelodiaNextStepFooter />
      <MelodiaAdvancedDrawer allSteps={allSteps} rawPitchCurve={rawPitchCurve} rawPCM={rawPCM} sampleRate={sampleRate} bpm={effectiveBpm} beatsPerMeasure={beatsPerMeasure} resPerBeat={resPerBeat} hasAnac={hasAnac} totalDurationSec={totalDurationSec} allowedPitchClasses={allowedPitchClasses} isPlaying={isPlaying} getPlayheadSec={() => player.getCurrentPlayheadSec()} harmonyConfig={harmonyConfig} onUpdateHarmonyConfig={updateHarmonyConfig} onStartVoicePlayback={() => { if (!isPlaying) handleTogglePlay(); }} onStopVoicePlayback={() => { player.stop(); setIsPlaying(false); }} onUpdateSteps={handleUpdateSteps} onSimplifyMelody={handleSimplifyMelody} onAnalyzeFullSongMelody={handleAnalyzeFullSongMelody} onReExtractNotes={handleReset} />
    </div>
  );
};
