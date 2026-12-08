/**
 * lot7ACappellaKeyAndTuning.test.ts
 * Suite unitaire permanente de validation du Lot 7 :
 * 1. Arbitrage conjoint de lisibilité (Ré Mineur 1♭ +55c vs Do# Mineur 4♯ -45c, et La Mineur 0 alt +60c vs Sol# Mineur 5♯ -40c)
 *    + alignement à 100 % des notes répétées sans zigzag de demi-ton.
 * 2. Rendu vocal accordé à `Voix : 0 %` (`vocalTuningCents = +55`, préservation vibrato > 85 %, consonnes sourdes 1:1, single-pass).
 * 3. Levée laid-back `+45 ms` à cheval sur barre de mesure (`que -> vi -> ra` lors de `reanalyzeNotesOnAlignedSyllables`)
 *    & honnêteté de la barre de doute (`isUncertain = true` + `alternativeNote = vraie note Prosogram`).
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { PitchCurvePoint } from '../../types/vocalPack.types';
import { createDefaultToadaProject, createDefaultVocalPattern } from '../../types/toadaProject.types';
import { midiToFrequency } from '../../utils/noteUtils';
import { extractContinuousPitchCurve } from '../pitchExtractor';
import { analyzeProjectACappellaKeyAndTuning } from '../aCappellaKeyAndTuningAnalyzer';
import { applyDetectedScaleToProject } from '../projectScaleAnalyzer';
import { correctAudioPitchWithMelodyne } from '../melodynePitchCorrector';
import { reanalyzeNotesOnAlignedSyllables } from '../syllableGuidedPitchReanalyzer';
import { buildAllowedPitchClasses } from '../scaleQuantizer';
import { runVocalDspTask } from '../../workers/vocalDspTaskRunner';
import {
  NATURAL_TEST_SR as SR,
  createSeededRng,
  makeBenchmarkStep,
  synthHumanVowel,
  synthUnvoicedFricative,
  withEmptyLocalStorage,
} from './naturalVoiceFixtures';

function buildToadasMinorTake(shiftCents: number, midis: number[], cadenceMidi: number): Float32Array {
  const shiftSt = shiftCents / 100;
  const noteDur = 0.22;
  const gap = 0.05;
  const cadDur = 0.36;
  const totalSec = 0.25 + midis.length * (noteDur + gap) + cadDur + 0.25;
  const pcm = new Float32Array(Math.ceil(totalSec * SR));
  midis.forEach((m, idx) => {
    const t0 = 0.15 + idx * (noteDur + gap);
    synthHumanVowel(pcm, {
      startSec: t0,
      endSec: t0 + noteDur,
      f0Hz: midiToFrequency(m + shiftSt),
      amp: 0.23,
      vibratoHz: 5.4,
      vibratoDepthSt: 0.45,
    });
  });
  const cadStart = 0.15 + midis.length * (noteDur + gap);
  synthHumanVowel(pcm, {
    startSec: cadStart,
    endSec: cadStart + cadDur,
    f0Hz: midiToFrequency(cadenceMidi + shiftSt),
    amp: 0.25,
    vibratoHz: 5.2,
    vibratoDepthSt: 0.40,
  });
  return pcm;
}

describe('Lot 7 — Détection Conjointe A Cappella, Accordage Cents & Levées Laid-Back', () => {
  it('1. Arbitrage de lisibilité Ré Mineur (+55c, 1♭) vs Do# Mineur (-45c, 4♯) et La Mineur (+60c, 0 alt) + 0 zigzag', () => {
    // Cas A : Mélodie en Ré Mineur chantée -55 cents trop bas (= Do# Mineur + 45c)
    // Inclut des notes répétées sur C4 (60) et F3 (53) qui zigzaguaient autour de ±50 cents
    const dMinMidis = [60, 60, 60, 60, 58, 57, 53, 53, 53, 55, 57];
    const pcm1 = buildToadasMinorTake(-55, dMinMidis, 50); // cadence finale D3 (50)
    const pcm2 = buildToadasMinorTake(-55, [57, 58, 60, 57, 55, 53, 52], 50);

    const pat1 = createDefaultVocalPattern('puxador', 'Phrase 1', 2, 88, 'C4');
    pat1.rawAudioSamples = pcm1;
    pat1.recordingResult = { pcm: pcm1, sampleRate: SR, recordedBpm: 88, t1OffsetSec: 0.15 };
    pat1.rawPitchCurve = withEmptyLocalStorage(() => extractContinuousPitchCurve(pcm1, { sampleRate: SR, totalDurationSec: pcm1.length / SR }));

    const pat2 = createDefaultVocalPattern('puxador', 'Phrase 2', 1, 88, 'C4');
    pat2.rawAudioSamples = pcm2;
    pat2.recordingResult = { pcm: pcm2, sampleRate: SR, recordedBpm: 88, t1OffsetSec: 0.15 };
    pat2.rawPitchCurve = withEmptyLocalStorage(() => extractContinuousPitchCurve(pcm2, { sampleRate: SR, totalDurationSec: pcm2.length / SR }));

    const resDMin = withEmptyLocalStorage(() => analyzeProjectACappellaKeyAndTuning([pat1, pat2], { lang: 'fr', referencePitchHz: 440 }));
    assert.equal(resDMin.root, 'D', `Doit élire Ré Mineur plutôt que Do# Mineur/Majeur, reçu ${resDMin.root} ${resDMin.mode}`);
    assert.equal(resDMin.mode, 'natural_minor');
    assert.equal(resDMin.accidentalsCount, 1);
    assert.ok(
      Math.abs(resDMin.vocalTuningCents - 55) <= 6,
      `Décalage attendu ≈ +55 cents (±6c), reçu ${resDMin.vocalTuningCents}`
    );

    // Vérifie 0 zigzag B3/C4 et E3/F3 une fois accordé et ré-analysé
    const project = createDefaultToadaProject();
    const noteSpanSec = 0.27; // noteDur (0.22) + gap (0.05) = 2 croches
    const syncBpm = 60 / (noteSpanSec * 2); // 111.11 BPM -> 2 doubles-croches = 0.27 s
    project.bpm = syncBpm;
    pat1.bpm = syncBpm;
    pat1.baseBpm = syncBpm;
    const stepDur = noteSpanSec / 2;
    pat1.hasAnacrusis = false;
    pat1.t1OffsetSec = 0.15;
    pat1.anacrusisSteps = [];
    pat1.mainSteps = [...dMinMidis, 50].map((m, idx) =>
      makeBenchmarkStep(idx * 2, true, `s${idx}`, m, 'C4', stepDur)
    ).flatMap((rootStep, idx) => [rootStep, makeBenchmarkStep(idx * 2 + 1, true, '', rootStep.midiNumber!, '───', stepDur)]);
    project.patterns = [pat1];

    const applied = withEmptyLocalStorage(() =>
      applyDetectedScaleToProject(project, resDMin.root, resDMin.mode, resDMin.referencePitch, 'fr', {
        vocalTuningCents: resDMin.vocalTuningCents,
        scaleLockEnabled: true,
      })
    );
    const activeBricks = applied.patterns[0].mainSteps.filter((s) => s.active && !s.isTie && s.note !== '───');
    const expectedAll = [...dMinMidis, 50];
    assert.deepEqual(activeBricks.map((b) => b.midiNumber), expectedAll, '100 % des notes répétées C4/F3 alignées sans zigzag');

    // Cas B : Mélodie en La Mineur chantée -60 cents (= Sol# Mineur + 40c) -> La Mineur (0 alt, +60c)
    const aMinMidis = [64, 64, 62, 60, 59, 60, 62, 60];
    const pcmA = buildToadasMinorTake(-60, aMinMidis, 57);
    const patA = createDefaultVocalPattern('puxador', 'La Mineur -60c', 1, 88, 'A3');
    patA.rawAudioSamples = pcmA;
    patA.recordingResult = { pcm: pcmA, sampleRate: SR, recordedBpm: 88, t1OffsetSec: 0.15 };
    patA.rawPitchCurve = withEmptyLocalStorage(() => extractContinuousPitchCurve(pcmA, { sampleRate: SR, totalDurationSec: pcmA.length / SR }));

    const resAMin = withEmptyLocalStorage(() => analyzeProjectACappellaKeyAndTuning([patA], { lang: 'fr', referencePitchHz: 440 }));
    assert.equal(resAMin.root, 'A');
    assert.equal(resAMin.mode, 'natural_minor');
    assert.equal(resAMin.accidentalsCount, 0);
    assert.ok(Math.abs(resAMin.vocalTuningCents - 60) <= 6, `Attendu +60 ± 6c, reçu ${resAMin.vocalTuningCents}`);
  });

  it('2. Rendu vocal accordé à Voix : 0 % (+55 cents) : fondamentale remontée, vibrato > 85 %, consonne 1:1 & single-pass', () => {
    const totalSec = 1.1;
    const pcm = new Float32Array(Math.ceil(totalSec * SR));
    const rng = createSeededRng(702);
    const consStart = 0.12;
    const vowelStart = 0.20;
    const vowelEnd = 0.92;
    synthUnvoicedFricative(pcm, consStart, vowelStart, 3000, 6500, 0.16, rng);
    synthHumanVowel(pcm, {
      startSec: vowelStart,
      endSec: vowelEnd,
      f0Hz: midiToFrequency(56.45), // A3 - 55 cents
      amp: 0.25,
      vibratoHz: 5.5,
      vibratoDepthSt: 0.65,
    });

    const rawCurve = withEmptyLocalStorage(() => extractContinuousPitchCurve(pcm, { sampleRate: SR, totalDurationSec: totalSec }));
    const step = makeBenchmarkStep(0, true, 'cha ', 57, 'A3', 0.45);
    step.physicalOnsetSec = consStart;
    step.pCenterSec = vowelStart;
    step.audioStartSec = vowelStart;
    step.audioEndSec = vowelEnd;
    step.consonantHeadRatio = (vowelStart - consStart) / (vowelEnd - consStart);
    step.melodynePullPct = 0; // Voix : 0 % !

    const tunedPcm = correctAudioPitchWithMelodyne(
      pcm, SR, totalSec, rawCurve, [step], [], 0.12, 0.85, undefined, undefined, { vocalTuningCents: 55 }
    );

    // 2a. Consonne sourde ch- 100 % intacte
    let maxConsDiff = 0;
    for (let i = Math.floor(consStart * SR); i < Math.floor((vowelStart - 0.01) * SR); i++) {
      maxConsDiff = Math.max(maxConsDiff, Math.abs(tunedPcm[i] - pcm[i]));
    }
    assert.ok(maxConsDiff < 1e-5, `Consonne sourde ch- doit être préservée 1:1 (diff=${maxConsDiff})`);

    // 2b. Fondamentale voyelle remontée à 57.00 ± 0.05 ST et vibrato > 85 % conservé
    const rawMidis = rawCurve
      .filter((p) => p.voiced && p.timeSec >= 0.30 && p.timeSec <= 0.84)
      .map((p) => p.midiFloat);
    const tunedCurve = withEmptyLocalStorage(() => extractContinuousPitchCurve(tunedPcm, { sampleRate: SR, totalDurationSec: totalSec }));
    const tunedMidis = tunedCurve
      .filter((p) => p.voiced && p.timeSec >= 0.30 && p.timeSec <= 0.84)
      .map((p) => p.midiFloat);
    const rawMean = rawMidis.reduce((a, b) => a + b, 0) / rawMidis.length;
    const tunedMean = tunedMidis.reduce((a, b) => a + b, 0) / tunedMidis.length;
    assert.ok(Math.abs(tunedMean - 57.0) <= 0.06, `Moyenne attendue 57.00 ± 0.06 ST, reçu ${tunedMean.toFixed(3)} (raw=${rawMean.toFixed(3)})`);

    const std = (arr: number[], mu: number) => Math.sqrt(arr.reduce((a, v) => a + (v - mu) ** 2, 0) / arr.length);
    const vibRatio = std(tunedMidis, tunedMean) / Math.max(1e-6, std(rawMidis, rawMean));
    assert.ok(vibRatio >= 0.85, `Vibrato conservé attendu >= 85 %, reçu ${(vibRatio * 100).toFixed(1)} %`);

    // 2c. Single-pass melodyne_and_shift (+55c + +2 ST = 59.00) via Worker runner
    const singlePassRes = runVocalDspTask('RENDER_CORRECTED_OR_SHIFTED_VOICE', {
      mode: 'melodyne_and_shift',
      pcm,
      sampleRate: SR,
      totalDurationSec: totalSec,
      rawPitchCurve: rawCurve,
      allSteps: [step],
      regions: [],
      tGridStart: 0.12,
      gridDur: 0.85,
      vocalTuningCents: 55,
      shiftSemitones: 2,
    });
    const spCurve = withEmptyLocalStorage(() => extractContinuousPitchCurve(singlePassRes.processedPCM, { sampleRate: SR, totalDurationSec: totalSec }));
    const spMidis = spCurve.filter((p) => p.voiced && p.timeSec >= 0.30 && p.timeSec <= 0.84).map((p) => p.midiFloat);
    const spMean = spMidis.reduce((a, b) => a + b, 0) / spMidis.length;
    assert.ok(Math.abs(spMean - 59.0) <= 0.08, `Single-pass (+55c + 2 ST) attendu 59.00 ± 0.08 ST, reçu ${spMean.toFixed(3)}`);
  });

  it('3. Levée laid-back (+45 ms) à cheval sur barre de mesure (que -> vi -> ra) & honnêteté de la barre de doute (?)', () => {
    const bpm = 88;
    const beatDur = 60 / bpm;
    const stepDur = beatDur / 4;
    const t1 = 0.15;
    const laidBackSec = 0.045;
    const totalSec = t1 + 3 * beatDur + 0.30;
    const pcm = new Float32Array(Math.ceil(totalSec * SR));
    const rng = createSeededRng(703);

    // M1.T1 (pas 0..3) : "que " sur F3 (53) en 1re croche [0, 1] -> son laid-back à +45ms
    // M1.T1 pas 3 (4e double-croche) : "vi " sur A3 (57) dont l'attaque glisse +45 ms après la barre M1.T2 !
    // M1.T2 pas 4 (temps 2) : "ra" sur G3 (55)
    const queAudioStart = t1 + laidBackSec;
    const viAudioStart = t1 + 3 * stepDur + laidBackSec; // déborde de +45 ms -> M1.T2 + 45 ms !
    const raAudioStart = t1 + 5 * stepDur + laidBackSec;

    synthHumanVowel(pcm, { startSec: queAudioStart, endSec: queAudioStart + 0.19, f0Hz: midiToFrequency(53), amp: 0.24 });
    synthUnvoicedFricative(pcm, viAudioStart - 0.025, viAudioStart, 2600, 5800, 0.08, rng);
    synthHumanVowel(pcm, { startSec: viAudioStart, endSec: viAudioStart + 0.11, f0Hz: midiToFrequency(57), amp: 0.24 });
    synthHumanVowel(pcm, { startSec: raAudioStart, endSec: raAudioStart + 0.22, f0Hz: midiToFrequency(55), amp: 0.23 });

    const curve = withEmptyLocalStorage(() => extractContinuousPitchCurve(pcm, { sampleRate: SR, totalDurationSec: totalSec }));
    const steps = Array.from({ length: 12 }, (_, idx) => makeBenchmarkStep(idx, false, '', 0, '', stepDur));
    steps[0] = makeBenchmarkStep(0, true, 'que ', 53, 'F3', stepDur);
    steps[1] = makeBenchmarkStep(1, true, '', 53, '───', stepDur);
    steps[3] = makeBenchmarkStep(3, true, 'vi ', 53, 'F3', stepDur); // 4e double-croche de T1 juste avant la barre T2 (pas 4)
    steps[5] = makeBenchmarkStep(5, true, 'ra', 55, 'G3', stepDur);

    const out = withEmptyLocalStorage(() =>
      reanalyzeNotesOnAlignedSyllables({
        steps,
        pitchCurve: curve,
        gridStartSec: t1,
        stepDurationSec: stepDur,
        beatDurationSec: beatDur,
        tonic: 'D',
        scaleType: 'natural_minor',
        allowedPitchClasses: buildAllowedPitchClasses('D', 'natural_minor'),
        pcm,
        sampleRate: SR,
        t1Sec: t1,
        grooveOffsetSec: laidBackSec,
      })
    );
    assert.equal(out[0].midiNumber, 53, 'que reste F3 (53)');
    assert.equal(out[3].midiNumber, 57, 'vi en 4e double-croche laid-back doit capter son vrai noyau aigu A3 (57), jamais F3 de que');
    assert.equal(out[5].midiNumber, 55, 'ra capte G3 (55)');

    // Honnêteté de la barre de doute (Cas A : note attirée par la gamme) :
    // E3 + 44c (52.44) sous pentatonique D mineure {D, F, G, A, C} -> attirée vers F3 (53), avec alternativeNote = E3 (jamais F#3).
    const makeDoubtCurve = (secondMidi: number): PitchCurvePoint[] => [
      ...Array.from({ length: 30 }, (_, k) => ({
        timeSec: 0.15 + k * 0.01,
        audioTimeSec: 0.15 + k * 0.01,
        midiFloat: 50.0,
        midi: 50.0,
        voiced: true,
        confidence: 0.95,
        rms: 0.24,
      })),
      ...Array.from({ length: 30 }, (_, k) => ({
        timeSec: 0.45 + k * 0.01,
        audioTimeSec: 0.45 + k * 0.01,
        midiFloat: secondMidi,
        midi: secondMidi,
        voiced: true,
        confidence: 0.92,
        rms: 0.24,
      })),
    ];
    const makeDoubtSteps = () => [
      makeBenchmarkStep(0, true, 'da', 50, 'D3', 0.15),
      makeBenchmarkStep(1, true, '', 50, '───', 0.15),
      makeBenchmarkStep(2, true, 'na', 53, 'F3', 0.15),
      makeBenchmarkStep(3, true, '', 53, '───', 0.15),
    ];
    const dOut = withEmptyLocalStorage(() =>
      reanalyzeNotesOnAlignedSyllables({
        steps: makeDoubtSteps(),
        pitchCurve: makeDoubtCurve(52.44),
        gridStartSec: 0.15,
        stepDurationSec: 0.15,
        beatDurationSec: 0.60,
        tonic: 'D',
        scaleType: 'pentatonic_minor',
        allowedPitchClasses: buildAllowedPitchClasses('D', 'pentatonic_minor'),
        vocalTuningCents: 1,
      })
    );
    assert.equal(dOut[2].isUncertain, true, 'Note attirée par la gamme hors de son centre acoustique obligatoirement en doute');
    assert.equal(dOut[2].doubtReason, 'out_of_scale');
    assert.equal(dOut[2].midiNumber, 53, 'Prieur gamme attire 52.44 vers F3 (53)');
    assert.equal(dOut[2].alternativeNote, 'E3', 'alternativeNote doit proposer la vraie note acoustique Prosogram (E3), jamais F#3');

    // Cas B : chromatisme franc E3 + 5c (52.05) -> conservé tel quel (E3) et signalé en doute hors gamme
    const dOutChromatic = withEmptyLocalStorage(() =>
      reanalyzeNotesOnAlignedSyllables({
        steps: makeDoubtSteps(),
        pitchCurve: makeDoubtCurve(52.05),
        gridStartSec: 0.15,
        stepDurationSec: 0.15,
        beatDurationSec: 0.60,
        tonic: 'D',
        scaleType: 'pentatonic_minor',
        allowedPitchClasses: buildAllowedPitchClasses('D', 'pentatonic_minor'),
        vocalTuningCents: 1,
      })
    );
    assert.equal(dOutChromatic[2].midiNumber, 52, 'Chromatisme franc E3 (52.05) préservé tel quel');
    assert.equal(dOutChromatic[2].isUncertain, true);
    assert.equal(dOutChromatic[2].doubtReason, 'out_of_scale');
    assert.equal(dOutChromatic[2].alternativeNote, 'F3');
  });
});
