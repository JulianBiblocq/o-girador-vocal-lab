/**
 * vocalPhaseEstimatorCore.ts
 * Estimateurs paramétriques non-destructifs `(grooveOffsetSec, alphaRubato)` sur événements continus
 * `VocalAcousticEvent[]` (ancrés ou libres) et repli enveloppe 5 ms (< 200 L utiles).
 */
import type { PhaseTemplateBrick } from './melodiaPhaseSnapHelper';
import type { VocalAcousticEvent } from './vocalEventTypes';

export const GROOVE_OFFSET_MIN_SEC = -0.055;
export const GROOVE_OFFSET_MAX_SEC = 0.085;
export const PHASE_LOCK_MAX_SHIFT_SEC = GROOVE_OFFSET_MAX_SEC;
export const ALPHA_RUBATO_MIN = 0.95;
export const ALPHA_RUBATO_MAX = 1.05;

export interface PhaseAndRubatoLockResult {
  grooveOffsetSec: number;
  /** Alias de lecture rétrocompatible (= grooveOffsetSec). */
  deltaPhaseSec: number;
  lockedT1Sec: number;
  alphaRubato: number;
  confidence: number;
}

export function buildPhaseLockResult(
  nominalT1Sec: number,
  grooveOffsetSec: number,
  alphaRubato: number,
  confidence: number
): PhaseAndRubatoLockResult {
  const roundedGroove = Math.round(grooveOffsetSec * 1000) / 1000;
  const roundedAlpha = Math.abs(alphaRubato - 1) < 0.006 ? 1 : Math.round(alphaRubato * 10000) / 10000;
  const lockedT1Sec = Math.max(0.01, Math.round((nominalT1Sec + roundedGroove) * 1000) / 1000);
  return {
    grooveOffsetSec: roundedGroove,
    deltaPhaseSec: roundedGroove,
    lockedT1Sec,
    alphaRubato: roundedAlpha,
    confidence: Math.max(0, Math.min(1, confidence)),
  };
}

export function estimateGrooveFromAnchoredEvents(params: {
  bricks: PhaseTemplateBrick[];
  attackEvents: VocalAcousticEvent[];
  nominalT1Sec: number;
  beatDur: number;
  dtMin: number;
  dtMax: number;
  allowRubato: boolean;
}): PhaseAndRubatoLockResult {
  const { bricks, attackEvents, nominalT1Sec, beatDur, dtMin, dtMax, allowRubato } = params;
  const firstRel = bricks[0].relStartSec;
  const lastRel = bricks[bricks.length - 1].relEndSec;
  const canRubato = allowRubato && bricks.length >= 4 && lastRel - firstRel >= 1.5 * beatDur;
  const maxPeakE = Math.max(1e-4, ...attackEvents.map((e) => e.peakVowelEnergy));
  const sigma = 0.036;

  const evalAt = (dt: number, alpha: number): number => {
    let score = 0;
    for (let k = 0; k < bricks.length; k++) {
      const b = bricks[k];
      const tExp = nominalT1Sec + dt + alpha * b.relStartSec;
      let bestMatch = 0;
      for (let e = 0; e < attackEvents.length; e++) {
        const ev = attackEvents[e];
        const dist = ev.pCenterSec - tExp;
        const gauss = Math.exp(-0.5 * (dist / sigma) * (dist / sigma));
        const salience = 0.65 + 0.35 * Math.min(1, ev.peakVowelEnergy / maxPeakE);
        const cand = gauss * salience;
        if (cand > bestMatch) bestMatch = cand;
      }
      score += b.attackW * bestMatch;
    }
    const priorDt = 0.985 + 0.015 * Math.exp(-(dt * dt) / 0.02);
    const priorAlpha = 0.98 + 0.02 * Math.exp(-Math.pow((alpha - 1) / 0.04, 2));
    return score * priorDt * priorAlpha;
  };

  const zeroScore = Math.max(1e-9, evalAt(0, 1));
  let bestDt = 0;
  let bestAlpha = 1;
  let bestScore = zeroScore;

  const aMin = canRubato ? ALPHA_RUBATO_MIN : 1;
  const aMax = canRubato ? ALPHA_RUBATO_MAX : 1;
  const minMs = Math.round(dtMin * 1000);
  const maxMs = Math.round(dtMax * 1000);

  for (let aInt = Math.round(aMin * 100); aInt <= Math.round(aMax * 100); aInt += 1) {
    for (let ms = minMs; ms <= maxMs; ms += 4) {
      const s = evalAt(ms / 1000, aInt / 100);
      if (s > bestScore) {
        bestScore = s;
        bestDt = ms / 1000;
        bestAlpha = aInt / 100;
      }
    }
  }
  for (let da = -6; da <= 6; da += 2) {
    const a = Math.max(aMin, Math.min(aMax, bestAlpha + da * 0.001));
    for (let dms = -4; dms <= 4; dms += 1) {
      const dt = Math.max(dtMin, Math.min(dtMax, bestDt + dms / 1000));
      const s = evalAt(dt, a);
      if (s > bestScore) {
        bestScore = s;
        bestDt = dt;
        bestAlpha = a;
      }
    }
  }

  if (bestScore < zeroScore * 1.02 || (Math.abs(bestDt) < 0.008 && Math.abs(bestAlpha - 1) < 0.006)) {
    return buildPhaseLockResult(nominalT1Sec, 0, 1, 0.5);
  }
  return buildPhaseLockResult(nominalT1Sec, bestDt, bestAlpha, (bestScore - zeroScore) / zeroScore);
}

