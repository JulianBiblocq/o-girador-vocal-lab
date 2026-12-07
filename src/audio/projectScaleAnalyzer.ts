/**
 * projectScaleAnalyzer.ts
 * Analyse globale de la gamme et de la tonique sur l'ensemble des phrases enregistrées d'une Toada,
 * avec pondération des notes de résolution de fin de phrase et requantification (< 120 lignes).
 */
import type { ToadaProject, VocalPatternItem } from '../types/toadaProject.types';
import type { PitchCurvePoint } from '../types/vocalPack.types';
import { extractContinuousPitchCurve } from './pitchExtractor';
import {
  SCALE_DEFINITIONS, buildAllowedPitchClasses, estimateGlobalTuningOffset,
  applyScaleToSteps, getTonicSemitone, type ScaleType,
} from './scaleQuantizer';
import { reanalyzeNotesOnAlignedSyllables } from './syllableGuidedPitchReanalyzer';
import { getEffectiveVocalBounds } from '../utils/ambitusStorage';
import { getPatternT1OffsetSec } from '../utils/anacrusisTimingHelper';
import { getBeatsPerMeasure } from '../utils/musicalMath';
import { sanitizePitchHz } from '../utils/pitchHzContract';
import { NOTE_NAMES } from '../utils/noteUtils';
import {
  SOLFEGE_NOTE_NAMES, SOLFEGE_NOTE_NAMES_BR,
  formatProjectScaleLabel, formatReferencePitchSolfege,
  parseStoredScaleString, resolveProjectActiveScale,
} from './projectScaleFormatter';

export {
  SOLFEGE_NOTE_NAMES, SOLFEGE_NOTE_NAMES_BR,
  formatProjectScaleLabel, formatReferencePitchSolfege,
  parseStoredScaleString, resolveProjectActiveScale,
};

export interface ProjectScaleAnalysisResult {
  tonic: string; rootPitchClass: number; scaleType: ScaleType;
  modeShortLabel: string; label: string; tonicSolfege: string;
  referencePitch: string; referencePitchSolfege: string; tuningOffset: number;
  analyzedPatternsCount: number; totalVoicedFrames: number; updatedPatterns: VocalPatternItem[];
}

export function analyzeFullProjectScale(patterns: VocalPatternItem[], lang: 'fr' | 'br' = 'fr', referencePitchHz?: number): ProjectScaleAnalysisResult {
  const allPoints: PitchCurvePoint[] = [], phraseCurves: PitchCurvePoint[][] = [];
  let analyzedPatternsCount = 0;

  const updatedPatterns = patterns.map((pat) => {
    let curve = pat.rawPitchCurve?.length ? pat.rawPitchCurve : (pat.pitchCurve?.length ? pat.pitchCurve : []);
    if (curve.length === 0) {
      const varRec = pat.variants?.[pat.activeVariantKey]?.recordingResult;
      const pcm = pat.rawAudioSamples?.length ? pat.rawAudioSamples : (pat.recordingResult?.pcm?.length ? pat.recordingResult.pcm : varRec?.pcm);
      const sr = pat.recordingResult?.sampleRate || varRec?.sampleRate || 44100;
      if (pcm && pcm.length > 0) {
        const dur = pcm.length / sr;
        curve = extractContinuousPitchCurve(pcm, {
          sampleRate: sr, totalDurationSec: dur, trimStartSec: pat.trimStartSec || 0,
          trimEndSec: pat.trimEndSec > 0 ? pat.trimEndSec : dur, tessitura: pat.tessitura,
          vocalBounds: getEffectiveVocalBounds(pat.tessitura), referencePitchHz,
        });
      }
    }
    const valid = curve.filter((p) => p.midiFloat >= 36 && p.midiFloat <= 96);
    if (valid.length >= 3) {
      analyzedPatternsCount++; allPoints.push(...valid); phraseCurves.push(valid);
      if (!pat.rawPitchCurve?.length) return { ...pat, rawPitchCurve: curve, pitchCurve: curve };
    }
    return pat;
  });

  const tuningOffset = estimateGlobalTuningOffset(allPoints);
  const plateauHist = new Float32Array(12), cadenceHist = new Float32Array(12);
  for (const curve of phraseCurves) {
    const norm = 20 / Math.max(6, curve.length), tailStartIdx = Math.max(0, Math.floor(curve.length * 0.72));
    for (let i = 0; i < curve.length; i++) {
      const m = curve[i].midiFloat - tuningOffset, prevM = i > 0 ? curve[i - 1].midiFloat - tuningOffset : m;
      if (Math.abs(m - prevM) < 0.38) {
        const pc = ((Math.round(m) % 12) + 12) % 12, w = (curve[i].confidence ?? 0.9) * norm;
        plateauHist[pc] += w;
        if (i >= tailStartIdx) cadenceHist[pc] += w * (i >= curve.length - 4 ? 2.6 : 1.4);
      }
    }
  }

  const candidateModes: ScaleType[] = ['natural_minor', 'major', 'mixolydian', 'dorian'];
  let bestRoot = 9, bestMode: ScaleType = 'natural_minor', bestScore = -Infinity;
  if (allPoints.length >= 3) {
    for (let r = 0; r < 12; r++) {
      for (const mode of candidateModes) {
        const ivSet = new Set(SCALE_DEFINITIONS[mode].intervals.map((iv) => (r + iv) % 12));
        let score = 0;
        for (let pc = 0; pc < 12; pc++) {
          const rel = (pc - r + 12) % 12;
          score += ivSet.has(pc) ? plateauHist[pc] * (rel === 0 ? 1.45 : rel === 7 ? 1.18 : 1.0) : -plateauHist[pc] * 0.65;
        }
        score += cadenceHist[r] * 2.8 + cadenceHist[(r + 7) % 12] * 0.75;
        if (score > bestScore) { bestScore = score; bestRoot = r; bestMode = mode; }
      }
    }
  }

  const tonic = NOTE_NAMES[bestRoot];
  const tonicMidis = allPoints.map((p) => Math.round(p.midiFloat - tuningOffset)).filter((m) => ((m % 12) + 12) % 12 === bestRoot);
  const pool = (tonicMidis.length > 0 ? tonicMidis : allPoints.map((p) => Math.round(p.midiFloat - tuningOffset))).sort((a, b) => a - b);
  const bestOctave = Math.max(2, Math.min(5, Math.floor((pool.length > 0 ? pool[Math.floor(pool.length / 2)] : 57) / 12) - 1));
  const referencePitch = `${tonic}${bestOctave}`, label = formatProjectScaleLabel(tonic, bestMode, lang);
  const solfegeArr = lang === 'br' ? SOLFEGE_NOTE_NAMES_BR : SOLFEGE_NOTE_NAMES;
  return {
    tonic, rootPitchClass: bestRoot, scaleType: bestMode, modeShortLabel: label.split(' ').slice(1).join(' '), label,
    tonicSolfege: solfegeArr[bestRoot], referencePitch, referencePitchSolfege: `${solfegeArr[bestRoot]}${bestOctave}`,
    tuningOffset, analyzedPatternsCount, totalVoicedFrames: allPoints.length, updatedPatterns,
  };
}

