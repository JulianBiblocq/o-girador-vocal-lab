/**
 * demoVocalSynth.ts
 * Synthétiseur vocal formantique PCM déterministe et léger en RAM (100 % hors-ligne).
 * Génère l'onde vocale (formants PT-BR, attaque scoop, vibrato doux, chœur Coro)
 * et peuple `rawAudioSamples`, `recordingResult`, `t1OffsetSec`, `trimStartSec`, `trimEndSec` et `pitchCurve`.
 */
import type { VocalStepData } from '../../types/vocalPack.types';
import type { VocalRole } from '../../types/toadaProject.types';
import { getCanonicalCleanT1Sec } from '../../utils/patternAudioGeometry';
import {
  DEMO_SAMPLE_RATE,
  DEMO_RAW_HEAD_MARGIN_SEC,
  DEMO_RAW_TAIL_MARGIN_SEC,
  midiToFrequencyHz,
  formantGain,
  collectNoteSpans,
  buildDemoPitchCurve,
  type DemoPatternAudioBundle,
} from './demoVocalSynthHelpers';

export { DEMO_SAMPLE_RATE, type DemoPatternAudioBundle };

/**
 * Synthétise de façon synchrone les buffers PCM (canonique et brut découpable) ainsi que la courbe F0
 * alignée sous les briques MIDI en Ré Mineur à 88 BPM.
 */
export function synthesizeDemoPatternAudio(params: {
  allSteps: VocalStepData[];
  bpm: number;
  measuresCount: number;
  hasAnacrusis: boolean;
  role: VocalRole;
  beatsPerMeasure?: number;
  resPerBeat?: number;
  referencePitchHz?: number;
}): DemoPatternAudioBundle {
  const beatsPerMeasure = params.beatsPerMeasure ?? 4;
  const resPerBeat = params.resPerBeat ?? 4;
  const refHz = params.referencePitchHz ?? 440;
  const beatDur = 60 / params.bpm;
  const stepDur = beatDur / resPerBeat;
  const measureDur = beatsPerMeasure * beatDur;
  const canonicalT1Sec = getCanonicalCleanT1Sec(params.bpm, params.hasAnacrusis, beatsPerMeasure);
  const gridStartSec = params.hasAnacrusis ? 0 : canonicalT1Sec;
  const totalCleanDurationSec = canonicalT1Sec + params.measuresCount * measureDur + beatDur + 0.25;
  const cleanSamplesCount = Math.max(1, Math.round(totalCleanDurationSec * DEMO_SAMPLE_RATE));
  const cleanPcm = new Float32Array(cleanSamplesCount);
  const spans = collectNoteSpans(params.allSteps, gridStartSec, stepDur);

  const isCoro = params.role === 'coro';
  const vibratoRateHz = isCoro ? 5.0 : 5.4;
  const maxHarmonics = 9;

  for (const span of spans) {
    const s0 = Math.max(0, Math.floor(span.startSec * DEMO_SAMPLE_RATE));
    const s1 = Math.min(cleanSamplesCount, Math.floor(span.endSec * DEMO_SAMPLE_RATE));
    const dur = Math.max(0.04, span.endSec - span.startSec);
    let phaseMain = 0;
    let phaseChorus = 0;

    for (let i = s0; i < s1; i++) {
      const localT = (i - s0) / DEMO_SAMPLE_RATE;
      const scoopSemi = span.isMelisma ? 0 : -0.32 * Math.exp(-localT / 0.028);
      const vibRamp = Math.min(1, Math.max(0, (localT - 0.11) / 0.14));
      const vibSemi = 0.11 * vibRamp * Math.sin(2 * Math.PI * vibratoRateHz * localT);
      const instFreq = midiToFrequencyHz(span.midi + scoopSemi + vibSemi, refHz);

      const attack = Math.min(1, localT / 0.028);
      const release = Math.min(1, Math.max(0, (dur - localT) / 0.042));
      const contour = 0.58 + 0.42 * Math.sin(Math.PI * Math.pow(Math.min(1, localT / dur), 0.72));
      const env = attack * release * contour;

      phaseMain += (2 * Math.PI * instFreq) / DEMO_SAMPLE_RATE;
      phaseChorus += (2 * Math.PI * instFreq * 1.0028) / DEMO_SAMPLE_RATE;

      let sample = 0;
      let norm = 0;
      for (let h = 1; h <= maxHarmonics; h++) {
        const hFreq = instFreq * h;
        if (hFreq > DEMO_SAMPLE_RATE * 0.45) break;
        const w = formantGain(hFreq, span.formants) / Math.pow(h, 0.72);
        sample += w * Math.sin(phaseMain * h);
        if (isCoro && h <= 5) {
          sample += w * 0.36 * Math.sin(phaseChorus * h + 0.6);
        }
        norm += w;
      }
      cleanPcm[i] += env * 0.24 * (sample / Math.max(1, norm));
    }
  }

  for (let i = 0; i < cleanSamplesCount; i++) {
    cleanPcm[i] = Math.tanh(cleanPcm[i] * 1.45) * 0.78;
  }

  const headSamples = Math.round(DEMO_RAW_HEAD_MARGIN_SEC * DEMO_SAMPLE_RATE);
  const tailSamples = Math.round(DEMO_RAW_TAIL_MARGIN_SEC * DEMO_SAMPLE_RATE);
  const rawRecordingPcm = new Float32Array(headSamples + cleanSamplesCount + tailSamples);
  rawRecordingPcm.set(cleanPcm, headSamples);

  const firstStart = spans.length > 0 ? Math.max(0, spans[0].startSec - 0.06) : 0;
  const lastEnd = spans.length > 0 ? Math.min(totalCleanDurationSec, spans[spans.length - 1].endSec + 0.08) : totalCleanDurationSec;
  const rawPitchCurve = buildDemoPitchCurve(spans, totalCleanDurationSec, vibratoRateHz);

  return {
    rawRecordingPcm,
    cleanPcm,
    sampleRate: DEMO_SAMPLE_RATE,
    rawT1OffsetSec: Number((DEMO_RAW_HEAD_MARGIN_SEC + canonicalT1Sec).toFixed(4)),
    rawTrimStartSec: Number((DEMO_RAW_HEAD_MARGIN_SEC + firstStart).toFixed(4)),
    rawTrimEndSec: Number((DEMO_RAW_HEAD_MARGIN_SEC + lastEnd).toFixed(4)),
    canonicalT1Sec,
    cleanTrimStartSec: Number(firstStart.toFixed(4)),
    cleanTrimEndSec: Number(lastEnd.toFixed(4)),
    totalCleanDurationSec,
    rawPitchCurve,
    pitchCurve: rawPitchCurve.map((pt) => ({ ...pt })),
  };
}
