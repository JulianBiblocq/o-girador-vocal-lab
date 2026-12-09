/**
 * vocalEventMelismaDetector.ts
 * Détection des paliers de mélismes legato (>= 75 ms par plateau, >= 0.95 ST, IQR <= 0.45 ST)
 * avec immunité totale au vibrato symétrique (4.5–7.5 Hz, ±0.85 ST), rejet des portamentos (< 55 ms)
 * et rejet des scoops monotones courts (< 215 ms ou rampe continue sans double palier stationnaire).
 */
import { integrateProsogramGridSegment } from './prosogramPitchIntegrator';
import type { ProsogramAdaptiveParams } from './puxadorProfileDspAdapter';
import {
  collectVoicedValues,
  compareStepVsLinearRampRmse,
  computeLocalSlopeStPerSec,
  computeVibratoNeutralTrend,
  quantileRangeStats,
} from './vocalEventMelismaStats';

export { computeVibratoNeutralTrend };

const MIN_STANDARD_MELISMA_ISLAND_SEC = 0.215;
const MAX_PLATEAU_IQR_ST = 0.45;
const CRISP_SHORT_MELISMA_STEP_ST = 1.80;
const CRISP_SHORT_MELISMA_IQR_ST = 0.18;

function findBestSplitIndexInRange(params: {
  midi: Float32Array;
  voiced: Uint8Array;
  trend: Float64Array;
  startF: number;
  endF: number;
  hopSec: number;
  minPlateauSec: number;
  stepThresholdSt: number;
}): number {
  const { midi, voiced, trend, startF, endF, hopSec, minPlateauSec, stepThresholdSt } = params;
  const totalFrames = endF - startF + 1;
  const totalSpanSec = totalFrames * hopSec;
  const minPlatF = Math.max(4, Math.ceil(minPlateauSec / hopSec));
  const minCoreF = Math.max(4, Math.ceil(Math.max(0.060, minPlateauSec - 0.010) / hopSec));
  const win165F = Math.max(12, Math.round(0.165 / hopSec));
  const halfWin165F = Math.floor(win165F / 2);
  const maxRampHalfF = Math.max(3, Math.round(0.045 / hopSec));
  const isShortIsland = totalSpanSec < MIN_STANDARD_MELISMA_ISLAND_SEC;

  if (totalFrames < 2 * minPlatF) {
    return -1;
  }

  let bestF = -1;
  let bestScore = -1;

  for (let f = startF + minPlatF; f <= endF - minPlatF; f++) {
    if (!voiced[f]) {
      continue;
    }
    const localSlope = computeLocalSlopeStPerSec(midi, voiced, f, startF, endF, hopSec);
    if (Math.abs(localSlope) < 8) {
      continue;
    }

    const dir = localSlope > 0 ? 1 : -1;
    let fRampStart = f;
    while (fRampStart > startF + 1 && f - fRampStart < maxRampHalfF) {
      const sPrev = computeLocalSlopeStPerSec(midi, voiced, fRampStart - 1, startF, endF, hopSec);
      if (sPrev * dir > 0 && Math.abs(sPrev) >= 10) {
        fRampStart--;
      } else {
        break;
      }
    }
    let fRampEnd = f;
    while (fRampEnd < endF - 1 && fRampEnd - f < maxRampHalfF) {
      const sNext = computeLocalSlopeStPerSec(midi, voiced, fRampEnd + 1, startF, endF, hopSec);
      if (sNext * dir > 0 && Math.abs(sNext) >= 10) {
        fRampEnd++;
      } else {
        break;
      }
    }

    const leftCoreVals = collectVoicedValues(midi, voiced, startF, fRampStart);
    const rightCoreVals = collectVoicedValues(midi, voiced, fRampEnd, endF);
    if (leftCoreVals.length < minCoreF || rightCoreVals.length < minCoreF) {
      continue;
    }

    const leftWinStart = Math.max(startF, fRampStart - win165F);
    const rightWinEnd = Math.min(endF, fRampEnd + win165F);
    const leftStats = quantileRangeStats(collectVoicedValues(midi, voiced, leftWinStart, fRampStart));
    const rightStats = quantileRangeStats(collectVoicedValues(midi, voiced, fRampEnd, rightWinEnd));
    const stepSt = Math.abs(rightStats.median - leftStats.median);
    if (stepSt < stepThresholdSt) {
      continue;
    }

    // Stationnarité interne des deux plateaux + rejet des scoops monotones continus
    const maxAllowedIqr =
      !isShortIsland && totalSpanSec >= 0.280 && stepSt >= 1.60
        ? Math.min(0.95, Math.max(MAX_PLATEAU_IQR_ST, 0.40 * stepSt))
        : MAX_PLATEAU_IQR_ST;
    if (leftStats.iqr > maxAllowedIqr || rightStats.iqr > maxAllowedIqr) {
      continue;
    }
    const { plateauStepRmse, linearRmse } = compareStepVsLinearRampRmse({
      midi,
      voiced,
      startF: leftWinStart,
      endF: rightWinEnd,
      fRampStart,
      fRampEnd,
      leftMed: leftStats.median,
      rightMed: rightStats.median,
    });
    if (plateauStepRmse >= 0.65 * Math.max(0.05, linearRmse)) {
      continue;
    }
    if (
      isShortIsland &&
      (
        stepSt < CRISP_SHORT_MELISMA_STEP_ST ||
        leftStats.iqr > CRISP_SHORT_MELISMA_IQR_ST ||
        rightStats.iqr > CRISP_SHORT_MELISMA_IQR_ST ||
        plateauStepRmse >= 0.35 * Math.max(0.05, linearRmse)
      )
    ) {
      continue;
    }

    // Garde anti-vibrato : compare les centres des deux plateaux sur la tendance neutre
    const leftTrendIdx = Math.max(0, Math.min(trend.length - 1, fRampStart - startF - halfWin165F));
    const rightTrendIdx = Math.max(0, Math.min(trend.length - 1, fRampEnd - startF + halfWin165F));
    const trendShift = Math.abs(trend[rightTrendIdx] - trend[leftTrendIdx]);
    const maxSpread = Math.max(leftStats.halfSpread, rightStats.halfSpread);

    if (totalFrames >= Math.round(0.260 / hopSec) && trendShift < 0.50) {
      continue;
    }
    if (maxSpread >= 0.45 && stepSt < 1.25 * maxSpread && trendShift < stepThresholdSt) {
      continue;
    }

    // Symétrie sur rampe linéaire constante : favorise le point médian exact de la rampe
    const rampMid = (fRampStart + fRampEnd) * 0.5;
    const centerBias = 1 - Math.min(0.25, Math.abs(f - rampMid) * 0.03);
    const score = stepSt * (1 + 0.015 * Math.min(80, Math.abs(localSlope))) * centerBias;
    if (score > bestScore) {
      bestScore = score;
      bestF = f;
    }
  }

  return bestF;
}

