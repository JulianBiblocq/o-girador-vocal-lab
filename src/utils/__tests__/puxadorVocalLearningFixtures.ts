/**
 * puxadorVocalLearningFixtures.ts
 * Générateurs de signaux synthétiques et de motifs vocaux pour tester l'Empreinte vocale du Puxador
 * et les ancres fines `vocalSyllableAnchors` (Lot 10).
 */
import { createDefaultToadaProject, createDefaultVocalPattern, type VocalPatternItem } from '../../types/toadaProject.types';
import type { AutoSnapshotEventDescriptor, AutoSnapshotStepSummary, InitialAutoSnapshot } from '../../types/puxadorVocalProfile.types';
import type { VocalStepData } from '../../types/vocalPack.types';

export function makeSyntheticSungVowelPcm(opts: {
  freqHz?: number;
  durationSec?: number;
  sampleRate?: number;
  preSilenceSec?: number;
  nasalH1Drop?: boolean;
}): Float32Array {
  const sr = opts.sampleRate ?? 48000;
  const f0 = opts.freqHz ?? 220;
  const totalSec = (opts.preSilenceSec ?? 0.5) + (opts.durationSec ?? 0.45) + 0.5;
  const pcm = new Float32Array(Math.round(totalSec * sr));
  const i0 = Math.round((opts.preSilenceSec ?? 0.5) * sr);
  const i1 = Math.min(pcm.length, i0 + Math.round((opts.durationSec ?? 0.45) * sr));
  for (let i = i0; i < i1; i++) {
    const t = (i - i0) / sr;
    const env = Math.min(1, t / 0.015) * Math.min(1, (i1 - i) / (sr * 0.02));
    const h1 = opts.nasalH1Drop ? 0.08 : 0.65;
    const sample = h1 * Math.sin(2 * Math.PI * f0 * t) + 0.42 * Math.sin(2 * Math.PI * f0 * 2 * t) + 0.28 * Math.sin(2 * Math.PI * f0 * 3 * t);
    pcm[i] = 0.25 * env * sample;
  }
  return pcm;
}

export function makeStep(idx: number, midi: number | null, syllable: string, extra: Partial<VocalStepData> = {}): VocalStepData {
  const active = midi !== null && midi > 0;
  return {
    stepIndex: idx,
    active,
    note: active ? 'A3' : '',
    midiNumber: midi,
    syllable,
    syllableAttack: active && !extra.isTie && !extra.isMelisma,
    isTie: Boolean(extra.isTie),
    isMelisma: Boolean(extra.isMelisma),
    velocity: active ? 100 : 0,
    decay: 0.17,
    ...extra,
  };
}

export function makeGridFromSparse(entries: VocalStepData[], length = 36): VocalStepData[] {
  const maxIdx = entries.reduce((acc, e) => Math.max(acc, e.stepIndex), length - 1);
  const grid = Array.from({ length: maxIdx + 1 }, (_, idx) => makeStep(idx, 0, ''));
  for (const entry of entries) {
    grid[entry.stepIndex] = { ...entry };
  }
  return grid;
}

export function makePatternWithSnapshot(opts: {
  id: string;
  proposedSteps: AutoSnapshotStepSummary[];
  descriptors: AutoSnapshotEventDescriptor[];
  editedMainSteps: VocalStepData[];
  hash?: string;
}): VocalPatternItem {
  const pat = createDefaultVocalPattern('puxador', opts.id, 2, 88, 'A3');
  pat.id = opts.id;
  pat.hasAnacrusis = false;
  pat.anacrusisSteps = [];
  pat.mainSteps = makeGridFromSparse(opts.editedMainSteps);
  pat.t1OffsetSec = 0.2;
  const snap: InitialAutoSnapshot = {
    patternId: opts.id,
    capturedAt: Date.now(),
    learningCommitHash: opts.hash ?? `hash_${opts.id}_${Math.random().toString(36).slice(2, 6)}`,
    bpm: 88,
    beatsPerMeasure: 4,
    measuresCount: 2,
    hasAnacrusis: false,
    steps: opts.proposedSteps,
    eventDescriptors: opts.descriptors,
  };
  pat.initialAutoSnapshot = snap;
  return pat;
}

export function makePackProjectFixture(): ReturnType<typeof createDefaultToadaProject> {
  const proj = createDefaultToadaProject();
  proj.id = 'toada-lot10-anchors';
  proj.title = 'Toada Ancres Lot 10';
  proj.bpm = 88;
  proj.timeSignature = '4/4';
  const pux = proj.patterns[0];
  pux.id = 'pat-pux-1';
  proj.slots[0].puxadorPatternId = pux.id;
  pux.hasAnacrusis = false;
  pux.anacrusisSteps = [];
  pux.recordedBpm = 88;
  pux.t1OffsetSec = 0.25;
  pux.trimStartSec = 0.20;
  pux.trimEndSec = 3.20;
  pux.audioUrl = 'https://example.invalid/vocal_lot10.wav';
  pux.mainSteps = Array.from({ length: 32 }, (_, idx) => {
    if (idx === 0) return makeStep(0, 57, 'cha', { physicalOnsetSec: 0.22, pCenterSec: 0.29, audioStartSec: 0.29, audioEndSec: 0.56 });
    if (idx === 1) return makeStep(1, 57, '', { isTie: true, note: '───', syllableAttack: false });
    if (idx === 4) return makeStep(4, 60, 'mã', { physicalOnsetSec: 0.90, pCenterSec: 0.94, audioStartSec: 0.94, audioEndSec: 1.15 });
    return makeStep(idx, 0, '');
  });
  return proj;
}

