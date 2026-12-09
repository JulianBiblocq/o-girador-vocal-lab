/**
 * LivretMelodia.tsx
 * Livret 4 : Melodia & Letra autour de « A Fita — Boussole » et du Piano Roll (< 115 lignes).
 */
import React, { useEffect, useState, useCallback } from 'react';
import type { VocalPackExport, PitchCurvePoint, VocalStepData } from '../../types/vocalPack.types';
import { useToadaProject } from '../../context/ToadaProjectContext';
import { useAudioHardware } from '../../context/AudioHardwareContext';
import { resolvePatternAudioSource, checkPatternHasMidi } from '../../utils/patternStatusHelper';
import { AFitaCompassStrip } from '../fita/AFitaCompassStrip';
import { TwinPatternsManagerBar } from '../common/TwinPatternsManagerBar';
import { MelodiaEmptyNotice } from './MelodiaEmptyNotice';
import { LivretMelodiaWorkspace } from './LivretMelodiaWorkspace';
import { ScaleProposalBanner } from '../common/ScaleProposalBanner';
import { analyzeFullProjectScale, applyDetectedScaleToProject, shiftPitchCurveBySemitones, type ProjectScaleAnalysisResult } from '../../audio/projectScaleAnalyzer';
import type { ScaleType } from '../../audio/scaleQuantizer';
import { extractMelodicDataInWorker, isVocalDspCancelled } from '../../workers/vocalDspWorkerClient';
import { extractVocalSyllableAnchorsFromSteps } from '../../utils/vocalLearning/vocalSyllableAnchors';
import { extractProjectRawLyricsSource } from '../../audio/livretResetHelper';
import { resolveProjectExtractionOptions, buildPatternAnalysisFingerprint } from '../../utils/projectExtractionOptions';
import { resolveFreshTimeAnchors } from '../../utils/timeAnchorParser';
import { getBeatsPerMeasure, transposePitchNote } from '../../utils/musicalMath';
import { getDefaultBeatResolutions } from '../../utils/alignmentMath';
import { getPatternTotalDurationSec } from '../../utils/anacrusisTimingHelper';
import { resolvePatternRecordedBpm } from '../../utils/patternAudioGeometry';

export interface LivretMelodiaProps {
  initialPack?: VocalPackExport | null; cleanPCM?: Float32Array; sampleRate?: number;
  totalDurationSec?: number; anacrusisDurationSec?: number; beatsPerMeasure?: number;
  measuresCount?: number; pitchCurve?: PitchCurvePoint[]; initialSteps?: VocalStepData[];
  outputDeviceId?: string; pitchShiftSemitones?: number;
  onBackToPrise?: () => void; onPackUpdated?: (pack: VocalPackExport) => void;
}

