/**
 * monophonicVocalInfallibility.test.ts
 * Tests de non-régression « Melodyne Voix Seule Infaillible » + Vérité Métrique, Rubato 94/88 BPM & Courbe Perceptive (< 142 lignes).
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { PitchCurvePoint, VocalPackExport } from '../../types/vocalPack.types';
import { midiToFrequency } from '../../utils/noteUtils';
import { resolveCanonicalGridOrigin } from '../vocalGridPhaseLocker';
import { conditionLinearAnalysisPcm } from '../../utils/wavEncoder';
import { extractContinuousPitchCurve } from '../pitchExtractor';
import { isVoicedPitchPoint } from '../pitchCurveCleaner';
import { smoothPerceptualPitchCurve } from '../vocalPerceptualCurveSmoother';
import { alignSyllablesWithVocalDtw } from '../syllableVocalDtwAligner';
import { reanalyzeNotesOnAlignedSyllables } from '../syllableGuidedPitchReanalyzer';
import { extractPatternMelodicData } from '../melodicExtractionHelper';
import { resetLivret1MelodicData } from '../livretResetHelper';
import { extractTimeAnchors } from '../../utils/timeAnchorParser';
import { applyLyricsSyllablesToSteps } from '../../utils/syllableAligner';
import { syllabifyPortugueseWord } from '../../utils/syllableSplitter';
import { TEST_SR as SR, synthFormanticVowel, makeTestVocalStep as makeStep, synthNegroRubato94On88Pcm } from './vocalInfallibilityTestFixtures';

describe('Melodyne Voix Seule Infaillible — Vérité Métrique, Rubato & Continuité Perceptive', () => {
  it('1. Test Zéro-Décalage Latence : ré-extraire avec hardwareLatencyMs = -272 ne décale PAS pitchCurve par rapport à M1•T1', () => {
    const bpm = 88, beatsPerMeasure = 4, measuresCount = 2, hasAnacrusis = true;
    const origin = resolveCanonicalGridOrigin({ bpm, beatsPerMeasure, measuresCount, hasAnacrusis });
    const rawT1 = origin.canonicalT1Sec, rawPCM = new Float32Array(Math.ceil(origin.totalDurationSec * SR));
    synthFormanticVowel(rawPCM, rawT1 + 0.010, rawT1 + 0.320, midiToFrequency(64), 0.25);

    const ext1 = extractPatternMelodicData({
      rawPCM, sampleRate: SR, bpm, timeSignature: '4/4', measuresCount, beatsPerMeasure,
      beatResolutions: [4, 4, 4, 4], hasAnacrusis, referencePitch: 'A3', t1OffsetSec: rawT1, hardwareLatencyMs: -272, enablePhaseLock: false,
    });
    const firstVoiced1 = ext1.pitchCurve.find(isVoicedPitchPoint)!;
    assert.ok(firstVoiced1 && Math.abs(firstVoiced1.timeSec - origin.canonicalT1Sec) <= 0.030);

    const reExt = resetLivret1MelodicData({
      rawAudio: ext1.cleanPCM, sampleRate: SR, totalDurationSec: ext1.totalDurationSec,
      activePattern: { id: 'p1', measuresCount: 2, hasAnacrusis: true, t1OffsetSec: rawT1 } as any,
      initialPack: ext1.pack as VocalPackExport, beatsPerMeasure, measuresCount, hasAnacrusis,
      t1OffsetSec: origin.canonicalT1Sec, smoothingLevel: 0, tonic: 'A', scaleType: 'natural_minor', hardwareLatencyMs: -272,
    });
    assert.ok(Math.abs(reExt.freshCurve.find(isVoicedPitchPoint)!.timeSec - firstVoiced1.timeSec) <= 0.006);
  });

  it('2. Test Anticipation Syncopée ("Tra" à E4 = 329.6 Hz chanté -140 ms avant M1•T2 en La Mineur) -> E4 (MIDI 64, isUncertain = false)', () => {
    const bpm = 88, beatDur = 60 / bpm, stepDur = beatDur / 4, totalSec = 2.4, pcm = new Float32Array(Math.ceil(totalSec * SR));
    synthFormanticVowel(pcm, 0.020, 0.380, midiToFrequency(56), 0.22);
    synthFormanticVowel(pcm, 0.542, 0.674, 329.628, 0.26);
    synthFormanticVowel(pcm, 1.025, 1.320, 220.0, 0.20);

    const pitchCurve = extractContinuousPitchCurve(pcm, { sampleRate: SR, totalDurationSec: totalSec });
    const steps = Array.from({ length: 12 }, (_, i) => makeStep(i, false));
    steps[0] = makeStep(0, true, 'da', 57, 'A3'); steps[1] = makeStep(1, true, '', 57, '───');
    steps[4] = makeStep(4, true, 'Tra', 57, 'A3'); steps[5] = makeStep(5, true, '', 57, '───');
    steps[6] = makeStep(6, true, 'zen', 57, 'A3'); steps[7] = makeStep(7, true, '', 57, '───');

    const dtwWins = alignSyllablesWithVocalDtw({ steps, pitchCurve, gridStartSec: 0, beatDurationSec: beatDur, pcm, sampleRate: SR });
    assert.ok(dtwWins[1].audioStartSec >= 0.52 && dtwWins[1].audioStartSec <= 0.58);
    const analyzed = reanalyzeNotesOnAlignedSyllables({ steps, pitchCurve, gridStartSec: 0, stepDurationSec: stepDur, beatDurationSec: beatDur, tonic: 'A', scaleType: 'natural_minor', pcm, sampleRate: SR });
    assert.equal(analyzed[4].midiNumber, 64); assert.equal(analyzed[4].isUncertain, false);
    assert.equal(analyzed[0].midiNumber, 56); assert.equal(analyzed[6].midiNumber, 57);
  });

  it('3. Test Préservation des Voyelles Courtes ("zen", "ba", "que", "vi" : doubles-croches 110 ms à G3 + coupe plongeons < F3)', () => {
    const pcm = new Float32Array(Math.ceil(1.2 * SR)), g3Hz = midiToFrequency(55), slotStarts = [0.10, 0.26, 0.42, 0.58];
    for (let sIdx = 0; sIdx < slotStarts.length; sIdx++) {
      const st = slotStarts[sIdx], vEnd = st + 0.095;
      for (let i = Math.floor((st - 0.015) * SR); i < Math.floor(st * SR); i++) pcm[i] = 0.04 * Math.sin(2 * Math.PI * 5200 * (i / SR)) * (i % 2 === 0 ? 1 : -0.8);
      synthFormanticVowel(pcm, st, vEnd, g3Hz, sIdx % 2 === 1 ? 0.048 : 0.14);
      for (let i = Math.floor(vEnd * SR); i < Math.floor((vEnd + 0.010) * SR); i++) pcm[i] = 0.008 * Math.sin(2 * Math.PI * midiToFrequency(50) * (i / SR));
    }
    assert.equal(conditionLinearAnalysisPcm(pcm, SR).length, pcm.length);
    const curve = extractContinuousPitchCurve(pcm, { sampleRate: SR, totalDurationSec: 1.2 });
    for (const st of slotStarts) {
      const segVoiced = curve.filter((p) => isVoicedPitchPoint(p) && p.timeSec >= st && p.timeSec <= st + 0.095);
      assert.ok(segVoiced.length >= 8);
      assert.equal(Math.round(segVoiced.map((p) => p.midiFloat).sort((a, b) => a - b)[segVoiced.length >> 1]), 55);
    }
    assert.equal(curve.filter((p) => isVoicedPitchPoint(p) && p.midiFloat < 53.0).length, 0);
  });

  it('4. Test Phrase "Negro" chantée à 94 BPM sur grille 88 BPM : briques verrouillées sur leurs temps exacts + 0 décalage de note + courbe projetée', () => {
    const bpm = 88, beatDur = 60 / bpm;
    const rawLine = '*[3]_ Negro _ [4]vem _ de _ Lu[1]anda _ [2]Trazen[3]_ do _ o _ [4]baque _ vir[1]ado _ [2]nação*';
    const { timeAnchors, cleanText } = extractTimeAnchors(rawLine, 4, false);
    const origin = resolveCanonicalGridOrigin({ bpm, beatsPerMeasure: 4, measuresCount: 2, hasAnacrusis: true });
    const rawPCM = synthNegroRubato94On88Pcm(origin.totalDurationSec + 0.4, origin.canonicalT1Sec, 88, 94);

    const ext = extractPatternMelodicData({
      rawPCM, sampleRate: SR, bpm, timeSignature: '4/4', measuresCount: 2, beatsPerMeasure: 4, beatResolutions: [4, 4, 4, 4],
      hasAnacrusis: true, referencePitch: 'A3', t1OffsetSec: origin.canonicalT1Sec, assignedLyricsText: cleanText, timeAnchors,
    });
    assert.ok(ext.alphaRubato >= 0.90 && ext.alphaRubato <= 0.97, `alphaRubato estimé autour de 88/94=0.936 (reçu ${ext.alphaRubato})`);
    // Vérification stricte des positions métriques ET des hauteurs MIDI
    assert.equal(ext.anacrusisSteps[8].active, false, 'Ana•T3.1 vide (_)');
    assert.equal(ext.anacrusisSteps[9].syllable?.trim(), 'Ne'); assert.equal(ext.anacrusisSteps[9].midiNumber, 59, 'Ne = Ana•T3.2 B3');
    assert.equal(ext.anacrusisSteps[12].syllable?.trim(), 'vem'); assert.equal(ext.anacrusisSteps[12].midiNumber, 60, 'vem = Ana•T4.1 C4');
    assert.equal(ext.mainSteps[0].syllable?.trim(), 'an'); assert.equal(ext.mainSteps[0].midiNumber, 57, 'an = M1•T1.1 A3');
    assert.equal(ext.mainSteps[4].syllable?.trim(), 'Tra'); assert.equal(ext.mainSteps[4].midiNumber, 64, 'Tra = M1•T2.1 E4');
    assert.equal(ext.mainSteps[6].syllable?.trim(), 'zen'); assert.equal(ext.mainSteps[6].midiNumber, 57, 'zen = M1•T2.3 A3');
    assert.equal(ext.mainSteps[12].syllable?.trim(), 'ba'); assert.equal(ext.mainSteps[12].midiNumber, 55, 'ba = M1•T4.1 G3');
    assert.equal(ext.mainSteps[16].syllable?.trim(), 'ra'); assert.equal(ext.mainSteps[16].midiNumber, 64, 'ra = M2•T1.1 E4');
    assert.equal(ext.mainSteps[18].syllable?.trim(), 'do'); assert.equal(ext.mainSteps[18].midiNumber, 57, 'do = M2•T1.3 A3');
    assert.equal(ext.mainSteps[20].syllable?.trim(), 'na'); assert.equal(ext.mainSteps[20].midiNumber, 64, 'na = M2•T2.1 E4');
    // Alignement visuel de pitchCurve projetée sous M2•T1.1 ("ra" = E4)
    const raStart = origin.canonicalT1Sec + 4 * beatDur + 0.03, raEnd = origin.canonicalT1Sec + 4.45 * beatDur;
    const raCurvePts = ext.pitchCurve.filter((p) => isVoicedPitchPoint(p) && p.timeSec >= raStart && p.timeSec <= raEnd);
    assert.ok(raCurvePts.length >= 4 && Math.round(raCurvePts[raCurvePts.length >> 1].midiFloat) === 64, 'Courbe E4 projetée pile sous ra (M2•T1.1)');
  });

  it('5. Test vir[1]ado ➔ vi + [1]ra-do : "ra" bien placé sur le pas 0 du Temps 1 (et syllabation V-CV)', () => {
    assert.deepEqual(syllabifyPortugueseWord('virado'), ['vi', 'ra', 'do']);
    const { timeAnchors } = extractTimeAnchors('*[4]baque _ vir[1]ado _ [2]nação*', 4, false);
    assert.deepEqual(timeAnchors[0].syllables?.map((s) => s.trim()), ['ba', 'que', 'vi'], 'vi rattaché avant [1]');
    assert.deepEqual(timeAnchors[1].syllables?.map((s) => s.trim()), ['ra', 'do'], 'ra-do à partir de [1]');
    const blank = Array.from({ length: 36 }, (_, i) => makeStep(i, false));
    const aligned = applyLyricsSyllablesToSteps(blank, undefined, timeAnchors, 4, 4);
    assert.equal(aligned[16].syllable?.trim(), 'ra', '"ra" verrouillé sur le pas 0 de M1•T1');
    assert.equal(aligned[18].syllable?.trim(), 'do', '"do" verrouillé sur M1•T1.3');
  });

  it('6. Test Rendu Visuel Piano Roll (vocalPerceptualCurveSmoother) : coupe "d" 40 ms sans pont > 15 ms, ponte micro-trou 10 ms & réduit jitter 40 Hz > 80 %', () => {
    const raw: PitchCurvePoint[] = [];
    for (let ms = 0; ms <= 540; ms += 5) {
      const t = ms / 1000;
      const inDip = ms >= 185 && ms <= 220; // Creux consonantique 'd' de 40 ms plongeant vers F3 (53) entre A3 (57) et E4 (64)
      const inMicroGap = ms === 90; // Micro-lacune isolée de 10 ms (<= 15 ms) sur le plateau A3 (57)
      const jitter = ms >= 225 ? 0.25 * Math.sin(2 * Math.PI * 40 * t) : 0; // Jitter ±0.25 st à 40 Hz sur E4
      const m = ms < 185 ? 57.0 : (inDip ? 53.0 : 64.0 + jitter);
      raw.push({
        timeSec: t,
        midiFloat: inMicroGap ? 0 : m,
        midi: inMicroGap ? null : m,
        voiced: !inMicroGap,
        rms: inMicroGap ? 0.0005 : (inDip ? 0.04 : 0.20),
        confidence: inMicroGap ? 0 : (inDip ? 0.65 : 0.94),
      });
    }
    const smoothed = smoothPerceptualPitchCurve(raw);
    const dipPts = smoothed.filter((p) => p.timeSec >= 0.185 && p.timeSec <= 0.220);
    assert.ok(dipPts.every((p) => p.voiced === false && !p.isBridge), 'Aucun pont isBridge ni aiguille F3 sur un creux consonantique de 40 ms (> 15 ms)');
    const microBridge = smoothed.find((p) => Math.abs(p.timeSec - 0.090) < 1e-4);
    assert.ok(microBridge && microBridge.voiced === true && microBridge.isBridge === true, 'Micro-lacune <= 15 ms sur même palier pontée visuellement');
    const plateauDevs = smoothed.filter((p) => p.timeSec >= 0.310 && p.timeSec <= 0.480).map((p) => Math.abs(p.midiFloat - 64.0));
    const maxResidualJitter = Math.max(...plateauDevs);
    assert.ok(maxResidualJitter < 0.05, `Jitter ±0.25 st à 40 Hz réduit de > 80 % (résiduel max = ${maxResidualJitter.toFixed(3)} st < 0.05 st)`);
  });
});
