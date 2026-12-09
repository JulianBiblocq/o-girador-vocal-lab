/**
 * sibilantBreathMasker.ts
 * Masquage acoustique des consonnes sourdes/sifflantes et annotation Melodyne 5 des briques
 * sur l'empan physique réel `[physicalOnsetSec .. audioEndSec]` (Lot 2 — zéro fenêtre aveugle 18 ms,
 * zéro appel redondant à `cleanPitchCurve`).
 */
import type { PitchCurvePoint, VocalStepData } from '../types/vocalPack.types';
import type { PuxadorVocalProfile } from '../types/puxadorVocalProfile.types';
import { getStepTimeWindowSec, findLastTiedStepIndex } from '../utils/tripletBeatHelper';
import { invalidatePitchPoint, isVoicedPitchPoint } from './pitchCurveCleaner';
import {
  computePhoneticPCenterProfile,
  locatePhoneticPCenterWindow,
} from './pCenterPhoneticDetector';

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
  if (len < 24 || sampleRate <= 0) {
    return { isSibilantOrBreath: true, hfToVocalRatio: 0, zcrRatio: 0, zcrHz: 0, rms: 0 };
  }

  const a900 = 1 - Math.exp((-2 * Math.PI * 900) / sampleRate);
  const a3000 = Math.exp((-2 * Math.PI * Math.min(3000, sampleRate * 0.45)) / sampleRate);
  let sumSq = 0;
  let crossings = 0;
  let lp1 = pcm[startIdx];
  let lp2 = pcm[startIdx];
  let hp1 = 0;
  let hp2 = 0;
  let prevX = pcm[startIdx];
  let prevHp = 0;
  let eLow900 = 0;
  let eHigh3000 = 0;

  for (let i = 0; i < len; i++) {
    const v = pcm[startIdx + i];
    sumSq += v * v;
    if (i > 0 && ((prevX >= 0 && v < 0) || (prevX < 0 && v >= 0))) crossings++;
    lp1 += a900 * (v - lp1);
    lp2 += a900 * (lp1 - lp2);
    hp1 = a3000 * (hp1 + v - prevX);
    hp2 = a3000 * (hp2 + hp1 - prevHp);
    prevX = v;
    prevHp = hp1;
    eLow900 += lp2 * lp2;
    eHigh3000 += hp2 * hp2;
  }

  const rms = Math.sqrt(sumSq / len);
  const zcrRatio = crossings / Math.max(1, len - 1);
  const zcrHz = zcrRatio * (sampleRate * 0.5);
  if (rms < noiseFloor) {
    return { isSibilantOrBreath: true, hfToVocalRatio: 0, zcrRatio, zcrHz, rms };
  }

  const hfToVocalRatio = eHigh3000 / Math.max(1e-12, eLow900);
  const isSibilantOrBreath = zcrRatio > 0.28 && hfToVocalRatio > 1.10;
  return { isSibilantOrBreath, hfToVocalRatio, zcrRatio, zcrHz, rms };
}

export function maskSibilantsInPitchCurve(
  pitchCurve: PitchCurvePoint[],
  pcm?: Float32Array | null,
  sampleRate = 48000
): PitchCurvePoint[] {
  if (!pitchCurve.length) {
    return pitchCurve;
  }
  if (!pcm?.length || sampleRate <= 0) {
    return pitchCurve.map((pt) => (pt.midiFloat <= 0 || pt.voiced === false ? invalidatePitchPoint(pt) : pt));
  }

  const winLen = Math.max(128, Math.round(sampleRate * 0.020));
  const halfWin = Math.floor(winLen / 2);

  return pitchCurve.map((pt) => {
    if (pt.midiFloat <= 0 || pt.voiced === false) {
      return invalidatePitchPoint(pt);
    }
    const center = Math.round((pt.audioTimeSec ?? pt.timeSec) * sampleRate);
    const s0 = Math.max(0, Math.min(pcm.length - winLen, center - halfWin));
    const diag = analyzeFrameSibilantBreath(pcm, sampleRate, s0, winLen);
    if (diag.isSibilantOrBreath) {
      return invalidatePitchPoint({ ...pt, rms: diag.rms, zcr: diag.zcrRatio, hfDominant: true });
    }
    return {
      ...pt,
      midi: pt.midiFloat,
      voiced: true,
      rms: pt.rms ?? diag.rms,
      zcr: pt.zcr ?? diag.zcrRatio,
      hfDominant: diag.hfToVocalRatio > 1.10,
    };
  });
}

function measureWindowRms(pcm: Float32Array, s0: number, len: number): number {
  const start = Math.max(0, s0);
  const end = Math.min(pcm.length, start + Math.max(1, len));
  if (end <= start) return 0;
  let sq = 0;
  for (let i = start; i < end; i++) {
    sq += pcm[i] * pcm[i];
  }
  return Math.sqrt(sq / (end - start));
}

