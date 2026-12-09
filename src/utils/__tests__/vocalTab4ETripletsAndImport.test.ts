/**
 * vocalTab4ETripletsAndImport.test.ts
 * Tests unitaires Cantador — Triolets dans la Tablature 4 Étages remplie, gabarits vierges A4,
 * import optique manuscrit (`CHANT-TAB-4E`, `CHANT-NOTES`, `CHANT-RYTHME`) et publication Cloud/Light Pack.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  extractMeasureTabModel,
  renderFilledVocalTabPortraitHTML,
} from '../vocal-score/filledVocalTabRenderer';
import type { ScoreStepLike } from '../vocal-score/stepsToTwoStaffMeasures';
import { renderVocalSheetTab4EHTML } from '../vocal-paper/vocalSheetTab4ETemplate';
import { renderVocalSheetInstructionsHTML } from '../vocal-paper/vocalSheetInstructionsTemplate';
import { renderVocalSheetNotesHTML } from '../vocal-paper/vocalSheetNotesTemplate';
import { renderVocalSheetRhythmHTML } from '../vocal-paper/vocalSheetRhythmTemplate';
import { parseAndNormalizeOpticalBatchJson } from '../vocal-paper/vocalPaperOpticalService';
import { buildVocalPaperOpticalSystemPrompt } from '../vocal-paper/vocalPaperOpticalPrompt';
import { buildStepsAndLyricsFromScannedBlock } from '../vocal-paper/vocalPaperToProjectConverter';
import { buildLightweightToadaScorePack } from '../../services/lightToadaPackPublisher';
import { buildSequencerToadaPackDocument } from '../../services/cloudToadaPublisher';
import { assertNoUndefinedDeep, makeDeNorteASulTwelvePatternsProject } from './firestorePublishFixtures';

function mkSilent(stepIndex: number, extra: Partial<ScoreStepLike> = {}): ScoreStepLike {
  return { stepIndex, active: false, isTie: false, midiNumber: 0, note: '', syllable: '', ...extra };
}

function mkNote(stepIndex: number, midiNumber: number, note: string, syllable: string, extra: Partial<ScoreStepLike> = {}): ScoreStepLike {
  return { stepIndex, active: true, isTie: false, midiNumber, note, syllable, ...extra };
}

function buildDeNorteAnacrusisTripletProject() {
  // Ana. • PUX : T1 (indices 8..11) = Ne-gro en binaire 2-4 (`0 | Ne (2) | gro (1)`),
  //              T2 (indices 12..15) = vem-de-Lu en triolet ³(1-2-3) + 4e pas technique 'unused'.
  const anaSteps = Array.from({ length: 16 }, (_, s) => mkSilent(s));
  anaSteps[9] = mkNote(9, 62, 'D4', 'Ne-');
  anaSteps[10] = { stepIndex: 10, active: true, isTie: true, midiNumber: 62, note: '───', syllable: '' };
  anaSteps[11] = mkNote(11, 62, 'D4', 'gro');
  anaSteps[12] = mkNote(12, 60, 'C4', 'vem', { tripletSlot: 1 });
  anaSteps[13] = mkNote(13, 60, 'C4', 'de', { tripletSlot: 2 });
  anaSteps[14] = mkNote(14, 58, 'Bb3', 'Lu-', { tripletSlot: 3 });
  anaSteps[15] = mkSilent(15, { tripletSlot: 'unused' });

  const mainSteps = Array.from({ length: 16 }, (_, s) => mkSilent(s));
  mainSteps[0] = mkNote(0, 57, 'A3', 'an-');
  mainSteps[2] = mkNote(2, 57, 'A3', 'da');

  return {
    id: 'dns-triplet-tab4e',
    title: 'De Norte a Sul',
    bpm: 92,
    timeSignature: '4/4',
    troupeKey: 'Ré Mineur',
    patterns: [
      {
        id: 'p-ana',
        role: 'puxador',
        measuresCount: 1,
        hasAnacrusis: true,
        stepsInTroupeKey: true,
        anacrusisSteps: anaSteps,
        mainSteps,
        lyrics: 'Negro vem de Luanda',
      },
    ],
    slots: [{ slotId: 's1', puxadorPatternId: 'p-ana', coroPatternId: null, advanceMeasures: 1 }],
  };
}

function extractRowCells(tableHtml: string, rowKey: string): string[] {
  const rowMatch = tableHtml.match(new RegExp(`<tr data-tab-row="${rowKey}">([\\s\\S]*?)<\\/tr>`));
  assert.ok(rowMatch, `Ligne ${rowKey} introuvable dans le tableau HTML`);
  return [...rowMatch[1].matchAll(/<td[^>]*>([^<]*)<\/td>/g)].slice(1).map((m) => m[1]);
}

test('1. Tablature 4 Étages remplie sur Ana. • PUX de "De Norte a Sul" (T1 binaire 1|2|1 + T2 triolet 1|1|1 sans 0 fantôme)', () => {
  const proj = buildDeNorteAnacrusisTripletProject();
  const { html } = renderFilledVocalTabPortraitHTML(proj, { notation: 'letters', lang: 'fr' });

  const anaTableMatch = html.match(/<table data-measure-label="Ana\." data-role="PUX"[\s\S]*?<\/table>/);
  assert.ok(anaTableMatch, 'Le tableau Ana. • PUX doit être présent');
  const anaTable = anaTableMatch[0];

  assert.ok(anaTable.includes('data-beat="1" data-triplet="false"'), 'T1 doit être un temps binaire');
  assert.ok(anaTable.includes('data-beat="2" data-triplet="true"') && anaTable.includes('T2 • (3)'), 'T2 doit afficher l\'en-tête triolet T2 • (3)');

  const subdivs = extractRowCells(anaTable, 'subdiv');
  const notes = extractRowCells(anaTable, 'notes');
  const syls = extractRowCells(anaTable, 'syllables');

  assert.deepEqual(subdivs, ['1', '2', '1', '1', '1', '1'], 'T1 = 1|2|1 (somme 4) et T2 = exactement 3 colonnes 1|1|1 (somme 3)');
  assert.deepEqual(notes, ['0', 'D', 'D', 'C', 'C', 'Bb3'], 'Aucune note 0 fantôme en fin de T2');
  assert.deepEqual(syls, ['0', 'Ne', 'gro', 'vem', 'de', 'Lu'], 'Aucune syllabe 0 fantôme après Lu');
});

test('2. Tablature 4 Étages — silence initial triolet, tenue interne 2|1 et soudures inter-temps 1/1 & 4/3', () => {
  // T1: silence initial `_ Trou - xe'a` ; T2: tenue interne `2 | 1` ; T3 (triolet) -> T4 (binaire) soudé `1/1`.
  const steps = Array.from({ length: 16 }, (_, i) => mkSilent(i));
  steps[0] = mkSilent(0, { tripletSlot: 1 });
  steps[1] = mkNote(1, 53, 'F3', 'Trou-', { tripletSlot: 2 });
  steps[2] = mkNote(2, 53, 'F3', "xe'a", { tripletSlot: 3 });
  steps[3] = mkSilent(3, { tripletSlot: 'unused' });

  steps[4] = mkNote(4, 60, 'C4', 'Vem', { tripletSlot: 1 });
  steps[5] = { stepIndex: 5, active: true, isTie: true, midiNumber: 60, note: '───', syllable: '', tripletSlot: 2 };
  steps[6] = mkNote(6, 58, 'Bb3', 'Lu', { tripletSlot: 3 });
  steps[7] = mkSilent(7, { tripletSlot: 'unused' });

  steps[8] = mkNote(8, 60, 'C4', 'a', { tripletSlot: 1 });
  steps[9] = mkNote(9, 60, 'C4', 'b', { tripletSlot: 2 });
  steps[10] = mkNote(10, 62, 'D4', 'c', { tripletSlot: 3 });
  steps[11] = mkSilent(11, { tripletSlot: 'unused' });
  steps[12] = { stepIndex: 12, active: true, isTie: true, midiNumber: 62, note: '───', syllable: '' };
  steps[13] = mkNote(13, 64, 'E4', 'd');
  steps[14] = { stepIndex: 14, active: true, isTie: true, midiNumber: 64, note: '───', syllable: '' };
  steps[15] = { stepIndex: 15, active: true, isTie: true, midiNumber: 64, note: '───', syllable: '' };

  const model = extractMeasureTabModel(steps, 4, 2, 'letters', 'fr', false);
  assert.deepEqual(model.beatIsTriplet, [true, true, true, false]);
  assert.deepEqual(model.events.map((e) => e.subdivCode), ['1', '1', '1', '2', '1', '1', '1', '1/1', '3']);
  assert.deepEqual(model.events.map((e) => e.noteCode), ['0', 'F3', 'F3', 'C', 'Bb3', 'C', 'C', 'D', 'E']);
  assert.deepEqual(model.events.map((e) => e.syllableCode), ['0', 'Trou-', "xe'a", 'Vem', 'Lu', 'a', 'b', 'c', 'd']);
  assert.equal(model.events.reduce((acc, e) => acc + e.spanUnits, 0), 48, 'Total des unités LCM(3,4) = 4 temps × 12');

  // Binaire complet (4) soudé vers triolet complet (3) => `4/3`
  const weldSteps = Array.from({ length: 8 }, (_, i) => mkSilent(i));
  weldSteps[0] = mkNote(0, 60, 'C4', 'Ô');
  for (let k = 1; k < 4; k++) weldSteps[k] = { stepIndex: k, active: true, isTie: true, midiNumber: 60, note: '───', syllable: '' };
  for (let k = 0; k < 3; k++) weldSteps[4 + k] = { stepIndex: 4 + k, active: true, isTie: true, midiNumber: 60, note: '───', syllable: '', tripletSlot: (k + 1) as 1 | 2 | 3 };
  weldSteps[7] = mkSilent(7, { tripletSlot: 'unused' });
  const weldModel = extractMeasureTabModel(weldSteps, 2, 0, 'letters', 'fr', false);
  assert.deepEqual(weldModel.beatIsTriplet, [false, true]);
  assert.deepEqual(weldModel.events.map((e) => e.subdivCode), ['4/3']);
  assert.equal(weldModel.events[0].spanUnits, 24);
});

test('3. Import manuscrit vocalPaperToProjectConverter — CHANT-TAB-4E ([1,1,1], [2,1]) et CHANT-NOTES (┌ 3 ┐) -> vrais tripletSlot', () => {
  // Cas A : CHANT-TAB-4E via tableau `beats` avec [1, 1, 1] et [2, 1] (somme = 3 sans même exiger isTriplet: true)
  const tab4eRes = buildStepsAndLyricsFromScannedBlock({
    code: 'P1',
    sheetCode: 'CHANT-TAB-4E',
    rhythmOnlyMode: false,
    beats: [
      { beatNumber: 1, subdivisions: [1, 1, 1], notes: ['C4', 'C4', 'Bb3'], syllables: ['VEM', 'DE', 'LU'] },
      { beatNumber: 2, subdivisions: [2, 1], notes: ['C4', 'Bb3'], syllables: ['VEM', 'LU'] },
    ],
    mainCells: [],
  });

  // Temps 1 : [1, 1, 1] -> tripletSlot 1, 2, 3, 'unused'
  assert.deepEqual(tab4eRes.mainSteps.slice(0, 4).map((s) => s.tripletSlot), [1, 2, 3, 'unused']);
  assert.deepEqual(tab4eRes.mainSteps.slice(0, 4).map((s) => s.active), [true, true, true, false]);
  assert.deepEqual(tab4eRes.mainSteps.slice(0, 3).map((s) => s.midiNumber), [60, 60, 58]);
  assert.deepEqual(tab4eRes.mainSteps.slice(0, 3).map((s) => s.syllable), ['Vem', 'de', 'lu']);
  assert.equal(tab4eRes.mainSteps[3].isTie, false);
  assert.equal(tab4eRes.mainSteps[3].syllable, '');

  // Temps 2 : [2, 1] -> tripletSlot 1 (onset), 2 (isTie), 3 (onset), 'unused' (inactive)
  assert.deepEqual(tab4eRes.mainSteps.slice(4, 8).map((s) => s.tripletSlot), [1, 2, 3, 'unused']);
  assert.deepEqual(tab4eRes.mainSteps.slice(4, 8).map((s) => s.active), [true, true, true, false]);
  assert.deepEqual(tab4eRes.mainSteps.slice(4, 8).map((s) => Boolean(s.isTie)), [false, true, false, false]);
  assert.equal(tab4eRes.mainSteps[7].syllable, '');

  // Cas B : CHANT-TAB-4E via chaînes plates (`subdivisionLine: "1 2 1 | 1 1 1"`)
  const flatRes = buildStepsAndLyricsFromScannedBlock({
    code: 'P2',
    sheetCode: 'CHANT-TAB-4E',
    rhythmOnlyMode: false,
    beatNumbers: [1, 2, 3, 4],
    subdivisionLine: '1 2 1 | 1 1 1',
    notesLine: '0 D4 D4 | C4 C4 Bb3',
    syllablesLine: '0 NE- GRO | VEM DE LU',
    mainCells: [],
  });
  assert.deepEqual(flatRes.mainSteps.slice(0, 4).map((s) => s.tripletSlot), [undefined, undefined, undefined, undefined]);
  assert.deepEqual(flatRes.mainSteps.slice(4, 8).map((s) => s.tripletSlot), [1, 2, 3, 'unused']);
  assert.equal(flatRes.mainSteps[7].active, false);

  // Cas C : CHANT-NOTES coiffé de `┌ 3 ┐` sur le 2e temps -> jamais rabattu sur 3 doubles-croches binaires !
  const notesTriplet = buildStepsAndLyricsFromScannedBlock({
    code: 'P3',
    sheetCode: 'CHANT-NOTES-1M',
    rhythmOnlyMode: false,
    beatNumbers: [1, '2 ┌3┐', 3, 4, null, null, null, null],
    cells: [
      { stepIndex: 4, durationSteps: 1, syllable: 'VEM', pitchKey: 'C', octaveShift: 0 },
      { stepIndex: 5, durationSteps: 1, syllable: 'DE', pitchKey: 'C', octaveShift: 0 },
      { stepIndex: 7, durationSteps: 1, syllable: 'LU', pitchKey: 'Bb', octaveShift: 0 },
    ],
    mainCells: [],
  });
  assert.deepEqual(notesTriplet.mainSteps.slice(4, 8).map((s) => s.tripletSlot), [1, 2, 3, 'unused']);
  assert.deepEqual(notesTriplet.mainSteps.slice(4, 8).map((s) => s.active), [true, true, true, false]);
  assert.deepEqual(notesTriplet.mainSteps.slice(4, 7).map((s) => s.syllable), ['Vem', 'de', 'lu']);

  // Cas D : parseAndNormalizeOpticalBatchJson préserve `beats`, `tripletBeats`, `beatNumbers`, `subdivisionLine`
  const parsedBatch = parseAndNormalizeOpticalBatchJson(JSON.stringify({
    title: 'De Norte a Sul',
    timeSignature: '4/4',
    sequenceColumns: [],
    patterns: [{
      code: 'P1',
      sheetCode: 'CHANT-TAB-4E',
      beatNumbers: [1, '2 (3)', 3, 4],
      tripletBeats: [1],
      beats: [{ beatNumber: 2, isTriplet: true, subdivisions: [1, 1, 1], notes: ['C4', 'C4', 'Bb3'], syllables: ['VEM', 'DE', 'LU'] }],
    }],
  }));
  assert.equal(parsedBatch.patterns[0].beats?.length, 1);
  assert.deepEqual(parsedBatch.patterns[0].tripletBeats, [1]);

  const opticalPrompt = buildVocalPaperOpticalSystemPrompt({ defaultBpm: 92, defaultTimeSignature: '4/4' });
  assert.ok(opticalPrompt.includes('tripletBeats') && opticalPrompt.includes('CHANT-TAB-4E') && opticalPrompt.includes('tripletSlot'));
});

test('4. Gabarits vierges A4 (couloir ouvert + notice triolet) & conservation tripletSlot dans Light/Cloud Publishers', () => {
  const tab4eHtml = renderVocalSheetTab4EHTML({ sheetType: 'tab_4e', title: 'De Norte a Sul' });
  const guideHtml = renderVocalSheetInstructionsHTML();
  const notesHtml = renderVocalSheetNotesHTML({ sheetType: 'notes_1m', title: 'De Norte a Sul' });
  const rhythmHtml = renderVocalSheetRhythmHTML({ sheetType: 'rhythm_only', title: 'De Norte a Sul' });

  assert.ok(tab4eHtml.includes('subdiv-open-cell') && tab4eHtml.includes('border-left:none;border-right:none;'), 'SUBDIV. doit rester un couloir ouvert sans cloisons rigides');
  assert.ok(tab4eHtml.includes('(3)/┌3┐') && tab4eHtml.includes('total 3'), 'En-tête CHANT-TAB-4E doit expliquer la notation triolet');
  assert.ok(guideHtml.includes('CHANT-TAB-4E') && guideHtml.includes('┌ 3 ┐') && guideHtml.includes('3 tiers'), 'Feuille Instructions doit documenter triolets sur CHANT-TAB-4E, CHANT-NOTES et CHANT-RYTHME');
  assert.ok(notesHtml.includes('┌ 3 ┐') && rhythmHtml.includes('┌ 3 ┐'), 'CHANT-NOTES et CHANT-RYTHME doivent rappeler ┌ 3 ┐');
  assert.equal(/\bIA\b/i.test(tab4eHtml + guideHtml + notesHtml + rhythmHtml), false, 'Zéro mention IA dans les feuilles imprimables');

  // Conservation stricte de tripletSlot dans lightToadaPackPublisher & cloudToadaPublisher
  const { project } = makeDeNorteASulTwelvePatternsProject();
  const pat0 = project.patterns[0];
  pat0.anacrusisSteps[12] = { ...pat0.anacrusisSteps[12], active: true, isTie: false, midiNumber: 60, note: 'C4', syllable: 'vem', tripletSlot: 1 };
  pat0.anacrusisSteps[13] = { ...pat0.anacrusisSteps[13], active: true, isTie: false, midiNumber: 60, note: 'C4', syllable: 'de', tripletSlot: 2 };
  pat0.anacrusisSteps[14] = { ...pat0.anacrusisSteps[14], active: true, isTie: false, midiNumber: 58, note: 'A#3', syllable: 'Lu', tripletSlot: 3 };
  pat0.anacrusisSteps[15] = { ...pat0.anacrusisSteps[15], active: false, isTie: false, midiNumber: 0, note: 'C4', syllable: '', tripletSlot: 'unused' };

  const lightPack = buildLightweightToadaScorePack(project, { documentId: 'doc-dns', groupId: 'samambaia', ownerId: 'uid-1' });
  const cloudPack = buildSequencerToadaPackDocument(project, undefined, 92, 'samambaia', 'uid-1');
  assertNoUndefinedDeep(lightPack, 'lightPack');
  assertNoUndefinedDeep(cloudPack, 'cloudPack');
  assert.deepEqual(lightPack.patterns[0].anacrusisSteps.slice(12, 16).map((s: any) => s.tripletSlot), [1, 2, 3, 'unused']);
  assert.deepEqual(cloudPack.patterns[0].anacrusisSteps.slice(12, 16).map((s: any) => s.tripletSlot), [1, 2, 3, 'unused']);

  const emojiRe = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;
  for (const rel of [
    'src/utils/vocal-score/filledVocalTabModel.ts',
    'src/utils/vocal-score/filledVocalTabRenderer.ts',
    'src/utils/vocal-paper/vocalPaperTripletHelper.ts',
    'src/utils/vocal-paper/vocalTab4EDecoder.ts',
  ]) {
    assert.equal(emojiRe.test(fs.readFileSync(path.resolve(rel), 'utf8')), false, `Emoji décoratif interdit dans ${rel}`);
  }
});
