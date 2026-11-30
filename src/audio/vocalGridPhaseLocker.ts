/**
 * vocalGridPhaseLocker.ts
 * Étage 1 : Estimation conjointe `(deltaPhaseSec ∈ [-220 ms, +220 ms], alphaRubato ∈ [0.88, 1.12])`
 * sur toutes les syllabes de la phrase et projection inverse sur grille métrique (< 135 lignes).
 */
import type { TimeAnchor } from '../types/toadaDocument.types';
import type { PitchCurvePoint, VocalStepData } from '../types/vocalPack.types';
import { NO_ANACRUSIS_PRE_MARGIN_SEC, getPatternT1OffsetSec, getPatternTotalDurationSec } from '../utils/anacrusisTimingHelper';
import { buildPhaseLockTargetBricks } from './melodiaPhaseSnapHelper';

export const PHASE_LOCK_MAX_SHIFT_SEC = 0.220;
export const ALPHA_RUBATO_MIN = 0.88;
export const ALPHA_RUBATO_MAX = 1.12;

export interface CanonicalGridOrigin {
  beatDurationSec: number; measureDurationSec: number; canonicalT1Sec: number;
  effectiveT1Sec: number; gridStartSec: number; gridDurationSec: number; totalDurationSec: number;
}

export interface PhaseAndRubatoLockResult {
  deltaPhaseSec: number; lockedT1Sec: number; alphaRubato: number; confidence: number;
}

export function resolveCanonicalGridOrigin(params: {
  bpm: number; beatsPerMeasure: number; measuresCount: number; hasAnacrusis: boolean;
  explicitT1OffsetSec?: number | null; totalSteps?: number; subdivPerBeat?: number;
}): CanonicalGridOrigin {
  const beatDurationSec = 60 / Math.max(30, params.bpm || 88);
  const beatsPerM = Math.max(1, params.beatsPerMeasure || 4), measureDurationSec = beatsPerM * beatDurationSec;
  const hasAnac = params.hasAnacrusis !== false, canonicalT1Sec = hasAnac ? measureDurationSec : NO_ANACRUSIS_PRE_MARGIN_SEC;
  const effectiveT1Sec = getPatternT1OffsetSec(hasAnac, measureDurationSec, params.explicitT1OffsetSec);
  const gridStartSec = hasAnac ? effectiveT1Sec - measureDurationSec : effectiveT1Sec;
  const subdiv = Math.max(1, params.subdivPerBeat || 4);
  const defSteps = ((hasAnac ? beatsPerM : 0) + Math.max(1, params.measuresCount) * beatsPerM + 1) * subdiv;
  const stepsCount = params.totalSteps && params.totalSteps > 0 ? params.totalSteps : defSteps;
  const gridDurationSec = (stepsCount / subdiv) * beatDurationSec;
  const totalDurationSec = getPatternTotalDurationSec(hasAnac, params.measuresCount, measureDurationSec, 0.25, beatDurationSec, effectiveT1Sec);
  return { beatDurationSec, measureDurationSec, canonicalT1Sec, effectiveT1Sec, gridStartSec, gridDurationSec, totalDurationSec };
}

export function filterVocalBandZeroPhase(pcm: Float32Array, sampleRate: number, lowHz = 180, highHz = 3200): Float32Array {
  const n = pcm.length;
  if (n < 8 || sampleRate <= 0) return new Float32Array(pcm);
  const hpC = Math.exp((-2 * Math.PI * lowHz) / sampleRate), lpC = Math.exp((-2 * Math.PI * Math.min(highHz, sampleRate * 0.44)) / sampleRate);
  const pass = new Float32Array(n), out = new Float32Array(n);
  let hp = 0, xPrev = pcm[0], lp = 0;
  for (let i = 0; i < n; i++) { const x = pcm[i]; hp = hpC * (hp + x - xPrev); xPrev = x; lp = lpC * lp + (1 - lpC) * hp; pass[i] = lp; }
  hp = 0; xPrev = pass[n - 1]; lp = 0;
  for (let i = n - 1; i >= 0; i--) { const x = pass[i]; hp = hpC * (hp + x - xPrev); xPrev = x; lp = lpC * lp + (1 - lpC) * hp; out[i] = lp; }
  return out;
}

