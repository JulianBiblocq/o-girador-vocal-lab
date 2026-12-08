/**
 * globalViterbiF0Costs.ts
 * Fonctions de coût d'émission (Voisé / Non-Voisé) et de transition inter-îlots (mémoire F0
 * pondérée anti-queue glottique + ré-entrée rapide sur éclosion vocalique franche)
 * pour `globalViterbiF0Tracker.ts` (Lot 1 & Lot 8a).
 */
import type { FrameVocalState } from '../types/vocalPack.types';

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

export function isStrongVocalBurstFrame(
  frame: GlobalF0Frame,
  cand: BiDomainPitchCandidate,
  noiseFloor: number
): boolean {
  return (
    !frame.isSibilantOrBreath &&
    !frame.hfDominant &&
    frame.rms > 6 * noiseFloor &&
    frame.zcr < 0.16 &&
    cand.aperiodicity < 0.30 &&
    cand.swipeScore >= 0.18
  );
}

export function computeVoicedEmissionCost(
  cand: BiDomainPitchCandidate,
  frame: GlobalF0Frame,
  noiseFloor: number,
  reverbRmsFloor: number
): number {
  const conf = Math.max(0.01, Math.min(0.99, cand.confidence));
  let cost = -Math.log(conf);
  if (cand.swipeScore < 0.14) cost += 1.35;
  if (frame.isSibilantOrBreath) cost += 4.2;
  if (frame.rms < noiseFloor) cost += 4.5;
  else if (reverbRmsFloor > 0 && frame.rms < reverbRmsFloor) cost += 1.15;
  return cost;
}

export function computeUnvoicedEmissionCost(frame: GlobalF0Frame, noiseFloor: number): number {
  if (frame.vocalState === 'silence' || frame.rms < noiseFloor || frame.candidates.length === 0) return 0.03;
  if (frame.isSibilantOrBreath) return 0.08;

  let maxConf = 0;
  let maxSwipe = 0;
  let hasStrongBurst = false;
  for (const c of frame.candidates) {
    if (c.confidence > maxConf) maxConf = c.confidence;
    if (c.swipeScore > maxSwipe) maxSwipe = c.swipeScore;
    if (isStrongVocalBurstFrame(frame, c, noiseFloor)) hasStrongBurst = true;
  }
  const cleanSnr = frame.hfDominant || frame.zcr > 0.24
    ? 0
    : Math.min(1.0, Math.max(0, (frame.rms / Math.max(1e-6, noiseFloor) - 1.0) / 4.0));
  const burstBonus = hasStrongBurst ? 0.35 : 0;
  return 0.45 + 2.35 * maxConf + 0.65 * maxSwipe + 0.35 * cleanSnr + burstBonus;
}

export function computeVoicedToVoicedCost(prevMidi: number, currMidi: number, opts: GlobalViterbiOptions): number {
  const diff = Math.abs(currMidi - prevMidi);
  if (diff <= 0.75) return 0.18 * diff * diff;
  if (diff <= 3.5) return 0.10 + 0.45 * (diff - 0.75);
  if (diff >= 10.5 && diff <= 13.5) return (opts.octaveJumpPenalty ?? 7.6) + 0.35 * Math.abs(diff - 12);
  if (diff >= 6.3 && diff <= 7.7) return (opts.fifthJumpPenalty ?? 3.4) + 0.30 * Math.abs(diff - 7);
  return Math.min(9.5, 1.15 * diff);
}

export function computeReentryFromUnvoicedCost(
  cand: BiDomainPitchCandidate,
  frame: GlobalF0Frame,
  lastVoicedMidi: number,
  lastVoicedTimeSec: number,
  lastMemoryWeight: number,
  switchBase: number,
  memoryTauSec: number,
  noiseFloor: number
): number {
  const strongBurst = isStrongVocalBurstFrame(frame, cand, noiseFloor);
  const effSwitchBase = strongBurst ? Math.min(switchBase, 0.38) : switchBase;
  if (!Number.isFinite(lastVoicedMidi)) return effSwitchBase;

  const dt = Math.max(0.005, frame.timeSec - lastVoicedTimeSec);
  const decay = Math.exp(-dt / memoryTauSec);
  const diff = Math.abs(cand.midiFloat - lastVoicedMidi);

  let regCost: number;
  if (diff <= 4.5) {
    regCost = 0.12 * diff;
  } else if (diff >= 10.5 && diff <= 13.5) {
    regCost = 4.4 + 0.25 * Math.abs(diff - 12);
  } else {
    regCost = Math.min(3.6, 0.28 * diff);
  }
  const isOctaveBand = diff >= 10.5 && diff <= 13.5;
  const burstAttenuation = strongBurst && !isOctaveBand ? 0.35 : 1.0;
  return effSwitchBase + decay * regCost * lastMemoryWeight * burstAttenuation;
}