export function estimateGrooveFromFreeEvents(params: {
  attackEvents: VocalAcousticEvent[];
  nominalT1Sec: number;
  stepDur: number;
  dtMin: number;
  dtMax: number;
}): PhaseAndRubatoLockResult {
  const { attackEvents, nominalT1Sec, stepDur, dtMin, dtMax } = params;
  const maxPeakE = Math.max(1e-4, ...attackEvents.map((e) => e.peakVowelEnergy));
  const sigma = 0.024;

  const evalFree = (dt: number): number => {
    let score = 0;
    for (const ev of attackEvents) {
      const rel = ev.pCenterSec - (nominalT1Sec + dt);
      const nearestStep = Math.round(rel / stepDur) * stepDur;
      const residual = rel - nearestStep;
      const w = 0.5 + 0.5 * Math.min(1, ev.peakVowelEnergy / maxPeakE);
      score += w * Math.exp(-0.5 * (residual / sigma) * (residual / sigma));
    }
    return score * (0.985 + 0.015 * Math.exp(-(dt * dt) / 0.02));
  };

  const zeroScore = Math.max(1e-9, evalFree(0));
  let bestDt = 0;
  let bestScore = zeroScore;
  const minMs = Math.round(dtMin * 1000);
  const maxMs = Math.round(dtMax * 1000);

  for (let ms = minMs; ms <= maxMs; ms += 2) {
    const dt = ms / 1000;
    const s = evalFree(dt);
    if (s > bestScore) {
      bestScore = s;
      bestDt = dt;
    }
  }
  if (bestScore < zeroScore * 1.08 || Math.abs(bestDt) < 0.010) {
    return buildPhaseLockResult(nominalT1Sec, 0, 1, 0.5);
  }
  return buildPhaseLockResult(nominalT1Sec, bestDt, 1, (bestScore - zeroScore) / zeroScore);
}

