/**
 * SlicerMultiSection.tsx — Orchestration multi-tranches par rôle (Puxador / Coro), grille métronome, Undo/Redo 12 pas et magnétisme (< 135 lignes).
 */
import React, { useState, useEffect, useCallback, useMemo } from 'react';
import type { DecodedAudioResult } from '../../utils/directAudioImporter';
import type { VocalPatternItem, VocalRole, ToadaProject } from '../../types/toadaProject.types';
import type { SliceSegment } from '../../types/slicerSegments.types';
import type { RoleReadinessCounts } from '../../utils/slicerSessionStore';
import { SlicerAudioEngine } from '../../audio/slicerAudioEngine';
import { detectVocalPhrases } from '../../audio/silenceDetector';
import { buildOrganizadorSlices, calculateInitialMasterGridOffsetSec, splitSliceSegment, mergeAdjacentSliceSegments, type SlicerGapMode } from '../../utils/slicerAlignmentHelper';
import { insertPauseInSlices, insertVocalSliceAt, shiftSliceAndFollowingByMeasures, reorderSlicesWithCascade, updatePauseMeasuresWithCascade, deleteSliceWithCascade } from '../../utils/slicerCascadeHelper';
import { syncProjectWithOrganizador } from '../../utils/toadaSyncService';
import { buildDetectedRmsSlices } from './slicerSingleExtractHelper';
import { freezeRecordedBpmOnProjectPatterns, isProjectDrivenBySequenciador } from '../../utils/sequenciadorMasterLock';
import { SlicerMultiSegmentToolbar } from './SlicerMultiSegmentToolbar';
import type { PostAssignBannerState } from './SlicerRoleSessionBar';
import { SlicerSegmentWaveform } from './SlicerSegmentWaveform';
import { SlicerSegmentList } from './SlicerSegmentList';
import { SlicerRepetitionTriageBanner } from './SlicerRepetitionTriageBanner';
import {
  analyzeSliceRepetitions,
  applyAutoTriageScoresToSegments,
  applyWinningTakeSelection,
  matchDetectedSlicesToConductorSlots,
} from '../../utils/slicerRepetitionTriageHelper';
import { Check, Loader2 } from 'lucide-react';
import { useLanguage } from '../../i18n/LanguageContext';

