/**
 * lot2DiapasonAndLifecycle.vitest.test.ts
 * Tests de contrat automatisés Lot 2 :
 * - Propagation `referencePitchHz` (442 Hz & 432 Hz) sur les 5 maillons (PreviewPlayer, Export WAV, LivretStructure/PayloadBuilder, Ambitus, Tessitura) ;
 * - Réhydratation symétrique Cloud `vocalProfile` sans écrasement local plus récent ;
 * - Lanceur SSO 5 applications, motif Cordel `damas`, garde `where('groupId')`, relance Worker DSP & nettoyage RAF.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createDefaultToadaProject } from '../toadaProjectDefaults';
import { scheduleFullSongOfflineOverlay } from '../fullSongWavExporter';
import { buildOrganizadorDocumentPayload } from '../organizadorDocumentPayloadBuilder';
import {
  AMBITUS_PROFILE_STORAGE_KEY,
  createVocalProfilePayload,
  getEffectiveVocalBounds,
  loadVocalProfile,
  rehydrateVocalProfileFromCloud,
} from '../ambitusStorage';
import { getTessituraBoundsHz, TESSITURA_PRESETS } from '../../types/tessitura.types';
import { cleanupLegacyDefaultPackIfUnreferenced } from '../../services/cloudToadaStorageCleaner';
import { dispatchVocalDspTask, terminateVocalDspWorker } from '../../workers/vocalDspWorkerClient';
import { finishingPolishTranslationsFr } from '../../i18n/finishingPolishTranslationsFr';
import { finishingPolishTranslationsBr } from '../../i18n/finishingPolishTranslationsBr';

const memStorage = new Map<string, string>();
if (typeof globalThis.localStorage === 'undefined') {
  (globalThis as any).localStorage = {
    getItem: (k: string) => memStorage.get(k) ?? null,
    setItem: (k: string, v: string) => { memStorage.set(k, v); },
    removeItem: (k: string) => { memStorage.delete(k); },
    clear: () => { memStorage.clear(); },
  };
}

describe('Lot 2 — Contrat Diapason 100 % (442 Hz / 432 Hz), Symétrie vocalProfile & Cycle de vie', () => {
  beforeEach(() => {
    memStorage.clear();
  });

  it('1. Propage referencePitchHz (442 Hz & 432 Hz) dans getEffectiveVocalBounds et getTessituraBoundsHz', () => {
    for (const pitchHz of [442, 432]) {
      const tessBounds = getTessituraBoundsHz(TESSITURA_PRESETS.medium, pitchHz);
      // A2 = MIDI 45 -> pitchHz / 4
      expect(tessBounds.minHz).toBeCloseTo(Math.round((pitchHz / 4) * 10) / 10, 2);

      const effPreset = getEffectiveVocalBounds(TESSITURA_PRESETS.medium, pitchHz);
      expect(effPreset.minHz).toBeCloseTo(pitchHz / 4, 4);

      createVocalProfilePayload(47, 70, 95, true); // minMidi = 45 (A2), maxMidi = 72
      const effSaved = getEffectiveVocalBounds(TESSITURA_PRESETS.libre, pitchHz);
      expect(effSaved.isFromAmbitusTest).toBe(true);
      expect(effSaved.minMidi).toBe(45);
      expect(effSaved.minHz).toBeCloseTo(pitchHz / 4, 4);
      memStorage.clear();
    }
  });

  it('2. Propage referencePitchHz, transpositionSemitones et vocalTuningCents dans scheduleFullSongOfflineOverlay', () => {
    for (const pitchHz of [442, 432]) {
      const proj = createDefaultToadaProject();
      proj.referencePitchHz = pitchHz;
      proj.transpositionSemitones = 2;
      proj.vocalTuningCents = 25;
      proj.voiceTuningRenderMode = 'natural_synth_match';
      proj.harmonyConfig = { enabled: true, profile: 'maracatu', volume: 0.7, muteBass: false };
      proj.globalHarmonyGrid = { measures: [{ measureIndex: 0, chordsByBeat: ['Am', 'Am', 'Am', 'Am'] }] };
      proj.patterns[0].hasAnacrusis = false;
      proj.patterns[0].mainSteps = [{ stepIndex: 0, active: true, note: 'A4', midiNumber: 69, syllable: 'Lá' } as any];

      const scheduleStepsFn = vi.fn(() => []);
      const harmonySchedule = vi.fn();

      scheduleFullSongOfflineOverlay(
        {} as AudioContext,
        {} as AudioNode,
        proj,
        { bpm: 96, beatsPerMeasure: 4, measureDurationSec: 2.5, leadInMeasures: 0 },
        { harmonyEngine: { schedule: harmonySchedule }, scheduleStepsFn }
      );

      expect(scheduleStepsFn).toHaveBeenCalledTimes(1);
      const stepArgs = scheduleStepsFn.mock.calls[0] as unknown as any[];
      expect(stepArgs[2][0].midiNumber).toBe(71); // 69 + 2 ST
      expect(stepArgs[7]).toBe(pitchHz);
      expect(stepArgs[8]).toBe(-25);

      expect(harmonySchedule).toHaveBeenCalledTimes(proj.slots.length);
      for (const call of harmonySchedule.mock.calls) {
        const harmOpts = call[2];
        expect(harmOpts.referencePitchHz).toBe(pitchHz);
        expect(harmOpts.pitchShiftSemitones).toBe(2);
        expect(harmOpts.vocalTuningCents).toBe(25);
        expect(harmOpts.voiceTuningRenderMode).toBe('natural_synth_match');
      }
    }
  });

  it('3. Propage referencePitchHz dans buildOrganizadorDocumentPayload et câble PreviewPlayer / LivretStructure', () => {
    for (const pitchHz of [442, 432]) {
      const proj = createDefaultToadaProject();
      proj.referencePitchHz = pitchHz;
      const res = buildOrganizadorDocumentPayload(proj, 'troupe-test');
      expect(res.payload.referencePitchHz).toBe(pitchHz);
    }

    const previewSrc = readFileSync(resolve(__dirname, '../../audio/PreviewPlayer.ts'), 'utf8');
    expect(previewSrc).toContain('referencePitchHz?: number');
    expect(previewSrc).toContain('referencePitchHz: options.referencePitchHz');

    const trimSrc = readFileSync(resolve(__dirname, '../../components/livret-prise/WaveformTrimEditor.tsx'), 'utf8');
    expect(trimSrc).toContain('referencePitchHz?: number');

    const livretStructSrc = readFileSync(resolve(__dirname, '../../components/livret-structure/LivretStructure.tsx'), 'utf8');
    expect(livretStructSrc).toContain('analyzeFullProjectScale(project.patterns, language, refPitchHz)');

    const builderSrc = readFileSync(resolve(__dirname, '../organizadorDocumentPayloadBuilder.ts'), 'utf8');
    expect(builderSrc).toContain("analyzeFullProjectScale(project.patterns || [], 'fr', resolvedRefPitchHz)");
  });

  it('4. Réhydrate vocalProfile depuis Cloud /users/{uid} sans écraser une mesure locale plus récente', () => {
    const cloudOlder = {
      lowestSolidNote: 'A2', lowestMidi: 45, highestSolidNote: 'C5', highestMidi: 72,
      comfortCenterNote: 'G3', comfortCenterMidi: 55, tessiture: 'tenor', rangeSemitones: 27,
      lastEvaluatedAt: '2026-01-10T10:00:00.000Z', sourceApp: 'o-girador-vocal-lab',
    };
    const r1 = rehydrateVocalProfileFromCloud(cloudOlder);
    expect(r1.applied).toBe(true);
    expect(r1.reason).toBe('hydrated_empty_local');
    expect(loadVocalProfile()?.vocalProfile.lowestMidi).toBe(45);

    const localNewer = createVocalProfilePayload(48, 74, 94, false);
    localNewer.vocalProfile.lastEvaluatedAt = '2026-06-15T12:00:00.000Z';
    globalThis.localStorage.setItem(AMBITUS_PROFILE_STORAGE_KEY, JSON.stringify({ ...localNewer, minMidi: 48, maxMidi: 74 }));

    const r2 = rehydrateVocalProfileFromCloud(cloudOlder);
    expect(r2.applied).toBe(false);
    expect(r2.reason).toBe('local_newer_or_equal');
    expect(loadVocalProfile()?.vocalProfile.lowestMidi).toBe(48);

    const cloudNewer = { ...cloudOlder, lowestMidi: 43, lowestSolidNote: 'G2', lastEvaluatedAt: '2026-09-20T18:00:00.000Z' };
    const r3 = rehydrateVocalProfileFromCloud(cloudNewer);
    expect(r3.applied).toBe(true);
    expect(r3.reason).toBe('cloud_newer');
    expect(loadVocalProfile()?.vocalProfile.lowestMidi).toBe(43);

    const authSrc = readFileSync(resolve(__dirname, '../../hooks/useOrganizadorAuth.ts'), 'utf8');
    expect(authSrc).toContain('rehydrateVocalProfileFromCloud(data.vocalProfile)');
  });

  it('5. Vérifie SSO 5 apps, motif Cordel damas, garde Firestore groupId, Worker DSP & RAF cleanup', async () => {
    expect(finishingPolishTranslationsFr.navOpenOrquestrador).toBe('Ouvrir Orquestrador');
    expect(finishingPolishTranslationsBr.navOpenOrquestrador).toBe('Abrir Orquestrador');
    expect(finishingPolishTranslationsFr.navOpenDancador).toBe('Ouvrir Dançador');
    expect(finishingPolishTranslationsBr.navOpenDancador).toBe('Abrir Dançador');

    const menuSrc = readFileSync(resolve(__dirname, '../../components/header/UserAvatarMenu.tsx'), 'utf8');
    for (const app of ["'orquestrador'", "'organizador'", "'sequenciador'", "'dancador'", "'afinador'"]) {
      expect(menuSrc).toContain(app);
    }

    const appSrc = readFileSync(resolve(__dirname, '../../App.tsx'), 'utf8');
    const cssSrc = readFileSync(resolve(__dirname, '../../index.css'), 'utf8');
    expect(appSrc).toContain("let pattern = 'damas';");
    expect(cssSrc).toContain("mask-image: url('/textures/pattern-maracatu-damas.svg')");

    // Court-circuit immédiat sans groupId
    expect(await cleanupLegacyDefaultPackIfUnreferenced('toada-new-1', '')).toBe(0);
    const cleanerSrc = readFileSync(resolve(__dirname, '../../services/cloudToadaStorageCleaner.ts'), 'utf8');
    expect(cleanerSrc).toContain("where('groupId', '==', normalizedGroupId)");

    const workerSrc = readFileSync(resolve(__dirname, '../../workers/vocalDspWorkerClient.ts'), 'utf8');
    expect(workerSrc).toContain('export function terminateVocalDspWorker');
    expect(workerSrc).toContain('singletonWorker = null;');

    const zoomSrc = readFileSync(resolve(__dirname, '../../hooks/useWaveformZoom.ts'), 'utf8');
    expect(zoomSrc).toContain('cancelAnimationFrame(pendingRafId)');
  });

  it('6. Redémarre vocalDspWorkerClient après onerror et expose terminateVocalDspWorker()', async () => {
    let createdCount = 0;
    let terminatedCount = 0;
    class FakeWorker {
      public onmessage: ((ev: any) => void) | null = null;
      public onerror: ((ev: any) => void) | null = null;
      constructor() { createdCount++; }
      postMessage(req: any) {
        if (createdCount === 1) {
          queueMicrotask(() => this.onerror?.({ message: 'Simulated crash' }));
        } else {
          queueMicrotask(() => this.onmessage?.({ data: { requestId: req.requestId, taskType: req.taskType, ok: true, result: { wavArrayBuffer: new ArrayBuffer(8), sampleRate: 44100, durationSec: 0.1 } } }));
        }
      }
      terminate() { terminatedCount++; }
    }
    const prevWorker = (globalThis as any).Worker;
    (globalThis as any).Worker = FakeWorker;
    try {
      await expect(dispatchVocalDspTask('ENCODE_WAV', { pcm: new Float32Array(16), sampleRate: 44100 })).rejects.toThrow('Simulated crash');
      expect(createdCount).toBe(1);
      expect(terminatedCount).toBe(1);

      const res = await dispatchVocalDspTask('ENCODE_WAV', { pcm: new Float32Array(16), sampleRate: 44100 });
      expect(createdCount).toBe(2);
      expect(res.sampleRate).toBe(44100);

      terminateVocalDspWorker();
      expect(terminatedCount).toBe(2);
    } finally {
      terminateVocalDspWorker();
      if (prevWorker === undefined) delete (globalThis as any).Worker;
      else (globalThis as any).Worker = prevWorker;
    }
  });
});
