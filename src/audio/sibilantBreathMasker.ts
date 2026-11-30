/**
 * sibilantBreathMasker.ts
 * Masquage acoustique Melodyne 5 des consonnes sourdes/sifflantes (`ZCR > 0.28` et énergie `> 3000 Hz` > `< 900 Hz`
 * sur bande large continue sans trou fréquentiel) et calcul des Blobs RMS 24 bins par brique (< 138 lignes).
 */
import type { PitchCurvePoint, VocalStepData } from '../types/vocalPack.types';
import { getStepTimeWindowSec, findLastTiedStepIndex } from '../utils/tripletBeatHelper';
import { cleanPitchCurve, invalidatePitchPoint, isVoicedPitchPoint } from './pitchCurveCleaner';

export interface SibilantFrameDiagnosis {
  isSibilantOrBreath: boolean;
  hfToVocalRatio: number;
  zcrRatio: number;
  zcrHz: number;
  rms: number;
}

export function analyzeFrameSibilantBreath(
  pcm: Float32Array,
  sampleRate: number,
  startIdx = 0,
  frameLen?: number,
  noiseFloor = 0.0022
): SibilantFrameDiagnosis {
  const len = Math.min(pcm.length - startIdx, frameLen ?? pcm.length);
  if (len < 24 || sampleRate <= 0) return { isSibilantOrBreath: true, hfToVocalRatio: 0, zcrRatio: 0, zcrHz: 0, rms: 0 };

  const a900 = 1 - Math.exp((-2 * Math.PI * 900) / sampleRate);
  const a3000 = Math.exp((-2 * Math.PI * Math.min(3000, sampleRate * 0.45)) / sampleRate);
  let sumSq = 0, crossings = 0, lp1 = pcm[startIdx], lp2 = pcm[startIdx], hp1 = 0, hp2 = 0, prevX = pcm[startIdx], prevHp = 0;
  let eLow900 = 0, eHigh3000 = 0;

  for (let i = 0; i < len; i++) {
    const v = pcm[startIdx + i];
    sumSq += v * v;
    if (i > 0 && ((prevX >= 0 && v < 0) || (prevX < 0 && v >= 0))) crossings++;
    lp1 += a900 * (v - lp1); lp2 += a900 * (lp1 - lp2);
    hp1 = a3000 * (hp1 + v - prevX); hp2 = a3000 * (hp2 + hp1 - prevHp);
    prevX = v; prevHp = hp1;
    eLow900 += lp2 * lp2; eHigh3000 += hp2 * hp2;
  }

  const rms = Math.sqrt(sumSq / len);
  const zcrRatio = crossings / Math.max(1, len - 1);
  const zcrHz = zcrRatio * (sampleRate * 0.5);
  if (rms < noiseFloor) return { isSibilantOrBreath: true, hfToVocalRatio: 0, zcrRatio, zcrHz, rms };

  const hfToVocalRatio = eHigh3000 / Math.max(1e-12, eLow900);
  // Condition stricte Étage 2.2b : consonne sourde/sifflante avérée (ZCR > 0.28 ET énergie > 3000 Hz dominante sur < 900 Hz)
  const isSibilantOrBreath = zcrRatio > 0.28 && hfToVocalRatio > 1.10;
  return { isSibilantOrBreath, hfToVocalRatio, zcrRatio, zcrHz, rms };
}

export function maskSibilantsInPitchCurve(
  pitchCurve: PitchCurvePoint[],
  pcm?: Float32Array | null,
  sampleRate = 48000
): PitchCurvePoint[] {
  if (!pitchCurve.length) return pitchCurve;
  if (!pcm?.length || sampleRate <= 0) return cleanPitchCurve(pitchCurve);
  const winLen = Math.max(128, Math.round(sampleRate * 0.020)), halfWin = Math.floor(winLen / 2);

  const masked = pitchCurve.map((pt) => {
    if (pt.midiFloat <= 0 || pt.voiced === false) return invalidatePitchPoint(pt);
    const center = Math.round(pt.timeSec * sampleRate);
    const s0 = Math.max(0, Math.min(pcm.length - winLen, center - halfWin));
    const diag = analyzeFrameSibilantBreath(pcm, sampleRate, s0, winLen);
    if (diag.isSibilantOrBreath) return invalidatePitchPoint({ ...pt, rms: diag.rms, zcr: diag.zcrRatio, hfDominant: true });
    return { ...pt, midi: pt.midiFloat, voiced: true, rms: pt.rms ?? diag.rms, zcr: pt.zcr ?? diag.zcrRatio, hfDominant: diag.hfToVocalRatio > 1.10 };
  });
  return cleanPitchCurve(masked);
}

