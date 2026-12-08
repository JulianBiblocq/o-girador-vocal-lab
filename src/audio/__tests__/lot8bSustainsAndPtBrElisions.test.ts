/**
 * lot8bSustainsAndPtBrElisions.test.ts
 * Validation scientifique du Lot 8b :
 * 1) Tenues multi-temps / multi-mesures (`[4]tam[1]bor [2]_ [3]_ [4]_` & `[4]tambor [M2•1]_ [2]_ [3]_ [4]_`)
 *    avec extinction exacte au silence (`M2•T2`) sans inventer de note
 * 2) Hiérarchie linguistique PT-BR (`ra - ca - e'o` vs `ca'e - o`, `[2]Trazen [3]_ do o` -> `zen` tenu + `do'o`)
 *    et fusion des micro-éclats consonantiques de pré-attaque (`Tr-` < 52 ms)
 * 3) Garde anti-fusion interne (`quei` + `ro ` sur plateau 360 ms -> 2 briques distinctes) vs vraie apocope sourde (`ba` + `que ` `/bak/`).
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { midiToFrequency } from '../../utils/noteUtils';
import { normalizeToadaTextV1ToV2 } from '../../utils/vocalGrammarV2';
import { extractTimeAnchors, resolveFreshTimeAnchors } from '../../utils/timeAnchorParser';
import { evaluatePtBrSynalephaPair, isPtBrWeakFinalAtoneSyllable } from '../../utils/ptBrSynalephaHelper';
import { extractContinuousPitchCurve } from '../pitchExtractor';
import { segmentVocalAcousticEvents } from '../vocalEventSegmenter';
import { extractPatternMelodicData } from '../melodicExtractionHelper';
import {
  NATURAL_TEST_SR as SR,
  createSeededRng,
  synthHumanVowel,
  synthUnvoicedFricative,
  synthVoicedConsonant,
  withEmptyLocalStorage,
} from './naturalVoiceFixtures';

function runLot8bExtract(params: {
  pcm: Float32Array;
  rawLine: string;
  bpm: number;
  measuresCount: 1 | 2;
  hasAnacrusis: boolean;
  t1OffsetSec: number;
  referencePitch: string;
}) {
  const parsed = extractTimeAnchors(params.rawLine, 4, !params.hasAnacrusis, 2);
  return withEmptyLocalStorage(() =>
    extractPatternMelodicData({
      rawPCM: params.pcm,
      sampleRate: SR,
      bpm: params.bpm,
      timeSignature: '4/4',
      measuresCount: params.measuresCount,
      beatsPerMeasure: 4,
      beatResolutions: [4, 4, 4, 4],
      hasAnacrusis: params.hasAnacrusis,
      referencePitch: params.referencePitch,
      t1OffsetSec: params.t1OffsetSec,
      assignedLyricsText: parsed.cleanText,
      timeAnchors: parsed.timeAnchors,
      grammarVersion: 2,
      enablePhaseLock: false,
    })
  );
}

describe('Lot 8b — Tenues Multi-Mesures, Priorité Élisions PT-BR & Garde Anti-Fusion Interne', () => {
  it('1. Tenue multi-mesures ([4]tam[1]bor [2]_ [3]_ [4]_ & [4]tambor [M2•1]_ [2]_ [3]_ [4]_) : 16 pas M2 vs extinction à M2•T2', () => {
    const v1MultiLine = '*[1]_ [2]_ A ma[3]raca e o [4]tambor [M2•1]_ [2]_ [3]_ [4]_*';
    const migrated = normalizeToadaTextV1ToV2(v1MultiLine, { grammarVersion: 1 });
    assert.ok(migrated.startsWith('*[1]0 [2]0 A'), `Les _ avant première lettre restent 0 (reçu: ${migrated})`);
    assert.ok(migrated.includes('[M2•1]_ [2]_ [3]_ [4]_'), `Les _ post-syllabe restent des tenues _ (reçu: ${migrated})`);

    const anacAnchors = extractTimeAnchors('*[4]tam[1]bor [2]_ [3]_ [4]_*', 4, false, 1).timeAnchors;
    assert.equal(anacAnchors.filter((a) => a.isSustainedHold && !a.isRest).length, 3);

    const freshMulti = resolveFreshTimeAnchors(
      '*[1]0 [2]0 A ma[3]raca e o [4]tambor [M2•1]_ [2]_ [3]_ [4]_*',
      undefined,
      4,
      true,
      undefined,
      undefined,
      2
    );
    assert.ok(freshMulti && freshMulti.length === 8);
    for (let k = 4; k < 8; k++) {
      assert.equal(freshMulti[k].isSustainedHold, true);
      assert.equal(freshMulti[k].isRest, false);
    }

    const bpm = 88;
    const beatDur = 60 / bpm;
    const measureDur = 4 * beatDur;
    const t1 = 0.20;
    const totalFullSec = t1 + 2 * measureDur + 0.60;
    const rng = createSeededRng(8201);

    // 1a. [4]tambor [M2•1]_ [2]_ [3]_ [4]_ avec `bor` tenu sur toute M2 (3.05 s depuis M1•T4.3)
    const pcmFull = new Float32Array(Math.ceil(totalFullSec * SR));
    const m1b4 = t1 + 3 * beatDur;
    synthHumanVowel(pcmFull, { startSec: m1b4, endSec: m1b4 + 0.28, f0Hz: midiToFrequency(55), amp: 0.22 });
    synthVoicedConsonant(pcmFull, m1b4 + 0.28, m1b4 + 0.32, midiToFrequency(57), 0.05, 0.015, rng);
    synthHumanVowel(pcmFull, { startSec: m1b4 + 0.32, endSec: m1b4 + 0.32 + 3.05, f0Hz: midiToFrequency(57), amp: 0.22 });

    const extFull = runLot8bExtract({
      pcm: pcmFull,
      rawLine: '*[1]0 [2]0 [3]0 [4]tambor [M2•1]_ [2]_ [3]_ [4]_*',
      bpm,
      measuresCount: 2,
      hasAnacrusis: false,
      t1OffsetSec: t1,
      referencePitch: 'A3',
    });
    const m2Steps = extFull.mainSteps.slice(16, 32);
    assert.ok(
      m2Steps.every((s) => s.active && s.isTie && s.note === '───' && s.midiNumber === 57),
      'bor voisé sur toute M2 doit être tenu par ─── sur les 16 doubles-croches complètes de M2'
    );

    // 1b. [4]tam[1]bor [2]_ [3]_ [4]_ avec `bor` voisé pendant 2.90 s sur T1..T4
    const t1Anac = measureDur;
    const pcmAnac = new Float32Array(Math.ceil((t1Anac + measureDur + 0.50) * SR));
    synthHumanVowel(pcmAnac, { startSec: t1Anac - beatDur, endSec: t1Anac - 0.04, f0Hz: midiToFrequency(55), amp: 0.22 });
    synthVoicedConsonant(pcmAnac, t1Anac - 0.04, t1Anac, midiToFrequency(57), 0.05, 0.015, rng);
    synthHumanVowel(pcmAnac, { startSec: t1Anac, endSec: t1Anac + 2.90, f0Hz: midiToFrequency(57), amp: 0.22 });

    const extAnac = runLot8bExtract({
      pcm: pcmAnac,
      rawLine: '*[4]tam[1]bor [2]_ [3]_ [4]_*',
      bpm,
      measuresCount: 1,
      hasAnacrusis: true,
      t1OffsetSec: t1Anac,
      referencePitch: 'A3',
    });
    assert.equal(extAnac.mainSteps[0].syllable?.trim(), 'bor');
    assert.ok(
      extAnac.mainSteps.slice(1, 16).every((s) => s.active && s.isTie && s.note === '───' && s.midiNumber === 57),
      '[4]tam[1]bor [2]_ [3]_ [4]_ avec bor voisé 2.9 s doit tenir les 16 doubles-croches complètes'
    );

    // 1c. Extinction à M2•T2 : M2•T1..T2 liés, M2•T3..T4 strictement silencieux
    const pcmShort = new Float32Array(Math.ceil(totalFullSec * SR));
    synthHumanVowel(pcmShort, { startSec: m1b4, endSec: m1b4 + 0.28, f0Hz: midiToFrequency(55), amp: 0.22 });
    synthVoicedConsonant(pcmShort, m1b4 + 0.28, m1b4 + 0.32, midiToFrequency(57), 0.05, 0.015, rng);
    synthHumanVowel(pcmShort, { startSec: m1b4 + 0.32, endSec: t1 + measureDur + 2 * beatDur - 0.02, f0Hz: midiToFrequency(57), amp: 0.22 });

    const extShort = runLot8bExtract({
      pcm: pcmShort,
      rawLine: '*[1]0 [2]0 [3]0 [4]tambor [M2•1]_ [2]_ [3]_ [4]_*',
      bpm,
      measuresCount: 2,
      hasAnacrusis: false,
      t1OffsetSec: t1,
      referencePitch: 'A3',
    });
    assert.ok(extShort.mainSteps.slice(16, 24).every((s) => s.active && s.isTie), 'M2•T1..T2 tenus');
    assert.ok(extShort.mainSteps.slice(24, 32).every((s) => !s.active), 'M2•T3..T4 silencieux');
  });

  it("2. Arbitrage linguistique ra - ca - e'o vs ca'e - o, [2]Trazen [3]_ do o & fusion du micro-éclat Tr-", () => {
    const eoEval = evaluatePtBrSynalephaPair('e ', 'o ', true);
    const caEval = evaluatePtBrSynalephaPair('ca ', 'e ', true);
    const doEval = evaluatePtBrSynalephaPair('do ', 'o ', true);
    assert.ok(eoEval.priorityScore > caEval.priorityScore);
    assert.ok(doEval.priorityScore > caEval.priorityScore);

    const bpm = 88;
    const beatDur = 60 / bpm;
    const stepDur = beatDur / 4;
    const t1 = 0.20;
    const rng = createSeededRng(8202);

    // 2a. 3 événements pour [ra, ca, e, o] -> élit ['ra', 'ca', "e'o"] (jamais "ca'e")
    const pcmEo = new Float32Array(Math.ceil((t1 + 2 * beatDur) * SR));
    synthHumanVowel(pcmEo, { startSec: t1 + 0.00, endSec: t1 + 0.14, f0Hz: midiToFrequency(55), amp: 0.21 });
    synthUnvoicedFricative(pcmEo, t1 + 0.145, t1 + 0.185, 2200, 5200, 0.04, rng);
    synthHumanVowel(pcmEo, { startSec: t1 + 0.19, endSec: t1 + 0.36, f0Hz: midiToFrequency(55), amp: 0.21 });
    synthHumanVowel(pcmEo, { startSec: t1 + 3 * stepDur, endSec: t1 + 3 * stepDur + 0.11, f0Hz: midiToFrequency(55), amp: 0.19 });

    const extEo = runLot8bExtract({
      pcm: pcmEo,
      rawLine: '*[1]raca e o*',
      bpm,
      measuresCount: 1,
      hasAnacrusis: false,
      t1OffsetSec: t1,
      referencePitch: 'G3',
    });
    const eoSylls = extEo.mainSteps
      .filter((s) => s.active && !s.isTie && s.note !== '───')
      .map((s) => s.syllable?.trim());
    assert.deepEqual(eoSylls, ['ra', 'ca', "e'o"]);

    // 2b. [1]0 [2]Trazen [3]_ do o [4]ba + micro-éclat pré-attaque Tr- (30 ms faible) avant Tra
    const pcmZen = new Float32Array(Math.ceil((t1 + 4 * beatDur + 0.4) * SR));
    const b2 = t1 + beatDur;
    const b3 = t1 + 2 * beatDur;
    const b4 = t1 + 3 * beatDur;
    synthHumanVowel(pcmZen, { startSec: b2 - 0.042, endSec: b2 - 0.012, f0Hz: midiToFrequency(57), amp: 0.045, fadeInSec: 0.004, fadeOutSec: 0.004 });
    synthHumanVowel(pcmZen, { startSec: b2, endSec: b2 + 0.26, f0Hz: midiToFrequency(57), amp: 0.24 });
    synthVoicedConsonant(pcmZen, b2 + 0.26, b2 + 0.33, midiToFrequency(55), 0.03, 0.015, rng);
    synthHumanVowel(pcmZen, { startSec: b2 + 2 * stepDur, endSec: b3 + 2.85 * stepDur, f0Hz: midiToFrequency(55), amp: 0.22 });
    synthVoicedConsonant(pcmZen, b3 + 2.85 * stepDur, b3 + 3.00 * stepDur, midiToFrequency(55), 0.025, 0.01, rng);
    synthHumanVowel(pcmZen, { startSec: b3 + 3 * stepDur, endSec: b3 + 3.70 * stepDur, f0Hz: midiToFrequency(55), amp: 0.20 });
    synthVoicedConsonant(pcmZen, b3 + 3.72 * stepDur, b4 - 0.01, midiToFrequency(55), 0.02, 0.01, rng);
    synthHumanVowel(pcmZen, { startSec: b4, endSec: b4 + 0.24, f0Hz: midiToFrequency(55), amp: 0.23 });

    const zenCurve = withEmptyLocalStorage(() =>
      extractContinuousPitchCurve(pcmZen, { sampleRate: SR, totalDurationSec: pcmZen.length / SR })
    );
    const zenEvents = segmentVocalAcousticEvents(pcmZen, SR, zenCurve);
    assert.equal(zenEvents.length, 4, 'Le micro-éclat Tr- doit fusionner dans Tra');

    const extZen = runLot8bExtract({
      pcm: pcmZen,
      rawLine: '*[1]0 [2]Trazen [3]_ do o [4]ba*',
      bpm,
      measuresCount: 1,
      hasAnacrusis: false,
      t1OffsetSec: t1,
      referencePitch: 'G3',
    });
    const zenBricks = extZen.mainSteps.filter((s) => s.active && !s.isTie && s.note !== '───');
    assert.deepEqual(zenBricks.map((b) => b.syllable?.trim()), ['Tra', 'zen', "do'o", 'ba']);
    assert.equal(extZen.mainSteps[8].isTie, true);
    assert.equal(extZen.mainSteps[9].isTie, true);
    assert.equal(extZen.mainSteps[10].isTie, true);
    assert.equal(extZen.mainSteps[11].syllable?.trim(), "do'o");
  });

  it('3. Garde anti-fusion "quei" + "ro " sur plateau continu 360 ms vs vraie apocope sourde "ba" + "que " (/bak/)', () => {
    assert.equal(isPtBrWeakFinalAtoneSyllable('ro ', false), false);
    assert.equal(isPtBrWeakFinalAtoneSyllable('la ', false), false);
    assert.equal(isPtBrWeakFinalAtoneSyllable('lha ', false), false);
    assert.equal(isPtBrWeakFinalAtoneSyllable('ma ', false), false);
    assert.equal(isPtBrWeakFinalAtoneSyllable('que ', false), true);
    assert.equal(isPtBrWeakFinalAtoneSyllable('te ', false), true);
    assert.equal(isPtBrWeakFinalAtoneSyllable('que ', true), false);

    const t1 = 0.15;
    const pcmQueiro = new Float32Array(Math.ceil(1.2 * SR));
    synthHumanVowel(pcmQueiro, { startSec: t1, endSec: t1 + 0.36, f0Hz: midiToFrequency(55), amp: 0.22 });
    const extQueiro = runLot8bExtract({
      pcm: pcmQueiro,
      rawLine: '*[1]queiro*',
      bpm: 100,
      measuresCount: 1,
      hasAnacrusis: false,
      t1OffsetSec: t1,
      referencePitch: 'G3',
    });
    const queiroBricks = extQueiro.mainSteps.filter((s) => s.active && !s.isTie && s.note !== '───');
    assert.deepEqual(queiroBricks.map((b) => b.syllable?.trim()), ['quei', 'ro']);
    assert.equal(queiroBricks[0].midiNumber, 55);
    assert.equal(queiroBricks[1].midiNumber, 55);
    assert.ok((queiroBricks[0].audioEndSec ?? 0) <= (queiroBricks[1].audioStartSec ?? 0) + 0.002);

    const rng = createSeededRng(8203);
    const pcmBaque = new Float32Array(Math.ceil(1.0 * SR));
    synthHumanVowel(pcmBaque, { startSec: t1, endSec: t1 + 0.13, f0Hz: midiToFrequency(57), amp: 0.23 });
    synthUnvoicedFricative(pcmBaque, t1 + 0.135, t1 + 0.275, 2500, 6200, 0.055, rng);
    const extBaque = runLot8bExtract({
      pcm: pcmBaque,
      rawLine: '*[1]baque*',
      bpm: 100,
      measuresCount: 1,
      hasAnacrusis: false,
      t1OffsetSec: t1,
      referencePitch: 'A3',
    });
    const baqueBricks = extBaque.mainSteps.filter((s) => s.active && !s.isTie && s.note !== '───');
    assert.deepEqual(baqueBricks.map((b) => b.syllable?.trim()), ['baque']);
    assert.equal(baqueBricks[0].midiNumber, 57);
  });
});
