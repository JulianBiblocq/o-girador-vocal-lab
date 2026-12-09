/**
 * choralScoreSyllabicsAndLayout.test.ts
 * Suite unitaire Cantador pour la Partition 2 Portées Chorale & isolation Vue Élève vs Studio :
 * 1. Séquence syllabique exacte sur "De Norte a Sul" (17 syllabes + élision Trazendo'o).
 * 2. Mise en page 2 mesures/système (MEASURES_PER_SYSTEM === 2), pondération [36%..64%],
 *    tirets SVG (-), tiret fin de ligne et garde anti-collision (gro/vem, do'o/ba).
 * 3. Parité MusicXML 4.0 (<syllabic>, <extend/>, <print new-system="yes"/> toutes les 2 mesures).
 * 4. Présence du champ `lyrics` propre dans lightToadaPackPublisher & cloudToadaPublisher (0 undefined).
 * 5. Isolation stricte Vue Élève (creatorMode === false) vs Studio créateur (creatorMode === true).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  classifyChoralSyllables,
  cleanReferenceLyricsText,
} from '../vocal-score/choralSyllabicHelper';
import {
  MEASURES_PER_SYSTEM,
  MIN_WORD_GAP,
  computeSystemMeasureWidths,
  estimateLyricTextWidth,
} from '../vocal-score/twoStaffLayoutHelper';
import { renderTwoStaffScoreSvgPages } from '../vocal-score/twoStaffSvgRenderer';
import { exportTwoStaffMusicXml } from '../vocal-score/musicXmlTwoStaffExporter';
import {
  resolveCantadorScoreCreatorMode,
  resolveVocalScoreTabDisplayState,
} from '../vocal-score/scoreCreatorModeHelper';
import { buildLightweightToadaScorePack } from '../../services/lightToadaPackPublisher';
import { buildSequencerToadaPackDocument } from '../../services/cloudToadaPublisher';
import { assertNoUndefinedDeep, makeDeNorteASulTwelvePatternsProject } from './firestorePublishFixtures';

const DE_NORTE_SYLLABLES = [
  'Ne', 'gro', 'vem', 'de', 'Lu', 'an', 'da',
  'tra', 'zen', "do'o", 'ba', 'que', 'vi', 'ra', 'do', 'Na', 'ção',
];
const DE_NORTE_REF = "Negro vem de Luanda Trazendo'o baque virado Nação";
const EXPECTED_SYLLABIC = [
  'begin', 'end', 'single', 'single', 'begin', 'middle', 'end',
  'begin', 'middle', 'end', 'begin', 'end', 'begin', 'middle', 'end', 'begin', 'end',
];

function makeScoreStep(stepIndex: number, midiNumber: number, syllable: string, extra: Record<string, any> = {}) {
  return { stepIndex, active: midiNumber > 0 || Boolean(syllable), midiNumber, syllable, note: midiNumber > 0 ? 'D4' : '', ...extra };
}

function buildDeNorteScoreProject() {
  const anaSteps = Array.from({ length: 16 }, (_, s) => (s === 12 ? makeScoreStep(12, 62, 'Ne') : { stepIndex: s, active: false, midiNumber: 0 }));
  const m1Map: Record<number, string> = { 0: 'gro', 2: 'vem', 6: 'de', 12: 'Lu' };
  const m2Map: Record<number, string> = { 0: 'an', 2: 'da', 4: 'tra', 6: 'zen', 8: "do'o", 10: 'ba', 12: 'que', 14: 'vi' };
  const m3Map: Record<number, string> = { 0: 'ra', 2: 'do', 4: 'Na', 6: 'ção' };
  const mainSteps = Array.from({ length: 48 }, (_, s) => {
    if (s < 16 && m1Map[s]) return makeScoreStep(s, 62, m1Map[s]);
    if (s >= 16 && s < 32 && m2Map[s - 16]) return makeScoreStep(s, 64, m2Map[s - 16]);
    if (s >= 32 && s < 48 && m3Map[s - 32]) return makeScoreStep(s, 65, m3Map[s - 32]);
    if (s === 40) return makeScoreStep(s, 67, '_', { isMelisma: true });
    return { stepIndex: s, active: false, midiNumber: 0 };
  });
  const m4Steps = Array.from({ length: 16 }, (_, s) => (s === 0 ? makeScoreStep(0, 62, 'Axé') : { stepIndex: s, active: false, midiNumber: 0 }));

  return {
    id: 'toada-dns-test',
    title: 'De Norte a Sul',
    bpm: 92,
    timeSignature: '4/4',
    troupeKey: 'Ré Mineur',
    patterns: [
      {
        id: 'p1',
        role: 'puxador',
        measuresCount: 3,
        hasAnacrusis: true,
        stepsInTroupeKey: true,
        anacrusisSteps: anaSteps,
        mainSteps,
        assignedLyricsText: DE_NORTE_REF,
      },
      {
        id: 'p2',
        role: 'coro',
        measuresCount: 1,
        hasAnacrusis: false,
        stepsInTroupeKey: true,
        anacrusisSteps: [],
        mainSteps: m4Steps,
        assignedLyricsText: 'Axé',
      },
    ],
    slots: [
      { slotId: 's1', puxadorPatternId: 'p1', coroPatternId: null, advanceMeasures: 3 },
      { slotId: 's2', puxadorPatternId: null, coroPatternId: 'p2', advanceMeasures: 1 },
    ],
  };
}

test('1. Typage syllabique choral exact sur "De Norte a Sul" et nettoyage HTML/balises', () => {
  assert.deepEqual(classifyChoralSyllables(DE_NORTE_SYLLABLES, DE_NORTE_REF), EXPECTED_SYLLABIC);
  assert.equal(
    cleanReferenceLyricsText("*/*[4]<u>N</u>e[1]gro <strong>vem</strong> de Lu[M1•2]anda [3]Trazendo'o baque vi[4]rado Na[1]ção*"),
    DE_NORTE_REF
  );
  assert.deepEqual(classifyChoralSyllables(['MAR-', 'CA-', 'ÇÃO'], ''), ['begin', 'middle', 'end']);
});

