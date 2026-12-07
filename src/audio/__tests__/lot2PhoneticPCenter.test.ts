/**
 * lot2PhoneticPCenter.test.ts
 * Validation unitaire du Lot 2 : Horloge Phonétique PT-BR/Yoruba, P-Center Acoustique,
 * unification des détecteurs d'attaque, préservation TD-PSOLA 1:1 des consonnes et contrat Firestore.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { VocalStepData } from '../../types/vocalPack.types';
import { createDefaultToadaProject, createDefaultVocalPattern } from '../../utils/toadaProjectDefaults';
import { midiToFrequency } from '../../utils/noteUtils';
import { extractContinuousPitchCurve } from '../pitchExtractor';
import {
  classifySyllablePhoneticOnset,
  computePhoneticPCenterProfile,
  locatePhoneticPCenterWindow,
} from '../pCenterPhoneticDetector';
import { detectVocalOnsetTimesSec } from '../RhythmTapCaptureEngine';
import { hasSyllableAttack } from '../onsetDetector';
import { annotateBricksConsonantAndEnvelope } from '../sibilantBreathMasker';
import { correctAudioPitchWithMelodyne } from '../melodynePitchCorrector';
import { buildLightweightToadaScorePack } from '../../services/lightToadaPackPublisher';
import {
  NATURAL_TEST_SR as SR,
  createSeededRng,
  synthHumanVowel,
  synthUnvoicedFricative,
  synthVoicedConsonant,
  makeBenchmarkStep,
  withEmptyLocalStorage,
} from './naturalVoiceFixtures';

function synthFormantColoredVowel(
  buf: Float32Array,
  startSec: number,
  endSec: number,
  f0Hz: number,
  harmonics: number[]
): void {
  synthHumanVowel(buf, {
    startSec,
    endSec,
    f0Hz,
    amp: 0.22,
    harmonics,
  });
}

describe('Lot 2 — Horloge Phonétique PT-BR/Yoruba & Moteur P-Center Acoustique', () => {
  it('1. Classification phonétique PT-BR / Yoruba sur tout le spectre syllabique', () => {
    assert.equal(classifySyllablePhoneticOnset('ão').onsetClass, 'vowel');
    assert.equal(classifySyllablePhoneticOnset('hoje').onsetClass, 'vowel');
    assert.equal(classifySyllablePhoneticOnset('agbê').onsetClass, 'vowel');
    assert.equal(classifySyllablePhoneticOnset('quente').onsetClass, 'unvoiced_stop');
    assert.equal(classifySyllablePhoneticOnset('gonguê').onsetClass, 'voiced_stop_flap');
    assert.equal(classifySyllablePhoneticOnset('gbê').onsetClass, 'voiced_stop_flap');
    assert.equal(classifySyllablePhoneticOnset('vovó').onsetClass, 'voiced_sonorant_fricative');
    assert.equal(classifySyllablePhoneticOnset('nhanhã').onsetClass, 'voiced_sonorant_fricative');
    assert.equal(classifySyllablePhoneticOnset('lhama').onsetClass, 'voiced_sonorant_fricative');
    assert.equal(classifySyllablePhoneticOnset('trouxe').onsetClass, 'sibilant_cluster');
    assert.equal(classifySyllablePhoneticOnset('estrela').onsetClass, 'sibilant_cluster');
    assert.equal(classifySyllablePhoneticOnset('xangô').onsetClass, 'sibilant_cluster');
    assert.equal(classifySyllablePhoneticOnset('chama').onsetClass, 'sibilant_cluster');
    assert.equal(classifySyllablePhoneticOnset('0').onsetClass, 'unknown');
    assert.equal(classifySyllablePhoneticOnset('𝄽').onsetClass, 'unknown');
    assert.equal(classifySyllablePhoneticOnset(null).onsetClass, 'unknown');
  });

  it('2. Précision P-Center <= 12 ms sur fricative ch-, groupe tr-, voisée v-/m- (/a/, /i/, /u/) et voyelle nue', () => {
    const rng = createSeededRng(2026);
    const totalSec = 1.2;

    const assertPCenter = (
      pcm: Float32Array,
      trueVowelSec: number,
      syllableText: string,
      expectedMinLeadSec: number
    ) => {
      const profile = computePhoneticPCenterProfile(pcm, SR);
      const loc = locatePhoneticPCenterWindow({
        profile,
        searchStartSec: 0.10,
        searchEndSec: 0.65,
        syllableText,
        mode: 'first_attack',
      });
      assert.equal(loc.found, true, `P-Center non détecté pour "${syllableText}"`);
      const errMs = Math.abs(loc.pCenterSec - trueVowelSec) * 1000;
      assert.ok(
        errMs <= 12,
        `Erreur P-Center trop grande pour "${syllableText}" : ${errMs.toFixed(1)} ms (> 12 ms)`
      );
      assert.ok(
        loc.consonantLeadSec >= expectedMinLeadSec,
        `Tête consonantique attendue >= ${(expectedMinLeadSec * 1000).toFixed(0)} ms sur "${syllableText}", reçu ${(loc.consonantLeadSec * 1000).toFixed(1)} ms`
      );
    };

    // a) Fricative sourde ch- (100 ms) -> voyelle à 0.40s
    const pcmCh = new Float32Array(Math.ceil(totalSec * SR));
    synthUnvoicedFricative(pcmCh, 0.30, 0.40, 2600, 6200, 0.16, rng);
    synthFormantColoredVowel(pcmCh, 0.40, 0.85, midiToFrequency(57), [0.55, 0.85, 0.62, 0.40, 0.24]);
    assertPCenter(pcmCh, 0.40, 'cha', 0.075);

    // b) Groupe sourd tr- (75 ms) -> voyelle à 0.38s
    const pcmTr = new Float32Array(Math.ceil(totalSec * SR));
    synthUnvoicedFricative(pcmTr, 0.305, 0.38, 2200, 5600, 0.13, rng);
    synthFormantColoredVowel(pcmTr, 0.38, 0.80, midiToFrequency(60), [0.55, 0.85, 0.62, 0.40, 0.24]);
    assertPCenter(pcmTr, 0.38, 'tra', 0.055);

    // c) Consonne voisée v- (70 ms) devant /a/, /i/ (F2/F3 haut) et /u/ (F1/F2 bas)
    const harmonicsPerVowel: Array<{ label: string; h: number[] }> = [
      { label: 'va', h: [0.45, 0.85, 0.72, 0.55, 0.30] },
      { label: 'vi', h: [0.50, 0.18, 0.08, 0.05, 0.05, 0.10, 0.35, 0.65, 0.55, 0.40] },
      { label: 'vu', h: [0.60, 0.78, 0.52, 0.22, 0.08] },
    ];
    for (const item of harmonicsPerVowel) {
      const pcmV = new Float32Array(Math.ceil(totalSec * SR));
      synthVoicedConsonant(pcmV, 0.30, 0.37, midiToFrequency(57), 0.11, 0.025, rng);
      synthFormantColoredVowel(pcmV, 0.37, 0.82, midiToFrequency(57), item.h);
      assertPCenter(pcmV, 0.37, item.label, 0.045);
    }

    // d) Voyelle nue "ão" -> P-Center <= 12 ms de 0.35s et tête quasi nulle
    const pcmVowel = new Float32Array(Math.ceil(totalSec * SR));
    synthFormantColoredVowel(pcmVowel, 0.35, 0.80, midiToFrequency(57), [0.50, 0.85, 0.60, 0.40]);
    assertPCenter(pcmVowel, 0.35, 'ão', 0);

    // Unification RhythmTapCaptureEngine & onsetDetector sur le P-Center (jamais sur la consonne sourde)
    const tapOnsets = detectVocalOnsetTimesSec(pcmCh, SR);
    assert.equal(tapOnsets.length, 1);
    assert.ok(Math.abs(tapOnsets[0] - 0.40) <= 0.012, `Tap onset doit pointer P-Center 0.40s, reçu ${tapOnsets[0]}`);
    assert.equal(hasSyllableAttack(pcmCh, SR, 0.31, 0.35, 'cha'), false, 'Pas de faux déclenchement pendant ch-');
    assert.equal(hasSyllableAttack(pcmCh, SR, 0.40, 0.55, 'cha'), true, 'Attaque détectée au P-Center de cha');
  });

  it('3. waveEnvelopeBins (24 bins ∈ [0,1]), protection TD-PSOLA 1:1 des consonnes & strip Firestore', () => {
    const rng = createSeededRng(777);
    const totalSec = 1.0;
    const pcm = new Float32Array(Math.ceil(totalSec * SR));
    synthUnvoicedFricative(pcm, 0.15, 0.25, 2800, 6500, 0.16, rng);
    synthHumanVowel(pcm, { startSec: 0.25, endSec: 0.70, f0Hz: midiToFrequency(57), amp: 0.24 });

    const curve = withEmptyLocalStorage(() =>
      extractContinuousPitchCurve(pcm, { sampleRate: SR, totalDurationSec: totalSec })
    );
    const rawSteps: VocalStepData[] = [
      {
        ...makeBenchmarkStep(0, true, 'cha', 59, 'B3', 0.15),
        audioStartSec: 0.25,
        audioEndSec: 0.70,
        physicalOnsetSec: 0.15,
        pCenterSec: 0.25,
        melodynePullPct: 100,
      },
      makeBenchmarkStep(1, true, '', 59, '───', 0.15),
      makeBenchmarkStep(2, true, '', 59, '───', 0.15),
      makeBenchmarkStep(3, true, '', 59, '───', 0.15),
    ];

    const annotated = annotateBricksConsonantAndEnvelope(rawSteps, pcm, SR, 0.25, 0.60, curve);
    const bins = annotated[0].waveEnvelopeBins ?? [];
    assert.equal(bins.length, 24);
    assert.ok(bins.every((b) => Number.isFinite(b) && b >= 0 && b <= 1));
    assert.ok((annotated[0].consonantHeadRatio ?? 0) >= 0.15);

    const shifted = correctAudioPitchWithMelodyne(pcm, SR, totalSec, curve, annotated, [], 0.25, 0.60);
    const consStart = Math.floor(0.155 * SR);
    const consEnd = Math.floor(0.245 * SR);
    let maxConsonantDiff = 0;
    for (let i = consStart; i < consEnd; i++) {
      const diff = Math.abs(shifted[i] - pcm[i]);
      if (diff > maxConsonantDiff) maxConsonantDiff = diff;
    }
    assert.equal(maxConsonantDiff, 0, `Consonne ch- doit être copiée bit-perfect 1:1 (maxDiff=${maxConsonantDiff})`);

    const project = createDefaultToadaProject();
    const pat = createDefaultVocalPattern('puxador', 'Pat 1');
    pat.mainSteps = annotated;
    project.patterns = [pat];
    project.slots = [];
    const lightPack = buildLightweightToadaScorePack(project, 'doc_1', 'maracatu');
    const publishedStep = lightPack.patterns[0].sungMainSteps[0];

    for (const forbidden of ['waveEnvelopeBins', 'audioStartSec', 'audioEndSec', 'physicalOnsetSec', 'pCenterSec']) {
      assert.equal(Object.prototype.hasOwnProperty.call(publishedStep, forbidden), false, `Champ transitoire ${forbidden} interdit dans Firestore`);
    }
  });
});
