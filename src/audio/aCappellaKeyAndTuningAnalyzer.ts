/**
 * aCappellaKeyAndTuningAnalyzer.ts
 * Analyseur global conjoint (Tonalité la Plus Lisible + Accordage A Cappella en Cents) :
 * collecte continue multi-phrases des noyaux Prosogram démodulés du vibrato,
 * pondération cadentielle finale (x2.2) et recherche conjointe (Tonique, Mode, Δ_cents).
 */
import type { VocalPatternItem } from '../types/toadaProject.types';
import type { PitchCurvePoint } from '../types/vocalPack.types';
import { getEffectiveVocalBounds } from '../utils/ambitusStorage';
import { NOTE_NAMES } from '../utils/noteUtils';
import { sanitizePitchHz } from '../utils/pitchHzContract';
import { extractContinuousPitchCurve } from './pitchExtractor';
import { segmentVocalAcousticEvents } from './vocalEventSegmenter';
import { integrateProsogramNucleus, prepareProsogramCurve } from './prosogramPitchIntegrator';
import { formatProjectScaleLabel } from './projectScaleFormatter';
import type { ScaleType } from './scaleQuantizer';
import {
  CANDIDATE_MODES,
  estimatePhraseScaleAnchoredTuningCents,
  getKeySignatureInfo,
  scoreACappellaKeyCandidate,
  selectTwoBestKeyAlternatives,
  type ACappellaKeyCandidate,
  type AcousticNucleus,
} from './aCappellaKeyScoringCore';

export { estimatePhraseScaleAnchoredTuningCents, getKeySignatureInfo, type ACappellaKeyCandidate };

export interface ACappellaKeyAndTuningResult {
  root: string;
  rootPitchClass: number;
  mode: ScaleType;
  vocalTuningCents: number;
  confidence: number;
  accidentalsCount: number;
  keySignatureBadge: string;
  label: string;
  referencePitch: string;
  analyzedPatternsCount: number;
  totalNucleiCount: number;
  alternatives: ACappellaKeyCandidate[];
  updatedPatterns: VocalPatternItem[];
}

function buildCurvePlateauWindows(curve: PitchCurvePoint[]): Array<{ startSec: number; endSec: number }> {
  const wins: Array<{ startSec: number; endSec: number }> = [];
  let startT = -1;
  let prevT = -1;
  let prevM = 0;
  for (const pt of curve) {
    if (pt.voiced === false || pt.isBridge === true || pt.midi === null || pt.midiFloat < 36 || pt.midiFloat > 96) {
      if (startT >= 0 && prevT - startT >= 0.045) wins.push({ startSec: startT, endSec: prevT });
      startT = -1;
      continue;
    }
    const t = pt.audioTimeSec ?? pt.timeSec;
    if (startT < 0) {
      startT = t;
      prevT = t;
      prevM = pt.midiFloat;
      continue;
    }
    if (t - prevT > 0.045 || Math.abs(pt.midiFloat - prevM) >= 0.75) {
      if (prevT - startT >= 0.045) wins.push({ startSec: startT, endSec: prevT });
      startT = t;
    }
    prevT = t;
    prevM = pt.midiFloat;
  }
  if (startT >= 0 && prevT - startT >= 0.045) wins.push({ startSec: startT, endSec: prevT });
  return wins;
}

function extractPhraseNuclei(
  curve: PitchCurvePoint[],
  pcm: Float32Array | null | undefined,
  sampleRate: number
): { nuclei: AcousticNucleus[]; cadence: AcousticNucleus | null } {
  const prepared = prepareProsogramCurve(curve, pcm, sampleRate);
  const windows = pcm && pcm.length > 0
    ? segmentVocalAcousticEvents(pcm, sampleRate, curve).map((ev) => ({ startSec: ev.pCenterSec, endSec: ev.vowelEndSec }))
    : buildCurvePlateauWindows(curve);

  const nuclei: AcousticNucleus[] = [];
  for (const w of windows) {
    const est = integrateProsogramNucleus(prepared, w.startSec, w.endSec, 0);
    if (!est || est.durationSec < 0.045 || est.avgConfidence < 0.16) continue;
    const durFactor = Math.min(est.durationSec, 1.5);
    const weight = durFactor * Math.max(0.005, est.meanVowelEnergy) * est.avgConfidence * est.avgConfidence;
    nuclei.push({ perceivedMidiFloat: est.perceivedMidiFloat, weight, durationSec: est.durationSec, isCadence: false });
  }
  if (nuclei.length === 0) return { nuclei: [], cadence: null };

  let cadence: AcousticNucleus | null = null;
  for (let i = nuclei.length - 1; i >= 0; i--) {
    if (nuclei[i].durationSec >= 0.180) {
      nuclei[i].isCadence = true;
      cadence = nuclei[i];
      break;
    }
  }
  if (!cadence) {
    for (let i = nuclei.length - 1; i >= 0; i--) {
      if (nuclei[i].durationSec >= 0.100) {
        nuclei[i].isCadence = true;
        cadence = nuclei[i];
        break;
      }
    }
  }
  return { nuclei, cadence };
}