interface SlicerMultiSectionProps {
  project: ToadaProject; audio: DecodedAudioResult; segments: SliceSegment[]; patterns: VocalPatternItem[];
  defaultRole: VocalRole; roleCounts: RoleReadinessCounts; hasPuxadorMaster: boolean; hasCoroMaster: boolean;
  postAssignBanner?: PostAssignBannerState | null; onSelectRoleSession: (role: VocalRole) => void;
  onLoadRoleFile: (role: VocalRole) => void; onCloseModal?: () => void; isAssigning: boolean; assignProgressText?: string | null;
  engine: SlicerAudioEngine; initialGridOffsetSec?: number;
  canUndo?: boolean; canRedo?: boolean; undoCount?: number; redoCount?: number; onUndo?: () => void; onRedo?: () => void;
  onSegmentsChange: (segments: SliceSegment[], nextGridOffsetSec?: number) => void;
  onExecuteBatchAssign: (effectiveSlicerBpm?: number) => void; onProjectUpdate?: (p: ToadaProject) => void;
}
export const SlicerMultiSection: React.FC<SlicerMultiSectionProps> = ({
  project, audio, segments, onSegmentsChange, patterns, defaultRole, roleCounts,
  hasPuxadorMaster, hasCoroMaster, postAssignBanner, onSelectRoleSession, onLoadRoleFile, onCloseModal,
  isAssigning, assignProgressText, engine, initialGridOffsetSec,
  canUndo, canRedo, undoCount, redoCount, onUndo, onRedo, onExecuteBatchAssign, onProjectUpdate,
}) => {
  const { t } = useLanguage();
  const [selectedSegmentId, setSelectedSegmentId] = useState<string | null>(null), [playingSegmentId, setPlayingSegmentId] = useState<string | null>(null);
  const [playheadSec, setPlayheadSec] = useState(-1), [metronomeActive, setMetronomeActive] = useState(true);
  const [gridOffsetSec, setGridOffsetSec] = useState(initialGridOffsetSec ?? 0.1), [cascadeMove, setCascadeMove] = useState(true);
  const [gapMode, setGapMode] = useState<SlicerGapMode>('with_gaps'), [isSyncing, setIsSyncing] = useState(false);
  const [slicerBpm, setSlicerBpm] = useState(project.bpm || 88);
  const [prevInitOff, setPrevInitOff] = useState(initialGridOffsetSec);
  const [prevProjBpm, setPrevProjBpm] = useState(project.bpm);
  if (typeof initialGridOffsetSec === 'number' && initialGridOffsetSec !== prevInitOff) {
    setPrevInitOff(initialGridOffsetSec);
    setGridOffsetSec(initialGridOffsetSec);
  }
  if (project.bpm && project.bpm !== prevProjBpm) {
    setPrevProjBpm(project.bpm);
    setSlicerBpm(project.bpm);
  }
  const bpm = slicerBpm, beatDur = 60 / bpm, measureDur = beatDur * 4;
  useEffect(() => {
    if (metronomeActive) engine.setMetronome(true, slicerBpm, gridOffsetSec);
  }, [slicerBpm, metronomeActive, engine, gridOffsetSec]);
  const applyAlignment = useCallback((mode: SlicerGapMode, customOffset?: number) => {
    const detected = detectVocalPhrases(audio.pcm, audio.sampleRate);
    const effOff = typeof customOffset === 'number' ? customOffset : calculateInitialMasterGridOffsetSec(patterns, defaultRole, bpm, detected, project.slots, 4, audio.pcm, audio.sampleRate, mode);
    setGridOffsetSec(effOff);
    const rawSlices = buildOrganizadorSlices(patterns, defaultRole, bpm, detected, effOff, project.slots, audio.pcm, audio.sampleRate, mode);
    onSegmentsChange(applyAutoTriageScoresToSegments(rawSlices, { patterns, pcm: audio.pcm, sampleRate: audio.sampleRate, bpm }), effOff);
  }, [patterns, defaultRole, bpm, audio, project.slots, onSegmentsChange]);
  const handleGapModeChange = useCallback((nextMode: SlicerGapMode) => { setGapMode(nextMode); applyAlignment(nextMode, gridOffsetSec); }, [applyAlignment, gridOffsetSec]);

  const handleSyncOrganizador = async () => {
    setIsSyncing(true);
    try {
      const res = await syncProjectWithOrganizador(project, project.toadaMeta?.groupId);
      if (res) {
        const freshBpm = res.updatedProject.bpm || 88;
        const detected = detectVocalPhrases(audio.pcm, audio.sampleRate);
        const autoOff = calculateInitialMasterGridOffsetSec(res.updatedProject.patterns, defaultRole, freshBpm, detected, res.updatedProject.slots, 4, audio.pcm, audio.sampleRate, gapMode);
        setSlicerBpm(freshBpm); setGridOffsetSec(autoOff); if (metronomeActive) engine.setMetronome(true, freshBpm, autoOff);
        onProjectUpdate?.(res.updatedProject);
        onSegmentsChange(buildOrganizadorSlices(res.updatedProject.patterns, defaultRole, freshBpm, detected, autoOff, res.updatedProject.slots, audio.pcm, audio.sampleRate, gapMode), autoOff);
        window.dispatchEvent(new CustomEvent('app-toast', { detail: { type: 'success', message: res.toastMessage } }));
      }
    } finally { setIsSyncing(false); }
  };

  const handlePlaySegment = async (seg: SliceSegment) => {
    setSelectedSegmentId(seg.id);
    if (playingSegmentId === seg.id) { engine.stop(); setPlayingSegmentId(null); setPlayheadSec(-1); return; }
    engine.stop(); setPlayingSegmentId(seg.id);
    const sStart = Math.floor(seg.startSec * audio.sampleRate), sEnd = Math.floor(seg.endSec * audio.sampleRate);
    await engine.play({ pcm: audio.pcm.slice(sStart, sEnd), sampleRate: audio.sampleRate, loop: false, witnessClick: false, metronomeClick: metronomeActive, bpm, gridOffsetSec: gridOffsetSec - seg.startSec, targetPegsRelativeSec: [], onEnded: () => { setPlayingSegmentId(null); setPlayheadSec(-1); } });
  };

  useEffect(() => {
    if (!playingSegmentId) return;
    let req: number;
    const tick = () => { if (engine.getIsPlaying()) req = requestAnimationFrame(tick); else setPlayingSegmentId(null); };
    req = requestAnimationFrame(tick); return () => cancelAnimationFrame(req);
  }, [playingSegmentId, engine]);

  const getLivePlayheadSec = useCallback(() => {
    if (!playingSegmentId || !engine.getIsPlaying()) return playheadSec;
    const seg = segments.find((s) => s.id === playingSegmentId);
    return seg ? seg.startSec + engine.getCurrentPlayheadSec() : playheadSec;
  }, [playingSegmentId, engine, segments, playheadSec]);

  const triageAnalysis = useMemo(
    () => analyzeSliceRepetitions({ segments, patterns, pcm: audio.pcm, sampleRate: audio.sampleRate, bpm }),
    [segments, patterns, audio.pcm, audio.sampleRate, bpm]
  );
  const activeCount = triageAnalysis.effectiveAssignCount;
  const handleSelectWinningTake = useCallback(
    (patternId: string, sliceId: string) => {
      onSegmentsChange(applyWinningTakeSelection(segments, patternId, sliceId), gridOffsetSec);
    },
    [segments, onSegmentsChange, gridOffsetSec]
  );

  return (
    <div className="flex flex-col gap-2.5">
      <SlicerMultiSegmentToolbar
        segmentCount={segments.length} durationSec={audio.durationSec} bpm={bpm} gridOffsetSec={gridOffsetSec} metronomeActive={metronomeActive} cascadeMove={cascadeMove} isSyncing={isSyncing}
        gapMode={gapMode} onGapModeChange={handleGapModeChange}
        activeRole={defaultRole} roleCounts={roleCounts} hasPuxadorMaster={hasPuxadorMaster} hasCoroMaster={hasCoroMaster} postAssignBanner={postAssignBanner}
        canUndo={canUndo} canRedo={canRedo} undoCount={undoCount} redoCount={redoCount} onUndo={onUndo} onRedo={onRedo}
        onSelectRoleSession={onSelectRoleSession} onLoadRoleFile={onLoadRoleFile} onCloseModal={onCloseModal}
        onToggleMetronome={() => { const n = !metronomeActive; setMetronomeActive(n); engine.setMetronome(n, bpm, gridOffsetSec); }}
        onBpmChange={(nb) => {
          const det = detectVocalPhrases(audio.pcm, audio.sampleRate);
          const off = calculateInitialMasterGridOffsetSec(patterns, defaultRole, nb, det, project.slots, 4, audio.pcm, audio.sampleRate, gapMode);
          setSlicerBpm(nb);
          setGridOffsetSec(off);
          if (metronomeActive) engine.setMetronome(true, nb, off);
          onSegmentsChange(buildOrganizadorSlices(patterns, defaultRole, nb, det, off, project.slots, audio.pcm, audio.sampleRate, gapMode), off);
          if (!isProjectDrivenBySequenciador(project) && onProjectUpdate) {
            onProjectUpdate({
              ...project,
              bpm: nb,
              toadaMeta: project.toadaMeta ? { ...project.toadaMeta, bpmDefaut: nb } : project.toadaMeta,
              patterns: freezeRecordedBpmOnProjectPatterns(project.patterns || [], project.bpm),
            });
          }
        }}
        onNudgeOffset={(d) => { const nextOff = Math.max(0, Math.round((gridOffsetSec + d) * 100) / 100); applyAlignment(gapMode, nextOff); }} onToggleCascade={() => setCascadeMove((v) => !v)}
        onAlignOrganizador={() => applyAlignment(gapMode)} onSyncOrganizador={handleSyncOrganizador}
        onDetectSilences={() => onSegmentsChange(buildDetectedRmsSlices(audio, patterns, defaultRole, bpm, gridOffsetSec, project.slots), gridOffsetSec)}
        onAddSegment={() => onSegmentsChange(insertVocalSliceAt(segments, segments.length, 2, bpm, gridOffsetSec), gridOffsetSec)}
        onAddPauseSegment={() => onSegmentsChange(insertPauseInSlices(segments, segments.length, 1, bpm, gridOffsetSec), gridOffsetSec)}
        onClearSegments={() => onSegmentsChange([], gridOffsetSec)}
      />
      <SlicerSegmentWaveform
        pcm={audio.pcm} durationSec={audio.durationSec} segments={segments} selectedSegmentId={selectedSegmentId} playheadSec={playheadSec} getPlayheadSec={getLivePlayheadSec} isPlaying={Boolean(playingSegmentId)} bpm={bpm} gridOffsetSec={gridOffsetSec} cascadeMove={cascadeMove}
        onSegmentsChange={(s) => onSegmentsChange(s, gridOffsetSec)} onSelectSegment={setSelectedSegmentId} onSeek={setPlayheadSec} onGridOffsetChange={(off) => applyAlignment(gapMode, off)}
        onAddSegmentAtSec={(sec) => onSegmentsChange([...segments, { id: `seg-${Date.now()}`, startSec: sec, endSec: sec + 2 * measureDur, targetPatternId: 'ignore', measuresCount: 2, hasAnacrusis: true, hasTailBeat: true }], gridOffsetSec)}
      />
      <SlicerRepetitionTriageBanner
        triage={triageAnalysis}
        segments={segments}
        playingSegmentId={playingSegmentId}
        onPlaySegment={handlePlaySegment}
        onSelectWinningTake={handleSelectWinningTake}
      />
      <SlicerSegmentList
        segments={segments} patterns={patterns} playingSegmentId={playingSegmentId} selectedSegmentId={selectedSegmentId}
        triageAnalysis={triageAnalysis} onSelectWinningTake={handleSelectWinningTake}
        onSegmentsChange={(s) => onSegmentsChange(s, gridOffsetSec)} onSelectSegment={setSelectedSegmentId} onPlaySegment={handlePlaySegment}
        onSplitSegment={(segId) => { const target = segments.find((s) => s.id === segId); if (!target) return; const [s1, s2] = splitSliceSegment(target, (target.startSec + target.endSec) / 2, bpm, gridOffsetSec); onSegmentsChange(segments.flatMap((s) => (s.id === segId ? [s1, s2] : [s])), gridOffsetSec); }}
        onMergeSegment={(segId) => { const idx = segments.findIndex((s) => s.id === segId); if (idx < 0 || idx >= segments.length - 1) return; const merged = mergeAdjacentSliceSegments(segments[idx], segments[idx + 1], bpm, gridOffsetSec); onSegmentsChange([...segments.slice(0, idx), merged, ...segments.slice(idx + 2)], gridOffsetSec); }}
        onDeleteSegment={(id) => { const idx = segments.findIndex((s) => s.id === id); if (idx >= 0) onSegmentsChange(deleteSliceWithCascade(segments, idx, bpm, cascadeMove), gridOffsetSec); }}
        onMoveSegment={(fromIdx, toIdx) => onSegmentsChange(reorderSlicesWithCascade(segments, fromIdx, toIdx, bpm), gridOffsetSec)}
        onShiftMeasures={(idx, deltaM) => onSegmentsChange(shiftSliceAndFollowingByMeasures(segments, idx, deltaM, bpm), gridOffsetSec)}
        onInsertPauseBefore={(idx) => onSegmentsChange(insertPauseInSlices(segments, idx, 1, bpm, gridOffsetSec), gridOffsetSec)}
        onInsertSliceAfter={(idx) => onSegmentsChange(insertVocalSliceAt(segments, idx, 2, bpm, gridOffsetSec), gridOffsetSec)}
        onUpdatePauseMeasures={(idx, m) => onSegmentsChange(updatePauseMeasuresWithCascade(segments, idx, m, bpm), gridOffsetSec)}
        onPreAssign={(mode) => {
          onSegmentsChange(
            matchDetectedSlicesToConductorSlots({
              segments,
              patterns,
              slots: project.slots,
              roleFilter: mode,
              bpm,
              gridOffsetSec,
              pcm: audio.pcm,
              sampleRate: audio.sampleRate,
            }),
            gridOffsetSec
          );
        }}
      />
      <button type="button" onClick={() => onExecuteBatchAssign(slicerBpm)} disabled={isAssigning || activeCount === 0} className={`w-full sm:w-auto sm:min-w-[320px] self-end py-2.5 px-6 cordel-btn-primary flex items-center justify-center gap-2 text-xs font-black tracking-wider uppercase cursor-pointer transition-colors bg-emerald-700 hover:bg-emerald-600 text-white shadow-md ${activeCount === 0 ? 'opacity-50 cursor-not-allowed' : ''}`}>
        {isAssigning ? (<><Loader2 className="w-4 h-4 animate-spin text-[#f4ecd8]" /><span>{assignProgressText || t('slicerAssigningProgress')}</span></>) : (<><Check className="w-4 h-4 text-[#f4ecd8]" /><span>{t('slicerExecuteBatchAssignBtn', { count: activeCount })}</span></>)}
      </button>
    </div>
  );
};
