/**
 * lot1SwipePyinF0.test.ts
 * Validation unitaire chirurgicale du Lot 1 (Moteur F0 Bi-Domaine SWIPE' ERB + pYIN-FFT Zéro-Phase + Viterbi Global) :
 * 1. Biais temporel nul (< 2.5 ms) entre un saut de hauteur grave (~95 Hz) et un saut aigu (~440 Hz).
 * 2. Stabilité de registre sur fricative sourde de 80 ms et consonne voisée interne (d / v) sans décrochage d'octave.
 * 3. Immunité linéaire de `createLinearAnalysisBuffer` (zéro distorsion harmonique tanh, préservation F2 = 87.3 Hz, réjection DC).
 * 4. Performance temps-réel (< 40 ms pour 3.0 s d'audio à 48 kHz).
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { midiToFrequency } from '../../utils/noteUtils';
import { createLinearAnalysisBuffer } from '../../utils/wavEncoder';

function hzToMidiFloat(freqHz: number): number {
  return 69 + 12 * Math.log2(freqHz / 440);
}
import { extractContinuousPitchCurve } from '../pitchExtractor';
import { isVoicedPitchPoint } from '../pitchCurveCleaner';
import {
  NATURAL_TEST_SR as SR,
  createSeededRng,
  synthHumanVowel,
  synthUnvoicedFricative,
  synthVoicedConsonant,
  medianOf,
  withEmptyLocalStorage,
} from './naturalVoiceFixtures';

function synthPhaseContinuousPitchStep(
  totalSec: number,
  jumpTimeSec: number,
  f0BeforeHz: number,
  f0AfterHz: number
): Float32Array {
  const n = Math.ceil(totalSec * SR);
  const pcm = new Float32Array(n);
  let phase = 0;
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    if (t < 0.06 || t > totalSec - 0.06) {
      continue;
    }
    const f0 = t < jumpTimeSec ? f0BeforeHz : f0AfterHz;
    phase += (2 * Math.PI * f0) / SR;
    pcm[i] = 0.24 * (
      0.75 * Math.sin(phase) +
      0.55 * Math.sin(2 * phase) +
      0.32 * Math.sin(3 * phase) +
      0.18 * Math.sin(4 * phase)
    );
  }
  return pcm;
}

function estimateInterpolatedCrossingSec(
  pcm: Float32Array,
  totalSec: number,
  mBefore: number,
  mAfter: number
): number {
  const curve = withEmptyLocalStorage(() =>
    extractContinuousPitchCurve(pcm, { sampleRate: SR, totalDurationSec: totalSec, hopSec: 0.0025 })
  );
  const midTarget = 0.5 * (mBefore + mAfter);
  const windowPts = curve.filter((p) => isVoicedPitchPoint(p) && p.timeSec >= 0.44 && p.timeSec <= 0.56);
  for (let i = 1; i < windowPts.length; i++) {
    const p0 = windowPts[i - 1];
    const p1 = windowPts[i];
    if ((p0.midiFloat <= midTarget && p1.midiFloat >= midTarget) || (p0.midiFloat >= midTarget && p1.midiFloat <= midTarget)) {
      const denom = p1.midiFloat - p0.midiFloat;
      const frac = Math.abs(denom) > 1e-6 ? (midTarget - p0.midiFloat) / denom : 0.5;
      return p0.timeSec + frac * (p1.timeSec - p0.timeSec);
    }
  }
  return NaN;
}

function measureHarmonicDbRelativeToH1(
  pcm: Float32Array,
  startSec: number,
  endSec: number,
  fundamentalHz: number,
  harmonicNumber: number
): number {
  const i0 = Math.floor(startSec * SR);
  const i1 = Math.min(pcm.length, Math.floor(endSec * SR));
  const len = Math.max(1, i1 - i0);
  let re1 = 0;
  let im1 = 0;
  let reK = 0;
  let imK = 0;
  for (let i = i0; i < i1; i++) {
    const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * (i - i0)) / len);
    const x = pcm[i] * w;
    const t = i / SR;
    const a1 = 2 * Math.PI * fundamentalHz * t;
    const aK = harmonicNumber * a1;
    re1 += x * Math.cos(a1);
    im1 += x * Math.sin(a1);
    reK += x * Math.cos(aK);
    imK += x * Math.sin(aK);
  }
  const mag1 = Math.hypot(re1, im1);
  const magK = Math.hypot(reK, imK);
  return 20 * Math.log10(Math.max(1e-12, magK) / Math.max(1e-12, mag1));
}

describe('Lot 1 — Moteur F0 Bi-Domaine SWIPE-ERB + pYIN-FFT Zéro-Phase + Viterbi Global', () => {
  it('1. Zéro biais temporel (< 2.5 ms) entre un saut vocal grave (95 -> 115 Hz) et aigu (370 -> 440 Hz)', () => {
    const totalSec = 1.0;
    const jumpSec = 0.500;
    const pcmLow = synthPhaseContinuousPitchStep(totalSec, jumpSec, 95, 115);
    const pcmHigh = synthPhaseContinuousPitchStep(totalSec, jumpSec, 370, 440);

    const tLow = estimateInterpolatedCrossingSec(pcmLow, totalSec, hzToMidiFloat(95), hzToMidiFloat(115));
    const tHigh = estimateInterpolatedCrossingSec(pcmHigh, totalSec, hzToMidiFloat(370), hzToMidiFloat(440));

    assert.ok(Number.isFinite(tLow) && Number.isFinite(tHigh), `Transitions détectées : tLow=${tLow}, tHigh=${tHigh}`);
    const diffLowHighMs = Math.abs(tLow - tHigh) * 1000;
    const biasLowMs = Math.abs(tLow - jumpSec) * 1000;
    const biasHighMs = Math.abs(tHigh - jumpSec) * 1000;

    assert.ok(
      diffLowHighMs < 2.5,
      `Écart temporel grave/aigu attendu < 2.5 ms (reçu ${diffLowHighMs.toFixed(2)} ms : grave=${(tLow * 1000).toFixed(2)} ms, aigu=${(tHigh * 1000).toFixed(2)} ms)`
    );
    assert.ok(biasLowMs <= 3.0 && biasHighMs <= 3.0, `Biais absolu attendu <= 3.0 ms (grave=${biasLowMs.toFixed(2)} ms, aigu=${biasHighMs.toFixed(2)} ms)`);
  });

  it('2. Stabilité de registre à travers une fricative sourde de 80 ms et une consonne voisée (d / v)', () => {
    const rng = createSeededRng(108);
    const totalSec = 1.5;
    const pcm = new Float32Array(Math.ceil(totalSec * SR));
    const b3Hz = midiToFrequency(59);

    synthHumanVowel(pcm, { startSec: 0.12, endSec: 0.45, f0Hz: b3Hz, amp: 0.23 });
    synthUnvoicedFricative(pcm, 0.45, 0.53, 2800, 6500, 0.15, rng);
    synthHumanVowel(pcm, { startSec: 0.53, endSec: 0.86, f0Hz: b3Hz, amp: 0.23 });
    synthVoicedConsonant(pcm, 0.86, 0.925, midiToFrequency(51), 0.05, 0.015, rng);
    synthHumanVowel(pcm, { startSec: 0.925, endSec: 1.30, f0Hz: b3Hz, amp: 0.23 });

    const curve = withEmptyLocalStorage(() =>
      extractContinuousPitchCurve(pcm, { sampleRate: SR, totalDurationSec: totalSec })
    );

    const fricativeVoiced = curve.filter((p) => isVoicedPitchPoint(p) && p.timeSec >= 0.465 && p.timeSec <= 0.515);
    assert.equal(fricativeVoiced.length, 0, 'La fricative sourde de 80 ms doit rester 100 % non-voisée (état U)');
    assert.equal(curve.some((p) => p.isBridge === true), false, 'La courbe analytique pure ne contient aucun pont isBridge');

    const island1 = curve.filter((p) => isVoicedPitchPoint(p) && p.timeSec >= 0.16 && p.timeSec <= 0.43);
    const island2 = curve.filter((p) => isVoicedPitchPoint(p) && p.timeSec >= 0.55 && p.timeSec <= 0.84);
    const island3 = curve.filter((p) => isVoicedPitchPoint(p) && p.timeSec >= 0.95 && p.timeSec <= 1.26);

    assert.ok(island1.length >= 40 && island2.length >= 40 && island3.length >= 40);
    assert.ok(Math.abs(medianOf(island1.map((p) => p.midiFloat)) - 59.0) < 0.12);
    assert.ok(Math.abs(medianOf(island2.map((p) => p.midiFloat)) - 59.0) < 0.12);
    assert.ok(Math.abs(medianOf(island3.map((p) => p.midiFloat)) - 59.0) < 0.12);
    const allIslands = [...island1, ...island2, ...island3];
    assert.equal(allIslands.filter((p) => Math.abs(p.midiFloat - 59.0) > 1.0).length, 0, 'Zéro saut d’octave sur les 3 voyelles');
  });

  it('3. Immunité linéaire de createLinearAnalysisBuffer (zéro distorsion tanh, préservation F2 = 87.31 Hz, réjection DC)', () => {
    const totalSec = 0.9;
    const n = Math.ceil(totalSec * SR);
    const rawLoudSine = new Float32Array(n);
    const f220 = 220.0;
    for (let i = 0; i < n; i++) {
      const t = i / SR;
      rawLoudSine[i] = 0.25 + 0.92 * Math.sin(2 * Math.PI * f220 * t);
    }

    const linearBuf = createLinearAnalysisBuffer(rawLoudSine, SR, totalSec, 0, totalSec, 0, 0.15, 0.15);
    let meanDc = 0;
    for (let i = Math.floor(0.15 * SR); i < Math.floor(0.75 * SR); i++) {
      meanDc += linearBuf[i];
    }
    meanDc /= Math.floor(0.60 * SR);
    assert.ok(Math.abs(meanDc) < 1e-4, `Composante continue DC rejetée > 99.9 % (résiduel=${meanDc.toExponential(2)})`);

    const h2Db = measureHarmonicDbRelativeToH1(linearBuf, 0.20, 0.70, f220, 2);
    const h3Db = measureHarmonicDbRelativeToH1(linearBuf, 0.20, 0.70, f220, 3);
    assert.ok(h2Db < -85 && h3Db < -85, `Zéro saturation harmonique tanh : H2=${h2Db.toFixed(1)} dB, H3=${h3Db.toFixed(1)} dB (< -85 dB)`);

    // Comparaison d'atténuation entre F2 (87.31 Hz) et A3 (220 Hz) à travers le passe-haut filtfilt 50 Hz
    const rawDual = new Float32Array(n);
    const fF2 = midiToFrequency(41); // 87.307 Hz
    for (let i = 0; i < n; i++) {
      const t = i / SR;
      rawDual[i] = 0.30 * Math.sin(2 * Math.PI * fF2 * t) + 0.30 * Math.sin(2 * Math.PI * f220 * t);
    }
    const linDual = createLinearAnalysisBuffer(rawDual, SR, totalSec, 0, totalSec, 0, 0.15, 0.15);
    const ratioF2Vs220Db = measureHarmonicDbRelativeToH1(linDual, 0.20, 0.70, f220, fF2 / f220);
    assert.ok(
      ratioF2Vs220Db > -1.0,
      `La fondamentale basse F2 (87.3 Hz) est préservée à moins de 1.0 dB près par rapport à 220 Hz (écart=${ratioF2Vs220Db.toFixed(2)} dB)`
    );
  });

  it('4. Temps d’exécution < 40 ms pour 3.0 s d’audio à 48 kHz', () => {
    const totalSec = 3.0;
    const pcm = new Float32Array(Math.ceil(totalSec * SR));
    synthHumanVowel(pcm, { startSec: 0.15, endSec: 1.05, f0Hz: midiToFrequency(55), vibratoHz: 5.2, vibratoDepthSt: 0.35 });
    synthHumanVowel(pcm, { startSec: 1.15, endSec: 2.00, f0Hz: midiToFrequency(60), vibratoHz: 5.5, vibratoDepthSt: 0.30 });
    synthHumanVowel(pcm, { startSec: 2.10, endSec: 2.85, f0Hz: midiToFrequency(64), vibratoHz: 5.6, vibratoDepthSt: 0.35 });

    // 2 appels d'échauffement JIT V8 + cache CSR SWIPE' avant mesure stabilisée (médiane sur 3 exécutions)
    withEmptyLocalStorage(() => extractContinuousPitchCurve(pcm, { sampleRate: SR, totalDurationSec: totalSec }));
    withEmptyLocalStorage(() => extractContinuousPitchCurve(pcm, { sampleRate: SR, totalDurationSec: totalSec }));

    const timings: number[] = [];
    let curveLen = 0;
    for (let run = 0; run < 3; run++) {
      const t0 = performance.now();
      const curve = withEmptyLocalStorage(() =>
        extractContinuousPitchCurve(pcm, { sampleRate: SR, totalDurationSec: totalSec })
      );
      timings.push(performance.now() - t0);
      curveLen = curve.length;
    }
    const elapsedMs = medianOf(timings);

    assert.ok(curveLen >= 550, `Attendu >= 550 trames à 5 ms sur 3.0 s, reçu ${curveLen}`);
    assert.ok(elapsedMs < 40, `Budget temps-réel Lot 1 attendu < 40 ms pour 3 s @ 48 kHz, mesuré ${elapsedMs.toFixed(2)} ms`);
  });
});
