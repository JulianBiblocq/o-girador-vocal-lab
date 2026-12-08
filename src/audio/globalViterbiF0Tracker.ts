/**
 * globalViterbiF0Tracker.ts
 * Décodeur de Viterbi continu global sur toute la phrase [0 .. T-1] (pas 5 ms) :
 * - Treillis unifié combinant les K meilleurs candidats voisés et un état explicite Non-Voisé (U)
 * - Mémoire de registre inter-îlots décroissante exp(-dt / 0.45) pondérée anti-queue glottique
 * - Hystérésis symétrique Voisé <-> U préservant les voyelles brèves entre occlusives (`/bak/`).
 */
import type { PitchCurvePoint } from '../types/vocalPack.types';
import {
  computeReentryFromUnvoicedCost,
  computeUnvoicedEmissionCost,
  computeVoicedEmissionCost,
  computeVoicedToVoicedCost,
  type BiDomainPitchCandidate,
  type GlobalF0Frame,
  type GlobalViterbiOptions,
} from './globalViterbiF0Costs';

export type { BiDomainPitchCandidate, GlobalF0Frame, GlobalViterbiOptions };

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
  const uMemWeight = new Float64Array(T);

  let phrasePeakRms = 0;
  for (let t = 0; t < T; t++) {
    if (frames[t].rms > phrasePeakRms) phrasePeakRms = frames[t].rms;
  }
  const weakExitRmsFloor = Math.max(noiseFloor * 3.8, phrasePeakRms * 0.14);
  const reverbRmsFloor = phrasePeakRms > 0 ? Math.max(noiseFloor * 2.2, phrasePeakRms * 0.03) : 0;

  // Initialisation t = 0 : états 0..K0-1 (voisés, max 5) et état K0 (non-voisé U)
  const k0 = Math.min(STRIDE - 1, frames[0].candidates.length);
  for (let k = 0; k < k0; k++) {
    dp[k] = computeVoicedEmissionCost(frames[0].candidates[k], frames[0], noiseFloor, reverbRmsFloor) + 0.25;
    back[k] = 0;
  }
  dp[k0] = computeUnvoicedEmissionCost(frames[0], noiseFloor);
  back[k0] = 0;
  uMemMidi[0] = NaN;
  uMemTime[0] = frames[0].timeSec;
  uMemWeight[0] = 1.0;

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
      const emitV = computeVoicedEmissionCost(currCands[k], fCurr, noiseFloor, reverbRmsFloor);
      let bestCost =
        dp[prevOff + kp] +
        computeReentryFromUnvoicedCost(
          currCands[k],
          fCurr,
          uMemMidi[t - 1],
          uMemTime[t - 1],
          uMemWeight[t - 1],
          costUtoV,
          memoryTau,
          noiseFloor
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
    let nextMemWeight = uMemWeight[t - 1];

    for (let j = 0; j < kp; j++) {
      const score = dp[prevOff + j] + costVtoU + emitU;
      if (score < bestUCost) {
        bestUCost = score;
        bestUPrev = j;
        const isDyingTail = fPrev.rms < weakExitRmsFloor || prevCands[j].confidence < 0.45;
        nextMemMidi = prevCands[j].midiFloat;
        nextMemTime = fPrev.timeSec;
        nextMemWeight = isDyingTail ? 0.15 : 1.0;
      }
    }
    dp[currOff + kt] = bestUCost;
    back[currOff + kt] = bestUPrev;
    uMemMidi[t] = nextMemMidi;
    uMemTime[t] = nextMemTime;
    uMemWeight[t] = nextMemWeight;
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
