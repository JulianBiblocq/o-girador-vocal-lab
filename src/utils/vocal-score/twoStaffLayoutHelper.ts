/**
 * twoStaffLayoutHelper.ts
 * Orchestration pure du placement anti-collision des notes/syllabes sur une mesure (Puxador + Coro)
 * et réexport des helpers de mise en page 2 mesures/système & tirets choraux.
 */
import type { QuantizedNoteFigure, LyricSyllabic } from './rhythmQuantizerToFigures';
import {
  DEFAULT_LYRIC_FONT_SIZE,
  MIN_HYPHEN_GAP,
  MIN_WORD_GAP,
  estimateLyricTextWidth,
  renderSystemChoralHyphensSvg,
  type PlacedScoreLyric,
} from './twoStaffHyphenRenderer';
import {
  MEASURES_PER_SYSTEM,
  computeSystemMeasureWidths,
  type SystemMeasureDensityEntry,
} from './twoStaffSystemSizing';

export {
  MEASURES_PER_SYSTEM,
  DEFAULT_LYRIC_FONT_SIZE,
  MIN_HYPHEN_GAP,
  MIN_WORD_GAP,
  estimateLyricTextWidth,
  computeSystemMeasureWidths,
  renderSystemChoralHyphensSvg,
  type PlacedScoreLyric,
  type SystemMeasureDensityEntry,
};

function collectStaffLyricConstraints(
  figs: QuantizedNoteFigure[],
  slotIndexByDiv: Map<number, number>,
  fontSize: number,
  constraints: Array<[number, number, number]>,
  leftHalf: number[],
  rightHalf: number[]
): void {
  const placed: Array<{ slotIdx: number; w: number; syllabic: LyricSyllabic }> = [];
  let curDiv = 0;
  for (const fig of figs) {
    const slotIdx = slotIndexByDiv.get(curDiv);
    curDiv += fig.divisions12;
    if (slotIdx === undefined || !fig.lyricText) continue;
    placed.push({ slotIdx, w: estimateLyricTextWidth(fig.lyricText, fontSize), syllabic: fig.syllabic || 'single' });
  }
  for (let i = 0; i < placed.length; i++) {
    const a = placed[i];
    const half = a.w / 2;
    leftHalf[a.slotIdx] = Math.max(leftHalf[a.slotIdx], half);
    const needsRightHyphen = i === placed.length - 1 && (a.syllabic === 'begin' || a.syllabic === 'middle');
    rightHalf[a.slotIdx] = Math.max(rightHalf[a.slotIdx], half + (needsRightHyphen ? 11 : 2));
    if (i + 1 < placed.length) {
      const b = placed[i + 1];
      const gap = a.syllabic === 'begin' || a.syllabic === 'middle' ? MIN_HYPHEN_GAP : MIN_WORD_GAP;
      constraints.push([a.slotIdx, b.slotIdx, half + gap + b.w / 2]);
    }
  }
}

function solveSlotPositionsForFont(
  slots: number[],
  puxFigs: QuantizedNoteFigure[],
  corFigs: QuantizedNoteFigure[],
  x0: number,
  mw: number,
  totalDiv12: number,
  fontSize: number
): { fits: boolean; xs: number[] } {
  const n = slots.length;
  const slotIndexByDiv = new Map<number, number>(slots.map((d, idx) => [d, idx]));
  const leftHalf = Array(n).fill(5);
  const rightHalf = Array(n).fill(6);
  const constraints: Array<[number, number, number]> = [];
  for (let i = 0; i + 1 < n; i++) constraints.push([i, i + 1, 11]);
  collectStaffLyricConstraints(puxFigs, slotIndexByDiv, fontSize, constraints, leftHalf, rightHalf);
  collectStaffLyricConstraints(corFigs, slotIndexByDiv, fontSize, constraints, leftHalf, rightHalf);

  const minX = leftHalf.map((lh) => x0 + 5 + lh);
  const maxX = rightHalf.map((rh) => x0 + mw - 5 - rh);
  const padL = Math.max(12, minX[0] - x0);
  const padR = Math.max(12, x0 + mw - maxX[n - 1]);
  const usableW = Math.max(20, mw - padL - padR);
  const xs = slots.map((d, idx) => Math.max(minX[idx], x0 + padL + (d / Math.max(12, totalDiv12)) * usableW));

  constraints.sort((a, b) => a[1] - b[1]);
  for (const [a, b, dist] of constraints) {
    if (xs[b] < xs[a] + dist) xs[b] = xs[a] + dist;
  }
  if (xs.some((x, idx) => x > maxX[idx])) {
    for (let idx = n - 1; idx >= 0; idx--) xs[idx] = Math.min(xs[idx], maxX[idx]);
    const rev = [...constraints].sort((a, b) => b[0] - a[0]);
    for (const [a, b, dist] of rev) {
      if (xs[a] > xs[b] - dist) xs[a] = xs[b] - dist;
    }
  }
  const fits = xs[0] >= minX[0] - 0.5;
  if (xs[0] < minX[0]) xs[0] = minX[0];
  for (const [a, b, dist] of constraints) {
    if (xs[b] < xs[a] + dist) xs[b] = xs[a] + dist;
  }
  return { fits, xs };
}

/**
 * Calcule des coordonnées X synchronisées (Puxador + Coro) garantissant l'absence de collision
 * entre mots (`MIN_WORD_GAP`) et la place pour les tirets choraux (`MIN_HYPHEN_GAP`).
 */
export function computeMeasureTimeSlotXMap(
  puxFigs: QuantizedNoteFigure[],
  corFigs: QuantizedNoteFigure[],
  x0: number,
  mw: number,
  totalDiv12: number
): { xByDiv: Map<number, number>; lyricFontSize: number } {
  const divSet = new Set<number>();
  const collectDivs = (figs: QuantizedNoteFigure[]) => {
    let cur = 0;
    for (const fig of figs) {
      if (!fig.isWholeMeasureRest) divSet.add(cur);
      cur += fig.divisions12;
    }
  };
  collectDivs(puxFigs);
  collectDivs(corFigs);
  const slots = Array.from(divSet).sort((a, b) => a - b);
  if (slots.length === 0) return { xByDiv: new Map(), lyricFontSize: DEFAULT_LYRIC_FONT_SIZE };

  const fontCandidates = [DEFAULT_LYRIC_FONT_SIZE, 7.8, 7.2, 6.6];
  let chosen: number[] = [];
  let chosenFont = DEFAULT_LYRIC_FONT_SIZE;
  for (const fs of fontCandidates) {
    const res = solveSlotPositionsForFont(slots, puxFigs, corFigs, x0, mw, totalDiv12, fs);
    chosen = res.xs;
    chosenFont = fs;
    if (res.fits) break;
  }
  return { xByDiv: new Map(slots.map((d, idx) => [d, chosen[idx]])), lyricFontSize: chosenFont };
}
