/**
 * vocalEventMelismaDetector.ts
 * Détection des paliers de mélismes legato (>= 65 ms, >= 0.85 ST) avec immunité totale
 * au vibrato symétrique (4.5–7.5 Hz, ±0.85 ST) et rejet des portamentos / scoops rapides (< 55 ms).
 */

function quantileRangeStats(values: number[]): { median: number; halfSpread: number } {
  if (values.length === 0) {
    return { median: 0, halfSpread: 0 };
  }
  const sorted = [...values].sort((a, b) => a - b);
  const p10 = sorted[Math.floor(sorted.length * 0.10)];
  const p50 = sorted[Math.floor(sorted.length * 0.50)];
  const p90 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.90))];
  return {
    median: p50,
    halfSpread: (p90 - p10) * 0.5,
  };
}

function collectVoicedValues(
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

function computeLocalSlopeStPerSec(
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
  const minPlatF = Math.max(4, Math.ceil(minPlateauSec / hopSec));
  const minCoreF = Math.max(4, Math.ceil(0.055 / hopSec));
  const win165F = Math.max(12, Math.round(0.165 / hopSec));
  const maxRampHalfF = Math.max(3, Math.round(0.030 / hopSec));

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

    // Garde anti-vibrato : vérifie le déplacement inter-cycles sur la tendance neutre
    const leftTrendAnchor = trend[Math.max(0, fRampStart - startF)];
    const rightTrendAnchor = trend[Math.min(trend.length - 1, fRampEnd - startF)];
    const trendShift = Math.abs(rightTrendAnchor - leftTrendAnchor);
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
 * Détecte récursivement les frontières de mélisme legato (>= 65 ms par plateau, >= 0.85 ST)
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
    minPlateauSec = 0.065,
    stepThresholdSt = 0.85,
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
 * Calcule une hauteur MIDI flottante robuste par médiane pondérée sur le cœur stationnaire
 * d'un événement vocalique en excluant les rampes rapides en bordure (> 18 ST/s).
 */
export function computeRobustEventMidiFloat(
  midi: Float32Array,
  voiced: Uint8Array,
  conf: Float32Array,
  startF: number,
  endF: number,
  hopSec: number
): { midiFloat: number; meanConfidence: number } {
  const stationary: Array<{ m: number; w: number; c: number }> = [];
  const allVoiced: Array<{ m: number; w: number; c: number }> = [];
  const span = Math.max(1, endF - startF + 1);
  const edgeZone = Math.min(Math.floor(span * 0.28), Math.max(2, Math.round(0.055 / Math.max(0.002, hopSec))));

  for (let f = Math.max(0, startF); f <= Math.min(midi.length - 1, endF); f++) {
    if (!voiced[f] || midi[f] <= 0) {
      continue;
    }
    const c = Math.max(0.05, Math.min(1, conf[f] || 0.85));
    allVoiced.push({ m: midi[f], w: c, c });

    const inEdge = f < startF + edgeZone || f > endF - edgeZone;
    const fPrev = Math.max(startF, f - 1);
    const fNext = Math.min(endF, f + 1);
    const slope =
      fNext > fPrev && voiced[fPrev] && voiced[fNext]
        ? Math.abs(midi[fNext] - midi[fPrev]) / ((fNext - fPrev) * hopSec)
        : 0;
    if (!inEdge || slope <= 18) {
      stationary.push({ m: midi[f], w: c, c });
    }
  }

  const chosen = stationary.length >= 4 ? stationary : allVoiced;
  if (chosen.length === 0) {
    return { midiFloat: 0, meanConfidence: 0 };
  }

  const sorted = [...chosen].sort((a, b) => a.m - b.m);
  let totalW = 0;
  let confSum = 0;
  for (const item of sorted) {
    totalW += item.w;
    confSum += item.c;
  }

  let accW = 0;
  let medMidi = sorted[Math.floor(sorted.length / 2)].m;
  for (const item of sorted) {
    accW += item.w;
    if (accW >= totalW * 0.5) {
      medMidi = item.m;
      break;
    }
  }

  const rawMeanConf = confSum / sorted.length;
  return {
    midiFloat: Math.round(medMidi * 100) / 100,
    meanConfidence: Math.round(rawMeanConf * 1000) / 1000,
  };
}
