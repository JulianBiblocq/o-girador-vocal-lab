/**
 * globalViterbiF0Tracker.ts
 * Décodeur de Viterbi continu global sur toute la phrase [0 .. T-1] (pas 5 ms) :
 * - Treillis unifié combinant les K meilleurs candidats voisés et un état explicite Non-Voisé (U)
 * - Mémoire de registre inter-îlots décroissante exp(-dt / 0.45) à travers les consonnes sourdes (t, k, p, s, ch)
 * - Hystérésis symétrique Voisé <-> U supprimant les micro-trous de 5-10 ms sans déborder sur les consonnes.
 */
import type { PitchCurvePoint, FrameVocalState } from '../types/vocalPack.types';

export interface BiDomainPitchCandidate {
  midiFloat: number;
  confidence: number;
  swipeScore: number;
  aperiodicity: number;
}

export interface GlobalF0Frame {
  timeSec: number;
  rms: number;
  zcr: number;
  hfDominant: boolean;
  isSibilantOrBreath: boolean;
  vocalState: FrameVocalState;
  spectralFlux?: number;
  candidates: BiDomainPitchCandidate[];
}

export interface GlobalViterbiOptions {
  noiseFloor: number;
  octaveJumpPenalty?: number;
  fifthJumpPenalty?: number;
  switchToUnvoicedCost?: number;
  switchToVoicedCost?: number;
  memoryTauSec?: number;
}

/**
 * Estime le centre modal analytique d'une courbe F0 pondéré par rms * confidence^2
 * sur l'intégralité des trames voisées (sans amputer le registre grave).
 */
export function computeAnalyticalPhraseModalMidi(curve: PitchCurvePoint[]): number | null {
  const items: Array<{ midi: number; w: number }> = [];
  for (const pt of curve || []) {
    if (pt.voiced !== false && pt.midi !== null && Number.isFinite(pt.midiFloat) && pt.midiFloat >= 30 && pt.midiFloat <= 96) {
      const conf = pt.confidence ?? 0.8;
      const rms = pt.rms ?? 0.12;
      items.push({ midi: pt.midiFloat, w: Math.max(1e-6, rms * conf * conf) });
    }
  }
  if (!items.length) return null;

  items.sort((a, b) => a.midi - b.midi);
  let bestMidi = items[items.length >> 1].midi;
  let maxDensity = -1;
  for (const probe of items) {
    let acc = 0;
    for (const it of items) {
      const d = (it.midi - probe.midi) / 1.5;
      acc += it.w * Math.exp(-0.5 * d * d);
    }
    if (acc > maxDensity) {
      maxDensity = acc;
      bestMidi = probe.midi;
    }
  }
  return bestMidi;
}

function computeVoicedEmissionCost(cand: BiDomainPitchCandidate, frame: GlobalF0Frame, noiseFloor: number): number {
  const conf = Math.max(0.01, Math.min(0.99, cand.confidence));
  let cost = -Math.log(conf);
  if (cand.swipeScore < 0.14) cost += 1.35;
  if (frame.isSibilantOrBreath) cost += 4.2;
  if (frame.rms < noiseFloor) cost += 4.5;
  return cost;
}

function computeUnvoicedEmissionCost(frame: GlobalF0Frame, noiseFloor: number): number {
  if (frame.vocalState === 'silence' || frame.rms < noiseFloor || frame.candidates.length === 0) return 0.03;
  if (frame.isSibilantOrBreath) return 0.08;

  let maxConf = 0;
  let maxSwipe = 0;
  for (const c of frame.candidates) {
    if (c.confidence > maxConf) maxConf = c.confidence;
    if (c.swipeScore > maxSwipe) maxSwipe = c.swipeScore;
  }
  const snrBoost = Math.min(1.0, Math.max(0, (frame.rms / Math.max(1e-6, noiseFloor) - 1.0) / 4.0));
  return 0.45 + 2.35 * maxConf + 0.65 * maxSwipe + 0.35 * snrBoost;
}

