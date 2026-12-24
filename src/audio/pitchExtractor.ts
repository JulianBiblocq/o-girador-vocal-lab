/**
 * pitchExtractor.ts
 * Extracteur de hauteur F0 Bi-Domaine v3.0 (Lot 1 — Zéro Rustine) :
 * - Canal linéaire non-destructif (DC + filtfilt passe-haut 50 Hz, zéro EQ/tanh, zéro coupe-haut 900-1800 Hz)
 * - Fusion Bayésienne SWIPE' ERB (harmoniques premières à vallées négatives) x pYIN-FFT zéro-phase (>= 38 ms)
 * - Bornes vocales libres [C2 (36) .. C6 (84)] par défaut (zéro repliement synthétique ±12 ST)
 * - Décodage Viterbi continu global à mémoire inter-îlots + passe analytique pure (isBridge: false).
 */
import type { PitchCurvePoint } from '../types/vocalPack.types';
import type { TessituraRange } from '../types/tessitura.types';
import type { PuxadorVocalProfile } from '../types/puxadorVocalProfile.types';
import { getEffectiveVocalBounds, hasRestrictiveVocalBounds, type EffectiveVocalBounds } from '../utils/ambitusStorage';
import { sanitizePitchHz } from '../utils/pitchHzContract';
import { resolvePuxadorDspOverrides } from './puxadorProfileDspAdapter';
import {
  buildBandBlockTables,
  conditionLinearAnalysisPcm,
  queryBandEnergies,
} from './linearAnalysisBuffer';
import {
  createPyinFrameBuffers,
  computeZeroPhaseCmndfFft,
  evaluateCmndfAtPeriod,
  extractPyinPeriodCandidates,
  classifyVocalFrame3State,
} from './pyinFftAutocorrelator';
import {
  SWIPE_MIN_MIDI,
  SWIPE_MAX_MIDI,
  decimateZeroPhase5200Hz,
  SwipeErbFrameScorer,
} from './swipeErbPitchScorer';
import {
  trackGlobalViterbiF0,
  type BiDomainPitchCandidate,
  type GlobalF0Frame,
} from './globalViterbiF0Tracker';
import { cleanPitchCurve } from './pitchCurveCleaner';

export interface PitchExtractorOptions {
  sampleRate: number;
  totalDurationSec?: number;
  trimStartSec?: number;
  trimEndSec?: number;
  tessitura?: TessituraRange;
  vocalBounds?: Partial<EffectiveVocalBounds>;
  yinThreshold?: number;
  rmsGate?: number;
  hopSec?: number;
  referencePitchHz?: number;
  isLinearPreConditioned?: boolean;
  puxadorProfile?: PuxadorVocalProfile | null;
}

/**
 * Calibre la confiance bi-domaine SWIPE' x pYIN sans écraser les voyelles brèves entre occlusives :
 * conserve le veto spectral SWIPE' contre les erreurs d'octave (ex. H1 absente sur « ão »)
 * tout en évitant la double pénalisation `sSwipe^1.65` sur les voyelles franches (`ap < 0.28`).
 */
function computeBiDomainJointConfidence(
  sSwipe: number,
  cPyin: number,
  aperiodicity: number,
  maxSwipePeak: number,
  prior: number,
  allowPureSwipeFloor = false
): number {
  if (sSwipe < 0.12) {
    return Math.max(0.01, Math.min(0.99, sSwipe * 1.35 * cPyin * prior));
  }
  const relSwipe = maxSwipePeak > 0.16 ? Math.min(1, sSwipe / maxSwipePeak) : Math.min(1, sSwipe / 0.24);
  const octaveGate = relSwipe >= 0.78
    ? 0.78 + 0.22 * ((relSwipe - 0.78) / 0.22)
    : Math.max(0.14, Math.pow(relSwipe, 1.75));
  const swipeSupport = Math.min(1, Math.max(0.20, (sSwipe - 0.10) / 0.12));
  const swipeNorm = sSwipe / (sSwipe + 0.16);
  const periodicity = Math.max(0, 1 - Math.min(1, aperiodicity));
  const periodicGate = aperiodicity < 0.28
    ? 1.0
    : Math.max(0.30, 1.0 - (aperiodicity - 0.28) * 1.20);

  const blended = (0.32 * swipeNorm + 0.42 * cPyin + 0.26 * periodicity) * swipeSupport * periodicGate;
  const pureSwipeFloor = allowPureSwipeFloor ? 0.85 * swipeNorm * swipeSupport : 0;
  const score = Math.max(pureSwipeFloor, blended);
  return Math.max(0.01, Math.min(0.96, score * octaveGate * prior));
}

/**
 * Extrait la courbe analytique pure F0 (hop = 5 ms, zéro biais temporel, isBridge: false partout).
 */
