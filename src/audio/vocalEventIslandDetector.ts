/**
 * vocalEventIslandDetector.ts
 * Alignement de la courbe F0 sur la grille zéro-phase 5 ms et extraction des îlots vocaliques grossiers
 * avec calcul du ratio d'ouverture orale `R_open(t)` et localisation `(physicalOnsetSec, pCenterSec)`.
 */
import type { PitchCurvePoint } from '../types/vocalPack.types';
import { isVoicedPitchPoint } from './pitchCurveCleaner';
import { interpolateImpulsePeakTime, tracePhysicalConsonantStartFrame } from './pCenterBandFilter';
import type { PhoneticPCenterProfile } from './pCenterPhoneticDetector';
import { computeRobustEventMidiFloat, detectLegatoMelismaSplits } from './vocalEventMelismaDetector';
import type {
  AlignedAcousticGrid,
  VocalAcousticEvent,
  VocalEventOnsetKind,
  VocalEventSegmenterOptions,
} from './vocalEventTypes';

export interface CoarseVocalIsland {
  startF: number;
  endF: number;
  pCenterF: number;
  pCenterSec: number;
  physicalOnsetSec: number;
  onsetKind: VocalEventOnsetKind;
  dipConfidence: number;
}

export const ptAudioSec = (pt: PitchCurvePoint): number => pt.audioTimeSec ?? pt.timeSec;

/**
 * Aligne la courbe F0 analytique sur la grille temporelle 5 ms du profil P-Center
 * et calcule le ratio d'ouverture orale local `R_open(t)`.
 */
export function buildAlignedAcousticGrid(
  profile: PhoneticPCenterProfile,
  analysisCurve: PitchCurvePoint[]
): AlignedAcousticGrid {
  const { originSec, hopSec, count, noiseFloor, eVowel, eLow, eHf } = profile;
  const voiced = new Uint8Array(count);
  const midi = new Float32Array(count);
  const conf = new Float32Array(count);
  const rOpen = new Float32Array(count);

  const sorted = [...(analysisCurve || [])].sort((a, b) => ptAudioSec(a) - ptAudioSec(b));
  const eps = Math.max(1e-4, noiseFloor * 0.8);
  let ptr = 0;

  for (let f = 0; f < count; f++) {
    const t = originSec + f * hopSec;
    rOpen[f] = eVowel[f] / (eLow[f] + eHf[f] + eps);

    while (ptr + 1 < sorted.length && ptAudioSec(sorted[ptr + 1]) <= t) {
      ptr++;
    }
    const left = sorted[ptr];
    const right = sorted[ptr + 1];
    const tL = left ? ptAudioSec(left) : -1;
    const tR = right ? ptAudioSec(right) : -1;
    const near = right && Math.abs(tR - t) < Math.abs(tL - t) ? right : left;
    const tN = near ? ptAudioSec(near) : -1;
    const nearOk = Boolean(near && Math.abs(tN - t) <= 0.004 && !near.isBridge && isVoicedPitchPoint(near));
    const bridgeOk = Boolean(
      left &&
      right &&
      t >= tL &&
      t <= tR &&
      tR - tL <= 0.025 &&
      !left.isBridge &&
      !right.isBridge &&
      isVoicedPitchPoint(left) &&
      isVoicedPitchPoint(right)
    );

    if (nearOk && near) {
      voiced[f] = 1;
      midi[f] = near.midiFloat;
      conf[f] = near.confidence ?? 0.9;
    } else if (bridgeOk && left && right) {
      voiced[f] = 1;
      midi[f] = tR > tL ? left.midiFloat + ((t - tL) / (tR - tL)) * (right.midiFloat - left.midiFloat) : left.midiFloat;
      conf[f] = Math.min(left.confidence ?? 0.9, right.confidence ?? 0.9);
    }
  }

  return { originSec, hopSec, count, voiced, midi, conf, rOpen };
}

/**
 * Extrait les îlots vocaliques grossiers en préservant les finales atones courtes (>= 25 ms)
 * jusqu'à -29 dB sous le pic global, sans jamais ponter un creux buccal >= 2.2 dB ni une sifflante.
 */
