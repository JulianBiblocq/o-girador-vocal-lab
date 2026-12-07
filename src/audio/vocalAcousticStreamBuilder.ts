/**
 * vocalAcousticStreamBuilder.ts
 * Étage 3 : Flux acoustique continu à 5 ms sur `audioTimeSec ?? timeSec` propulsé par le profil
 * multi-bandes P-Center (`eVowel` + impulsion d'éclosion vocalique `pCenterNorm`) et tables préfixes O(1).
 */
import type { PitchCurvePoint } from '../types/vocalPack.types';
import { isVoicedPitchPoint } from './pitchCurveCleaner';
import {
  computePhoneticPCenterProfile,
  type PhoneticPCenterProfile,
} from './pCenterPhoneticDetector';

export const DTW_HOP_SEC = 0.005;

export interface AcousticStream5ms {
  count: number;
  hopSec: number;
  voiced: Uint8Array;
  midiFloat: Float32Array;
  rmsNorm: Float32Array;
  pCenterNorm: Float32Array;
  valley: Uint8Array;
  pitchStep: Float32Array;
  prefVoiced: Int32Array;
  prefW: Float64Array;
  prefWMidi: Float64Array;
  prefWMidiSq: Float64Array;
  prefValley: Int32Array;
  pCenterProfile?: PhoneticPCenterProfile;
}

const ptAudioSec = (p: PitchCurvePoint): number => p.audioTimeSec ?? p.timeSec;
const isRealVowelPoint = (p?: PitchCurvePoint | null): boolean => Boolean(p && !p.isBridge && isVoicedPitchPoint(p));

