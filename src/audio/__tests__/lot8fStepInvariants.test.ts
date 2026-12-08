/**
 * lot8fStepInvariants.test.ts
 * Batterie de validation Lot 8f (Invariants d'état des pas MIDI) :
 * 1) Bascule en triolet ³(1-2-3) sur un temps contenant un pas inactif à velocity: 0 (De Norte a Sul step 13),
 * 2) Purge de isUncertain / alternativeNote / doubtReason sur toute conversion en tenue isTie: true (Negro step 9/18),
 * 3) Idempotence référentielle stricte (stepsOut === stepsIn) sur grille saine & normalizePatternDisplaySteps,
 * 4) Filet d'assainissement sur backup .json, export /toada_packs et sequenciadorPresetBuilder.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import type { VocalStepData } from '../../types/vocalPack.types';
import { createDefaultToadaProject, createDefaultVocalPattern } from '../../types/toadaProject.types';
import {
  sanitizeVocalStepsInvariants,
  sanitizeProjectStepsInvariants,
  countUncertainVocalSteps,
} from '../../utils/vocalStepInvariants';
import { applySmartTripletToBeat } from '../../utils/tripletBeatHelper';
import { applyBeatRhythmPreset } from '../../components/livret-melodia/beatRhythmHelpers';
import { resizeBrick, glueBrickToNext } from '../../components/livret-melodia/pianoRollInteractions';
import { resizeBrickRightEdge, weldAdjacentBricks } from '../../components/livret-melodia/pianoRollBrickInteractions';
import { linkAdjacentBricksSmart } from '../../components/livret-melodia/pianoRollSmartTool';
import { extendTiesAcrossSustainedSpans } from '../vocalHsmmTieExtender';
import { normalizePatternDisplaySteps } from '../livretResetHelper';
import { buildProjectBackupPayload } from '../../utils/patternTakeHydrator';
import { buildToadaPack } from '../../utils/toadaPackExporter';
import { sanitizePatternForFirestore } from '../../services/toadaPublishHelpers';
import { buildLightweightToadaScorePack } from '../../services/lightToadaPackPublisher';
import { injectToadaPackIntoSequenciadorPreset } from '../../utils/sequenciadorPresetBuilder';
import type { HsmmBeatSlotInfo } from '../vocalHsmmTokenBuilder';

function makeStep(stepIndex: number, overrides: Partial<VocalStepData> = {}): VocalStepData {
  return {
    stepIndex,
    active: false,
    note: '',
    midiNumber: 0,
    velocity: 0,
    decay: 0.15,
    ...overrides,
  };
}

function makeDeNorteTripletSourceSteps(): VocalStepData[] {
  const steps = Array.from({ length: 16 }, (_, i) => makeStep(i));
  steps[12] = makeStep(12, { active: true, note: 'A3', midiNumber: 57, syllable: 'nor', velocity: 100 });
  steps[13] = makeStep(13, { active: false, note: '', midiNumber: 0, syllable: '', velocity: 0 });
  steps[14] = makeStep(14, { active: true, note: 'C4', midiNumber: 60, syllable: 'de ', velocity: 100 });
  steps[15] = makeStep(15, {
    active: true,
    note: 'A3',
    midiNumber: 57,
    syllable: 'sul',
    velocity: 100,
    isUncertain: true,
    alternativeNote: 'G#3',
    doubtReason: 'between_notes',
  });
  return steps;
}

test('Test 1 — Bascule triolet ³(1-2-3) restaure velocity: 100 sur pas actifs et assainit le 4e pas unused', () => {
  const smartOut = applySmartTripletToBeat(makeDeNorteTripletSourceSteps(), 12);
  const presetOut = applyBeatRhythmPreset(makeDeNorteTripletSourceSteps(), 3, 'triplet', 4);

  for (const out of [smartOut, presetOut]) {
    assert.equal(out[12].tripletSlot, 1);
    assert.equal(out[13].tripletSlot, 2);
    assert.equal(out[14].tripletSlot, 3);
    assert.equal(out[15].tripletSlot, 'unused');
    for (const idx of [12, 13, 14]) {
      assert.equal(out[idx].active, true);
      assert.equal(out[idx].velocity, 100);
    }
    assert.equal(out[15].active, false);
    assert.equal(out[15].isTie, false);
    assert.equal(out[15].isUncertain, false);
    assert.equal(out[15].alternativeNote, undefined);
    assert.equal(out[15].doubtReason, undefined);
  }

  // Temps totalement muet (velocity: 0 partout) basculé en triolet ³(1-2-3)
  const silentSteps = Array.from({ length: 8 }, (_, i) => makeStep(i));
  const silentTriplet = applySmartTripletToBeat(silentSteps, 4);
  for (const idx of [4, 5, 6]) {
    assert.equal(silentTriplet[idx].active, true);
    assert.equal(silentTriplet[idx].velocity, 100);
  }
  assert.equal(silentTriplet[7].tripletSlot, 'unused');
  assert.equal(silentTriplet[7].active, false);
  assert.equal(silentTriplet[7].isUncertain, false);
});

test('Test 2 — Conversion en tenue isTie: true purge isUncertain, alternativeNote et doubtReason (UI + DSP)', () => {
  const directCorrupted = [
    makeStep(0, { active: true, note: 'A3', midiNumber: 57, syllable: 'Ne', velocity: 100 }),
    makeStep(1, {
      active: true,
      note: '───',
      midiNumber: 57,
      isTie: true,
      velocity: 0,
      isUncertain: true,
      alternativeNote: 'G#3',
      doubtReason: 'between_notes',
    }),
  ];
  const directClean = sanitizeVocalStepsInvariants(directCorrupted);
  assert.equal(directClean[1].isTie, true);
  assert.equal(directClean[1].velocity, 100);
  assert.equal(directClean[1].isUncertain, false);
  assert.equal(directClean[1].alternativeNote, undefined);
  assert.equal(directClean[1].doubtReason, undefined);
  assert.equal(countUncertainVocalSteps(directClean), 0);

  const makeUncertainPair = () => [
    makeStep(0, { active: true, note: 'A3', midiNumber: 57, syllable: 'Ne', velocity: 100 }),
    makeStep(1, {
      active: true,
      note: 'A3',
      midiNumber: 57,
      syllable: 'gro',
      velocity: 100,
      isUncertain: true,
      alternativeNote: 'G#3',
      doubtReason: 'between_notes',
    }),
  ];

  const uiConvertedList = [
    resizeBrickRightEdge(makeUncertainPair(), 0, 1),
    resizeBrick(makeUncertainPair(), 0, 1),
    glueBrickToNext(makeUncertainPair(), 0),
    weldAdjacentBricks(makeUncertainPair(), 1),
    linkAdjacentBricksSmart(makeUncertainPair(), 0, 1),
  ];
  for (const out of uiConvertedList) {
    assert.equal(out[1].isTie, true);
    assert.equal(out[1].isUncertain, false);
    assert.equal(out[1].alternativeNote, undefined);
    assert.equal(out[1].doubtReason, undefined);
    assert.equal(countUncertainVocalSteps(out), 0);
  }

  // Extension DSP (extendTiesAcrossSustainedSpans) par-dessus un pas portant un doute résiduel
  const dspSteps = [
    makeStep(0, {
      active: true,
      note: 'A3',
      midiNumber: 57,
      syllable: 'Ne',
      velocity: 100,
      audioStartSec: 0.0,
      audioEndSec: 0.55,
    }),
    makeStep(1, {
      active: false,
      note: '',
      midiNumber: 0,
      velocity: 0,
      isUncertain: true,
      alternativeNote: 'G#3',
      doubtReason: 'between_notes',
    }),
  ];
  const beatSlot: HsmmBeatSlotInfo = {
    beatKey: '0_1',
    measureIndex: 0,
    beatInMeasure: 0,
    beatStartStep: 0,
    beatEndStep: 2,
    beatStartSec: 0,
    stepDurationSec: 0.25,
    resolution: 2,
    isRest: false,
    isInitialRest: false,
    isSustainedHold: false,
    hasLeadingRest: false,
    isExplicitLeadingSilence: false,
  };
  extendTiesAcrossSustainedSpans({
    steps: dspSteps,
    beatSlots: [beatSlot],
    analyticalCurve: [],
    audioToGrid: (t) => t,
    gridStartSec: 0,
    beatDurationSec: 0.5,
    trimEndSec: 1.0,
  });
  assert.equal(dspSteps[1].isTie, true);
  assert.equal(dspSteps[1].isUncertain, false);
  assert.equal(dspSteps[1].alternativeNote, undefined);
  assert.equal(dspSteps[1].doubtReason, undefined);
});

test('Test 3 — Idempotence référentielle stricte (stepsOut === stepsIn) sur grille saine', () => {
  const healthy: VocalStepData[] = [
    makeStep(0, { active: true, note: 'A3', midiNumber: 57, syllable: 'Ne', velocity: 100 }),
    makeStep(1, { active: true, note: '───', midiNumber: 57, isTie: true, velocity: 90, isUncertain: false }),
    makeStep(2, { active: false, note: '', midiNumber: 0, isTie: false, velocity: 0, isUncertain: false }),
    makeStep(3, { active: false, note: '', midiNumber: 0, isTie: false, velocity: 0, isUncertain: false, tripletSlot: 'unused' }),
  ];
  assert.strictEqual(sanitizeVocalStepsInvariants(healthy), healthy);

  const dirty = [
    makeStep(0, { active: true, note: 'C4', midiNumber: 60, tripletSlot: 2, velocity: 0 }),
    makeStep(1, { active: true, note: '───', midiNumber: 60, isTie: true, velocity: 90, isUncertain: true, alternativeNote: 'G#3' }),
  ];
  const cleaned = sanitizeVocalStepsInvariants(dirty);
  assert.notStrictEqual(cleaned, dirty);
  assert.strictEqual(sanitizeVocalStepsInvariants(cleaned), cleaned);

  const pat = createDefaultVocalPattern('puxador', 'Test Ref', 1, 88, 'A3');
  pat.anacrusisSteps = [];
  pat.mainSteps = healthy;
  const proj = createDefaultToadaProject();
  proj.patterns = [pat];
  assert.strictEqual(sanitizeProjectStepsInvariants(proj), proj);

  const disp = normalizePatternDisplaySteps({
    rawDefaultSteps: healthy,
    expectedStepsCount: 4,
    activePattern: { anacrusisSteps: [], mainSteps: healthy },
    beatsPerMeasure: 4,
    hasAnac: false,
    resPerBeat: 4,
    stepDur: 0.15,
  });
  assert.strictEqual(disp, healthy);
});

test('Test 4 — Filet backup .json, export /toada_packs et sequenciadorPresetBuilder corrigent velocity: 0 & doutes sur tenues', () => {
  const mainSteps = Array.from({ length: 16 }, (_, i) => makeStep(i));
  mainSteps[9] = makeStep(9, {
    active: true,
    note: '───',
    midiNumber: 57,
    isTie: true,
    velocity: 90,
    isUncertain: true,
    alternativeNote: 'G#3',
    doubtReason: 'between_notes',
  });
  mainSteps[12] = makeStep(12, { active: true, note: 'A3', midiNumber: 57, syllable: 'nor', tripletSlot: 1, velocity: 100 });
  mainSteps[13] = makeStep(13, { active: true, note: 'C4', midiNumber: 60, syllable: 'de ', tripletSlot: 2, velocity: 0 });
  mainSteps[14] = makeStep(14, { active: true, note: 'A3', midiNumber: 57, syllable: 'sul', tripletSlot: 3, velocity: 100 });
  mainSteps[15] = makeStep(15, { active: false, note: 'C4', midiNumber: 0, tripletSlot: 'unused', velocity: 0, isUncertain: true, alternativeNote: 'G#3' });

  const pat = createDefaultVocalPattern('puxador', 'De Norte a Sul', 1, 88, 'A3');
  pat.hasAnacrusis = false;
  pat.anacrusisSteps = [];
  pat.mainSteps = mainSteps;

  const project = createDefaultToadaProject();
  project.bpm = 88;
  project.patterns = [pat];
  project.slots = [{ slotId: 's1', puxadorPatternId: pat.id, coroPatternId: null }];

  const backup = buildProjectBackupPayload(project);
  assert.equal(backup.patterns[0].mainSteps[13].velocity, 100);
  assert.equal(backup.patterns[0].mainSteps[9].isUncertain, false);
  assert.equal(backup.patterns[0].mainSteps[9].alternativeNote, undefined);
  assert.equal(backup.patterns[0].mainSteps[15].isUncertain, false);

  const packExport = buildToadaPack(project);
  assert.equal(packExport.patterns[0].mainSteps[13].velocity, 100);
  assert.equal(packExport.patterns[0].mainSteps[9].isUncertain, false);
  assert.equal(packExport.patterns[0].mainSteps[9].alternativeNote, undefined);

  const fsSanitized = sanitizePatternForFirestore(pat);
  assert.equal(fsSanitized.mainSteps[13].velocity, 100);
  assert.equal(fsSanitized.mainSteps[9].isUncertain, false);

  const lightPack = buildLightweightToadaScorePack(project);
  assert.equal(lightPack.patterns[0].mainSteps[13].velocity, 100);
  assert.equal(lightPack.patterns[0].mainSteps[9].isUncertain, false);

  const seqPreset = injectToadaPackIntoSequenciadorPreset(null, packExport, 88);
  const puxTrack = seqPreset.tracks.find((tr: any) => tr.instrumentIdx === 10);
  assert.ok(puxTrack && puxTrack.patterns[0]);
  assert.equal(puxTrack.patterns[0].volumes[13], 100);
  assert.equal(puxTrack.patterns[0].activeSteps[15], 0);
});
