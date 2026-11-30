/**
 * pianoRollRulerDrawer.ts
 * Rendu Canvas 2D de la règle temporelle supérieure (42 px : Mesures / Temps + badge ┌ 3 ┐ sur temps en triolet).
 * Supporte le repliage de l'Élan M-1 en mode hasAnacrusis === false (< 95 lignes).
 */
import type { VocalStepData } from '../../types/vocalPack.types';
import { isBeatTriplet } from '../../utils/tripletBeatHelper';

export const RULER_HEIGHT = 42;

export interface DrawRulerOptions {
  width: number;
  height: number;
  dpr: number;
  beatsPerMeasure: number;
  totalDurationSec: number;
  anacrusisDurationSec: number;
  seekStartSec: number;
  playheadSec: number;
  isPlaying: boolean;
  elanLabel: string;
  m1Label: string;
  measurePrefix: string;
  hasAnacrusis?: boolean;
  t1OffsetSec?: number;
  bpm?: number;
  allSteps?: VocalStepData[];
}

export function drawRulerBar(ctx: CanvasRenderingContext2D, opts: DrawRulerOptions): void {
  const { width, height, dpr, beatsPerMeasure, totalDurationSec, anacrusisDurationSec, seekStartSec, playheadSec, isPlaying, elanLabel, m1Label, measurePrefix, hasAnacrusis = true, bpm, allSteps } = opts;
  ctx.save();
  ctx.scale(dpr, dpr);
  ctx.clearRect(0, 0, width, height);

  const beatDur = bpm ? 60 / bpm : (hasAnacrusis && beatsPerMeasure > 0 ? anacrusisDurationSec / beatsPerMeasure : 0.6);
  const effT1Sec = opts.t1OffsetSec ?? (hasAnacrusis ? beatsPerMeasure * beatDur : 0.15);
  const tGridStart = hasAnacrusis ? effT1Sec - beatsPerMeasure * beatDur : effT1Sec;
  const totalBeats = Math.max(1, allSteps && allSteps.length >= 4 ? Math.floor(allSteps.length / 4) : Math.round((totalDurationSec - tGridStart - 0.25) / beatDur));
  const gridDur = totalBeats * beatDur;
  const beatW = width / totalBeats;

  const isLight = typeof document !== 'undefined' && document.documentElement.getAttribute('data-theme') === 'light';

  ctx.fillStyle = isLight ? 'rgba(244, 236, 216, 0.96)' : 'rgba(18, 16, 15, 0.96)';
  ctx.fillRect(0, 0, width, height);
  ctx.strokeStyle = isLight ? 'rgba(26, 26, 26, 0.15)' : 'rgba(245, 240, 230, 0.15)';
  ctx.beginPath(); ctx.moveTo(0, 21); ctx.lineTo(width, 21); ctx.stroke();
  ctx.strokeStyle = isLight ? 'rgba(26, 26, 26, 0.25)' : 'rgba(245, 240, 230, 0.25)';
  ctx.beginPath(); ctx.moveTo(0, height); ctx.lineTo(width, height); ctx.stroke();

  for (let b = 0; b < totalBeats; b++) {
    const x = (b / totalBeats) * width;
    const m = Math.floor(b / beatsPerMeasure);
    const bm = b % beatsPerMeasure;
    const isT1 = hasAnacrusis ? (b === beatsPerMeasure) : (b === 0);

    if (bm === 0) {
      ctx.lineWidth = isT1 ? 2.5 : 1.5;
      ctx.strokeStyle = isT1 ? '#d4af37' : (isLight ? 'rgba(26, 26, 26, 0.40)' : 'rgba(245, 240, 230, 0.45)');
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, height); ctx.stroke();

      const isExtraEndBeat = (bm === 0 && b > 0 && b === totalBeats - 1);
      ctx.font = isT1 ? 'bold 10px monospace' : 'bold 9.5px monospace';
      ctx.fillStyle = isT1 ? '#d4af37' : isExtraEndBeat ? '#f59e0b' : (hasAnacrusis && m === 0) ? (isLight ? '#b45309' : '#fbbf24') : (isLight ? 'rgba(26, 26, 26, 0.85)' : 'rgba(245, 240, 230, 0.85)');
      const label = isExtraEndBeat ? '+T1' : (hasAnacrusis ? (m === 0 ? elanLabel : isT1 ? m1Label : `${measurePrefix}${m}`) : (m === 0 ? m1Label : `${measurePrefix}${m + 1}`));
      ctx.fillText(label, x + 6, 14.5);
    } else {
      ctx.lineWidth = 1;
      ctx.strokeStyle = isLight ? 'rgba(26, 26, 26, 0.18)' : 'rgba(245, 240, 230, 0.22)';
      ctx.beginPath(); ctx.moveTo(x, 21); ctx.lineTo(x, height); ctx.stroke();
    }

    const isExtraEndBeat = (bm === 0 && b > 0 && b === totalBeats - 1);
    ctx.font = isT1 ? 'bold 9.5px monospace' : '9px monospace';
    ctx.fillStyle = isT1 ? '#d4af37' : isExtraEndBeat ? '#f59e0b' : (isLight ? 'rgba(26, 26, 26, 0.65)' : 'rgba(245, 240, 230, 0.65)');
    ctx.fillText(`T${bm + 1}`, x + 5, 34);

    if (allSteps && isBeatTriplet(allSteps, b * 4)) {
      ctx.font = 'bold 8.5px monospace';
      ctx.fillStyle = isLight ? '#9a3412' : '#fbbf24';
      ctx.fillText('┌ 3 ┐', x + Math.max(24, beatW / 2 - 12), 34);
    }
  }

  if (seekStartSec > 0 && (!isPlaying || playheadSec < 0)) {
    const sRel = seekStartSec - tGridStart;
    const xs = (sRel / gridDur) * width;
    ctx.fillStyle = '#38bdf8';
    ctx.beginPath(); ctx.moveTo(xs - 5, 0); ctx.lineTo(xs + 5, 0); ctx.lineTo(xs, 9); ctx.fill();
  }
  if (isPlaying && playheadSec >= 0) {
    const pRel = playheadSec - tGridStart;
    const xp = (pRel / gridDur) * width;
    ctx.fillStyle = isLight ? '#1a1a1a' : '#ffffff';
    ctx.beginPath(); ctx.moveTo(xp - 5, 0); ctx.lineTo(xp + 5, 0); ctx.lineTo(xp, 9); ctx.fill();
  }
  ctx.restore();
}