export function buildAcousticStream5ms(params: {
  pitchCurve: PitchCurvePoint[];
  maxTimeSec: number;
  pcm?: Float32Array | null;
  sampleRate?: number;
}): AcousticStream5ms {
  const { pitchCurve, maxTimeSec, pcm, sampleRate = 48000 } = params;
  const count = Math.max(4, Math.ceil(Math.max(0.2, maxTimeSec) / DTW_HOP_SEC) + 1);
  const voiced = new Uint8Array(count);
  const midiFloat = new Float32Array(count);
  const rmsRaw = new Float32Array(count);
  const confArr = new Float32Array(count);
  const pCenterRaw = new Float32Array(count);

  const sorted = [...(pitchCurve || [])].sort((a, b) => ptAudioSec(a) - ptAudioSec(b));
  let ptr = 0;
  for (let f = 0; f < count; f++) {
    const t = f * DTW_HOP_SEC;
    while (ptr + 1 < sorted.length && ptAudioSec(sorted[ptr + 1]) <= t) {
      ptr++;
    }
    const left = sorted[ptr];
    const right = sorted[ptr + 1];
    const tL = left ? ptAudioSec(left) : -1;
    const tR = right ? ptAudioSec(right) : -1;
    const near = right && Math.abs(tR - t) < Math.abs(tL - t) ? right : left;
    const tN = near ? ptAudioSec(near) : -1;
    const exactHit = Boolean(near && Math.abs(tN - t) <= 0.0035 && isRealVowelPoint(near));
    const bridgedHit = Boolean(
      left && right && t >= tL && t <= tR && tR - tL <= 0.032 && isRealVowelPoint(left) && isRealVowelPoint(right)
    );

    if ((exactHit || bridgedHit) && near) {
      voiced[f] = 1;
      midiFloat[f] = bridgedHit && left && right && tR > tL
        ? left.midiFloat + ((t - tL) / (tR - tL)) * (right.midiFloat - left.midiFloat)
        : near.midiFloat;
      confArr[f] = Math.max(0.15, Math.min(1, near.confidence ?? 0.9));
      rmsRaw[f] = near.rms ?? 0.22;
      pCenterRaw[f] = near.spectralFlux ?? 0;
    } else if (near && Math.abs(tN - t) <= 0.010) {
      rmsRaw[f] = near.rms ?? 0;
    }
  }

  let pCenterProfile: PhoneticPCenterProfile | undefined;
  if (pcm && pcm.length > 0 && sampleRate > 0) {
    pCenterProfile = computePhoneticPCenterProfile(pcm, sampleRate, {
      hopSec: DTW_HOP_SEC,
      pitchCurve: sorted,
    });
    for (let f = 0; f < count; f++) {
      const t = f * DTW_HOP_SEC;
      const idx = Math.min(pCenterProfile.count - 1, Math.round((t - pCenterProfile.originSec) / pCenterProfile.hopSec));
      if (idx >= 0 && pCenterProfile.count > 0) {
        rmsRaw[f] = Math.max(rmsRaw[f] * 0.25, pCenterProfile.eVowel[idx]);
        pCenterRaw[f] = pCenterProfile.pCenterImpulse[idx];
      }
    }
  } else {
    for (let f = 1; f < count; f++) {
      pCenterRaw[f] = Math.max(
        pCenterRaw[f],
        Math.max(0, rmsRaw[f] - rmsRaw[f - 1]) + (voiced[f] && !voiced[f - 1] ? 0.12 : 0)
      );
    }
  }

  const rmsVals = Array.from(rmsRaw).filter((v) => v > 1e-4).sort((a, b) => a - b);
  const p92Rms = Math.max(0.015, rmsVals[Math.floor(rmsVals.length * 0.92)] ?? 0.2);
  const fluxVals = Array.from(pCenterRaw).filter((v) => v > 1e-5).sort((a, b) => a - b);
  const p95Flux = Math.max(0.005, fluxVals[Math.floor(fluxVals.length * 0.95)] ?? 0.05);

  const rmsNorm = new Float32Array(count);
  const pCenterNorm = new Float32Array(count);
  const valley = new Uint8Array(count);
  const pitchStep = new Float32Array(count);
  const prefVoiced = new Int32Array(count + 1);
  const prefValley = new Int32Array(count + 1);
  const prefW = new Float64Array(count + 1);
  const prefWMidi = new Float64Array(count + 1);
  const prefWMidiSq = new Float64Array(count + 1);

  for (let f = 0; f < count; f++) {
    rmsNorm[f] = Math.min(1.2, rmsRaw[f] / p92Rms);
    pCenterNorm[f] = Math.min(1.5, pCenterRaw[f] / p95Flux);
    if (f > 0 && voiced[f] && voiced[f - 1]) {
      pitchStep[f] = Math.abs(midiFloat[f] - midiFloat[f - 1]);
    }

    let localPeak = rmsNorm[f];
    for (let k = Math.max(0, f - 8); k <= Math.min(count - 1, f + 8); k++) {
      if (rmsNorm[k] > localPeak) localPeak = rmsNorm[k];
    }

    valley[f] = !voiced[f] || (localPeak > 0.18 && rmsNorm[f] < localPeak * 0.34) ? 1 : 0;
    const w = voiced[f] ? Math.max(0.02, rmsNorm[f] * confArr[f]) : 0;

    prefVoiced[f + 1] = prefVoiced[f] + voiced[f];
    prefValley[f + 1] = prefValley[f] + valley[f];
    prefW[f + 1] = prefW[f] + w;
    prefWMidi[f + 1] = prefWMidi[f] + w * midiFloat[f];
    prefWMidiSq[f + 1] = prefWMidiSq[f] + w * midiFloat[f] * midiFloat[f];
  }

  return {
    count,
    hopSec: DTW_HOP_SEC,
    voiced,
    midiFloat,
    rmsNorm,
    pCenterNorm,
    valley,
    pitchStep,
    prefVoiced,
    prefW,
    prefWMidi,
    prefWMidiSq,
    prefValley,
    ...(pCenterProfile ? { pCenterProfile } : {}),
  };
}
