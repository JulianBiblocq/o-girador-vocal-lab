/**
 * yinHarmonicValidator.ts
 * Validation spectrale Goertzel ponctuelle anti-sous-octave (-12 ST / doublement de période 2*tau).
 * Vérifie sur la trame filtrée passe-haut à 80 Hz (sans coupe-haut) la présence réelle des harmoniques
 * impaires (1*f_sub et 3*f_sub) face aux harmoniques paires (f_0 = 2*f_sub et 2*f_0 = 4*f_sub) (< 135 lignes).
 */

export const SUB_OCTAVE_ODD_EVEN_THRESHOLD = 0.26;
export const SUB_OCTAVE_PHANTOM_PENALTY = 0.15;

export interface SubOctaveSpectralEvaluation {
  aSub: number; aF0: number; a3Sub: number; a2F0: number;
  oddEvenRatio: number; isPhantomSubOctave: boolean;
}

/** Passe-haut Butterworth ordre 2 zéro-phase à 80 Hz (sans passe-bas destructeur d'harmoniques). */
export function createHighPass80HzPcm(rawPcm: Float32Array, sampleRate: number, cutoffHz = 80): Float32Array {
  const n = rawPcm?.length ?? 0;
  if (n === 0 || sampleRate <= 0) return new Float32Array(0);
  const fc = Math.max(25, Math.min(cutoffHz, sampleRate * 0.45));
  const w0 = (2 * Math.PI * fc) / sampleRate, cosW = Math.cos(w0), alpha = Math.sin(w0) / Math.SQRT2, a0 = 1 + alpha;
  const b0 = (1 + cosW) / (2 * a0), b1 = -(1 + cosW) / a0, b2 = b0, a1 = (-2 * cosW) / a0, a2 = (1 - alpha) / a0;
  const fwd = new Float32Array(n), out = new Float32Array(n);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < n; i++) {
    const x0 = rawPcm[i], y0 = b0 * x0 + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    fwd[i] = y0; x2 = x1; x1 = x0; y2 = y1; y1 = y0;
  }
  x1 = 0; x2 = 0; y1 = 0; y2 = 0;
  for (let i = n - 1; i >= 0; i--) {
    const x0 = fwd[i], y0 = b0 * x0 + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    out[i] = y0; x2 = x1; x1 = x0; y2 = y1; y1 = y0;
  }
  return out;
}

/** Amplitude spectrale ponctuelle par Goertzel continu fenêtré Hann (~42 ms) autour de centerIdx. */
export function goertzelHannAmplitude(
  hp80Pcm: Float32Array, centerIdx: number, sampleRate: number, freqHz: number, windowSec = 0.042
): number {
  if (!hp80Pcm.length || freqHz <= 25 || freqHz >= sampleRate * 0.47) return 0;
  const targetLen = Math.max(512, Math.round(sampleRate * windowSec));
  const s0Idx = Math.max(0, Math.min(hp80Pcm.length - targetLen, centerIdx - (targetLen >> 1)));
  const len = Math.min(targetLen, hp80Pcm.length - s0Idx);
  if (len < 64) return 0;
  const omega = (2 * Math.PI * freqHz) / sampleRate, coeff = 2 * Math.cos(omega), twoPiOverN = (2 * Math.PI) / (len - 1);
  let s1 = 0, s2 = 0;
  for (let i = 0; i < len; i++) {
    const s0 = hp80Pcm[s0Idx + i] * (0.5 * (1 - Math.cos(twoPiOverN * i))) + coeff * s1 - s2;
    s2 = s1; s1 = s0;
  }
  return (4 * Math.sqrt(Math.max(0, s1 * s1 + s2 * s2 - coeff * s1 * s2))) / len;
}

/** Teste si fSubHz (= f0 / 2) possède une énergie harmonique impaire réelle (ratio >= 0.26). */
export function evaluateSubOctaveHarmonicSupport(
  hp80Pcm: Float32Array, centerIdx: number, sampleRate: number, fSubHz: number
): SubOctaveSpectralEvaluation {
  const aSub = goertzelHannAmplitude(hp80Pcm, centerIdx, sampleRate, fSubHz);
  const aF0 = goertzelHannAmplitude(hp80Pcm, centerIdx, sampleRate, 2 * fSubHz);
  const a3Sub = goertzelHannAmplitude(hp80Pcm, centerIdx, sampleRate, 3 * fSubHz);
  const a2F0 = goertzelHannAmplitude(hp80Pcm, centerIdx, sampleRate, 4 * fSubHz);
  const oddEnergy = aSub + 0.8 * a3Sub, evenEnergy = aF0 + 0.8 * a2F0;
  const oddEvenRatio = evenEnergy > 1e-7 ? oddEnergy / evenEnergy : 1.0;
  return { aSub, aF0, a3Sub, a2F0, oddEvenRatio, isPhantomSubOctave: evenEnergy > 1e-6 && oddEvenRatio < SUB_OCTAVE_ODD_EVEN_THRESHOLD };
}