export function extractContinuousPitchCurve(pcm: Float32Array, options: PitchExtractorOptions): PitchCurvePoint[] {
  if (!pcm || pcm.length === 0) return [];
  const sampleRate = options.sampleRate || 48000;
  const totalDurationSec = options.totalDurationSec ?? pcm.length / sampleRate;
  const trimStartSec = options.trimStartSec ?? 0;
  const trimEndSec = options.trimEndSec ?? totalDurationSec;
  const yinThreshold = options.yinThreshold ?? 0.60;
  const hopSec = options.hopSec ?? 0.005;
  const refPitchHz = sanitizePitchHz(options.referencePitchHz);

  const linearPcm = options.isLinearPreConditioned ? pcm : conditionLinearAnalysisPcm(pcm, sampleRate);
  const bandTables = buildBandBlockTables(linearPcm, sampleRate, options.rmsGate);
  const noiseFloor = bandTables.noiseFloor;

  const baseBounds = getEffectiveVocalBounds(options.tessitura, refPitchHz);
  const minMidi = options.vocalBounds?.minMidi ?? baseBounds.minMidi;
  const maxMidi = options.vocalBounds?.maxMidi ?? baseBounds.maxMidi;
  const isRestrictive = hasRestrictiveVocalBounds(options.tessitura, options.vocalBounds);
  const dspOverrides = resolvePuxadorDspOverrides(options.puxadorProfile);
  const habMin = !isRestrictive ? (dspOverrides?.habitualMidiMin ?? null) : null;
  const habMax = !isRestrictive ? (dspOverrides?.habitualMidiMax ?? null) : null;
  const subWeight = dspOverrides ? dspOverrides.subharmonicWeightMean : 0;

  const computeSoftTessituraPrior = (midi: number): number => {
    if (!isRestrictive) {
      if (habMin !== null && habMax !== null && (midi < habMin || midi > habMax)) {
        return 0.72;
      }
      return 1.0;
    }
    if (midi >= minMidi && midi <= maxMidi) return 1.0;
    const dist = midi < minMidi ? minMidi - midi : midi - maxMidi;
    return Math.max(0.14, Math.exp(-(dist * dist) / (2 * 5.5 * 5.5)));
  };

  const decimated = decimateZeroPhase5200Hz(linearPcm, sampleRate);
  const decimPcm = decimated.samples;
  const effSr = decimated.sampleRate;

  // Tranche CMNDF symétrique >= 48 ms (recouvrement >= 36.5 ms à F2 = 87.3 Hz, > 32.5 ms à C2 = 65.4 Hz, fftSize = 1024)
  const minFreq = 63.5;
  const maxFreq = 1100;
  const minPeriod = Math.max(6, Math.floor(effSr / maxFreq));
  const maxPeriod = Math.max(minPeriod + 4, Math.ceil(effSr / minFreq));
  const pyinWinSize = Math.max(256, Math.min(1020 - 2 * maxPeriod, Math.round(effSr * 0.038)));
  const pyinBufs = createPyinFrameBuffers(pyinWinSize, maxPeriod);
  const swipeScorer = new SwipeErbFrameScorer(effSr, refPitchHz);

  const freqToMidi = (f: number): number => 69 + 12 * Math.log2(f / refPitchHz);
  const midiToFreq = (m: number): number => refPitchHz * Math.pow(2, (m - 69) / 12);

  const hopSamples = Math.max(32, Math.round(sampleRate * hopSec));
  const bandWinSamples = Math.max(128, Math.round(sampleRate * 0.020));
  const halfBandWin = bandWinSamples >> 1;
  const edgeMarginSamples = Math.max(16, Math.round(sampleRate * 0.005));

  const frames: GlobalF0Frame[] = [];
  let prevVocalE = 0;

  for (let centerIdx = edgeMarginSamples; centerIdx + edgeMarginSamples < linearPcm.length; centerIdx += hopSamples) {
    const timeSec = centerIdx / sampleRate;
    if (timeSec < trimStartSec - 0.025 || timeSec > trimEndSec + 0.025) continue;
    if (timeSec > totalDurationSec) break;

    const bandStart = Math.max(0, Math.min(linearPcm.length - bandWinSamples, centerIdx - halfBandWin));
    const bandLen = Math.min(bandWinSamples, linearPcm.length - bandStart);
    const bands = queryBandEnergies(bandTables, linearPcm.length, bandStart, bandLen);
    const isSibilant = bands.zcr > 0.28 && bands.eHigh3000 > bands.eLow900 * 1.10;

    const vocalE = Math.sqrt(bands.eLow900);
    const spectralFlux = Math.max(0, vocalE - prevVocalE);
    prevVocalE = vocalE;

    if (bands.rms < noiseFloor || isSibilant) {
      const cls = classifyVocalFrame3State({ ...bands, noiseFloor, hasPeriodicCandidate: false });
      frames.push({
        timeSec,
        rms: bands.rms,
        zcr: bands.zcr,
        hfDominant: cls.hfDominant || isSibilant,
        isSibilantOrBreath: bands.rms < noiseFloor || isSibilant,
        vocalState: bands.rms < noiseFloor ? 'silence' : 'unvoiced_consonant',
        spectralFlux,
        candidates: [],
      });
      continue;
    }

    const decimCenter = Math.max(0, Math.min(decimPcm.length - 1, Math.round(timeSec * effSr)));
    const cmndf = computeZeroPhaseCmndfFft(decimPcm, decimCenter, pyinWinSize, maxPeriod, pyinBufs);
    const { troughs } = extractPyinPeriodCandidates(cmndf, minPeriod, maxPeriod, yinThreshold);
    const swipePeaks = swipeScorer.analyzeFrame(decimPcm, decimCenter, 4);
    const maxSwipePeak = swipePeaks.length > 0 ? swipePeaks[0].score : 0;

    const merged: BiDomainPitchCandidate[] = [];

    const selectedTroughs = troughs.length <= 6
      ? troughs
      : [...troughs].sort((a, b) => (b.pyinProb - a.pyinProb) || (a.cmndfVal - b.cmndfVal)).slice(0, 6);

    for (const tr of selectedTroughs) {
      const freq = effSr / tr.refinedTau;
      if (!Number.isFinite(freq) || freq < minFreq || freq > maxFreq) continue;
      const midi = freqToMidi(freq);
      if (!Number.isFinite(midi) || midi < SWIPE_MIN_MIDI - 0.5 || midi > SWIPE_MAX_MIDI + 0.5) continue;

      const sSwipe = swipeScorer.scoreAtMidi(Math.max(SWIPE_MIN_MIDI, Math.min(SWIPE_MAX_MIDI, midi)));
      const cPyin = Math.max(0.02, 0.55 * (1 - tr.cmndfVal) + 0.45 * Math.min(1, tr.pyinProb * 1.6));
      const prior = computeSoftTessituraPrior(midi);
      const joint = computeBiDomainJointConfidence(sSwipe, cPyin, tr.cmndfVal, maxSwipePeak, prior, false);

      merged.push({
        midiFloat: midi,
        confidence: joint,
        swipeScore: sSwipe,
        aperiodicity: tr.cmndfVal,
      });
    }

    for (const pk of swipePeaks) {
      if (pk.score < 0.22) continue;
      if (merged.some((c) => Math.abs(c.midiFloat - pk.midiFloat) < 0.32)) continue;

      const period = effSr / midiToFreq(pk.midiFloat);
      const cmVal = evaluateCmndfAtPeriod(cmndf, period, maxPeriod);
      const cPyinAtPeak = Math.max(0.05, 1 - Math.min(1, cmVal));
      const prior = computeSoftTessituraPrior(pk.midiFloat);
      const apPeak = Math.min(0.95, cmVal);
      const joint = computeBiDomainJointConfidence(pk.score, cPyinAtPeak, apPeak, maxSwipePeak, prior, true);

      merged.push({
        midiFloat: pk.midiFloat,
        confidence: joint,
        swipeScore: pk.score,
        aperiodicity: apPeak,
      });
    }

    if (Math.abs(subWeight) > 1e-4 && merged.length >= 2) {
      for (let a = 0; a < merged.length; a++) {
        for (let b = 0; b < merged.length; b++) {
          if (a === b) continue;
          const diff = merged[b].midiFloat - merged[a].midiFloat;
          if ((diff >= 11.4 && diff <= 12.6) || (diff >= 6.5 && diff <= 7.5)) {
            const factorLo = Math.max(0.4, 1 + subWeight * 1.4);
            const factorHi = Math.max(0.35, 1 - subWeight * 0.65);
            merged[a].confidence = Math.max(0.01, Math.min(0.99, merged[a].confidence * factorLo));
            merged[b].confidence = Math.max(0.01, Math.min(0.99, merged[b].confidence * factorHi));
          }
        }
      }
    }

    merged.sort((a, b) => b.confidence - a.confidence);
    const topCandidates = merged.slice(0, 5);
    const hasPeriodic = topCandidates.length > 0 && topCandidates[0].confidence >= 0.14;
    const cls = classifyVocalFrame3State({ ...bands, noiseFloor, hasPeriodicCandidate: hasPeriodic });

    frames.push({
      timeSec,
      rms: bands.rms,
      zcr: bands.zcr,
      hfDominant: cls.hfDominant,
      isSibilantOrBreath: false,
      vocalState: cls.state,
      spectralFlux,
      candidates: topCandidates,
    });
  }

  const decodedCurve = trackGlobalViterbiF0(frames, { noiseFloor });
  return cleanPitchCurve(decodedCurve, { noiseFloor });
}

export const extractPitchCurve = extractContinuousPitchCurve;
