/**
 * naturalVoiceFixtures.ts
 * Générateurs de signaux vocaux humains réalistes à 48 kHz pour le Banc de Vérité DSP v3.0 :
 * - Voyelles avec vibrato naturel, scoop d'attaque montant, dérive de souffle et profil harmonique modulable
 * - Consonnes sourdes filtrées (ch-, s-, tr-, -s) et consonnes voisées douces (v-, d-)
 * - Fabrique déterministe de bruit blanc reproductible (PRNG) et utilitaires de pas MIDI.
 */
import type { VocalStepData } from '../../types/vocalPack.types';
import { extractTimeAnchors } from '../../utils/timeAnchorParser';
import { extractPatternMelodicData, type ExtractMelodicResult } from '../melodicExtractionHelper';

export const NATURAL_TEST_SR = 48000;

export interface HumanVowelOptions {
  startSec: number;
  endSec: number;
  f0Hz: number;
  amp?: number;
  harmonics?: number[];
  vibratoHz?: number;
  vibratoDepthSt?: number;
  scoopFromSt?: number;
  scoopDurSec?: number;
  driftEndSt?: number;
  fadeInSec?: number;
  fadeOutSec?: number;
}

/**
 * Crée un générateur pseudo-aléatoire déterministe (LCG 32 bits) pour des benchmarks reproductibles à 100 %.
 */
export function createSeededRng(seed = 20261207): () => number {
  let state = seed >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 0xffffffff;
  };
}

/**
 * Synthétise une voyelle humaine par sommation d'harmoniques à phase continue,
 * avec prise en charge du vibrato sinusoïdal, du scoop initial et de la dérive de fin de souffle.
 */
export function synthHumanVowel(buf: Float32Array, opts: HumanVowelOptions): void {
  const {
    startSec,
    endSec,
    f0Hz,
    amp = 0.22,
    harmonics = [0.55, 0.85, 0.62, 0.40, 0.24, 0.14],
    vibratoHz = 0,
    vibratoDepthSt = 0,
    scoopFromSt = 0,
    scoopDurSec = 0,
    driftEndSt = 0,
    fadeInSec = 0.012,
    fadeOutSec = 0.014,
  } = opts;

  const s0 = Math.max(0, Math.floor(startSec * NATURAL_TEST_SR));
  const s1 = Math.min(buf.length, Math.floor(endSec * NATURAL_TEST_SR));
  const len = s1 - s0;
  if (len <= 8) return;

  const fadeInSamples = Math.min(Math.floor(len * 0.4), Math.round(fadeInSec * NATURAL_TEST_SR));
  const fadeOutSamples = Math.min(Math.floor(len * 0.4), Math.round(fadeOutSec * NATURAL_TEST_SR));
  const durSec = len / NATURAL_TEST_SR;

  let phase = 0;
  for (let i = 0; i < len; i++) {
    const t = i / NATURAL_TEST_SR;
    const progress = t / Math.max(1e-6, durSec);

    // Enveloppe trapézoïdale douce en cosinus sur attaque et relâchement
    let env = 1;
    if (fadeInSamples > 0 && i < fadeInSamples) {
      env = 0.5 * (1 - Math.cos((Math.PI * i) / fadeInSamples));
    } else if (fadeOutSamples > 0 && len - 1 - i < fadeOutSamples) {
      env = 0.5 * (1 - Math.cos((Math.PI * (len - 1 - i)) / fadeOutSamples));
    }

    // Trajectoire de hauteur instantanée en demi-tons autour de f0Hz
    let deltaSt = 0;
    if (scoopDurSec > 0 && t < scoopDurSec && scoopFromSt !== 0) {
      const u = t / scoopDurSec;
      deltaSt += scoopFromSt * (1 - u * u * (3 - 2 * u));
    }
    if (vibratoHz > 0 && vibratoDepthSt !== 0) {
      deltaSt += vibratoDepthSt * Math.sin(2 * Math.PI * vibratoHz * t);
    }
    if (driftEndSt !== 0 && progress > 0.5) {
      const tailU = (progress - 0.5) * 2;
      deltaSt += driftEndSt * tailU;
    }

    const instFreq = f0Hz * Math.pow(2, deltaSt / 12);
    phase += (2 * Math.PI * instFreq) / NATURAL_TEST_SR;

    let sample = 0;
    for (let h = 0; h < harmonics.length; h++) {
      sample += harmonics[h] * Math.sin((h + 1) * phase + h * 0.25);
    }
    buf[s0 + i] += amp * env * sample * 0.45;
  }
}

