/**
 * lot11dTripleSyncAndAnchorsBackfill.test.ts
 * Suite unitaire du Lot 11d :
 * 1) Backfill automatique P-Center sur pattern legacy PCM sans `vocalSyllableAnchors` + idempotence.
 * 2) Voie directe (pas déjà horodatés) & cohérence du rebasage `slicePatternPcm` / `sanitizePatternForFirestore`.
 * 3) Clonage de `vocalSyllableAnchors` sur copie modulaire (Audio + Rythme) et miroirs Puxador -> Coro.
 * 4) Libellés sortants FR / PT-BR en parité 1:1, icônes SVG sortantes, zéro `RefreshCw`, zéro terme interdit.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createDefaultToadaProject, createDefaultVocalPattern } from '../toadaProjectDefaults';
import {
  ensureProjectVocalSyllableAnchors,
  hasPendingVocalSyllableAnchorsBackfill,
} from '../vocalSyllableAnchorsBackfill';
import { copyPatternElements } from '../patternModularCopier';
import {
  createMirroredPattern,
  injectSourceIntoTargetPattern,
  propagateSourceUpdatesToLinkedPatterns,
} from '../patternMirrorHelper';
import { computeTripleSyncStatus } from '../tripleSyncStatusHelper';
import { sanitizePatternForFirestore, slicePatternPcm } from '../../services/toadaPublishHelpers';
import { translationsFr } from '../../i18n/translationsFr';
import { translationsBr } from '../../i18n/translationsBr';
import { makeStep } from './puxadorVocalLearningFixtures';
import { makeLegacyBackfillProjectFixture } from './lot11dTestFixtures';

test('1. Backfill automatique P-Center sur pattern legacy PCM + idempotence stricte', () => {
  const project = makeLegacyBackfillProjectFixture(48000);

  assert.equal(hasPendingVocalSyllableAnchorsBackfill(project), true);
  assert.equal(computeTripleSyncStatus(project, 'fr').vocalPack.anchorsReadyCount, 0);

  const first = ensureProjectVocalSyllableAnchors(project);
  assert.equal(first.backfilledCount, 1);
  assert.notStrictEqual(first.project, project);
  assert.equal(first.project.patterns[1].vocalSyllableAnchors, undefined);

  const anchors = first.project.patterns[0].vocalSyllableAnchors!;
  assert.equal(anchors.length, 2);
  assert.equal(anchors[0].stepIndex, 0);
  assert.equal(anchors[1].stepIndex, 4);

  for (const a of anchors) {
    assert.ok(a.audioStartSec >= 0);
    assert.ok(a.audioStartSec <= a.pCenterSec, `audioStartSec (${a.audioStartSec}) <= pCenterSec (${a.pCenterSec})`);
    assert.ok(a.consonantHeadRatio >= 0 && a.consonantHeadRatio <= 0.85);
    assert.equal(Math.round(a.audioStartSec * 1000) / 1000, a.audioStartSec);
    assert.equal(Math.round(a.pCenterSec * 1000) / 1000, a.pCenterSec);
  }
  assert.ok(anchors[0].consonantHeadRatio > 0, 'La fricative ch- doit produire une tête consonantique non nulle');
  assert.equal(computeTripleSyncStatus(first.project, 'fr').vocalPack.anchorsReadyCount, 1);

  // Idempotence stricte au 2e appel : 0 recalcul et référence projet conservée
  assert.equal(hasPendingVocalSyllableAnchorsBackfill(first.project), false);
  const second = ensureProjectVocalSyllableAnchors(first.project);
  assert.equal(second.backfilledCount, 0);
  assert.strictEqual(second.project, first.project);
});

test('2. Backfill direct sur pas horodatés + cohérence avec slicePatternPcm / sanitizePatternForFirestore', () => {
  const base = createDefaultToadaProject();
  const sr = 48000;
  const pcm = new Float32Array(sr * 3);
  const pat = {
    ...createDefaultVocalPattern('puxador', '#1 Direct', 1, 88, 'A3'),
    id: 'pat-direct-1',
    hasAnacrusis: false,
    anacrusisSteps: [],
    recordedBpm: 88,
    t1OffsetSec: 0.25,
    trimStartSec: 0.2,
    trimEndSec: 2.8,
    recordingResult: { pcm, sampleRate: sr, t1OffsetSec: 0.25, recordedBpm: 88 },
    vocalSyllableAnchors: undefined,
    mainSteps: Array.from({ length: 16 }, (_, idx) => {
      if (idx === 0) return makeStep(0, 57, 'cha', { physicalOnsetSec: 0.22, pCenterSec: 0.29, audioStartSec: 0.29, audioEndSec: 0.56 });
      if (idx === 4) return makeStep(4, 60, 'mã', { physicalOnsetSec: 0.9, pCenterSec: 0.94, audioStartSec: 0.94, audioEndSec: 1.15 });
      return makeStep(idx, 0, '');
    }),
  };

  const res = ensureProjectVocalSyllableAnchors({ ...base, bpm: 88, patterns: [pat] });
  assert.equal(res.backfilledCount, 1);
  const filled = res.project.patterns[0];
  assert.equal(filled.vocalSyllableAnchors?.length, 2);
  assert.equal(filled.vocalSyllableAnchors![0].audioStartSec, 0.22);
  assert.equal(filled.vocalSyllableAnchors![0].pCenterSec, 0.29);

  const sliced = slicePatternPcm(pcm, sr, 0.25, 0.2, 2.8);
  const sanitized = sanitizePatternForFirestore(
    filled,
    'https://example.invalid/direct.wav',
    sliced.slicedDurationSec,
    sliced.exportedT1OffsetSec,
    sliced.startOffsetSec,
    0,
    { rawT1OffsetSec: 0.25 }
  );
  assert.equal(sanitized.vocalSyllableAnchors[0].audioStartSec, 0.02);
  assert.equal(sanitized.vocalSyllableAnchors[0].pCenterSec, 0.09);
});

test('3. Copie et miroir Puxador -> Coro préservent vocalSyllableAnchors (Audio + Rythme)', () => {
  const pux = {
    ...createDefaultVocalPattern('puxador', '#1 Puxador', 1, 90, 'A3'),
    id: 'pux-src',
    hasAnacrusis: false,
    anacrusisSteps: [],
    mainSteps: [makeStep(0, 57, 'cha'), makeStep(4, 60, 'mã')],
    vocalSyllableAnchors: [
      { stepIndex: 0, audioStartSec: 0.12, pCenterSec: 0.18, consonantHeadRatio: 0.21 },
      { stepIndex: 4, audioStartSec: 0.81, pCenterSec: 0.85, consonantHeadRatio: 0.14 },
    ],
  };
  const coroTarget = { ...createDefaultVocalPattern('coro', '#2 Coro', 1, 90, 'A3'), id: 'coro-dst', vocalSyllableAnchors: undefined };

  const copiedBoth = copyPatternElements(pux, coroTarget, { audio: true, rhythm: true, midi: true, syllables: true });
  assert.deepEqual(copiedBoth.vocalSyllableAnchors, pux.vocalSyllableAnchors);
  assert.notStrictEqual(copiedBoth.vocalSyllableAnchors, pux.vocalSyllableAnchors);
  assert.notStrictEqual(copiedBoth.vocalSyllableAnchors![0], pux.vocalSyllableAnchors[0]);

  const copiedRhythmOnly = copyPatternElements(pux, coroTarget, { audio: false, rhythm: true, midi: false, syllables: false });
  assert.equal(copiedRhythmOnly.vocalSyllableAnchors, undefined);

  const injected = injectSourceIntoTargetPattern(pux, coroTarget);
  assert.deepEqual(injected.vocalSyllableAnchors, pux.vocalSyllableAnchors);

  const mirrored = createMirroredPattern(pux, 'coro');
  assert.deepEqual(mirrored.vocalSyllableAnchors, pux.vocalSyllableAnchors);
  assert.notStrictEqual(mirrored.vocalSyllableAnchors, pux.vocalSyllableAnchors);

  const updatedPux = {
    ...pux,
    vocalSyllableAnchors: [{ stepIndex: 0, audioStartSec: 0.15, pCenterSec: 0.2, consonantHeadRatio: 0.18 }],
  };
  const propagated = propagateSourceUpdatesToLinkedPatterns([updatedPux, mirrored], pux.id);
  assert.deepEqual(propagated[1].vocalSyllableAnchors, updatedPux.vocalSyllableAnchors);
});

test('4. Libellés sortants FR / PT-BR en parité 1:1, SVG sortant, zéro RefreshCw et zéro terme interdit', () => {
  assert.deepEqual(Object.keys(translationsFr).sort(), Object.keys(translationsBr).sort());

  assert.equal(translationsFr.tripleSyncOutboundHint, 'Envoi sortant depuis Cantador vers le Cloud et les applications liées (aucune prise locale écrasée)');
  assert.equal(translationsBr.tripleSyncOutboundHint, 'Envio de saída do Cantador para a nuvem e apps vinculados (nenhum take local sobrescrito)');
  assert.equal(translationsFr.tripleSyncMasterBtn, 'Publier vers les 3 cibles');
  assert.equal(translationsBr.tripleSyncMasterBtn, 'Publicar nos 3 destinos');
  assert.equal(translationsFr.tripleSyncOrgActionBtn, 'Envoyer vers Organizador');
  assert.equal(translationsBr.tripleSyncOrgActionBtn, 'Enviar para o Organizador');
  assert.equal(translationsFr.tripleSyncPackActionBtn, 'Publier le Pack Vocal');
  assert.equal(translationsBr.tripleSyncPackActionBtn, 'Publicar o Pacote Vocal');
  assert.equal(translationsFr.tripleSyncSeqActionBtn, 'Envoyer vers Sequenciador');
  assert.equal(translationsBr.tripleSyncSeqActionBtn, 'Enviar para o Sequenciador');

  const panelSrc = fs.readFileSync(path.resolve('src/components/livret-structure/TripleSyncSummaryPanel.tsx'), 'utf8');
  assert.equal(panelSrc.includes('RefreshCw'), false, 'Aucune flèche circulaire RefreshCw dans TripleSyncSummaryPanel');
  assert.equal(panelSrc.includes('OutboundSendIcon'), true);
  assert.equal(panelSrc.includes('OutboundArrowIcon'), true);

  const forbiddenRe = /\bIA\b|\bAI\b|Intelligence\s+Artificielle|Intelig[êé]ncia\s+Artificial|Machine\s+Learning|\b\x42ateria\b/i;
  const emojiRe = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;
  const audited = [
    'src/components/icons/CordelActionIcons.tsx',
    'src/components/livret-structure/TripleSyncSummaryPanel.tsx',
    'src/i18n/lot11aStudioTriageTranslations.types.ts',
    'src/i18n/lot11aStudioTriageTranslationsFr.ts',
    'src/i18n/lot11aStudioTriageTranslationsBr.ts',
    'src/utils/vocalSyllableAnchorsBackfill.ts',
    'src/hooks/useVocalSyllableAnchorsBackfill.ts',
  ];
  for (const rel of audited) {
    const src = fs.readFileSync(path.resolve(rel), 'utf8');
    assert.equal(forbiddenRe.test(src), false, `Terme interdit dans ${rel}`);
    assert.equal(emojiRe.test(src), false, `Emoji interdit dans ${rel}`);
  }
});
