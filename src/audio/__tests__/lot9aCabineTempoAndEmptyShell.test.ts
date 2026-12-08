/**
 * lot9aCabineTempoAndEmptyShell.test.ts
 * Suite de tests unitaires du Lot 9a :
 * 1) Tempo de prise libre en Cabine (58 BPM dans projet lié à 110 BPM, garde-fou Baque > 30 %, prise continue),
 * 2) Respect du tempo de section aux Livrets 1, 4 et 5 (Opanijé 58 BPM vs WSOLA De Norte a Sul 88 -> 92 BPM),
 * 3) Protection du placement vocal Sequenciador (> 30 % incompatible, placement existant, plage compatible),
 * 4) Détection déterministe des coquilles vides Sequenciador (Roda 83 BPM, Gabarit Batuque 83 BPM -> Vou pra Bahia 100 BPM).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createDefaultToadaProject } from '../../types/toadaProject.types';
import { batchUpdateProjectBpm } from '../../utils/projectBatchOps';
import { shouldSuspendBackingTrackForTakeTempo } from '../BackingTrackEngine';
import { buildConductorRoleTimeline } from '../../utils/conductorRoleTimelineBuilder';
import { sliceContinuousTake } from '../../utils/continuousTakeSlicer';
import {
  applyCloudMasterSnapshotToProject,
  extractMasterMetadataFromPresetDoc,
} from '../../utils/cloudMasterSyncHelpers';
import {
  applySequenciadorBpmBackToProject,
  injectToadaPackIntoSequenciadorPreset,
} from '../../utils/sequenciadorPresetBuilder';
import { isEmptySequenciadorPreset } from '../../utils/sequenciadorPresetStateDetector';
import { isProjectDrivenBySequenciador } from '../../utils/sequenciadorMasterLock';
import {
  resolveConductorSlotTargetBpm,
  resolvePatternSectionTargetBpm,
} from '../../utils/slotEffectiveBpmResolver';
import {
  ToadaTimelineClock,
  buildClockSlotSegments,
  computeSlotsMeasureLayout,
} from '../../components/conductor/toadaTimingScheduler';
import { renderFullSongPcm } from '../fullSongPcmRenderer';
import { computeStudentWsolaRatios } from '../wsolaTimeStretcher';
import { resetLivret1MelodicData } from '../livretResetHelper';
import { MetronomeEngine } from '../MetronomeEngine';
import { ContinuousTakeSession } from '../continuousTakeRecorder';
import type { VocalRecorderEngine } from '../VocalRecorderEngine';
import { buildCabineTimelineMeasures } from '../../components/livret-prise/cabineTimelineDrawer';
import { encodeSequenciadorPresetData } from '../../utils/lzStringCodec';
import { LOT8E_TEST_SR, buildRecordedPattern, makeHarmonicVoice } from './lot8eTestFixtures';
import {
  buildEmptySequenciadorFixtures,
  buildOpanije58In110Project,
  buildOpanije58Pack,
  createMetronomeClickHarness,
  withMockBrowserAudioWindow,
} from './lot9aTestFixtures';

test('Test 1 — Cabine 58 BPM dans projet 110 BPM, garde-fou Baque > 30 % & Prise continue', () => {
  const { proj } = buildOpanije58In110Project();

  const singleBlock = batchUpdateProjectBpm(proj, 'active', [], 58, { preserveProjectMasterBpm: true });
  assert.equal(singleBlock.bpm, 110);
  assert.equal(singleBlock.patterns[0].bpm, 58);
  assert.equal(singleBlock.patterns[0].recordedBpm, 58);

  const wholeSong = batchUpdateProjectBpm(proj, 'all', [], 58, { preserveProjectMasterBpm: true });
  assert.equal(wholeSong.bpm, 110);
  assert.equal(wholeSong.patterns[0].bpm, 58);
  assert.equal(wholeSong.patterns[1].bpm, 58);

  const postCloud = applyCloudMasterSnapshotToProject(wholeSong, {
    officialBpm: 110,
    isEmptyShell: false,
    lienSequenceurId: 'preset-opanije',
    source: 'preset',
  });
  assert.equal(postCloud.updatedProject.patterns[0].recordedBpm, 58);
  assert.equal(postCloud.updatedProject.patterns[0].bpm, 58);

  const postSeq = applySequenciadorBpmBackToProject(wholeSong, 110, 'preset-opanije');
  assert.equal(postSeq.patterns[0].recordedBpm, 58);
  assert.equal(postSeq.patterns[0].bpm, 58);

  assert.equal(shouldSuspendBackingTrackForTakeTempo(55, 110), true);
  assert.equal(shouldSuspendBackingTrackForTakeTempo(58, 110), true);
  assert.equal(shouldSuspendBackingTrackForTakeTempo(88, 92), false);

  const timeline58 = buildConductorRoleTimeline(proj, 'puxador', 0, 2, 58);
  assert.ok(Math.abs(timeline58[0].metricT1Sec - 8 * (60 / 58)) < 1e-4);
  const fullTake58 = makeHarmonicVoice(14, 220, 0.25);
  const sliced = sliceContinuousTake(proj, 'puxador', fullTake58, LOT8E_TEST_SR, 0, 58);
  assert.equal(sliced.processedCount, 1);
  assert.equal(sliced.updatedPatterns[0].recordedBpm, 58);
  assert.equal(sliced.updatedPatterns[0].bpm, 58);
});

test('Test 2 — Conducteur, Livret 4 & Livret 5 : 58 BPM sur Opanijé vs WSOLA 88 -> 92 sur De Norte a Sul', () => {
  const { proj: projOpanije, pat58 } = buildOpanije58In110Project();
  const pat88 = buildRecordedPattern({
    id: 'pat-88',
    name: 'De Norte a Sul',
    role: 'puxador',
    bpm: 88,
    hasAnacrusis: false,
    measuresCount: 1,
    f0Hz: 220,
    frameAT1: 0.15,
    frameATrimStart: 0.15,
    frameATrimEnd: 2.877,
  });

  assert.equal(resolvePatternSectionTargetBpm(pat58, 110), 58);
  assert.ok(Math.abs(resolvePatternSectionTargetBpm(pat58, 110, 77) - 40.6) < 0.1);
  assert.equal(resolvePatternSectionTargetBpm(pat88, 92), 92);
  assert.equal(resolveConductorSlotTargetBpm(projOpanije.slots[0], projOpanije.patterns, 110), 58);

  const clock = new ToadaTimelineClock();
  const layouts = computeSlotsMeasureLayout(projOpanije.slots, projOpanije.patterns);
  clock.init(10, 110, 4, 1, { projectBpm: 110, slotSegments: buildClockSlotSegments(projOpanije, layouts, 110) });
  assert.ok(Math.abs(clock.getTimeAtMeasure(2) - (10 + 4 * (60 / 58))) < 1e-4);

  const rendered58 = renderFullSongPcm(projOpanije);
  assert.equal(rendered58.slotPlacements[0].usedWsola, false);
  assert.equal(rendered58.slotPlacements[0].targetBpm, 58);

  const projDeNorte = createDefaultToadaProject();
  projDeNorte.bpm = 92;
  projDeNorte.patterns = [pat88];
  projDeNorte.slots = [{ slotId: 'slot-1', puxadorPatternId: pat88.id, coroPatternId: null }];
  const rendered92 = renderFullSongPcm(projDeNorte);
  assert.equal(rendered92.slotPlacements[0].usedWsola, true);
  assert.equal(rendered92.slotPlacements[0].targetBpm, 92);

  const stu58 = resolvePatternSectionTargetBpm(pat58, 110);
  assert.equal(computeStudentWsolaRatios(58, stu58, 0.75).effectiveSpeedRatio, 0.75);
  assert.equal(computeStudentWsolaRatios(58, stu58, 0.88).effectiveSpeedRatio, 0.88);
  assert.equal(computeStudentWsolaRatios(58, stu58, 1.0).effectiveSpeedRatio, 1.0);

  const packWith110 = { ...pat58.pack!, metadata: { ...pat58.pack!.metadata, bpm: 110 } };
  const resetRes = resetLivret1MelodicData({
    rawAudio: pat58.rawAudioSamples!,
    sampleRate: LOT8E_TEST_SR,
    totalDurationSec: pat58.rawAudioSamples!.length / LOT8E_TEST_SR,
    activePattern: pat58,
    initialPack: packWith110,
    projectBpm: 110,
    beatsPerMeasure: 4,
    measuresCount: 1,
    hasAnacrusis: false,
    t1OffsetSec: 0.15,
    smoothingLevel: 0,
    tonic: 'A',
    scaleType: 'natural_minor',
  });
  assert.equal(resetRes.pack?.metadata.bpm, 58);
});

test('Test 3 — Protection du placement vocal Sequenciador (> 30 % incompatible, personnalisé, compatible)', () => {
  const toadaPack58 = buildOpanije58Pack();
  const arranged110 = {
    bpm: 110,
    totalMeasures: 8,
    measureBpms: Array(8).fill(110),
    tracks: [{ instrumentIdx: 0, patterns: [{ activeSteps: ['x', 0], measureAssignments: Array(8).fill(true) }] }],
  };

  const injectedNoMatch = injectToadaPackIntoSequenciadorPreset(arranged110, toadaPack58, 110, 'preset-110');
  const puxNoMatch = injectedNoMatch.tracks.find((t: any) => t.instrumentIdx === 10);
  const coroNoMatch = injectedNoMatch.tracks.find((t: any) => t.instrumentIdx === 11);
  assert.equal(puxNoMatch.patterns[0].measureAssignments.some(Boolean), false);
  assert.equal(coroNoMatch.patterns[0].measureAssignments.some(Boolean), false);
  assert.equal(injectedNoMatch.toadaConductorSlots.length, 2);

  const mixed110And58 = {
    ...arranged110,
    measureBpms: [110, 110, 110, 110, 58, 58, 58, 58],
  };
  const injectedMixed = injectToadaPackIntoSequenciadorPreset(mixed110And58, toadaPack58, 110, 'preset-mix');
  const puxMixed = injectedMixed.tracks.find((t: any) => t.instrumentIdx === 10).patterns[0].measureAssignments;
  const coroMixed = injectedMixed.tracks.find((t: any) => t.instrumentIdx === 11).patterns[0].measureAssignments;
  assert.deepEqual(puxMixed, [false, false, false, false, true, true, false, false]);
  assert.deepEqual(coroMixed, [false, false, false, false, false, false, true, true]);

  const customPlaced = {
    ...arranged110,
    tracks: [
      ...arranged110.tracks,
      { instrumentIdx: 10, patterns: [{ cantadorPatternId: 'p1', name: 'Appel 58', measureAssignments: [false, false, false, false, false, false, true, true] }] },
      { instrumentIdx: 11, patterns: [{ cantadorPatternId: 'c1', name: 'Coro 58', measureAssignments: [false, false, false, false, true, true, false, false] }] },
    ],
  };
  const injectedCustom = injectToadaPackIntoSequenciadorPreset(customPlaced, toadaPack58, 110, 'preset-custom');
  assert.deepEqual(
    injectedCustom.tracks.find((t: any) => t.instrumentIdx === 10).patterns[0].measureAssignments,
    [false, false, false, false, false, false, true, true]
  );

  const deNortePack = {
    ...toadaPack58,
    patterns: toadaPack58.patterns.map((p) => ({ ...p, recordedBpm: 88, baseBpm: 88, bpm: 88 })),
  };
  const arranged92 = { ...arranged110, bpm: 92, measureBpms: Array(8).fill(92) };
  const injected92 = injectToadaPackIntoSequenciadorPreset(arranged92, deNortePack, 92, 'preset-92');
  assert.deepEqual(
    injected92.tracks.find((t: any) => t.instrumentIdx === 10).patterns[0].measureAssignments.slice(0, 4),
    [true, true, false, false]
  );
});

test('Test 4 — Détection coquilles vides Sequenciador (83 BPM) vs Vou pra Bahia (100 BPM)', () => {
  const { emptyRoda83, emptyTemplateBatuque83 } = buildEmptySequenciadorFixtures();

  assert.equal(isEmptySequenciadorPreset({ bpm: 83 }, emptyRoda83), true);
  assert.equal(isEmptySequenciadorPreset({ bpm: 83 }, emptyTemplateBatuque83), true);
  assert.equal(isEmptySequenciadorPreset({ toadaPackId: 'pack-1' }, emptyRoda83), false);
  assert.equal(
    isEmptySequenciadorPreset({}, { ...emptyRoda83, tracks: [{ instrumentIdx: 0, patterns: [{ activeSteps: ['x', 0] }] }] }),
    false
  );
  assert.equal(
    isEmptySequenciadorPreset({}, { ...emptyRoda83, tracks: [{ instrumentIdx: 10, patterns: [{ vocalAudioUrl: 'https://x/a.wav' }] }] }),
    false
  );
  assert.equal(isEmptySequenciadorPreset({}, { ...emptyRoda83, songSections: [{ name: 'Intro' }] }), false);
  assert.equal(isEmptySequenciadorPreset({}, { ...emptyRoda83, measureSignals: ['call', null] }), false);
  assert.equal(isEmptySequenciadorPreset({}, { ...emptyRoda83, measureBpms: [83, 83, 100, 100] }), false);

  const shellSnap = extractMasterMetadataFromPresetDoc('preset-vide-83', {
    bpm: 83,
    data: encodeSequenciadorPresetData(emptyTemplateBatuque83),
  });
  assert.ok(shellSnap);
  assert.equal(shellSnap.isEmptyShell, true);
  assert.equal(shellSnap.officialBpm, undefined);

  const vouPraBahia = createDefaultToadaProject();
  vouPraBahia.title = 'Vou pra Bahia';
  vouPraBahia.bpm = 100;
  vouPraBahia.toadaMeta = { id: 'doc-bahia', titre: 'Vou pra Bahia', bpmDefaut: 100, lienSequenceurId: 'preset-vide-83' };
  const reconciled = applyCloudMasterSnapshotToProject(vouPraBahia, shellSnap);
  assert.equal(reconciled.updatedProject.bpm, 100);
  assert.equal(reconciled.updatedProject.toadaMeta?.bpmDefaut, 100);
  assert.equal(reconciled.updatedProject.toadaMeta?.sequenciadorPresetIsEmptyShell, true);
  assert.equal(isProjectDrivenBySequenciador(reconciled.updatedProject), false);

  const bahiaPack = {
    id: 'toada-bahia',
    title: 'Vou pra Bahia',
    timeSignature: '4/4',
    patterns: [{ id: 'p-bahia', name: 'Refrão', role: 'puxador', measuresCount: 2, recordedBpm: 100, mainSteps: [] }],
    slots: [{ slotId: 's1', puxadorPatternId: 'p-bahia', coroPatternId: null, advanceMeasures: 2 }],
  };
  const injectedBahia = injectToadaPackIntoSequenciadorPreset(
    emptyTemplateBatuque83,
    bahiaPack,
    100,
    'preset-vide-83',
    { isEmptyShell: true }
  );
  assert.equal(injectedBahia.bpm, 100);
  assert.equal(injectedBahia.metadata.officialBpm, 100);
  assert.deepEqual(injectedBahia.measureBpms, Array(8).fill(100));
});

test('Test 5 — Lot 9a-bis : Métronome Cabine 100 % régulier (1 seul clic sur •3 et •4, zéro double-clic)', async () => {
  const harness = createMetronomeClickHarness();
  await withMockBrowserAudioWindow(harness.AudioContextClass, async () => {
    const engine = new MetronomeEngine();
    await engine.startCycle(
      {
        bpm: 60, timeSignature: '4/4', measuresCount: 1, referencePitch: 'C4',
        listeningMode: 'headphones', preRollMeasures: 1, hasAnacrusis: false,
      },
      undefined,
      1.0
    );
    engine.stop();

    const blockClicks = harness.getClickOscillators();
    assert.equal(blockClicks.length, 9);
    for (let b = 0; b < 9; b++) {
      assert.ok(Math.abs(blockClicks[b].startTime - (1.0 + b)) < 1e-6);
      assert.equal(blockClicks[b].startFreqHz, b % 4 === 0 ? 1000 : 700);
    }
    assert.ok(Math.abs(blockClicks[2].peakGain - blockClicks[1].peakGain) < 1e-6);
    assert.ok(Math.abs(blockClicks[3].peakGain - blockClicks[1].peakGain) < 1e-6);

    const { proj, pat58 } = buildOpanije58In110Project();
    const mockRecorder = {
      prepare: async () => 48000,
      start: () => {},
      stop: () => new Float32Array(0),
    } as unknown as VocalRecorderEngine;
    const session = new ContinuousTakeSession();
    await session.start({
      project: proj, targetRole: 'puxador', engine, recorder: mockRecorder,
      listeningMode: 'headphones', selectedDeviceId: 'default', selectedOutputDeviceId: 'default',
      takeBpm: 60, counterRoleCueEnabled: false, onPrompterUpdate: () => {}, onComplete: () => {},
    });
    session.stop(undefined, engine);

    const contClicks = harness.getClickOscillators().slice(9);
    assert.equal(contClicks.length, 13);
    for (let b = 0; b < 13; b++) {
      assert.ok(Math.abs(contClicks[b].startTime - (0.7 + b)) < 1e-6);
      assert.equal(contClicks[b].startFreqHz, b % 4 === 0 ? 1000 : 700);
    }
    assert.ok(Math.abs(contClicks[6].peakGain - contClicks[5].peakGain) < 1e-6);
    assert.ok(Math.abs(contClicks[7].peakGain - contClicks[5].peakGain) < 1e-6);

    const ribbonBlock = buildCabineTimelineMeasures({
      takeMode: 'pattern', project: proj, activePattern: pat58, cuePattern: null, beatsPerMeasure: 4,
    });
    assert.deepEqual(ribbonBlock.measures[0].callInBeatsInMeasure, [3, 4]);
    const ribbonCont = buildCabineTimelineMeasures({
      takeMode: 'puxador', project: proj, activePattern: pat58, cuePattern: null, beatsPerMeasure: 4,
    });
    assert.deepEqual(ribbonCont.measures[1].callInBeatsInMeasure, [3, 4]);
  });
});
