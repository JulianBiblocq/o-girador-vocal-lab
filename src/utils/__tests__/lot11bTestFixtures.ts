/**
 * lot11bTestFixtures.ts
 * Fixtures synthétiques et liste d'audit Cordel pour la suite `lot11bArbiterAndScoreCopy.test.ts` (< 115 L utiles).
 */
import { createDefaultToadaProject, createDefaultVocalPattern } from '../toadaProjectDefaults';
import type { VocalStepData } from '../../types/vocalPack.types';

export function makeLot11bStep(idx: number, overrides: Partial<VocalStepData> = {}): VocalStepData {
  return {
    stepIndex: idx, active: false, note: '', midiNumber: null, syllable: '',
    isTie: false, velocity: 0, decay: 0.15, ...overrides,
  };
}

export function synthRichTone(freqHz: number, durationSec: number, sampleRate: number): Float32Array {
  const n = Math.round(durationSec * sampleRate);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / sampleRate;
    const env = Math.min(1, t / 0.015) * Math.min(1, (durationSec - t) / 0.015);
    out[i] = env * 0.42 * (
      Math.sin(2 * Math.PI * freqHz * t) +
      0.55 * Math.sin(4 * Math.PI * freqHz * t) +
      0.28 * Math.sin(6 * Math.PI * freqHz * t)
    );
  }
  return out;
}

export function synthNoteSegments(
  notes: Array<{ midi: number; startSec: number; endSec: number }>,
  totalSec: number,
  sampleRate: number
): Float32Array {
  const out = new Float32Array(Math.round(totalSec * sampleRate));
  for (const seg of notes) {
    const freq = 440 * Math.pow(2, (seg.midi - 69) / 12);
    const i0 = Math.max(0, Math.floor(seg.startSec * sampleRate));
    const i1 = Math.min(out.length, Math.ceil(seg.endSec * sampleRate));
    const tone = synthRichTone(freq, Math.max(0.02, (i1 - i0) / sampleRate), sampleRate);
    for (let i = i0; i < i1 && i - i0 < tone.length; i++) out[i] += tone[i - i0];
  }
  return out;
}

export function buildScoreCopyTestFixtures() {
  const proj = createDefaultToadaProject();
  const srcPcm = new Float32Array(44100);
  const tgtCoroPcm = new Float32Array(44100);
  const tgtVerse2Pcm = new Float32Array(44100);
  const tgtModeBPcm = new Float32Array(44100);

  const src = {
    ...createDefaultVocalPattern('puxador', '#1 Puxador', 1),
    id: 'pat-src', cardIndex: 1, hasAnacrusis: false, assignedLyricsText: 'Ma-ra-ca-tu',
    recordingResult: { pcm: srcPcm, sampleRate: 44100, t1OffsetSec: 0.15, recordedBpm: 90 },
    rawAudioSamples: srcPcm,
    mainSteps: [
      makeLot11bStep(0, { active: true, midiNumber: 57, note: 'A3', syllable: 'Ma-', velocity: 100, isUncertain: true }),
      makeLot11bStep(1, { active: true, midiNumber: 57, note: '───', isTie: true, velocity: 90 }),
      makeLot11bStep(2, { active: true, midiNumber: 60, note: 'C4', syllable: 'ra-', velocity: 100 }),
      makeLot11bStep(3, { active: true, midiNumber: 62, note: 'D4', syllable: 'ca-', velocity: 100 }),
      makeLot11bStep(4, { active: true, midiNumber: 64, note: 'E4', syllable: 'tu', velocity: 100 }),
    ],
  };

  const tgtCoro = {
    ...createDefaultVocalPattern('coro', '#2 Coro', 1),
    id: 'pat-coro', cardIndex: 2, hasAnacrusis: false, assignedLyricsText: '',
    recordingResult: { pcm: tgtCoroPcm, sampleRate: 44100, t1OffsetSec: 0.22, recordedBpm: 92 },
    rawAudioSamples: tgtCoroPcm, correctedAudioSamples: new Float32Array(100),
    t1OffsetSec: 0.22, trimStartSec: 0.05, trimEndSec: 0.95,
  };

  const tgtVerse2 = {
    ...createDefaultVocalPattern('puxador', '#3 Couplet 2', 1),
    id: 'pat-v2', cardIndex: 3, hasAnacrusis: false, assignedLyricsText: 'O sol bri-lha',
    recordingResult: { pcm: tgtVerse2Pcm, sampleRate: 44100, t1OffsetSec: 0.18, recordedBpm: 91 },
    rawAudioSamples: tgtVerse2Pcm, correctedAudioSamples: new Float32Array(100),
    t1OffsetSec: 0.18, trimStartSec: 0.04, trimEndSec: 0.91,
  };

  const tgtModeB = {
    ...createDefaultVocalPattern('coro', '#4 Variation', 2),
    id: 'pat-b', cardIndex: 4, hasAnacrusis: true,
    recordingResult: { pcm: tgtModeBPcm, sampleRate: 44100, t1OffsetSec: 0.40, recordedBpm: 89 },
    rawAudioSamples: tgtModeBPcm,
    mainSteps: [
      makeLot11bStep(0, { active: true, midiNumber: 55, note: 'G3', syllable: 'A', velocity: 100 }),
      makeLot11bStep(1, { active: false }),
      makeLot11bStep(2, { active: true, midiNumber: 55, note: 'G3', syllable: 'B', velocity: 100 }),
      makeLot11bStep(3, { active: true, midiNumber: 55, note: 'G3', syllable: 'C', velocity: 100 }),
      makeLot11bStep(4, { active: true, midiNumber: 55, note: 'G3', syllable: 'D', velocity: 100 }),
    ],
  };

  return { fullProj: { ...proj, patterns: [src, tgtModeB, tgtCoro, tgtVerse2] }, tgtCoro, tgtVerse2, tgtModeB };
}

export const LOT11B_AUDIT_FILES = [
  'src/i18n/lot11bArbiterAndScoreCopyTranslationsFr.ts',
  'src/i18n/lot11bArbiterAndScoreCopyTranslationsBr.ts',
  'src/utils/scoreSiblingRanking.ts',
  'src/utils/scoreSiblingCopier.ts',
  'src/audio/slowReferenceStretchPlayer.ts',
  'src/audio/noteSeekerPitchArbiter.ts',
  'src/components/livret-melodia/ScaleTuningBanner.tsx',
  'src/components/livret-melodia/ScaleTuningRenderModeToggle.tsx',
  'src/components/livret-melodia/VoiceVsScoreControlBar.tsx',
  'src/components/livret-melodia/CopyScoreToSiblingsPopover.tsx',
  'src/components/livret-melodia/scoreSiblingWorkerSync.ts',
  'src/components/livret-melodia/PianoRollToolbar.tsx',
  'src/components/livret-melodia/MelodiaAdvancedDrawer.tsx',
  'src/components/livret-melodia/MelodicControls.tsx',
  'src/components/livret-melodia/UncertainNotesResolverBar.tsx',
  'src/components/dictation/useNoteSeekerArbiter.ts',
  'src/components/dictation/NoteSeekerArbiterDrawer.tsx',
  'src/components/livret-treino/StudentStepByStepTrainer.tsx',
];
