/**
 * lot8cTripletsAndSubBeatGrid.test.ts
 * Validation scientifique du Lot 8c :
 * 1) Arbitrage 3 syllabes : `³(1-2-3)` (y compris anticipé de `-105 ms`) vs `1-2-4` vs `1-3-4`
 *    et continuité ternaire inter-temps par mini-Viterbi 1D
 * 2) Fin du court-circuit `hasExplicitSubdivs`, équilibrage des figures `1-4`, `2-4`, `_ 4`
 *    et arbitrage `2-4` (`Negro`) vs `³(_-2-3)` (`Trouxe a`)
 * 3) Continuité `───` à travers `tripletSlot: 'unused'` et repli post-Viterbi des auto-mélismes iso-hauteur.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { VocalStepData } from '../../types/vocalPack.types';
import { hasExplicitInternalSubdivs } from '../../utils/subbeatAnchorHelper';
import { getStepHorizontalBoundsPx, isBeatTriplet } from '../../utils/tripletBeatHelper';
import {
  scorePhraseBeatsBinaryVsTriplet,
  scoreSingleBeatBinaryVsTriplet,
} from '../tripletGridScorer';
import { computeVowelOnsetStrength, scoreMaracatuSubBeatPattern } from '../maracatuSubBeatAligner';
import { foldIsoPitchAutoMelismas } from '../vocalHsmmPlateauSplitter';
import { extendTiesAcrossSustainedSpans } from '../vocalHsmmTieExtender';
import { makeBenchmarkStep } from './naturalVoiceFixtures';
import {
  runLot8cExtract,
  synthAndaAndDooFixtures,
  synthThreeTripletsAnd134Pcm,
} from './lot8cTestFixtures';

describe('Lot 8c — Scoreur Binaire vs Triolet ³(...), Figures 4e Double & Repli Mélismes Iso-Hauteur', () => {
  it('1. Arbitrage 3 syllabes : ³(1-2-3) (nominal & anticipé -105 ms) vs 1-3-4 vs 1-2-4 + Viterbi 1D', () => {
    const bpm = 88;
    const beatDur = 60 / bpm;
    const bStart = 1.0;

    // 1a. Triolet nominal [0, 0.34, 0.68] -> ³(1-2-3)
    const tripNom = scoreSingleBeatBinaryVsTriplet({
      beatIndex: 0,
      beatStartSec: bStart,
      beatDurationSec: beatDur,
      resolution: 4,
      onsetGridSecs: [bStart, bStart + 0.34 * beatDur, bStart + 0.68 * beatDur],
      nextBeatFirstOnsetGridSec: bStart + beatDur,
      isDownbeatLocked: true,
      hasLeadingRest: false,
    });
    assert.equal(tripNom.isTriplet, true);
    assert.deepEqual(tripNom.subdivs, [0, 1, 2]);
    assert.equal(tripNom.patternLabel, '³(1-2-3)');

    // 1b. Triolet anticipé de -105 ms (~ -0.14 T) : [-0.14, 0.20, 0.54] -> ³(1-2-3)
    const tripAntic = scoreSingleBeatBinaryVsTriplet({
      beatIndex: 0,
      beatStartSec: bStart,
      beatDurationSec: beatDur,
      resolution: 4,
      onsetGridSecs: [bStart - 0.14 * beatDur, bStart + 0.20 * beatDur, bStart + 0.54 * beatDur],
      nextBeatFirstOnsetGridSec: bStart + 0.86 * beatDur,
      isDownbeatLocked: true,
      hasLeadingRest: false,
    });
    assert.equal(tripAntic.isTriplet, true, 'Un triolet anticipé de -105 ms ne doit jamais être disqualifié');
    assert.deepEqual(tripAntic.subdivs, [0, 1, 2]);

    // 1c. 1-3-4 : [0.00, 0.52, 0.76] -> binaire [0, 2, 3]
    const bin134 = scoreSingleBeatBinaryVsTriplet({
      beatIndex: 0,
      beatStartSec: bStart,
      beatDurationSec: beatDur,
      resolution: 4,
      onsetGridSecs: [bStart, bStart + 0.52 * beatDur, bStart + 0.76 * beatDur],
      nextBeatFirstOnsetGridSec: bStart + beatDur,
      isDownbeatLocked: true,
      hasLeadingRest: false,
    });
    assert.equal(bin134.isTriplet, false);
    assert.deepEqual(bin134.subdivs, [0, 2, 3]);

    // 1d. 1-2-4 : [0.00, 0.24, 0.75] -> binaire [0, 1, 3]
    const bin124 = scoreSingleBeatBinaryVsTriplet({
      beatIndex: 0,
      beatStartSec: bStart,
      beatDurationSec: beatDur,
      resolution: 4,
      onsetGridSecs: [bStart, bStart + 0.24 * beatDur, bStart + 0.75 * beatDur],
      nextBeatFirstOnsetGridSec: bStart + beatDur,
      isDownbeatLocked: true,
      hasLeadingRest: false,
    });
    assert.equal(bin124.isTriplet, false);
    assert.deepEqual(bin124.subdivs, [0, 1, 3]);

    // 1e. Continuité 1D inter-temps : 3 triolets consécutifs (T1 anticipé -95 ms) + T4 binaire 1-3-4
    const t1 = 0.25;
    const pcm = synthThreeTripletsAnd134Pcm(bpm, t1);
    const ext = runLot8cExtract({
      pcm,
      rawLine: '*[1]Sou batu[2]queiro de [3]Cangarus[4]baque vi*',
      bpm,
      measuresCount: 1,
      hasAnacrusis: false,
      t1OffsetSec: t1,
      referencePitch: 'A3',
    });
    for (const beatStart of [0, 4, 8]) {
      assert.equal(isBeatTriplet(ext.mainSteps, beatStart), true, `Temps ${beatStart / 4 + 1} doit être en triolet`);
      assert.deepEqual(
        [0, 1, 2, 3].map((s) => ext.mainSteps[beatStart + s].tripletSlot),
        [1, 2, 3, 'unused']
      );
      assert.equal(ext.mainSteps[beatStart + 3].active, false);
      assert.equal(getStepHorizontalBoundsPx(ext.mainSteps, beatStart + 3, 400).hidden, true);
    }
    assert.deepEqual([ext.mainSteps[8].midiNumber, ext.mainSteps[9].midiNumber, ext.mainSteps[10].midiNumber], [55, 53, 52]);
    assert.equal(isBeatTriplet(ext.mainSteps, 12), false, 'T4 (1-3-4) doit rester binaire');
    assert.equal(ext.mainSteps[12].syllable?.trim(), 'ba');
    assert.equal(ext.mainSteps[14].syllable?.trim(), 'que');
    assert.equal(ext.mainSteps[15].syllable?.trim(), 'vi');
  });

  it("2. Fin du court-circuit hasExplicitSubdivs : [1]anda (1-4), [3]0 Negro (2-4) vs [2]0 Trouxe a ³(_-2-3) & do'o (_ 4)", () => {
    assert.equal(hasExplicitInternalSubdivs('anda'), false);
    assert.equal(hasExplicitInternalSubdivs('0 Negro'), false);
    assert.equal(hasExplicitInternalSubdivs('_ do o'), false);
    assert.equal(hasExplicitInternalSubdivs('baque vi'), false);
    assert.equal(hasExplicitInternalSubdivs('Ne 0 gro'), true);
    assert.equal(hasExplicitInternalSubdivs('ba 𝄽 que'), true);
    assert.equal(hasExplicitInternalSubdivs('1/4/3 ba que'), true);

    const bpm = 88;
    const beatDur = 60 / bpm;
    const t1 = 0.20;
    const { pcmAnda, pcmDoo } = synthAndaAndDooFixtures(bpm, t1);

    // 2a. [1]anda à [0.00, 0.73] -> 1-4 ([0, 3]) malgré isDownbeatLocked = true
    const extAnda = runLot8cExtract({
      pcm: pcmAnda,
      rawLine: '*[1]anda*',
      bpm,
      measuresCount: 1,
      hasAnacrusis: false,
      t1OffsetSec: t1,
      referencePitch: 'A3',
    });
    assert.equal(isBeatTriplet(extAnda.mainSteps, 0), false);
    assert.equal(extAnda.mainSteps[0].syllable?.trim(), 'an');
    assert.equal(extAnda.mainSteps[1].isTie, true);
    assert.equal(extAnda.mainSteps[2].isTie, true);
    assert.equal(extAnda.mainSteps[3].syllable?.trim(), 'da');

    // 2b. [3]0 Negro à [0.27, 0.72] -> 2-4 ([1, 3]) vs [2]0 Trouxe a à [0.35, 0.69] -> ³(_-2-3)
    const [negroDec] = scorePhraseBeatsBinaryVsTriplet([
      {
        beatIndex: 0,
        beatStartSec: 0,
        beatDurationSec: beatDur,
        resolution: 4,
        onsetGridSecs: [0.27 * beatDur, 0.72 * beatDur],
        nextBeatFirstOnsetGridSec: 1.0 * beatDur,
        isDownbeatLocked: false,
        hasLeadingRest: true,
      },
    ]);
    assert.equal(negroDec.isTriplet, false);
    assert.deepEqual(negroDec.subdivs, [1, 3]);

    const [trouxeDec] = scorePhraseBeatsBinaryVsTriplet([
      {
        beatIndex: 0,
        beatStartSec: 0,
        beatDurationSec: beatDur,
        resolution: 4,
        onsetGridSecs: [0.35 * beatDur, 0.69 * beatDur],
        nextBeatFirstOnsetGridSec: 1.02 * beatDur,
        isDownbeatLocked: false,
        hasLeadingRest: true,
      },
    ]);
    assert.equal(trouxeDec.isTriplet, true);
    assert.deepEqual(trouxeDec.subdivs, [1, 2]);
    assert.equal(trouxeDec.patternLabel, '³(_-2-3)');

    // 2c. Tenue entrante + 1 syllabe élidée `do'o` à 0.74 T -> `_ 4` ([3]) avec liaison ─── sur 0..2
    const extDoo = runLot8cExtract({
      pcm: pcmDoo,
      rawLine: '*[1]zen [2]_ do o*',
      bpm,
      measuresCount: 1,
      hasAnacrusis: false,
      t1OffsetSec: t1,
      referencePitch: 'G3',
    });
    assert.equal(extDoo.mainSteps[4].isTie, true);
    assert.equal(extDoo.mainSteps[5].isTie, true);
    assert.equal(extDoo.mainSteps[6].isTie, true);
    assert.equal(extDoo.mainSteps[7].syllable?.trim(), "do'o");

    // 2d. Égalisation des prieurs en mode autonome maracatuSubBeatAligner (sans biais +0.17 sur _ 3)
    const fakeProfile = computeVowelOnsetStrength(undefined, undefined, [], 0, beatDur, 4, [
      {
        eventIndex: 0,
        physicalOnsetSec: 0.74 * beatDur,
        pCenterSec: 0.74 * beatDur,
        vowelEndSec: 0.95 * beatDur,
        peakVowelEnergy: 0.3,
        syllableDipConfidence: 0.9,
        meanConfidence: 0.95,
        preliminaryMidiFloat: 55,
        onsetKind: 'rearticulated_syllable',
        isSustainedPitchStep: false,
      },
    ], { hasLeadingRest: true });
    assert.deepEqual(scoreMaracatuSubBeatPattern({ syllableCount: 1, profile: fakeProfile, hasLeadingRest: true }).subdivs, [3]);
  });

  it("3. Continuité ─── à travers tripletSlot='unused' & repli post-Viterbi d'un auto-mélisme iso-hauteur", () => {
    const beatDur = 0.6;
    const steps: VocalStepData[] = [
      { ...makeBenchmarkStep(0, true, 'Can', 55, 'G3', beatDur / 3), tripletSlot: 1, audioStartSec: 0.0, audioEndSec: 0.19 },
      { ...makeBenchmarkStep(1, true, 'ga', 53, 'F3', beatDur / 3), tripletSlot: 2, audioStartSec: 0.20, audioEndSec: 0.39 },
      { ...makeBenchmarkStep(2, true, 'rus', 52, 'E3', beatDur / 3), tripletSlot: 3, audioStartSec: 0.40, audioEndSec: 0.85 },
      { stepIndex: 3, active: false, note: '', midiNumber: null, syllable: '', velocity: 0, decay: 0, tripletSlot: 'unused' },
      makeBenchmarkStep(4, false, '', 0, '', beatDur / 4),
      makeBenchmarkStep(5, false, '', 0, '', beatDur / 4),
      makeBenchmarkStep(6, false, '', 0, '', beatDur / 4),
      makeBenchmarkStep(7, false, '', 0, '', beatDur / 4),
    ];

    extendTiesAcrossSustainedSpans({
      steps,
      beatSlots: [
        { beatKey: '0_1', measureIndex: 0, beatInMeasure: 0, beatStartStep: 0, beatEndStep: 4, beatStartSec: 0, stepDurationSec: beatDur / 4, resolution: 4, isRest: false, isInitialRest: false, isSustainedHold: false, hasLeadingRest: false, isExplicitLeadingSilence: false },
        { beatKey: '0_2', measureIndex: 0, beatInMeasure: 1, beatStartStep: 4, beatEndStep: 8, beatStartSec: beatDur, stepDurationSec: beatDur / 4, resolution: 4, isRest: false, isInitialRest: false, isSustainedHold: false, hasLeadingRest: false, isExplicitLeadingSilence: false },
      ],
      analyticalCurve: [],
      audioToGrid: (t) => t,
      gridStartSec: 0,
      beatDurationSec: beatDur,
      trimEndSec: 1.2,
    });
    assert.equal(steps[3].tripletSlot, 'unused', 'Le 4e pas fantôme doit rester tripletSlot="unused"');
    assert.equal(steps[3].active, false, 'Le 4e pas fantôme ne doit jamais devenir actif');
    assert.equal(steps[4].active, true, 'La liaison ─── doit franchir le pas fantôme vers beatStart + 4');
    assert.equal(steps[4].isTie, true);
    assert.equal(steps[4].note, '───');
    assert.equal(steps[4].midiNumber, 52);

    // Repli d'un auto-mélisme iso-hauteur (`É = F3` + auto `_ = F3`) vs préservation d'un mélisme explicite ou distinct
    const melSteps: VocalStepData[] = [
      { ...makeBenchmarkStep(0, true, 'É ', 53, 'F3', 0.15), audioStartSec: 0.0, audioEndSec: 0.20 },
      { ...makeBenchmarkStep(1, true, '_', 53, 'F3', 0.15), isMelisma: true, isAutoMelisma: true, syllableAttack: false, audioStartSec: 0.20, audioEndSec: 0.42 },
      { ...makeBenchmarkStep(2, true, '_', 55, 'G3', 0.15), isMelisma: true, isAutoMelisma: true, syllableAttack: false, audioStartSec: 0.42, audioEndSec: 0.58 },
      { ...makeBenchmarkStep(3, true, '_', 55, 'G3', 0.15), isMelisma: true, isAutoMelisma: false, syllableAttack: false, audioStartSec: 0.58, audioEndSec: 0.72 },
    ];
    const folded = foldIsoPitchAutoMelismas(melSteps);
    assert.equal(folded[0].audioEndSec, 0.42, 'La durée audioEndSec du mélisme replié doit fusionner dans la brique porteuse');
    assert.equal(folded[1].isTie, true);
    assert.equal(folded[1].isMelisma, false);
    assert.equal(folded[1].note, '───');
    assert.equal(folded[1].syllable, '');
    assert.equal(folded[2].isMelisma, true, 'Un auto-mélisme sur une autre hauteur (G3 ≠ F3) est conservé');
    assert.equal(folded[2].note, 'G3');
    assert.equal(folded[3].isMelisma, true, 'Un mélisme explicite écrit par l’utilisateur reste conservé');
  });
});
