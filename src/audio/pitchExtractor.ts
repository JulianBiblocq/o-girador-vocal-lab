/**
 * pitchExtractor.ts
 * Étage 2 : Suivi pYIN multi-seuils à pas fin (`hop = 5 ms`, fenêtre centrée à déphasage 0.0 ms)
 * couplé au Blanchiment Spectral LPC (`lpcPreWhitener`), classification 3-États et Viterbi (< 138 lignes).
 */
import type { PitchCurvePoint } from '../types/vocalPack.types';
import type { TessituraRange } from '../types/tessitura.types';
import { foldPitchToTessitura } from '../types/tessitura.types';
import { frequencyToMidiFloat, midiToFrequency } from '../utils/noteUtils';
import { getEffectiveVocalBounds, type EffectiveVocalBounds } from '../utils/ambitusStorage';
import { sanitizePitchCurve } from './pitchCurveSanitizer';
import { createPreConditionedAnalysisPcm } from './pitchAnalysisPreFilter';
import { createHighPass80HzPcm, evaluateSubOctaveHarmonicSupport, buildValidatedPyinCandidates } from './yinHarmonicValidator';
import { createPyinFrameBuffers, computeExactCmndfFft, extractPyinPeriodCandidates, classifyVocalFrame3State } from './pyinFftAutocorrelator';
import { trackViterbiPitch, type CandidateFrame, type PitchCandidate } from './viterbiPitchTracker';

export interface PitchExtractorOptions {
  sampleRate: number; totalDurationSec?: number; trimStartSec?: number; trimEndSec?: number;
  tessitura?: TessituraRange; vocalBounds?: Partial<EffectiveVocalBounds>;
  yinThreshold?: number; rmsGate?: number; hopSec?: number;
}

function measureBandEnergies(pcm: Float32Array, s0: number, len: number, sampleRate: number): {
  rms: number; zcr: number; eLow900: number; eHigh3000: number;
} {
  if (len <= 2) return { rms: 0, zcr: 0, eLow900: 0, eHigh3000: 0 };
  const a900 = 1 - Math.exp((-2 * Math.PI * 900) / sampleRate);
  const a3000 = Math.exp((-2 * Math.PI * Math.min(3000, sampleRate * 0.45)) / sampleRate);
  let sumSq = 0, zc = 0, lp1 = pcm[s0], lp2 = pcm[s0], hp1 = 0, hp2 = 0, prevX = pcm[s0], prevHp = 0, eLow = 0, eHigh = 0;
  for (let i = 0; i < len; i++) {
    const x = pcm[s0 + i];
    sumSq += x * x;
    if (i > 0 && ((x >= 0 && prevX < 0) || (x < 0 && prevX >= 0))) zc++;
    lp1 += a900 * (x - lp1); lp2 += a900 * (lp1 - lp2);
    hp1 = a3000 * (hp1 + x - prevX); hp2 = a3000 * (hp2 + hp1 - prevHp);
    prevX = x; prevHp = hp1;
    eLow += lp2 * lp2; eHigh += hp2 * hp2;
  }
  return { rms: Math.sqrt(sumSq / len), zcr: zc / (len - 1), eLow900: eLow / len, eHigh3000: eHigh / len };
}

function estimateAdaptiveNoiseFloor(pcm: Float32Array, sampleRate: number, userGate?: number): number {
  const step = Math.max(128, Math.round(sampleRate * 0.02)), rmsVals: number[] = [];
  for (let i = 0; i + step <= pcm.length; i += step) {
    let sq = 0;
    for (let j = 0; j < step; j++) sq += pcm[i + j] * pcm[i + j];
    const r = Math.sqrt(sq / step);
    if (r > 1e-5) rmsVals.push(r);
  }
  if (rmsVals.length < 4) return Math.min(userGate ?? 0.004, 0.004);
  rmsVals.sort((a, b) => a - b);
  const p12 = rmsVals[Math.floor(rmsVals.length * 0.12)] ?? 0.002;
  const peak = rmsVals[Math.floor(rmsVals.length * 0.92)] ?? 0.1;
  return Math.max(0.0018, Math.min(userGate ?? 0.0065, Math.max(p12 * 1.65, peak * 0.018)));
}

