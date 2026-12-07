/**
 * viterbiPitchTracker.ts
 * Décodeur de Viterbi multi-candidats 5 ms avec centre modal de phrase (`phraseModalMidi` pondéré par
 * `rms * confidence^2` hors 15 % des trames les plus graves) et barrière anti-sous-octave (< 138 lignes).
 */
import type { PitchCurvePoint, FrameVocalState } from '../types/vocalPack.types';
import type { TessituraRange } from '../types/tessitura.types';
import { isPitchInTessitura } from '../types/tessitura.types';

export interface PitchCandidate {
  midiFloat: number; aperiodicity: number; confidence: number; folded?: boolean; subOctavePhantom?: boolean;
}
export interface CandidateFrame {
  timeSec: number; rms: number; zcr: number; hfDominant?: boolean;
  vocalState?: FrameVocalState; spectralFlux?: number; isVoiced: boolean; candidates: PitchCandidate[];
}
export interface ViterbiOptions {
  octaveJumpPenalty?: number; fifthJumpPenalty?: number; maxJumpPenalty?: number;
  minMidi?: number; maxMidi?: number; comfortMidi?: number; phraseModalMidi?: number | null;
}

/** Calcule le centre modal de la phrase pondéré par rms * confidence^2 en excluant les 15 % les plus graves. */
export function computePhraseModalMidi(frames: CandidateFrame[], opts: ViterbiOptions = {}): number | null {
  const minM = opts.minMidi ?? 36, maxM = opts.maxMidi ?? 88;
  const items: Array<{ midi: number; w: number }> = [];
  for (const f of frames) {
    if (!f.isVoiced || !f.candidates.length) continue;
    const valid = f.candidates.filter((x) => !x.subOctavePhantom && x.midiFloat >= minM && x.midiFloat <= maxM);
    const c = valid[0] ?? f.candidates.find((x) => !x.subOctavePhantom) ?? f.candidates[0];
    if (c && Number.isFinite(c.midiFloat)) {
      items.push({ midi: c.midiFloat, w: Math.max(1e-6, f.rms * c.confidence * c.confidence) });
    }
  }
  if (!items.length) return opts.comfortMidi ?? null;
  items.sort((a, b) => a.midi - b.midi);
  const trimmed = items.length >= 5 ? items.slice(Math.floor(items.length * 0.15)) : items;
  let bestMidi = trimmed[Math.floor(trimmed.length / 2)].midi, maxScore = -1;
  for (const probe of trimmed) {
    let acc = 0;
    for (const it of trimmed) { const d = (it.midi - probe.midi) / 1.6; acc += it.w * Math.exp(-0.5 * d * d); }
    if (acc > maxScore) { maxScore = acc; bestMidi = probe.midi; }
  }
  return bestMidi;
}

function calcTransitionCost(pPrev: number, pCurr: number, opts: ViterbiOptions): number {
  const diff = Math.abs(pCurr - pPrev);
  if (diff <= 0.65) return diff * diff * 0.14;
  if (diff <= 3.5) return 0.22 * diff;
  if (diff >= 10.5 && diff <= 13.5) return (opts.octaveJumpPenalty ?? 9.8) + Math.abs(diff - 12) * 0.35;
  if (diff >= 6.3 && diff <= 7.7) return (opts.fifthJumpPenalty ?? 4.2) + Math.abs(diff - 7) * 0.3;
  return Math.min(opts.maxJumpPenalty ?? 15.0, 1.25 * diff);
}

function calcEmissionCost(cand: PitchCandidate, tessitura: TessituraRange | undefined, opts: ViterbiOptions, blockAnchorMidi: number | null): number {
  const conf = Math.max(0.01, Math.min(0.99, cand.confidence));
  let cost = -Math.log(conf) + (cand.folded ? 0.35 : 0) + (cand.subOctavePhantom ? 4.5 : 0);
  const minM = opts.minMidi ?? tessitura?.minPitchMidi, maxM = opts.maxMidi ?? tessitura?.maxPitchMidi;
  if (typeof minM === 'number' && typeof maxM === 'number') {
    if (cand.midiFloat < minM) cost += Math.min(16.0, 2.8 * (minM - cand.midiFloat));
    else if (cand.midiFloat > maxM) cost += Math.min(18.0, 3.2 * (cand.midiFloat - maxM));
  } else if (tessitura && !isPitchInTessitura(cand.midiFloat, tessitura)) {
    const dist = cand.midiFloat < tessitura.minPitchMidi ? tessitura.minPitchMidi - cand.midiFloat : cand.midiFloat - tessitura.maxPitchMidi;
    cost += Math.min(14.0, 2.5 * dist);
  }
  const centerRef = opts.phraseModalMidi ?? blockAnchorMidi ?? opts.comfortMidi;
  if (typeof centerRef === 'number') {
    const dev = Math.abs(cand.midiFloat - centerRef);
    if (dev > 10.5) cost += (dev - 10.5) * 0.42 + 1.8;
    const drop = centerRef - cand.midiFloat;
    if (drop >= 10.2 && drop <= 13.8 && (cand.subOctavePhantom || cand.confidence < 0.55)) cost += 3.6;
  }
  return cost;
}

