/**
 * swipeErbPitchScorer.ts
 * Évaluateur spectral trame-par-trame SWIPE' ERB (Camacho & Harris, JASA 2008) :
 * - Double résolution FFT réelle demi-taille centrée exactement sur t_n (~64 ms graves < 200 Hz, ~28 ms >= 200 Hz)
 * - Fondu fréquentiel continu entre 160 Hz et 260 Hz
 * - Normalisation L2 locale du spectre racine carrée ERB (score S_SWIPE'(m) in [0, 1] invariant au volume).
 */
import { fftRealHalfSpectrum } from './pyinFftAutocorrelator';
import {
  SWIPE_MIN_MIDI,
  SWIPE_MAX_MIDI,
  SWIPE_STEP_ST,
  SWIPE_GRID_COUNT,
  decimateZeroPhase5200Hz,
  getSwipeTables,
  type DecimatedAnalysisSignal,
  type SparseSwipeTable,
} from './swipeErbKernelTable';

export {
  SWIPE_MIN_MIDI,
  SWIPE_MAX_MIDI,
  SWIPE_STEP_ST,
  SWIPE_GRID_COUNT,
  decimateZeroPhase5200Hz,
  type DecimatedAnalysisSignal,
};

export interface SwipeFramePeak {
  midiFloat: number;
  score: number;
}

export class SwipeErbFrameScorer {
  private readonly longT: SparseSwipeTable;
  private readonly medT: SparseSwipeTable;
  private readonly zReLong: Float64Array;
  private readonly zImLong: Float64Array;
  private readonly spReLong: Float64Array;
  private readonly spImLong: Float64Array;
  private readonly zReMed: Float64Array;
  private readonly zImMed: Float64Array;
  private readonly spReMed: Float64Array;
  private readonly spImMed: Float64Array;
  private readonly yLong: Float32Array;
  private readonly yMed: Float32Array;
  private readonly prefSqLong: Float64Array;
  private readonly prefSqMed: Float64Array;
  private readonly gridScores = new Float32Array(SWIPE_GRID_COUNT);
  private readonly computedMask = new Uint8Array(SWIPE_GRID_COUNT);

  public constructor(effSr: number, refPitchHz = 440) {
    const { longTable, medTable } = getSwipeTables(effSr, refPitchHz);
    this.longT = longTable;
    this.medT = medTable;
    const hL = longTable.rPlan.halfSize;
    const hM = medTable.rPlan.halfSize;
    this.zReLong = new Float64Array(hL);
    this.zImLong = new Float64Array(hL);
    this.spReLong = new Float64Array(hL + 1);
    this.spImLong = new Float64Array(hL + 1);
    this.zReMed = new Float64Array(hM);
    this.zImMed = new Float64Array(hM);
    this.spReMed = new Float64Array(hM + 1);
    this.spImMed = new Float64Array(hM + 1);
    this.yLong = new Float32Array(longTable.maxBin + 2);
    this.yMed = new Float32Array(medTable.maxBin + 2);
    this.prefSqLong = new Float64Array(longTable.maxBin + 3);
    this.prefSqMed = new Float64Array(medTable.maxBin + 3);
  }

  private computeSpectrumErb(
    decimPcm: Float32Array,
    centerIdx: number,
    tbl: SparseSwipeTable,
    zRe: Float64Array,
    zIm: Float64Array,
    spRe: Float64Array,
    spIm: Float64Array,
    yOut: Float32Array,
    prefSq: Float64Array
  ): void {
    zRe.fill(0);
    zIm.fill(0);
    const halfW = tbl.winSize >> 1;
    const s0 = centerIdx - halfW;
    const padOffset = (tbl.fftSize - tbl.winSize) >> 1;
    const n = decimPcm.length;
    const hann = tbl.hann;

    for (let i = 0; i < tbl.winSize; i++) {
      const idx = s0 + i;
      const v = (idx >= 0 && idx < n ? decimPcm[idx] : 0) * hann[i];
      const dst = padOffset + i;
      if ((dst & 1) === 0) {
        zRe[dst >> 1] = v;
      } else {
        zIm[dst >> 1] = v;
      }
    }
    fftRealHalfSpectrum(zRe, zIm, spRe, spIm, tbl.rPlan);

    prefSq[0] = 0;
    const sqrtDeltaErb = tbl.sqrtDeltaErb;
    for (let b = 0; b <= tbl.maxBin + 1; b++) {
      if (b < tbl.minBin) {
        yOut[b] = 0;
      } else {
        const reB = spRe[b];
        const imB = spIm[b];
        const magSq = reB * reB + imB * imB;
        yOut[b] = Math.sqrt(Math.sqrt(magSq)) * sqrtDeltaErb[b];
      }
      prefSq[b + 1] = prefSq[b] + yOut[b] * yOut[b];
    }
  }