export function annotateBricksConsonantAndEnvelope(
  steps: VocalStepData[],
  pcm?: Float32Array | null,
  sampleRate = 48000,
  gridStartSec = 0,
  beatDurSec = 0.6,
  pitchCurve?: PitchCurvePoint[]
): VocalStepData[] {
  if (!steps.length) return steps;
  const out = steps.map((s) => ({ ...s })), binsCount = 24;

  let globalPeakRms = 0.05;
  if (pcm?.length && sampleRate > 0) {
    const stride = Math.max(256, Math.round(sampleRate * 0.02));
    for (let i = 0; i + stride <= pcm.length; i += stride) {
      let sq = 0;
      for (let j = 0; j < stride; j++) sq += pcm[i + j] * pcm[i + j];
      const r = Math.sqrt(sq / stride);
      if (r > globalPeakRms) globalPeakRms = r;
    }
  }

  for (let i = 0; i < out.length; i++) {
    if (out[i].tripletSlot === 'unused' || !out[i].active || out[i].note === '───') continue;
    const endIdx = findLastTiedStepIndex(out, i);
    const nom = getStepTimeWindowSec(out, i, gridStartSec, beatDurSec);
    const hasAligned = out[i].audioStartSec !== undefined && out[i].audioEndSec !== undefined && out[i].audioEndSec! > out[i].audioStartSec!;
    const startSec = hasAligned ? Math.min(nom.startSec, out[i].audioStartSec!) : nom.startSec;
    const endSec = hasAligned ? Math.max(startSec + 0.025, out[i].audioEndSec!) : nom.endSec;

    if (pcm?.length && sampleRate > 0) {
      const preConsSec = Math.max(0, startSec - 0.018);
      const s0 = Math.max(0, Math.floor(preConsSec * sampleRate)), s1 = Math.min(pcm.length, Math.ceil(endSec * sampleRate));
      if (s1 - s0 >= 96) {
        const bins = new Array<number>(binsCount).fill(0), stepLen = Math.max(1, Math.floor((s1 - s0) / binsCount));
        let localMax = globalPeakRms * 0.35, unvoicedHeadBins = 0, headOngoing = true;
        for (let b = 0; b < binsCount; b++) {
          const bStart = Math.min(pcm.length - 24, s0 + b * stepLen);
          const diag = analyzeFrameSibilantBreath(pcm, sampleRate, Math.max(0, bStart), Math.max(24, stepLen));
          bins[b] = diag.rms;
          if (diag.rms > localMax) localMax = diag.rms;
          if (headOngoing && b < 10 && (diag.isSibilantOrBreath || diag.zcrRatio > 0.20) && diag.rms >= 0.004) unvoicedHeadBins++;
          else if (diag.rms >= 0.010 && !diag.isSibilantOrBreath) headOngoing = false;
        }
        out[i] = {
          ...out[i],
          consonantHeadRatio: unvoicedHeadBins > 0 ? Math.min(0.45, Math.max(0.06, unvoicedHeadBins / binsCount)) : 0.05,
          waveEnvelopeBins: bins.map((v) => Math.round(Math.min(1, v / Math.max(0.012, localMax)) * 100) / 100),
        };
      }
    } else if (pitchCurve?.length && endSec > startSec) {
      const bins = new Array<number>(binsCount).fill(0.03), binDur = (endSec - startSec) / binsCount;
      let maxAmp = 0.05;
      for (let b = 0; b < binsCount; b++) {
        const t0 = startSec + b * binDur, t1 = t0 + binDur;
        const pts = pitchCurve.filter((p) => p.timeSec >= t0 - 0.008 && p.timeSec <= t1 + 0.008 && isVoicedPitchPoint(p));
        const avgRms = pts.length ? pts.reduce((a, p) => a + (p.rms ?? 0.22), 0) / pts.length : 0.02;
        bins[b] = avgRms;
        if (avgRms > maxAmp) maxAmp = avgRms;
      }
      out[i] = { ...out[i], waveEnvelopeBins: bins.map((v) => Math.round(Math.min(1, v / maxAmp) * 100) / 100) };
    }
    i = endIdx;
  }
  return out;
}