export function computeVocalBandEnvelope5ms(
  pcm: Float32Array, sampleRate: number, hopSec = 0.005
): { env: Float32Array; onsetFlux: Float32Array; hopSec: number } {
  if (!pcm?.length || sampleRate <= 0) return { env: new Float32Array(0), onsetFlux: new Float32Array(0), hopSec };
  const bp = filterVocalBandZeroPhase(pcm, sampleRate, 175, 3200), hi = filterVocalBandZeroPhase(pcm, sampleRate, 520, 3200);
  const hop = Math.max(16, Math.round(sampleRate * hopSec)), halfWin = Math.max(24, Math.round(sampleRate * 0.0075));
  const frames = Math.max(1, Math.ceil(bp.length / hop)), env = new Float32Array(frames), hiEnv = new Float32Array(frames), onsetFlux = new Float32Array(frames);
  for (let f = 0; f < frames; f++) {
    const c = Math.min(bp.length - 1, f * hop), s0 = Math.max(0, c - halfWin), s1 = Math.min(bp.length, c + halfWin), inv = 1 / Math.max(1, s1 - s0);
    let sq = 0, sqH = 0;
    for (let i = s0; i < s1; i++) { sq += bp[i] * bp[i]; sqH += hi[i] * hi[i]; }
    env[f] = Math.sqrt(sq * inv); hiEnv[f] = Math.sqrt(sqH * inv);
    onsetFlux[f] = f >= 2 ? Math.max(0, env[f] - env[f - 2]) + 0.55 * Math.abs(hiEnv[f] - hiEnv[f - 2]) : 0;
  }
  return { env, onsetFlux, hopSec: hop / sampleRate };
}