function computeVoicedToVoicedCost(prevMidi: number, currMidi: number, opts: GlobalViterbiOptions): number {
  const diff = Math.abs(currMidi - prevMidi);
  if (diff <= 0.75) return 0.18 * diff * diff;
  if (diff <= 3.5) return 0.10 + 0.45 * (diff - 0.75);
  if (diff >= 10.5 && diff <= 13.5) return (opts.octaveJumpPenalty ?? 7.6) + 0.35 * Math.abs(diff - 12);
  if (diff >= 6.3 && diff <= 7.7) return (opts.fifthJumpPenalty ?? 3.4) + 0.30 * Math.abs(diff - 7);
  return Math.min(9.5, 1.15 * diff);
}

function computeReentryFromUnvoicedCost(
  currMidi: number,
  currTimeSec: number,
  lastVoicedMidi: number,
  lastVoicedTimeSec: number,
  switchBase: number,
  memoryTauSec: number
): number {
  if (!Number.isFinite(lastVoicedMidi)) return switchBase;
  const dt = Math.max(0.005, currTimeSec - lastVoicedTimeSec);
  const decay = Math.exp(-dt / memoryTauSec);
  const diff = Math.abs(currMidi - lastVoicedMidi);

  let regCost: number;
  if (diff <= 4.5) {
    regCost = 0.12 * diff;
  } else if (diff >= 10.5 && diff <= 13.5) {
    regCost = 4.4 + 0.25 * Math.abs(diff - 12);
  } else {
    regCost = Math.min(3.6, 0.28 * diff);
  }
  return switchBase + decay * regCost;
}

/**
 * Décode la trajectoire optimale F0 sur l'ensemble des trames [0 .. T-1] sans rupture de mémoire aux consonnes.
 */