  private evalTableRow(tbl: SparseSwipeTable, yErb: Float32Array, prefSq: Float64Array, cIdx: number): number {
    const globalSq = prefSq[tbl.maxBin + 1] - prefSq[tbl.minBin];
    if (globalSq <= 1e-14) return 0;
    const localSq = prefSq[tbl.rowMaxBin[cIdx] + 1] - prefSq[tbl.minBin];
    const denom = Math.sqrt(localSq + 0.15 * globalSq);
    if (denom <= 1e-10) return 0;

    let acc = 0;
    const p0 = tbl.rowOffsets[cIdx];
    const p1 = tbl.rowOffsets[cIdx + 1];
    const cols = tbl.colIndices;
    const w = tbl.weights;
    for (let p = p0; p < p1; p++) acc += w[p] * yErb[cols[p]];
    return Math.max(0, Math.min(1, acc / denom));
  }

  private getGridScore(cIdx: number): number {
    if (this.computedMask[cIdx]) return this.gridScores[cIdx];
    const fc = this.longT.candFreqHz[cIdx];
    let val: number;
    if (fc <= 160) {
      val = this.evalTableRow(this.longT, this.yLong, this.prefSqLong, cIdx);
    } else if (fc >= 260) {
      val = this.evalTableRow(this.medT, this.yMed, this.prefSqMed, cIdx);
    } else {
      const alpha = (fc - 160) * 0.01;
      const sL = this.evalTableRow(this.longT, this.yLong, this.prefSqLong, cIdx);
      const sM = this.evalTableRow(this.medT, this.yMed, this.prefSqMed, cIdx);
      val = (1 - alpha) * sL + alpha * sM;
    }
    this.gridScores[cIdx] = val;
    this.computedMask[cIdx] = 1;
    return val;
  }

  /**
   * Prépare les spectres ERB multi-résolution centrés sur centerIdx et extrait les meilleurs pics SWIPE'.
   */
  public analyzeFrame(decimPcm: Float32Array, centerIdx: number, maxPeaks = 4): SwipeFramePeak[] {
    this.computedMask.fill(0);
    this.computeSpectrumErb(
      decimPcm, centerIdx, this.longT, this.zReLong, this.zImLong, this.spReLong, this.spImLong, this.yLong, this.prefSqLong
    );
    this.computeSpectrumErb(
      decimPcm, centerIdx, this.medT, this.zReMed, this.zImMed, this.spReMed, this.spImMed, this.yMed, this.prefSqMed
    );

    // Balayage grossier à 0.75 ST (pas = 6) puis raffinement local exact à 0.125 ST + sommet parabolique
    for (let cIdx = 0; cIdx < SWIPE_GRID_COUNT; cIdx += 6) this.getGridScore(cIdx);
    this.getGridScore(SWIPE_GRID_COUNT - 1);

    const coarseLocals: number[] = [];
    for (let cIdx = 6; cIdx < SWIPE_GRID_COUNT - 6; cIdx += 6) {
      const s = this.gridScores[cIdx];
      if (s >= 0.14 && s >= this.gridScores[cIdx - 6] && s >= this.gridScores[cIdx + 6]) {
        coarseLocals.push(cIdx);
      }
    }
    coarseLocals.sort((a, b) => this.gridScores[b] - this.gridScores[a]);

    const peaks: SwipeFramePeak[] = [];
    const topCoarse = coarseLocals.slice(0, maxPeaks + 2);
    for (const center of topCoarse) {
      let bestIdx = center;
      let bestVal = this.getGridScore(center);
      for (let d = -5; d <= 5; d++) {
        const idx = Math.max(1, Math.min(SWIPE_GRID_COUNT - 2, center + d));
        const sc = this.getGridScore(idx);
        if (sc > bestVal) {
          bestVal = sc;
          bestIdx = idx;
        }
      }
      const s0 = this.getGridScore(bestIdx - 1);
      const s1 = this.getGridScore(bestIdx);
      const s2 = this.getGridScore(bestIdx + 1);
      if (s1 < s0 || s1 < s2) continue;
      const denom = 2 * (s0 - 2 * s1 + s2);
      const offset = Math.abs(denom) > 1e-7 ? Math.max(-0.5, Math.min(0.5, (s0 - s2) / denom)) : 0;
      const refinedMidi = SWIPE_MIN_MIDI + (bestIdx + offset) * SWIPE_STEP_ST;
      const refinedScore = Math.min(1, Math.max(0, s1 - 0.25 * (s0 - s2) * offset));
      if (!peaks.some((p) => Math.abs(p.midiFloat - refinedMidi) < 0.30)) {
        peaks.push({ midiFloat: refinedMidi, score: refinedScore });
      }
    }

    peaks.sort((a, b) => b.score - a.score);
    return peaks.slice(0, maxPeaks);
  }

  public scoreAtMidi(midiFloat: number): number {
    if (!Number.isFinite(midiFloat) || midiFloat < SWIPE_MIN_MIDI || midiFloat > SWIPE_MAX_MIDI) return 0;
    const u = (midiFloat - SWIPE_MIN_MIDI) / SWIPE_STEP_ST;
    const i0 = Math.max(0, Math.min(SWIPE_GRID_COUNT - 2, Math.floor(u)));
    const frac = u - i0;
    return (1 - frac) * this.getGridScore(i0) + frac * this.getGridScore(i0 + 1);
  }
}
