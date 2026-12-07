/**
 * lot3VocalEventSegmenter.test.ts
 * Validation scientifique du Lot 3 : Segmentation continue « Event-First » (hop = 5 ms),
 * rejet des portamentos (< 55 ms), détection des mélismes legato (>= 65 ms, >= 0.85 ST),
 * immunité au vibrato large et préservation des finales atones laid-back (-14 dB).
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { midiToFrequency } from '../../utils/noteUtils';
import { extractTimeAnchors } from '../../utils/timeAnchorParser';
import { extractContinuousPitchCurve } from '../pitchExtractor';
import { quantizePitchToSteps } from '../pitchToStepsQuantizer';
import { extractPatternMelodicData } from '../melodicExtractionHelper';
import { segmentVocalAcousticEvents } from '../vocalEventSegmenter';
import {
  NATURAL_TEST_SR as SR,
  createSeededRng,
  synthHumanVowel,
  synthVoicedConsonant,
  withEmptyLocalStorage,
} from './naturalVoiceFixtures';

function synthContinuousPitchContour(
  buf: Float32Array,
  startSec: number,
  endSec: number,
  midiAt: (tFromStartSec: number) => number,
  ampAt?: (tFromStartSec: number) => number
): void {
  const s0 = Math.max(0, Math.floor(startSec * SR));
  const s1 = Math.min(buf.length, Math.floor(endSec * SR));
  const len = s1 - s0;
  if (len <= 8) return;

  const harmonics = [0.55, 0.85, 0.62, 0.40, 0.24, 0.14];
  const fadeSamples = Math.round(0.010 * SR);
  let phase = 0;

  for (let i = 0; i < len; i++) {
    const t = i / SR;
    const f0 = midiToFrequency(midiAt(t));
    phase += (2 * Math.PI * f0) / SR;
    let env = 1;
    if (i < fadeSamples) {
      env = 0.5 * (1 - Math.cos((Math.PI * i) / fadeSamples));
    } else if (len - 1 - i < fadeSamples) {
      env = 0.5 * (1 - Math.cos((Math.PI * (len - 1 - i)) / fadeSamples));
    }
    const amp = ampAt ? ampAt(t) : 0.22;
    let sig = 0;
    for (let h = 0; h < harmonics.length; h++) {
      sig += harmonics[h] * Math.sin((h + 1) * phase + h * 0.25);
    }
    buf[s0 + i] += amp * env * sig * 0.45;
  }
}

describe('Lot 3 — Segmentation Continue « Event-First » & Démontage Grid-First', () => {
  it('1. Portamento inter-notes de 45 ms (C4 = 60 -> G3 = 55) : exactement 2 événements et 0 brique fantôme', () => {
    const totalSec = 1.0;
    const pcm = new Float32Array(Math.ceil(totalSec * SR));
    synthContinuousPitchContour(pcm, 0.12, 0.62, (t) => {
      if (t < 0.22) return 60;
      if (t <= 0.265) return 60 - 5 * ((t - 0.22) / 0.045);
      return 55;
    });

    const curve = withEmptyLocalStorage(() =>
      extractContinuousPitchCurve(pcm, { sampleRate: SR, totalDurationSec: totalSec })
    );
    const events = segmentVocalAcousticEvents(pcm, SR, curve);
    assert.equal(events.length, 2, `Attendu exactement 2 événements autour du portamento 45 ms, reçu ${events.length}`);
    assert.equal(Math.round(events[0].preliminaryMidiFloat), 60);
    assert.equal(Math.round(events[1].preliminaryMidiFloat), 55);
    assert.ok(events[0].vowelEndSec <= events[1].physicalOnsetSec, 'Aucun chevauchement entre les deux événements');

    const q = withEmptyLocalStorage(() =>
      quantizePitchToSteps({
        pitchCurve: curve,
        bpm: 120,
        beatsPerMeasure: 4,
        measuresCount: 1,
        beatResolutions: [4, 4, 4, 4],
        trimStartSec: 0,
        trimEndSec: totalSec,
        hasAnacrusis: false,
        t1OffsetSec: 0.12,
        pcm,
        sampleRate: SR,
      })
    );
    const bricks = q.gridSteps.filter((s) => s.active && !s.isTie && s.note !== '───');
    assert.deepEqual(
      bricks.map((b) => b.midiNumber),
      [60, 55],
      'Zéro brique fantôme (B3/A#3/A3/G#3) créée dans la rampe de 45 ms'
    );
  });

  it('2. Mélisme legato franc (A3 = 57 90 ms -> C4 = 60 90 ms sans consonne) : 2e événement typé legato_melisma / isMelisma', () => {
    const totalSec = 0.80;
    const pcm = new Float32Array(Math.ceil(totalSec * SR));
    synthContinuousPitchContour(pcm, 0.15, 0.35, (t) => {
      if (t < 0.090) return 57;
      if (t <= 0.110) return 57 + 3 * ((t - 0.090) / 0.020);
      return 60;
    });

    const curve = withEmptyLocalStorage(() =>
      extractContinuousPitchCurve(pcm, { sampleRate: SR, totalDurationSec: totalSec })
    );
    const events = segmentVocalAcousticEvents(pcm, SR, curve);
    assert.equal(events.length, 2, `Attendu 2 événements sur le mélisme A3 -> C4, reçu ${events.length}`);
    assert.equal(Math.round(events[0].preliminaryMidiFloat), 57);
    assert.equal(Math.round(events[1].preliminaryMidiFloat), 60);
    assert.equal(events[1].onsetKind, 'legato_melisma');
    assert.equal(events[1].isSustainedPitchStep, true);
    assert.ok(events[1].syllableDipConfidence < 0.25);
    assert.ok(Math.abs(events[1].physicalOnsetSec - events[1].pCenterSec) <= 0.002);

    const q = withEmptyLocalStorage(() =>
      quantizePitchToSteps({
        pitchCurve: curve,
        bpm: 150,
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
    const bricks = q.gridSteps.filter((s) => s.active && !s.isTie && s.note !== '───');
    assert.equal(bricks.length, 2, 'Exactement 2 briques sur le mélisme legato');
    assert.equal(bricks[0].midiNumber, 57);
    assert.equal(bricks[1].midiNumber, 60);
    assert.equal(bricks[1].isMelisma, true);
    assert.equal(bricks[1].syllable, '_');
    assert.equal(bricks[1].syllableAttack, false);
  });

  it('3. Immunité au Vibrato large (±0.85 ST à 5.5 Hz sur 600 ms + trémolo synchrone) : 1 seul événement continu', () => {
    const totalSec = 1.0;
    const pcm = new Float32Array(Math.ceil(totalSec * SR));
    synthContinuousPitchContour(
      pcm,
      0.15,
      0.75,
      (t) => 57 + 0.85 * Math.sin(2 * Math.PI * 5.5 * t),
      (t) => 0.22 * (1 + 0.22 * Math.sin(2 * Math.PI * 5.5 * t))
    );

    const curve = withEmptyLocalStorage(() =>
      extractContinuousPitchCurve(pcm, { sampleRate: SR, totalDurationSec: totalSec })
    );
    const events = segmentVocalAcousticEvents(pcm, SR, curve);
    assert.equal(events.length, 1, `Vibrato large ne doit jamais scinder la note (reçu ${events.length} événements)`);
    assert.ok(Math.abs(events[0].preliminaryMidiFloat - 57) <= 0.35);

    const q = withEmptyLocalStorage(() =>
      quantizePitchToSteps({
        pitchCurve: curve,
        bpm: 100,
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
    const bricks = q.gridSteps.filter((s) => s.active && !s.isTie && s.note !== '───');
    assert.equal(bricks.length, 1, 'Exactement 1 brique active non-liée sur la tenue vibrée');
    assert.equal(bricks[0].midiNumber, 57);
  });

  it('4. Syllabes iso-hauteur douces laid-back (+42 ms) "vi-ra-do" avec finale atone -do à -14 dB (55 ms) : 3 événements préservés', () => {
    const rng = createSeededRng(303);
    const totalSec = 1.4;
    const lag = 0.042;
    const g3Hz = midiToFrequency(55);
    const pcm = new Float32Array(Math.ceil(totalSec * SR));

    // "vi" (0.20+lag .. 0.34+lag), /ɾ/ doux (0.34+lag .. 0.38+lag), "ra" (0.38+lag .. 0.54+lag),
    // occlusion douce -d- (0.54+lag .. 0.58+lag), finale atone "-do" à -14 dB (amp = 0.044 vs 0.22) sur 55 ms
    synthHumanVowel(pcm, { startSec: 0.20 + lag, endSec: 0.34 + lag, f0Hz: g3Hz, amp: 0.22 });
    synthVoicedConsonant(pcm, 0.34 + lag, 0.38 + lag, g3Hz, 0.075, 0.015, rng);
    synthHumanVowel(pcm, { startSec: 0.38 + lag, endSec: 0.54 + lag, f0Hz: g3Hz, amp: 0.22 });
    synthVoicedConsonant(pcm, 0.54 + lag, 0.58 + lag, g3Hz, 0.018, 0.008, rng);
    synthHumanVowel(pcm, {
      startSec: 0.58 + lag,
      endSec: 0.635 + lag,
      f0Hz: g3Hz,
      amp: 0.044,
      fadeInSec: 0.008,
      fadeOutSec: 0.008,
    });

    const curve = withEmptyLocalStorage(() =>
      extractContinuousPitchCurve(pcm, { sampleRate: SR, totalDurationSec: totalSec })
    );
    const events = segmentVocalAcousticEvents(pcm, SR, curve);
    assert.equal(events.length, 3, `Attendu 3 événements distincts pour "vi-ra-do", reçu ${events.length}`);
    assert.equal(events[1].onsetKind, 'rearticulated_syllable');
    assert.equal(events[2].onsetKind, 'rearticulated_syllable');
    assert.ok(events[2].pCenterSec >= events[1].vowelEndSec, 'Finale atone -do isolée après -ra');
    assert.ok(events[2].vowelEndSec - events[2].pCenterSec >= 0.025, 'Durée finale atone >= 25 ms');
    assert.equal(Math.round(events[2].preliminaryMidiFloat), 55);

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
        referencePitch: 'G3',
        t1OffsetSec: 0.20,
        assignedLyricsText: cleanText,
        timeAnchors,
        enablePhaseLock: false,
      })
    );
    const bricks = ext.mainSteps.filter((s) => s.active && !s.isTie && s.note !== '───');
    assert.equal(bricks.length, 3, 'Grille ancrée doit préserver les 3 briques [vi | ra | do]');
    assert.deepEqual(bricks.map((b) => b.syllable?.trim()), ['vi', 'ra', 'do']);
    assert.deepEqual(bricks.map((b) => b.midiNumber), [55, 55, 55]);
  });
});
