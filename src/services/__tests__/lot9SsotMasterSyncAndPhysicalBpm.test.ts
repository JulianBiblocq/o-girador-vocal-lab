/**
 * lot9SsotMasterSyncAndPhysicalBpm.test.ts
 * Suite de tests unitaires Lot 2 (Piste 3 / Option C1) :
 * 1) Séparation project.bpm = 92 vs recordedBpm = 88 (batchUpdateProjectBpm, applySequenciadorBpmBackToProject, Punch-in),
 * 2) Ratio Livret 5 Élève (WSOLA 92/88 = 100%, durée mesure 240/92 s, mise à l'échelle 88/92 de MelodicHighwayCanvas),
 * 3) Anti-écrasement lightToadaPackPublisher + garde-fou toada-default + réconciliation preset LZString/racine,
 * 4) Préservation de recordedBpm = 88 dans toadaSyncService lors d'un sync Cloud à 95 BPM.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createDefaultToadaProject, createDefaultVocalPattern } from '../../types/toadaProject.types';
import { resolvePatternRecordedBpm } from '../../utils/patternAudioGeometry';
import { batchUpdateProjectBpm } from '../../utils/projectBatchOps';
import { applySequenciadorBpmBackToProject } from '../../utils/sequenciadorPresetBuilder';
import { encodeSequenciadorPresetData } from '../../utils/lzStringCodec';
import { prepareExistingTakeForPunchIn } from '../../audio/punchInMerger';
import { computeStudentWsolaRatios, stretchPcmWsola } from '../../audio/wsolaTimeStretcher';
import { scaleMestrePitchCurveForPlayback } from '../../utils/studentHighwayTiming';
import {
  applyCloudMasterSnapshotToProject,
  doesToadaPackMatchProject,
  extractMasterMetadataFromPresetDoc,
} from '../../utils/cloudMasterSyncHelpers';
import {
  buildLightweightToadaScorePack,
  mergeLightweightPackWithExisting,
} from '../lightToadaPackPublisher';
import { mergeSyncedToadaDocIntoProject } from '../../utils/toadaSyncService';
import { normalizeToadaDoc } from '../../utils/toadaDocNormalizer';
import { LOT8E_TEST_SR, buildRecordedPattern, makeHarmonicVoice } from '../../audio/__tests__/lot8eTestFixtures';

test('Test 1 — Séparation project.bpm = 92 vs recordedBpm = 88 (batchOps, Sequenciador, Punch-in)', () => {
  const pat88 = buildRecordedPattern({
    id: 'pat-88',
    name: 'Estrela',
    role: 'puxador',
    bpm: 88,
    hasAnacrusis: false,
    measuresCount: 1,
    f0Hz: 220,
    frameAT1: 0.5,
    frameATrimStart: 0.5,
    frameATrimEnd: 3.227,
  });
  const proj = createDefaultToadaProject();
  proj.bpm = 88;
  proj.toadaMeta = { id: 'doc-88', bpmDefaut: 88 };
  proj.patterns = [pat88, createDefaultVocalPattern('coro', 'Coro vide', 1, 88, 'A3')];

  const batched = batchUpdateProjectBpm(proj, 'all', [], 92);
  assert.equal(batched.bpm, 92);
  assert.equal(batched.toadaMeta?.bpmDefaut, 92);
  assert.equal(batched.patterns[0].bpm, 92);
  assert.equal(batched.patterns[0].recordedBpm, 88);
  assert.equal(batched.patterns[0].pack?.metadata.bpm, 88);
  assert.equal(resolvePatternRecordedBpm(batched.patterns[0], batched.bpm), 88);
  assert.equal(batched.patterns[1].bpm, 92);

  const synced = applySequenciadorBpmBackToProject(proj, 92, 'preset-123');
  assert.equal(synced.bpm, 92);
  assert.equal(synced.toadaMeta?.bpmDefaut, 92);
  assert.equal(synced.toadaMeta?.lienSequenceurId, 'preset-123');
  assert.equal(synced.patterns[0].recordedBpm, 88);
  assert.equal(synced.patterns[0].pack?.metadata.bpm, 88);
  assert.equal(resolvePatternRecordedBpm(synced.patterns[0], synced.bpm), 88);

  const rec88 = pat88.recordingResult!.pcm;
  const punchPrepared = prepareExistingTakeForPunchIn(rec88, LOT8E_TEST_SR, 88, 92, 0.5);
  assert.equal(punchPrepared.wasStretched, true);
  assert.ok(Math.abs(punchPrepared.t1OffsetSec - 0.5 * (88 / 92)) < 1e-4);
  const expectedLen = Math.round(rec88.length * (88 / 92));
  assert.ok(Math.abs(punchPrepared.pcm.length - expectedLen) <= 2);
});

test('Test 2 — Ratio Livret 5 Élève : WSOLA 92/88 (mesure = 240/92 s) & mise à l’échelle 88/92 MelodicHighwayCanvas', () => {
  const { effectiveSpeedRatio, timeScaleRatio } = computeStudentWsolaRatios(88, 92, 1.0);
  assert.ok(Math.abs(effectiveSpeedRatio - 92 / 88) < 1e-6);
  assert.ok(Math.abs(timeScaleRatio - 88 / 92) < 1e-6);

  const oneMeasure88Samples = Math.round((240 / 88) * LOT8E_TEST_SR);
  const voice88 = makeHarmonicVoice(240 / 88, 220, 0.25).subarray(0, oneMeasure88Samples);
  const stretchedTo92 = stretchPcmWsola(voice88, LOT8E_TEST_SR, timeScaleRatio, 0);
  const stretchedDurSec = stretchedTo92.length / LOT8E_TEST_SR;
  assert.ok(Math.abs(stretchedDurSec - 240 / 92) < 0.002);

  const ratio75 = computeStudentWsolaRatios(88, 92, 0.75);
  assert.ok(Math.abs(ratio75.effectiveSpeedRatio - (92 / 88) * 0.75) < 1e-6);

  const curve = [
    { timeSec: 0, midiFloat: 57, confidence: 0.9 },
    { timeSec: 240 / 88, midiFloat: 60, confidence: 0.95 },
  ];
  const scaled = scaleMestrePitchCurveForPlayback(curve, 88, 92, 0);
  assert.equal(scaled[0].timeSec, 0);
  assert.ok(Math.abs(scaled[1].timeSec - 240 / 92) < 1e-6);

  const curveNoAnac = [
    { timeSec: 0.15, midiFloat: 57, confidence: 0.9 },
    { timeSec: 0.15 + 240 / 88, midiFloat: 60, confidence: 0.95 },
  ];
  const scaledNoAnac = scaleMestrePitchCurveForPlayback(curveNoAnac, 88, 92, 0.15);
  assert.ok(Math.abs(scaledNoAnac[0].timeSec) < 1e-9);
  assert.ok(Math.abs(scaledNoAnac[1].timeSec - 240 / 92) < 1e-6);
});

test('Test 3 — Anti-écrasement lightToadaPackPublisher, garde-fou toada-default & réconciliation Cloud', () => {
  const proj = createDefaultToadaProject();
  proj.id = 'toada-doc-estrela';
  proj.title = 'Estrela Guia';
  proj.bpm = 92;
  proj.sungScaleRoot = 'A';
  proj.sungScaleMode = 'natural_minor';
  proj.transpositionSemitones = 0;
  proj.toadaMeta = {
    id: 'doc-estrela',
    titre: 'Estrela Guia',
    lienSequenceurId: 'preset-seq-1',
    bpmDefaut: 92,
    tonaliteDefaut: 'La mineur',
  };
  proj.patterns[0] = {
    ...proj.patterns[0],
    id: 'pat-1',
    name: 'Estrela 1',
    bpm: 92,
    recordedBpm: 88,
    hasTailBeat: true,
  };
  proj.slots = [{ slotId: 'slot-1', puxadorPatternId: 'pat-1', coroPatternId: null }];

  const lightPack = buildLightweightToadaScorePack(proj, {
    toadaId: 'toada-doc-estrela',
    documentId: 'doc-estrela',
    groupId: 'samambaia',
  });
  const existingPack = {
    id: 'toada-doc-estrela',
    documentId: 'doc-estrela',
    title: 'Estrela Guia',
    bpm: 94,
    troupeKey: 'Si mineur',
    troupeScaleRoot: 'B',
    transpositionSemitones: 2,
    patterns: [
      {
        id: 'pat-1',
        name: 'Estrela 1',
        role: 'puxador',
        audioUrl: 'https://storage.example.com/toada-doc-estrela_pat-1.wav',
        recordedBpm: 88,
        t1OffsetSec: 2.727273,
        trimStartSec: 1.363636,
        trimEndSec: 6.136364,
        hasTailBeat: true,
        packTranspositionSemitones: 2,
        sampleRate: 48000,
      },
    ],
  };

  const merged = mergeLightweightPackWithExisting(lightPack, existingPack, proj);
  assert.equal(merged.isLightScorePack, false);
  assert.equal(merged.bpm, 94);
  assert.equal(merged.troupeKey, 'Si mineur');
  assert.equal(merged.patterns[0].audioUrl, existingPack.patterns[0].audioUrl);
  assert.equal(merged.patterns[0].recordedBpm, 88);
  assert.equal(merged.patterns[0].t1OffsetSec, 2.727273);
  assert.equal(merged.patterns[0].trimStartSec, 1.363636);
  assert.equal(merged.patterns[0].trimEndSec, 6.136364);
  assert.equal(merged.patterns[0].hasTailBeat, true);

  assert.equal(
    doesToadaPackMatchProject(proj, 'toada-default', { documentId: 'autre-chant', title: 'Autre' }),
    false
  );
  assert.equal(
    doesToadaPackMatchProject(proj, 'toada-default', { documentId: 'doc-estrela', title: 'Estrela Guia' }),
    true
  );

  const compressedPreset = encodeSequenciadorPresetData({
    bpm: 96,
    metadata: { officialBpm: 96, troupeKey: 'Do mineur', transpositionSemitones: 3 },
  });
  const snap = extractMasterMetadataFromPresetDoc('preset-seq-1', { data: compressedPreset });
  assert.ok(snap);
  assert.equal(snap.officialBpm, 96);
  assert.equal(snap.troupeKey, 'Do mineur');
  assert.equal(snap.transpositionSemitones, 3);

  const reconciled = applyCloudMasterSnapshotToProject(proj, snap);
  assert.equal(reconciled.changed, true);
  assert.equal(reconciled.updatedProject.bpm, 96);
  assert.equal(reconciled.updatedProject.transpositionSemitones, 3);
  assert.equal(reconciled.updatedProject.troupeScaleRoot, 'C');
});

test('Test 4 — toadaSyncService : sync Cloud à 95 BPM préserve recordedBpm = 88 sans ré-extraire à 95', () => {
  const pat88 = buildRecordedPattern({
    id: 'pat-sync',
    name: 'Appel 1',
    role: 'puxador',
    bpm: 88,
    hasAnacrusis: false,
    measuresCount: 1,
    f0Hz: 220,
    frameAT1: 0.5,
    frameATrimStart: 0.5,
    frameATrimEnd: 3.227,
  });
  pat88.cardIndex = 0;
  pat88.assignedLyricsText = 'Salve o baque';

  const proj = createDefaultToadaProject();
  proj.id = 'toada-doc-sync';
  proj.title = 'Toada Sync';
  proj.bpm = 88;
  proj.patterns = [pat88];
  proj.slots = [{ slotId: 's1', puxadorPatternId: pat88.id, coroPatternId: null }];

  const doc = normalizeToadaDoc('doc-sync', {
    id: 'doc-sync',
    titre: 'Toada Sync',
    bpmDefaut: 95,
    signature: '4/4',
    grammarVersion: 2,
    rawTxtCode: '[P1][1]Salve o baque',
    parolesOriginales: '',
    lienSequenceurId: 'preset-sync-95',
  });

  const { updatedProject } = mergeSyncedToadaDocIntoProject(proj, doc);
  assert.equal(updatedProject.bpm, 95);
  assert.equal(updatedProject.toadaMeta?.bpmDefaut, 95);
  assert.equal(updatedProject.toadaMeta?.lienSequenceurId, 'preset-sync-95');
  assert.equal(updatedProject.patterns[0].bpm, 95);
  assert.equal(updatedProject.patterns[0].recordedBpm, 88);
  assert.equal(updatedProject.patterns[0].recordingResult?.recordedBpm, 88);
  assert.equal(updatedProject.patterns[0].pack?.metadata.bpm, 88);
  assert.equal(resolvePatternRecordedBpm(updatedProject.patterns[0], updatedProject.bpm), 88);
});