export function extractContinuousPitchCurve(pcm: Float32Array, options: PitchExtractorOptions): PitchCurvePoint[] {
  if (!pcm || pcm.length === 0) return [];
  const sampleRate = options.sampleRate || 48000;
  const totalDurationSec = options.totalDurationSec ?? (pcm.length / sampleRate);
  const trimStartSec = options.trimStartSec ?? 0, trimEndSec = options.trimEndSec ?? totalDurationSec;
  const { tessitura, yinThreshold = 0.58, hopSec = 0.005 } = options;

  const baseBounds = getEffectiveVocalBounds(tessitura);
  const minMidi = options.vocalBounds?.minMidi ?? baseBounds.minMidi, maxMidi = options.vocalBounds?.maxMidi ?? baseBounds.maxMidi;
  const comfortMidi = options.vocalBounds?.comfortMidi ?? baseBounds.comfortMidi;
  const minHz = options.vocalBounds?.minHz ?? midiToFrequency(minMidi), maxHz = options.vocalBounds?.maxHz ?? midiToFrequency(maxMidi);
  const analysisPCM = createPreConditionedAnalysisPcm(pcm, sampleRate, {
    minHz, maxHz, minMidi, maxMidi, comfortMidi, isFromAmbitusTest: baseBounds.isFromAmbitusTest || Boolean(options.vocalBounds?.minMidi),
  });
  const hp80Pcm = createHighPass80HzPcm(pcm, sampleRate, 80), noiseFloor = estimateAdaptiveNoiseFloor(pcm, sampleRate, options.rmsGate);
  const winSize = Math.max(512, Math.round(sampleRate * 0.021)), hopSize = Math.max(64, Math.round(sampleRate * hopSec));
  const minFreq = 65, maxFreq = 1050, minPeriod = Math.max(8, Math.floor(sampleRate / maxFreq)), maxPeriod = Math.max(minPeriod + 4, Math.floor(sampleRate / minFreq));
  const halfSpan = Math.floor((winSize + maxPeriod) * 0.5), bufs = createPyinFrameBuffers(winSize + maxPeriod + 4);
  const effRange: TessituraRange = tessitura ?? { presetId: 'custom', minPitchMidi: minMidi, maxPitchMidi: maxMidi };

  const candidateFrames: CandidateFrame[] = [];
  let prevVocalE = 0;

  for (let centerIdx = halfSpan; centerIdx + halfSpan < pcm.length; centerIdx += hopSize) {
    const timeSec = centerIdx / sampleRate;
    if (timeSec < trimStartSec - 0.025 || timeSec > trimEndSec + 0.025) continue;
    if (timeSec > totalDurationSec) break;

    const startIdx = Math.max(0, centerIdx - Math.floor(winSize * 0.5));
    const bands = measureBandEnergies(pcm, startIdx, Math.min(winSize, pcm.length - startIdx), sampleRate);
    const vocalE = Math.sqrt(bands.eLow900);
    const spectralFlux = Math.max(0, vocalE - prevVocalE);
    prevVocalE = vocalE;

    if (bands.rms < noiseFloor || (bands.zcr > 0.28 && bands.eHigh3000 > bands.eLow900 * 1.10)) {
      const cls = classifyVocalFrame3State({ ...bands, noiseFloor, hasPeriodicCandidate: false });
      candidateFrames.push({ timeSec, rms: bands.rms, zcr: bands.zcr, hfDominant: cls.hfDominant, vocalState: cls.state, spectralFlux, isVoiced: false, candidates: [] });
      continue;
    }

    const corrStart = Math.max(0, Math.min(analysisPCM.length - (winSize + maxPeriod), centerIdx - Math.floor(winSize * 0.5)));
    const cmndf = computeExactCmndfFft(analysisPCM, corrStart, winSize, maxPeriod, bufs);
    const { troughs, voicedProb } = extractPyinPeriodCandidates(cmndf, minPeriod, maxPeriod, yinThreshold);

    const validated = buildValidatedPyinCandidates({
      troughs, cmndf, hp80Pcm, centerIdx, sampleRate, minFreq, maxFreq, minPeriod, minMidi, maxMidi, freqToMidi: frequencyToMidiFloat,
    });
    const frameCandidates: PitchCandidate[] = [];
    for (const vc of validated) {
      frameCandidates.push({ midiFloat: vc.midiFloat, aperiodicity: vc.aperiodicity, confidence: vc.confidence, folded: false, subOctavePhantom: vc.subOctavePhantom });
      if (!vc.subOctavePhantom && vc.confidence >= 0.22) {
        const folded = foldPitchToTessitura(vc.midiFloat, effRange);
        if (folded.folded) {
          const isDownFold = folded.midiFloat < vc.midiFloat - 6;
          const allowFold = !isDownFold || !evaluateSubOctaveHarmonicSupport(hp80Pcm, centerIdx, sampleRate, midiToFrequency(folded.midiFloat)).isPhantomSubOctave;
          if (allowFold) frameCandidates.push({ midiFloat: folded.midiFloat, aperiodicity: vc.aperiodicity + 0.03, confidence: Math.max(0.03, vc.confidence * 0.90), folded: true });
        }
      }
    }
    frameCandidates.sort((a, b) => b.confidence - a.confidence);
    const hasPeriodic = frameCandidates.length > 0 && voicedProb >= 0.06;
    const cls = classifyVocalFrame3State({ ...bands, noiseFloor, hasPeriodicCandidate: hasPeriodic });
    candidateFrames.push({
      timeSec, rms: bands.rms, zcr: bands.zcr, hfDominant: cls.hfDominant, vocalState: cls.state, spectralFlux,
      isVoiced: cls.state === 'voiced_vowel', candidates: hasPeriodic ? frameCandidates.slice(0, 5) : [],
    });
  }

  const viterbiCurve = trackViterbiPitch(candidateFrames, effRange, { minMidi, maxMidi, comfortMidi });
  return sanitizePitchCurve(viterbiCurve, noiseFloor);
}

export const extractPitchCurve = extractContinuousPitchCurve;
