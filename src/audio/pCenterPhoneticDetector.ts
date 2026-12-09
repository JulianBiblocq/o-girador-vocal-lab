/**
 * pCenterPhoneticDetector.ts
 * Moteur unifié d'horloge phonétique PT-BR/Yoruba et détection acoustique du P-Center (Perceptual Attack Time).
 * Calcule la fonction d'impulsion d'éclosion vocalique `I_pCenter(t) >= 0` à phase nulle (`hop = 5 ms`)
 * et résout `(physicalOnsetSec, pCenterSec)` pour toute attaque syllabique.
 */
import type { PitchCurvePoint } from '../types/vocalPack.types';
import type { PuxadorVocalProfile } from '../types/puxadorVocalProfile.types';
import { getSyllablePCenterOffsetSec, resolvePuxadorDspOverrides } from './puxadorProfileDspAdapter';
import {
  classifySyllablePhoneticOnset,
  extractFirstSyllableText,
  type PhoneticOnsetClass,
  type PhoneticOnsetProfile,
} from './phoneticOnsetClassifier';
import {
  buildCurveVoicingLookup,
  extractThreeBandEnvelopes,
  filterBandZeroPhase,
  interpolateImpulsePeakTime,
  tracePhysicalConsonantStartFrame,
  type PhoneticPCenterProfile,
} from './pCenterBandFilter';

export {
  classifySyllablePhoneticOnset,
  extractFirstSyllableText,
  filterBandZeroPhase,
  type PhoneticOnsetClass,
  type PhoneticOnsetProfile,
  type PhoneticPCenterProfile,
};

export const PCENTER_HOP_SEC = 0.005;

export interface PCenterProfileOptions {
  hopSec?: number;
  startSec?: number;
  endSec?: number;
  pitchCurve?: PitchCurvePoint[];
}

export interface LocatePCenterParams {
  profile: PhoneticPCenterProfile;
  searchStartSec: number;
  searchEndSec: number;
  expectedSec?: number;
  syllableText?: string | null;
  previousVowelEndSec?: number;
  mode?: 'strongest' | 'first_attack';
  puxadorProfile?: PuxadorVocalProfile | null;
}

export interface LocatedPCenterWindow {
  found: boolean;
  physicalOnsetSec: number;
  pCenterSec: number;
  consonantLeadSec: number;
  peakImpulse: number;
  phoneticProfile: PhoneticOnsetProfile;
}

/**
 * Calcule le profil acoustique multi-bandes à phase nulle (`hop = 5 ms`)
 * et la fonction d'impulsion d'éclosion vocalique `I_pCenter(t) >= 0`.
 */
