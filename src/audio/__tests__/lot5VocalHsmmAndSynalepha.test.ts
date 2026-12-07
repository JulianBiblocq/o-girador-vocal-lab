/**
 * lot5VocalHsmmAndSynalepha.test.ts
 * Suite unitaire de validation scientifique du Lot 5 :
 * - Synalèphe PT-BR `CV + V` / `V + V` acoustiquement fondue vs 5 impulsions articulées séparément
 * - Protection contre le vol de trames sur apocope finale portugaise (`"baqu(e)"`)
 * - Groove laid-back `+45 ms` 100 % non-destructif + intégrité TD-PSOLA sur `rawAudioSamples`
 * - Invariants `grammarVersion: 2` (`0 / 𝄽`, `_` tenue et mélisme legato, `'` élision) & `referenceMidiNotes`.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { midiToFrequency } from '../../utils/noteUtils';
import { extractTimeAnchors } from '../../utils/timeAnchorParser';
import { canElidePtBrSyllablePair, formatPtBrSynalepha } from '../../utils/ptBrSynalephaHelper';
import { extractContinuousPitchCurve } from '../pitchExtractor';
import { extractPatternMelodicData } from '../melodicExtractionHelper';
import { reanalyzeNotesOnAlignedSyllables } from '../syllableGuidedPitchReanalyzer';
import { correctAudioPitchWithMelodyne } from '../melodynePitchCorrector';
import {
  NATURAL_TEST_SR as SR,
  createSeededRng,
  makeBenchmarkStep,
  synthHumanVowel,
  synthUnvoicedFricative,
  synthVoicedConsonant,
  withEmptyLocalStorage,
} from './naturalVoiceFixtures';
import { measureWindowRmsPcm, runNoiteInteiraSynalephaCase } from './naturalVoiceLot5Helpers';

function synthContour(buf: Float32Array, startSec: number, endSec: number, midiAt: (t: number) => number): void {
  const s0 = Math.max(0, Math.floor(startSec * SR));
  const s1 = Math.min(buf.length, Math.floor(endSec * SR));
  const len = s1 - s0;
  if (len <= 8) return;
  const harmonics = [0.55, 0.85, 0.62, 0.40, 0.24, 0.14];
  const fade = Math.round(0.010 * SR);
  let phase = 0;
  for (let i = 0; i < len; i++) {
    const t = i / SR;
    phase += (2 * Math.PI * midiToFrequency(midiAt(t))) / SR;
    const env = i < fade ? 0.5 * (1 - Math.cos((Math.PI * i) / fade)) : len - 1 - i < fade ? 0.5 * (1 - Math.cos((Math.PI * (len - 1 - i)) / fade)) : 1;
    let sig = 0;
    for (let h = 0; h < harmonics.length; h++) sig += harmonics[h] * Math.sin((h + 1) * phase + h * 0.25);
    buf[s0 + i] += 0.22 * env * sig * 0.45;
  }
}

describe('Lot 5 — Aligneur Conjoint HSMM, Groove Non-Destructif & Synalèphe PT-BR', () => {
  it('1. Synalèphe CV+V / V+V fondue (4 impulsions) vs articulée séparément (5 impulsions conservées)', () => {
    assert.equal(canElidePtBrSyllablePair('te ', 'in'), true);
    assert.equal(formatPtBrSynalepha('te ', 'in'), "te'in");
    assert.equal(canElidePtBrSyllablePair('rão ', 'as'), false, 'Diphtongue nasale -ão exclue de la synalèphe CV+V');

    const fused = runNoiteInteiraSynalephaCase(false);
    const fusedBricks = fused.mainSteps.filter((s) => s.active && !s.isTie && s.note !== '───');
    assert.deepEqual(fusedBricks.map((b) => b.syllable?.trim()), ['noi', "te'in", 'tei', 'ra']);

    const articulated = runNoiteInteiraSynalephaCase(true);
    const artBricks = articulated.mainSteps.filter((s) => s.active && !s.isTie && s.note !== '───');
    assert.deepEqual(artBricks.map((b) => b.syllable?.trim()), ['noi', 'te', 'in', 'tei', 'ra']);

    const rng = createSeededRng(509);
    const bpm = 96;
    const beatDur = 60 / bpm;
    const t1 = 0.20;
    const pcm = new Float32Array(Math.ceil((t1 + 4 * beatDur + 0.3) * SR));
    synthHumanVowel(pcm, { startSec: t1 + 0.00, endSec: t1 + 0.26, f0Hz: midiToFrequency(57), amp: 0.22 });
    synthVoicedConsonant(pcm, t1 + 0.26, t1 + 0.30, midiToFrequency(60), 0.06, 0.015, rng);
    synthHumanVowel(pcm, { startSec: t1 + 0.30, endSec: t1 + 0.56, f0Hz: midiToFrequency(60), amp: 0.22 });
    synthVoicedConsonant(pcm, t1 + 0.56, t1 + 0.60, midiToFrequency(62), 0.06, 0.015, rng);
    synthHumanVowel(pcm, { startSec: t1 + 0.60, endSec: t1 + beatDur + 0.28, f0Hz: midiToFrequency(62), amp: 0.22 });
    synthVoicedConsonant(pcm, t1 + beatDur + 0.28, t1 + beatDur + 0.32, midiToFrequency(64), 0.06, 0.015, rng);
    synthHumanVowel(pcm, { startSec: t1 + beatDur + 0.32, endSec: t1 + 2 * beatDur + 0.25, f0Hz: midiToFrequency(64), amp: 0.23 });

    const { timeAnchors, cleanText } = extractTimeAnchors('*[1]trouxe [2]o gon[3]guê*', 4, true);
    const trouxeExt = withEmptyLocalStorage(() =>
      extractPatternMelodicData({
        rawPCM: pcm, sampleRate: SR, bpm, timeSignature: '4/4', measuresCount: 1, beatsPerMeasure: 4,
        beatResolutions: [4, 4, 4, 4], hasAnacrusis: false, referencePitch: 'A3', t1OffsetSec: t1,
        assignedLyricsText: cleanText, timeAnchors, enablePhaseLock: false,
      })
    );
    const trouxeBricks = trouxeExt.mainSteps.filter((s) => s.active && !s.isTie && s.note !== '───');
    assert.deepEqual(trouxeBricks.map((b) => b.syllable?.trim()), ['trou', "xe'o", 'gon', 'guê']);
  });

  it('2. Apocope finale portugaise (« baqu(e) » chuchotée sans trame voisée) : zéro brique fantôme & 0 vol de trames', () => {
    const rng = createSeededRng(512);
    const totalSec = 1.0;
    const pcm = new Float32Array(Math.ceil(totalSec * SR));
    synthHumanVowel(pcm, { startSec: 0.15, endSec: 0.42, f0Hz: midiToFrequency(57), amp: 0.23 });
    synthUnvoicedFricative(pcm, 0.425, 0.49, 2800, 6200, 0.06, rng);

    const { timeAnchors, cleanText } = extractTimeAnchors('*[1]baque*', 4, true);
    const ext = withEmptyLocalStorage(() =>
      extractPatternMelodicData({
        rawPCM: pcm, sampleRate: SR, bpm: 100, timeSignature: '4/4', measuresCount: 1, beatsPerMeasure: 4,
        beatResolutions: [4, 4, 4, 4], hasAnacrusis: false, referencePitch: 'A3', t1OffsetSec: 0.15,
        assignedLyricsText: cleanText, timeAnchors, enablePhaseLock: false,
      })
    );
    const bricks = ext.mainSteps.filter((s) => s.active && !s.isTie && s.note !== '───');
    assert.equal(bricks.length, 1);
    assert.equal(bricks[0].midiNumber, 57);
    assert.equal(bricks[0].isUncertain, false);
    assert.ok((bricks[0].audioEndSec ?? 0) >= 0.40, `Plateau ba intact jusqu'à >= 0.40 s (reçu ${bricks[0].audioEndSec})`);

    const curve = withEmptyLocalStorage(() => extractContinuousPitchCurve(pcm, { sampleRate: SR, totalDurationSec: totalSec }));
    const lockedSteps = [
      makeBenchmarkStep(0, true, 'ba', 57, 'A3', 0.15),
      makeBenchmarkStep(1, true, 'que ', 57, 'A3', 0.15),
    ];
    const reanalyzed = withEmptyLocalStorage(() =>
      reanalyzeNotesOnAlignedSyllables({ steps: lockedSteps, pitchCurve: curve, gridStartSec: 0.15, stepDurationSec: 0.15, beatDurationSec: 0.60, pcm, sampleRate: SR })
    );
    assert.equal(reanalyzed[0].active, true);
    assert.equal(reanalyzed[1].active, true);
    assert.equal(reanalyzed[1].syllable, 'que ');
    assert.equal(reanalyzed[0].midiNumber, 57);
    assert.equal(reanalyzed[0].isUncertain, false);
    assert.ok((reanalyzed[0].audioEndSec ?? 0) >= 0.40, `Aucun vol des 20-40 ms finales sur ba (audioEnd=${reanalyzed[0].audioEndSec})`);
  });

  it('3. Groove laid-back (+45 ms) 100 % non-destructif & TD-PSOLA bit-accurate sur rawAudioSamples', () => {
    const bpm = 96;
    const beatDur = 60 / bpm;
    const nomT1 = 0.15;
    const laidBackSec = 0.045;
    const totalSec = nomT1 + 4 * beatDur + 0.35;
    const pcm = new Float32Array(Math.ceil(totalSec * SR));
    const targetMidis = [57, 60, 64, 57];
    targetMidis.forEach((m, idx) => {
      const st = nomT1 + idx * beatDur + laidBackSec;
      synthHumanVowel(pcm, { startSec: st, endSec: st + 0.38, f0Hz: midiToFrequency(m), amp: 0.23 });
    });

    const { timeAnchors, cleanText } = extractTimeAnchors('*[1]la [2]le [3]li [4]lo*', 4, true);
    const ext = withEmptyLocalStorage(() =>
      extractPatternMelodicData({
        rawPCM: pcm, sampleRate: SR, bpm, timeSignature: '4/4', measuresCount: 1, beatsPerMeasure: 4,
        beatResolutions: [4, 4, 4, 4], hasAnacrusis: false, referencePitch: 'A3', t1OffsetSec: nomT1,
        assignedLyricsText: cleanText, timeAnchors, enablePhaseLock: true,
      })
    );
    const grooveMs = Math.round((ext.grooveOffsetSec ?? 0) * 1000);
    assert.ok(Math.abs(grooveMs - 45) <= 10, `grooveOffsetSec attendu +45 ± 10 ms, reçu ${grooveMs} ms`);
    assert.ok(measureWindowRmsPcm(ext.cleanPCM, SR, nomT1, nomT1 + 0.030) < 0.015, 'Silence initial conservé (cleanPCM non décalé)');

    const bricks = ext.mainSteps.filter((s) => s.active && !s.isTie && s.note !== '───');
    assert.deepEqual(bricks.map((b) => b.stepIndex), [0, 4, 8, 12]);
    assert.deepEqual(bricks.map((b) => b.midiNumber), targetMidis);
    bricks.forEach((b, idx) => {
      const trueStart = nomT1 + idx * beatDur + laidBackSec;
      assert.ok(Math.abs((b.pCenterSec ?? 0) - trueStart) <= 0.015, `pCenter[${idx}] calé sur le vrai PCM à +45 ms`);
      assert.ok(Math.abs((b.audioStartSec ?? 0) - trueStart) <= 0.015);
      assert.ok((b.audioEndSec ?? 0) >= trueStart + 0.34);
    });

    const shiftedSteps = ext.mainSteps.map((s) => (s.stepIndex === 0 ? { ...s, midiNumber: 59, note: 'B3', melodynePullPct: 100 } : s));
    const correctedPcm = correctAudioPitchWithMelodyne(ext.cleanPCM, SR, ext.totalDurationSec, ext.pitchCurve, shiftedSteps, [], nomT1, ext.totalDurationSec - nomT1);
    assert.ok(measureWindowRmsPcm(correctedPcm, SR, nomT1, nomT1 + 0.030) < 0.015, 'TD-PSOLA préserve le silence avant attaque');
    assert.ok(measureWindowRmsPcm(correctedPcm, SR, nomT1 + laidBackSec + 0.02, nomT1 + laidBackSec + 0.25) > 0.05, 'TD-PSOLA corrige la vraie voyelle à +45 ms');
  });

  it('4. Invariants grammarVersion 2 (0 / 𝄽, _ tenue & mélisme legato, élision) & priorité referenceMidiNotes', () => {
    const bpm = 120;
    const beatDur = 0.50;
    const t1 = 0.15;
    const totalSec = t1 + 4 * beatDur + 0.25;
    const pcm = new Float32Array(Math.ceil(totalSec * SR));
    // T1 (0): silence initial | T2 (0.65..1.10): "e'o" (A3=57) tenu | T3 (1.15): silence 𝄽 | T4 (1.65..2.05): mélisme legato A3->C4
    synthHumanVowel(pcm, { startSec: t1 + beatDur, endSec: t1 + 1.95 * beatDur, f0Hz: midiToFrequency(57), amp: 0.22 });
    synthContour(pcm, t1 + 3 * beatDur, t1 + 3.85 * beatDur, (t) => (t < 0.16 ? 57 : t <= 0.18 ? 57 + 3 * ((t - 0.16) / 0.02) : 60));

    const { timeAnchors, cleanText } = extractTimeAnchors("*[1]0 [2]e'o [3]𝄽 [4]mar*", 4, true, 2);
    const ext = withEmptyLocalStorage(() =>
      extractPatternMelodicData({
        rawPCM: pcm, sampleRate: SR, bpm, timeSignature: '4/4', measuresCount: 1, beatsPerMeasure: 4,
        beatResolutions: [4, 4, 4, 4], hasAnacrusis: false, referencePitch: 'A3', t1OffsetSec: t1,
        assignedLyricsText: cleanText, timeAnchors, enablePhaseLock: false,
      })
    );
    for (let s = 0; s < 4; s++) {
      assert.equal(ext.mainSteps[s].active, false, 'Silence initial [1]0 strictement inactif');
      assert.equal(ext.mainSteps[s].midiNumber, null);
    }
    for (let s = 8; s < 12; s++) {
      assert.equal(ext.mainSteps[s].active, false, 'Silence médian [3]𝄽 strictement inactif');
      assert.equal(ext.mainSteps[s].midiNumber, null);
    }
    assert.equal(ext.mainSteps[4].syllable?.trim(), "e'o");
    assert.equal(ext.mainSteps[4].midiNumber, 57);
    const t4Bricks = ext.mainSteps.slice(12, 16).filter((s) => s.active && !s.isTie && s.note !== '───');
    assert.equal(t4Bricks.length, 2, 'Mélisme legato A3 -> C4 détecté sur T4');
    assert.equal(t4Bricks[0].syllable?.trim(), 'mar');
    assert.equal(t4Bricks[0].midiNumber, 57);
    assert.equal(t4Bricks[1].isMelisma, true);
    assert.equal(t4Bricks[1].syllable, '_');
    assert.equal(t4Bricks[1].midiNumber, 60);

    const forced = withEmptyLocalStorage(() =>
      extractPatternMelodicData({
        rawPCM: pcm, sampleRate: SR, bpm, timeSignature: '4/4', measuresCount: 1, beatsPerMeasure: 4,
        beatResolutions: [4, 4, 4, 4], hasAnacrusis: false, referencePitch: 'A3', t1OffsetSec: t1,
        assignedLyricsText: cleanText, timeAnchors, referenceMidiNotes: [62, 65, 67], enablePhaseLock: false,
      })
    );
    const forcedBricks = forced.mainSteps.filter((s) => s.active && !s.isTie && s.note !== '───');
    assert.deepEqual(forcedBricks.map((b) => b.midiNumber), [62, 65, 67]);
  });
});
