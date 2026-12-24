/**
 * demoVocalSynthHelpers.ts
 * Utilitaires purs pour le synthétiseur vocal formantique de démonstration :
 * table des formants vocaliques PT-BR, regroupement des tenues et courbe F0 continue.
 */
import type { PitchCurvePoint, VocalStepData } from '../../types/vocalPack.types';

export const DEMO_SAMPLE_RATE = 22050;
export const DEMO_RAW_HEAD_MARGIN_SEC = 0.28;
export const DEMO_RAW_TAIL_MARGIN_SEC = 0.24;

export interface VowelFormants {
  f1: number;
  f2: number;
  f3: number;
}

export interface SynthesizedNoteSpan {
  startSec: number;
  endSec: number;
  midi: number;
  formants: VowelFormants;
  isMelisma: boolean;
}

export interface DemoPatternAudioBundle {
  rawRecordingPcm: Float32Array;
  cleanPcm: Float32Array;
  sampleRate: number;
  rawT1OffsetSec: number;
  rawTrimStartSec: number;
  rawTrimEndSec: number;
  canonicalT1Sec: number;
  cleanTrimStartSec: number;
  cleanTrimEndSec: number;
  totalCleanDurationSec: number;
  rawPitchCurve: PitchCurvePoint[];
  pitchCurve: PitchCurvePoint[];
}

export function resolveVowelFormants(syllable?: string): VowelFormants {
  const s = (syllable || '').toLowerCase().normalize('NFD');
  if (s.includes('i') || s.includes('y')) return { f1: 310, f2: 2250, f3: 2950 };
  if (s.includes('u')) return { f1: 350, f2: 880, f3: 2480 };
  if (s.includes('e')) return { f1: 480, f2: 1920, f3: 2680 };
  if (s.includes('o')) return { f1: 500, f2: 960, f3: 2520 };
  return { f1: 720, f2: 1260, f3: 2580 };
}

export function midiToFrequencyHz(midi: number, referencePitchHz = 440): number {
  return referencePitchHz * Math.pow(2, (midi - 69) / 12);
}

export function formantGain(freqHz: number, formants: VowelFormants): number {
  const g1 = Math.exp(-Math.pow((freqHz - formants.f1) / 190, 2));
  const g2 = 0.65 * Math.exp(-Math.pow((freqHz - formants.f2) / 310, 2));
  const g3 = 0.28 * Math.exp(-Math.pow((freqHz - formants.f3) / 420, 2));
  return 0.14 + g1 + g2 + g3;
}

export function collectNoteSpans(
  steps: VocalStepData[],
  gridStartSec: number,
  stepDurSec: number
): SynthesizedNoteSpan[] {
  const spans: SynthesizedNoteSpan[] = [];
  for (let i = 0; i < steps.length; i++) {
    const st = steps[i];
    if (!st.active || st.midiNumber === null || st.tripletSlot === 'unused') continue;
    const stepStart = gridStartSec + i * stepDurSec;
    const stepEnd = stepStart + stepDurSec;
    const prev = spans[spans.length - 1];
    if (st.isTie && prev && Math.abs(prev.endSec - stepStart) < stepDurSec * 0.5) {
      prev.endSec = stepEnd;
    } else {
      spans.push({
        startSec: stepStart,
        endSec: stepEnd,
        midi: st.midiNumber,
        formants: resolveVowelFormants(st.syllable),
        isMelisma: Boolean(st.isMelisma),
      });
    }
  }
  return spans;
}

export function buildDemoPitchCurve(
  spans: SynthesizedNoteSpan[],
  totalDurationSec: number,
  vibratoRateHz: number
): PitchCurvePoint[] {
  const curve: PitchCurvePoint[] = [];
  const frameStepSec = 0.02;
  for (let t = 0; t <= totalDurationSec; t += frameStepSec) {
    const activeSpan = spans.find((sp) => t >= sp.startSec && t < sp.endSec);
    if (activeSpan) {
      const localT = t - activeSpan.startSec;
      const scoopSemi = activeSpan.isMelisma ? 0 : -0.32 * Math.exp(-localT / 0.028);
      const vibRamp = Math.min(1, Math.max(0, (localT - 0.11) / 0.14));
      const vibSemi = 0.11 * vibRamp * Math.sin(2 * Math.PI * vibratoRateHz * localT);
      const midiFloat = Number((activeSpan.midi + scoopSemi + vibSemi).toFixed(3));
      curve.push({
        timeSec: Number(t.toFixed(3)),
        audioTimeSec: Number(t.toFixed(3)),
        midiFloat,
        midi: Math.round(midiFloat),
        voiced: true,
        confidence: 0.94,
        rms: 0.19,
        vocalState: 'voiced_vowel',
      });
    } else {
      curve.push({
        timeSec: Number(t.toFixed(3)),
        audioTimeSec: Number(t.toFixed(3)),
        midiFloat: 0,
        midi: null,
        voiced: false,
        confidence: 0,
        rms: 0.002,
        vocalState: 'silence',
      });
    }
  }
  return curve;
}
