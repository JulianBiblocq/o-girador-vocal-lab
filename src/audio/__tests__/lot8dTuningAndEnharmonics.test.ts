/**
 * lot8dTuningAndEnharmonics.test.ts
 * Suite unitaire permanente du Lot 8d :
 * 1. Mode `'natural_synth_match'` par défaut (0 TD-PSOLA à Voix 0 %, fréquence synthé/accords = f_ref * 2^(-cents/1200))
 * 2. Précision TD-PSOLA corrigé sur voix riche H2 > H1 (+40c sans trou 0c d'attaque ni perte de HNR)
 * 3. Garde chromatique stricte `isFrankChromaticNucleus` (scoop 95 ms -> C4, levée faible -> Ré Mineur, tenue 260 ms -> doute)
 * 4. Formatage UI enharmonique FR & PT-BR (`Bb3 / Sib3` en Ré Mineur, `F#3 / Fa#3 / Fá#3` en Mi Mineur, stockage ASCII `#` intact).
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { PitchCurvePoint } from '../../types/vocalPack.types';
import { createDefaultToadaProject } from '../../types/toadaProject.types';
import { midiToFrequency, midiToNoteName } from '../../utils/noteUtils';
import { hasActiveMelodyneRenderWork } from '../../utils/melodyneRenderSignature';
import {
  computeMatchedSynthNoteFrequencyHz,
  resolveSynthDetuneCents,
  resolveVoiceTuningRenderMode,
} from '../../utils/projectExtractionOptions';
import {
  formatMidiNoteLabel,
  formatMidiSolfegeLabel,
  formatStoredNoteLabel,
  shouldPreferFlatsForScale,
} from '../../utils/enharmonicNoteFormatter';
import { formatProjectScaleLabel, formatReferencePitchSolfege } from '../projectScaleFormatter';
import { playSingleSynthNote } from '../synthVoiceHelper';
import { HarmonyPlayerEngine } from '../harmony/HarmonyPlayerEngine';
import { extractContinuousPitchCurve } from '../pitchExtractor';
import { correctAudioPitchWithMelodyne } from '../melodynePitchCorrector';
import { buildAllowedPitchClasses } from '../scaleQuantizer';
import { decodeSyllableNotesViterbi } from '../syllableNoteViterbiDecoder';
import { integrateProsogramNucleus, prepareProsogramCurve } from '../prosogramPitchIntegrator';
import { isFrankChromaticNucleus } from '../syllableChromaticGuard';
import {
  NATURAL_TEST_SR as SR,
  createSeededRng,
  makeBenchmarkStep,
  synthHumanVowel,
  synthUnvoicedFricative,
  withEmptyLocalStorage,
} from './naturalVoiceFixtures';

function createMockAudioContext() {
  const oscFreqs: number[] = [];
  const makeParam = (onSet?: (v: number) => void) => ({
    setValueAtTime: (v: number) => onSet?.(v),
    linearRampToValueAtTime: () => {},
    exponentialRampToValueAtTime: () => {},
  });
  const ctx = {
    currentTime: 0,
    destination: {},
    createGain: () => ({ gain: makeParam(), connect: () => {}, disconnect: () => {} }),
    createBiquadFilter: () => ({
      type: 'lowpass',
      frequency: makeParam(),
      Q: makeParam(),
      connect: () => {},
      disconnect: () => {},
    }),
    createOscillator: () => ({
      type: 'triangle',
      frequency: makeParam((v) => oscFreqs.push(v)),
      connect: () => {},
      disconnect: () => {},
      start: () => {},
      stop: () => {},
    }),
  } as unknown as AudioContext;
  return { ctx, oscFreqs };
}

function measureAutocorrHnrDb(pcm: Float32Array, sampleRate: number, startSec: number, endSec: number, f0Hz: number): number {
  const s0 = Math.floor(startSec * sampleRate);
  const s1 = Math.min(pcm.length, Math.floor(endSec * sampleRate));
  const lagCenter = Math.round(sampleRate / f0Hz);
  const lagLo = Math.max(16, Math.round(lagCenter * 0.90));
  const lagHi = Math.min(Math.floor((s1 - s0) / 3), Math.round(lagCenter * 1.10));
  let maxNcc = 0;
  for (let lag = lagLo; lag <= lagHi; lag++) {
    let dot = 0;
    let e0 = 0;
    let e1 = 0;
    for (let i = s0; i < s1 - lag; i++) {
      const a = pcm[i];
      const b = pcm[i + lag];
      dot += a * b;
      e0 += a * a;
      e1 += b * b;
    }
    const ncc = dot / Math.max(1e-12, Math.sqrt(e0 * e1));
    if (ncc > maxNcc) maxNcc = ncc;
  }
  const clamped = Math.max(0.01, Math.min(0.9999, maxNcc));
  return 10 * Math.log10(clamped / (1 - clamped));
}

describe('Lot 8d — Voix Brute Bit-Exacte, TD-PSOLA Phase-Locked, Garde Chromatique & Enharmonie Bémols', () => {
  it('1. Mode natural_synth_match par défaut : 0 TD-PSOLA à Voix 0 % et synthé/accords accordés à 2^(-vocalTuningCents/1200)', () => {
    const project = createDefaultToadaProject();
    assert.equal(project.voiceTuningRenderMode, 'natural_synth_match');
    assert.equal(resolveVoiceTuningRenderMode({}), 'natural_synth_match');

    const zeroPullSteps = [makeBenchmarkStep(0, true, 'Ne', 60, 'C4', 0.15)];
    zeroPullSteps[0].melodynePullPct = 0;
    assert.equal(hasActiveMelodyneRenderWork(45, [], zeroPullSteps), false, 'Voix 0 % + transposition 0 en mode naturel => 0 TD-PSOLA');
    assert.equal(hasActiveMelodyneRenderWork(45, [], zeroPullSteps, 'natural_synth_match', 0), false);
    assert.equal(hasActiveMelodyneRenderWork(45, [], zeroPullSteps, 'tune_voice_to_ref', 0), true);
    assert.equal(hasActiveMelodyneRenderWork(45, [], zeroPullSteps, 'natural_synth_match', 2), true);

    const pulledSteps = [{ ...zeroPullSteps[0], melodynePullPct: 50 }];
    assert.equal(hasActiveMelodyneRenderWork(45, [], pulledSteps, 'natural_synth_match', 0), true);

    // Formule exacte f_synth = f_ref * 2^(-vocalTuningCents / 1200), sans jamais modifier project.referencePitchHz
    const expectedA4At30 = 440 * Math.pow(2, -30 / 1200);
    const actualA4At30 = computeMatchedSynthNoteFrequencyHz(69, 440, 30, 'natural_synth_match');
    assert.ok(Math.abs(actualA4At30 - expectedA4At30) < 1e-9);
    assert.equal(computeMatchedSynthNoteFrequencyHz(69, 440, 30, 'tune_voice_to_ref'), 440);

    // Aucun écrêtage sur diapason grave 415 Hz + 55 cents
    const expectedLowRef = 415 * Math.pow(2, -55 / 1200);
    assert.ok(Math.abs(computeMatchedSynthNoteFrequencyHz(69, 415, 55, 'natural_synth_match') - expectedLowRef) < 1e-9);

    // Vérification Web Audio synthé témoin + HarmonyPlayerEngine
    const { ctx: synthCtx, oscFreqs: synthFreqs } = createMockAudioContext();
    playSingleSynthNote(synthCtx, synthCtx.destination, 69, 0, 0.2, 440, resolveSynthDetuneCents(30, 'natural_synth_match'));
    assert.ok(Math.abs(synthFreqs[0] - expectedA4At30) < 1e-6);

    const { ctx: harmCtx, oscFreqs: harmFreqs } = createMockAudioContext();
    const harmEngine = new HarmonyPlayerEngine();
    harmEngine.schedule(harmCtx, harmCtx.destination, {
      grid: { measures: [{ measureIndex: 0, chordsByBeat: ['Dm'] }] },
      bpm: 88, beatsPerMeasure: 4, measuresCount: 1, startTime: 0, totalDurationSec: 2.7,
      hasAnacrusis: false, referencePitchHz: 440, vocalTuningCents: 30, voiceTuningRenderMode: 'natural_synth_match',
    });
    assert.ok(harmFreqs.length >= 2);
    const expectedD2 = midiToFrequency(38, 440) * Math.pow(2, -30 / 1200);
    assert.ok(harmFreqs.some((f) => Math.abs(f - expectedD2) < 1e-4), 'Accompagnement harmonique accordé au chant brut');
    assert.equal(project.referencePitchHz, undefined, 'project.referencePitchHz jamais muté');
  });

  it('2. TD-PSOLA corrigé sur voix riche H2 > H1 (+40c, mode tune_voice_to_ref) : >= 95 % trames voisées à +40c ± 6c sans trou 0c ni perte HNR', () => {
    const totalSec = 0.95;
    const pcm = new Float32Array(Math.ceil(totalSec * SR));
    const rng = createSeededRng(8402);
    const consStart = 0.08;
    const voicedOnset = 0.14;
    const pCenter = 0.22;
    const vowelEnd = 0.78;
    synthUnvoicedFricative(pcm, consStart, voicedOnset, 3200, 6600, 0.14, rng);
    synthHumanVowel(pcm, {
      startSec: voicedOnset,
      endSec: vowelEnd,
      f0Hz: midiToFrequency(57),
      amp: 0.28,
      harmonics: [0.28, 1.0, 0.62, 0.40, 0.24, 0.14],
    });

    const rawCurve = withEmptyLocalStorage(() => extractContinuousPitchCurve(pcm, { sampleRate: SR, totalDurationSec: totalSec }));
    const step = makeBenchmarkStep(0, true, 'Sou', 57, 'A3', 0.60);
    step.physicalOnsetSec = voicedOnset;
    step.pCenterSec = pCenter;
    step.audioStartSec = voicedOnset;
    step.audioEndSec = vowelEnd;
    step.consonantHeadRatio = 0.25;
    step.melodynePullPct = 0;

    const shiftedPcm = correctAudioPitchWithMelodyne(
      pcm, SR, totalSec, rawCurve, [step], [], 0.08, 0.78, undefined, undefined,
      { vocalTuningCents: 40, voiceTuningRenderMode: 'tune_voice_to_ref' }
    );

    // Consonne sourde ch- préservée 1:1
    let maxConsDiff = 0;
    for (let i = Math.floor(consStart * SR); i < Math.floor((voicedOnset - 0.01) * SR); i++) {
      maxConsDiff = Math.max(maxConsDiff, Math.abs(shiftedPcm[i] - pcm[i]));
    }
    assert.ok(maxConsDiff < 1e-5, `Consonne sourde préservée 1:1 (diff=${maxConsDiff})`);

    const shiftedCurve = withEmptyLocalStorage(() => extractContinuousPitchCurve(shiftedPcm, { sampleRate: SR, totalDurationSec: totalSec }));
    const evalFrames = shiftedCurve.filter((p) => p.voiced && p.timeSec >= voicedOnset + 0.015 && p.timeSec <= vowelEnd - 0.02);
    const inSpecAll = evalFrames.filter((p) => Math.abs((p.midiFloat - 57) * 100 - 40) <= 6);
    const ratioAll = inSpecAll.length / Math.max(1, evalFrames.length);
    assert.ok(ratioAll >= 0.95, `>= 95 % des trames voisées attendues à +40c ± 6c, reçu ${(ratioAll * 100).toFixed(1)} %`);

    // Aucun trou 0c sur la zone d'attaque [physicalOnsetSec .. pCenterSec]
    const attackFrames = evalFrames.filter((p) => p.timeSec <= pCenter);
    assert.ok(attackFrames.length >= 8, `Zone [physicalOnsetSec..pCenterSec] doit contenir >= 8 trames voisées (${attackFrames.length})`);
    const inSpecAttack = attackFrames.filter((p) => Math.abs((p.midiFloat - 57) * 100 - 40) <= 6);
    assert.ok(inSpecAttack.length / attackFrames.length >= 0.95, 'Zéro trou 0c sur [physicalOnsetSec..pCenterSec]');

    const rawHnr = measureAutocorrHnrDb(pcm, SR, 0.25, 0.70, midiToFrequency(57));
    const shiftedHnr = measureAutocorrHnrDb(shiftedPcm, SR, 0.25, 0.70, midiToFrequency(57.4));
    assert.ok(shiftedHnr >= 18 && shiftedHnr >= rawHnr - 3, `HNR préservé sans filtrage en peigne (raw=${rawHnr.toFixed(1)} dB, shifted=${shiftedHnr.toFixed(1)} dB)`);
  });

  it('3. Garde isFrankChromaticNucleus : scoop 95 ms C#4 -> C4, levée faible D#3 -> Ré Mineur, tenue 260 ms -> doute chromatique', () => {
    const dMinor = buildAllowedPitchClasses('D', 'natural_minor');
    const inDMinor = (m: number) => dMinor.has(((m % 12) + 12) % 12);

    // A. Scoop de 95 ms montant vers C#4 (61.02) dans une phrase en Ré Mineur
    const scoopCurve: PitchCurvePoint[] = [
      ...Array.from({ length: 30 }, (_, k) => ({ timeSec: 0.10 + k * 0.005, midiFloat: 58.0, midi: 58.0, voiced: true, confidence: 0.94, rms: 0.26 })),
      ...Array.from({ length: 20 }, (_, k) => {
        const m = 60.05 + (k / 19) * 1.00;
        return { timeSec: 0.40 + k * 0.005, midiFloat: m, midi: m, voiced: true, confidence: 0.88, rms: 0.22 };
      }),
      ...Array.from({ length: 30 }, (_, k) => ({ timeSec: 0.65 + k * 0.005, midiFloat: 58.0, midi: 58.0, voiced: true, confidence: 0.94, rms: 0.26 })),
    ];
    const prepScoop = prepareProsogramCurve(scoopCurve);
    const scoopEst = integrateProsogramNucleus(prepScoop, 0.40, 0.495, 0)!;
    assert.equal(isFrankChromaticNucleus({ est: scoopEst, centerMidi: 61, hasScale: true, inScale: inDMinor, phrasePeakVowelEnergy: 0.26 }), false);

    const decodedScoop = decodeSyllableNotesViterbi({
      windows: [
        { rootIndex: 0, endIndex: 0, nomStartSec: 0.10, nomEndSec: 0.25, audioStartSec: 0.10, audioEndSec: 0.25, hasVoicedIsland: true },
        { rootIndex: 1, endIndex: 1, nomStartSec: 0.40, nomEndSec: 0.495, audioStartSec: 0.40, audioEndSec: 0.495, hasVoicedIsland: true },
        { rootIndex: 2, endIndex: 2, nomStartSec: 0.65, nomEndSec: 0.80, audioStartSec: 0.65, audioEndSec: 0.80, hasVoicedIsland: true },
      ],
      pitchCurve: scoopCurve,
      tuningOffset: 0,
      scaleSet: dMinor,
    });
    assert.equal(decodedScoop[1].chosenMidi, 60, 'Scoop 95 ms culminant vers C#4 décodé sur C4 (60) en Ré Mineur');

    // B. Levée faible de 97 ms à < 30 % d'énergie sur D#3 (51.00) -> ancrée dans Ré Mineur (E3/D3)
    const weakPickupCurve: PitchCurvePoint[] = [
      ...Array.from({ length: 20 }, (_, k) => ({ timeSec: 0.10 + k * 0.005, midiFloat: 51.0, midi: 51.0, voiced: true, confidence: 0.84, rms: 0.05 })),
      ...Array.from({ length: 36 }, (_, k) => ({ timeSec: 0.30 + k * 0.005, midiFloat: 57.0, midi: 57.0, voiced: true, confidence: 0.95, rms: 0.26 })),
    ];
    const decodedPickup = decodeSyllableNotesViterbi({
      windows: [
        { rootIndex: 0, endIndex: 0, nomStartSec: 0.10, nomEndSec: 0.197, audioStartSec: 0.10, audioEndSec: 0.197, hasVoicedIsland: true },
        { rootIndex: 1, endIndex: 1, nomStartSec: 0.30, nomEndSec: 0.48, audioStartSec: 0.30, audioEndSec: 0.48, hasVoicedIsland: true },
      ],
      pitchCurve: weakPickupCurve,
      tuningOffset: 0,
      scaleSet: dMinor,
    });
    assert.ok(inDMinor(decodedPickup[0].chosenMidi), `Levée faible 97 ms D#3 doit rester dans Ré Mineur, reçu ${decodedPickup[0].chosenMidi}`);

    // C. Vraie note chromatique stationnaire tenue 260 ms à haute énergie & confiance
    const heldChromaticCurve: PitchCurvePoint[] = [
      ...Array.from({ length: 28 }, (_, k) => ({ timeSec: 0.10 + k * 0.005, midiFloat: 60.0, midi: 60.0, voiced: true, confidence: 0.94, rms: 0.26 })),
      ...Array.from({ length: 53 }, (_, k) => ({ timeSec: 0.40 + k * 0.005, midiFloat: 61.03, midi: 61.03, voiced: true, confidence: 0.93, rms: 0.24 })),
    ];
    const prepHeld = prepareProsogramCurve(heldChromaticCurve);
    const heldEst = integrateProsogramNucleus(prepHeld, 0.40, 0.66, 0)!;
    assert.equal(isFrankChromaticNucleus({ est: heldEst, centerMidi: 61, hasScale: true, inScale: inDMinor, phrasePeakVowelEnergy: 0.26 }), true);

    const decodedHeld = decodeSyllableNotesViterbi({
      windows: [
        { rootIndex: 0, endIndex: 0, nomStartSec: 0.10, nomEndSec: 0.24, audioStartSec: 0.10, audioEndSec: 0.24, hasVoicedIsland: true },
        { rootIndex: 1, endIndex: 1, nomStartSec: 0.40, nomEndSec: 0.66, audioStartSec: 0.40, audioEndSec: 0.66, hasVoicedIsland: true },
      ],
      pitchCurve: heldChromaticCurve,
      tuningOffset: 0,
      scaleSet: dMinor,
    });
    assert.equal(decodedHeld[1].chosenMidi, 61);
    assert.equal(decodedHeld[1].isUncertain, true);
    assert.equal(decodedHeld[1].doubtReason, 'out_of_scale');
  });

  it('4. Formatage enharmonique FR & PT-BR : Bb3 / Sib3 en Ré Mineur (stockage A#3 intact) et F#3 / Fa#3 / Fá#3 en Mi Mineur', () => {
    const dMinFlats = shouldPreferFlatsForScale('D', 'natural_minor');
    assert.equal(dMinFlats, true);
    assert.equal(midiToNoteName(58), 'A#3', 'Stockage canonique ASCII # inchangé');
    assert.equal(formatMidiNoteLabel(58, dMinFlats), 'Bb3');
    assert.equal(formatStoredNoteLabel('A#3', dMinFlats), 'Bb3');
    assert.equal(formatMidiSolfegeLabel(58, 'fr', dMinFlats), 'Sib3');
    assert.equal(formatMidiSolfegeLabel(58, 'br', dMinFlats), 'Sib3');
    assert.equal(formatReferencePitchSolfege('A#3', 'fr', dMinFlats), 'Sib3');
    assert.equal(formatReferencePitchSolfege('A#3', 'br', dMinFlats), 'Sib3');
    assert.equal(formatMidiSolfegeLabel(56, 'br', dMinFlats), 'Láb3');

    // Couverture des armures bémols usuelles
    for (const [tonic, mode] of [
      ['G', 'natural_minor'], ['C', 'natural_minor'], ['F', 'natural_minor'], ['A#', 'natural_minor'],
      ['F', 'major'], ['A#', 'major'], ['D#', 'major'], ['G#', 'major'],
    ] as const) {
      assert.equal(shouldPreferFlatsForScale(tonic, mode), true, `${tonic} ${mode} doit activer preferFlats`);
    }
    assert.equal(formatProjectScaleLabel('D#', 'major', 'fr'), 'Mib Majeur');
    assert.equal(formatProjectScaleLabel('A#', 'natural_minor', 'fr'), 'Sib Mineur');
    assert.equal(formatProjectScaleLabel('G#', 'major', 'br'), 'Láb Maior');

    // Mi Mineur (1♯) : dièses préservés en FR & PT-BR
    const eMinFlats = shouldPreferFlatsForScale('E', 'natural_minor');
    assert.equal(eMinFlats, false);
    assert.equal(formatMidiNoteLabel(54, eMinFlats), 'F#3');
    assert.equal(formatMidiSolfegeLabel(54, 'fr', eMinFlats), 'Fa#3');
    assert.equal(formatMidiSolfegeLabel(54, 'br', eMinFlats), 'Fá#3');
    assert.equal(formatReferencePitchSolfege('F#3', 'fr', eMinFlats), 'Fa#3');
    assert.equal(formatReferencePitchSolfege('F#3', 'br', eMinFlats), 'Fá#3');
  });
});
