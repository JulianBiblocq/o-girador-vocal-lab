/**
 * twoStaffSystemSizing.ts
 * Calcul pur des largeurs pondérées de mesures sur un système A4 Portrait (2 mesures/ligne,
 * bornées dans `[36 %, 64 %]` selon densité d'attaques et largeur cumulée des syllabes).
 */
import type { QuantizedNoteFigure } from './rhythmQuantizerToFigures';
import {
  MIN_HYPHEN_GAP,
  MIN_WORD_GAP,
  estimateLyricTextWidth,
} from './twoStaffHyphenRenderer';

export const MEASURES_PER_SYSTEM = 2;

export interface SystemMeasureDensityEntry {
  meas: { beatsCount: number; isPickup: boolean };
  puxFigs: QuantizedNoteFigure[];
  corFigs: QuantizedNoteFigure[];
}

function computeStaffDensity(figs: QuantizedNoteFigure[], beatsCount: number): number {
  let attacks = 0;
  let lyricSpan = 0;
  for (const fig of figs) {
    if (!fig.isRest && !fig.tieStop) attacks++;
    if (fig.lyricText) {
      const w = estimateLyricTextWidth(fig.lyricText);
      const gap = fig.syllabic === 'begin' || fig.syllabic === 'middle' ? MIN_HYPHEN_GAP : MIN_WORD_GAP;
      lyricSpan += w + gap;
    }
  }
  const rhythmDemand = Math.max(1, beatsCount) * 28 + attacks * 18;
  return Math.max(rhythmDemand, lyricSpan + 28);
}

/**
 * Répartit la largeur utile d'un système entre ses mesures selon leur densité réelle.
 * Pour 2 mesures par ligne, chaque mesure est strictement bornée dans `[36 %, 64 %]`.
 */
export function computeSystemMeasureWidths(sysEntries: SystemMeasureDensityEntry[], availW: number): number[] {
  if (sysEntries.length <= 1) return [availW];
  const demands = sysEntries.map(({ meas, puxFigs, corFigs }) => {
    const base = Math.max(
      computeStaffDensity(puxFigs, meas.beatsCount),
      computeStaffDensity(corFigs, meas.beatsCount)
    );
    return meas.isPickup ? Math.max(70, base * 0.85) : base;
  });
  if (sysEntries.length === 2) {
    const sum = demands[0] + demands[1] || 1;
    const share0 = Math.max(0.36, Math.min(0.64, demands[0] / sum));
    return [share0 * availW, (1 - share0) * availW];
  }
  const total = demands.reduce((a, b) => a + b, 0) || 1;
  return demands.map((d) => (d / total) * availW);
}
