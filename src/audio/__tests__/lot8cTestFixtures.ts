/**
 * lot8cTestFixtures.ts
 * Synthèse audio et utilitaires d'extraction dédiés à la suite unitaire du Lot 8c
 * (`lot8cTripletsAndSubBeatGrid.test.ts`).
 */
import { midiToFrequency } from '../../utils/noteUtils';
import { extractTimeAnchors } from '../../utils/timeAnchorParser';
import { extractPatternMelodicData } from '../melodicExtractionHelper';
import {
  NATURAL_TEST_SR as SR,
  createSeededRng,
  synthHumanVowel,
  synthVoicedConsonant,
  withEmptyLocalStorage,
} from './naturalVoiceFixtures';

export function runLot8cExtract(params: {
  pcm: Float32Array;
  rawLine: string;
  bpm: number;
  measuresCount: 1 | 2;
  hasAnacrusis: boolean;
  t1OffsetSec: number;
  referencePitch: string;
}) {
  const parsed = extractTimeAnchors(params.rawLine, 4, !params.hasAnacrusis, 2);
  return withEmptyLocalStorage(() =>
    extractPatternMelodicData({
      rawPCM: params.pcm,
      sampleRate: SR,
      bpm: params.bpm,
      timeSignature: '4/4',
      measuresCount: params.measuresCount,
      beatsPerMeasure: 4,
      beatResolutions: [4, 4, 4, 4],
      hasAnacrusis: params.hasAnacrusis,
      referencePitch: params.referencePitch,
      t1OffsetSec: params.t1OffsetSec,
      assignedLyricsText: parsed.cleanText,
      timeAnchors: parsed.timeAnchors,
      grammarVersion: 2,
      enablePhaseLock: false,
    })
  );
}

/**
 * Synthétise une phrase Maracatu de 4 temps : 3 triolets consécutifs (dont T1 anticipé de `-95 ms`)
 * suivis d'un temps binaire `1 - 3 - 4` (`[0.00, 0.52, 0.76]`).
 */
export function synthThreeTripletsAnd134Pcm(bpm: number, t1: number): Float32Array {
  const beatDur = 60 / bpm;
  const pcm = new Float32Array(Math.ceil((t1 + 4 * beatDur + 0.35) * SR));
  const rng = createSeededRng(8301);
  const addTripBeat = (bSec: number, anticSec: number, midis: [number, number, number]) => {
    const fracs = [0, 1 / 3, 2 / 3];
    for (let k = 0; k < 3; k++) {
      const s = bSec + anticSec + fracs[k] * beatDur;
      synthHumanVowel(pcm, { startSec: s, endSec: s + 0.165, f0Hz: midiToFrequency(midis[k]), amp: 0.22 });
      synthVoicedConsonant(pcm, s + 0.165, s + 0.205, midiToFrequency(midis[k]), 0.025, 0.012, rng);
    }
  };
  addTripBeat(t1, -0.095, [57, 57, 57]);
  addTripBeat(t1 + beatDur, 0, [55, 55, 55]);
  addTripBeat(t1 + 2 * beatDur, 0, [55, 53, 52]);
  const b4 = t1 + 3 * beatDur;
  synthHumanVowel(pcm, { startSec: b4, endSec: b4 + 0.30, f0Hz: midiToFrequency(55), amp: 0.22 });
  synthVoicedConsonant(pcm, b4 + 0.30, b4 + 0.34, midiToFrequency(55), 0.025, 0.012, rng);
  synthHumanVowel(pcm, { startSec: b4 + 0.52 * beatDur, endSec: b4 + 0.70 * beatDur, f0Hz: midiToFrequency(55), amp: 0.22 });
  synthHumanVowel(pcm, { startSec: b4 + 0.76 * beatDur, endSec: b4 + 0.96 * beatDur, f0Hz: midiToFrequency(53), amp: 0.22 });
  return pcm;
}

/**
 * Synthétise `[1]anda` en figure `1 - 4` (`[0.00, 0.73]`) et `[1]zen [2]_ do o` avec `do'o` à `0.74 T`.
 */
export function synthAndaAndDooFixtures(bpm: number, t1: number): { pcmAnda: Float32Array; pcmDoo: Float32Array } {
  const beatDur = 60 / bpm;
  const rng = createSeededRng(8302);

  const pcmAnda = new Float32Array(Math.ceil((t1 + 2 * beatDur) * SR));
  synthHumanVowel(pcmAnda, { startSec: t1, endSec: t1 + 0.65 * beatDur, f0Hz: midiToFrequency(57), amp: 0.23 });
  synthVoicedConsonant(pcmAnda, t1 + 0.65 * beatDur, t1 + 0.72 * beatDur, midiToFrequency(53), 0.025, 0.012, rng);
  synthHumanVowel(pcmAnda, { startSec: t1 + 0.73 * beatDur, endSec: t1 + 0.96 * beatDur, f0Hz: midiToFrequency(53), amp: 0.22 });

  const pcmDoo = new Float32Array(Math.ceil((t1 + 3 * beatDur) * SR));
  synthHumanVowel(pcmDoo, { startSec: t1, endSec: t1 + 1.66 * beatDur, f0Hz: midiToFrequency(55), amp: 0.22 });
  synthVoicedConsonant(pcmDoo, t1 + 1.66 * beatDur, t1 + 1.73 * beatDur, midiToFrequency(55), 0.025, 0.012, rng);
  synthHumanVowel(pcmDoo, { startSec: t1 + 1.74 * beatDur, endSec: t1 + 1.96 * beatDur, f0Hz: midiToFrequency(55), amp: 0.21 });

  return { pcmAnda, pcmDoo };
}
