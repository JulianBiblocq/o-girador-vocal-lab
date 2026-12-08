/**
 * PianoRollEditor.tsx — Éditeur Piano Roll VariAudio avec clavier gauche 64px sticky (`PianoRollStickyKeysCanvas`),
 * zoom ancré sur la barre de lecture (`usePianoRollViewport`) et Bandeau Inférieur Épinglé (< 142 lignes).
 */
import React, { useRef, useState, useEffect, useLayoutEffect, useMemo, useCallback } from 'react';
import type { PitchCurvePoint, VocalStepData, MelodyneRegion } from '../../types/vocalPack.types';
import type { ScaleType } from '../../audio/scaleQuantizer';
import type { PatternHarmonyGrid } from '../../types/harmony.types';
import type { EffectiveVocalBounds } from '../../utils/ambitusStorage';
import { calculateTessitura } from '../../utils/noteUtils';
import { formatMidiNoteLabel, shouldPreferFlatsForScale } from '../../utils/enharmonicNoteFormatter';
import { getPatternT1OffsetSec } from '../../utils/anacrusisTimingHelper';
import { sanitizeVocalStepsInvariants } from '../../utils/vocalStepInvariants';
import { useLanguage } from '../../i18n/LanguageContext';
import { PianoRollToolbar } from './PianoRollToolbar';
import {
  KEYBOARD_WIDTH,
  DEFAULT_ROW_HEIGHT,
  DEFAULT_ROW_HEIGHT_PRESET,
  PIANO_ROLL_ROW_HEIGHT_PRESETS,
  type PianoRollRowHeightPreset,
} from './pianoRollKeyboardMetrics';
import { PianoRollStickyKeysCanvas } from './PianoRollStickyKeysCanvas'; import { usePianoRollViewport } from './usePianoRollViewport';
import { PianoRollCanvas } from './PianoRollCanvas'; import { PianoRollStickyHeader } from './PianoRollStickyHeader';
import { FloatingSyllableInput } from './FloatingSyllableInput'; import { PianoRollSyllablesRow } from './PianoRollSyllablesRow';
import { BeatRhythmPresetBar } from './BeatRhythmPresetBar'; import { PianoRollContextMenu } from './PianoRollContextMenu';
import { UncertainNotesResolverBar } from './UncertainNotesResolverBar'; import { ChordGridBar } from '../common/ChordGridBar';
import { Piano, Drum } from 'lucide-react';
import type { PianoRollTool } from './pianoRollInteractions';

export interface PianoRollEditorProps {
  allSteps: VocalStepData[]; pitchCurve: PitchCurvePoint[]; rawPitchCurve?: PitchCurvePoint[]; unshiftedPitchCurve?: PitchCurvePoint[];
  rawPCM?: Float32Array; sampleRate?: number; vocalBounds?: Partial<EffectiveVocalBounds>;
  referenceMidiNotes?: number[] | null; grooveOffsetSec?: number; alphaRubato?: number; referencePitchHz?: number;
  vocalTuningCents?: number; scaleLockEnabled?: boolean; scaleBannerSlot?: React.ReactNode;
  scaleBannerOpen?: boolean; pendingScaleConfirmation?: boolean;
  onToggleScaleBanner?: () => void; onQuickToggleChromatic?: () => void;
  totalDurationSec: number; anacrusisDurationSec: number; beatsPerMeasure: number; beatResolutions: number[];
  seekStartSec: number; isPlaying: boolean; tonic: string; scaleType: ScaleType; smoothingLevel: number;
  canUndo?: boolean; canRedo?: boolean; historyCount?: number; regions?: MelodyneRegion[]; selectedRegionId?: string | null;
  activeTool?: PianoRollTool; onSelectTool?: (tool: PianoRollTool) => void;
  foldNotesView?: boolean; onToggleFoldNotes?: (folded: boolean) => void; onApplyFoldToAllPatterns?: (folded: boolean) => void;
  alignedPatternsCount?: number; totalPatternsCount?: number; hasAnacrusis?: boolean; bpm?: number; t1OffsetSec?: number; measuresCount?: number;
  getPlayheadSec?: () => number; onSeek: (sec: number) => void; onUndo?: () => void; onRedo?: () => void;
  onSetTonic: (t: string) => void; onSetScaleType: (st: ScaleType) => void; onSetSmoothingLevel: (lvl: number) => void;
  onUpdateSteps: (newSteps: VocalStepData[], commit?: boolean) => void; onPlayNotePreview: (midi: number, durationSec?: number) => void;
  onSnapToGreenLine?: () => void; onAnalyzeFullSongMelody?: () => void; onReExtractNotes?: () => void; onSimplifyMelody?: () => void; onWeldSelected?: () => void;
  globalVariAudioPct?: number; onChangeGlobalVariAudioPct?: (pct: number) => void; onPurgeVariAudio?: () => void;
  onSelectRegion?: (id: string | null) => void; onAddRegion?: (start: number, end: number) => void;
  onUpdateRegionBounds?: (id: string, start: number, end: number) => void; onDeleteSelectedRegion?: () => void;
  selectedStepIdx?: number | null; onSelectStep?: (idx: number | null) => void; onBrickMoved?: (rootIdx: number, newSteps: VocalStepData[]) => void;
  harmonyGrid?: PatternHarmonyGrid; onUpdateHarmonyGrid?: (grid: PatternHarmonyGrid) => void; showChordGrid?: boolean;
  pitchShiftSemitones?: number; allowedPitchClasses?: Set<number> | null; readOnly?: boolean; patternId?: string;
}