export function extractCoarseVoicedIslands(
  profile: PhoneticPCenterProfile,
  grid: AlignedAcousticGrid,
  sampleRate: number,
  minFinalAtoneSec: number,
  sustainFloorGain = 1
): CoarseVocalIsland[] {
  const { count, hopSec, originSec, eVowel, eHf, pCenterImpulse, noiseFloor, peakVowel } = profile;
  const baseFloor = Math.max(noiseFloor * 1.8, peakVowel * 0.035);
  const activeFloor = sustainFloorGain !== 1 ? baseFloor * sustainFloorGain : baseFloor;
  const active = new Uint8Array(count);

  for (let f = 0; f < count; f++) {
    const hfDom = sampleRate >= 8000 && eHf[f] > eVowel[f] * 1.15;
    if (grid.voiced[f] === 1 && eVowel[f] >= activeFloor && !hfDom) {
      active[f] = 1;
    }
  }

  for (let f = 1; f < count - 2; f++) {
    if (active[f - 1] === 1 && active[f] === 0) {
      let gapEnd = f;
      while (gapEnd + 1 < count && active[gapEnd + 1] === 0 && gapEnd - f < 2) {
        gapEnd++;
      }
      if (gapEnd + 1 < count && active[gapEnd + 1] === 1 && gapEnd - f + 1 <= 2) {
        const refSide = Math.min(eVowel[f - 1], eVowel[gapEnd + 1]);
        let canBridge = true;
        for (let k = f; k <= gapEnd; k++) {
          const dipDb = 20 * Math.log10(Math.max(1e-7, refSide) / Math.max(1e-7, eVowel[k]));
          if ((sampleRate >= 8000 && eHf[k] > eVowel[k]) || dipDb >= 2.2) {
            canBridge = false;
            break;
          }
        }
        if (canBridge) {
          for (let k = f; k <= gapEnd; k++) {
            active[k] = 1;
            grid.voiced[k] = 1;
            grid.midi[k] = (grid.midi[f - 1] + grid.midi[gapEnd + 1]) * 0.5;
            grid.conf[k] = 0.75;
          }
        }
      }
    }
  }

  const minFrames = Math.max(3, Math.ceil(minFinalAtoneSec / hopSec));
  const islands: CoarseVocalIsland[] = [];
  let prevEndSec = 0;

  for (let f = 0; f < count; ) {
    if (active[f] === 0) {
      f++;
      continue;
    }
    let endF = f;
    while (endF + 1 < count && active[endF + 1] === 1) {
      endF++;
    }
    if (endF - f + 1 >= minFrames) {
      const scanEnd = Math.min(endF, f + Math.round(0.120 / hopSec));
      let localPeak = 0;
      for (let k = f; k <= scanEnd; k++) {
        if (eVowel[k] > localPeak) {
          localPeak = eVowel[k];
        }
      }
      let fReached = f;
      for (let k = f; k <= scanEnd; k++) {
        if (eVowel[k] >= localPeak * 0.60) {
          fReached = k;
          break;
        }
      }
      const pStart = Math.max(1, f - 2);
      const pEnd = Math.min(count - 2, Math.min(endF, fReached + 3));
      let fPCenter = f;
      let maxImp = -1;
      for (let k = pStart; k <= pEnd; k++) {
        if (pCenterImpulse[k] > maxImp) {
          maxImp = pCenterImpulse[k];
          fPCenter = k;
        }
      }
      const pCenterSec = maxImp > 1e-6
        ? interpolateImpulsePeakTime(pCenterImpulse, fPCenter, originSec, hopSec)
        : originSec + f * hopSec;

      const minPhysSec = Math.max(originSec, prevEndSec, pCenterSec - 0.135);
      const fMinPhys = Math.max(0, Math.ceil((minPhysSec - originSec) / hopSec));
      const fPhys = tracePhysicalConsonantStartFrame(profile, fPCenter, fMinPhys);
      const physicalOnsetSec = Math.max(minPhysSec, Math.min(pCenterSec, originSec + fPhys * hopSec));
      const isInitial = islands.length === 0 || physicalOnsetSec - prevEndSec > 0.220;

      islands.push({
        startF: f,
        endF,
        pCenterF: Math.max(f, Math.min(endF, fPCenter)),
        pCenterSec,
        physicalOnsetSec,
        onsetKind: isInitial ? 'initial_attack' : 'rearticulated_syllable',
        dipConfidence: isInitial ? 1.0 : 0.95,
      });
      prevEndSec = originSec + (endF + 1) * hopSec;
    }
    f = endF + 1;
  }

  return islands;
}

