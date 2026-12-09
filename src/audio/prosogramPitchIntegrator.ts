/**
 * prosogramPitchIntegrator.ts
 * Intégrateur psychoacoustique de hauteur perçue selon le modèle Prosogram (Rossi / Mertens)
 * pour le Lot 4 (Démontage R7, R8 et bridages d'auto-diapason).
 */
import type { PitchCurvePoint } from '../types/vocalPack.types';
import type { ProsogramAdaptiveParams } from './puxadorProfileDspAdapter';
import { isVoicedPitchPoint } from './pitchCurveCleaner';
import { computePhoneticPCenterProfile, type PhoneticPCenterProfile } from './pCenterPhoneticDetector';
import { demodulateVibratoContour } from './vibratoEnvelopeDemodulator';
import {
  clampProsogramValue,
  integrateProsogramSamples,
  PROSOGRAM_INTONATION_TWO_SIGMA_SQ,
  PROSOGRAM_KDE_SIGMA_ST,
  PROSOGRAM_KDE_STEP_ST,
  PROSOGRAM_MAX_TUNING_OFFSET_ST,
  PROSOGRAM_UNCERTAIN_RATIO_THRESHOLD,
  type ProsogramNucleusEstimate,
  type ProsogramPreparedCurve,
} from './prosogramKernelCore';

export {
  PROSOGRAM_INTONATION_TWO_SIGMA_SQ,
  PROSOGRAM_KDE_SIGMA_ST,
  PROSOGRAM_KDE_STEP_ST,
  PROSOGRAM_MAX_TUNING_OFFSET_ST,
  PROSOGRAM_UNCERTAIN_RATIO_THRESHOLD,
  type ProsogramNucleusEstimate,
  type ProsogramPreparedCurve,
};
export { estimateProsogramTuningOffset, PROSOGRAM_RESIDUAL_TUNING_MAX_ST, type ProsogramTuningOptions } from './prosogramAutoTuning';

const ptAudioSec = (pt: PitchCurvePoint): number => pt.audioTimeSec ?? pt.timeSec;

function sampleVowelEnergyAtSec(profile: PhoneticPCenterProfile, tSec: number): number {
  const idx = Math.round((tSec - profile.originSec) / Math.max(0.001, profile.hopSec));
  if (idx < 0 || idx >= profile.count) return 0;
  return Math.max(1e-5, profile.eVowel[idx]);
}

/**
 * Prépare la courbe F0 pour l'intégration Prosogram en O(N) :
 * associe la saillance vocalique `e_i = E_vowel(t_i) * conf_i^2` sans pénalité de pente
 * et démodule le vibrato sur chaque îlot voisé continu.
 */
export function prepareProsogramCurve(
  pitchCurve: PitchCurvePoint[],
  pcm?: Float32Array | null,
  sampleRate = 48000,
  pCenterProfile?: PhoneticPCenterProfile
): ProsogramPreparedCurve {
  const n = pitchCurve?.length ?? 0;
  const audioTimes = new Float64Array(n);
  const voicedMask = new Uint8Array(n);
  const rawEnergy = new Float64Array(n);
  const baseSalience = new Float64Array(n);
  const demodMidi = new Float64Array(n);
  const hasVibrato = new Uint8Array(n);
  if (n === 0) {
    return { pitchCurve: [], audioTimes, voicedMask, rawEnergy, baseSalience, demodMidi, hasVibrato };
  }

  const profile = pCenterProfile ?? (
    pcm && pcm.length > 0 && sampleRate > 0
      ? computePhoneticPCenterProfile(pcm, sampleRate, { hopSec: 0.005, pitchCurve })
      : undefined
  );

  for (let i = 0; i < n; i++) {
    const pt = pitchCurve[i];
    const t = ptAudioSec(pt);
    audioTimes[i] = t;
    if (!isVoicedPitchPoint(pt) || pt.isBridge) continue;
    voicedMask[i] = 1;
    const ev = profile ? sampleVowelEnergyAtSec(profile, t) : Math.max(0.004, pt.rms ?? 0.18);
    const conf = clampProsogramValue(pt.confidence ?? 0.9, 0.05, 1.0);
    rawEnergy[i] = ev;
    baseSalience[i] = ev * conf * conf;
    demodMidi[i] = pt.midiFloat;
  }

  let runIndices: number[] = [];
  const flushRun = () => {
    if (runIndices.length >= 5) {
      const times = runIndices.map((idx) => audioTimes[idx]);
      const midis = runIndices.map((idx) => pitchCurve[idx].midiFloat);
      const energies = runIndices.map((idx) => rawEnergy[idx]);
      const res = demodulateVibratoContour(times, midis, energies);
      if (res.hasVibrato) {
        for (let k = 0; k < runIndices.length; k++) {
          demodMidi[runIndices[k]] = res.demodulated[k];
          hasVibrato[runIndices[k]] = 1;
        }
      }
    }
    runIndices = [];
  };

  for (let i = 0; i < n; i++) {
    if (!voicedMask[i]) {
      flushRun();
      continue;
    }
    if (runIndices.length > 0) {
      const prevIdx = runIndices[runIndices.length - 1];
      if (audioTimes[i] - audioTimes[prevIdx] > 0.045) flushRun();
    }
    runIndices.push(i);
  }
  flushRun();

  return { pitchCurve, audioTimes, voicedMask, rawEnergy, baseSalience, demodMidi, hasVibrato };
}

