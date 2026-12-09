/**
 * MasterTakeSlicerModal.tsx — Modale Cordel du Banc de Découpe Multi-Blocs avec Undo/Redo local 12 pas (< 120 lignes).
 */
import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { useToadaProject } from '../../context/ToadaProjectContext';
import { useLanguage } from '../../i18n/LanguageContext';
import { decodeAudioFile, type DecodedAudioResult } from '../../utils/directAudioImporter';
import { SlicerAudioEngine } from '../../audio/slicerAudioEngine';
import { stopAllActiveAudioEngines } from '../../audio/sharedAudioContext';
import { executeBatchAssignAsync } from '../../utils/slicerBatchAssigner';
import { detectVocalPhrases } from '../../audio/silenceDetector';
import { buildOrganizadorSlices, calculateInitialMasterGridOffsetSec } from '../../utils/slicerAlignmentHelper';
import { applyAutoTriageScoresToSegments } from '../../utils/slicerRepetitionTriageHelper';
import { getRoleSlicerSession, setRoleSlicerSession, computeRoleReadinessCounts } from '../../utils/slicerSessionStore';
import { useArrayHistory } from '../../hooks/useArrayHistory';
import { registerUndoShortcutOverride } from '../../hooks/useGlobalUndoShortcuts';
import { useSlicerSingleController } from './useSlicerSingleController';
import type { SliceSegment } from '../../types/slicerSegments.types';
import type { VocalRole } from '../../types/toadaProject.types';
import { SlicerModeTabs, type SlicerWorkMode } from './SlicerModeTabs';
import { SlicerMultiSection } from './SlicerMultiSection';
import { SlicerSingleSection } from './SlicerSingleSection';
import { SlicerRoleSessionBar, type PostAssignBannerState } from './SlicerRoleSessionBar';
import { Upload, X } from 'lucide-react';

interface SlicerModalProps { isOpen: boolean; onClose: () => void; initialAudio?: DecodedAudioResult | null; defaultRole?: VocalRole; }

