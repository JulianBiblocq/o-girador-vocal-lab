/**
 * lot8eConductorCopyAndExportIntegrity.test.ts
 * Batterie de validation Lot 8e :
 * 1) Invariance Repère A vs Repère B (0.0 ms), coupe liée post-T1 (+0.412 s), anacrouse 2T & slicePatternPcm,
 * 2) Copie modulaire & miroir Puxador -> Coro (pack cloné, backup JSON, RMS 0.0 dB, T1 égal, 0 double pitch-shift),
 * 3) Alternance Question -> Réponse sur 12 slots (De Norte a Sul) & superposition réservée aux Tutti explicites,
 * 4) Protection recordedBpm (88 BPM) & WSOLA 0 cent sans varispeed (+77c) ni collision dans fullSongWavExporter,
 * 5) Reconnaissance Sûr ('high') dans takeRecoveryMatcher pour [CORO] Negro (9.11 s, 2M + Ana, T1 = 2.73 s).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createDefaultToadaProject,
  createDefaultVocalPattern,
} from '../../types/toadaProject.types';
import { resolvePatternPlaybackBuffer, resolvePatternRecordedBpm } from '../../utils/patternAudioGeometry';
import { slicePatternPcm } from '../../services/toadaPublishHelpers';
import { copyPatternElements } from '../../utils/patternModularCopier';
import { injectSourceIntoTargetPattern } from '../../utils/patternMirrorHelper';
import { buildProjectBackupPayload } from '../../utils/patternTakeHydrator';
import { buildToadaPack } from '../../utils/toadaPackExporter';
import { buildPatternsAndSlotsFromSegments } from '../../utils/sheetSlotBuilder';
import { parseToadaDocument } from '../../utils/toadaSheetParser';
import { normalizeToadaDoc } from '../../utils/toadaDocNormalizer';
import { applySequenciadorBpmBackToProject } from '../../utils/sequenciadorPresetBuilder';
import { renderFullSongPcm } from '../../utils/fullSongWavExporter';
import { matchTakesToPatterns } from '../../utils/takeRecoveryMatcher';
import { phaseBRecoveryTranslationsFr } from '../../i18n/phaseBRecoveryTranslationsFr';
import {
  DE_NORTE_A_SUL_RAW_TXT,
  LOT8E_TEST_SR,
  buildCoroNegroRecoveryFixture,
  buildRecordedPattern,
  computeRmsDbfs,
  decodeWavBase64Mono,
  makeHarmonicVoice,
  medianVoicedMidi,
} from './lot8eTestFixtures';

test('Test 1 — Invariance Repère A vs Repère B (0.0 ms) sur coupe liée post-T1 (+0.412 s), anacrouse 2T et slicePatternPcm', () => {
  const linkedPostT1 = buildRecordedPattern({
    id: 'pat-estrela',
    name: 'Estrela',
    role: 'puxador',
    bpm: 88,
    hasAnacrusis: false,
    measuresCount: 1,
    f0Hz: 220,
    frameAT1: 1.0,
    frameATrimStart: 1.412,
    frameATrimEnd: 3.4,
    rawAmplitude: 0.05,
  });

  const frameB = resolvePatternPlaybackBuffer(linkedPostT1, 88);
  const frameA = resolvePatternPlaybackBuffer(linkedPostT1, 88, { forceRawRecordingFrame: true });
  const frameBLegacy = resolvePatternPlaybackBuffer({ ...linkedPostT1, pack: null }, 88);

  assert.ok(frameB && frameA && frameBLegacy);
  assert.equal(frameB.coordSystem, 'clean_pack');
  assert.equal(frameA.coordSystem, 'raw_recording');
  assert.equal(frameBLegacy.coordSystem, 'clean_pack');
  assert.ok(Math.abs(frameB.offsetFromT1Sec - 0.412) < 1e-6);
  assert.ok(Math.abs(frameA.offsetFromT1Sec - 0.412) < 1e-6);
  assert.ok(Math.abs(frameBLegacy.offsetFromT1Sec - 0.412) < 1e-6);
  assert.ok(Math.abs(frameB.offsetFromT1Sec - frameA.offsetFromT1Sec) < 1e-6);

  // Priorité au cleanPCM normalisé (-16 dBFS) plutôt que rec.pcm brut faible
  const rmsB = computeRmsDbfs(frameB.pcm, frameB.trimStartSec + 0.05, frameB.trimEndSec - 0.05);
  const rmsA = computeRmsDbfs(frameA.pcm, frameA.trimStartSec + 0.05, frameA.trimEndSec - 0.05);
  assert.ok(rmsB > rmsA + 5, `Repère B normalisé attendu plus fort (${rmsB.toFixed(1)} vs ${rmsA.toFixed(1)} dBFS)`);

  // slicePatternPcm : silence de tête numérique exact de 0.412 s et exportedT1OffsetSec === 0
  const sliced = slicePatternPcm(
    frameB.pcm,
    frameB.sampleRate,
    frameB.t1OffsetSec,
    frameB.trimStartSec,
    frameB.trimEndSec
  );
  assert.equal(sliced.exportedT1OffsetSec, 0);
  assert.equal(sliced.startOffsetSec, 0);
  const silenceCount = Math.round(0.412 * LOT8E_TEST_SR);
  let maxHeadAmp = 0;
  for (let i = 0; i < silenceCount; i++) {
    maxHeadAmp = Math.max(maxHeadAmp, Math.abs(sliced.slicedPcm[i]));
  }
  assert.equal(maxHeadAmp, 0, 'Silence numérique exact attendu avant 0.412 s');
  assert.ok(Math.abs(sliced.slicedPcm[silenceCount + Math.round(0.02 * LOT8E_TEST_SR)]) > 0.02);

  // Cas rawT1OffsetSec < 0 : padSamples === round((safeStart - rawT1) * sampleRate)
  const negSliced = slicePatternPcm(makeHarmonicVoice(1.0, 220, 0.3), LOT8E_TEST_SR, -0.2, 0.1, 0.9);
  assert.equal(negSliced.exportedT1OffsetSec, 0);
  assert.equal(negSliced.slicedPcm[Math.round(0.3 * LOT8E_TEST_SR) - 1], 0);

  // Anacrouse 2T : invariance 0.0 ms entre Repère A et Repère B
  const beatDur = 60 / 88;
  const anacPat = buildRecordedPattern({
    id: 'pat-negro',
    name: 'Negro',
    role: 'puxador',
    bpm: 88,
    hasAnacrusis: true,
    measuresCount: 2,
    f0Hz: 220,
    frameAT1: 2.9,
    frameATrimStart: 2.9 - 2 * beatDur,
    frameATrimEnd: 2.9 + 8 * beatDur,
  });
  const anaB = resolvePatternPlaybackBuffer(anacPat, 88)!;
  const anaA = resolvePatternPlaybackBuffer(anacPat, 88, { forceRawRecordingFrame: true })!;
  assert.ok(Math.abs(anaB.offsetFromT1Sec - anaA.offsetFromT1Sec) < 1e-6);
  const anaSliced = slicePatternPcm(anaB.pcm, anaB.sampleRate, anaB.t1OffsetSec, anaB.trimStartSec, anaB.trimEndSec);
  assert.ok(Math.abs(anaSliced.exportedT1OffsetSec - 2 * beatDur) < 1e-4);
});

test('Test 2 — Copie modulaire & miroir Puxador -> Coro : pack cloné, backup JSON, RMS 0.0 dB, T1 égal & zéro double pitch-shift', () => {
  const pux = buildRecordedPattern({
    id: 'pux-1',
    name: 'Mais',
    role: 'puxador',
    bpm: 88,
    hasAnacrusis: false,
    measuresCount: 1,
    f0Hz: 220,
    frameAT1: 0.9,
    frameATrimStart: 1.25,
    frameATrimEnd: 3.4,
  });
  // Simule un ancien correctedAudioSamples déjà transposé (+2 st) et un phraseTuningCents obsolète
  pux.correctedAudioSamples = makeHarmonicVoice(
    pux.rawAudioSamples!.length / LOT8E_TEST_SR,
    220 * Math.pow(2, 2 / 12),
    0.2
  );
  pux.phraseTuningCents = -25;

  const copiedCoro = copyPatternElements(pux, createDefaultVocalPattern('coro', 'Mais Coro', 1, 88, 'A3'), {
    audio: true,
    midi: true,
    rhythm: true,
    syllables: true,
  });
  const mirroredCoro = injectSourceIntoTargetPattern(pux, createDefaultVocalPattern('coro', 'Mais Miroir', 1, 88, 'A3'));

  for (const coro of [copiedCoro, mirroredCoro]) {
    assert.ok(coro.pack && coro.pack !== pux.pack);
    assert.equal(coro.pack!.metadata.bpm, 88);
    assert.deepEqual(coro.pack!.audio.trim, pux.pack!.audio.trim);
    assert.ok(coro.pack!.audio.audioBase64 && coro.pack!.audio.audioBase64.length > 100);
    assert.equal(coro.correctedAudioSamples, null);
    assert.equal(coro.phraseTuningCents, undefined);
    assert.equal(coro.recordedBpm, 88);
    assert.equal(coro.recordingResult?.t1OffsetSec, pux.recordingResult?.t1OffsetSec);
    assert.equal(coro.recordingResult?.recordedBpm, 88);
    assert.notStrictEqual(coro.rawAudioSamples, pux.rawAudioSamples);

    const resPux = resolvePatternPlaybackBuffer(pux, 88, { allowCorrected: false })!;
    const resCoro = resolvePatternPlaybackBuffer(coro, 88, { allowCorrected: false })!;
    const rmsPux = computeRmsDbfs(resPux.pcm, resPux.trimStartSec, resPux.trimEndSec);
    const rmsCoro = computeRmsDbfs(resCoro.pcm, resCoro.trimStartSec, resCoro.trimEndSec);
    assert.ok(Math.abs(rmsPux - rmsCoro) < 1e-4);
  }

  const project = createDefaultToadaProject();
  project.bpm = 88;
  project.transpositionSemitones = 2;
  project.sungScaleRoot = 'A';
  project.sungScaleMode = 'natural_minor';
  project.patterns = [pux, copiedCoro];
  project.slots = [
    { slotId: 's1', puxadorPatternId: pux.id, coroPatternId: null },
    { slotId: 's2', puxadorPatternId: null, coroPatternId: copiedCoro.id },
  ];

  const backup = buildProjectBackupPayload(project);
  assert.ok(backup.patterns[1].pack?.audio?.audioBase64, 'audioBase64 préservé dans la sauvegarde JSON');

  const exported = buildToadaPack(project);
  assert.equal(exported.patterns[0].t1OffsetSec, exported.patterns[1].t1OffsetSec);
  const decPux = decodeWavBase64Mono(exported.patterns[0].audioBase64!);
  const decCoro = decodeWavBase64Mono(exported.patterns[1].audioBase64!);
  const midiPux = medianVoicedMidi(decPux.pcm, decPux.sampleRate);
  const midiCoro = medianVoicedMidi(decCoro.pcm, decCoro.sampleRate);
  assert.ok(Math.abs((midiPux - 57) * 100 - 200) < 25, 'Puxador à +200c (zéro double shift)');
  assert.ok(Math.abs((midiCoro - 57) * 100 - 200) < 25, 'Coro à +200c (zéro double shift)');
});

test('Test 3 — sheetSlotBuilder : De Norte a Sul génère 12 slots séquentiels Appel -> Réponse, Tutti explicite superpose', () => {
  const doc = normalizeToadaDoc('de-norte-a-sul', {
    id: 'de-norte-a-sul',
    titre: 'De Norte a Sul',
    bpmDefaut: 88,
    signature: '4/4',
    grammarVersion: 2,
    rawTxtCode: DE_NORTE_A_SUL_RAW_TXT,
    parolesOriginales: '',
  });
  const parsed = parseToadaDocument(doc, 'puxador');
  const built = buildPatternsAndSlotsFromSegments(parsed.segments, 88, false);
  assert.equal(built.patterns.length, 12);
  assert.equal(built.slots.length, 12);
  assert.equal(built.slots.some((s) => Boolean(s.puxadorPatternId && s.coroPatternId)), false);

  const tuttiBuilt = buildPatternsAndSlotsFromSegments(
    [{ role: 'puxador', text: 'Salve o baque', measuresCount: 1, isSimultaneousTutti: true }],
    88,
    false
  );
  assert.equal(tuttiBuilt.slots.length, 1);
  assert.ok(tuttiBuilt.slots[0].puxadorPatternId && tuttiBuilt.slots[0].coroPatternId);
});

test('Test 4 — Protection recordedBpm (88 BPM) & WSOLA 0 cent sans varispeed (+77c) ni collision dans fullSongWavExporter', () => {
  const pux = buildRecordedPattern({
    id: 'pux-88',
    name: 'Puxador 88',
    role: 'puxador',
    bpm: 88,
    hasAnacrusis: false,
    measuresCount: 1,
    f0Hz: 220,
    frameAT1: 0.5,
    frameATrimStart: 0.5,
    frameATrimEnd: 2.9,
  });
  const coro = copyPatternElements(pux, createDefaultVocalPattern('coro', 'Coro 88', 1, 88, 'A3'), {
    audio: true,
    midi: true,
    rhythm: true,
    syllables: true,
  });

  const proj88 = createDefaultToadaProject();
  proj88.bpm = 88;
  proj88.patterns = [pux, coro];
  proj88.slots = [
    { slotId: 'slot-1', puxadorPatternId: pux.id, coroPatternId: null },
    { slotId: 'slot-2', puxadorPatternId: null, coroPatternId: coro.id },
  ];

  // 4a. Passage au tempo maître Sequenciador (92 BPM) tout en préservant recordedBpm = 88 sur l'audio
  const synced = applySequenciadorBpmBackToProject(proj88, 92, 'preset-de-norte');
  assert.equal(synced.bpm, 92);
  assert.equal(synced.toadaMeta?.bpmDefaut, 92);
  assert.equal(synced.toadaMeta?.lienSequenceurId, 'preset-de-norte');
  assert.equal(synced.patterns[0].bpm, 92);
  assert.equal(synced.patterns[0].recordedBpm, 88);
  assert.equal(synced.patterns[0].pack?.metadata.bpm, 88);
  assert.equal(resolvePatternRecordedBpm(synced.patterns[0], synced.bpm), 88);

  // 4b. Changement volontaire de project.bpm = 92 : WSOLA 0 cent, 0 écart Puxador/Coro, 0 collision
  const render88 = renderFullSongPcm(proj88);
  const render92 = renderFullSongPcm({ ...proj88, bpm: 92 });
  assert.equal(render88.leadInMeasures, 0);
  assert.equal(render92.leadInMeasures, 0);
  const [plPux, plCoro] = render92.slotPlacements;
  assert.equal(plPux.usedWsola, true);
  assert.equal(plCoro.usedWsola, true);
  assert.ok(plCoro.audioStartSec >= plPux.audioEndSec - 0.01);

  const sliceMid = (buf: Float32Array, sr: number, s0: number, s1: number) =>
    buf.subarray(Math.round((s0 + 0.15) * sr), Math.round((s1 - 0.15) * sr));
  const origMidi = medianVoicedMidi(
    sliceMid(render88.pcm, render88.sampleRate, render88.slotPlacements[0].audioStartSec, render88.slotPlacements[0].audioEndSec),
    render88.sampleRate
  );
  const pux92Midi = medianVoicedMidi(sliceMid(render92.pcm, render92.sampleRate, plPux.audioStartSec, plPux.audioEndSec), render92.sampleRate);
  const coro92Midi = medianVoicedMidi(sliceMid(render92.pcm, render92.sampleRate, plCoro.audioStartSec, plCoro.audioEndSec), render92.sampleRate);
  assert.ok(Math.abs((pux92Midi - origMidi) * 100) < 10);
  assert.ok(Math.abs((coro92Midi - pux92Midi) * 100) < 2);
});

test('Test 5 — takeRecoveryMatcher : [CORO] Negro (9.11 s cleanPCM, 2M + Ana, T1 = 2.73 s @ 88 BPM) reconnu Sûr', () => {
  const { ctx, inv } = buildCoroNegroRecoveryFixture();
  const proposals = matchTakesToPatterns(ctx, inv);
  assert.equal(proposals.length, 1);
  assert.equal(proposals[0].confidence, 'high');
  assert.equal(phaseBRecoveryTranslationsFr.recoveryBadgeHigh, 'Sûr');
  assert.deepEqual(proposals[0].warnings, []);
  assert.ok(Math.abs(proposals[0].checks.deltaPct) < 1);
});