export function computePhoneticPCenterProfile(
  pcm: Float32Array,
  sampleRate: number,
  options: PCenterProfileOptions = {}
): PhoneticPCenterProfile {
  const hopSec = options.hopSec ?? PCENTER_HOP_SEC;
  if (!pcm || pcm.length === 0 || sampleRate <= 0) {
    const empty = new Float32Array(0);
    return {
      hopSec,
      originSec: 0,
      count: 0,
      noiseFloor: 0.002,
      peakVowel: 0,
      eLow: empty,
      eVowel: empty,
      eHf: empty,
      eTotal: empty,
      openNorm: empty,
      pCenterImpulse: empty,
    };
  }

  const hopSamples = Math.max(4, Math.round(sampleRate * hopSec));
  const effHopSec = hopSamples / sampleRate;
  const padSec = 0.040;
  const sliceStart = options.startSec !== undefined
    ? Math.max(0, Math.floor((options.startSec - padSec) * sampleRate))
    : 0;
  const sliceEnd = options.endSec !== undefined
    ? Math.min(pcm.length, Math.ceil((options.endSec + padSec) * sampleRate))
    : pcm.length;
  const slice = sliceStart === 0 && sliceEnd === pcm.length
    ? pcm
    : pcm.subarray(sliceStart, Math.max(sliceStart + 16, sliceEnd));
  const originSec = sliceStart / sampleRate;

  const { eLow, eVowel, eHf, eTotal, count } = extractThreeBandEnvelopes(slice, sampleRate, hopSamples);

  let peakLow = 0;
  let peakVowel = 0;
  let peakHf = 0;
  for (let f = 0; f < count; f++) {
    if (eLow[f] > peakLow) peakLow = eLow[f];
    if (eVowel[f] > peakVowel) peakVowel = eVowel[f];
    if (eHf[f] > peakHf) peakHf = eHf[f];
  }

  // Repli purement sinusoïdal grave (< 330 Hz sans harmoniques, ex. signal test synthétique 220 Hz)
  const isPureLowSine = sampleRate >= 8000 && peakLow > 0.008 && peakVowel < peakLow * 0.15 && peakHf < peakLow * 0.15;
  const effVowel = isPureLowSine ? eLow : eVowel;
  const effPeakVowel = isPureLowSine ? peakLow : peakVowel;

  const sortedTot = Array.from(eTotal).sort((a, b) => a - b);
  const p15Tot = sortedTot[Math.floor(sortedTot.length * 0.15)] ?? 0;
  const p90Tot = sortedTot[Math.floor(sortedTot.length * 0.90)] ?? 0;
  const hasSilenceInSlice = p90Tot <= 1e-6 || p15Tot < p90Tot * 0.20;
  const rawNoise = hasSilenceInSlice ? p15Tot * 1.4 : Math.min(0.008, p90Tot * 0.04);
  const noiseFloor = Math.max(0.0015, rawNoise);
  const eps = Math.max(1e-4, effPeakVowel * 0.04);

  const openNorm = new Float32Array(count);
  for (let f = 0; f < count; f++) {
    openNorm[f] = effVowel[f] / (effVowel[f] + eLow[f] + eHf[f] + eps);
  }

  const voicingAt = buildCurveVoicingLookup(options.pitchCurve);
  const pCenterImpulse = new Float32Array(count);

  for (let f = 1; f < count - 1; f++) {
    const fM1 = f - 1;
    const fP1 = f + 1;
    const fM2 = Math.max(0, f - 2);
    const fP2 = Math.min(count - 1, f + 2);

    const dVowel = Math.max(0, 0.60 * (effVowel[fP1] - effVowel[fM1]) + 0.40 * (effVowel[fP2] - effVowel[fM2]));
    const dOpen = Math.max(0, 0.60 * (openNorm[fP1] - openNorm[fM1]) + 0.40 * (openNorm[fP2] - openNorm[fM2]));

    // Évaluation asymétrique vers l'avant pour préserver la transition ch- -> voyelle et écraser silence -> ch-
    const postVowel = Math.max(effVowel[f], effVowel[fP1]);
    const postHf = Math.min(eHf[f], eHf[fP1]);
    const hfRatio = postHf / Math.max(1e-6, postVowel);
    const hfGate = hfRatio > 0.70 ? Math.exp(-3.5 * (hfRatio - 0.70)) : 1.0;

    pCenterImpulse[f] = (dVowel + 0.65 * postVowel * dOpen) * hfGate * voicingAt(originSec + f * effHopSec);
  }

  return {
    hopSec: effHopSec,
    originSec,
    count,
    noiseFloor,
    peakVowel: effPeakVowel,
    eLow,
    eVowel: effVowel,
    eHf,
    eTotal,
    openNorm,
    pCenterImpulse,
  };
}

/**
 * Localise `(physicalOnsetSec, pCenterSec)` dans une fenêtre de recherche autour d'une attaque syllabique.
 */