test('2. Mise en page 2 mesures/système, tirets SVG (-) et anti-collision (gro/vem, do\'o/ba)', () => {
  assert.equal(MEASURES_PER_SYSTEM, 2);
  const proj = buildDeNorteScoreProject();
  const rendered = renderTwoStaffScoreSvgPages(proj);
  assert.equal(rendered.measuresPerSystem, 2);
  for (const sys of rendered.systems) {
    assert.ok(sys.length <= 2, `Système trop chargé (${sys.length} mesures)`);
  }

  const widths = computeSystemMeasureWidths([
    {
      meas: { beatsCount: 4, isPickup: false },
      puxFigs: Array.from({ length: 16 }, () => ({
        isRest: false, figureType: '16th' as const, dotted: false, divisions12: 3, beatIndex: 0,
        beamGroupId: 0, tieStart: false, tieStop: false, slurStart: false, slurStop: false,
        lyricText: 'tra', syllabic: 'begin' as const,
      })),
      corFigs: [],
    },
    {
      meas: { beatsCount: 4, isPickup: false },
      puxFigs: [{
        isRest: true, isWholeMeasureRest: true, figureType: 'whole' as const, dotted: false, divisions12: 48,
        beatIndex: 0, beamGroupId: null, tieStart: false, tieStop: false, slurStart: false, slurStop: false,
      }],
      corFigs: [],
    },
  ], 680);
  assert.ok(widths[0] / 680 <= 0.6401 && widths[0] / 680 >= 0.3599);
  assert.ok(widths[1] / 680 <= 0.6401 && widths[1] / 680 >= 0.3599);

  const svg = rendered.svgPages[0];
  const placed = [...svg.matchAll(/<text x="([^"]+)" y="([^"]+)"[^>]*font-size="([^"]+)"[^>]*data-syllabic="([^"]+)"[^>]*>([^<]+)<\/text>/g)]
    .map((m) => ({ x: parseFloat(m[1]), y: parseFloat(m[2]), fontSize: parseFloat(m[3]), syllabic: m[4], text: m[5] }));
  const hyphens = [...svg.matchAll(/<text x="([^"]+)" y="([^"]+)"[^>]*data-choral-hyphen="([^"]+)"[^>]*>-<\/text>/g)]
    .map((m) => ({ x: parseFloat(m[1]), y: parseFloat(m[2]), kind: m[3] }));

  const findSyl = (txt: string) => placed.find((p) => p.text === txt)!;
  const ne = findSyl('Ne'), gro = findSyl('gro'), vem = findSyl('vem'), lu = findSyl('Lu'), an = findSyl('an');
  const doo = findSyl("do'o"), ba = findSyl('ba'), vi = findSyl('vi'), ra = findSyl('ra');
  const hasMidHyphen = (a: typeof ne, b: typeof ne) =>
    hyphens.some((h) => Math.abs(h.y - a.y) < 1 && Math.abs(a.y - b.y) < 1 && h.x > a.x && h.x < b.x);

  assert.equal(hasMidHyphen(ne, gro), true);
  assert.equal(hasMidHyphen(vi, ra), true);
  assert.equal(hasMidHyphen(gro, vem), false);
  assert.equal(hasMidHyphen(doo, ba), false);
  assert.ok(Math.abs(lu.y - an.y) > 50);
  assert.ok(hyphens.some((h) => h.kind === 'eol' && Math.abs(h.y - lu.y) < 1 && h.x > lu.x));

  const gapGroVem = (vem.x - estimateLyricTextWidth(vem.text, vem.fontSize) / 2) - (gro.x + estimateLyricTextWidth(gro.text, gro.fontSize) / 2);
  const gapDooBa = (ba.x - estimateLyricTextWidth(ba.text, ba.fontSize) / 2) - (doo.x + estimateLyricTextWidth(doo.text, doo.fontSize) / 2);
  assert.ok(gapGroVem >= MIN_WORD_GAP - 0.5, `gro/vem trop proches (${gapGroVem.toFixed(1)}px)`);
  assert.ok(gapDooBa >= MIN_WORD_GAP - 0.5, `do'o/ba trop proches (${gapDooBa.toFixed(1)}px)`);
});