export function lockVocalGridPhase(params: {
  pcm: Float32Array; sampleRate: number; nominalT1Sec: number; bpm: number; beatsPerMeasure: number; hasAnacrusis: boolean;
  timeAnchors?: TimeAnchor[]; anacrusisSteps?: VocalStepData[]; mainSteps?: VocalStepData[];
  referenceMidiNotes?: number[] | null; subdivPerBeat?: number; maxShiftSec?: number; allowRubato?: boolean;
}): PhaseAndRubatoLockResult {
  const { pcm, sampleRate, nominalT1Sec, bpm, beatsPerMeasure, hasAnacrusis, maxShiftSec = PHASE_LOCK_MAX_SHIFT_SEC, allowRubato = true } = params;
  if (!pcm?.length || sampleRate <= 0) return { deltaPhaseSec: 0, lockedT1Sec: nominalT1Sec, alphaRubato: 1, confidence: 0 };
  const beatDur = 60 / Math.max(30, bpm || 88), B = Math.max(1, beatsPerMeasure || 4), subdiv = Math.max(1, params.subdivPerBeat || 4);
  const bricks = buildPhaseLockTargetBricks({ beatDur, B, hasAnacrusis, subdiv, anacrusisSteps: params.anacrusisSteps, mainSteps: params.mainSteps, timeAnchors: params.timeAnchors, referenceMidiNotes: params.referenceMidiNotes });
  if (bricks.length < 2) return { deltaPhaseSec: 0, lockedT1Sec: nominalT1Sec, alphaRubato: 1, confidence: 0 };

  const { env, onsetFlux, hopSec } = computeVocalBandEnvelope5ms(pcm, sampleRate, 0.005);
  const N = env.length, prefEnv = new Float64Array(N + 1);
  let maxEnv = 0;
  for (let i = 0; i < N; i++) { prefEnv[i + 1] = prefEnv[i] + env[i]; if (env[i] > maxEnv) maxEnv = env[i]; }
  if (maxEnv < 0.010) return { deltaPhaseSec: 0, lockedT1Sec: nominalT1Sec, alphaRubato: 1, confidence: 0 };

  const firstRel = bricks[0].relStartSec, lastRel = bricks[bricks.length - 1].relEndSec;
  const canRubato = allowRubato && bricks.length >= 4 && (lastRel - firstRel) >= 1.5 * beatDur;
  const evalAt = (dt: number, alpha: number): number => {
    const baseT1 = nominalT1Sec + dt, aFirst = baseT1 + alpha * firstRel, aLast = baseT1 + alpha * lastRel;
    if (aFirst < -0.05 || aLast > N * hopSec + 0.15) return -1e9;
    let score = 0, activeEnvSum = 0;
    for (let k = 0; k < bricks.length; k++) {
      const b = bricks[k], f0 = Math.max(0, Math.min(N - 1, Math.round((baseT1 + alpha * b.relStartSec) / hopSec)));
      const f1 = Math.max(f0 + 1, Math.min(N, Math.round((baseT1 + alpha * b.relEndSec) / hopSec)));
      const segEnv = prefEnv[f1] - prefEnv[f0], meanEnv = segEnv / (f1 - f0);
      activeEnvSum += segEnv;
      let peakFlux = 0;
      for (let df = -4; df <= 4; df++) { const fv = onsetFlux[Math.max(0, Math.min(N - 1, f0 + df))] || 0; if (fv > peakFlux) peakFlux = fv; }
      const preDip = b.precededByGap && f0 >= 4 ? Math.max(0, meanEnv - (prefEnv[f0] - prefEnv[Math.max(0, f0 - 6)]) / 6) * 0.45 : 0;
      score += b.bodyW * 0.62 * meanEnv + b.attackW * 1.48 * peakFlux + preDip + (meanEnv < maxEnv * 0.09 ? -0.18 * maxEnv * b.bodyW : 0);
    }
    const s0 = Math.max(0, Math.min(N, Math.round((aFirst - 0.50) / hopSec))), s1 = Math.max(s0, Math.min(N, Math.round((aLast + 0.40) / hopSec)));
    const leaked = Math.max(0, (prefEnv[s1] - prefEnv[s0]) - activeEnvSum) / Math.max(12, bricks.length * 7);
    const priors = (0.97 + 0.03 * Math.exp(-(dt * dt) / 0.125)) * (0.965 + 0.035 * Math.exp(-Math.pow((alpha - 1) / 0.09, 2) * 0.5));
    return Math.max(0, score - 0.90 * leaked) * priors;
  };

  const zeroScore = Math.max(1e-9, evalAt(0, 1));
  let bestDt = 0, bestAlpha = 1, bestScore = zeroScore;
  const maxMs = Math.round(maxShiftSec * 1000), aMin = canRubato ? ALPHA_RUBATO_MIN : 1, aMax = canRubato ? ALPHA_RUBATO_MAX : 1;
  for (let aInt = Math.round(aMin * 100); aInt <= Math.round(aMax * 100); aInt += 1) {
    for (let ms = -maxMs; ms <= maxMs; ms += 8) {
      const s = evalAt(ms / 1000, aInt / 100);
      if (s > bestScore) { bestScore = s; bestDt = ms / 1000; bestAlpha = aInt / 100; }
    }
  }
  for (let da = -8; da <= 8; da += 2) {
    const a = Math.max(aMin, Math.min(aMax, bestAlpha + da * 0.001));
    for (let dms = -8; dms <= 8; dms += 2) {
      const dt = Math.max(-maxShiftSec, Math.min(maxShiftSec, bestDt + dms / 1000)), s = evalAt(dt, a);
      if (s > bestScore) { bestScore = s; bestDt = dt; bestAlpha = a; }
    }
  }
  if (bestScore < zeroScore * 1.03 || (Math.abs(bestDt) < 0.008 && Math.abs(bestAlpha - 1) < 0.006)) {
    return { deltaPhaseSec: 0, lockedT1Sec: nominalT1Sec, alphaRubato: 1, confidence: 0.5 };
  }
  const lockedT1Sec = Math.max(0.01, Math.round((nominalT1Sec + bestDt) * 1000) / 1000);
  const alphaRubato = Math.abs(bestAlpha - 1) < 0.006 ? 1 : Math.round(bestAlpha * 10000) / 10000;
  return { deltaPhaseSec: Math.round(bestDt * 1000) / 1000, lockedT1Sec, alphaRubato, confidence: Math.min(1, (bestScore - zeroScore) / zeroScore) };
}

export function projectPitchCurveToMetricGrid(curve: PitchCurvePoint[], t1Sec: number, deltaT0Sec = 0, alphaRubato = 1): PitchCurvePoint[] {
  const effAlpha = Math.max(0.75, Math.min(1.35, alphaRubato || 1)), id = Math.abs(effAlpha - 1) < 0.004 && Math.abs(deltaT0Sec) < 0.002;
  return curve.map((pt) => {
    const audioT = pt.audioTimeSec ?? pt.timeSec, gridT = id ? audioT : t1Sec + (audioT - t1Sec - deltaT0Sec) / effAlpha;
    return { ...pt, timeSec: Math.round(gridT * 10000) / 10000, audioTimeSec: Math.round(audioT * 10000) / 10000 };
  });
}
