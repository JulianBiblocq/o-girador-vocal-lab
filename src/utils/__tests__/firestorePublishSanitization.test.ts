/**
 * firestorePublishSanitization.test.ts
 * Suite unitaire dédiée au blindage Firestore (SDK v13) et aux invariants `firestore.rules` :
 * 1) `stripUndefinedFirestoreDeep` supprime récursivement tout `undefined` tout en préservant FieldValue / Timestamp / Date.
 * 2) Scénario « De Norte a Sul » (`JldyOUUlSWSN2Nth63wt`, 92 BPM, Ré Mineur, 12 patterns avec/sans anacrouse,
 *    ancres P-Center backfillées, lexique/QCM) : 0 `undefined` à toute profondeur dans Organizador, LightPack et CloudPack.
 * 3) Invariants `groupId` / `ownerId` / verrou Sequenciador conformes à `/documents` et `/toada_packs` de `firestore.rules`.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { deleteField, GeoPoint, serverTimestamp, Timestamp } from 'firebase/firestore';
import { stripUndefinedFirestoreDeep } from '../firestorePayloadSanitizer';
import {
  buildOrganizadorDocumentPayload,
  prepareOrganizadorDocumentWritePayload,
} from '../organizadorDocumentPayloadBuilder';
import {
  buildLightweightToadaScorePack,
  mergeLightweightPackWithExisting,
} from '../../services/lightToadaPackPublisher';
import { buildSequencerToadaPackDocument } from '../../services/cloudToadaPublisher';
import { assertNoUndefinedDeep, makeDeNorteASulTwelvePatternsProject } from './firestorePublishFixtures';

test('1. stripUndefinedFirestoreDeep purge récursivement tout undefined et préserve les objets spéciaux Firestore', () => {
  const delSentinel = deleteField();
  const tsSentinel = serverTimestamp();
  const stamp = Timestamp.now();
  const geo = new GeoPoint(-8.0476, -34.877);
  const nowDate = new Date('2026-01-01T00:00:00.000Z');

  const cleaned = stripUndefinedFirestoreDeep({
    keep: 'ok',
    dropMe: undefined,
    keepNull: null,
    nested: { a: 1, b: undefined, list: [1, undefined, { x: 2, y: undefined }] },
    delSentinel,
    tsSentinel,
    stamp,
    geo,
    nowDate,
  });

  assertNoUndefinedDeep(cleaned);
  assert.equal('dropMe' in cleaned, false);
  assert.equal(cleaned.keepNull, null);
  assert.deepEqual(cleaned.nested.list, [1, { x: 2 }]);
  assert.strictEqual(cleaned.delSentinel, delSentinel);
  assert.strictEqual(cleaned.tsSentinel, tsSentinel);
  assert.strictEqual(cleaned.stamp, stamp);
  assert.strictEqual(cleaned.geo, geo);
  assert.strictEqual(cleaned.nowDate, nowDate);
});

test('2. De Norte a Sul (92 BPM, Ré Mineur, 12 patterns) : zéro undefined et conformité firestore.rules', () => {
  const { project, backfilledCount } = makeDeNorteASulTwelvePatternsProject();
  assert.equal(backfilledCount, 12);

  for (const pat of project.patterns) {
    assert.ok((pat.vocalSyllableAnchors?.length ?? 0) >= 2);
    for (const anchor of pat.vocalSyllableAnchors || []) {
      assertNoUndefinedDeep(anchor, `anchor:${pat.id}`);
      if ('isAnacrusis' in anchor) {
        assert.equal(anchor.isAnacrusis, true);
      }
    }
  }

  // A. Organizador /documents : création neuve -> groupId présent, 0 undefined
  const built = buildOrganizadorDocumentPayload(project, 'Samambaia');
  assertNoUndefinedDeep(built.payload, 'organizador.basePayload');
  const createPayload = prepareOrganizadorDocumentWritePayload(project, built.payload, {
    isExistingDoc: false,
    existingDocHasGroupId: false,
  });
  assertNoUndefinedDeep(createPayload, 'organizador.createPayload');
  assert.equal(createPayload.groupId, 'samambaia');
  assert.equal(createPayload.cantadorToadaId, 'toada-JldyOUUlSWSN2Nth63wt');

  // B. Organizador /documents : mise à jour doc existant verrouillé Sequenciador -> zéro mutation groupId
  const updateWithMaster = prepareOrganizadorDocumentWritePayload(project, built.payload, {
    isExistingDoc: true,
    existingDocHasGroupId: true,
    canonicalPackId: 'toada-JldyOUUlSWSN2Nth63wt',
    masterSnap: { officialBpm: 92, troupeKey: 'Ré Mineur', source: 'preset' },
  });
  assertNoUndefinedDeep(updateWithMaster, 'organizador.updateWithMaster');
  assert.equal('groupId' in updateWithMaster, false);
  assert.equal(updateWithMaster.bpmDefaut, 92);
  assert.equal(updateWithMaster.tonaliteDefaut, 'Ré Mineur');

  // C. Organizador /documents : verrouillé Sequenciador sans snapshot -> clés tempo/tonalité retirées sans undefined
  const updateNoMaster = prepareOrganizadorDocumentWritePayload(project, built.payload, {
    isExistingDoc: true,
    existingDocHasGroupId: true,
    canonicalPackId: 'toada-JldyOUUlSWSN2Nth63wt',
    masterSnap: null,
  });
  assertNoUndefinedDeep(updateNoMaster, 'organizador.updateNoMaster');
  assert.equal('groupId' in updateNoMaster, false);
  assert.equal('bpmDefaut' in updateNoMaster, false);
  assert.equal('tonaliteDefaut' in updateNoMaster, false);

  // D. LightToadaPack (/toada_packs) : création & fusion avec conservation groupId + ownerId
  const lightCreate = buildLightweightToadaScorePack(project, {
    documentId: 'JldyOUUlSWSN2Nth63wt',
    groupId: 'samambaia',
    ownerId: 'uid-mestre-1',
  });
  assertNoUndefinedDeep(lightCreate, 'lightPack.create');
  assert.equal(lightCreate.id, 'toada-JldyOUUlSWSN2Nth63wt');
  assert.equal(lightCreate.groupId, 'samambaia');
  assert.equal(lightCreate.ownerId, 'uid-mestre-1');
  assert.equal(lightCreate.patterns.length, 12);

  const lightMerged = mergeLightweightPackWithExisting(
    lightCreate,
    {
      id: 'toada-JldyOUUlSWSN2Nth63wt',
      documentId: 'JldyOUUlSWSN2Nth63wt',
      groupId: 'Samambaia',
      ownerId: 'uid-owner-orig',
      bpm: 92,
      troupeKey: 'Ré Mineur',
      patterns: [],
    },
    project
  );
  assertNoUndefinedDeep(lightMerged, 'lightPack.merged');
  assert.equal(lightMerged.groupId, 'Samambaia');
  assert.equal(lightMerged.ownerId, 'uid-owner-orig');

  // E. CloudToadaPublisher (/toada_packs) : 0 undefined + groupId + ownerId
  const cloudPack = buildSequencerToadaPackDocument(project, undefined, 92, 'samambaia', 'uid-mestre-1');
  assertNoUndefinedDeep(cloudPack, 'cloudPack');
  assert.equal(cloudPack.id, 'toada-JldyOUUlSWSN2Nth63wt');
  assert.equal(cloudPack.groupId, 'samambaia');
  assert.equal(cloudPack.ownerId, 'uid-mestre-1');
});

test('3. Diagnostic erreur visible sur TripleSyncSummaryPanel & anti-doublon lightPack dans useTripleSyncRunner', () => {
  const panelSrc = fs.readFileSync(path.resolve('src/components/livret-structure/TripleSyncSummaryPanel.tsx'), 'utf8');
  const runnerSrc = fs.readFileSync(path.resolve('src/hooks/useTripleSyncRunner.ts'), 'utf8');
  assert.equal(panelSrc.includes('CardErrorBanner') && panelSrc.includes('role="alert"'), true);
  assert.equal(runnerSrc.includes('skipLightPackSync'), true);

  const emojiRe = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;
  for (const rel of [
    'src/utils/firestorePayloadSanitizer.ts',
    'src/utils/organizadorDocumentPayloadBuilder.ts',
    'src/services/organizadorToadaPublisher.ts',
    'src/services/lightToadaPackPublisher.ts',
    'src/services/cloudToadaPublisher.ts',
    'src/hooks/useTripleSyncRunner.ts',
    'src/components/livret-structure/TripleSyncSummaryPanel.tsx',
  ]) {
    const content = fs.readFileSync(path.resolve(rel), 'utf8');
    assert.equal(emojiRe.test(content), false, `Emoji interdit dans ${rel}`);
  }
});
