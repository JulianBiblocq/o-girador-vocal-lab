/**
 * sequenciadorVocalEngineV3.test.ts
 * Tests unitaires Vocal Engine v3 (Chantiers 1, 2 & 3) :
 * - Version 3, bus Toada canonique (12) et préservation non destructive des pistes 10/11,
 * - Appariement stable Pattern.id / nudgeMs, toadaConductorSlots & politique A/B/C,
 * - Parité conversion pas vocaux v2 (mélismes `_`, decays dynamiques, anacrouse/chute) & métadonnées SSOT.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { injectToadaPackIntoSequenciadorPreset } from '../sequenciadorPresetBuilder';
import { VOCAL_GRAMMAR_VERSION } from '../vocalGrammarV2';
import {
  makeBaseV3Pack,
  makePlacedVocalPresetFixture,
  makeReexportPackFixture,
} from './sequenciadorVocalEngineV3Fixtures';

test('Chantier 1 — Version 3, bus Toada (12) et préservation non destructive des pistes 10/11', () => {
  const pack = makeBaseV3Pack();

  // 1) Preset neuf
  const fresh = injectToadaPackIntoSequenciadorPreset(null, pack, 100, 'preset-fresh');
  assert.equal(fresh.version, 3);
  const freshBus = fresh.tracks.find((t: any) => t.isBusFolder && t.instrumentIdx === 12);
  const freshPux = fresh.tracks.find((t: any) => t.instrumentIdx === 10);
  const freshCoro = fresh.tracks.find((t: any) => t.instrumentIdx === 11);
  assert.ok(freshBus && freshPux && freshCoro);
  assert.equal(freshBus.customName, 'Toada');
  assert.equal(freshPux.busId, String(freshBus.id));
  assert.equal(freshCoro.busId, String(freshBus.id));

  // 2) Gabarit avec bus Toada (12) existant
  const withExistingBus = {
    version: 2,
    bpm: 83,
    totalMeasures: 8,
    tracks: [
      { id: 1, instrumentIdx: 0, patterns: [{ id: 11, activeSteps: Array(16).fill(0), measureAssignments: Array(8).fill(false) }] },
      { id: 42, instrumentIdx: 12, isBusFolder: true, customName: 'Toada', isCollapsed: true, volume: 88, pan: -10, patterns: [] },
    ],
  };
  const fromBusTpl = injectToadaPackIntoSequenciadorPreset(withExistingBus, pack, 100, 'preset-bus');
  assert.equal(fromBusTpl.version, 3);
  const buses = fromBusTpl.tracks.filter((t: any) => t.isBusFolder && t.instrumentIdx === 12);
  assert.equal(buses.length, 1);
  assert.equal(buses[0].id, 42);
  assert.equal(buses[0].isCollapsed, true);
  assert.equal(buses[0].volume, 88);
  assert.equal(fromBusTpl.tracks.find((t: any) => t.instrumentIdx === 10).busId, '42');
  assert.equal(fromBusTpl.tracks.find((t: any) => t.instrumentIdx === 11).busId, '42');

  // 3) Preset avec 10/11 sans bus 12 : préservation mix/ID/automations et ordre canonique
  const withoutBus = {
    version: 2,
    bpm: 96,
    totalMeasures: 4,
    tracks: [
      { id: 2, instrumentIdx: 1, patterns: [{ id: 21, activeSteps: ['x', 0], measureAssignments: [true, true, false, false] }] },
      {
        id: 777, instrumentIdx: 10, volume: 64, volumeVal: 64, muted: true, solo: false, pan: -15,
        eq: { low: 2, mid: -1, high: 3 }, measureVols: [60, 70, 75, 80], measureVolTransitions: ['immediate', 'ramp', 'immediate', 'immediate'],
        patterns: [],
      },
      { id: 778, instrumentIdx: 11, volume: 72, muted: false, solo: true, pan: 20, patterns: [] },
    ],
  };
  const longPack = makeBaseV3Pack({
    slots: [
      { slotId: 's1', puxadorPatternId: 'p-appel', advanceMeasures: 6 },
      { slotId: 's2', coroPatternId: 'p-coro', advanceMeasures: 2 },
    ],
  });
  const repaired = injectToadaPackIntoSequenciadorPreset(withoutBus, longPack, 96, 'preset-nobus');
  assert.equal(repaired.version, 3);
  assert.deepEqual(repaired.tracks.map((t: any) => t.instrumentIdx), [1, 12, 10, 11]);
  const [, repBus, repPux, repCoro] = repaired.tracks;
  assert.equal(repPux.id, 777);
  assert.equal(repPux.volume, 64);
  assert.equal(repPux.muted, true);
  assert.equal(repPux.pan, -15);
  assert.deepEqual(repPux.eq, { low: 2, mid: -1, high: 3 });
  assert.equal(repPux.measureVols.length, 8);
  assert.equal(repPux.measureVols[7], 80);
  assert.equal(repPux.measureVolTransitions.length, 8);
  assert.equal(repPux.busId, String(repBus.id));
  assert.equal(repCoro.id, 778);
  assert.equal(repCoro.solo, true);
  assert.equal(repCoro.busId, String(repBus.id));
});

test('Chantier 2 — Appariement Pattern.id / nudgeMs, slots synchronisés & scénarios A/B/C', () => {
  // Scénario A : coquille vide 83 BPM -> déploiement M1 au BPM chant (100 BPM)
  const emptyShell83 = {
    bpm: 83,
    totalMeasures: 8,
    measureBpms: Array(8).fill(83),
    measureSignals: Array(8).fill(null),
    songSections: [],
    tracks: [{ id: 1, instrumentIdx: 0, patterns: [{ id: 10, activeSteps: Array(16).fill(0), measureAssignments: Array(8).fill(true) }] }],
  };
  const scenA = injectToadaPackIntoSequenciadorPreset(emptyShell83, makeBaseV3Pack({ bpm: 100 }), 83, 'preset-a');
  assert.equal(scenA.bpm, 100);
  assert.equal(scenA.metadata.officialBpm, 100);
  assert.deepEqual(scenA.measureBpms, Array(8).fill(100));
  assert.deepEqual(scenA.tracks.find((t: any) => t.instrumentIdx === 10).patterns[0].measureAssignments, [true, false, false, false, false, false, false, false]);
  assert.deepEqual(scenA.tracks.find((t: any) => t.instrumentIdx === 11).patterns[0].measureAssignments, [false, false, true, false, false, false, false, false]);

  // Scénario B : Baque écrit sans chant -> défaut bank_only (tout à false) + slots valides + option deploy_m1
  const baqueOnly = {
    bpm: 95,
    totalMeasures: 8,
    measureBpms: Array(8).fill(95),
    tracks: [{ id: 1, instrumentIdx: 0, patterns: [{ id: 10, activeSteps: ['D', 0], measureAssignments: Array(8).fill(true) }] }],
  };
  const slotClampPack = makeBaseV3Pack({
    slots: [
      { slotId: 's1', puxadorPatternId: 'p-appel', measuresCount: 12 },
      { slotId: 's2', isSilenceSlot: false },
    ],
  });
  const scenB = injectToadaPackIntoSequenciadorPreset(baqueOnly, slotClampPack, 95, 'preset-b');
  assert.equal(scenB.tracks.find((t: any) => t.instrumentIdx === 10).patterns[0].measureAssignments.some(Boolean), false);
  assert.equal(scenB.toadaConductorSlots[0].measuresCount, 8);
  assert.equal(scenB.toadaConductorSlots[0].advanceMeasures, 8);
  assert.equal(scenB.toadaConductorSlots[1].isSilenceSlot, true);

  const scenBDeploy = injectToadaPackIntoSequenciadorPreset(baqueOnly, makeBaseV3Pack(), 95, 'preset-b-m1', {
    placementMode: 'deploy_m1',
  });
  assert.deepEqual(
    scenBDeploy.tracks.find((t: any) => t.instrumentIdx === 10).patterns[0].measureAssignments,
    [true, false, false, false, false, false, false, false]
  );

  // Scénario C : ré-export placé en M5 répété 2x -> préservation Pattern.id, measureAssignments, nudgeMs & ajout neuf sans collision
  const scenC = injectToadaPackIntoSequenciadorPreset(
    makePlacedVocalPresetFixture(),
    makeReexportPackFixture(),
    100,
    'preset-c'
  );
  const puxPats = scenC.tracks.find((t: any) => t.instrumentIdx === 10).patterns;
  const coroPats = scenC.tracks.find((t: any) => t.instrumentIdx === 11).patterns;
  assert.equal(puxPats[0].id, 5001);
  assert.equal(puxPats[0].vocalClip.nudgeMs, -18);
  assert.deepEqual(puxPats[0].measureAssignments, [false, false, false, false, true, true, false, false]);
  assert.notEqual(puxPats[1].id, 5001);
  assert.notEqual(puxPats[1].id, 5002);
  assert.deepEqual(puxPats[1].measureAssignments, Array(8).fill(false));
  assert.equal(coroPats[0].id, 5002);
  assert.equal(coroPats[0].vocalClip.nudgeMs, 24);
  assert.deepEqual(coroPats[0].measureAssignments, [false, false, false, false, false, false, true, true]);
  assert.equal(scenC.toadaConductorSlots[0].puxadorPatternId, 5001);
  assert.equal(scenC.toadaConductorSlots[1].puxadorPatternId, puxPats[1].id);
  assert.equal(scenC.toadaConductorSlots[1].coroPatternId, 5002);
});

test('Chantier 3 — Mélisme `_`, tenue orpheline, decays dynamiques, anacrouse/chute & métadonnées SSOT', () => {
  const mainSteps: any[] = Array.from({ length: 16 }, () => null);
  mainSteps[0] = { active: true, note: '───', syllable: '_', isTie: true };
  mainSteps[2] = { active: true, note: 'A3', syllable: 'es', velocity: 95 };
  mainSteps[3] = { active: true, note: 'C4', syllable: '_' };
  mainSteps[4] = { active: true, note: 'C4', syllable: '-' };
  mainSteps[5] = { active: true, note: '───', syllable: '~', isTie: true };
  const tailSteps = [{ active: true, note: 'D4', syllable: 'lá', velocity: 90 }];

  const pack = makeBaseV3Pack({
    documentId: 'toada-default',
    patterns: [
      {
        id: 'p-mel',
        name: 'Mélisme',
        role: 'puxador',
        measuresCount: 1,
        hasAnacrusis: false,
        anacrusisSteps: [{ active: true, note: 'G3', syllable: 'ô', velocity: 90 }],
        mainSteps,
        tailSteps,
        audioUrl: 'https://cdn/mel.wav',
        recordedBpm: 92,
        t1OffsetSec: 0.5,
        trimStartSec: 0.25,
        startOffsetSec: -0.3,
        transpositionSemitones: 3,
      },
      {
        id: 'p-anac',
        name: 'Avec Anacrouse',
        role: 'coro',
        measuresCount: 1,
        hasAnacrusis: true,
        exitBeat: 1,
        anacrusisSteps: [{ active: true, note: 'G3', syllable: 'ô', velocity: 90 }],
        mainSteps: [{ active: true, note: 'A3', syllable: 'la', velocity: 90 }],
      },
    ],
    slots: [
      { slotId: 's1', puxadorPatternId: 'p-mel', advanceMeasures: 1 },
      { slotId: 's2', coroPatternId: 'p-anac', advanceMeasures: 1 },
    ],
  });

  const preset = injectToadaPackIntoSequenciadorPreset(null, pack, 100, 'preset-mel', {
    toadaDocId: 'doc-real-estrela',
  });
  const pat = preset.tracks.find((t: any) => t.instrumentIdx === 10).patterns[0];
  const patAnac = preset.tracks.find((t: any) => t.instrumentIdx === 11).patterns[0];
  assert.equal(pat.activeSteps[0], 0);
  assert.equal(pat.notes[0], '');
  assert.equal(pat.lyrics[2], 'es');
  assert.equal(pat.lyrics[3], '_');
  assert.equal(pat.notes[3], 'C4');
  assert.equal(pat.lyrics[4], '───');
  assert.equal(pat.lyrics[5], '───');
  assert.equal(pat.decays[2], 40);
  assert.equal(pat.hasAnacrusis, false);
  assert.equal(pat.preRollActiveSteps.some(Boolean), false);
  assert.equal(pat.hasTailBeat, true);
  assert.equal(pat.tailActiveSteps[0], 'P');
  assert.equal(pat.tailLyrics[0], 'lá');
  assert.equal(pat.vocalClip.startOffsetSec, -0.3);
  assert.equal(pat.vocalClip.packTranspositionSemitones, 3);
  assert.equal(patAnac.hasAnacrusis, true);
  assert.equal(patAnac.preRollActiveSteps[0], 'C');
  assert.equal(patAnac.hasTailBeat, true);
  assert.equal(preset.metadata.toadaPackId, 'toada-pack-v3');
  assert.equal(preset.metadata.toadaDocId, 'doc-real-estrela');
  assert.equal(preset.metadata.sungKey, 'La mineur');
  assert.equal(preset.metadata.troupeKey, 'Si mineur');
  assert.equal(preset.metadata.transpositionSemitones, 2);
  assert.equal(preset.metadata.vocalTransposeSteps, 2);
  assert.equal(preset.metadata.vocalGrammarVersion, VOCAL_GRAMMAR_VERSION);
});