/**
 * Détecte récursivement les frontières de mélisme legato (>= 75 ms par plateau, >= 0.95 ST)
 * à l'intérieur d'un îlot vocalique sans rupture consonantique.
 */
export function detectLegatoMelismaSplits(params: {
  midi: Float32Array;
  voiced: Uint8Array;
  startF: number;
  endF: number;
  hopSec: number;
  minPlateauSec?: number;
  stepThresholdSt?: number;
}): number[] {
  const {
    midi,
    voiced,
    startF,
    endF,
    hopSec,
    minPlateauSec = 0.075,
    stepThresholdSt = 0.95,
  } = params;

  const trend = computeVibratoNeutralTrend(midi, voiced, startF, endF, hopSec);
  const splits: number[] = [];

  const recurse = (s: number, e: number): void => {
    const splitF = findBestSplitIndexInRange({
      midi,
      voiced,
      trend: trend.subarray(s - startF, e - startF + 1),
      startF: s,
      endF: e,
      hopSec,
      minPlateauSec,
      stepThresholdSt,
    });
    if (splitF === -1) {
      return;
    }
    splits.push(splitF);
    recurse(s, splitF - 1);
    recurse(splitF, e);
  };

  recurse(startF, endF);
  return splits.sort((a, b) => a - b);
}

/**
 * Calcule la hauteur MIDI flottante perçue d'un événement vocalique via l'intégrateur
 * psychoacoustique Prosogram (démodulation vibrato + loi des 2/3 de Rossi sans rognage fixe).
 */
export function computeRobustEventMidiFloat(
  midi: Float32Array,
  voiced: Uint8Array,
  conf: Float32Array,
  startF: number,
  endF: number,
  hopSec: number,
  eVowel?: Float32Array,
  adaptive?: ProsogramAdaptiveParams
): { midiFloat: number; meanConfidence: number } {
  return integrateProsogramGridSegment({
    midi,
    voiced,
    conf,
    startF,
    endF,
    hopSec,
    eVowel,
    adaptive,
  });
}
