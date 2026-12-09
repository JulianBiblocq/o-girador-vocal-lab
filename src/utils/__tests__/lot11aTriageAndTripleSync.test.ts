/**
 * lot11aTriageAndTripleSync.test.ts
 * Suite unitaire du Lot 11a : Sas de tri post-découpe des répétitions (Slicer),
 * calcul d'avancement & Bilan Triple Sync, parité FR/PT-BR et audit lexical Cordel (< 180 L utiles).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  analyzeSliceRepetitions,
  applyWinningTakeSelection,
  matchDetectedSlicesToConductorSlots,
  selectWinningSegmentsForBatchAssign,
} from '../slicerRepetitionTriageHelper';
import { executeBatchAssign } from '../slicerBatchAssigner';
import {
  computePhraseProgressRows,
  computeTripleSyncStatus,
  findNextUnvalidatedAudioPattern,
} from '../tripleSyncStatusHelper';
import { translationsFr } from '../../i18n/translationsFr';
import { translationsBr } from '../../i18n/translationsBr';
import { makeRepeatedTourMasterPcm, makeRepeatedTourProject } from './lot11aTestFixtures';

test('1. Appariement de 6 tranches sur un conducteur [A, B, A, C, B, A] vers 3 patterns uniques [A, B, C]', () => {
  const project = makeRepeatedTourProject();
  const { pcm, slices } = makeRepeatedTourMasterPcm();
  const sampleRate = 44100;

  const matched = matchDetectedSlicesToConductorSlots({
    segments: slices,
    patterns: project.patterns,
    slots: project.slots,
    roleFilter: 'all',
    bpm: project.bpm,
    pcm,
    sampleRate,
  });

  assert.deepEqual(
    matched.map((s) => s.targetPatternId),
    ['pat-A', 'pat-B', 'pat-A', 'pat-C', 'pat-B', 'pat-A']
  );

  // Vérifier également l'appariement filtré sur le rôle Puxador ([A, A, C, A])
  const matchedPux = matchDetectedSlicesToConductorSlots({
    segments: slices.slice(0, 4),
    patterns: project.patterns,
    slots: project.slots,
    roleFilter: 'puxador',
    bpm: project.bpm,
    pcm,
    sampleRate,
  });
  assert.deepEqual(
    matchedPux.map((s) => s.targetPatternId),
    ['pat-A', 'pat-A', 'pat-C', 'pat-A']
  );
});

test('2. Pré-sélection anti-saturation/troncature, bascule manuelle & garantie slicerBatchAssigner', () => {
  const project = makeRepeatedTourProject();
  const { pcm, slices } = makeRepeatedTourMasterPcm();
  const sampleRate = 44100;

  const matched = matchDetectedSlicesToConductorSlots({
    segments: slices,
    patterns: project.patterns,
    slots: project.slots,
    roleFilter: 'all',
    bpm: project.bpm,
    pcm,
    sampleRate,
  });

  const analysis = analyzeSliceRepetitions({
    segments: matched,
    patterns: project.patterns,
    pcm,
    sampleRate,
    bpm: project.bpm,
  });

  // pat-A : seg-0 (propre) bat seg-2 (saturé >= -0.5 dBFS) et seg-5 (tronqué)
  assert.equal(analysis.winningSliceByPatternId['pat-A'], 'seg-0');
  assert.equal(analysis.bySegmentId['seg-2'].quality.isClipped, true);
  assert.equal(analysis.bySegmentId['seg-5'].quality.isTruncated, true);
  // pat-B : seg-4 (propre) bat seg-1 (saturé >= -0.5 dBFS)
  assert.equal(analysis.winningSliceByPatternId['pat-B'], 'seg-4');
  assert.equal(analysis.bySegmentId['seg-1'].quality.isClipped, true);
  assert.equal(analysis.effectiveAssignCount, 3);

  // Bascule manuelle de pat-A vers seg-2 + marquage d'une tranche hors-tour ('ignored')
  const withIgnored = matched.map((s) => (s.id === 'seg-5' ? { ...s, targetPatternId: 'ignored' } : s));
  const manualSwitch = applyWinningTakeSelection(withIgnored, 'pat-A', 'seg-2');
  const selected = selectWinningSegmentsForBatchAssign(manualSwitch, project.patterns, pcm, sampleRate, project.bpm);
  assert.deepEqual(selected.map((s) => s.id), ['seg-2', 'seg-3', 'seg-4']);

  // Garantie slicerBatchAssigner : seul seg-0 (puisque matched remet seg-0 gagnant) est écrit sur pat-A, jamais écrasé par seg-2/seg-5
  const batchRes = executeBatchAssign({
    project,
    masterPCM: pcm,
    sampleRate,
    segments: matched,
  });
  assert.equal(batchRes.processedCount, 3);
  const assignedPatA = batchRes.updatedProject.patterns.find((p) => p.id === 'pat-A')!;
  const assignedPatB = batchRes.updatedProject.patterns.find((p) => p.id === 'pat-B')!;
  // Vérifier que pat-A porte la prise propre seg-0 (amp ~0.40) dans sa fenêtre trimStart..trimEnd, et non seg-2 (amp ~0.98)
  const trimPeak = (pat: typeof assignedPatA) => {
    const rec = pat.recordingResult!;
    const i0 = Math.max(0, Math.floor((pat.trimStartSec ?? 0) * rec.sampleRate));
    const i1 = Math.min(rec.pcm.length, Math.ceil((pat.trimEndSec ?? rec.pcm.length / rec.sampleRate) * rec.sampleRate));
    let pk = 0;
    for (let i = i0; i < i1; i++) pk = Math.max(pk, Math.abs(rec.pcm[i]));
    return pk;
  };
  const peakA = trimPeak(assignedPatA);
  const peakB = trimPeak(assignedPatB);
  assert.ok(peakA < 0.6, `pat-A doit contenir seg-0 non saturé (peak=${peakA.toFixed(2)})`);
  assert.ok(peakB < 0.6, `pat-B doit contenir seg-4 non saturé (peak=${peakB.toFixed(2)})`);
});

test('3. États exacts tripleSyncStatusHelper & avancement par phrase', () => {
  const proj = makeRepeatedTourProject();
  const emptyStatus = computeTripleSyncStatus(proj, 'fr');
  assert.equal(emptyStatus.organizador.state, 'ready');
  assert.equal(emptyStatus.organizador.grammarVersion, 2);
  assert.equal(emptyStatus.vocalPack.state, 'incomplete');
  assert.equal(emptyStatus.sequenciador.state, 'incomplete');

  const fakePcm = new Float32Array(44100);
  const populated: typeof proj = {
    ...proj,
    organizadorSyncedAt: Date.now(),
    vocalPackSyncedAt: Date.now(),
    sequenciadorSyncedAt: Date.now(),
    toadaMeta: { id: 'doc-real-123', lienSequenceurId: 'preset-real-456', cantadorValidated: true },
    patterns: proj.patterns.map((p, idx) => ({
      ...p,
      recordingResult: { pcm: fakePcm, sampleRate: 44100, t1OffsetSec: 0.15, recordedBpm: 90 },
      t1OffsetSec: 0.15,
      trimEndSec: 1.0,
      hasCanonicalAlignment: true,
      mainSteps: [{ stepIndex: 0, active: true, isTie: false, note: 'A3', midiNumber: 57, syllable: 'ba', velocity: 0.9, decay: 1 }],
      vocalSyllableAnchors: [{ stepIndex: 0, audioStartSec: 0.02, pCenterSec: 0.08, consonantHeadRatio: 0.2 }],
      stepStatus: { recorded: true, trimmed: true, rhythmValidated: true, notesValidated: idx === 0 },
    })),
  };

  const fullStatus = computeTripleSyncStatus(populated, 'fr');
  assert.equal(fullStatus.organizador.state, 'synced');
  assert.equal(fullStatus.organizador.documentId, 'doc-real-123');
  assert.equal(fullStatus.organizador.officialBpm, 90);
  assert.equal(fullStatus.vocalPack.state, 'synced');
  assert.equal(fullStatus.vocalPack.readyAudioCount, 3);
  assert.equal(fullStatus.vocalPack.anchorsReadyCount, 3);
  assert.equal(fullStatus.sequenciador.state, 'synced');
  assert.equal(fullStatus.sequenciador.isLinked, true);

  const rows = computePhraseProgressRows(populated);
  assert.equal(rows[0].isMelodyValidated, true);
  assert.equal(rows[1].isMelodyValidated, false);
  const nextUnvalidated = findNextUnvalidatedAudioPattern(populated, 'pat-A');
  assert.equal(nextUnvalidated?.pattern.id, 'pat-B');
  assert.equal(nextUnvalidated?.displayIndex, 2);
});

test('4. Parité 1:1 FR / PT-BR, zéro terme interdit et zéro emoji décoratif', () => {
  const frKeys = Object.keys(translationsFr).sort();
  const brKeys = Object.keys(translationsBr).sort();
  assert.deepEqual(frKeys, brKeys);

  const forbiddenTermRe = /\bIA\b|\bAI\b|Intelligence\s+Artificielle|Intelig[êé]ncia\s+Artificial|Machine\s+Learning|\b\x42ateria\b/i;
  const emojiRe = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;

  const filesToAudit = [
    'src/i18n/lot11aStudioTriageTranslationsFr.ts',
    'src/i18n/lot11aStudioTriageTranslationsBr.ts',
    'src/components/livret-prise/CabinePuxadorReminderBar.tsx',
    'src/components/livret-structure/PhraseProgressDashboard.tsx',
    'src/components/livret-structure/PhraseStateBadge.tsx',
    'src/components/livret-structure/TripleSyncSummaryPanel.tsx',
    'src/components/livret-structure/TripleSyncTargetBadge.tsx',
    'src/components/livret-melodia/MelodiaNextStepFooter.tsx',
    'src/components/slicer/SlicerRepetitionTriageBanner.tsx',
    'src/components/slicer/SlicerSegmentRow.tsx',
    'src/utils/slicerAcousticScoring.ts',
    'src/utils/slicerConductorMatcher.ts',
    'src/utils/slicerRepetitionTriageHelper.ts',
    'src/utils/tripleSyncStatusHelper.ts',
    'src/utils/phraseProgressHelper.ts',
  ];

  for (const rel of filesToAudit) {
    const content = fs.readFileSync(path.resolve(rel), 'utf8');
    assert.equal(forbiddenTermRe.test(content), false, `Terme interdit dans ${rel}`);
    assert.equal(emojiRe.test(content), false, `Emoji Unicode décoratif interdit dans ${rel}`);
  }
});
