/**
 * lot8aAcousticF0AndVibrato.test.ts
 * Validation unitaire scientifique du Lot 8a (Acoustique F0, Vibrato cycle complet,
 * ébarbage symétrique des queues nasales, anti-faux-mélisme sur scoop court & garde chromatique).
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { PitchCurvePoint } from '../../types/vocalPack.types';
import { midiToFrequency } from '../../utils/noteUtils';
import { extractContinuousPitchCurve } from '../pitchExtractor';
import { cleanPitchCurve, isVoicedPitchPoint } from '../pitchCurveCleaner';
import { demodulateVibratoContour } from '../vibratoEnvelopeDemodulator';
import { segmentVocalAcousticEvents } from '../vocalEventSegmenter';
import { decodeSyllableNotesViterbi } from '../syllableNoteViterbiDecoder';
import { buildAllowedPitchClasses } from '../scaleQuantizer';
import {
  NATURAL_TEST_SR as SR,
  createSeededRng,
  medianOf,
  synthHumanVowel,
  synthUnvoicedFricative,
  withEmptyLocalStorage,
} from './naturalVoiceFixtures';

function synthSmoothPitchRamp(
  buf: Float32Array,
  startSec: number,
  endSec: number,
  startMidi: number,
  endMidi: number,
  amp = 0.22
): void {
  const s0 = Math.max(0, Math.floor(startSec * SR));
  const s1 = Math.min(buf.length, Math.floor(endSec * SR));
  const len = s1 - s0;
  if (len <= 8) return;

  const harmonics = [0.55, 0.85, 0.62, 0.40, 0.24, 0.14];
  const fadeSamples = Math.round(0.010 * SR);
  let phase = 0;

  for (let i = 0; i < len; i++) {
    const frac = i / Math.max(1, len - 1);
    const f0 = midiToFrequency(startMidi + frac * (endMidi - startMidi));
    phase += (2 * Math.PI * f0) / SR;
    let env = 1;
    if (i < fadeSamples) {
      env = 0.5 * (1 - Math.cos((Math.PI * i) / fadeSamples));
    } else if (len - 1 - i < fadeSamples) {
      env = 0.5 * (1 - Math.cos((Math.PI * (len - 1 - i)) / fadeSamples));
    }
    let sig = 0;
    for (let h = 0; h < harmonics.length; h++) {
      sig += harmonics[h] * Math.sin((h + 1) * phase + h * 0.25);
    }
    buf[s0 + i] += amp * env * sig * 0.45;
  }
}

describe('Lot 8a — Acoustique F0 Voyelles Brèves, Vibrato Cycle Complet & Ébarbage Nasal', () => {
  it('1. Voyelle courte /a/ (110 ms) entre occlusives /b/ et /k/ après queue mourante D3 : 100 % voisée sur Bb3 (58), 0 chute D3', () => {
    const rng = createSeededRng(801);
    const totalSec = 1.4;
    const pcm = new Float32Array(Math.ceil(totalSec * SR));

    // Syllabe précédente "no" sur F3 (53) suivie d'une queue glottique mourante sur D3 (50, très faible énergie)
    synthHumanVowel(pcm, { startSec: 0.15, endSec: 0.36, f0Hz: midiToFrequency(53), amp: 0.24 });
    synthHumanVowel(pcm, { startSec: 0.36, endSec: 0.395, f0Hz: midiToFrequency(50), amp: 0.016, fadeInSec: 0.004, fadeOutSec: 0.006 });
    // Occlusion /b/ (35 ms silence + bref bruit sourd), noyau /a/ 110 ms sur Bb3 (58), occlusion sourde /k/ (45 ms), puis "do" sur Bb3 (58)
    synthUnvoicedFricative(pcm, 0.415, 0.430, 1800, 4200, 0.04, rng);
    synthHumanVowel(pcm, {
      startSec: 0.430,
      endSec: 0.540,
      f0Hz: midiToFrequency(58),
      amp: 0.28,
      fadeInSec: 0.006,
      fadeOutSec: 0.006,
      harmonics: [0.48, 0.90, 0.72, 0.55, 0.36, 0.22],
    });
    synthUnvoicedFricative(pcm, 0.540, 0.585, 2800, 6200, 0.09, rng);
    synthHumanVowel(pcm, { startSec: 0.620, endSec: 0.860, f0Hz: midiToFrequency(58), amp: 0.25 });

    const curve = withEmptyLocalStorage(() =>
      extractContinuousPitchCurve(pcm, { sampleRate: SR, totalDurationSec: totalSec })
    );
    const baqueVoiced = curve.filter((p) => isVoicedPitchPoint(p) && p.timeSec >= 0.440 && p.timeSec <= 0.530);
    assert.ok(baqueVoiced.length >= 14, `Noyau /a/ 110 ms doit être voisé (>= 14 trames), reçu ${baqueVoiced.length}`);
    const medBaque = medianOf(baqueVoiced.map((p) => p.midiFloat));
    assert.ok(Math.abs(medBaque - 58.0) <= 0.25, `Médiane de "baque" attendue sur Bb3 (58.0 ± 0.25), reçu ${medBaque.toFixed(2)}`);
    assert.equal(baqueVoiced.filter((p) => p.midiFloat < 55.0).length, 0, 'Zéro trame de "baque" tombée vers D3');

    const dMinor = buildAllowedPitchClasses('D', 'natural_minor');
    const decoded = decodeSyllableNotesViterbi({
      windows: [
        { rootIndex: 0, endIndex: 1, nomStartSec: 0.15, nomEndSec: 0.36, audioStartSec: 0.15, audioEndSec: 0.36, hasVoicedIsland: true },
        { rootIndex: 2, endIndex: 3, nomStartSec: 0.43, nomEndSec: 0.54, audioStartSec: 0.43, audioEndSec: 0.54, hasVoicedIsland: true },
        { rootIndex: 4, endIndex: 5, nomStartSec: 0.62, nomEndSec: 0.86, audioStartSec: 0.62, audioEndSec: 0.86, hasVoicedIsland: true },
      ],
      pitchCurve: curve,
      tuningOffset: 0,
      scaleSet: dMinor,
      pcm,
      sampleRate: SR,
      existingMidis: [53, 50, 58],
    });
    assert.equal(decoded[1].chosenMidi, 58, '"baque" décodé sur Bb3 (58), jamais D3 (50)');
    assert.equal(decoded[1].isUncertain, false);

    // Garde-fou noyau faible (< 6 % énergie phrase) : jamais de chute vers existingMidi = D3 (50) et doute forcé
    const weakCrumbCurve: PitchCurvePoint[] = [
      ...Array.from({ length: 24 }, (_, k) => ({ timeSec: 0.10 + k * 0.005, midiFloat: 53, midi: 53, voiced: true, confidence: 0.94, rms: 0.26 })),
      ...Array.from({ length: 4 }, (_, k) => ({ timeSec: 0.40 + k * 0.005, midiFloat: 50, midi: 50, voiced: true, confidence: 0.40, rms: 0.010 })),
      ...Array.from({ length: 24 }, (_, k) => ({ timeSec: 0.60 + k * 0.005, midiFloat: 58, midi: 58, voiced: true, confidence: 0.94, rms: 0.26 })),
    ];
    const weakDecoded = decodeSyllableNotesViterbi({
      windows: [
        { rootIndex: 0, endIndex: 0, nomStartSec: 0.10, nomEndSec: 0.22, audioStartSec: 0.10, audioEndSec: 0.22, hasVoicedIsland: true },
        { rootIndex: 1, endIndex: 1, nomStartSec: 0.40, nomEndSec: 0.43, audioStartSec: 0.40, audioEndSec: 0.43, hasVoicedIsland: true },
        { rootIndex: 2, endIndex: 2, nomStartSec: 0.60, nomEndSec: 0.72, audioStartSec: 0.60, audioEndSec: 0.72, hasVoicedIsland: true },
      ],
      pitchCurve: weakCrumbCurve,
      tuningOffset: 0,
      scaleSet: dMinor,
      existingMidis: [53, 50, 58],
    });
    assert.notEqual(weakDecoded[1].chosenMidi, 50, 'Une miette < 6 % énergie ne doit jamais chuter sur D3 (50)');
    assert.equal(weakDecoded[1].isUncertain, true);
    assert.equal(weakDecoded[1].doubtReason, 'short_or_noisy');
  });

  it('2. Marche mélodique legato A3 -> G3 (125 ms / note, 0 retour) intacte (< 5 cts) vs vrai vibrato ±0.80 ST démodulé (< 5 cts) + verrou gamme', () => {
    // A. Marche mélodique legato A3 (57.28) -> G3 (54.63 -> 55.0) : 1 seule transition sans retour
    const legTimes: number[] = [];
    const legMidis: number[] = [];
    for (let ms = 0; ms <= 260; ms += 5) {
      const t = ms / 1000;
      legTimes.push(t);
      let m: number;
      if (ms < 105) m = 57.0 + 0.28 * Math.sin((Math.PI * ms) / 105);
      else if (ms <= 145) m = 57.0 - 2.25 * ((ms - 105) / 40);
      else m = 55.0 - 0.35 * Math.exp(-(ms - 145) / 25);
      legMidis.push(m);
    }
    const legRes = demodulateVibratoContour(legTimes, legMidis);
    assert.equal(legRes.hasVibrato, false, 'Une simple transition legato A3 -> G3 sans retour ne doit jamais déclencher le vibrato');
    const g3Idx = legTimes.findIndex((t) => t >= 0.210);
    assert.ok(
      Math.abs(legRes.demodulated[g3Idx] - legMidis[g3Idx]) < 0.05,
      `G3 (55.0) doit rester intact à < 5 cents (zéro moyenne G#3 = 56), reçu ${legRes.demodulated[g3Idx].toFixed(3)}`
    );

    // B. Vrai vibrato ±0.80 ST à 5.5 Hz (>= 2 demi-périodes) sur A3 (57.0)
    const vibTimes: number[] = [];
    const vibMidis: number[] = [];
    for (let ms = 0; ms <= 460; ms += 5) {
      const t = ms / 1000;
      vibTimes.push(t);
      vibMidis.push(57.0 + 0.80 * Math.sin(2 * Math.PI * 5.5 * t));
    }
    const vibRes = demodulateVibratoContour(vibTimes, vibMidis);
    assert.equal(vibRes.hasVibrato, true, 'Un vrai vibrato ±0.80 ST (>= 2 demi-périodes) doit être démodulé');
    const coreDemod = vibRes.demodulated.slice(12, vibRes.demodulated.length - 12);
    const meanVib = coreDemod.reduce((a, b) => a + b, 0) / coreDemod.length;
    assert.ok(Math.abs(meanVib - 57.0) < 0.05, `Vibrato démodulé attendu à 57.00 ± 0.05 ST, reçu ${meanVib.toFixed(3)}`);

    // C. Verrouillage strict de gamme Ré Mineur quand !frankChromatic : mCal = 55.85 ne peut jamais élire G#3 (56)
    const dMinor = buildAllowedPitchClasses('D', 'natural_minor');
    const nearGSharpCurve: PitchCurvePoint[] = Array.from({ length: 24 }, (_, k) => ({
      timeSec: 0.10 + k * 0.005,
      midiFloat: 55.85,
      midi: 55.85,
      voiced: true,
      confidence: 0.90,
      rms: 0.22,
    }));
    const scaleRes = decodeSyllableNotesViterbi({
      windows: [{ rootIndex: 0, endIndex: 0, nomStartSec: 0.10, nomEndSec: 0.22, audioStartSec: 0.10, audioEndSec: 0.22, hasVoicedIsland: true }],
      pitchCurve: nearGSharpCurve,
      tuningOffset: 0,
      scaleSet: dMinor,
    });
    assert.equal(scaleRes[0].chosenMidi, 55, 'En Ré Mineur (!frankChromatic), 55.85 doit élire G3 (55), jamais G#3 (56)');
  });

  it('3. Queue nasale montante de 100 ms (+4.0 ST, rms = 35 % du pic, conf = 0.22) : intégralement ébarbée par pitchCurveCleaner', () => {
    const raw: PitchCurvePoint[] = [];
    // Corps vocalique stable 400 ms sur F3 (53.0), rms = 0.24, conf = 0.94
    for (let ms = 0; ms <= 400; ms += 5) {
      raw.push({
        timeSec: ms / 1000,
        midiFloat: 53.0,
        midi: 53.0,
        voiced: true,
        confidence: 0.94,
        rms: 0.24,
        vocalState: 'voiced_vowel',
      });
    }
    // Queue nasale montante 100 ms (+4.0 ST vers 57.0), rms = 35 % du pic (0.084), conf = 0.22
    for (let k = 1; k <= 20; k++) {
      const t = (400 + k * 5) / 1000;
      const m = 53.0 + 4.0 * (k / 20);
      raw.push({
        timeSec: t,
        midiFloat: m,
        midi: m,
        voiced: true,
        confidence: 0.22,
        rms: 0.24 * 0.35,
        vocalState: 'voiced_vowel',
      });
    }

    const cleaned = cleanPitchCurve(raw, { noiseFloor: 0.002 });
    const remainingTail = cleaned.filter((p) => isVoicedPitchPoint(p) && p.timeSec > 0.402);
    const remainingBody = cleaned.filter((p) => isVoicedPitchPoint(p) && p.timeSec <= 0.400);
    assert.equal(remainingTail.length, 0, `Queue nasale +4.0 ST / 100 ms doit être intégralement ébarbée, reste ${remainingTail.length} trames`);
    assert.ok(remainingBody.length >= 75, `Corps vocalique F3 préservé (>= 75 trames), reçu ${remainingBody.length}`);
    assert.ok(Math.max(...remainingBody.map((p) => p.midiFloat)) <= 53.15);
  });

  it('4. Scoop nasal montant continu de 185 ms (+1.1 ST) : exactement 1 événement vocal (0 faux legato_melisma _)', () => {
    const totalSec = 0.70;
    const pcm = new Float32Array(Math.ceil(totalSec * SR));
    synthSmoothPitchRamp(pcm, 0.15, 0.335, 51.7, 52.8, 0.23);

    const curve = withEmptyLocalStorage(() =>
      extractContinuousPitchCurve(pcm, { sampleRate: SR, totalDurationSec: totalSec })
    );
    const events = segmentVocalAcousticEvents(pcm, SR, curve);
    assert.equal(events.length, 1, `Scoop nasal continu 185 ms (+1.1 ST) doit produire 1 seul événement, reçu ${events.length}`);
    assert.equal(events.some((ev) => ev.onsetKind === 'legato_melisma' || ev.isSustainedPitchStep), false, 'Aucun faux mélisme legato_melisma');
  });
});
