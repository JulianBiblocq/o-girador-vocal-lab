/**
 * lot11dTripleSyncAndAnchorsBackfill.test.ts
 * Suite unitaire du Lot 11d :
 * 1) Backfill automatique P-Center sur pattern legacy PCM + idempotence stricte.
 * 2) Voie directe (pas horodatés) & cohérence rebasage `slicePatternPcm` / `sanitizePatternForFirestore`.
 * 3) Copie modulaire (Audio + Rythme) & miroirs Puxador -> Coro préservant `vocalSyllableAnchors`.
 * 4) Nettoyage HTML `<p><strong>...` & extraction de la ligne `[Phon.]` correspondant à la phrase active.
 * 5) Libellés sortants FR / PT-BR en parité 1:1, badges non muets + info-bulles et audit Cordel.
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
import {
  extractCleanPhoneticLines,
  extractPhoneticLineForPhrase,
  resolvePatternPhoneticLine,
} from '../phoneticLineExtractor';
import { sanitizePatternForFirestore, slicePatternPcm } from '../../services/toadaPublishHelpers';
import { translationsFr } from '../../i18n/translationsFr';
import { translationsBr } from '../../i18n/translationsBr';
import {
  LOT11D_AUDITED_FILES,
  SAMPLE_ORGANIZADOR_PHONETIC_HTML,
  makeDirectTimestampedPatternFixture,
  makeLegacyBackfillProjectFixture,
  makePuxadorAndCoroAnchorFixtures,
} from './lot11dTestFixtures';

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
  assert.deepEqual(anchors.map((a) => a.stepIndex), [0, 4]);
  for (const a of anchors) {
    assert.ok(a.audioStartSec >= 0 && a.audioStartSec <= a.pCenterSec);
    assert.ok(a.consonantHeadRatio >= 0 && a.consonantHeadRatio <= 0.85);
    assert.equal(Math.round(a.audioStartSec * 1000) / 1000, a.audioStartSec);
    assert.equal(Math.round(a.pCenterSec * 1000) / 1000, a.pCenterSec);
  }
  assert.ok(anchors[0].consonantHeadRatio > 0);
  assert.equal(computeTripleSyncStatus(first.project, 'fr').vocalPack.anchorsReadyCount, 1);

  assert.equal(hasPendingVocalSyllableAnchorsBackfill(first.project), false);
  const second = ensureProjectVocalSyllableAnchors(first.project);
  assert.equal(second.backfilledCount, 0);
  assert.strictEqual(second.project, first.project);
});

test('2. Backfill direct sur pas horodatés + cohérence avec slicePatternPcm / sanitizePatternForFirestore', () => {
  const base = createDefaultToadaProject();
  const { pcm, sampleRate, pattern } = makeDirectTimestampedPatternFixture(48000);

  const res = ensureProjectVocalSyllableAnchors({ ...base, bpm: 88, patterns: [pattern] });
  assert.equal(res.backfilledCount, 1);
  const filled = res.project.patterns[0];
  assert.equal(filled.vocalSyllableAnchors?.[0].audioStartSec, 0.22);
  assert.equal(filled.vocalSyllableAnchors?.[0].pCenterSec, 0.29);

  const sliced = slicePatternPcm(pcm, sampleRate, 0.25, 0.2, 2.8);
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
  const { pux, coro } = makePuxadorAndCoroAnchorFixtures();

  const copied = copyPatternElements(pux, coro, { audio: true, rhythm: true, midi: true, syllables: true });
  assert.deepEqual(copied.vocalSyllableAnchors, pux.vocalSyllableAnchors);
  assert.notStrictEqual(copied.vocalSyllableAnchors, pux.vocalSyllableAnchors);
  assert.equal(
    copyPatternElements(pux, coro, { audio: false, rhythm: true, midi: false, syllables: false }).vocalSyllableAnchors,
    undefined
  );

  assert.deepEqual(injectSourceIntoTargetPattern(pux, coro).vocalSyllableAnchors, pux.vocalSyllableAnchors);
  const mirrored = createMirroredPattern(pux, 'coro');
  assert.deepEqual(mirrored.vocalSyllableAnchors, pux.vocalSyllableAnchors);

  const updated = {
    ...pux,
    vocalSyllableAnchors: [{ stepIndex: 0, audioStartSec: 0.15, pCenterSec: 0.2, consonantHeadRatio: 0.18 }],
  };
  const propagated = propagateSourceUpdatesToLinkedPatterns([updated, mirrored], pux.id);
  assert.deepEqual(propagated[1].vocalSyllableAnchors, updated.vocalSyllableAnchors);
});

test('4. Nettoyage HTML <p><strong>... et extraction ciblée de la ligne [Phon.] active', () => {
  const cleanLines = extractCleanPhoneticLines(SAMPLE_ORGANIZADOR_PHONETIC_HTML);
  assert.deepEqual(cleanLines, [
    'Négrou vein di Louanda',
    'trazendou baqui viradou naçan',
    'Di Nortchi a Soul',
    'ou maracatou chegô',
    'Axé\'dji & "Xangô"',
  ]);

  const extractedPhrase1 = extractPhoneticLineForPhrase({
    rawPhonetic: SAMPLE_ORGANIZADOR_PHONETIC_HTML,
    activeLyrics: "Negro vem de Luanda Trazendo'o baque virado nação",
    lineIndex: 0,
  });
  assert.equal(extractedPhrase1, 'Négrou vein di Louanda / trazendou baqui viradou naçan');
  assert.equal(/<[^>]+>/.test(extractedPhrase1 || ''), false);

  const extractedPhrase2 = extractPhoneticLineForPhrase({
    rawPhonetic: undefined,
    fallbackFullPhonetic: SAMPLE_ORGANIZADOR_PHONETIC_HTML,
    activeLyrics: 'De Norte a Sul',
    lineIndex: 2,
  });
  assert.equal(extractedPhrase2, 'Di Nortchi a Soul');

  const fallbackPreview = extractPhoneticLineForPhrase({
    rawPhonetic: SAMPLE_ORGANIZADOR_PHONETIC_HTML,
    activeLyrics: 'Phrase sans correspondance',
    maxPreviewLength: 40,
  });
  assert.ok(fallbackPreview && fallbackPreview.length <= 40 && !/<[^>]+>/.test(fallbackPreview));

  const pat1 = {
    ...createDefaultVocalPattern('puxador', '#1 Negro', 2, 90),
    id: 'p1',
    cardIndex: 0,
    assignedLyricsText: "Negro vem de Luanda Trazendo'o baque virado nação",
    assignedPhoneticText: SAMPLE_ORGANIZADOR_PHONETIC_HTML,
  };
  const pat2 = {
    ...createDefaultVocalPattern('coro', '#2 Norte', 1, 90),
    id: 'p2',
    cardIndex: 2,
    assignedLyricsText: 'De Norte a Sul o maracatu chegou',
    assignedPhoneticText: undefined,
  };
  const proj = { ...createDefaultToadaProject(), patterns: [pat1, pat2] };
  assert.equal(resolvePatternPhoneticLine(pat1, proj), 'Négrou vein di Louanda / trazendou baqui viradou naçan');
  assert.equal(resolvePatternPhoneticLine(pat2, proj), 'Di Nortchi a Soul / ou maracatou chegô');
});

test('5. Libellés sortants FR / PT-BR en parité 1:1, badges non muets et audit Cordel', () => {
  assert.deepEqual(Object.keys(translationsFr).sort(), Object.keys(translationsBr).sort());
  assert.equal(
    translationsFr.tripleSyncOutboundHint,
    'Envoi sortant depuis Cantador vers le Cloud et les applications liées (aucune prise locale écrasée)'
  );
  assert.equal(
    translationsBr.tripleSyncOutboundHint,
    'Envio de saída do Cantador para a nuvem e apps vinculados (nenhum take local sobrescrito)'
  );
  assert.equal(translationsFr.tripleSyncMasterBtn, 'Publier vers les 3 cibles');
  assert.equal(translationsBr.tripleSyncMasterBtn, 'Publicar nos 3 destinos');
  assert.equal(translationsFr.tripleSyncOrgActionBtn, 'Envoyer vers Organizador');
  assert.equal(translationsBr.tripleSyncOrgActionBtn, 'Enviar para o Organizador');
  assert.equal(translationsFr.tripleSyncPackActionBtn, 'Publier le Pack Vocal');
  assert.equal(translationsBr.tripleSyncPackActionBtn, 'Publicar o Pacote Vocal');
  assert.equal(translationsFr.tripleSyncSeqActionBtn, 'Envoyer vers Sequenciador');
  assert.equal(translationsBr.tripleSyncSeqActionBtn, 'Enviar para o Sequenciador');

  const unlinkedProj = makeLegacyBackfillProjectFixture(48000);
  const unlinkedFr = computeTripleSyncStatus(unlinkedProj, 'fr');
  const unlinkedBr = computeTripleSyncStatus(unlinkedProj, 'br');
  assert.equal(unlinkedFr.organizador.badge.label, 'Non lié');
  assert.equal(unlinkedBr.organizador.badge.label, 'Não vinculado');
  assert.ok(unlinkedFr.organizador.badge.tooltip.length > 10 && unlinkedBr.organizador.badge.tooltip.length > 10);

  const linkedUnvalidated = {
    ...unlinkedProj,
    toadaMeta: { id: 'doc-org-77', cantadorValidated: false },
  };
  assert.equal(computeTripleSyncStatus(linkedUnvalidated, 'fr').organizador.badge.label, 'Notes à valider');
  assert.equal(computeTripleSyncStatus(linkedUnvalidated, 'br').organizador.badge.label, 'Notas a validar');

  const panelSrc = fs.readFileSync(path.resolve('src/components/livret-structure/TripleSyncSummaryPanel.tsx'), 'utf8');
  assert.equal(panelSrc.includes('RefreshCw'), false);
  assert.equal(panelSrc.includes('OutboundSendIcon') && panelSrc.includes('OutboundArrowIcon'), true);

  const badgeSrc = fs.readFileSync(path.resolve('src/components/livret-structure/TripleSyncTargetBadge.tsx'), 'utf8');
  assert.equal(badgeSrc.includes('<span>{label}</span>'), true);
  assert.equal(badgeSrc.includes('title={tip}'), true);

  const forbiddenRe = /\bIA\b|\bAI\b|Intelligence\s+Artificielle|Intelig[êé]ncia\s+Artificial|Machine\s+Learning|\b\x42ateria\b/i;
  const emojiRe = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;
  for (const rel of LOT11D_AUDITED_FILES) {
    const src = fs.readFileSync(path.resolve(rel), 'utf8');
    assert.equal(forbiddenRe.test(src), false, `Terme interdit dans ${rel}`);
    assert.equal(emojiRe.test(src), false, `Emoji interdit dans ${rel}`);
  }
});