function resolvePatternAudioAndCurve(
  pat: VocalPatternItem,
  refPitchHz: number
): { pcm: Float32Array | null | undefined; sampleRate: number; curve: PitchCurvePoint[] } {
  const varRec = pat.variants?.[pat.activeVariantKey]?.recordingResult;
  const pcm = pat.rawAudioSamples?.length ? pat.rawAudioSamples : (pat.recordingResult?.pcm?.length ? pat.recordingResult.pcm : varRec?.pcm);
  const sampleRate = pat.pack?.audio?.sampleRate || pat.recordingResult?.sampleRate || varRec?.sampleRate || 44100;
  let curve = pat.rawPitchCurve?.length ? pat.rawPitchCurve : (pat.pitchCurve?.length ? pat.pitchCurve : []);
  if (curve.length === 0 && pcm && pcm.length > 0) {
    const dur = pcm.length / sampleRate;
    curve = extractContinuousPitchCurve(pcm, {
      sampleRate, totalDurationSec: dur, trimStartSec: pat.trimStartSec || 0,
      trimEndSec: pat.trimEndSec > 0 ? pat.trimEndSec : dur, tessitura: pat.tessitura,
      vocalBounds: getEffectiveVocalBounds(pat.tessitura), referencePitchHz: refPitchHz,
    });
  }
  return { pcm, sampleRate, curve };
}

/**
 * Estime `phraseTuningCents` pour un bloc vocal isolé, ancré sur une tonalité globale `(rootPitchClass, mode)`.
 * Retourne `undefined` si le bloc ne contient aucun noyau vocalique exploitable.
 */
export function estimatePatternPhraseTuningCents(
  pattern: VocalPatternItem,
  rootPitchClass: number,
  mode: ScaleType,
  globalTuningCents: number,
  referencePitchHz?: number
): number | undefined {
  const refHz = sanitizePitchHz(referencePitchHz);
  const { pcm, sampleRate, curve } = resolvePatternAudioAndCurve(pattern, refHz);
  if (curve.length === 0) return undefined;
  const { nuclei } = extractPhraseNuclei(curve, pcm, sampleRate);
  if (nuclei.length === 0) return undefined;
  return estimatePhraseScaleAnchoredTuningCents(nuclei, rootPitchClass, mode, globalTuningCents);
}

/**
 * Analyse conjointement la tonalité la plus lisible, l'accordage vocal global (en cents)
 * et la compensation par phrase (`phraseTuningCents`) ancrée sur cette tonalité globale.
 */