/**
 * Chemin de repli léger sans PCM brut (appels legacy uniquement) utilisant les îlots voisés
 * et la détection de mélismes legato sans coupure gloutonne à 0.70 st.
 */
export function segmentVocalEventsFromCurveOnly(
  analysisCurve: PitchCurvePoint[],
  options: Pick<VocalEventSegmenterOptions, 'minFinalAtoneSec' | 'minMelismaPlateauSec' | 'melismaStepThresholdSt'> = {}
): VocalAcousticEvent[] {
  const voicedPts = [...(analysisCurve || [])]
    .filter((pt) => !pt.isBridge && isVoicedPitchPoint(pt))
    .sort((a, b) => ptAudioSec(a) - ptAudioSec(b));
  if (voicedPts.length < 2) {
    return [];
  }

  const hopSec = 0.005;
  const t0 = ptAudioSec(voicedPts[0]);
  const tMax = ptAudioSec(voicedPts[voicedPts.length - 1]);
  const count = Math.max(4, Math.ceil((tMax - t0) / hopSec) + 2);
  const voiced = new Uint8Array(count);
  const midi = new Float32Array(count);
  const conf = new Float32Array(count);

  let ptr = 0;
  for (let f = 0; f < count; f++) {
    const t = t0 + f * hopSec;
    while (ptr + 1 < voicedPts.length && ptAudioSec(voicedPts[ptr + 1]) <= t) {
      ptr++;
    }
    const left = voicedPts[ptr];
    const right = voicedPts[ptr + 1];
    const near = right && Math.abs(ptAudioSec(right) - t) < Math.abs(ptAudioSec(left) - t) ? right : left;
    if (Math.abs(ptAudioSec(near) - t) <= 0.015) {
      voiced[f] = 1;
      midi[f] = near.midiFloat;
      conf[f] = near.confidence ?? 0.9;
    }
  }

  const minFrames = Math.max(2, Math.ceil((options.minFinalAtoneSec ?? 0.025) / hopSec));
  const out: VocalAcousticEvent[] = [];
  for (let f = 0; f < count; ) {
    if (voiced[f] === 0) {
      f++;
      continue;
    }
    let endF = f;
    while (endF + 1 < count && voiced[endF + 1] === 1) {
      endF++;
    }
    if (endF - f + 1 >= minFrames) {
      const splits = detectLegatoMelismaSplits({
        midi,
        voiced,
        startF: f,
        endF,
        hopSec,
        minPlateauSec: options.minMelismaPlateauSec ?? 0.065,
        stepThresholdSt: options.melismaStepThresholdSt ?? 0.85,
      });
      const bounds = [f, ...splits, endF + 1];
      for (let b = 0; b < bounds.length - 1; b++) {
        const sF = bounds[b];
        const eF = Math.max(sF, bounds[b + 1] - 1);
        const stats = computeRobustEventMidiFloat(midi, voiced, conf, sF, eF, hopSec);
        if (stats.midiFloat <= 0) continue;
        const startSec = Math.round((t0 + sF * hopSec) * 10000) / 10000;
        const endSec = Math.round((t0 + (eF + 1) * hopSec) * 10000) / 10000;
        const isMel = b > 0;
        out.push({
          eventIndex: out.length,
          physicalOnsetSec: startSec,
          pCenterSec: startSec,
          vowelEndSec: endSec,
          preliminaryMidiFloat: stats.midiFloat,
          meanConfidence: stats.meanConfidence,
          peakVowelEnergy: 0.22,
          onsetKind: isMel ? 'legato_melisma' : (out.length === 0 ? 'initial_attack' : 'rearticulated_syllable'),
          syllableDipConfidence: isMel ? 0 : 0.8,
          isSustainedPitchStep: isMel,
        });
      }
    }
    f = endF + 1;
  }
  return out;
}