export function applyDetectedScaleToProject(project: ToadaProject, tonic: string, scaleType: ScaleType, referencePitch?: string, lang: 'fr' | 'br' = 'fr'): ToadaProject {
  const pc = getTonicSemitone(tonic), cleanTonic = NOTE_NAMES[pc] || 'A';
  const shiftSt = Math.max(-6, Math.min(6, Math.round(project.transpositionSemitones ?? project.toadaMeta?.transpositionSemitones ?? 0)));
  const troupePc = (((pc + shiftSt) % 12) + 12) % 12, troupeTonic = NOTE_NAMES[troupePc] || cleanTonic;
  const refPitch = referencePitch || `${cleanTonic}3`;
  const sungLabel = formatProjectScaleLabel(cleanTonic, scaleType, lang);
  const troupeLabel = formatProjectScaleLabel(troupeTonic, scaleType, lang);
  const allowed = scaleType === 'chromatic' ? null : buildAllowedPitchClasses(cleanTonic, scaleType);
  const beatsPerMeasure = getBeatsPerMeasure(project.timeSignature);
  const refPitchHz = sanitizePitchHz(project.referencePitchHz ?? project.toadaMeta?.referencePitchHz);
  const patterns = project.patterns.map((pat) => {
    const hasAnac = pat.hasAnacrusis !== false, all = hasAnac ? [...(pat.anacrusisSteps || []), ...(pat.mainSteps || [])] : (pat.mainSteps || []);
    if (all.length === 0) return { ...pat, referencePitch: refPitch };
    const bpm = pat.bpm ?? pat.baseBpm ?? project.bpm ?? 88;
    const resPerBeat = pat.pack?.metadata.beatResolutions?.[0] || 4;
    const beatDurationSec = 60 / Math.max(30, bpm);
    const measureDurationSec = beatsPerMeasure * beatDurationSec;
    const t1Off = getPatternT1OffsetSec(hasAnac, measureDurationSec, !pat.recordingResult?.pcm?.length ? pat.t1OffsetSec : undefined);
    const gridStartSec = hasAnac ? t1Off - measureDurationSec : t1Off;
    const pcm = pat.rawAudioSamples?.length ? pat.rawAudioSamples : null;
    const sr = pat.pack?.audio?.sampleRate || pat.recordingResult?.sampleRate || 44100;
    const vocalBounds = getEffectiveVocalBounds(pat.tessitura);
    let curve = pat.rawPitchCurve?.length ? pat.rawPitchCurve : (pat.pitchCurve || []);
    if (curve.length === 0 && pcm) {
      curve = extractContinuousPitchCurve(pcm, { sampleRate: sr, totalDurationSec: pcm.length / sr, vocalBounds, referencePitchHz: refPitchHz });
    }
    const req = curve.length > 0
      ? reanalyzeNotesOnAlignedSyllables({
          steps: all, pitchCurve: curve, gridStartSec, stepDurationSec: beatDurationSec / resPerBeat, beatDurationSec,
          tonic: cleanTonic, scaleType, allowedPitchClasses: allowed, vocalBounds,
          referenceMidiNotes: pat.referenceMidiNotes, pcm, sampleRate: sr, t1Sec: t1Off,
          grooveOffsetSec: pat.grooveOffsetSec ?? 0, alphaRubato: pat.alphaRubato ?? 1,
        })
      : applyScaleToSteps(all, cleanTonic, scaleType);
    const anacLen = hasAnac ? (pat.anacrusisSteps?.length ?? 0) : 0;
    return { ...pat, referencePitch: refPitch, anacrusisSteps: hasAnac ? req.slice(0, anacLen) : [], mainSteps: (hasAnac ? req.slice(anacLen) : req).map((s, idx) => ({ ...s, stepIndex: idx })) };
  });
  return {
    ...project,
    sungScaleRoot: cleanTonic,
    sungScaleMode: scaleType,
    transpositionSemitones: shiftSt,
    troupeScaleRoot: troupeTonic,
    toadaMeta: {
      ...(project.toadaMeta || {}),
      tonaliteDefaut: troupeLabel,
      tonaliteChanteeOrigine: sungLabel,
      transpositionSemitones: shiftSt,
      sungScaleRoot: cleanTonic,
      sungScaleMode: scaleType,
      troupeScaleRoot: troupeTonic,
    },
    patterns,
  };
}
