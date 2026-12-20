/**
 * autoSnapshotAcoustics.ts
 * Mesures acoustiques résumées par événement vocal pour `InitialAutoSnapshot` :
 * ratio harmonique H2-H3/H1 (Goertzel exact) et dérive d'attaque scoopCents70ms.
 */
import type { PitchCurvePoint } from '../../types/vocalPack.types';
import { DEFAULT_REFERENCE_PITCH_HZ, sanitizePitchHz } from '../pitchHzContract';

function fnv1aUpdate(hash: number, str: string): number {
  let h = hash;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h;
}

export function computeSnapshotHash(input: string): string {
  return `snap_${(fnv1aUpdate(0x811c9dc5, input) >>> 0).toString(16)}`;
}

function goertzelMag(pcm: Float32Array, startIdx: number, len: number, freqHz: number, sampleRate: number): number {
  if (freqHz <= 20 || freqHz >= sampleRate * 0.45 || len < 32) return 0;
  const omega = (2 * Math.PI * freqHz) / sampleRate;
  const coeff = 2 * Math.cos(omega);
  let q1 = 0;
  let q2 = 0;
  for (let i = 0; i < len; i++) {
    const win = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (len - 1)));
    const q0 = coeff * q1 - q2 + pcm[startIdx + i] * win;
    q2 = q1;
    q1 = q0;
  }
  return Math.sqrt(Math.max(0, q1 * q1 + q2 * q2 - q1 * q2 * coeff));
}

export function measureH23ToH1Ratio(
  pcm: Float32Array | null | undefined,
  sampleRate: number,
  startSec: number,
  endSec: number,
  midiFloat: number | null,
  referencePitchHz: number = DEFAULT_REFERENCE_PITCH_HZ
): number {
  if (!pcm?.length || sampleRate <= 0 || midiFloat === null || midiFloat <= 0) return 1.0;
  const f0 = sanitizePitchHz(referencePitchHz) * Math.pow(2, (midiFloat - 69) / 12);
  const midSec = 0.5 * (startSec + endSec);
  const winLen = Math.min(pcm.length, Math.max(128, Math.round(sampleRate * 0.035)));
  const s0 = Math.max(0, Math.min(pcm.length - winLen, Math.round(midSec * sampleRate) - (winLen >> 1)));
  if (s0 + winLen > pcm.length) return 1.0;
  const h1 = goertzelMag(pcm, s0, winLen, f0, sampleRate);
  const h2 = goertzelMag(pcm, s0, winLen, f0 * 2, sampleRate);
  const h3 = goertzelMag(pcm, s0, winLen, f0 * 3, sampleRate);
  return Math.round(((h2 + h3) / Math.max(1e-6, h1)) * 100) / 100;
}

export function measureScoopCents70ms(curve: PitchCurvePoint[], startSec: number, endSec: number): number {
  const early: number[] = [];
  const body: number[] = [];
  const tEarlyEnd = Math.min(endSec, startSec + 0.035);
  const tScoopEnd = Math.min(endSec, startSec + 0.095);
  for (const pt of curve) {
    if (pt.voiced === false || pt.isBridge || !Number.isFinite(pt.midiFloat) || pt.midiFloat <= 0) continue;
    const t = pt.audioTimeSec ?? pt.timeSec;
    if (t >= startSec && t <= tEarlyEnd) early.push(pt.midiFloat);
    else if (t > tEarlyEnd && t <= tScoopEnd) body.push(pt.midiFloat);
  }
  if (early.length === 0 || body.length === 0) return 0;
  early.sort((a, b) => a - b);
  body.sort((a, b) => a - b);
  return Math.round((body[body.length >> 1] - early[early.length >> 1]) * 100);
}
