/**
 * projectBackupRestorer.test.ts
 * Tests unitaires de restauration `.json` Cantador :
 * 1) Hydratation complète de `toada-JldyOUUlSWSN2Nth63wt` / `pat-mxelu56a-4ly5` & géométrie Repère B 0.0 ms,
 * 2) Assainissement sans crash d'un `audioBase64` tronqué/invalide + data-URI,
 * 3) Rétrocompatibilité `ToadaPackExport` v2 et rejet des JSON invalides,
 * 4) Non-écrasement des autres Toadas dans `toadaLibraryStorage` même si le cache localStorage est vide.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { decodeWavBase64Safe } from '../wavBase64Decoder';
import { restoreProjectFromBackupJson } from '../projectBackupRestorer';
import { getCanonicalCleanT1Sec, resolvePatternPlaybackBuffer } from '../patternAudioGeometry';
import { listSavedToadas, loadToadaFromLibrary, saveToadaToLibrary } from '../toadaLibraryStorage';
import {
  SAMPLE_SR,
  buildDeNorteASulBackupObject,
  buildSineWavBase64,
  buildV2ToadaPackFixture,
} from './projectBackupRestorerFixtures';
import { createMockLibraryEnv } from './projectBackupMockLibraryEnv';

test('Test 1 — Restauration complète De Norte a Sul (toadaMeta, slots, pat-mxelu56a-4ly5, BPM 92 & Repère B 0.0 ms)', () => {
  const outcome = restoreProjectFromBackupJson(JSON.stringify(buildDeNorteASulBackupObject()));
  assert.equal(outcome.ok, true);
  if (!outcome.ok) return;

  const { project } = outcome;
  assert.equal(project.id, 'toada-JldyOUUlSWSN2Nth63wt');
  assert.equal(project.title, 'De Norte a Sul');
  assert.equal(project.bpm, 92);
  assert.equal(project.timeSignature, '4/4');
  assert.equal(project.activePatternId, 'pat-mxelu56a-4ly5');
  assert.equal(project.sungScaleRoot, 'D');
  assert.equal(project.sungScaleMode, 'natural_minor');
  assert.equal(project.troupeScaleRoot, 'D');
  assert.equal(project.referencePitchHz, 440);
  assert.equal(project.toadaMeta?.nacao, 'Estrela Brilhante');
  assert.equal(project.slots.length, 2);
  assert.equal(outcome.restoredAudioCount, 1);
  assert.equal(outcome.sanitizedAudioCount, 0);
  assert.equal(outcome.missingAudioCount, 1);

  const pat = project.patterns.find((p) => p.id === 'pat-mxelu56a-4ly5')!;
  assert.ok(pat);
  assert.equal(pat.referencePitch, 'D3');
  assert.equal(pat.anacrusisSteps[0].syllable, 'Ne');
  assert.equal(pat.anacrusisSteps[0].velocity, 100);
  assert.equal(pat.anacrusisSteps[1].isUncertain, false);
  assert.equal(pat.anacrusisSteps[1].alternativeNote, undefined);
  assert.equal(pat.mainSteps[0].note, 'A3');
  assert.equal(pat.timeAnchors?.length, 2);
  assert.ok(pat.rawAudioSamples && pat.rawAudioSamples.length > 400000);
  assert.ok(pat.variants['spd100_pit+0']?.recordingResult?.pcm);

  const cleanBuf = resolvePatternPlaybackBuffer(pat, 92, { beatsPerMeasure: 4 });
  const rawBuf = resolvePatternPlaybackBuffer(pat, 92, { beatsPerMeasure: 4, forceRawRecordingFrame: true });
  assert.ok(cleanBuf && rawBuf);
  assert.equal(cleanBuf.coordSystem, 'clean_pack');
  assert.ok(Math.abs(cleanBuf.t1OffsetSec - getCanonicalCleanT1Sec(88, true, 4)) < 1e-6);
  assert.ok(Math.abs(cleanBuf.offsetFromT1Sec - (-1.19)) < 1e-3);
  assert.ok(Math.abs(cleanBuf.offsetFromT1Sec - rawBuf.offsetFromT1Sec) < 1e-6);
});

test('Test 2 — audioBase64 tronqué ou invalide nettoyé sans crash tout en préservant notes, syllabes, ancres & BPM', () => {
  const validB64 = buildSineWavBase64(0.5, SAMPLE_SR);
  const dataUriRes = decodeWavBase64Safe(`data:audio/wav;base64,${validB64}`);
  assert.ok(dataUriRes.decoded);
  assert.equal(dataUriRes.decoded.sampleRate, SAMPLE_SR);

  assert.equal(decodeWavBase64Safe('').reason, 'empty');
  assert.equal(decodeWavBase64Safe('not@@valid!!').reason, 'invalid_base64');
  assert.equal(decodeWavBase64Safe(btoa('NOT_A_RIFF_WAVE_PAYLOAD_0000000000000000000000')).reason, 'invalid_header');
  assert.equal(decodeWavBase64Safe(validB64.slice(0, 120)).reason, 'truncated_data');

  const outcome = restoreProjectFromBackupJson(JSON.stringify(buildDeNorteASulBackupObject(validB64.slice(0, 120))));
  assert.equal(outcome.ok, true);
  if (!outcome.ok) return;

  assert.equal(outcome.restoredAudioCount, 0);
  assert.equal(outcome.sanitizedAudioCount, 1);
  assert.equal(outcome.warnings[0]?.patternId, 'pat-mxelu56a-4ly5');
  assert.equal(outcome.warnings[0]?.reason, 'truncated_data');

  const pat = outcome.project.patterns[0];
  assert.equal(pat.rawAudioSamples, null);
  assert.equal(pat.recordingResult, null);
  assert.equal(pat.pack?.audio.audioBase64, '');
  assert.equal(outcome.project.bpm, 92);
  assert.equal(outcome.project.toadaMeta?.titre, 'De Norte a Sul');
  assert.equal(pat.mainSteps[0].syllable, 'an');
  assert.equal(pat.timeAnchors?.length, 2);
});

test('Test 3 — Rétrocompatibilité ToadaPackExport v2 et rejet propre des fichiers JSON invalides', () => {
  assert.deepEqual(restoreProjectFromBackupJson('{bad json'), { ok: false, errorCode: 'invalid_json' });
  assert.deepEqual(restoreProjectFromBackupJson('{"foo":"bar"}'), { ok: false, errorCode: 'invalid_backup_structure' });

  const outcome = restoreProjectFromBackupJson(JSON.stringify(buildV2ToadaPackFixture()));
  assert.equal(outcome.ok, true);
  if (!outcome.ok) return;
  assert.equal(outcome.project.id, 'toada-v2-test');
  assert.equal(outcome.project.bpm, 96);
  assert.equal(outcome.restoredAudioCount, 1);
  const buf = resolvePatternPlaybackBuffer(outcome.project.patterns[0], 96, { beatsPerMeasure: 4 });
  assert.ok(buf);
  assert.equal(buf.coordSystem, 'raw_recording');
  assert.ok(Math.abs(buf.t1OffsetSec - 0.25) < 1e-6);
});

test('Test 4 — Non-écrasement des autres Toadas dans toadaLibraryStorage lorsque le cache localStorage est vide', async () => {
  const g = globalThis as Record<string, unknown>;
  const prevLs = g.localStorage;
  const prevIdb = g.indexedDB;
  const records = new Map<string, Record<string, unknown>>([
    ['toada-autre-chanson', { id: 'toada-autre-chanson', title: 'Autre Toada', bpm: 104, timeSignature: '4/4', patterns: [], slots: [], activePatternId: '', updatedAt: 1000 }],
  ]);
  const { mockLocalStorage, mockIndexedDB } = createMockLibraryEnv(records);
  g.localStorage = mockLocalStorage;
  g.indexedDB = mockIndexedDB;
  try {
    const outcome = restoreProjectFromBackupJson(JSON.stringify(buildDeNorteASulBackupObject()));
    assert.equal(outcome.ok, true);
    if (!outcome.ok) return;

    await saveToadaToLibrary(outcome.project);
    const list = await listSavedToadas();
    assert.deepEqual(list.map((item) => item.id).sort(), ['toada-JldyOUUlSWSN2Nth63wt', 'toada-autre-chanson']);

    const untouched = await loadToadaFromLibrary('toada-autre-chanson');
    assert.equal(untouched?.title, 'Autre Toada');
    assert.equal(untouched?.bpm, 104);
  } finally {
    g.localStorage = prevLs;
    g.indexedDB = prevIdb;
  }
});