export function trackGlobalViterbiF0(frames: GlobalF0Frame[], options: GlobalViterbiOptions): PitchCurvePoint[] {
  const T = frames.length;
  if (T === 0) return [];

  const noiseFloor = options.noiseFloor;
  const costVtoU = options.switchToUnvoicedCost ?? 0.75;
  const costUtoV = options.switchToVoicedCost ?? 0.75;
  const memoryTau = options.memoryTauSec ?? 0.45;

  const STRIDE = 6;
  const dp = new Float64Array(T * STRIDE);
  const back = new Int32Array(T * STRIDE);
  const uMemMidi = new Float64Array(T);
  const uMemTime = new Float64Array(T);

  // Initialisation t = 0 : états 0..K0-1 (voisés, max 5) et état K0 (non-voisé U)
  const k0 = Math.min(STRIDE - 1, frames[0].candidates.length);
  for (let k = 0; k < k0; k++) {
    dp[k] = computeVoicedEmissionCost(frames[0].candidates[k], frames[0], noiseFloor) + 0.25;
    back[k] = 0;
  }
  dp[k0] = computeUnvoicedEmissionCost(frames[0], noiseFloor);
  back[k0] = 0;
  uMemMidi[0] = NaN;
  uMemTime[0] = frames[0].timeSec;

  for (let t = 1; t < T; t++) {
    const fCurr = frames[t];
    const fPrev = frames[t - 1];
    const currCands = fCurr.candidates;
    const prevCands = fPrev.candidates;
    const kt = Math.min(STRIDE - 1, currCands.length);
    const kp = Math.min(STRIDE - 1, prevCands.length);
    const currOff = t * STRIDE;
    const prevOff = (t - 1) * STRIDE;

    // 1. Transitions vers chaque candidat voisé k de la trame t
    for (let k = 0; k < kt; k++) {
      const emitV = computeVoicedEmissionCost(currCands[k], fCurr, noiseFloor);
      let bestCost =
        dp[prevOff + kp] +
        computeReentryFromUnvoicedCost(
          currCands[k].midiFloat,
          fCurr.timeSec,
          uMemMidi[t - 1],
          uMemTime[t - 1],
          costUtoV,
          memoryTau
        ) +
        emitV;
      let bestPrev = kp;

      for (let j = 0; j < kp; j++) {
        const score = dp[prevOff + j] + computeVoicedToVoicedCost(prevCands[j].midiFloat, currCands[k].midiFloat, options) + emitV;
        if (score < bestCost) {
          bestCost = score;
          bestPrev = j;
        }
      }
      dp[currOff + k] = bestCost;
      back[currOff + k] = bestPrev;
    }

    // 2. Transitions vers l'état non-voisé U (indice kt à t)
    const emitU = computeUnvoicedEmissionCost(fCurr, noiseFloor);
    let bestUCost = dp[prevOff + kp] + emitU;
    let bestUPrev = kp;
    let nextMemMidi = uMemMidi[t - 1];
    let nextMemTime = uMemTime[t - 1];

    for (let j = 0; j < kp; j++) {
      const score = dp[prevOff + j] + costVtoU + emitU;
      if (score < bestUCost) {
        bestUCost = score;
        bestUPrev = j;
        nextMemMidi = prevCands[j].midiFloat;
        nextMemTime = fPrev.timeSec;
      }
    }
    dp[currOff + kt] = bestUCost;
    back[currOff + kt] = bestUPrev;
    uMemMidi[t] = nextMemMidi;
    uMemTime[t] = nextMemTime;
  }

  // Rétro-traçage optimal global de T-1 à 0
  const lastOff = (T - 1) * STRIDE;
  const lastStates = Math.min(STRIDE - 1, frames[T - 1].candidates.length) + 1;
  let bestState = lastStates - 1;
  let minFinal = dp[lastOff + bestState];
  for (let s = 0; s < lastStates; s++) {
    if (dp[lastOff + s] < minFinal) {
      minFinal = dp[lastOff + s];
      bestState = s;
    }
  }

  const optimalStates = new Int32Array(T);
  for (let t = T - 1, cur = bestState; t >= 0; t--) {
    optimalStates[t] = cur;
    cur = back[t * STRIDE + cur];
  }

  const out: PitchCurvePoint[] = [];
  for (let t = 0; t < T; t++) {
    const f = frames[t];
    const st = optimalStates[t];
    const isUnvoiced = st >= f.candidates.length;
    const tRounded = Math.round(f.timeSec * 10000) / 10000;
    const rmsRounded = Math.round(f.rms * 10000) / 10000;
    const zcrRounded = Math.round(f.zcr * 1000) / 1000;
    const fluxRounded = f.spectralFlux !== undefined ? Math.round(f.spectralFlux * 10000) / 10000 : undefined;

    if (!isUnvoiced) {
      const cand = f.candidates[st];
      const m = Math.round(cand.midiFloat * 100) / 100;
      out.push({
        timeSec: tRounded,
        midiFloat: m,
        midi: m,
        voiced: true,
        isBridge: false,
        confidence: Math.round(cand.confidence * 1000) / 1000,
        rms: rmsRounded,
        zcr: zcrRounded,
        hfDominant: f.hfDominant,
        vocalState: 'voiced_vowel',
        spectralFlux: fluxRounded,
      });
    } else {
      const prevWasVoiced = t > 0 && optimalStates[t - 1] < frames[t - 1].candidates.length;
      const nextIsVoiced = t + 1 < T && optimalStates[t + 1] < frames[t + 1].candidates.length;
      if (prevWasVoiced || nextIsVoiced || t % 2 === 0) {
        out.push({
          timeSec: tRounded,
          midiFloat: 0,
          midi: null,
          voiced: false,
          isBridge: false,
          confidence: 0,
          rms: rmsRounded,
          zcr: zcrRounded,
          hfDominant: f.hfDominant,
          vocalState: f.rms < noiseFloor ? 'silence' : 'unvoiced_consonant',
          spectralFlux: fluxRounded,
        });
      }
    }
  }
  return out;
}
