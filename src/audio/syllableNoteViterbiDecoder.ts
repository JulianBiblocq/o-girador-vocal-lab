/**
 * syllableNoteViterbiDecoder.ts
 * Étage 4 : Décodage conjoint des N notes façon *Tony* (Viterbi au niveau Syllabe + Noyau
 * psychoacoustique Prosogram `sigma = 0.18 st` démodulé du vibrato + Verrouillage strict de Gamme
 * + Garde-fou de noyau faible sans chute arbitraire sur la tonique grave).
 */
import type { PitchCurvePoint, DoubtReason } from '../types/vocalPack.types';
import type { AlignedSyllableWindow } from './syllableVocalDtwAligner';
import type { ProsogramAdaptiveParams } from './puxadorProfileDspAdapter';
import {
  integrateProsogramNucleus,
  prepareProsogramCurve,
  type ProsogramNucleusEstimate,
  type ProsogramPreparedCurve,
} from './prosogramPitchIntegrator';
import {
  buildUnvoicedLocalEmission,
  buildVoicedNucleusEmission,
  computePhraseEnergyReference,
  isValidVoicedNucleus,
  resolveSyllableDoubtMetadata,
} from './syllableNoteEmissionHelper';

export interface DecodedSyllableNote {
  chosenMidi: number;
  altMidi: number;
  originalVoiceMidi?: number;
  isUncertain: boolean;
  pitchConfidence: number;
  doubtReason?: DoubtReason;
}

function transitionLogScore(prevMidi: number, nextMidi: number): number {
  const diff = Math.abs(nextMidi - prevMidi);
  if (diff <= 4) return -0.04 * diff;
  if (diff <= 9) return -0.16 - 0.06 * (diff - 4);
  if (diff >= 11) return -2.65 - 0.25 * (diff - 11);
  return -0.60;
}

export function decodeSyllableNotesViterbi(params: {
  windows: AlignedSyllableWindow[];
  pitchCurve: PitchCurvePoint[];
  tuningOffset: number;
  scaleSet: Set<number> | null;
  preparedProsogram?: ProsogramPreparedCurve;
  pcm?: Float32Array | null;
  sampleRate?: number;
  minMidi?: number;
  maxMidi?: number;
  comfortMidi?: number;
  existingMidis?: Array<number | null>;
  prosogramAdaptive?: ProsogramAdaptiveParams;
}): DecodedSyllableNote[] {
  const {
    windows,
    pitchCurve,
    tuningOffset,
    scaleSet,
    preparedProsogram,
    pcm,
    sampleRate = 48000,
    minMidi = 36,
    maxMidi = 96,
    comfortMidi = 60,
    prosogramAdaptive,
  } = params;
  const K = windows.length;
  if (K === 0) return [];

  const prepared = preparedProsogram ?? prepareProsogramCurve(pitchCurve, pcm, sampleRate);
  const energyRef = computePhraseEnergyReference(prepared);
  const hasScale = Boolean(scaleSet && scaleSet.size > 0 && scaleSet.size < 12);
  const inScale = (m: number) => !hasScale || scaleSet!.has(((m % 12) + 12) % 12);

  const rawCalMidis: number[] = [];
  const validEstList: Array<ProsogramNucleusEstimate | null> = windows.map((w) => {
    const rawEst = w.hasVoicedIsland
      ? integrateProsogramNucleus(prepared, w.audioStartSec, w.audioEndSec, tuningOffset, prosogramAdaptive)
      : null;
    if (!isValidVoicedNucleus(rawEst, prepared, energyRef)) {
      return null;
    }
    rawCalMidis.push(rawEst.calibratedMidiFloat);
    return rawEst;
  });
  rawCalMidis.sort((a, b) => a - b);
  const phraseAnchor = rawCalMidis.length > 0 ? rawCalMidis[Math.floor(rawCalMidis.length / 2)] : comfortMidi;

  const emissions = windows.map((_, k) => {
    const est = validEstList[k];
    if (!est) {
      return buildUnvoicedLocalEmission({
        index: k,
        validEstList,
        phraseAnchor,
        comfortMidi,
        minMidi,
        maxMidi,
        hasScale,
        inScale,
      });
    }
    return buildVoicedNucleusEmission({
      est,
      tuningOffset,
      phraseAnchor,
      phrasePeakVowelEnergy: energyRef.peakEnergy,
      minMidi,
      maxMidi,
      hasScale,
      inScale,
    });
  });

  const dp: number[][] = [emissions[0].logEmits.slice()];
  const back: number[][] = [emissions[0].cands.map(() => 0)];
  for (let k = 1; k < K; k++) {
    const prevE = emissions[k - 1];
    const curE = emissions[k];
    dp[k] = new Array(curE.cands.length).fill(-Infinity);
    back[k] = new Array(curE.cands.length).fill(0);
    for (let ci = 0; ci < curE.cands.length; ci++) {
      let bestScore = -Infinity;
      let bestPi = 0;
      for (let pi = 0; pi < prevE.cands.length; pi++) {
        const s = dp[k - 1][pi] + transitionLogScore(prevE.cands[pi], curE.cands[ci]) + curE.logEmits[ci];
        if (s > bestScore) {
          bestScore = s;
          bestPi = pi;
        }
      }
      dp[k][ci] = bestScore;
      back[k][ci] = bestPi;
    }
  }

  let bestLast = 0;
  let maxFinal = -Infinity;
  for (let ci = 0; ci < dp[K - 1].length; ci++) {
    if (dp[K - 1][ci] > maxFinal) {
      maxFinal = dp[K - 1][ci];
      bestLast = ci;
    }
  }
  const optIdx = new Array<number>(K);
  let cur = bestLast;
  for (let k = K - 1; k >= 0; k--) {
    optIdx[k] = cur;
    cur = back[k][cur];
  }

  return emissions.map((em, k) => {
    const chosenMidi = em.cands[optIdx[k]];
    if (!em.hasVoice) {
      return {
        chosenMidi,
        altMidi: chosenMidi + 1 <= maxMidi ? chosenMidi + 1 : chosenMidi - 1,
        isUncertain: true,
        pitchConfidence: 0.2,
        doubtReason: 'short_or_noisy',
      };
    }

    const doubt = resolveSyllableDoubtMetadata({
      em,
      est: validEstList[k]!,
      chosenMidi,
      phrasePeakVowelEnergy: energyRef.peakEnergy,
      minMidi,
      maxMidi,
      hasScale,
      inScale,
    });
    return {
      chosenMidi,
      altMidi: doubt.altMidi,
      originalVoiceMidi: Math.round(em.perceivedMidiFloat * 100) / 100,
      isUncertain: doubt.isUncertain,
      pitchConfidence: Math.round(Math.min(1, Math.max(0.18, doubt.certaintyRatio * em.avgConfidence)) * 100) / 100,
      doubtReason: doubt.doubtReason,
    };
  });
}
