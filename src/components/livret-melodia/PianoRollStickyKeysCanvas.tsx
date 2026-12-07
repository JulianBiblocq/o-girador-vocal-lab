/**
 * PianoRollStickyKeysCanvas.tsx — Clavier gauche 64px épinglé (`sticky left-0 z-20`) avec alignement Y 1:1,
 * surbrillance temps réel de la note jouée (`playheadSec`), halo de survol/sélection et aperçu synthé (< 115 lignes).
 */
import React, { useRef, useEffect, useCallback } from 'react';
import type { VocalStepData } from '../../types/vocalPack.types';
import { midiToNoteName } from '../../utils/noteUtils';
import { getTonicSemitone } from '../../audio/scaleQuantizer';
import { resolveStepIndexAtXPx } from '../../utils/tripletBeatHelper';
import { KEYBOARD_WIDTH, midiToRowY } from './PianoRollKeyboard';
import { useLanguage } from '../../i18n/LanguageContext';

const BLACK_SEMITONES = new Set([1, 3, 6, 8, 10]);

export interface PianoRollStickyKeysCanvasProps {
  minMidi: number; maxMidi: number; rowHeight: number;
  allSteps: VocalStepData[]; isPlaying: boolean; seekStartSec: number; getPlayheadSec?: () => number;
  hasAnacrusis?: boolean; t1OffsetSec?: number; bpm?: number; beatsPerMeasure?: number; beatResolutions?: number[];
  selectedMidi?: number | null; externalHoveredMidiRef?: React.RefObject<number | null>;
  redrawRef?: React.MutableRefObject<(() => void) | null>;
  allowedPitchClasses?: Set<number> | number[] | null; tonic?: string; rootPitchClass?: number | null;
  onPlayNote: (midi: number, durationSec?: number) => void;
}

export function resolveActiveMidiAtSec(
  allSteps: VocalStepData[], sec: number, hasAnacrusis = true, t1OffsetSec?: number, bpm = 88, beatsPerMeasure = 4, subdivPerBeat = 4
): number | null {
  if (sec < 0 || !allSteps.length) return null;
  const beatDur = 60 / Math.max(20, bpm), stepDur = beatDur / subdivPerBeat;
  const effT1 = t1OffsetSec ?? (hasAnacrusis ? beatsPerMeasure * beatDur : 0.15);
  const tGridStart = hasAnacrusis ? effT1 - beatsPerMeasure * beatDur : effT1;
  const ratio = (sec - tGridStart) / Math.max(0.001, allSteps.length * stepDur);
  if (ratio < 0 || ratio >= 1) return null;
  const st = allSteps[resolveStepIndexAtXPx(allSteps, ratio * 1000, 1000, subdivPerBeat)];
  return st?.active && (st.midiNumber ?? 0) > 0 ? (st.midiNumber as number) : null;
}

