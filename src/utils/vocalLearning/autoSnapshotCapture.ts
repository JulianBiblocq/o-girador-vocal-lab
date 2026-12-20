/**
 * autoSnapshotCapture.ts
 * Photographie silencieuse non bloquante de la proposition automatique initiale (`InitialAutoSnapshot`)
 * avec descripteurs acoustiques résumés par événement vocal et `learningCommitHash` idempotent.
 */
import type { PitchCurvePoint, VocalStepData } from '../../types/vocalPack.types';
import type {
  AutoSnapshotEventDescriptor,
  AutoSnapshotStepSummary,
  InitialAutoSnapshot,
} from '../../types/puxadorVocalProfile.types';
import { classifyConsonantFamily, classifyVowelTimbreClass } from '../../audio/phoneticConsonantFamily';
import { findLastTiedStepIndex, getStepTimeWindowSec } from '../../utils/tripletBeatHelper';
import {
  computeSnapshotHash,
  measureH23ToH1Ratio,
  measureScoopCents70ms,
} from './autoSnapshotAcoustics';

export function captureInitialAutoSnapshot(params: {
  patternId?: string;
  anacrusisSteps: VocalStepData[];
  mainSteps: VocalStepData[];
  analyticalCurve: PitchCurvePoint[];
  pcm?: Float32Array | null;
  sampleRate?: number;
  bpm: number;
  beatsPerMeasure: number;
  measuresCount: number;
  hasAnacrusis: boolean;
  t1OffsetSec: number;
  grooveOffsetSec?: number;
  alphaRubato?: number;
  beatResolutions?: number[];
  referencePitchHz?: number;
}): InitialAutoSnapshot {
  const {
    patternId,
    anacrusisSteps,
    mainSteps,
    analyticalCurve,
    pcm,
    sampleRate = 48000,
    bpm,
    beatsPerMeasure,
    measuresCount,
    hasAnacrusis,
    t1OffsetSec,
    grooveOffsetSec = 0,
    alphaRubato = 1,
    referencePitchHz,
  } = params;

  const allSteps = hasAnacrusis ? [...anacrusisSteps, ...mainSteps] : [...mainSteps];
  const anacCount = hasAnacrusis ? anacrusisSteps.length : 0;
  const beatDurSec = 60 / Math.max(30, bpm || 88);
  const gridStartSec = hasAnacrusis ? Math.max(0, t1OffsetSec - beatsPerMeasure * beatDurSec) : t1OffsetSec;
  const effAlpha = Math.max(0.75, Math.min(1.35, alphaRubato || 1));
  const audioToGrid = (t: number) => t1OffsetSec + (t - t1OffsetSec - grooveOffsetSec) / effAlpha;

  const steps: AutoSnapshotStepSummary[] = [];
  const descriptors: AutoSnapshotEventDescriptor[] = [];
  const rootIndices: number[] = [];

  for (let i = 0; i < allSteps.length; i++) {
    const st = allSteps[i];
    if (!st || !st.active || st.tripletSlot === 'unused' || st.isTie || st.note === '───') continue;
    rootIndices.push(i);
    const endIdx = findLastTiedStepIndex(allSteps, i);
    const isAnac = i < anacCount;
    const subPerBeat = params.beatResolutions?.[0] || 4;
    let sustainStepsCount = 0;
    for (let k = i + 1; k <= endIdx; k++) {
      if (allSteps[k]?.tripletSlot !== 'unused') sustainStepsCount++;
    }
    steps.push({
      stepIndex: i,
      isAnacrusis: isAnac,
      subdivisionIndex: (isAnac ? i : i - anacCount) % subPerBeat,
      midiNumber: st.midiNumber,
      syllable: st.syllable || '',
      isTie: Boolean(st.isTie),
      isMelisma: Boolean(st.isMelisma),
      sustainStepsCount,
    });
  }

  rootIndices.forEach((i, rIdx) => {
    const st = allSteps[i];
    const nom = getStepTimeWindowSec(allSteps, i, gridStartSec, beatDurSec);
    const aStart = st.pCenterSec ?? st.audioStartSec ?? nom.startSec;
    const aEnd = Math.max(aStart + 0.02, st.audioEndSec ?? nom.endSec);
    const acousticSustainDurSec = Math.round(Math.max(0, aEnd - aStart) * 1000) / 1000;
    descriptors.push({
      stepIndex: i,
      syllable: st.syllable || '',
      consonantFamily: classifyConsonantFamily(st.syllable),
      vowelClass: classifyVowelTimbreClass(st.syllable),
      h23ToH1Ratio: measureH23ToH1Ratio(pcm, sampleRate, aStart, aEnd, st.originalVoiceMidi ?? st.midiNumber, referencePitchHz),
      scoopCents70ms: measureScoopCents70ms(analyticalCurve, aStart, aEnd),
      pCenterGridDeltaMs: Math.round((audioToGrid(aStart) - nom.startSec) * 1000),
      acousticSustainDurSec,
      gridStepDurSec: Math.round(nom.durationSec * 1000) / 1000,
      isShortOrFinal: acousticSustainDurSec < 0.18 || rIdx === rootIndices.length - 1,
      originalVoiceMidi: st.originalVoiceMidi ?? null,
    });
  });

  const sig = JSON.stringify({
    patternId: patternId || '',
    bpm: Math.round(bpm),
    steps: steps.map((s) => [s.stepIndex, s.midiNumber, s.syllable, s.sustainStepsCount]),
    p: rootIndices.map((i) => Math.round((allSteps[i].pCenterSec ?? 0) * 1000)),
  });

  return {
    patternId,
    capturedAt: Date.now(),
    learningCommitHash: computeSnapshotHash(sig),
    bpm,
    beatsPerMeasure,
    measuresCount,
    hasAnacrusis,
    steps,
    eventDescriptors: descriptors,
  };
}
