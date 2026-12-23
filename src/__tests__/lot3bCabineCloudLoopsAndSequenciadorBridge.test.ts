/**
 * lot3bCabineCloudLoopsAndSequenciadorBridge.test.ts
 * Preuve automatisée des 4 maillons du Lot 3B :
 * 1. Normalisation des 2 formats `app-toast` (`string` brute et objet typé) ;
 * 2. Normalisation minuscule de `groupId` sur `/toada_packs` et isolation stricte `/sections` ;
 * 3. Ordonnanceur overlap `BackingTrackEngine` (2.4 s + 3.0 s) et prise continue sur M1•T1 ;
 * 4. Priorité `baqueAudioUrl`, liaison `lienSequenceurId`, `unsavedPreset=1` et URL retour.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { normalizeAppToastDetail } from '../components/common/CordelToastHost';
import { buildSequencerToadaPackDocument } from '../services/cloudToadaPublisher';
import {
  buildLightweightToadaScorePack,
  mergeLightweightPackWithExisting,
} from '../services/lightToadaPackPublisher';
import {
  filterAuthorizedCloudPresets,
  filterAuthorizedCloudSections,
  isAuthorizedCloudBackingDoc,
} from '../services/cloudCabineBackingsFetcher';
import { resolveSectionBaseLoopSec, scheduleBackingTrackOnContext } from '../audio/BackingTrackEngine';
import { ContinuousTakeSession } from '../audio/continuousTakeRecorder';
import { CONTINUOUS_LEAD_IN_MEASURES } from '../audio/continuousCueHelper';
import type { MetronomeEngine } from '../audio/MetronomeEngine';
import type { VocalRecorderEngine } from '../audio/VocalRecorderEngine';
import { setActiveBackingTrack } from '../utils/backingTrackStorage';
import { createDefaultToadaProject } from '../types/toadaProject.types';
import {
  applySequenciadorPresetLinkToProject,
  resolveUnsavedPresetToast,
  selectPreferredPresetAudioSource,
} from '../services/sequenciadorDeepLinkPreloader';
import { getSequenciadorPresetUrl } from '../utils/sequenciadorMasterLock';
import {
  buildSampleLoopTrack,
  buildSectionFixtures,
  createMockOverlapAudioContext,
  withMockWindowTimers,
} from './lot3bTestFixtures';

describe('Lot 3B — Cabine Cloud, Boucles /sections, SSO Sequenciador & CordelToastHost', () => {
  it('1. normalise les 2 formats d événement app-toast (string brute et objet typé)', () => {
    assert.deepEqual(normalizeAppToastDetail('  Pattern dupliqué !  '), {
      type: 'info',
      message: 'Pattern dupliqué !',
      durationMs: 4000,
    });
    assert.deepEqual(
      normalizeAppToastDetail({ type: 'success', message: 'Sauvegardé', durationMs: 6500 }),
      { type: 'success', message: 'Sauvegardé', durationMs: 6500 }
    );
    assert.deepEqual(
      normalizeAppToastDetail({ type: 'unknown', message: 'Note', durationMs: 999999 }),
      { type: 'info', message: 'Note', durationMs: 15000 }
    );
    assert.equal(normalizeAppToastDetail('   '), null);
    assert.equal(normalizeAppToastDetail({ type: 'error', message: '' }), null);
    assert.equal(normalizeAppToastDetail(null), null);
  });

  it('2. normalise groupId en minuscules sur /toada_packs et isole strictement /sections multi-tenant', () => {
    const project = createDefaultToadaProject();
    project.title = 'Maracatu Teste';
    project.toadaMeta = { id: 'doc-1', titre: 'Maracatu Teste', groupId: 'Nacao-Sol' };

    const fullPack = buildSequencerToadaPackDocument(project, undefined, 96, '  Nacao-Sol  ', 'uid_1');
    assert.equal(fullPack.groupId, 'nacao-sol');
    assert.equal(fullPack.toadaMeta.groupId, 'nacao-sol');

    const lightPack = buildLightweightToadaScorePack(project, {
      toadaId: project.id,
      documentId: 'doc-1',
      groupId: '  Nacao-Sol ',
      ownerId: 'uid_1',
    });
    assert.equal(lightPack.groupId, 'nacao-sol');

    const merged = mergeLightweightPackWithExisting(
      lightPack,
      { id: project.id, title: project.title, documentId: 'doc-1', groupId: 'NACAO-SOL', patterns: [] },
      project
    );
    assert.equal(merged.groupId, 'nacao-sol');

    assert.equal(isAuthorizedCloudBackingDoc({ groupId: 'Bantu', visibility: 'private' }, 'bantu', 'u1'), true);
    assert.equal(isAuthorizedCloudBackingDoc({ ownerId: 'u1', visibility: 'private' }, 'bantu', 'u1'), true);
    assert.equal(isAuthorizedCloudBackingDoc({ visibility: 'public' }, 'bantu', 'u1'), true);
    assert.equal(isAuthorizedCloudBackingDoc({ groupId: 'outro', ownerId: 'u2', visibility: 'private' }, 'bantu', 'u1'), false);
    assert.equal(isAuthorizedCloudBackingDoc({ ownerId: 'u2', visibility: 'private' }, 'bantu', 'u1'), false);

    const sections = filterAuthorizedCloudSections(buildSectionFixtures(), 'bantu', 'u1');
    assert.deepEqual(sections.map((s) => s.id).sort(), ['sec-ok', 'sec-public']);

    const presets = filterAuthorizedCloudPresets(
      [
        { id: 'p-dual', data: { name: 'Baque Dual', groupId: 'Bantu', baqueAudioUrl: 'https://x/baque.wav', audioUrl: 'https://x/full.wav', bpm: 100 } },
        { id: 'p-other', data: { name: 'Privé tiers', groupId: 'autre', ownerId: 'u9', visibility: 'private', audioUrl: 'https://x/x.wav' } },
      ],
      'bantu',
      'u1'
    );
    assert.equal(presets.length, 1);
    assert.equal(presets[0].hasBothStems, true);
    assert.equal(presets[0].baqueAudioUrl, 'https://x/baque.wav');
  });

  it('3. superpose la résonance sur boucle /sections (2.4s + 3.0s) et raccorde la prise continue', async () => {
    const loopTrack = buildSampleLoopTrack(100);
    assert.equal(resolveSectionBaseLoopSec(loopTrack), 2.4);
    assert.ok(Math.abs(resolveSectionBaseLoopSec({ measureCount: 1, timeSignature: '4/4', referenceBpm: 100 }) - 2.4) < 1e-6);

    const mock = createMockOverlapAudioContext(0);
    const handle = scheduleBackingTrackOnContext(mock.ctx, loopTrack, 1.0, 100, undefined, { lookaheadSec: 1.5 });
    assert.ok(handle);
    try {
      assert.equal(mock.sources.length, 1);
      assert.ok(Math.abs((mock.sources[0].startedAt ?? -1) - 1.0) < 1e-6);
      assert.equal(mock.sources[0].stoppedAt, null);

      mock.setTime(2.5);
      handle.pumpScheduler?.();
      assert.equal(mock.sources.length, 2);
      assert.ok(Math.abs((mock.sources[1].startedAt ?? -1) - 3.4) < 1e-6);
      assert.equal(mock.sources[0].stoppedAt, null);
      assert.equal(mock.sources[0].durationArg, null);

      mock.setTime(4.5);
      handle.pumpScheduler?.();
      assert.equal(mock.sources.length, 3);
      assert.ok(Math.abs((mock.sources[2].startedAt ?? -1) - 5.8) < 1e-6);
    } finally {
      handle.stop();
    }
    assert.equal(mock.sources.every((s) => s.stopCalls >= 1 && s.disconnected), true);
    mock.setTime(8.0);
    handle.pumpScheduler?.();
    assert.equal(mock.sources.length, 3);

    const contMock = createMockOverlapAudioContext(0);
    const contProject = createDefaultToadaProject();
    contProject.id = 'proj-cont-loop';
    contProject.bpm = 100;
    contProject.timeSignature = '4/4';
    setActiveBackingTrack({ ...loopTrack, projectId: contProject.id }, contProject.id);
    const expectedM1T1 = 0.7 + CONTINUOUS_LEAD_IN_MEASURES * 4 * (60 / 100);
    const fakeEngine = { initContext: async () => contMock.ctx, stop: () => {} } as unknown as MetronomeEngine;
    const fakeRecorder = { prepare: async () => 48000, start: () => {}, stop: () => new Float32Array(0) } as unknown as VocalRecorderEngine;

    await withMockWindowTimers(async () => {
      const session = new ContinuousTakeSession();
      await session.start({
        project: contProject,
        targetRole: 'puxador',
        engine: fakeEngine,
        recorder: fakeRecorder,
        listeningMode: 'headphones',
        selectedDeviceId: 'default',
        selectedOutputDeviceId: 'default',
        takeBpm: 100,
        counterRoleCueEnabled: false,
        backingInHeadphones: true,
        onPrompterUpdate: () => {},
        onComplete: () => {},
      });
      const backingSrc = contMock.sources.find((s) => s.buffer?.length === loopTrack.pcm.length);
      assert.ok(backingSrc);
      assert.ok(Math.abs((backingSrc.startedAt ?? -1) - expectedM1T1) < 1e-5);
      session.stop(undefined, fakeEngine);
      assert.ok(backingSrc.stopCalls >= 1 && backingSrc.disconnected);
    });
    setActiveBackingTrack(null, contProject.id);
  });

  it('4. priorise baqueAudioUrl, relie lienSequenceurId, gère unsavedPreset=1 et génère l URL retour', () => {
    const dual = selectPreferredPresetAudioSource({
      baqueAudioUrl: 'https://cdn/baque.wav',
      baqueStoragePath: 'bounces/baque.wav',
      audioUrl: 'https://cdn/full.wav',
      storagePath: 'bounces/full.wav',
    });
    assert.equal(dual?.selectedStem, 'baque');
    assert.equal(dual?.hasBothStems, true);
    assert.equal(dual?.audioUrl, 'https://cdn/baque.wav');
    assert.equal(selectPreferredPresetAudioSource({ audioUrl: 'https://cdn/only.wav' })?.selectedStem, 'full_mix');
    assert.equal(selectPreferredPresetAudioSource({}), null);

    const linked = applySequenciadorPresetLinkToProject(
      createDefaultToadaProject(),
      'preset_42',
      { name: 'Baque Estrela', bpm: 104, referencePitchHz: 432, groupId: 'Nacao-Sol' },
      'fallback'
    );
    assert.equal(linked.title, 'Baque Estrela');
    assert.equal(linked.bpm, 104);
    assert.equal(linked.referencePitchHz, 432);
    assert.equal(linked.toadaMeta?.lienSequenceurId, 'preset_42');
    assert.equal(linked.toadaMeta?.groupId, 'nacao-sol');

    assert.equal(resolveUnsavedPresetToast('fr').type, 'info');
    assert.match(resolveUnsavedPresetToast('fr').message, /Sequenciador/);
    assert.equal(resolveUnsavedPresetToast('br').type, 'info');
    assert.match(resolveUnsavedPresetToast('br').message, /Sequenciador/);
    assert.ok(getSequenciadorPresetUrl('preset_42', 'Nacao-Sol').includes('?loadPreset=preset_42&groupId=nacao-sol'));
  });
});