export function estimateGrooveFromBandEnvelope(params: {
  bricks: PhaseTemplateBrick[];
  env: Float32Array;
  onsetFlux: Float32Array;
  hopSec: number;
  nominalT1Sec: number;
  beatDur: number;
  dtMin: number;
  dtMax: number;
  allowRubato: boolean;
}): PhaseAndRubatoLockResult {
  const { bricks, env, onsetFlux, hopSec, nominalT1Sec, beatDur, dtMin, dtMax, allowRubato } = params;
  const N = env.length;
  const prefEnv = new Float64Array(N + 1);
  let maxEnv = 0;
  for (let i = 0; i < N; i++) {
    prefEnv[i + 1] = prefEnv[i] + env[i];
    if (env[i] > maxEnv) maxEnv = env[i];
  }
  if (maxEnv < 0.010) {
    return buildPhaseLockResult(nominalT1Sec, 0, 1, 0);
  }

  const firstRel = bricks[0].relStartSec;
  const lastRel = bricks[bricks.length - 1].relEndSec;
  const canRubato = allowRubato && bricks.length >= 4 && lastRel - firstRel >= 1.5 * beatDur;

  const evalAt = (dt: number, alpha: number): number => {
    const baseT1 = nominalT1Sec + dt;
    const aFirst = baseT1 + alpha * firstRel;
    const aLast = baseT1 + alpha * lastRel;
    if (aFirst < -0.05 || aLast > N * hopSec + 0.15) return -1e9;
    let score = 0;
    let activeEnvSum = 0;
    for (let k = 0; k < bricks.length; k++) {
      const b = bricks[k];
      const f0 = Math.max(0, Math.min(N - 1, Math.round((baseT1 + alpha * b.relStartSec) / hopSec)));
      const f1 = Math.max(f0 + 1, Math.min(N, Math.round((baseT1 + alpha * b.relEndSec) / hopSec)));
      const segEnv = prefEnv[f1] - prefEnv[f0];
      const meanEnv = segEnv / (f1 - f0);
      activeEnvSum += segEnv;
      let peakFlux = 0;
      for (let df = -4; df <= 4; df++) {
        const fv = onsetFlux[Math.max(0, Math.min(N - 1, f0 + df))] || 0;
        if (fv > peakFlux) peakFlux = fv;
      }
      const preDip =
        b.precededByGap && f0 >= 4
          ? Math.max(0, meanEnv - (prefEnv[f0] - prefEnv[Math.max(0, f0 - 6)]) / 6) * 0.45
          : 0;
      score +=
        b.bodyW * 0.62 * meanEnv +
        b.attackW * 1.48 * peakFlux +
        preDip +
        (meanEnv < maxEnv * 0.09 ? -0.18 * maxEnv * b.bodyW : 0);
    }
    const s0 = Math.max(0, Math.min(N, Math.round((aFirst - 0.50) / hopSec)));
    const s1 = Math.max(s0, Math.min(N, Math.round((aLast + 0.40) / hopSec)));
    const leaked = Math.max(0, prefEnv[s1] - prefEnv[s0] - activeEnvSum) / Math.max(12, bricks.length * 7);
    const priors =
      (0.97 + 0.03 * Math.exp(-(dt * dt) / 0.125)) *
      (0.965 + 0.035 * Math.exp(-Math.pow((alpha - 1) / 0.09, 2) * 0.5));
    return Math.max(0, score - 0.90 * leaked) * priors;
  };

  const zeroScore = Math.max(1e-9, evalAt(0, 1));
  let bestDt = 0;
  let bestAlpha = 1;
  let bestScore = zeroScore;
  const minMs = Math.round(dtMin * 1000);
  const maxMs = Math.round(dtMax * 1000);
  const aMin = canRubato ? ALPHA_RUBATO_MIN : 1;
  const aMax = canRubato ? ALPHA_RUBATO_MAX : 1;

  for (let aInt = Math.round(aMin * 100); aInt <= Math.round(aMax * 100); aInt += 1) {
    for (let ms = minMs; ms <= maxMs; ms += 6) {
      const s = evalAt(ms / 1000, aInt / 100);
      if (s > bestScore) {
        bestScore = s;
        bestDt = ms / 1000;
        bestAlpha = aInt / 100;
      }
    }
  }
  for (let da = -6; da <= 6; da += 2) {
    const a = Math.max(aMin, Math.min(aMax, bestAlpha + da * 0.001));
    for (let dms = -6; dms <= 6; dms += 1) {
      const dt = Math.max(dtMin, Math.min(dtMax, bestDt + dms / 1000));
      const s = evalAt(dt, a);
      if (s > bestScore) {
        bestScore = s;
        bestDt = dt;
        bestAlpha = a;
      }
    }
  }

  if (bestScore < zeroScore * 1.03 || (Math.abs(bestDt) < 0.008 && Math.abs(bestAlpha - 1) < 0.006)) {
    return buildPhaseLockResult(nominalT1Sec, 0, 1, 0.5);
  }
  return buildPhaseLockResult(nominalT1Sec, bestDt, bestAlpha, (bestScore - zeroScore) / zeroScore);
}
