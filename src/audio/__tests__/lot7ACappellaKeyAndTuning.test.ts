/**
 * lot7ACappellaKeyAndTuning.test.ts
 * Suite unitaire permanente de validation du Lot 7 & Lot 7b :
 * 1. Arbitrage conjoint de lisibilité (Ré Mineur 1♭ +55c vs Do# Mineur 4♯ -45c, et La Mineur 0 alt +60c vs Sol# Mineur 5♯ -40c)
 *    + alignement à 100 % des notes répétées sans zigzag de demi-ton.
 * 2. Rendu vocal accordé à `Voix : 0 %` (`vocalTuningCents = +55`, préservation vibrato > 85 %, consonnes sourdes 1:1, single-pass).
 * 3. Levée laid-back `+45 ms` à cheval sur barre de mesure (`que -> vi -> ra` lors de `reanalyzeNotesOnAlignedSyllables`)
 *    & honnêteté de la barre de doute (`isUncertain = true` + `alternativeNote = vraie note Prosogram`).
 * 4. Dérive A Cappella Inter-Phrases (`-55c / -35c / +18c` en Ré Mineur) : tonalité globale unique + `phraseTuningCents` par phrase
 *    + 0 faux dièse + convergence TD-PSOLA à `440 Hz ± 6 cents` + pilotage delta/0c Brut + calage anacrouse `[3]0 Negro`.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createDefaultToadaProject, createDefaultVocalPattern } from '../../types/toadaProject.types';
import { midiToFrequency } from '../../utils/noteUtils';
import { extractTimeAnchors } from '../../utils/timeAnchorParser';
import { resolveEffectivePatternTuningCents } from '../../utils/projectExtractionOptions';
import { buildMelodyneRenderSignature } from '../../utils/melodyneRenderSignature';
import { extractContinuousPitchCurve } from '../pitchExtractor';
import { analyzeProjectACappellaKeyAndTuning } from '../aCappellaKeyAndTuningAnalyzer';
import { applyDetectedScaleToProject, autoDetectAndApplyACappellaScaleToProject } from '../projectScaleAnalyzer';
import { correctAudioPitchWithMelodyne } from '../melodynePitchCorrector';
import { reanalyzeNotesOnAlignedSyllables } from '../syllableGuidedPitchReanalyzer';
import { buildAllowedPitchClasses } from '../scaleQuantizer';
import { autoSnapT1ToVocalOnset, computeExpectedVocalEntryOffsetSec } from '../vocalOnsetDetector';
import { runVocalDspTask } from '../../workers/vocalDspTaskRunner';
import {
  NATURAL_TEST_SR as SR,
  createSeededRng,
  makeBenchmarkStep,
  synthHumanVowel,
  synthUnvoicedFricative,
  withEmptyLocalStorage,
} from './naturalVoiceFixtures';
import {
  SYNC_BPM,
  buildSyncedMinorPattern,
  buildToadasMinorTake,
  buildViRaDoFlapTake,
  makeDoubtCurve,
  makeDoubtSteps,
  measureMeanCentsErrorOnNotes,
} from './lot7TestFixtures';

describe('Lot 7 & 7b — Détection Conjointe A Cappella, Dérive Inter-Phrases & Calage Anacrouse', () => {
  it('1. Arbitrage de lisibilité Ré Mineur (+55c, 1♭) vs Do# Mineur (-45c, 4♯) et La Mineur (+60c, 0 alt) + 0 zigzag', () => {
    const dMinMidis = [60, 60, 60, 60, 58, 57, 53, 53, 53, 55, 57];
    const pat1 = buildSyncedMinorPattern('Phrase 1', -55, dMinMidis, 50);
    const pat2 = buildSyncedMinorPattern('Phrase 2', -55, [57, 58, 60, 57, 55, 53, 52], 50);

    const resDMin = withEmptyLocalStorage(() => analyzeProjectACappellaKeyAndTuning([pat1, pat2], { lang: 'fr', referencePitchHz: 440 }));
    assert.equal(resDMin.root, 'D', `Doit élire Ré Mineur plutôt que Do# Mineur/Majeur, reçu ${resDMin.root} ${resDMin.mode}`);
    assert.equal(resDMin.mode, 'natural_minor');
    assert.equal(resDMin.accidentalsCount, 1);
    assert.ok(Math.abs(resDMin.vocalTuningCents - 55) <= 6, `Décalage attendu ≈ +55 cents (±6c), reçu ${resDMin.vocalTuningCents}`);

    const project = createDefaultToadaProject();
    project.bpm = SYNC_BPM;
    project.patterns = [pat1];
    const applied = withEmptyLocalStorage(() =>
      applyDetectedScaleToProject(project, resDMin.root, resDMin.mode, resDMin.referencePitch, 'fr', {
        vocalTuningCents: resDMin.vocalTuningCents,
        scaleLockEnabled: true,
      })
    );
    const activeBricks = applied.patterns[0].mainSteps.filter((s) => s.active && !s.isTie && s.note !== '───');
    assert.deepEqual(activeBricks.map((b) => b.midiNumber), [...dMinMidis, 50], '100 % des notes répétées C4/F3 alignées sans zigzag');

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
    synthHumanVowel(pcm, { startSec: vowelStart, endSec: vowelEnd, f0Hz: midiToFrequency(56.45), amp: 0.25, vibratoHz: 5.5, vibratoDepthSt: 0.65 });

    const rawCurve = withEmptyLocalStorage(() => extractContinuousPitchCurve(pcm, { sampleRate: SR, totalDurationSec: totalSec }));
    const step = makeBenchmarkStep(0, true, 'cha ', 57, 'A3', 0.45);
    step.physicalOnsetSec = consStart;
    step.pCenterSec = vowelStart;
    step.audioStartSec = vowelStart;
    step.audioEndSec = vowelEnd;
    step.consonantHeadRatio = (vowelStart - consStart) / (vowelEnd - consStart);
    step.melodynePullPct = 0;

    const tunedPcm = correctAudioPitchWithMelodyne(pcm, SR, totalSec, rawCurve, [step], [], 0.12, 0.85, undefined, undefined, { vocalTuningCents: 55 });
    let maxConsDiff = 0;
    for (let i = Math.floor(consStart * SR); i < Math.floor((vowelStart - 0.01) * SR); i++) {
      maxConsDiff = Math.max(maxConsDiff, Math.abs(tunedPcm[i] - pcm[i]));
    }
    assert.ok(maxConsDiff < 1e-5, `Consonne sourde ch- doit être préservée 1:1 (diff=${maxConsDiff})`);

    const rawMidis = rawCurve.filter((p) => p.voiced && p.timeSec >= 0.30 && p.timeSec <= 0.84).map((p) => p.midiFloat);
    const tunedCurve = withEmptyLocalStorage(() => extractContinuousPitchCurve(tunedPcm, { sampleRate: SR, totalDurationSec: totalSec }));
    const tunedMidis = tunedCurve.filter((p) => p.voiced && p.timeSec >= 0.30 && p.timeSec <= 0.84).map((p) => p.midiFloat);
    const rawMean = rawMidis.reduce((a, b) => a + b, 0) / rawMidis.length;
    const tunedMean = tunedMidis.reduce((a, b) => a + b, 0) / tunedMidis.length;
    assert.ok(Math.abs(tunedMean - 57.0) <= 0.06, `Moyenne attendue 57.00 ± 0.06 ST, reçu ${tunedMean.toFixed(3)} (raw=${rawMean.toFixed(3)})`);

    const std = (arr: number[], mu: number) => Math.sqrt(arr.reduce((a, v) => a + (v - mu) ** 2, 0) / arr.length);
    const vibRatio = std(tunedMidis, tunedMean) / Math.max(1e-6, std(rawMidis, rawMean));
    assert.ok(vibRatio >= 0.85, `Vibrato conservé attendu >= 85 %, reçu ${(vibRatio * 100).toFixed(1)} %`);

    const singlePassRes = runVocalDspTask('RENDER_CORRECTED_OR_SHIFTED_VOICE', {
      mode: 'melodyne_and_shift', pcm, sampleRate: SR, totalDurationSec: totalSec, rawPitchCurve: rawCurve,
      allSteps: [step], regions: [], tGridStart: 0.12, gridDur: 0.85, vocalTuningCents: 55, shiftSemitones: 2,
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

    const queAudioStart = t1 + laidBackSec;
    const viAudioStart = t1 + 3 * stepDur + laidBackSec;
    const raAudioStart = t1 + 5 * stepDur + laidBackSec;
    synthHumanVowel(pcm, { startSec: queAudioStart, endSec: queAudioStart + 0.19, f0Hz: midiToFrequency(53), amp: 0.24 });
    synthUnvoicedFricative(pcm, viAudioStart - 0.025, viAudioStart, 2600, 5800, 0.08, rng);
    synthHumanVowel(pcm, { startSec: viAudioStart, endSec: viAudioStart + 0.11, f0Hz: midiToFrequency(57), amp: 0.24 });
    synthHumanVowel(pcm, { startSec: raAudioStart, endSec: raAudioStart + 0.22, f0Hz: midiToFrequency(55), amp: 0.23 });

    const curve = withEmptyLocalStorage(() => extractContinuousPitchCurve(pcm, { sampleRate: SR, totalDurationSec: totalSec }));
    const steps = Array.from({ length: 12 }, (_, idx) => makeBenchmarkStep(idx, false, '', 0, '', stepDur));
    steps[0] = makeBenchmarkStep(0, true, 'que ', 53, 'F3', stepDur);
    steps[1] = makeBenchmarkStep(1, true, '', 53, '───', stepDur);
    steps[3] = makeBenchmarkStep(3, true, 'vi ', 53, 'F3', stepDur);
    steps[5] = makeBenchmarkStep(5, true, 'ra', 55, 'G3', stepDur);

    const out = withEmptyLocalStorage(() =>
      reanalyzeNotesOnAlignedSyllables({
        steps, pitchCurve: curve, gridStartSec: t1, stepDurationSec: stepDur, beatDurationSec: beatDur,
        tonic: 'D', scaleType: 'natural_minor', allowedPitchClasses: buildAllowedPitchClasses('D', 'natural_minor'),
        pcm, sampleRate: SR, t1Sec: t1, grooveOffsetSec: laidBackSec,
      })
    );
    assert.equal(out[0].midiNumber, 53, 'que reste F3 (53)');
    assert.equal(out[3].midiNumber, 57, 'vi en 4e double-croche laid-back capte A3 (57)');
    assert.equal(out[5].midiNumber, 55, 'ra capte G3 (55)');

    const dOut = withEmptyLocalStorage(() =>
      reanalyzeNotesOnAlignedSyllables({
        steps: makeDoubtSteps(), pitchCurve: makeDoubtCurve(52.18), gridStartSec: 0.15, stepDurationSec: 0.15,
        beatDurationSec: 0.60, tonic: 'D', scaleType: 'pentatonic_minor',
        allowedPitchClasses: buildAllowedPitchClasses('D', 'pentatonic_minor'), vocalTuningCents: 1,
      })
    );
    assert.equal(dOut[2].isUncertain, true);
    assert.equal(dOut[2].doubtReason, 'out_of_scale');
    assert.equal(dOut[2].midiNumber, 53);
    assert.equal(dOut[2].alternativeNote, 'E3');

    const dOutChromatic = withEmptyLocalStorage(() =>
      reanalyzeNotesOnAlignedSyllables({
        steps: makeDoubtSteps(), pitchCurve: makeDoubtCurve(52.05), gridStartSec: 0.15, stepDurationSec: 0.15,
        beatDurationSec: 0.60, tonic: 'D', scaleType: 'pentatonic_minor',
        allowedPitchClasses: buildAllowedPitchClasses('D', 'pentatonic_minor'), vocalTuningCents: 1,
      })
    );
    assert.equal(dOutChromatic[2].midiNumber, 52);
    assert.equal(dOutChromatic[2].isUncertain, true);
    assert.equal(dOutChromatic[2].doubtReason, 'out_of_scale');
    assert.equal(dOutChromatic[2].alternativeNote, 'F3');
  });

  it('4. Dérive A Cappella Inter-Phrases (-55c / -35c / +18c en Ré Mineur) : phraseTuningCents, 0 faux dièse, TD-PSOLA 440Hz ± 6c & anacrouse [3]0 Negro', async () => {
    const p1Notes = [60, 60, 58, 57, 55, 53];
    const p2Notes = [57, 55, 53, 55, 57];
    const p3Notes = [53, 55, 57, 58, 60];

    const pat1 = buildSyncedMinorPattern('Phrase 1 (-55c)', -55, p1Notes, 50);
    const pat2 = buildSyncedMinorPattern('Phrase 2 (-35c)', -35, p2Notes, 50);
    const pat3 = buildSyncedMinorPattern('Phrase 3 (+18c)', +18, p3Notes, 53);

    const project = createDefaultToadaProject();
    project.bpm = SYNC_BPM;
    project.patterns = [pat1, pat2, pat3];
    project.activePatternId = pat1.id;

    const applied = withEmptyLocalStorage(() => autoDetectAndApplyACappellaScaleToProject(project, 'fr'));
    assert.equal(applied.sungScaleRoot, 'D', `Tonalité globale attendue Ré Mineur, reçu ${applied.sungScaleRoot} ${applied.sungScaleMode}`);
    assert.equal(applied.sungScaleMode, 'natural_minor');

    const [u1, u2, u3] = applied.patterns;
    assert.ok(typeof u1.phraseTuningCents === 'number' && Math.abs(u1.phraseTuningCents - 55) <= 8, `Phrase 1 attendue +55 ± 8c, reçu ${u1.phraseTuningCents}`);
    assert.ok(typeof u2.phraseTuningCents === 'number' && Math.abs(u2.phraseTuningCents - 35) <= 8, `Phrase 2 attendue +35 ± 8c, reçu ${u2.phraseTuningCents}`);
    assert.ok(typeof u3.phraseTuningCents === 'number' && Math.abs(u3.phraseTuningCents - (-18)) <= 8, `Phrase 3 attendue -18 ± 8c, reçu ${u3.phraseTuningCents}`);

    const dMinorSet = buildAllowedPitchClasses('D', 'natural_minor');
    const expectedSets = [[...p1Notes, 50], [...p2Notes, 50], [...p3Notes, 53]];
    applied.patterns.forEach((pat, idx) => {
      const bricks = pat.mainSteps.filter((s) => s.active && !s.isTie && s.note !== '───');
      assert.deepEqual(bricks.map((b) => b.midiNumber), expectedSets[idx], `Phrase ${idx + 1} : 100 % des notes exactes en Ré Mineur`);
      for (const b of bricks) {
        assert.ok(dMinorSet.has(((b.midiNumber! % 12) + 12) % 12), `Aucun faux dièse (F#3/C#4) sur Phrase ${idx + 1}, reçu ${b.note}`);
      }

      // Rendu TD-PSOLA à Voix : 0 % avec effectiveTuningCents(p) -> converge à 440 Hz ± 6 cents
      const effCents = resolveEffectivePatternTuningCents(applied, pat);
      const zeroPullSteps = pat.mainSteps.map((s) => ({ ...s, melodynePullPct: 0 }));
      const totalSec = pat.rawAudioSamples!.length / SR;
      const rendered = correctAudioPitchWithMelodyne(
        pat.rawAudioSamples!, SR, totalSec, pat.rawPitchCurve!, zeroPullSteps, [], 0.15, totalSec - 0.15,
        undefined, undefined, { vocalTuningCents: effCents }
      );
      const meanErrCents = measureMeanCentsErrorOnNotes(rendered, expectedSets[idx]);
      assert.ok(Math.abs(meanErrCents) <= 6, `TD-PSOLA Phrase ${idx + 1} (eff=${effCents}c) doit converger à 440 Hz ± 6c, erreur=${meanErrCents.toFixed(1)}c`);
    });

    // Ajustement manuel +5c (décale projet + chaque phrase) puis 0c Brut (remet tout à 0)
    const shifted = withEmptyLocalStorage(() =>
      applyDetectedScaleToProject(applied, 'D', 'natural_minor', undefined, 'fr', {
        tuningDeltaCents: 5,
        phraseTuningMode: 'shift_delta',
        scaleLockEnabled: true,
      })
    );
    assert.equal(shifted.vocalTuningCents, (applied.vocalTuningCents ?? 0) + 5);
    assert.equal(shifted.patterns[0].phraseTuningCents, u1.phraseTuningCents! + 5);
    assert.equal(shifted.patterns[2].phraseTuningCents, u3.phraseTuningCents! + 5);

    const resetRaw = withEmptyLocalStorage(() =>
      applyDetectedScaleToProject(shifted, 'D', 'natural_minor', undefined, 'fr', {
        vocalTuningCents: 0,
        phraseTuningMode: 'reset_zero',
        scaleLockEnabled: true,
      })
    );
    assert.equal(resetRaw.vocalTuningCents, 0);
    resetRaw.patterns.forEach((p) => assert.equal(p.phraseTuningCents, 0));

    // Assainissement Firestore : jamais `undefined`
    const { sanitizePatternForFirestore } = await import('../../services/toadaPublishHelpers');
    const sanitized = sanitizePatternForFirestore(u1);
    assert.equal(sanitized.phraseTuningCents, u1.phraseTuningCents);
    const patNoTuning = createDefaultVocalPattern('puxador', 'Vide', 1, 88, 'C4');
    const sanitizedEmpty = sanitizePatternForFirestore(patNoTuning);
    assert.equal('phraseTuningCents' in sanitizedEmpty, false);

    // Calage anacrouse à contretemps `[3]0 Negro [4]vem de Lu[1]anda` = -1.5 * beatDur
    const bpm88 = 88;
    const beatDur88 = 60 / bpm88;
    const { timeAnchors } = extractTimeAnchors('*[3]0 Negro [4]vem de Lu[1]anda [2]Trazen*', 4, false, 2);
    const entryOffset = computeExpectedVocalEntryOffsetSec(bpm88, timeAnchors, true, 4);
    assert.ok(
      Math.abs(entryOffset - (-1.5 * beatDur88)) < 0.002,
      `[3]0 Negro doit viser -1.5 temps (${(-1.5 * beatDur88).toFixed(3)}s), reçu ${entryOffset.toFixed(3)}s`
    );
    const snapPcm = new Float32Array(Math.ceil(4.0 * SR));
    synthHumanVowel(snapPcm, { startSec: 1.44, endSec: 1.72, f0Hz: midiToFrequency(60), amp: 0.28 });
    const snappedT1 = autoSnapT1ToVocalOnset({
      pcm: snapPcm, sampleRate: SR, bpm: bpm88, timeAnchors, hasAnacrusis: true, beatsPerMeasure: 4, expectedT1Sec: 2.46,
    });
    assert.ok(Math.abs(snappedT1 - 2.46) <= 0.035, `autoSnapT1 sur attaque à 1.44s attendu ≈ 2.46s, reçu ${snappedT1}s`);
  });

  it('5. Non-boucle buildMelodyneRenderSignature : signature identique après écriture de correctedAudioSamples', () => {
    const baseSteps = makeDoubtSteps();
    const sigBefore = buildMelodyneRenderSignature({
      patternId: 'pat-negro', rawPcmLength: 264600, sampleRate: 44100, vocalTuningCents: 46,
      referencePitchHz: 440, tGridStart: 0, gridDur: 4.09, totalDurationSec: 4.34,
      regions: [{ id: 'r1', startSec: 0.2, endSec: 1.4, pitchCenterPct: 75, driftCorrectionPct: 60, flattenPct: 10 }],
      allSteps: baseSteps,
    });
    const clonedSteps = baseSteps.map((s) => ({ ...s, isUncertain: !s.isUncertain, alternativeNote: 'G3', syllable: `${s.syllable}*` }));
    const sigAfterRefChange = buildMelodyneRenderSignature({
      patternId: 'pat-negro', rawPcmLength: 264600, sampleRate: 44100, vocalTuningCents: 46,
      referencePitchHz: 440, tGridStart: 0, gridDur: 4.09, totalDurationSec: 4.34,
      regions: [{ id: 'r1', startSec: 0.2, endSec: 1.4, pitchCenterPct: 75, driftCorrectionPct: 60, flattenPct: 10 }],
      allSteps: clonedSteps,
    });
    assert.equal(sigAfterRefChange, sigBefore, 'Changer les références ou métadonnées UI ne doit jamais relancer le Worker');
    const changedSteps = baseSteps.map((s, idx) => (idx === 0 ? { ...s, midiNumber: 52 } : s));
    const sigMidiChanged = buildMelodyneRenderSignature({
      patternId: 'pat-negro', rawPcmLength: 264600, sampleRate: 44100, vocalTuningCents: 46,
      referencePitchHz: 440, tGridStart: 0, gridDur: 4.09, totalDurationSec: 4.34,
      regions: [{ id: 'r1', startSec: 0.2, endSec: 1.4, pitchCenterPct: 75, driftCorrectionPct: 60, flattenPct: 10 }],
      allSteps: changedSteps,
    });
    assert.notEqual(sigMidiChanged, sigBefore);
  });

  it('6. Capture arche vi-ra-do (/ɾ/ battu legato_melisma -> A3 sur ra) & 0 faux doute à +25 cents en Ré Mineur', () => {
    const { pcm, steps, beatDur, t1 } = buildViRaDoFlapTake();
    const curve = withEmptyLocalStorage(() => extractContinuousPitchCurve(pcm, { sampleRate: SR, totalDurationSec: pcm.length / SR }));
    const out = withEmptyLocalStorage(() =>
      reanalyzeNotesOnAlignedSyllables({
        steps, pitchCurve: curve, gridStartSec: t1, stepDurationSec: beatDur / 4, beatDurationSec: beatDur,
        tonic: 'D', scaleType: 'natural_minor', allowedPitchClasses: buildAllowedPitchClasses('D', 'natural_minor'),
        pcm, sampleRate: SR, t1Sec: t1,
      })
    );
    assert.equal(out[3].midiNumber, 53, 'vi capte F3 (53)');
    assert.equal(out[4].midiNumber, 57, 'ra sur battue /ɾ/ legato_melisma capte 100 % du temps A3 (57), jamais F3 (53)');
    assert.equal(out[6].midiNumber, 52, 'do à +25 cents de E3 reste E3 (52)');
    assert.equal(out[6].isUncertain, false, 'Note à 25 cents d un degré de Ré Mineur ne lève aucun faux doute');
  });
});
