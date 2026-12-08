/**
 * lot7TestFixtures.ts
 * Fixtures acoustiques et constructeurs de patrons synthétiques pour la suite unitaire Lot 7 / Lot 7b.
 */
import type { PitchCurvePoint, VocalStepData } from '../../types/vocalPack.types';
import { createDefaultVocalPattern, type VocalPatternItem } from '../../types/toadaProject.types';
import { midiToFrequency } from '../../utils/noteUtils';
import { extractContinuousPitchCurve } from '../pitchExtractor';
import {
  NATURAL_TEST_SR as SR,
  makeBenchmarkStep,
  synthHumanVowel,
  withEmptyLocalStorage,
} from './naturalVoiceFixtures';

export const NOTE_DUR_SEC = 0.22;
export const NOTE_GAP_SEC = 0.05;
export const NOTE_SPAN_SEC = NOTE_DUR_SEC + NOTE_GAP_SEC;
export const SYNC_BPM = 60 / (NOTE_SPAN_SEC * 2);

export function buildToadasMinorTake(shiftCents: number, midis: number[], cadenceMidi: number): Float32Array {
  const shiftSt = shiftCents / 100;
  const cadDur = 0.36;
  const totalSec = 0.25 + midis.length * NOTE_SPAN_SEC + cadDur + 0.25;
  const pcm = new Float32Array(Math.ceil(totalSec * SR));
  midis.forEach((m, idx) => {
    const t0 = 0.15 + idx * NOTE_SPAN_SEC;
    synthHumanVowel(pcm, {
      startSec: t0,
      endSec: t0 + NOTE_DUR_SEC,
      f0Hz: midiToFrequency(m + shiftSt),
      amp: 0.23,
      vibratoHz: 5.4,
      vibratoDepthSt: 0.45,
    });
  });
  const cadStart = 0.15 + midis.length * NOTE_SPAN_SEC;
  synthHumanVowel(pcm, {
    startSec: cadStart,
    endSec: cadStart + cadDur,
    f0Hz: midiToFrequency(cadenceMidi + shiftSt),
    amp: 0.25,
    vibratoHz: 5.2,
    vibratoDepthSt: 0.40,
  });
  return pcm;
}

export function buildSyncedMinorPattern(
  name: string,
  shiftCents: number,
  midis: number[],
  cadenceMidi: number
): VocalPatternItem {
  const pcm = buildToadasMinorTake(shiftCents, midis, cadenceMidi);
  const pat = createDefaultVocalPattern('puxador', name, 2, SYNC_BPM, 'C4');
  pat.bpm = SYNC_BPM;
  pat.baseBpm = SYNC_BPM;
  pat.hasAnacrusis = false;
  pat.t1OffsetSec = 0.15;
  pat.rawAudioSamples = pcm;
  pat.recordingResult = { pcm, sampleRate: SR, recordedBpm: SYNC_BPM, t1OffsetSec: 0.15 };
  pat.rawPitchCurve = withEmptyLocalStorage(() =>
    extractContinuousPitchCurve(pcm, { sampleRate: SR, totalDurationSec: pcm.length / SR })
  );
  pat.pitchCurve = pat.rawPitchCurve;
  const stepDur = NOTE_SPAN_SEC / 2;
  pat.anacrusisSteps = [];
  pat.mainSteps = [...midis, cadenceMidi]
    .map((m, idx) => makeBenchmarkStep(idx * 2, true, `s${idx}`, m, 'C4', stepDur))
    .flatMap((rootStep, idx) => [
      rootStep,
      makeBenchmarkStep(idx * 2 + 1, true, '', rootStep.midiNumber!, '───', stepDur),
    ]);
  return pat;
}

export function makeDoubtCurve(secondMidi: number): PitchCurvePoint[] {
  return [
    ...Array.from({ length: 30 }, (_, k) => ({
      timeSec: 0.15 + k * 0.01,
      audioTimeSec: 0.15 + k * 0.01,
      midiFloat: 50.0,
      midi: 50.0,
      voiced: true,
      confidence: 0.95,
      rms: 0.24,
    })),
    ...Array.from({ length: 30 }, (_, k) => ({
      timeSec: 0.45 + k * 0.01,
      audioTimeSec: 0.45 + k * 0.01,
      midiFloat: secondMidi,
      midi: secondMidi,
      voiced: true,
      confidence: 0.92,
      rms: 0.24,
    })),
  ];
}

export function makeDoubtSteps(): VocalStepData[] {
  return [
    makeBenchmarkStep(0, true, 'da', 50, 'D3', 0.15),
    makeBenchmarkStep(1, true, '', 50, '───', 0.15),
    makeBenchmarkStep(2, true, 'na', 53, 'F3', 0.15),
    makeBenchmarkStep(3, true, '', 53, '───', 0.15),
  ];
}

export function measureMeanCentsErrorOnNotes(
  pcm: Float32Array,
  expectedMidis: number[]
): number {
  const curve = withEmptyLocalStorage(() =>
    extractContinuousPitchCurve(pcm, { sampleRate: SR, totalDurationSec: pcm.length / SR })
  );
  let errSum = 0;
  let count = 0;
  expectedMidis.forEach((targetMidi, idx) => {
    const t0 = 0.15 + idx * NOTE_SPAN_SEC + 0.04;
    const t1 = 0.15 + idx * NOTE_SPAN_SEC + NOTE_DUR_SEC - 0.04;
    const vals = curve
      .filter((p) => p.voiced && p.timeSec >= t0 && p.timeSec <= t1)
      .map((p) => p.midiFloat);
    if (vals.length > 0) {
      const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
      errSum += (mean - targetMidi) * 100;
      count++;
    }
  });
  return count > 0 ? errSum / count : Infinity;
}

export function buildViRaDoFlapTake(): {
  pcm: Float32Array;
  steps: VocalStepData[];
  beatDur: number;
  t1: number;
} {
  const bpm = 88;
  const beatDur = 60 / bpm;
  const stepDur = beatDur / 4;
  const t1 = 0.15;
  const totalSec = t1 + 3 * beatDur + 0.35;
  const pcm = new Float32Array(Math.ceil(totalSec * SR));
  // `vi` (F3=53) en 4e double-croche de M1•T4 -> `/ɾ/` battu sans coupure sourde -> `ra` (A3=57) en M2•T1 -> `do` (E3=52)
  synthHumanVowel(pcm, { startSec: t1 + 3 * stepDur, endSec: t1 + 4 * stepDur - 0.004, f0Hz: midiToFrequency(53), amp: 0.24 });
  synthHumanVowel(pcm, { startSec: t1 + 4 * stepDur, endSec: t1 + 6 * stepDur - 0.015, f0Hz: midiToFrequency(57), amp: 0.25 });
  synthHumanVowel(pcm, { startSec: t1 + 6 * stepDur, endSec: t1 + 8 * stepDur, f0Hz: midiToFrequency(52.25), amp: 0.22 });

  const steps = Array.from({ length: 12 }, (_, idx) => makeBenchmarkStep(idx, false, '', 0, '', stepDur));
  steps[3] = makeBenchmarkStep(3, true, 'vi ', 53, 'F3', stepDur);
  steps[4] = makeBenchmarkStep(4, true, 'ra', 53, 'F3', stepDur);
  steps[6] = makeBenchmarkStep(6, true, 'do', 52, 'E3', stepDur);
  return { pcm, steps, beatDur, t1 };
}
