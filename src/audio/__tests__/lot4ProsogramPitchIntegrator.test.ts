/**
 * lot4ProsogramPitchIntegrator.test.ts
 * Suite unitaire de validation scientifique du Lot 4 :
 * - Vibrato à cycle fractionnaire (1.35 cycle asymétrique) + affaissement fin de souffle (-14 dB)
 * - Scoop montant +2.5 ST (80 ms / 145 ms) via la loi des 2/3 de Rossi / Prosogram
 * - Finale atone portugaise courte & glissée ("vi-ra-do", -do 50 ms à -15 dB sur G3)
 * - Auto-diapason a cappella (±36 / -34 cents) avec vibrato simultané + garde-fou de gamme.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { PitchCurvePoint } from '../../types/vocalPack.types';
import { midiToFrequency } from '../../utils/noteUtils';
import { extractTimeAnchors } from '../../utils/timeAnchorParser';
import { extractContinuousPitchCurve } from '../pitchExtractor';
import { quantizePitchToSteps } from '../pitchToStepsQuantizer';
import { extractPatternMelodicData } from '../melodicExtractionHelper';
import { reanalyzeNotesOnAlignedSyllables } from '../syllableGuidedPitchReanalyzer';
import {
  estimateProsogramTuningOffset,
  integrateProsogramNucleus,
  prepareProsogramCurve,
} from '../prosogramPitchIntegrator';
import {
  NATURAL_TEST_SR as SR,
  createSeededRng,
  makeBenchmarkStep,
  synthHumanVowel,
  synthVoicedConsonant,
  withEmptyLocalStorage,
} from './naturalVoiceFixtures';

function buildFractionalVibratoBreathCurve(): PitchCurvePoint[] {
  const pts: PitchCurvePoint[] = [];
  for (let ms = 0; ms <= 245; ms += 5) {
    const t = ms / 1000;
    const isBreathTail = t > 0.200;
    const tailFrac = isBreathTail ? (t - 0.200) / 0.045 : 0;
    // 1.35 cycle à 5.5 Hz (245 ms) avec décalage de phase produisant 2 crêtes hautes et 1 creux bas
    const vib = 0.85 * Math.sin(2 * Math.PI * 5.5 * t + 0.15);
    const midiFloat = 57.0 + (isBreathTail ? vib * (1 - 0.6 * tailFrac) - 0.55 * tailFrac : vib);
    const rms = isBreathTail ? 0.24 * Math.pow(10, -14 / 20) : 0.24;
    pts.push({
      timeSec: t,
      audioTimeSec: t,
      midiFloat,
      midi: midiFloat,
      voiced: true,
      confidence: isBreathTail ? 0.80 : 0.96,
      rms,
    });
  }
  return pts;
}

function synthVibratoMelodyTake(shiftSt: number, targetMidis: number[], noteDurSec: number): Float32Array {
  const gapSec = 0.05;
  const totalSec = 0.25 + targetMidis.length * (noteDurSec + gapSec) + 0.25;
  const pcm = new Float32Array(Math.ceil(totalSec * SR));
  targetMidis.forEach((m, idx) => {
    const startSec = 0.15 + idx * (noteDurSec + gapSec);
    synthHumanVowel(pcm, {
      startSec,
      endSec: startSec + noteDurSec,
      f0Hz: midiToFrequency(m + shiftSt),
      vibratoHz: 5.5,
      vibratoDepthSt: 0.70,
      amp: 0.23,
    });
  });
  return pcm;
}

describe('Lot 4 — Intégrateur Psychoacoustique Prosogram & Auto-Diapason Robuste', () => {
  it('1. Vibrato fractionnaire 1.35 cycle (±0.85 ST asymétrique) + affaissement fin de souffle (-0.55 ST @ -14 dB) : < 8 cents & doute=non', () => {
    const curve = buildFractionalVibratoBreathCurve();
    const prepared = prepareProsogramCurve(curve);
    const est = integrateProsogramNucleus(prepared, 0, 0.245, 0);
    assert.ok(est !== null);
    assert.ok(
      Math.abs(est.perceivedMidiFloat - 57.0) < 0.08,
      `Erreur Prosogram attendue < 8 cents sur cycle fractionnaire, reçu ${((est.perceivedMidiFloat - 57) * 100).toFixed(1)} cts`
    );
    assert.equal(est.isUncertain, false);

    const steps = [
      makeBenchmarkStep(0, true, 'La', 57, 'A3', 0.125),
      makeBenchmarkStep(1, true, '', 57, '───', 0.125),
    ];
    const out = withEmptyLocalStorage(() =>
      reanalyzeNotesOnAlignedSyllables({
        steps,
        pitchCurve: curve,
        gridStartSec: 0,
        stepDurationSec: 0.125,
        beatDurationSec: 0.50,
      })
    );
    assert.equal(out[0].midiNumber, 57);
    assert.equal(out[0].isUncertain, false);
    assert.ok(Math.abs((out[0].originalVoiceMidi ?? 0) - 57.0) < 0.08);
  });

  it('2. Scoop montant +2.5 ST (80 ms / 145 ms sur F#3 -> A3) : loi des 2/3 Prosogram reconnaît A3 (57) à < 12 cents, doute=non', () => {
    const totalSec = 0.70;
    const pcm = new Float32Array(Math.ceil(totalSec * SR));
    synthHumanVowel(pcm, {
      startSec: 0.15,
      endSec: 0.295,
      f0Hz: midiToFrequency(57),
      scoopFromSt: -2.5,
      scoopDurSec: 0.080,
      fadeInSec: 0.008,
      fadeOutSec: 0.008,
    });

    const curve = withEmptyLocalStorage(() =>
      extractContinuousPitchCurve(pcm, { sampleRate: SR, totalDurationSec: totalSec })
    );
    const prepared = prepareProsogramCurve(curve, pcm, SR);
    const est = integrateProsogramNucleus(prepared, 0.15, 0.295, 0);
    assert.ok(est !== null);
    assert.equal(est.regime, 'glissando_rossi');
    assert.ok(
      Math.abs(est.perceivedMidiFloat - 57.0) < 0.12,
      `Scoop +2.5 ST attendu < 12 cents autour de 57.00, reçu ${est.perceivedMidiFloat.toFixed(3)}`
    );
    assert.equal(est.isUncertain, false);

    const steps = [makeBenchmarkStep(0, true, 'La', 55, 'G3', 0.15)];
    const out = withEmptyLocalStorage(() =>
      reanalyzeNotesOnAlignedSyllables({
        steps,
        pitchCurve: curve,
        gridStartSec: 0.15,
        stepDurationSec: 0.15,
        beatDurationSec: 0.60,
        pcm,
        sampleRate: SR,
      })
    );
    assert.equal(out[0].midiNumber, 57);
    assert.equal(out[0].note, 'A3');
    assert.equal(out[0].isUncertain, false);
    assert.ok(Math.abs((out[0].originalVoiceMidi ?? 0) - 57.0) <= 0.12);
  });

  it('3. Finale atone portugaise courte & glissée ("vi-ra-do" : ra=A3, -do 50 ms à -15 dB sur G3=55) : -do 100 % G3, doute=non', () => {
    const rng = createSeededRng(404);
    const totalSec = 1.4;
    const pcm = new Float32Array(Math.ceil(totalSec * SR));
    const a3Hz = midiToFrequency(57);
    const g3Hz = midiToFrequency(55);

    // "vi" (0.15..0.28), /ɾ/ (0.28..0.315), "ra" (0.315..0.44) sur A3 (57)
    synthHumanVowel(pcm, { startSec: 0.15, endSec: 0.28, f0Hz: a3Hz, amp: 0.22 });
    synthVoicedConsonant(pcm, 0.28, 0.315, a3Hz, 0.075, 0.014, rng);
    synthHumanVowel(pcm, { startSec: 0.315, endSec: 0.44, f0Hz: a3Hz, amp: 0.22 });
    // occlusion douce -d- (0.44..0.475) puis finale atone "-do" 50 ms à -15 dB glissant depuis A3 vers G3
    synthVoicedConsonant(pcm, 0.44, 0.475, g3Hz, 0.018, 0.008, rng);
    synthHumanVowel(pcm, {
      startSec: 0.475,
      endSec: 0.525,
      f0Hz: g3Hz,
      amp: 0.22 * Math.pow(10, -15 / 20),
      scoopFromSt: 1.4,
      scoopDurSec: 0.025,
      fadeInSec: 0.006,
      fadeOutSec: 0.006,
    });

    const { timeAnchors, cleanText } = extractTimeAnchors('*[1]virado*', 4, true);
    const ext = withEmptyLocalStorage(() =>
      extractPatternMelodicData({
        rawPCM: pcm,
        sampleRate: SR,
        bpm: 100,
        timeSignature: '4/4',
        measuresCount: 1,
        beatsPerMeasure: 4,
        beatResolutions: [4, 4, 4, 4],
        hasAnacrusis: false,
        referencePitch: 'A3',
        t1OffsetSec: 0.15,
        assignedLyricsText: cleanText,
        timeAnchors,
        enablePhaseLock: false,
      })
    );

    const bricks = ext.mainSteps.filter((s) => s.active && !s.isTie && s.note !== '───');
    assert.equal(bricks.length, 3, `Attendu 3 briques [vi|ra|do], reçu ${bricks.length}`);
    assert.deepEqual(bricks.map((b) => b.syllable?.trim()), ['vi', 'ra', 'do']);
    assert.equal(bricks[1].midiNumber, 57);
    assert.equal(bricks[2].midiNumber, 55, 'Finale atone -do doit être reconnue en G3 (55)');
    assert.equal(bricks[2].isUncertain, false);
  });

  it('4. Chant a cappella décalé de +36 cents et -34 cents AVEC vibrato ±0.70 ST : auto-diapason exact & 100 % degrés justes', () => {
    const targetMidis = [57, 60, 62, 64]; // A3, C4, D4, E4
    const noteDur = 0.28;
    const gap = 0.05;
    const stepDur = (noteDur + gap) / 2;

    for (const shiftSt of [0.36, -0.34]) {
      const pcm = synthVibratoMelodyTake(shiftSt, targetMidis, noteDur);
      const totalSec = pcm.length / SR;
      const curve = withEmptyLocalStorage(() =>
        extractContinuousPitchCurve(pcm, { sampleRate: SR, totalDurationSec: totalSec })
      );
      const tuning = estimateProsogramTuningOffset(curve, { pcm, sampleRate: SR });
      assert.ok(
        Math.abs(tuning - shiftSt) <= 0.05,
        `Auto-diapason attendu ${shiftSt >= 0 ? '+' : ''}${shiftSt.toFixed(2)} ±0.05 ST malgré le vibrato, reçu ${tuning.toFixed(3)}`
      );

      // 1re passe Event-First libre
      const q = withEmptyLocalStorage(() =>
        quantizePitchToSteps({
          pitchCurve: curve,
          bpm: 60 / (stepDur * 4),
          beatsPerMeasure: 4,
          measuresCount: 1,
          beatResolutions: [4, 4, 4, 4],
          trimStartSec: 0,
          trimEndSec: totalSec,
          hasAnacrusis: false,
          t1OffsetSec: 0.15,
          pcm,
          sampleRate: SR,
        })
      );
      const qBricks = q.gridSteps.filter((s) => s.active && !s.isTie && s.note !== '───');
      assert.deepEqual(qBricks.map((b) => b.midiNumber), targetMidis);

      // Passe complète Viterbi + Prosogram
      const steps = Array.from({ length: 8 }, (_, idx) => {
        const noteIdx = Math.floor(idx / 2);
        return idx % 2 === 0
          ? makeBenchmarkStep(idx, true, `s${noteIdx + 1}`, 57, 'A3', stepDur)
          : makeBenchmarkStep(idx, true, '', 57, '───', stepDur);
      });
      const reanalyzed = withEmptyLocalStorage(() =>
        reanalyzeNotesOnAlignedSyllables({
          steps,
          pitchCurve: curve,
          gridStartSec: 0.15,
          stepDurationSec: stepDur,
          beatDurationSec: stepDur * 4,
          pcm,
          sampleRate: SR,
        })
      );
      const bricks = reanalyzed.filter((s) => s.active && !s.isTie && s.note !== '───');
      assert.deepEqual(bricks.map((b) => b.midiNumber), targetMidis);
      assert.ok(bricks.every((b) => b.isUncertain === false));
    }

    // Garde-fou de gamme : +44 cents sur degrés C majeur ne doit jamais retourner vers la note supérieure (-0.56 ST)
    const sharpCurve: PitchCurvePoint[] = [];
    [60.44, 62.44, 64.44].forEach((m, idx) => {
      for (let k = 0; k < 20; k++) {
        const t = idx * 0.30 + k * 0.01;
        sharpCurve.push({ timeSec: t, audioTimeSec: t, midiFloat: m, midi: m, voiced: true, confidence: 0.95, rms: 0.25 });
      }
    });
    const safeOffset = estimateProsogramTuningOffset(sharpCurve, {
      allowedPitchClasses: new Set([0, 2, 4, 5, 7, 9, 11]),
    });
    assert.ok(safeOffset >= 0.35 && safeOffset <= 0.42, `Garde-fou gamme attendu positif [+0.35..+0.42], reçu ${safeOffset}`);
  });
});