/**
 * Synthétise une consonne fricative/sifflante sourde (ch-, s-, tr-, -as)
 * par bruit blanc filtré en passe-bande [lowHz, highHz] via biquad d'état simple.
 */
export function synthUnvoicedFricative(
  buf: Float32Array,
  startSec: number,
  endSec: number,
  lowHz: number,
  highHz: number,
  amp: number,
  rng: () => number
): void {
  const s0 = Math.max(0, Math.floor(startSec * NATURAL_TEST_SR));
  const s1 = Math.min(buf.length, Math.floor(endSec * NATURAL_TEST_SR));
  const len = s1 - s0;
  if (len <= 8) return;

  const fc = Math.sqrt(Math.max(200, lowHz) * Math.max(lowHz + 100, highHz));
  const bw = Math.max(200, highHz - lowHz);
  const w0 = (2 * Math.PI * Math.min(fc, NATURAL_TEST_SR * 0.42)) / NATURAL_TEST_SR;
  const q = Math.max(0.5, fc / bw);
  const alpha = Math.sin(w0) / (2 * q);
  const a0 = 1 + alpha;
  const b0 = alpha / a0;
  const a1 = (-2 * Math.cos(w0)) / a0;
  const a2 = (1 - alpha) / a0;

  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  const fade = Math.min(Math.floor(len * 0.25), Math.round(0.012 * NATURAL_TEST_SR));

  for (let i = 0; i < len; i++) {
    const x0 = rng() * 2 - 1;
    const y0 = b0 * (x0 - x2) - a1 * y1 - a2 * y2;
    x2 = x1;
    x1 = x0;
    y2 = y1;
    y1 = y0;

    let env = 1;
    if (fade > 0 && i < fade) env = i / fade;
    else if (fade > 0 && len - 1 - i < fade) env = (len - 1 - i) / fade;

    buf[s0 + i] += amp * env * y0;
  }
}

/**
 * Synthétise une consonne voisée d'attaque ou d'inter-syllabe (v-, d-, m-)
 * combinant une vibration laryngée grave atténuée et un léger souffle frictionnel.
 */
export function synthVoicedConsonant(
  buf: Float32Array,
  startSec: number,
  endSec: number,
  f0Hz: number,
  amp: number,
  fricAmp: number,
  rng: () => number
): void {
  synthHumanVowel(buf, {
    startSec,
    endSec,
    f0Hz: f0Hz * Math.pow(2, -1.5 / 12),
    amp,
    harmonics: [0.85, 0.25, 0.08],
    fadeInSec: 0.008,
    fadeOutSec: 0.008,
  });
  if (fricAmp > 0) {
    synthUnvoicedFricative(buf, startSec, endSec, 2200, 5200, fricAmp, rng);
  }
}

/**
 * Fabrique un pas VocalStepData neutre ou actif pour les scénarios de test du banc voix naturelle.
 */
export function makeBenchmarkStep(
  stepIndex: number,
  active = false,
  syllable = '',
  midiNumber = 57,
  note = 'A3',
  decay = 0.15
): VocalStepData {
  return {
    stepIndex,
    active,
    isTie: note === '───',
    note,
    midiNumber,
    syllable,
    syllableAttack: active && note !== '───',
    velocity: active ? 100 : 0,
    decay,
  };
}

export interface BenchmarkEntry {
  cas: string;
  cible: string;
  mesureActuelle: string;
  verdictBaseline: string;
}