/** Validation spectrale d'une brique/syllabe sur sa plage temporelle [startSec, endSec]. */
export function hasFrankSubOctaveSpectralSupport(
  rawPcm: Float32Array, sampleRate: number, startSec: number, endSec: number, fSubHz: number
): boolean {
  if (!rawPcm || rawPcm.length < 256 || sampleRate <= 0 || fSubHz <= 30) return false;
  const pad = Math.round(sampleRate * 0.035);
  const i0 = Math.max(0, Math.floor(startSec * sampleRate) - pad), i1 = Math.min(rawPcm.length, Math.ceil(endSec * sampleRate) + pad);
  if (i1 - i0 < 128) return false;
  const sliceHp = createHighPass80HzPcm(rawPcm.subarray(i0, i1), sampleRate, 80);
  const span = Math.max(1, Math.floor((endSec - startSec) * sampleRate)), base = Math.max(0, Math.floor(startSec * sampleRate) - i0);
  const ratios = [0.35, 0.50, 0.65].map((q) => evaluateSubOctaveHarmonicSupport(sliceHp, Math.max(0, Math.min(sliceHp.length - 1, base + Math.round(span * q))), sampleRate, fSubHz).oddEvenRatio).sort((a, b) => a - b);
  return ratios[1] >= SUB_OCTAVE_ODD_EVEN_THRESHOLD;
}

/** Pondère les creux pYIN d'une trame en pénalisant (x0.15) tout doublement de période fantôme. */
export function buildValidatedPyinCandidates(params: {
  troughs: Array<{ refinedTau: number; cmndfVal: number; pyinProb: number }>;
  cmndf: Float64Array; hp80Pcm: Float32Array; centerIdx: number; sampleRate: number;
  minFreq: number; maxFreq: number; minPeriod: number; minMidi: number; maxMidi: number; freqToMidi: (f: number) => number;
}): Array<{ midiFloat: number; freqHz: number; aperiodicity: number; confidence: number; subOctavePhantom: boolean }> {
  const { troughs, cmndf, hp80Pcm, centerIdx, sampleRate, minFreq, maxFreq, minPeriod, minMidi, maxMidi, freqToMidi } = params;
  const out: Array<{ midiFloat: number; freqHz: number; aperiodicity: number; confidence: number; subOctavePhantom: boolean }> = [];
  const boostUpper = new Map<number, number>();
  for (const tr of troughs) {
    const freq = sampleRate / tr.refinedTau;
    if (!Number.isFinite(freq) || freq < minFreq || freq > maxFreq) continue;
    const midiFloat = freqToMidi(freq);
    if (!Number.isFinite(midiFloat)) continue;
    const inAmbitus = midiFloat >= minMidi - 2 && midiFloat <= maxMidi + 2;
    let conf = Math.max(0.03, (0.55 * (1 - tr.cmndfVal) + 0.45 * Math.min(1, tr.pyinProb * 1.8)) * (inAmbitus ? 1.0 : 0.74));
    let subOctavePhantom = false;
    if (2 * freq <= maxFreq) {
      const upperIdx = troughs.findIndex((t0) => Math.abs(tr.refinedTau / t0.refinedTau - 2) < 0.08), halfTau = Math.round(tr.refinedTau * 0.5);
      if (upperIdx !== -1 || (halfTau >= minPeriod && cmndf[halfTau] < 0.68)) {
        if (evaluateSubOctaveHarmonicSupport(hp80Pcm, centerIdx, sampleRate, freq).isPhantomSubOctave) {
          subOctavePhantom = true;
          const transferred = Math.min(0.98, conf * 0.96);
          conf = Math.max(0.02, conf * SUB_OCTAVE_PHANTOM_PENALTY);
          if (upperIdx !== -1) boostUpper.set(upperIdx, Math.max(boostUpper.get(upperIdx) ?? 0, transferred));
          else out.push({ midiFloat: freqToMidi(2 * freq), freqHz: 2 * freq, aperiodicity: Math.min(0.35, cmndf[halfTau] ?? 0.2), confidence: transferred, subOctavePhantom: false });
        }
      }
    }
    if (!subOctavePhantom && 3 * freq <= maxFreq && troughs.some((t0) => t0.cmndfVal < 0.30 && Math.abs(tr.refinedTau / t0.refinedTau - 3) < 0.06)) {
      const a1 = goertzelHannAmplitude(hp80Pcm, centerIdx, sampleRate, freq), a2 = goertzelHannAmplitude(hp80Pcm, centerIdx, sampleRate, 2 * freq);
      const a3 = goertzelHannAmplitude(hp80Pcm, centerIdx, sampleRate, 3 * freq), a6 = goertzelHannAmplitude(hp80Pcm, centerIdx, sampleRate, 6 * freq);
      if (a3 + 0.8 * a6 > 1e-6 && (a1 + 0.8 * a2) / (a3 + 0.8 * a6) < SUB_OCTAVE_ODD_EVEN_THRESHOLD) { subOctavePhantom = true; conf = Math.max(0.02, conf * SUB_OCTAVE_PHANTOM_PENALTY); }
    }
    out.push({ midiFloat, freqHz: freq, aperiodicity: tr.cmndfVal, confidence: conf, subOctavePhantom });
  }
  for (const [uIdx, minConf] of boostUpper.entries()) {
    const fUpper = sampleRate / troughs[uIdx].refinedTau, hit = out.find((c) => Math.abs(c.freqHz - fUpper) < 1.5);
    if (hit) hit.confidence = Math.max(hit.confidence, minConf);
  }
  return out;
}