export const PianoRollStickyKeysCanvas: React.FC<PianoRollStickyKeysCanvasProps> = (p) => {
  const { t } = useLanguage();
  const canvasRef = useRef<HTMLCanvasElement>(null), localHoverRef = useRef<number | null>(null), pressedRef = useRef<number | null>(null);
  const totalHeight = Math.max(1, p.maxMidi - p.minMidi + 1) * p.rowHeight;

  const draw = useCallback(() => {
    const canvas = canvasRef.current; if (!canvas || totalHeight <= 0) return;
    const dpr = window.devicePixelRatio || 1;
    if (canvas.width !== KEYBOARD_WIDTH * dpr || canvas.height !== totalHeight * dpr) { canvas.width = KEYBOARD_WIDTH * dpr; canvas.height = totalHeight * dpr; }
    const ctx = canvas.getContext('2d'); if (!ctx) return;
    ctx.save(); ctx.scale(dpr, dpr); ctx.clearRect(0, 0, KEYBOARD_WIDTH, totalHeight);

    const isLight = typeof document !== 'undefined' && document.documentElement.getAttribute('data-theme') === 'light';
    const allowedArr = p.allowedPitchClasses instanceof Set ? Array.from(p.allowedPitchClasses) : (Array.isArray(p.allowedPitchClasses) ? p.allowedPitchClasses : []);
    const hasScaleLock = allowedArr.length > 0 && allowedArr.length < 12;
    const scaleRootPc = p.rootPitchClass !== undefined && p.rootPitchClass !== null ? ((p.rootPitchClass % 12) + 12) % 12 : (p.tonic ? getTonicSemitone(p.tonic) : null);
    const playSec = p.isPlaying && p.getPlayheadSec ? p.getPlayheadSec() : (p.seekStartSec > 0.001 ? p.seekStartSec : -1);
    const activePlayheadMidi = resolveActiveMidiAtSec(p.allSteps, playSec, p.hasAnacrusis, p.t1OffsetSec, p.bpm, p.beatsPerMeasure, p.beatResolutions?.[0] || 4);
    const hoverMidi = localHoverRef.current ?? p.externalHoveredMidiRef?.current ?? null;

    for (let midi = p.maxMidi; midi >= p.minMidi; midi--) {
      const y = midiToRowY(midi, p.maxMidi, p.rowHeight), pc = ((midi % 12) + 12) % 12;
      const isBlack = BLACK_SEMITONES.has(pc), inScale = !hasScaleLock || allowedArr.includes(pc);
      const isTonic = hasScaleLock && scaleRootPc !== null && pc === scaleRootPc;
      const isPlayhead = midi === activePlayheadMidi || midi === pressedRef.current;
      const isSelected = midi === p.selectedMidi, isHovered = midi === hoverMidi;

      ctx.fillStyle = isPlayhead ? (isLight ? '#c2410c' : '#d97706') : !inScale ? (isBlack ? '#3b1515' : (isLight ? '#fee2e2' : '#451a1a')) : isBlack ? '#1c1613' : isTonic ? (isLight ? '#d1fae5' : '#c7d6cc') : pc === 0 ? (isLight ? '#efe4cc' : '#dfd2c0') : (isLight ? '#f4ecd8' : '#d6c7b2');
      ctx.fillRect(0, y, KEYBOARD_WIDTH, p.rowHeight);
      if (!isPlayhead && (isSelected || isHovered)) {
        ctx.fillStyle = isSelected ? 'rgba(245, 158, 11, 0.34)' : 'rgba(217, 119, 6, 0.20)';
        ctx.fillRect(0, y, KEYBOARD_WIDTH, p.rowHeight);
      }
      const barCol = isPlayhead ? '#fde68a' : !inScale ? '#ef4444' : isTonic ? '#10b981' : isBlack ? '#b45309' : pc === 0 ? '#9a3412' : '';
      if (barCol) { ctx.fillStyle = barCol; ctx.fillRect(0, y, isPlayhead ? 5 : 4, p.rowHeight); }
      if (isPlayhead || !inScale) {
        ctx.fillStyle = isPlayhead ? '#fffbeb' : '#ef4444';
        ctx.beginPath(); ctx.arc(isPlayhead ? 11 : 10, y + p.rowHeight * 0.5, isPlayhead ? 3 : 2.5, 0, Math.PI * 2); ctx.fill();
      }
      ctx.strokeStyle = isSelected && !isPlayhead ? '#f59e0b' : (!inScale ? 'rgba(185, 28, 28, 0.45)' : '#3e2723');
      ctx.lineWidth = isSelected && !isPlayhead ? 1.5 : 1;
      ctx.beginPath(); ctx.moveTo(0, y + p.rowHeight - 0.5); ctx.lineTo(KEYBOARD_WIDTH, y + p.rowHeight - 0.5); ctx.stroke();

      ctx.font = isPlayhead || isSelected || isTonic || pc === 0 ? 'bold 10.5px monospace' : '600 10px monospace';
      ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
      ctx.fillStyle = isPlayhead ? '#ffffff' : !inScale ? (isLight ? '#b91c1c' : '#fca5a5') : isBlack ? '#f4ecd8' : isTonic ? '#065f46' : pc === 0 ? '#9a3412' : '#1a1a1a';
      ctx.fillText(midiToNoteName(midi), KEYBOARD_WIDTH - 6, y + p.rowHeight * 0.5 + 0.5);
    }
    ctx.restore();
  }, [p, totalHeight]);

  useEffect(() => { if (p.redrawRef) p.redrawRef.current = draw; draw(); }, [draw, p.redrawRef]);
  useEffect(() => { const obs = new MutationObserver(() => draw()); obs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] }); return () => obs.disconnect(); }, [draw]);
  useEffect(() => { if (!p.isPlaying) return; let raf = requestAnimationFrame(function loop() { draw(); raf = requestAnimationFrame(loop); }); return () => cancelAnimationFrame(raf); }, [p.isPlaying, draw]);

  const yToMidi = (e: React.PointerEvent<HTMLCanvasElement>) =>
    p.maxMidi - Math.min(p.maxMidi - p.minMidi, Math.max(0, Math.floor((e.clientY - e.currentTarget.getBoundingClientRect().top) / p.rowHeight)));

  return (
    <canvas
      ref={canvasRef} title={t('pianoRollStickyKeysTitle')} style={{ width: `${KEYBOARD_WIDTH}px`, height: `${totalHeight}px` }}
      onPointerMove={(e) => { const m = yToMidi(e); if (localHoverRef.current !== m) { localHoverRef.current = m; draw(); } }}
      onPointerLeave={() => { localHoverRef.current = null; pressedRef.current = null; draw(); }}
      onPointerDown={(e) => { const m = yToMidi(e); pressedRef.current = m; draw(); p.onPlayNote(m, 0.28); }}
      onPointerUp={() => { pressedRef.current = null; draw(); }}
      className="sticky left-0 z-20 shrink-0 block cursor-pointer select-none"
    />
  );
};