export function makeTokenFixture(index: number, text: string, beatStartSec: number) {
  return {
    index,
    text,
    anchorIndex: 0,
    measureIndex: 0,
    beatInMeasure: 0,
    beatKey: '0_1',
    beatStartStep: 0,
    beatEndStep: 4,
    expectedSubdiv: index,
    expectedGridSec: beatStartSec + index * 0.15,
    isWordEnd: true,
    prevWasWordEnd: true,
    isExplicitMelisma: false,
    isDownbeatLocked: false,
    hasLeadingRest: false,
    hasTrailingPickup: false,
    hasExplicitSubdivs: false,
    isPhraseFinal: false,
  };
}

export function makeFourAxisBatchPatterns(iter: number) {
  const p12 = makePatternWithSnapshot({
    id: `ax12_${iter}`,
    proposedSteps: [
      { stepIndex: 0, isAnacrusis: false, subdivisionIndex: 0, midiNumber: 69, syllable: 'ão', isTie: false, isMelisma: false, sustainStepsCount: 0 },
      { stepIndex: 4, isAnacrusis: false, subdivisionIndex: 0, midiNumber: 62, syllable: 'do', isTie: false, isMelisma: false, sustainStepsCount: 0 },
    ],
    descriptors: [
      { stepIndex: 0, syllable: 'ão', consonantFamily: 'vowel', vowelClass: 'open_nasal', h23ToH1Ratio: 2.3, scoopCents70ms: 0, pCenterGridDeltaMs: 0, acousticSustainDurSec: 0.24, gridStepDurSec: 0.17, isShortOrFinal: false, originalVoiceMidi: 69 },
      { stepIndex: 4, syllable: 'do', consonantFamily: 'plosive', vowelClass: 'open_nasal', h23ToH1Ratio: 1.0, scoopCents70ms: 85, pCenterGridDeltaMs: 0, acousticSustainDurSec: 0.11, gridStepDurSec: 0.17, isShortOrFinal: true, originalVoiceMidi: 62 },
    ],
    editedMainSteps: [makeStep(0, 57, 'ão'), makeStep(1, 57, '', { isTie: true, note: '───' }), makeStep(4, 64, 'do')],
    hash: `h12_${iter}`,
  });

  const p3 = makePatternWithSnapshot({
    id: `ax3_${iter}`,
    proposedSteps: [
      { stepIndex: 0, isAnacrusis: false, subdivisionIndex: 0, midiNumber: 60, syllable: 'cha', isTie: false, isMelisma: false, sustainStepsCount: 0 },
      { stepIndex: 4, isAnacrusis: false, subdivisionIndex: 0, midiNumber: 60, syllable: 'de', isTie: false, isMelisma: false, sustainStepsCount: 0 },
      { stepIndex: 5, isAnacrusis: false, subdivisionIndex: 1, midiNumber: 60, syllable: 'a', isTie: false, isMelisma: false, sustainStepsCount: 0 },
    ],
    descriptors: [
      { stepIndex: 0, syllable: 'cha', consonantFamily: 'sibilant', vowelClass: 'open_nasal', h23ToH1Ratio: 1.0, scoopCents70ms: 0, pCenterGridDeltaMs: 10, acousticSustainDurSec: 0.2, gridStepDurSec: 0.17, isShortOrFinal: false, originalVoiceMidi: 60 },
      { stepIndex: 4, syllable: 'de', consonantFamily: 'plosive', vowelClass: 'open_nasal', h23ToH1Ratio: 1.0, scoopCents70ms: 0, pCenterGridDeltaMs: 0, acousticSustainDurSec: 0.15, gridStepDurSec: 0.17, isShortOrFinal: false, originalVoiceMidi: 60 },
      { stepIndex: 5, syllable: 'a', consonantFamily: 'vowel', vowelClass: 'open_nasal', h23ToH1Ratio: 1.0, scoopCents70ms: 0, pCenterGridDeltaMs: 0, acousticSustainDurSec: 0.15, gridStepDurSec: 0.17, isShortOrFinal: false, originalVoiceMidi: 60 },
    ],
    editedMainSteps: [makeStep(1, 60, 'cha'), makeStep(4, 60, "d'a")],
    hash: `h3_${iter}`,
  });

  const p4 = makePatternWithSnapshot({
    id: `ax4_${iter}`,
    proposedSteps: [
      { stepIndex: 1, isAnacrusis: false, subdivisionIndex: 1, midiNumber: 60, syllable: 'ma', isTie: false, isMelisma: false, sustainStepsCount: 0 },
      { stepIndex: 5, isAnacrusis: false, subdivisionIndex: 1, midiNumber: 62, syllable: 'ra', isTie: false, isMelisma: false, sustainStepsCount: 0 },
    ],
    descriptors: [
      { stepIndex: 1, syllable: 'ma', consonantFamily: 'sonorant', vowelClass: 'open_nasal', h23ToH1Ratio: 1.0, scoopCents70ms: 0, pCenterGridDeltaMs: 32, acousticSustainDurSec: 0.18, gridStepDurSec: 0.17, isShortOrFinal: false, originalVoiceMidi: 60 },
      { stepIndex: 5, syllable: 'ra', consonantFamily: 'sonorant', vowelClass: 'open_nasal', h23ToH1Ratio: 1.0, scoopCents70ms: 0, pCenterGridDeltaMs: 34, acousticSustainDurSec: 0.18, gridStepDurSec: 0.17, isShortOrFinal: false, originalVoiceMidi: 62 },
    ],
    editedMainSteps: [makeStep(0, 60, 'ma'), makeStep(4, 62, 'ra')],
    hash: `h4_${iter}`,
  });
  return [p12, p3, p4];
}

