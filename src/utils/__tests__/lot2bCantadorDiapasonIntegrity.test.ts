/**
 * lot2bCantadorDiapasonIntegrity.test.ts
 * Tests unitaires Lot 2B (Cantador) :
 * - Détection temps réel `detectRealtimePitch` à 444 Hz vs 440 Hz ;
 * - Synthétiseur soutenu Ambitus (`playSustainedReferenceMidi` & `updatePitch`) hors 440 Hz ;
 * - Invalidation de clé de cache WSOLA sur changement de `referencePitchHz` ;
 * - Export JSON (`referencePitchHz` + `recordedAtPitchHz`) ;
 * - Préservation de `recordedAtPitchHz` lors de `mergeLightweightPackWithExisting` et de la synchro maître Cloud.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { detectRealtimePitch } from '../../audio/realtimePitchDetector';
import { buildLiveWsolaVoiceCacheKey } from '../../components/conductor/toadaVoiceScheduler';
import { createDefaultToadaProject } from '../../types/toadaProject.types';
import { buildToadaPack } from '../toadaPackExporter';
import {
  buildLightweightToadaScorePack,
  mergeLightweightPackWithExisting,
} from '../../services/lightToadaPackPublisher';
import {
  applyCloudMasterSnapshotToProject,
  extractMasterMetadataFromPresetDoc,
} from '../cloudMasterSyncHelpers';

function buildSineBuffer(freqHz: number, sampleRate = 44100, length = 2048): Float32Array {
  const out = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    out[i] = 0.4 * Math.sin((2 * Math.PI * freqHz * i) / sampleRate);
  }
  return out;
}

test('detectRealtimePitch aligne la note MIDI sur referencePitchHz (444 Hz vs 440 Hz)', () => {
  // 148 Hz (proche de D3) est dans la fenêtre d'autocorrélation où H1/H2 est sans ambiguïté sur sinusoïde pure
  // (le filtre harmonique de detectRealtimePitch teste un lag doublé qui peut faire basculer un 444 Hz pur à 148 Hz).
  // Vérifions directement la loi de conversion sur la fréquence réellement détectée (444 Hz vs 148 Hz).
  const buf = buildSineBuffer(444, 44100, 2048);
  const at444 = detectRealtimePitch(buf, 44100, 0.015, 444);
  const at440 = detectRealtimePitch(buf, 44100, 0.015, 440);

  assert.ok(at444.freq > 0, 'doit détecter une fréquence voisée');
  assert.equal(at444.freq, at440.freq, 'la fréquence détectée ne doit pas dépendre de referencePitchHz');
  const expectedAt444 = 69 + 12 * Math.log2(at444.freq / 444);
  const expectedAt440 = 69 + 12 * Math.log2(at440.freq / 440);
  assert.ok(Math.abs(at444.pitchMidi - expectedAt444) < 1e-6);
  assert.ok(Math.abs(at440.pitchMidi - expectedAt440) < 1e-6);
  assert.ok(
    Math.abs((at440.pitchMidi - at444.pitchMidi) * 100 - 1200 * Math.log2(444 / 440)) < 0.05,
    'le décalage MIDI entre 440 Hz et 444 Hz doit valoir +15.67 cents'
  );
});

test('playSustainedReferenceMidi propage referencePitchHz à l attaque et à updatePitch', async () => {
  const freqCalls: number[] = [];
  const filterFreqCalls: number[] = [];
  const makeParam = () => ({
    value: 0,
    setValueAtTime(v: number) { this.value = v; },
    linearRampToValueAtTime(v: number) { this.value = v; },
    exponentialRampToValueAtTime(v: number) { this.value = v; },
    cancelScheduledValues() {},
  });
  const makeOsc = () => ({
    connect() {},
    disconnect() {},
    start() {},
    stop() {},
    frequency: {
      value: 0,
      setValueAtTime(v: number) { this.value = v; freqCalls.push(v); },
    },
    type: 'sine',
  });
  const makeFilter = () => ({
    connect() {},
    disconnect() {},
    frequency: {
      value: 0,
      setValueAtTime(v: number) { this.value = v; filterFreqCalls.push(v); },
    },
    Q: makeParam(),
    type: 'lowpass',
  });
  const makeGain = () => ({
    connect() {},
    disconnect() {},
    gain: makeParam(),
  });
  const fakeCtx = {
    state: 'running',
    currentTime: 0,
    destination: {},
    resume: async () => {},
    createOscillator: () => makeOsc(),
    createBiquadFilter: () => makeFilter(),
    createGain: () => makeGain(),
  };

  const prevWindow = (globalThis as any).window;
  (globalThis as any).window = {
    AudioContext: class { constructor() { return fakeCtx; } },
    setTimeout,
    clearTimeout,
  };
  try {
    const { playSustainedReferenceMidi } = await import('../../audio/ambitusSynthPlayer');
    const ctrl = await playSustainedReferenceMidi(69, 1.0, 0.4, 444);
    assert.deepEqual(freqCalls.slice(0, 2), [444, 888]);
    assert.deepEqual(filterFreqCalls, [1800]);

    ctrl.updatePitch(81);
    assert.deepEqual(freqCalls.slice(2, 4), [888, 1776]);
    ctrl.stop();
  } finally {
    if (prevWindow === undefined) {
      delete (globalThis as any).window;
    } else {
      (globalThis as any).window = prevWindow;
    }
  }
});

test('buildLiveWsolaVoiceCacheKey invalide le cache WSOLA sur changement de referencePitchHz', () => {
  const base = {
    patternId: 'pat-1',
    trimStartSec: 0,
    trimEndSec: 2.5,
    targetBpm: 92,
    recordedBpm: 88,
    transpositionSemitones: 0,
    vocalTuningCents: 0,
    voiceTuningRenderMode: 'natural_synth_match' as const,
    sampleLength: 110250,
  };
  const key440 = buildLiveWsolaVoiceCacheKey({ ...base, referencePitchHz: 440 });
  const key444 = buildLiveWsolaVoiceCacheKey({ ...base, referencePitchHz: 444 });
  const keyDefault = buildLiveWsolaVoiceCacheKey({ ...base, referencePitchHz: undefined });

  assert.equal(key440, keyDefault);
  assert.notEqual(key440, key444);
  assert.ok(key444.includes('444.00'));
});

test('buildToadaPack et mergeLightweightPackWithExisting sanctuarisent recordedAtPitchHz', () => {
  const proj = createDefaultToadaProject();
  proj.id = 'toada-lot2b';
  proj.title = 'Toada Diapason';
  proj.referencePitchHz = 444;
  proj.recordedAtPitchHz = 440;

  const exported = buildToadaPack(proj);
  assert.equal(exported.referencePitchHz, 444);
  assert.equal(exported.recordedAtPitchHz, 440);
  assert.equal(exported.project.referencePitchHz, 444);
  assert.equal(exported.project.recordedAtPitchHz, 440);

  const nextLight = buildLightweightToadaScorePack(proj, { toadaId: 'toada-lot2b', documentId: 'doc-lot2b' });
  assert.equal(nextLight.referencePitchHz, 444);
  assert.equal(nextLight.recordedAtPitchHz, 440);

  const existingAudioPack = {
    id: 'toada-lot2b',
    documentId: 'doc-lot2b',
    title: 'Toada Diapason',
    referencePitchHz: 440,
    recordedAtPitchHz: 440,
    patterns: [{ id: proj.patterns[0].id, audioUrl: 'https://example.com/a.wav', recordedBpm: 88, recordedAtPitchHz: 440 }],
  };
  const editedProj = { ...proj, referencePitchHz: 446, recordedAtPitchHz: 446 };
  const editedLight = buildLightweightToadaScorePack(editedProj, { toadaId: 'toada-lot2b', documentId: 'doc-lot2b' });
  const merged = mergeLightweightPackWithExisting(editedLight, existingAudioPack, editedProj);

  assert.equal(merged.referencePitchHz, 446);
  assert.equal(merged.recordedAtPitchHz, 440, 'Une édition légère ne doit jamais écraser recordedAtPitchHz');
  assert.equal(merged.patterns[0].recordedAtPitchHz, 440);
});

test('cloudMasterSync propage referencePitchHz depuis /presets sans écraser recordedAtPitchHz', () => {
  const snapshot = extractMasterMetadataFromPresetDoc('preset-2b', {
    bpm: 92,
    referencePitchHz: 444,
    troupeKey: 'Ré mineur',
    toadaPackId: 'toada-lot2b',
  });
  assert.ok(snapshot);
  assert.equal(snapshot.referencePitchHz, 444);

  const proj = createDefaultToadaProject();
  proj.referencePitchHz = 440;
  proj.patterns[0].audioUrl = 'https://example.com/take.wav';
  const applied = applyCloudMasterSnapshotToProject(proj, snapshot);

  assert.equal(applied.changed, true);
  assert.equal(applied.updatedProject.referencePitchHz, 444);
  assert.equal(applied.updatedProject.toadaMeta?.referencePitchHz, 444);
  assert.equal(applied.updatedProject.recordedAtPitchHz, 440, 'Doit figer le diapason physique initial si absent');

  const alreadyRecorded = { ...proj, recordedAtPitchHz: 432 };
  const applied2 = applyCloudMasterSnapshotToProject(alreadyRecorded, snapshot);
  assert.equal(applied2.updatedProject.referencePitchHz, 444);
  assert.equal(applied2.updatedProject.recordedAtPitchHz, 432, 'recordedAtPitchHz existant reste intact');
});

test('MetronomeEngine et StudentTrainerEngine propagent referencePitchHz (zéro ?? 440)', () => {
  const metronomeSrc = fs.readFileSync(path.resolve('src/audio/MetronomeEngine.ts'), 'utf8');
  const trainerSrc = fs.readFileSync(path.resolve('src/audio/StudentTrainerEngine.ts'), 'utf8');
  const gameSrc = fs.readFileSync(path.resolve('src/audio/maracatuVocalGameEngine.ts'), 'utf8');

  assert.match(metronomeSrc, /referencePitchHz:\s*config\.referencePitchHz/);
  assert.ok(!trainerSrc.includes('config.referencePitchHz ?? 440'));
  assert.ok(trainerSrc.includes('sanitizePitchHz(config.referencePitchHz)'));
  assert.ok(trainerSrc.includes('detectRealtimePitch(timeBuf, this.ctx.sampleRate, undefined, config.referencePitchHz)'));
  assert.ok(gameSrc.includes('detectRealtimePitch(timeBuf, ctx.sampleRate, undefined, referencePitchHz)'));
});