test('3. Parité MusicXML 4.0 (<syllabic>, <extend/>, <print new-system="yes"/> toutes les 2 mesures)', () => {
  const xml = exportTwoStaffMusicXml(buildDeNorteScoreProject());
  const p1Xml = xml.slice(xml.indexOf('<part id="P1">'), xml.indexOf('</part>'));
  const xmlSyllabics = [...p1Xml.matchAll(/<lyric number="1"><syllabic>([^<]+)<\/syllabic><text>([^<]+)<\/text>/g)].map((m) => m[1]);
  assert.deepEqual(xmlSyllabics, EXPECTED_SYLLABIC);
  assert.equal(p1Xml.includes('<extend/>'), true);
  assert.equal((p1Xml.match(/<print new-system="yes"\/>/g) || []).length, 2);
});

test('4. Publication Cloud & Light Pack inclut `lyrics` propre sur chaque pattern (0 undefined)', () => {
  const { project } = makeDeNorteASulTwelvePatternsProject();
  const lightPack = buildLightweightToadaScorePack(project, { documentId: 'doc-1', groupId: 'samambaia', ownerId: 'uid-1' });
  const cloudPack = buildSequencerToadaPackDocument(project, undefined, 92, 'samambaia', 'uid-1');
  assertNoUndefinedDeep(lightPack, 'lightPack');
  assertNoUndefinedDeep(cloudPack, 'cloudPack');
  for (const pat of lightPack.patterns) {
    assert.equal(pat.lyrics, 'De Norte a Sul');
  }
  for (const pat of cloudPack.patterns) {
    assert.equal(pat.lyrics, 'De Norte a Sul');
  }
});

test('5. Isolation stricte Vue Élève (creatorMode === false) vs Studio (creatorMode === true)', () => {
  assert.equal(
    resolveCantadorScoreCreatorMode({ userPermissions: { role: 'mestre' }, viewRoleMode: 'eleve' }),
    false
  );
  assert.equal(
    resolveCantadorScoreCreatorMode({ userPermissions: { role: 'membre' }, viewRoleMode: 'studio' }),
    false
  );
  assert.equal(
    resolveCantadorScoreCreatorMode({ userPermissions: { role: 'mestre', canWriteCantador: true }, viewRoleMode: 'studio' }),
    true
  );

  const eleveState = resolveVocalScoreTabDisplayState({ creatorMode: false, viewMode: 'tab_4e', clefMode: 'treble_8vb' });
  assert.equal(eleveState.effectiveViewMode, 'two_staves');
  assert.equal(eleveState.effectiveClefMode, 'auto');
  assert.equal(eleveState.showModeSwitcher, false);
  assert.equal(eleveState.showClefSelector, false);
  assert.equal(eleveState.showNotationSelector, false);

  const studioState = resolveVocalScoreTabDisplayState({ creatorMode: true, viewMode: 'tab_4e', clefMode: 'treble' });
  assert.equal(studioState.effectiveViewMode, 'tab_4e');
  assert.equal(studioState.showModeSwitcher, true);
  assert.equal(studioState.showNotationSelector, true);

  // Vérification statique de la Vue Élève (zéro Tablature 4 Étages ni sélecteur C D E / Degrés)
  for (const rel of [
    'src/components/livret-treino/LivretTreino.tsx',
    'src/components/livret-treino/StudentToadaSheetPanel.tsx',
  ]) {
    const src = fs.readFileSync(path.resolve(rel), 'utf8');
    assert.equal(/scoreModeTab4E|filledVocalTab|CHANT-TAB-4E|scoreNotationLetters|scoreNotationDegrees/.test(src), false, `Fuite créateur dans ${rel}`);
  }

  const emojiRe = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;
  for (const rel of [
    'src/utils/vocal-score/choralSyllabicHelper.ts',
    'src/utils/vocal-score/toadaLyricsRefResolver.ts',
    'src/utils/vocal-score/twoStaffLayoutHelper.ts',
    'src/utils/vocal-score/scoreCreatorModeHelper.ts',
  ]) {
    assert.equal(emojiRe.test(fs.readFileSync(path.resolve(rel), 'utf8')), false, `Emoji interdit dans ${rel}`);
  }
});