export function annotateBricksConsonantAndEnvelope(
  steps: VocalStepData[],
  pcm?: Float32Array | null,
  sampleRate = 48000,
  gridStartSec = 0,
  beatDurSec = 0.6,
  pitchCurve?: PitchCurvePoint[],
  puxadorProfile?: PuxadorVocalProfile | null
): VocalStepData[] {
  if (!steps.length) return steps;
  const out = steps.map((s) => ({ ...s }));
  const binsCount = 24;
  const hasPcm = Boolean(pcm?.length && sampleRate > 0);

  let globalPeakRms = 0.05;
  if (hasPcm && pcm) {
    const stride = Math.max(256, Math.round(sampleRate * 0.02));
    for (let i = 0; i + stride <= pcm.length; i += stride) {
      const r = measureWindowRms(pcm, i, stride);
      if (r > globalPeakRms) globalPeakRms = r;
    }
  }

  const pCenterProfile = hasPcm && pcm ? computePhoneticPCenterProfile(pcm, sampleRate, { pitchCurve }) : null;
  let prevBrickEndSec = 0;

  for (let i = 0; i < out.length; i++) {
    if (out[i].tripletSlot === 'unused' || !out[i].active || out[i].note === '───') continue;
    const endIdx = findLastTiedStepIndex(out, i);
    const nom = getStepTimeWindowSec(out, i, gridStartSec, beatDurSec);
    const hasAligned = out[i].audioStartSec !== undefined && out[i].audioEndSec !== undefined && out[i].audioEndSec! > out[i].audioStartSec!;
    const baseStart = hasAligned ? out[i].audioStartSec! : nom.startSec;
    const rawEnd = hasAligned ? Math.max(baseStart + 0.025, out[i].audioEndSec!) : nom.endSec;

    if (hasPcm && pcm && pCenterProfile) {
      let effPhysStart = baseStart;
      let effPCenter = baseStart;

      if (
        typeof out[i].physicalOnsetSec === 'number' &&
        Number.isFinite(out[i].physicalOnsetSec) &&
        typeof out[i].pCenterSec === 'number' &&
        Number.isFinite(out[i].pCenterSec) &&
        out[i].pCenterSec! >= out[i].physicalOnsetSec!
      ) {
        effPhysStart = out[i].physicalOnsetSec!;
        effPCenter = out[i].pCenterSec!;
      } else {
        const loc = locatePhoneticPCenterWindow({
          profile: pCenterProfile,
          searchStartSec: Math.max(prevBrickEndSec, baseStart - 0.035),
          searchEndSec: Math.min(rawEnd - 0.015, baseStart + 0.145),
          expectedSec: baseStart,
          syllableText: out[i].syllable,
          previousVowelEndSec: prevBrickEndSec,
          mode: 'strongest',
          puxadorProfile,
        });
        if (loc.found && rawEnd - loc.pCenterSec >= 0.020) {
          effPCenter = Math.round(loc.pCenterSec * 1000) / 1000;
          effPhysStart = Math.round(Math.max(prevBrickEndSec, loc.physicalOnsetSec) * 1000) / 1000;
        }
      }

      effPhysStart = Math.max(0, Math.min(effPCenter, effPhysStart));
      const endSec = Math.max(effPCenter + 0.020, rawEnd);
      const spanDur = Math.max(0.020, endSec - effPhysStart);
      const headRatio = Math.round(Math.max(0, Math.min(0.55, (effPCenter - effPhysStart) / spanDur)) * 1000) / 1000;

      const s0 = Math.max(0, Math.floor(effPhysStart * sampleRate));
      const s1 = Math.min(pcm.length, Math.ceil(endSec * sampleRate));
      if (s1 - s0 >= 48) {
        const bins = new Array<number>(binsCount).fill(0);
        const stepLen = Math.max(1, (s1 - s0) / binsCount);
        let localMax = globalPeakRms * 0.35;
        for (let b = 0; b < binsCount; b++) {
          const bStart = Math.min(pcm.length - 24, Math.floor(s0 + b * stepLen));
          const rms = measureWindowRms(pcm, Math.max(0, bStart), Math.max(24, Math.ceil(stepLen)));
          bins[b] = rms;
          if (rms > localMax) localMax = rms;
        }
        out[i] = {
          ...out[i],
          consonantHeadRatio: headRatio,
          melodyneStartRatio: out[i].melodyneStartRatio !== undefined ? out[i].melodyneStartRatio : headRatio,
          waveEnvelopeBins: bins.map((v) => Math.round(Math.min(1, v / Math.max(0.012, localMax)) * 100) / 100),
          ...(Number.isFinite(effPhysStart) ? { physicalOnsetSec: effPhysStart } : {}),
          ...(Number.isFinite(effPCenter) ? { pCenterSec: effPCenter } : {}),
        };
      }
      prevBrickEndSec = endSec;
    } else if (pitchCurve?.length && rawEnd > baseStart) {
      const bins = new Array<number>(binsCount).fill(0.03);
      const binDur = (rawEnd - baseStart) / binsCount;
      let maxAmp = 0.05;
      for (let b = 0; b < binsCount; b++) {
        const t0 = baseStart + b * binDur;
        const t1 = t0 + binDur;
        const pts = pitchCurve.filter((p) => p.timeSec >= t0 - 0.008 && p.timeSec <= t1 + 0.008 && isVoicedPitchPoint(p));
        const avgRms = pts.length ? pts.reduce((a, p) => a + (p.rms ?? 0.22), 0) / pts.length : 0.02;
        bins[b] = avgRms;
        if (avgRms > maxAmp) maxAmp = avgRms;
      }
      out[i] = { ...out[i], waveEnvelopeBins: bins.map((v) => Math.round(Math.min(1, v / maxAmp) * 100) / 100) };
      prevBrickEndSec = rawEnd;
    }
    i = endIdx;
  }
  return out;
}