/**
 * Intègre la hauteur perçue Prosogram sur le noyau vocalique `[startSec, endSec]`
 * sans aucun rognage aveugle `32 ms / 25 ms` (élargissement secours `±6 ms` si `< 40 ms`).
 */
export function integrateProsogramNucleus(
  prepared: ProsogramPreparedCurve,
  startSec: number,
  endSec: number,
  tuningOffset = 0,
  adaptive?: ProsogramAdaptiveParams
): ProsogramNucleusEstimate | null {
  const { pitchCurve, audioTimes, voicedMask, rawEnergy, demodMidi } = prepared;
  if (!pitchCurve.length || endSec < startSec) return null;

  const collect = (pad: number): number[] => {
    const out: number[] = [];
    for (let i = 0; i < pitchCurve.length; i++) {
      if (!voicedMask[i]) continue;
      const t = audioTimes[i];
      if (t >= startSec - pad && t <= endSec + pad) out.push(i);
    }
    return out;
  };

  let indices = collect(0);
  if (endSec - startSec < 0.040 || indices.length < 2) {
    const expanded = collect(0.006);
    if (expanded.length > indices.length) indices = expanded;
  }
  if (indices.length === 0) return null;

  return integrateProsogramSamples({
    times: indices.map((i) => audioTimes[i]),
    demodMidis: indices.map((i) => demodMidi[i]),
    rawEnergies: indices.map((i) => rawEnergy[i]),
    confs: indices.map((i) => clampProsogramValue(pitchCurve[i].confidence ?? 0.9, 0.05, 1.0)),
    indices,
    startSec,
    endSec,
    tuningOffset,
    adaptive,
  });
}

/**
 * Variante directe sur grille 5 ms (`Float32Array`) utilisée par la segmentation Event-First
 * (`vocalEventMelismaDetector.ts` / `vocalEventSegmenter.ts`).
 */
export function integrateProsogramGridSegment(params: {
  midi: Float32Array;
  voiced: Uint8Array;
  conf: Float32Array;
  startF: number;
  endF: number;
  hopSec: number;
  eVowel?: Float32Array;
  tuningOffset?: number;
  adaptive?: ProsogramAdaptiveParams;
}): { midiFloat: number; meanConfidence: number } {
  const { midi, voiced, conf, startF, endF, hopSec, eVowel, tuningOffset = 0, adaptive } = params;
  const times: number[] = [];
  const rawMidis: number[] = [];
  const energies: number[] = [];
  const confs: number[] = [];
  const indices: number[] = [];

  for (let f = Math.max(0, startF); f <= Math.min(midi.length - 1, endF); f++) {
    if (!voiced[f] || midi[f] <= 0) continue;
    times.push(f * hopSec);
    rawMidis.push(midi[f]);
    energies.push(eVowel && f < eVowel.length ? Math.max(1e-5, eVowel[f]) : 0.20);
    confs.push(clampProsogramValue(conf[f] || 0.85, 0.05, 1.0));
    indices.push(f);
  }
  if (times.length === 0) return { midiFloat: 0, meanConfidence: 0 };

  const demod = demodulateVibratoContour(times, rawMidis, energies).demodulated;
  const est = integrateProsogramSamples({
    times,
    demodMidis: demod,
    rawEnergies: energies,
    confs,
    indices,
    startSec: startF * hopSec,
    endSec: (endF + 1) * hopSec,
    tuningOffset,
    adaptive,
  });
  if (!est) return { midiFloat: 0, meanConfidence: 0 };
  return {
    midiFloat: Math.round(est.calibratedMidiFloat * 100) / 100,
    meanConfidence: Math.round(est.avgConfidence * 1000) / 1000,
  };
}
