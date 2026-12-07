/**
 * naturalVoiceLot5Helpers.ts
 * Utilitaires de vérification acoustique non-destructive (`cleanPCM`) et scénario complet
 * « noite inteira » pour le Banc de Vérité Voix Naturelle (Lot 5) et la suite HSMM.
 */
import { midiToFrequency } from '../../utils/noteUtils';
import { extractTimeAnchors } from '../../utils/timeAnchorParser';
import { extractPatternMelodicData, type ExtractMelodicResult } from '../melodicExtractionHelper';
import {
  NATURAL_TEST_SR as SR,
  createSeededRng,
  synthHumanVowel,
  synthVoicedConsonant,
  withEmptyLocalStorage,
} from './naturalVoiceFixtures';

/**
 * Mesure le niveau RMS réel d'une tranche temporelle dans un tampon PCM (vérification non-destructive).
 */
export function measureWindowRmsPcm(
  pcm: Float32Array,
  sampleRate: number,
  startSec: number,
  endSec: number
): number {
  const s0 = Math.max(0, Math.floor(startSec * sampleRate));
  const s1 = Math.min(pcm.length, Math.ceil(endSec * sampleRate));
  if (s1 <= s0) return 0;
  let sumSq = 0;
  for (let i = s0; i < s1; i++) {
    sumSq += pcm[i] * pcm[i];
  }
  return Math.sqrt(sumSq / (s1 - s0));
}

/**
 * Synthétise « noite inteira » (`*[1]noite [2]inteira*`) chanté en 4 impulsions vocaliques
 * (`noi`, `te'in` élidé, `tei`, `ra` atone finale sur G3=55) ou 5 impulsions articulées séparément.
 */
export function runNoiteInteiraSynalephaCase(articulatedFiveImpulses = false): ExtractMelodicResult {
  const rng = createSeededRng(articulatedFiveImpulses ? 508 : 507);
  const bpm = 96;
  const beatDur = 60 / bpm;
  const t1 = 0.20;
  const totalSec = t1 + 4 * beatDur + 0.35;
  const pcm = new Float32Array(Math.ceil(totalSec * SR));

  if (!articulatedFiveImpulses) {
    // 4 impulsions réelles : "noi" (T1.1 A3), "te'in" (T1.3 C4), "tei" (T2.1 E4), "ra" (T2.3 G3 atone courte)
    synthHumanVowel(pcm, { startSec: t1 + 0.00, endSec: t1 + 0.26, f0Hz: midiToFrequency(57), amp: 0.22 });
    synthVoicedConsonant(pcm, t1 + 0.26, t1 + 0.30, midiToFrequency(60), 0.06, 0.014, rng);
    synthHumanVowel(pcm, { startSec: t1 + 0.30, endSec: t1 + 0.56, f0Hz: midiToFrequency(60), amp: 0.22 });
    synthVoicedConsonant(pcm, t1 + 0.56, t1 + 0.60, midiToFrequency(64), 0.06, 0.014, rng);
    synthHumanVowel(pcm, { startSec: t1 + 0.60, endSec: t1 + 0.86, f0Hz: midiToFrequency(64), amp: 0.23 });
    synthVoicedConsonant(pcm, t1 + 0.86, t1 + 0.90, midiToFrequency(55), 0.045, 0.010, rng);
    synthHumanVowel(pcm, {
      startSec: t1 + 0.90,
      endSec: t1 + 0.965,
      f0Hz: midiToFrequency(55),
      amp: 0.065,
      fadeInSec: 0.008,
      fadeOutSec: 0.008,
    });
  } else {
    // 5 impulsions vocaliques distinctes : ré-attaque glottale franche sur "in" à T2.1 (E4),
    // puis "tei" (T2.3 D4) et "ra" (T3.1 C4)
    synthHumanVowel(pcm, { startSec: t1 + 0.00, endSec: t1 + 0.22, f0Hz: midiToFrequency(57), amp: 0.22 });
    synthVoicedConsonant(pcm, t1 + 0.22, t1 + 0.27, midiToFrequency(59), 0.06, 0.014, rng);
    synthHumanVowel(pcm, { startSec: t1 + 0.27, endSec: t1 + 0.52, f0Hz: midiToFrequency(59), amp: 0.21 });
    synthHumanVowel(pcm, { startSec: t1 + beatDur + 0.00, endSec: t1 + beatDur + 0.24, f0Hz: midiToFrequency(64), amp: 0.23 });
    synthVoicedConsonant(pcm, t1 + beatDur + 0.24, t1 + beatDur + 0.29, midiToFrequency(62), 0.06, 0.014, rng);
    synthHumanVowel(pcm, { startSec: t1 + beatDur + 0.29, endSec: t1 + beatDur + 0.54, f0Hz: midiToFrequency(62), amp: 0.22 });
    synthVoicedConsonant(pcm, t1 + beatDur + 0.54, t1 + beatDur + 0.58, midiToFrequency(60), 0.055, 0.012, rng);
    synthHumanVowel(pcm, { startSec: t1 + beatDur + 0.58, endSec: t1 + beatDur + 0.84, f0Hz: midiToFrequency(60), amp: 0.20 });
  }

  const { timeAnchors, cleanText } = extractTimeAnchors('*[1]noite [2]inteira*', 4, true);
  return withEmptyLocalStorage(() =>
    extractPatternMelodicData({
      rawPCM: pcm,
      sampleRate: SR,
      bpm,
      timeSignature: '4/4',
      measuresCount: 1,
      beatsPerMeasure: 4,
      beatResolutions: [4, 4, 4, 4],
      hasAnacrusis: false,
      referencePitch: 'A3',
      t1OffsetSec: t1,
      assignedLyricsText: cleanText,
      timeAnchors,
      enablePhaseLock: false,
    })
  );
}