export function locatePhoneticPCenterWindow(params: LocatePCenterParams): LocatedPCenterWindow {
  const { profile, searchStartSec, searchEndSec, expectedSec, syllableText, previousVowelEndSec, mode = 'strongest' } = params;
  const phoneticProfile = classifySyllablePhoneticOnset(syllableText);
  const fallbackSec = expectedSec ?? searchStartSec;

  const emptyResult = (peakImpulse = 0): LocatedPCenterWindow => ({
    found: false,
    physicalOnsetSec: fallbackSec,
    pCenterSec: fallbackSec,
    consonantLeadSec: 0,
    peakImpulse,
    phoneticProfile,
  });

  if (profile.count < 3) {
    return emptyResult();
  }

  const fStart = Math.max(1, Math.floor((searchStartSec - profile.originSec) / profile.hopSec));
  const fEnd = Math.min(profile.count - 2, Math.ceil((searchEndSec - profile.originSec) / profile.hopSec));
  if (fEnd < fStart) {
    return emptyResult();
  }

  let localMax = 0;
  let fBest = fStart;
  for (let f = fStart; f <= fEnd; f++) {
    if (profile.pCenterImpulse[f] > localMax) {
      localMax = profile.pCenterImpulse[f];
      fBest = f;
    }
  }

  if (localMax < Math.max(0.0022, profile.noiseFloor * 1.35)) {
    return emptyResult(localMax);
  }

  let fPeak = fBest;
  if (mode === 'first_attack') {
    const thresh = Math.max(profile.peakVowel * 0.025, localMax * 0.22);
    let fFirst = fBest;
    for (let f = fStart; f <= fEnd; f++) {
      if (profile.pCenterImpulse[f] >= thresh) {
        fFirst = f;
        break;
      }
    }
    const maxLeadFrames = Math.max(2, Math.ceil(phoneticProfile.maxConsonantWindowSec / profile.hopSec));
    const scanEnd = Math.min(fEnd, fFirst + maxLeadFrames);
    let scanMax = -1;
    for (let f = fFirst; f <= scanEnd; f++) {
      if (profile.pCenterImpulse[f] > scanMax) {
        scanMax = profile.pCenterImpulse[f];
        fPeak = f;
      }
    }
  }

  const rawPCenterSec = interpolateImpulsePeakTime(profile.pCenterImpulse, fPeak, profile.originSec, profile.hopSec);
  const minPhysSec = Math.max(
    profile.originSec,
    rawPCenterSec - phoneticProfile.maxConsonantWindowSec,
    previousVowelEndSec ?? 0
  );
  const fMinPhys = Math.max(0, Math.ceil((minPhysSec - profile.originSec) / profile.hopSec));
  const fPhys = tracePhysicalConsonantStartFrame(profile, fPeak, fMinPhys);
  const physicalOnsetSec = Math.max(minPhysSec, Math.min(rawPCenterSec, profile.originSec + fPhys * profile.hopSec));
  const dspOverrides = resolvePuxadorDspOverrides(params.puxadorProfile);
  const offsetSec = dspOverrides ? getSyllablePCenterOffsetSec(dspOverrides, syllableText) : 0;
  const pCenterSec = offsetSec !== 0
    ? Math.max(physicalOnsetSec, Math.min(searchEndSec, rawPCenterSec + offsetSec))
    : rawPCenterSec;

  return {
    found: true,
    physicalOnsetSec,
    pCenterSec,
    consonantLeadSec: Math.max(0, pCenterSec - physicalOnsetSec),
    peakImpulse: profile.pCenterImpulse[fPeak],
    phoneticProfile,
  };
}

/**
 * Détecte tous les instants P-Center d'éclosion vocalique dans un tampon audio (espacement minimal `minGapSec`).
 */
export function detectPhoneticPCenterOnsetsSec(
  pcm: Float32Array,
  sampleRate: number,
  minGapSec = 0.085
): number[] {
  const profile = computePhoneticPCenterProfile(pcm, sampleRate);
  if (profile.count < 4) {
    return [];
  }

  let maxImpulse = 0;
  for (let f = 1; f < profile.count - 1; f++) {
    if (profile.pCenterImpulse[f] > maxImpulse) {
      maxImpulse = profile.pCenterImpulse[f];
    }
  }
  const thresh = Math.max(0.0035, profile.noiseFloor * 1.5, maxImpulse * 0.16);

  const peaks: Array<{ timeSec: number; val: number }> = [];
  for (let f = 1; f < profile.count - 1; f++) {
    const cur = profile.pCenterImpulse[f];
    if (cur < thresh) {
      continue;
    }
    if (cur >= profile.pCenterImpulse[f - 1] && cur >= profile.pCenterImpulse[f + 1]) {
      const timeSec = interpolateImpulsePeakTime(profile.pCenterImpulse, f, profile.originSec, profile.hopSec);
      const prev = peaks[peaks.length - 1];
      if (prev && timeSec - prev.timeSec < minGapSec) {
        if (cur > prev.val) {
          peaks[peaks.length - 1] = { timeSec, val: cur };
        }
      } else {
        peaks.push({ timeSec, val: cur });
      }
    }
  }
  return peaks.map((p) => p.timeSec);
}
