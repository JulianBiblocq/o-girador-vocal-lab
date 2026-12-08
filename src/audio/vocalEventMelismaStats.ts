/**
 * vocalEventMelismaStats.ts
 * Utilitaires statistiques de stationnarité, tendance neutre au vibrato et comparaison
 * modèle à 2 plateaux vs rampe linéaire monotone pour `vocalEventMelismaDetector.ts` (Lot 8a).
 */

export interface PlateauQuantileStats {
  median: number;
  halfSpread: number;
  iqr: number;
}

export function quantileRangeStats(values: number[]): PlateauQuantileStats {
  if (values.length === 0) {
    return { median: 0, halfSpread: 0, iqr: 0 };
  }
  const sorted = [...values].sort((a, b) => a - b);
  const p10 = sorted[Math.floor(sorted.length * 0.10)];
  const p25 = sorted[Math.floor(sorted.length * 0.25)];
  const p50 = sorted[Math.floor(sorted.length * 0.50)];
  const p75 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.75))];
  const p90 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.90))];
  return {
    median: p50,
    halfSpread: (p90 - p10) * 0.5,
    iqr: p75 - p25,
  };
}

export function collectVoicedValues(
  midi: Float32Array,
  voiced: Uint8Array,
  f0: number,
  f1: number
): number[] {
  const vals: number[] = [];
  for (let f = Math.max(0, f0); f <= Math.min(midi.length - 1, f1); f++) {
    if (voiced[f] && midi[f] > 0) {
      vals.push(midi[f]);
    }
  }
  return vals;
}

/**
 * Calcule la tendance mélodique zéro-phase neutralisant le vibrato sur une fenêtre centrée (~165 ms).
 * Aux extrémités d'un segment >= 33 trames, la fenêtre glisse à largeur constante pour couvrir ~1 cycle.
 */
export function computeVibratoNeutralTrend(
  midi: Float32Array,
  voiced: Uint8Array,
  startF: number,
  endF: number,
  hopSec: number
): Float64Array {
  const len = Math.max(0, endF - startF + 1);
  const trend = new Float64Array(len);
  if (len === 0) {
    return trend;
  }

  const winFrames = Math.max(11, Math.round(0.165 / Math.max(0.002, hopSec)));
  const halfWin = Math.floor(winFrames / 2);

  for (let idx = 0; idx < len; idx++) {
    const f = startF + idx;
    let wStart: number;
    let wEnd: number;
    if (len >= winFrames) {
      wStart = Math.max(startF, Math.min(endF - winFrames + 1, f - halfWin));
      wEnd = wStart + winFrames - 1;
    } else {
      wStart = startF;
      wEnd = endF;
    }

    let sum = 0;
    let cnt = 0;
    for (let k = wStart; k <= wEnd; k++) {
      if (voiced[k] && midi[k] > 0) {
        sum += midi[k];
        cnt++;
      }
    }
    trend[idx] = cnt > 0 ? sum / cnt : midi[f];
  }

  return trend;
}

export function computeLocalSlopeStPerSec(
  midi: Float32Array,
  voiced: Uint8Array,
  f: number,
  startF: number,
  endF: number,
  hopSec: number
): number {
  const fL = Math.max(startF, f - 2);
  const fR = Math.min(endF, f + 2);
  if (fR <= fL || !voiced[fL] || !voiced[fR]) {
    return 0;
  }
  return (midi[fR] - midi[fL]) / ((fR - fL) * hopSec);
}

/**
 * Compare l'erreur quadratique d'un modèle à 2 plateaux constants vs une rampe linéaire monotone
 * afin d'éliminer les scoops nasaux continus coupés artificiellement en deux.
 */
export function compareStepVsLinearRampRmse(params: {
  midi: Float32Array;
  voiced: Uint8Array;
  startF: number;
  endF: number;
  fRampStart: number;
  fRampEnd: number;
  leftMed: number;
  rightMed: number;
}): { plateauStepRmse: number; linearRmse: number } {
  const { midi, voiced, startF, endF, fRampStart, fRampEnd, leftMed, rightMed } = params;
  let cnt = 0;
  let sumX = 0;
  let sumY = 0;
  for (let f = startF; f <= endF; f++) {
    if (!voiced[f] || midi[f] <= 0) continue;
    sumX += f - startF;
    sumY += midi[f];
    cnt++;
  }
  if (cnt < 4) return { plateauStepRmse: 1, linearRmse: 0 };
  const meanX = sumX / cnt;
  const meanY = sumY / cnt;

  let covXY = 0;
  let varX = 0;
  for (let f = startF; f <= endF; f++) {
    if (!voiced[f] || midi[f] <= 0) continue;
    const dx = (f - startF) - meanX;
    covXY += dx * (midi[f] - meanY);
    varX += dx * dx;
  }
  const slope = varX > 1e-9 ? covXY / varX : 0;
  const intercept = meanY - slope * meanX;

  let linSq = 0;
  let stepSq = 0;
  let stepCnt = 0;
  for (let f = startF; f <= endF; f++) {
    if (!voiced[f] || midi[f] <= 0) continue;
    const pred = intercept + slope * (f - startF);
    const dl = midi[f] - pred;
    linSq += dl * dl;
    if (f <= fRampStart) {
      const ds = midi[f] - leftMed;
      stepSq += ds * ds;
      stepCnt++;
    } else if (f >= fRampEnd) {
      const ds = midi[f] - rightMed;
      stepSq += ds * ds;
      stepCnt++;
    }
  }
  return {
    plateauStepRmse: stepCnt > 0 ? Math.sqrt(stepSq / stepCnt) : 1,
    linearRmse: Math.sqrt(linSq / cnt),
  };
}