function decodeVoicedBlock(block: CandidateFrame[], tessitura?: TessituraRange, options: ViterbiOptions = {}): PitchCurvePoint[] {
  if (block.length < 3) return [];
  const T = block.length, blockAnchor = computePhraseModalMidi(block, options);
  const dp: number[][] = [block[0].candidates.map((c) => calcEmissionCost(c, tessitura, options, blockAnchor))];
  const backptr: number[][] = [block[0].candidates.map(() => 0)];

  for (let t = 1; t < T; t++) {
    dp[t] = []; backptr[t] = [];
    const prevCands = block[t - 1].candidates, currCands = block[t].candidates;
    for (let k = 0; k < currCands.length; k++) {
      const emit = calcEmissionCost(currCands[k], tessitura, options, blockAnchor);
      let minScore = Infinity, bestPrev = 0;
      for (let j = 0; j < prevCands.length; j++) {
        const score = dp[t - 1][j] + calcTransitionCost(prevCands[j].midiFloat, currCands[k].midiFloat, options) + emit;
        if (score < minScore) { minScore = score; bestPrev = j; }
      }
      dp[t][k] = minScore; backptr[t][k] = bestPrev;
    }
  }

  let bestLast = 0, minFinal = Infinity;
  for (let k = 0; k < dp[T - 1].length; k++) if (dp[T - 1][k] < minFinal) { minFinal = dp[T - 1][k]; bestLast = k; }
  const optimal = new Array<number>(T);
  for (let t = T - 1, cur = bestLast; t >= 0; t--) { optimal[t] = cur; cur = backptr[t][cur]; }

  const pts: PitchCurvePoint[] = [];
  for (let t = 0; t < T; t++) {
    const f = block[t], cand = f.candidates[optimal[t]];
    if (cand && cand.confidence >= 0.06 && Number.isFinite(cand.midiFloat) && Number.isFinite(f.timeSec)) {
      const m = Math.round(cand.midiFloat * 100) / 100;
      pts.push({
        timeSec: Math.round(f.timeSec * 10000) / 10000, midiFloat: m, midi: m, voiced: true,
        confidence: Math.round(cand.confidence * 1000) / 1000, rms: Math.round(f.rms * 10000) / 10000,
        zcr: Math.round(f.zcr * 1000) / 1000, hfDominant: f.hfDominant, vocalState: 'voiced_vowel',
        spectralFlux: f.spectralFlux !== undefined ? Math.round(f.spectralFlux * 10000) / 10000 : undefined,
      });
    }
  }
  return pts;
}

export function trackViterbiPitch(frames: CandidateFrame[], tessitura?: TessituraRange, options: ViterbiOptions = {}): PitchCurvePoint[] {
  if (!frames.length) return [];
  const enrichedOpts: ViterbiOptions = { ...options, phraseModalMidi: options.phraseModalMidi ?? computePhraseModalMidi(frames, options) };
  const resultPoints: PitchCurvePoint[] = [];
  let currentBlock: CandidateFrame[] = [];
  const flush = () => {
    if (!currentBlock.length) return;
    resultPoints.push(...decodeVoicedBlock(currentBlock, tessitura, enrichedOpts));
    currentBlock = [];
  };
  for (let i = 0; i < frames.length; i++) {
    const f = frames[i];
    if (f.isVoiced && f.candidates.length > 0) currentBlock.push(f);
    else {
      flush();
      const nearVoiced = (i > 0 && frames[i - 1].isVoiced) || (i + 1 < frames.length && frames[i + 1].isVoiced);
      if (nearVoiced || i % 2 === 0) {
        resultPoints.push({
          timeSec: Math.round(f.timeSec * 10000) / 10000, midiFloat: 0, midi: null, voiced: false, confidence: 0,
          rms: Math.round(f.rms * 10000) / 10000, zcr: Math.round(f.zcr * 1000) / 1000,
          hfDominant: f.hfDominant, vocalState: f.vocalState ?? 'silence',
        });
      }
    }
  }
  flush();
  return resultPoints;
}