export const ROW_HEIGHT = DEFAULT_ROW_HEIGHT, NOTES_VIEWPORT_HEIGHT = 420, FOLDED_RHYTHM_HEIGHT = 96;

export const PianoRollEditor: React.FC<PianoRollEditorProps> = (p) => {
  const { t, language } = useLanguage();
  const notesScrollRef = useRef<HTMLDivElement>(null), keysTranslateRef = useRef<HTMLDivElement>(null);
  const hoveredMidiRef = useRef<number | null>(null), redrawKeysRef = useRef<(() => void) | null>(null), lastCenteredKeyRef = useRef('');
  const pendingRowScrollTopRef = useRef<number | null>(null);
  const [baseWidth, setBaseWidth] = useState(640), [sbGutter, setSbGutter] = useState(0), [internalTool, setInternalTool] = useState<PianoRollTool>('pointer');
  const [rowHeightPreset, setRowHeightPreset] = useState<PianoRollRowHeightPreset>(DEFAULT_ROW_HEIGHT_PRESET);
  const rowHeight = PIANO_ROLL_ROW_HEIGHT_PRESETS[rowHeightPreset];
  const activeTool = p.activeTool ?? internalTool, setActiveTool = p.onSelectTool ?? setInternalTool;
  const [palettePos, setPalettePos] = useState<{ x: number; y: number } | null>(null);
  const [textInput, setTextInput] = useState<{ stepIndex: number; rect: { x: number; y: number; w: number; h: number } } | null>(null);
  const isFolded = Boolean(p.foldNotesView), hasAnac = p.hasAnacrusis !== false;
  const beatDur = 60 / (p.bpm || 88), subdivPerBeat = p.beatResolutions?.[0] || 4, stepDurSec = beatDur / subdivPerBeat;
  const t1OffsetSec = p.t1OffsetSec ?? getPatternT1OffsetSec(hasAnac, p.beatsPerMeasure * beatDur);
  const tGridStart = hasAnac ? t1OffsetSec - p.beatsPerMeasure * beatDur : t1OffsetSec;
  const { isPlaying, getPlayheadSec, seekStartSec, allSteps, onUpdateSteps } = p;
  const handleSanitizedUpdateSteps = useCallback((nextSteps: VocalStepData[], commit?: boolean) => onUpdateSteps(sanitizeVocalStepsInvariants(nextSteps), commit), [onUpdateSteps]);
  const gridDurSec = Math.max(1, allSteps.length > 0 ? allSteps.length : Math.round(p.totalDurationSec / stepDurSec)) * stepDurSec;
  const resolvePlayheadSec = useCallback(() => (isPlaying && getPlayheadSec && getPlayheadSec() > 0.001 ? getPlayheadSec() : seekStartSec), [isPlaying, getPlayheadSec, seekStartSec]);
  const { zoomLevel, gridWidth, scrollContainerRef, setZoomAnchoredOnPlayhead, syncScrolledXAttr } = usePianoRollViewport({
    baseWidth, leftKeyWidth: KEYBOARD_WIDTH, tGridStart, gridDurationSec: gridDurSec, resolvePlayheadSec,
  });
  const syncKeysVertical = useCallback(() => {
    if (keysTranslateRef.current && notesScrollRef.current) keysTranslateRef.current.style.transform = `translate3d(0, ${-notesScrollRef.current.scrollTop}px, 0)`;
  }, []);

  useEffect(() => {
    const el = scrollContainerRef.current; if (!el) return;
    const syncW = (w: number) => {
      const sbw = notesScrollRef.current && !isFolded ? Math.max(0, notesScrollRef.current.offsetWidth - notesScrollRef.current.clientWidth) : 0;
      setSbGutter(sbw); setBaseWidth(Math.max(320, Math.floor(w) - KEYBOARD_WIDTH - sbw));
    };
    syncW(el.clientWidth);
    const obs = new ResizeObserver(([e]) => { if (e) syncW(e.contentRect.width); });
    obs.observe(el); return () => obs.disconnect();
  }, [isFolded, scrollContainerRef]);

  const activeMidis = useMemo(() => p.allSteps.filter((s) => s.active && (s.midiNumber ?? 0) > 0).map((s) => s.midiNumber as number), [p.allSteps]);
  const { minMidi, maxMidi } = useMemo(() => calculateTessitura(activeMidis), [activeMidis]);
  const canvasHeight = isFolded ? FOLDED_RHYTHM_HEIGHT : Math.max(1, maxMidi - minMidi + 1) * rowHeight;
  const totalTrackW = KEYBOARD_WIDTH + gridWidth + (isFolded ? 0 : sbGutter);
  const selectedMidi = p.selectedStepIdx !== null && p.selectedStepIdx !== undefined ? (p.allSteps[p.selectedStepIdx]?.midiNumber ?? null) : null;
  const effScaleType: ScaleType = p.scaleLockEnabled === false ? 'chromatic' : p.scaleType;
  const preferFlats = useMemo(() => shouldPreferFlatsForScale(p.tonic, effScaleType), [p.tonic, effScaleType]);

  const handleChangeRowHeightPreset = useCallback((nextPreset: PianoRollRowHeightPreset) => {
    const nextRowH = PIANO_ROLL_ROW_HEIGHT_PRESETS[nextPreset];
    const el = notesScrollRef.current;
    if (el && !isFolded && nextRowH !== rowHeight) {
      const vpH = el.clientHeight || NOTES_VIEWPORT_HEIGHT;
      const centerRow = (el.scrollTop + vpH * 0.5) / rowHeight;
      pendingRowScrollTopRef.current = Math.max(0, Math.round(centerRow * nextRowH - vpH * 0.5));
    }
    setRowHeightPreset(nextPreset);
  }, [isFolded, rowHeight]);

  useLayoutEffect(() => {
    const el = notesScrollRef.current;
    if (el && pendingRowScrollTopRef.current !== null && !isFolded) {
      el.scrollTop = pendingRowScrollTopRef.current;
      pendingRowScrollTopRef.current = null;
      syncKeysVertical();
    }
  }, [rowHeight, isFolded, syncKeysVertical]);

  useEffect(() => {
    if (isFolded) return;
    const el = notesScrollRef.current, key = `${p.patternId || ''}_${minMidi}_${maxMidi}`;
    if (!el || lastCenteredKeyRef.current === key) return;
    const curveMidis = (p.rawPitchCurve?.length ? p.rawPitchCurve : p.pitchCurve).filter((pt) => pt.midiFloat >= 36 && pt.midiFloat <= 96).map((pt) => pt.midiFloat);
    const pool = activeMidis.length > 0 ? activeMidis : curveMidis;
    if (!pool.length) return;
    el.scrollTop = Math.max(0, Math.round((maxMidi - (Math.min(...pool) + Math.max(...pool)) / 2) * rowHeight + rowHeight / 2 - (el.clientHeight || NOTES_VIEWPORT_HEIGHT) / 2));
    syncKeysVertical(); lastCenteredKeyRef.current = key;
  }, [isFolded, p.patternId, activeMidis, p.rawPitchCurve, p.pitchCurve, minMidi, maxMidi, rowHeight, syncKeysVertical]);

  const handleConfirmText = useCallback((text: string, jumpNext: boolean) => {
    if (!textInput) return;
    const cur = textInput.stepIndex, nextSteps = allSteps.map((st, i) => (i === cur ? { ...st, syllable: text } : st));
    handleSanitizedUpdateSteps(nextSteps);
    const nextActive = jumpNext ? nextSteps.findIndex((st, i) => i > cur && st.active && st.note !== '───') : -1;
    if (nextActive !== -1) {
      const stepW = gridWidth / nextSteps.length;
      setTextInput({ stepIndex: nextActive, rect: { x: nextActive * stepW, y: isFolded ? 29 : (maxMidi - (nextSteps[nextActive].midiNumber ?? 60)) * rowHeight, w: stepW * 2, h: rowHeight } });
    } else setTextInput(null);
  }, [textInput, allSteps, gridWidth, isFolded, maxMidi, rowHeight, handleSanitizedUpdateSteps]);

  return (
    <div className="flex flex-col gap-2 w-full">
      {!p.readOnly && (<PianoRollToolbar activeTool={activeTool} onSelectTool={setActiveTool} zoomLevel={zoomLevel} onSetZoom={setZoomAnchoredOnPlayhead} foldNotesView={isFolded} onToggleFoldNotes={p.onToggleFoldNotes} onApplyFoldToAllPatterns={p.onApplyFoldToAllPatterns} alignedPatternsCount={p.alignedPatternsCount} totalPatternsCount={p.totalPatternsCount} canUndo={p.canUndo} canRedo={p.canRedo} historyCount={p.historyCount} onUndo={p.onUndo} onRedo={p.onRedo} onSnapToGreenLine={p.onSnapToGreenLine} onAnalyzeFullSongMelody={p.onAnalyzeFullSongMelody} onReExtractNotes={p.onReExtractNotes} globalVariAudioPct={p.globalVariAudioPct} onChangeGlobalVariAudioPct={p.onChangeGlobalVariAudioPct} onPurgeVariAudio={p.onPurgeVariAudio} tonic={p.tonic} scaleType={p.scaleType} scaleLockEnabled={p.scaleLockEnabled} vocalTuningCents={p.vocalTuningCents} scaleBannerOpen={p.scaleBannerOpen} pendingScaleConfirmation={p.pendingScaleConfirmation} onToggleScaleBanner={p.onToggleScaleBanner} onQuickToggleChromatic={p.onQuickToggleChromatic} rowHeightPreset={rowHeightPreset} onChangeRowHeightPreset={handleChangeRowHeightPreset} />)}
      {!p.readOnly && p.scaleBannerSlot}
      {!p.readOnly && !isFolded && (<UncertainNotesResolverBar allSteps={p.allSteps} hasAnacrusis={p.hasAnacrusis} beatsPerMeasure={p.beatsPerMeasure} resPerBeat={subdivPerBeat} tonic={p.tonic} scaleType={effScaleType} preferFlats={preferFlats} onUpdateSteps={handleSanitizedUpdateSteps} onPlayNotePreview={p.onPlayNotePreview} />)}
      <div className="flex items-center justify-between text-[11px] font-mono px-1">
        <span className="font-bold text-theme-accent flex items-center gap-1.5">{isFolded ? <Drum className="w-3.5 h-3.5" /> : <Piano className="w-3.5 h-3.5" />}<span>{isFolded ? (language === 'br' ? `PISTA RÍTMICA (NOTAS RECOLHIDAS • ${zoomLevel.toFixed(1)}x)` : `PISTE RYTHMIQUE (NOTES REPLIÉES • ${zoomLevel.toFixed(1)}x)`) : `PIANO ROLL • ${formatMidiNoteLabel(minMidi, preferFlats)} ➔ ${formatMidiNoteLabel(maxMidi, preferFlats)} (${zoomLevel.toFixed(1)}x)`}</span></span>
        <span className="text-[10px] text-theme-ink/70 hidden sm:inline">{p.readOnly ? t('rulerClickSeekHint') : isFolded ? t('pianoRollFoldedHelpHint') : t('pianoRollDirectHelpHint')}</span>
      </div>
      <div ref={scrollContainerRef} onScroll={syncScrolledXAttr} className="w-full cordel-card overflow-x-auto overflow-y-hidden cordel-scrollbar rounded">
        <div style={{ width: `${totalTrackW}px` }} className="flex flex-col">
          {p.showChordGrid && p.onUpdateHarmonyGrid && <ChordGridBar harmonyGrid={p.harmonyGrid} measuresCount={p.measuresCount || 2} beatsPerMeasure={p.beatsPerMeasure} hasAnacrusis={p.hasAnacrusis} onUpdateGrid={p.onUpdateHarmonyGrid} readOnly={p.readOnly} alignedGridWidth={gridWidth} keyboardOffsetPx={KEYBOARD_WIDTH} />}
          <PianoRollStickyHeader gridWidth={gridWidth} beatsPerMeasure={p.beatsPerMeasure} totalDurationSec={p.totalDurationSec} anacrusisDurationSec={p.anacrusisDurationSec} seekStartSec={p.seekStartSec} isPlaying={p.isPlaying} hasAnacrusis={p.hasAnacrusis} bpm={p.bpm} t1OffsetSec={t1OffsetSec} allSteps={p.allSteps} getPlayheadSec={p.getPlayheadSec} onSeek={p.onSeek} />
          <div className={`flex items-stretch relative ${isFolded ? '' : 'min-h-[380px] h-[380px] lg:h-[500px]'}`} style={{ width: `${totalTrackW}px`, ...(isFolded ? { height: `${FOLDED_RHYTHM_HEIGHT}px` } : {}) }}>
            <div onWheel={(e) => { if (!e.ctrlKey && !e.metaKey && notesScrollRef.current) notesScrollRef.current.scrollTop += e.deltaY; }} className="pianoroll-sticky-left sticky left-0 z-20 shrink-0 w-[64px] h-full overflow-hidden bg-[var(--cordel-panel)] border-r-2 border-[var(--cordel-border-panel)]">
              {isFolded ? (<div className="w-full h-full flex flex-col items-center justify-center gap-0.5 text-[8px] font-mono font-bold text-[#9a3412] dark:text-amber-300 uppercase"><span>{language === 'br' ? 'DURAÇÃO' : 'TENUES'}</span><span className="opacity-70">{language === 'br' ? '& VOZ' : '& VOIX'}</span></div>)
                : (<div ref={keysTranslateRef} className="will-change-transform"><PianoRollStickyKeysCanvas minMidi={minMidi} maxMidi={maxMidi} rowHeight={rowHeight} allSteps={p.allSteps} isPlaying={p.isPlaying} seekStartSec={p.seekStartSec} getPlayheadSec={p.getPlayheadSec} hasAnacrusis={hasAnac} t1OffsetSec={t1OffsetSec} bpm={p.bpm} beatsPerMeasure={p.beatsPerMeasure} beatResolutions={p.beatResolutions} selectedMidi={selectedMidi} externalHoveredMidiRef={hoveredMidiRef} redrawRef={redrawKeysRef} allowedPitchClasses={p.allowedPitchClasses} tonic={p.tonic} scaleType={effScaleType} preferFlats={preferFlats} onPlayNote={p.onPlayNotePreview} /></div>)}
            </div>
            <div ref={notesScrollRef} onScroll={syncKeysVertical} className="relative shrink-0 h-full overflow-y-auto overflow-x-hidden cordel-scrollbar" style={{ width: `${gridWidth + (isFolded ? 0 : sbGutter)}px` }}>
              <div className="relative" style={{ width: `${gridWidth}px`, height: `${canvasHeight}px` }}>
                <PianoRollCanvas {...p} onUpdateSteps={handleSanitizedUpdateSteps} scaleType={effScaleType} preferFlats={preferFlats} foldNotesView={isFolded} t1OffsetSec={t1OffsetSec} readOnly={p.readOnly} width={gridWidth} height={canvasHeight} minMidi={minMidi} maxMidi={maxMidi} rowHeight={rowHeight} activeTool={activeTool} onHoverMidiChange={(m) => { if (hoveredMidiRef.current !== m) { hoveredMidiRef.current = m; redrawKeysRef.current?.(); } }} onOpenContextMenu={(x, y) => setPalettePos({ x, y })} onOpenTextInput={(idx, rect) => setTextInput({ stepIndex: idx, rect })} />
                {textInput && (<FloatingSyllableInput initialText={p.allSteps[textInput.stepIndex]?.syllable ?? ''} x={textInput.rect.x} y={textInput.rect.y} width={textInput.rect.w} height={textInput.rect.h} onConfirm={handleConfirmText} onCancel={() => setTextInput(null)} />)}
              </div>
            </div>
          </div>
          <PianoRollSyllablesRow allSteps={p.allSteps} gridWidth={gridWidth} readOnly={p.readOnly} onUpdateSteps={handleSanitizedUpdateSteps} />
          <BeatRhythmPresetBar allSteps={p.allSteps} gridWidth={gridWidth} resPerBeat={subdivPerBeat} readOnly={p.readOnly} pitchCurve={p.unshiftedPitchCurve?.length ? p.unshiftedPitchCurve : (p.rawPitchCurve?.length ? p.rawPitchCurve : p.pitchCurve)} rawPCM={p.rawPCM} sampleRate={p.sampleRate} gridStartSec={tGridStart} stepDurationSec={stepDurSec} beatDurationSec={beatDur} t1OffsetSec={t1OffsetSec} vocalBounds={p.vocalBounds} referenceMidiNotes={p.referenceMidiNotes} grooveOffsetSec={p.grooveOffsetSec} alphaRubato={p.alphaRubato} referencePitchHz={p.referencePitchHz} vocalTuningCents={p.vocalTuningCents} patternId={p.patternId} tonic={p.tonic} scaleType={p.scaleType} allowedPitchClasses={p.allowedPitchClasses} onUpdateSteps={handleSanitizedUpdateSteps} />
        </div>
      </div>
      {palettePos && <PianoRollContextMenu x={palettePos.x} y={palettePos.y} activeTool={activeTool} onSelectTool={setActiveTool} onClose={() => setPalettePos(null)} />}
    </div>
  );
};