export function analyzeProjectACappellaKeyAndTuning(
  patterns: VocalPatternItem[],
  options: { lang?: 'fr' | 'br'; referencePitchHz?: number } = {}
): ACappellaKeyAndTuningResult {
  const lang = options.lang ?? 'fr';
  const refPitchHz = sanitizePitchHz(options.referencePitchHz);
  const allNuclei: AcousticNucleus[] = [];
  const cadences: AcousticNucleus[] = [];
  const nucleiPerPattern: AcousticNucleus[][] = [];
  let analyzedPatternsCount = 0;

  const baseUpdatedPatterns = patterns.map((pat) => {
    const { pcm, sampleRate, curve } = resolvePatternAudioAndCurve(pat, refPitchHz);
    const { nuclei, cadence } = extractPhraseNuclei(curve, pcm, sampleRate);
    nucleiPerPattern.push(nuclei);
    if (nuclei.length > 0) {
      analyzedPatternsCount++;
      allNuclei.push(...nuclei);
      if (cadence) cadences.push(cadence);
      if (!pat.rawPitchCurve?.length) return { ...pat, rawPitchCurve: curve, pitchCurve: curve };
    }
    return pat;
  });

  if (allNuclei.length === 0) {
    const sig = getKeySignatureInfo(9, 'natural_minor');
    return {
      root: 'A', rootPitchClass: 9, mode: 'natural_minor', vocalTuningCents: 0,
      confidence: 0, accidentalsCount: sig.accidentalsCount, keySignatureBadge: sig.badge,
      label: formatProjectScaleLabel('A', 'natural_minor', lang), referencePitch: 'A3',
      analyzedPatternsCount: 0, totalNucleiCount: 0, alternatives: [], updatedPatterns: baseUpdatedPatterns,
    };
  }

  const deltaGrid: number[] = [-85];
  for (let d = -84; d <= 84; d += 2) deltaGrid.push(d);
  deltaGrid.push(85);

  const candidates: ACappellaKeyCandidate[] = [];
  for (let r = 0; r < 12; r++) {
    for (const mode of CANDIDATE_MODES) {
      const sig = getKeySignatureInfo(r, mode);
      let bestScore = -Infinity;
      let bestDelta = 0;
      for (const dCents of deltaGrid) {
        const s = scoreACappellaKeyCandidate(r, mode, dCents, allNuclei, cadences, sig.accidentalsCount);
        if (s > bestScore) { bestScore = s; bestDelta = dCents; }
      }
      const rootName = NOTE_NAMES[r];
      candidates.push({
        root: rootName, rootPitchClass: r, mode, vocalTuningCents: bestDelta, confidence: 0.5,
        accidentalsCount: sig.accidentalsCount, keySignatureBadge: sig.badge,
        label: formatProjectScaleLabel(rootName, mode, lang), score: bestScore,
      });
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  const best = candidates[0];
  const rival = candidates.find((c) => c.rootPitchClass !== best.rootPitchClass || c.mode !== best.mode);
  const margin = rival ? Math.max(0, best.score - rival.score) : 0.2;
  const conf = Math.round(Math.max(0.18, Math.min(0.99, 0.52 + margin * 1.8)) * 100) / 100;
  best.confidence = conf;
  const alternatives = selectTwoBestKeyAlternatives(best, candidates, lang).map((c) => ({
    ...c,
    confidence: Math.round(Math.max(0.12, Math.min(0.95, conf - Math.max(0.05, (best.score - c.score) * 1.4))) * 100) / 100,
  }));

  const updatedPatterns = baseUpdatedPatterns.map((pat, idx) => {
    const patNuclei = nucleiPerPattern[idx];
    if (!patNuclei || patNuclei.length === 0) return pat;
    const phraseTuningCents = estimatePhraseScaleAnchoredTuningCents(
      patNuclei,
      best.rootPitchClass,
      best.mode,
      best.vocalTuningCents
    );
    return { ...pat, phraseTuningCents };
  });

  const shiftSt = best.vocalTuningCents / 100;
  const tonicMidis = allNuclei
    .map((n) => Math.round(n.perceivedMidiFloat + shiftSt))
    .filter((m) => ((m % 12) + 12) % 12 === best.rootPitchClass);
  const pool = (tonicMidis.length > 0 ? tonicMidis : allNuclei.map((n) => Math.round(n.perceivedMidiFloat + shiftSt))).sort((a, b) => a - b);
  const bestOctave = Math.max(2, Math.min(5, Math.floor((pool[Math.floor(pool.length / 2)] ?? 57) / 12) - 1));

  return {
    root: best.root, rootPitchClass: best.rootPitchClass, mode: best.mode,
    vocalTuningCents: best.vocalTuningCents, confidence: conf,
    accidentalsCount: best.accidentalsCount, keySignatureBadge: best.keySignatureBadge,
    label: best.label, referencePitch: `${best.root}${bestOctave}`,
    analyzedPatternsCount, totalNucleiCount: allNuclei.length, alternatives, updatedPatterns,
  };
}