export const MasterTakeSlicerModal: React.FC<SlicerModalProps> = ({ isOpen, onClose, initialAudio, defaultRole = 'puxador' }) => {
  const { project, addPattern, updatePattern, loadProject } = useToadaProject(), { t } = useLanguage();
  const [mode, setMode] = useState<SlicerWorkMode>('multi'), [activeRole, setActiveRole] = useState<VocalRole>(defaultRole);
  const [audio, setAudio] = useState<DecodedAudioResult | null>(null);
  const { items: segments, setItems: pushSegments, resetItems: resetSegments, undo: undoSlices, redo: redoSlices, canUndo: canUndoSlices, canRedo: canRedoSlices, undoCount: sliceUndoCount, redoCount: sliceRedoCount } = useArrayHistory<SliceSegment>(12);
  const [isAssigning, setIsAssigning] = useState(false), [assignProgress, setAssignProgress] = useState<{ current: number; total: number } | null>(null);
  const [gridOffsetSec, setGridOffsetSec] = useState(0.1), [postAssignBanner, setPostAssignBanner] = useState<PostAssignBannerState | null>(null);
  const engine = useMemo(() => new SlicerAudioEngine(), []), fileInputRef = useRef<HTMLInputElement>(null), pendingLoadRoleRef = useRef<VocalRole>(defaultRole);
  const single = useSlicerSingleController({ project, audio, defaultRole, engine, addPattern, updatePattern });
  const roleCounts = useMemo(() => computeRoleReadinessCounts(project.patterns), [project.patterns]);
  const hasPuxadorMaster = Boolean(getRoleSlicerSession(project.id, 'puxador')), hasCoroMaster = Boolean(getRoleSlicerSession(project.id, 'coro'));

  const loadAudioWithAutoSlices = useCallback((aud: DecodedAudioResult, targetRole: VocalRole) => {
    setActiveRole(targetRole); setPostAssignBanner(null); setAudio(aud); single.resetForLoadedAudio(aud, targetRole);
    const detected = detectVocalPhrases(aud.pcm, aud.sampleRate), autoOff = calculateInitialMasterGridOffsetSec(project.patterns, targetRole, project.bpm || 88, detected, project.slots, 4, aud.pcm, aud.sampleRate, 'with_gaps');
    const rawSegs = buildOrganizadorSlices(project.patterns, targetRole, project.bpm || 88, detected, autoOff, project.slots, aud.pcm, aud.sampleRate);
    const nextSegs = applyAutoTriageScoresToSegments(rawSegs, { patterns: project.patterns, pcm: aud.pcm, sampleRate: aud.sampleRate, bpm: project.bpm || 88 });
    setGridOffsetSec(autoOff); resetSegments(nextSegs); setRoleSlicerSession(project.id, targetRole, { audio: aud, segments: nextSegs, gridOffsetSec: autoOff });
  }, [project.id, project.patterns, project.bpm, project.slots, resetSegments, single]);

  const handleSelectRoleSession = useCallback((targetRole: VocalRole) => {
    engine.stop(); single.setIsPlaying(false); setActiveRole(targetRole); single.setRole(targetRole);
    const saved = getRoleSlicerSession(project.id, targetRole);
    if (saved) { setAudio(saved.audio); resetSegments(saved.segments); setGridOffsetSec(saved.gridOffsetSec); } else { setAudio(null); resetSegments([]); }
  }, [engine, project.id, resetSegments, single]);

  const handleLoadRoleFile = useCallback((targetRole: VocalRole) => {
    pendingLoadRoleRef.current = targetRole; setActiveRole(targetRole); single.setRole(targetRole);
    if (fileInputRef.current) { fileInputRef.current.value = ''; fileInputRef.current.click(); }
  }, [single]);

  const handleSegmentsChange = useCallback((nextSegs: SliceSegment[], nextOff?: number) => {
    const effOff = typeof nextOff === 'number' ? nextOff : gridOffsetSec;
    pushSegments(nextSegs); if (typeof nextOff === 'number') setGridOffsetSec(nextOff);
    if (audio) setRoleSlicerSession(project.id, activeRole, { audio, segments: nextSegs, gridOffsetSec: effOff });
  }, [audio, activeRole, gridOffsetSec, project.id, pushSegments]);

  useEffect(() => { if (isOpen && audio) setRoleSlicerSession(project.id, activeRole, { audio, segments, gridOffsetSec }); }, [isOpen, audio, activeRole, gridOffsetSec, project.id, segments]);
  useEffect(() => {
    if (!isOpen || !audio || mode !== 'multi') return;
    return registerUndoShortcutOverride({ undo: undoSlices, redo: redoSlices });
  }, [isOpen, audio, mode, undoSlices, redoSlices]);

  useEffect(() => {
    if (!isOpen) return;
    stopAllActiveAudioEngines('slicer-player');
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      if (initialAudio && (!audio || audio.pcm !== initialAudio.pcm)) {
        loadAudioWithAutoSlices(initialAudio, defaultRole);
        return;
      }
      if (!audio) {
        const saved = getRoleSlicerSession(project.id, activeRole) ?? getRoleSlicerSession(project.id, defaultRole);
        if (saved) { setAudio(saved.audio); resetSegments(saved.segments); setGridOffsetSec(saved.gridOffsetSec); }
      }
    });
    return () => { cancelled = true; };
  }, [isOpen, initialAudio, audio, activeRole, defaultRole, project.id, loadAudioWithAutoSlices, resetSegments]);
  useEffect(() => () => { engine.stop(); }, [engine]);

  const handleBatchAssign = async (effectiveSlicerBpm?: number) => {
    if (!audio || isAssigning) return;
    setIsAssigning(true); setAssignProgress(null);
    try {
      const res = await executeBatchAssignAsync({ project, masterPCM: audio.pcm, sampleRate: audio.sampleRate, segments, slicerBpm: effectiveSlicerBpm, loadProject, onProgress: (current, total) => setAssignProgress({ current, total }) });
      window.dispatchEvent(new CustomEvent('app-toast', { detail: { message: t('slicerAssignSuccessToast', { count: res.processedCount }), type: 'success' } }));
      const nextCounts = computeRoleReadinessCounts(res.updatedProject.patterns), otherRole: VocalRole = activeRole === 'puxador' ? 'coro' : 'puxador';
      const otherTotal = otherRole === 'coro' ? nextCounts.coroTotalCount : nextCounts.puxTotalCount, otherReady = otherRole === 'coro' ? nextCounts.coroRecordedCount : nextCounts.puxRecordedCount;
      if (otherTotal > 0 && otherReady < otherTotal) setPostAssignBanner({ assignedRole: activeRole, assignedCount: res.processedCount, nextRole: otherRole });
      else { setPostAssignBanner(null); onClose(); }
    } finally { setIsAssigning(false); setAssignProgress(null); }
  };

  if (!isOpen) return null;
  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4">
      <div className="w-full max-w-5xl cordel-card flex flex-col gap-3 p-3 sm:p-4 text-theme-ink max-h-[95vh] overflow-y-auto cordel-scrollbar rounded">
        <div className="flex items-center justify-between border-b border-theme-border/60 pb-2">
          <h2 className="text-sm sm:text-base font-black tracking-widest uppercase m-0 text-theme-wood">{t('slicerModalTitle')}</h2>
          <button type="button" onClick={onClose} className="p-1 cordel-card-sm hover:bg-red-500/10 cursor-pointer rounded"><X className="w-4 h-4" /></button>
        </div>
        {!audio ? (
          <div className="flex flex-col gap-3">
            <SlicerRoleSessionBar activeRole={activeRole} counts={roleCounts} hasPuxadorMaster={hasPuxadorMaster} hasCoroMaster={hasCoroMaster} postAssignBanner={postAssignBanner} onSelectRoleSession={handleSelectRoleSession} onLoadRoleFile={handleLoadRoleFile} onCloseModal={onClose} />
            <div onClick={() => handleLoadRoleFile(activeRole)} className="border-2 border-dashed border-[var(--cordel-border-panel)] rounded p-8 flex flex-col items-center justify-center gap-2 cursor-pointer hover:bg-[var(--cordel-subcard-bg)]">
              <Upload className="w-8 h-8 text-theme-accent animate-bounce" /><span className="font-bold text-sm text-center">{activeRole === 'puxador' ? t('slicerDropPuxadorMaster') : t('slicerDropCoroMaster')}</span><span className="text-xs text-theme-ink/60 text-center">{t('slicerDropzoneSub')}</span>
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-2.5">
            <SlicerModeTabs mode={mode} onModeChange={setMode} />
            {mode === 'multi' ? (
              <SlicerMultiSection project={project} audio={audio} segments={segments} onSegmentsChange={handleSegmentsChange} patterns={project.patterns} defaultRole={activeRole} roleCounts={roleCounts} hasPuxadorMaster={hasPuxadorMaster} hasCoroMaster={hasCoroMaster} postAssignBanner={postAssignBanner} canUndo={canUndoSlices} canRedo={canRedoSlices} undoCount={sliceUndoCount} redoCount={sliceRedoCount} onUndo={undoSlices} onRedo={redoSlices} onSelectRoleSession={handleSelectRoleSession} onLoadRoleFile={handleLoadRoleFile} onCloseModal={onClose} isAssigning={isAssigning} assignProgressText={assignProgress ? t('slicerAnalyzingStepProgress', assignProgress) : null} onExecuteBatchAssign={handleBatchAssign} engine={engine} onProjectUpdate={loadProject} initialGridOffsetSec={gridOffsetSec} />
            ) : (
              <SlicerSingleSection audio={audio} patterns={project.patterns} trimIn={single.trimIn} trimOut={single.trimOut} beatPegs={single.beatPegs} targetPegs={single.targetPegs} playheadSec={-1} getPlayheadSec={() => (single.isPlaying && engine.getIsPlaying() ? single.trimIn + engine.getCurrentPlayheadSec() : -1)} isPlaying={single.isPlaying} loop={single.loop} witnessClick={single.witnessClick} phraseBpm={single.phraseBpm} warpPct={single.warpPct} measures={single.measures} hasAnacrusis={single.hasAnacrusis} role={single.role} patternName={single.patternName} targetPatternId={single.targetPatternId} isExtracting={single.isExtracting} lastExtracted={single.lastExtracted} onTrimChange={(s, e) => { single.setTrimIn(s); single.setTrimOut(e); }} onPegsChange={single.setBeatPegs} onTogglePlay={single.handleSinglePlay} onToggleLoop={() => { const n = !single.loop; single.setLoop(n); engine.setLoop(n); }} onToggleWitnessClick={() => { const n = !single.witnessClick; single.setWitnessClick(n); engine.setWitnessClick(n); }} onPlantPeg={() => { const cur = single.isPlaying && engine.getIsPlaying() ? single.trimIn + engine.getCurrentPlayheadSec() : single.trimIn + 0.1; single.setBeatPegs((p) => [...p, cur].filter((x) => x >= single.trimIn && x <= single.trimOut).sort((a, b) => a - b)); }} onClearPegs={() => single.setBeatPegs([])} onBpmNudge={(d) => single.setCustomBpm(Math.max(30, Math.min(240, single.phraseBpm + d)))} onWarpPctChange={single.setWarpPct} onMeasuresChange={single.setMeasures} onHasAnacrusisChange={single.setHasAnacrusis} onTargetPatternChange={single.setTargetPatternId} onRoleChange={single.setRole} onNameChange={single.setPatternName} onExtract={single.handleSingleExtract} />
            )}
          </div>
        )}
        <input ref={fileInputRef} type="file" accept="audio/*" onChange={async (e) => { const f = e.target.files?.[0]; if (f) loadAudioWithAutoSlices(await decodeAudioFile(f), pendingLoadRoleRef.current); }} className="hidden" />
      </div>
    </div>
  );
};