export const LivretMelodia: React.FC<LivretMelodiaProps> = (props) => {
  const { project, activePattern, activeVariant, updatePattern, loadProject } = useToadaProject();
  const { selectedOutputDeviceId, recordedSampleRate } = useAudioHardware();
  const [scaleProposal, setScaleProposal] = useState<ProjectScaleAnalysisResult | null>(null);

  const handleAnalyzeFullProjectScale = useCallback(() => {
    const res = analyzeFullProjectScale(project.patterns, 'fr', project.referencePitchHz);
    setScaleProposal(res);
    loadProject({ ...project, patterns: res.updatedPatterns.map((p) => ({ ...p, referencePitch: res.referencePitch })) });
  }, [project, loadProject]);

  const handleApplyScale = useCallback((tonic: string, scaleType: ScaleType, refPitch?: string) => {
    loadProject(applyDetectedScaleToProject(project, tonic, scaleType, refPitch));
    setScaleProposal(null);
  }, [project, loadProject]);

  const { pcm: resolvedPCM, sampleRate } = resolvePatternAudioSource(activePattern, recordedSampleRate);
  const hasAudio = Boolean(resolvedPCM && resolvedPCM.length > 0);
  const isMelodiaReady = Boolean(activePattern.rawAudioSamples?.length && checkPatternHasMidi(activePattern));

  useEffect(() => {
    if (!hasAudio || !resolvedPCM || isMelodiaReady) return;
    const physicalBpm = resolvePatternRecordedBpm(activePattern, project.bpm, activeVariant);
    const effectiveBpm = Math.max(
      30,
      Math.round(activeVariant?.recordingResult?.recordedBpm ? physicalBpm : physicalBpm * (activeVariant?.speedRatio ?? 1))
    );
    const effectivePitch = transposePitchNote(activePattern.referencePitch ?? 'C4', activeVariant?.pitchShiftSemitones ?? 0);
    const beatsPerMeasure = getBeatsPerMeasure(project.timeSignature);
    const beatResolutions = getDefaultBeatResolutions(project.timeSignature);
    const hasAnacrusis = activePattern.hasAnacrusis !== false;
    const rawT1 = activeVariant?.t1OffsetSec ?? activePattern.t1OffsetSec ?? activePattern.recordingResult?.t1OffsetSec;
    const grammarVersion = activePattern.grammarVersion ?? project.grammarVersion ?? 2;
    const freshAnchors = resolveFreshTimeAnchors(
      activePattern.rawLineCode,
      activePattern.timeAnchors,
      beatsPerMeasure,
      !hasAnacrusis,
      activePattern.assignedLyricsText,
      extractProjectRawLyricsSource(project, activePattern),
      grammarVersion
    );
    const extractionOpts = resolveProjectExtractionOptions(project, activePattern);
    const trimStartSec = activeVariant?.trimStartSec ?? activePattern.trimStartSec ?? 0;
    const trimEndSec = activeVariant?.trimEndSec ?? activePattern.trimEndSec ?? (resolvedPCM.length / sampleRate);

    let cancelled = false;
    extractMelodicDataInWorker({
      rawPCM: resolvedPCM, sampleRate, bpm: effectiveBpm, timeSignature: project.timeSignature,
      measuresCount: activePattern.measuresCount, beatsPerMeasure, beatResolutions,
      hasAnacrusis, trimStartSec, trimEndSec, t1OffsetSec: rawT1,
      referencePitch: effectivePitch, referencePitchHz: extractionOpts.referencePitchHz,
      tonic: extractionOpts.tonic, scaleType: extractionOpts.scaleType, allowedPitchClasses: extractionOpts.allowedPitchClasses,
      vocalTuningCents: extractionOpts.vocalTuningCents,
      pitchShiftSemitones: activeVariant?.pitchShiftSemitones ?? 0,
      tessitura: activePattern.tessitura, vocalBounds: extractionOpts.vocalBounds,
      assignedLyricsText: activePattern.assignedLyricsText,
      timeAnchors: freshAnchors, lowCutEnabled: activeVariant?.lowCutEnabled ?? activePattern.lowCutEnabled ?? true,
      enableTonePolish: (activeVariant?.enableTonePolish ?? activePattern.enableTonePolish) !== false,
      referenceMidiNotes: activePattern.referenceMidiNotes, patternId: activePattern.id,
    }, { dedupeKey: `melodia_init_${activePattern.id}` }).then((res) => {
      if (cancelled) return;
      const preserveMidi = Boolean(activePattern.midiLocked && checkPatternHasMidi(activePattern));
      const fp = buildPatternAnalysisFingerprint({
        pcmLength: resolvedPCM.length, t1OffsetSec: rawT1 ?? res.canonicalT1Sec,
        trimStartSec, trimEndSec, vocalBounds: extractionOpts.vocalBounds, referencePitchHz: extractionOpts.referencePitchHz,
      });
      const packWithPhysicalBpm = { ...res.pack, metadata: { ...res.pack.metadata, bpm: effectiveBpm } };
      const anacSteps = preserveMidi ? (activePattern.anacrusisSteps || []) : res.anacrusisSteps;
      const mSteps = preserveMidi ? (activePattern.mainSteps || []) : res.mainSteps;
      const anchors = preserveMidi
        ? extractVocalSyllableAnchorsFromSteps({ anacrusisSteps: anacSteps, mainSteps: mSteps, hasAnacrusis, bpm: effectiveBpm, beatsPerMeasure, t1OffsetSec: res.canonicalT1Sec, beatResolutions })
        : res.vocalSyllableAnchors;
      updatePattern(activePattern.id, {
        recordedBpm: effectiveBpm,
        pack: packWithPhysicalBpm, rawAudioSamples: res.cleanPCM, rawPitchCurve: res.pitchCurve,
        pitchCurve: shiftPitchCurveBySemitones(res.pitchCurve, extractionOpts.vocalTuningCents / 100),
        timeAnchors: freshAnchors,
        anacrusisSteps: anacSteps,
        mainSteps: mSteps,
        ...(anchors.length > 0 ? { vocalSyllableAnchors: anchors } : {}),
        ...(!preserveMidi ? { initialAutoSnapshot: res.initialAutoSnapshot } : {}),
        grooveOffsetSec: res.grooveOffsetSec, alphaRubato: res.alphaRubato, analysisFingerprint: fp,
        hasCanonicalAlignment: true, isMidiInitialized: true, midiLocked: preserveMidi, correctedAudioSamples: null,
      }, { silent: true });
    }).catch((err) => { if (!isVocalDspCancelled(err)) console.warn('[LivretMelodia] Worker error:', err); });
    return () => { cancelled = true; };
  }, [hasAudio, resolvedPCM, isMelodiaReady, activePattern, activeVariant, project, sampleRate, updatePattern]);

  const pack = props.initialPack ?? activePattern.pack;
  if (!hasAudio && !pack) {
    return <div className="flex flex-col gap-3 w-full max-w-[96vw] 2xl:max-w-[1860px] mx-auto my-2"><AFitaCompassStrip /><TwinPatternsManagerBar /><MelodiaEmptyNotice /></div>;
  }
  if (!pack || !activePattern.rawAudioSamples) {
    return (
      <div className="flex flex-col gap-3 w-full max-w-[96vw] 2xl:max-w-[1860px] mx-auto my-2">
        <AFitaCompassStrip />
        <div className="cordel-card p-8 flex flex-col items-center justify-center text-center gap-2">
          <div className="w-8 h-8 rounded-full border-2 border-theme-accent border-t-transparent animate-spin" />
          <p className="text-xs font-mono text-[var(--cordel-secondary-text)]">Extraction du pitch et des briques MIDI en cours...</p>
        </div>
      </div>
    );
  }

  const beatsPerMeasure = getBeatsPerMeasure(project.timeSignature);
  const physicalDisplayBpm = resolvePatternRecordedBpm(activePattern, project.bpm, activeVariant);
  const beatDuration = 60 / physicalDisplayBpm;
  const measureDuration = beatsPerMeasure * beatDuration;
  const totalDurationSec = getPatternTotalDurationSec(activePattern.hasAnacrusis !== false, activePattern.measuresCount, measureDuration, 0.25, beatDuration);

  return (
    <div className="flex flex-col gap-3 w-full max-w-[96vw] 2xl:max-w-[1860px] mx-auto my-2">
      <TwinPatternsManagerBar />
      <ScaleProposalBanner proposal={scaleProposal} onApplyScale={handleApplyScale} onKeepUncertain={handleApplyScale} onDisengageFreeMode={() => { loadProject(applyDetectedScaleToProject(project, scaleProposal?.tonic || 'A', 'chromatic', scaleProposal?.referencePitch)); setScaleProposal(null); }} onDismiss={() => setScaleProposal(null)} />
      <LivretMelodiaWorkspace key={`${project.id}-${activePattern.id}-${(activePattern.referenceMidiNotes || []).join(',')}`} {...props} initialPack={pack} cleanPCM={activePattern.rawAudioSamples} sampleRate={sampleRate} totalDurationSec={totalDurationSec} beatsPerMeasure={beatsPerMeasure} measuresCount={activePattern.measuresCount} pitchCurve={activePattern.pitchCurve} outputDeviceId={selectedOutputDeviceId} pitchShiftSemitones={activeVariant?.pitchShiftSemitones ?? 0} onAnalyzeFullProjectScale={handleAnalyzeFullProjectScale} />
    </div>
  );
};