/** Calcule la médiane d'un tableau numérique (NaN si vide). */
export function medianOf(values: number[]): number {
  if (!values.length) return NaN;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

/** Exécute une fonction avec un localStorage vide (aucun profil Ambitus). */
export function withEmptyLocalStorage<T>(fn: () => T): T {
  const prev = (globalThis as Record<string, unknown>).localStorage;
  (globalThis as Record<string, unknown>).localStorage = {
    getItem: () => null,
    setItem: () => {},
    removeItem: () => {},
    clear: () => {},
  };
  try {
    return fn();
  } finally {
    (globalThis as Record<string, unknown>).localStorage = prev;
  }
}

/**
 * Synthétise une syllabe avec consonne longue sourde (`ch-` 100 ms) ou voisée (`v-` 70 ms) pour le Cas #5.
 */
export function buildConsonantLeadBenchmarkSignals(): { pcmCh: Float32Array; pcmV: Float32Array } {
  const rng = createSeededRng(42);
  const totalSamples = Math.ceil(1.4 * NATURAL_TEST_SR);
  const pcmCh = new Float32Array(totalSamples);
  synthUnvoicedFricative(pcmCh, 0.30, 0.40, 2600, 6200, 0.16, rng);
  synthHumanVowel(pcmCh, { startSec: 0.40, endSec: 0.85, f0Hz: 220 });

  const pcmV = new Float32Array(totalSamples);
  synthVoicedConsonant(pcmV, 0.30, 0.37, 329.6275569128699, 0.12, 0.03, rng);
  synthHumanVowel(pcmV, { startSec: 0.37, endSec: 0.82, f0Hz: 329.6275569128699 });
  return { pcmCh, pcmV };
}

/**
 * Exécute l'extraction mélodique d'une syllabe ancrée sur `M1•T1` sans verrouillage de phase global.
 */
export function extractAnchoredSingleSyllableTake(
  pcm: Float32Array,
  syllable: string,
  t1OffsetSec: number
): ExtractMelodicResult {
  const anchors = extractTimeAnchors(`*[1]${syllable}*`, 4, true).timeAnchors;
  return withEmptyLocalStorage(() =>
    extractPatternMelodicData({
      rawPCM: pcm,
      sampleRate: NATURAL_TEST_SR,
      bpm: 100,
      timeSignature: '4/4',
      measuresCount: 1,
      beatsPerMeasure: 4,
      beatResolutions: [4, 4, 4, 4],
      hasAnacrusis: false,
      referencePitch: 'C4',
      t1OffsetSec,
      assignedLyricsText: syllable,
      timeAnchors: anchors,
      enablePhaseLock: false,
    })
  );
}

/**
 * Synthétise et extrait le Cas #6 « Vo-vó » (G3 = 55) avec consonne voisée douce (/v/)
 * et un éventuel micro-retard laid-back (ex. +40 ms), en modes ancré et libre.
 */
export function runIsoPitchVovoBenchmarkCase(laidBackSec = 0): {
  withAnchors: ExtractMelodicResult;
  freeRun: ExtractMelodicResult;
} {
  const rng = createSeededRng(77 + Math.round(laidBackSec * 1000));
  const bpm = 90;
  const totalSec = 1.65;
  const pcm = new Float32Array(Math.ceil(totalSec * NATURAL_TEST_SR));
  const g3Hz = 195.99771799087463;
  synthHumanVowel(pcm, { startSec: 0.20 + laidBackSec, endSec: 0.48 + laidBackSec, f0Hz: g3Hz, amp: 0.22 });
  synthVoicedConsonant(pcm, 0.48 + laidBackSec, 0.53 + laidBackSec, g3Hz, 0.085, 0.018, rng);
  synthHumanVowel(pcm, { startSec: 0.53 + laidBackSec, endSec: 0.86 + laidBackSec, f0Hz: g3Hz, amp: 0.22 });

  const { timeAnchors, cleanText } = extractTimeAnchors('*[1]Vovó*', 4, true);
  const withAnchors = withEmptyLocalStorage(() =>
    extractPatternMelodicData({
      rawPCM: pcm,
      sampleRate: NATURAL_TEST_SR,
      bpm,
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
  const freeRun = withEmptyLocalStorage(() =>
    extractPatternMelodicData({
      rawPCM: pcm,
      sampleRate: NATURAL_TEST_SR,
      bpm,
      timeSignature: '4/4',
      measuresCount: 1,
      beatsPerMeasure: 4,
      beatResolutions: [4, 4, 4, 4],
      hasAnacrusis: false,
      referencePitch: 'G3',
      t1OffsetSec: 0.20,
      enablePhaseLock: false,
    })
  );
  return { withAnchors, freeRun };
}
