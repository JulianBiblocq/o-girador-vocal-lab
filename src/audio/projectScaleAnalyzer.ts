/**
 * projectScaleAnalyzer.ts
 * Orchestration globale de la tonalité lisible et de l'accordage vocal studio (`vocalTuningCents`)
 * sur l'ensemble d'un ToadaProject, avec ré-analyse MIDI non-destructive des phrases (< 250 L utiles).
 */
import type { ProjectScaleSuggestion, ToadaProject, VocalPatternItem } from '../types/toadaProject.types';
import { extractContinuousPitchCurve } from './pitchExtractor';
import { getTonicSemitone, buildAllowedPitchClasses, applyScaleToSteps, type ScaleType } from './scaleQuantizer';
import { shiftPitchCurveBySemitones } from './melodynePitchCorrector';
import { reanalyzeNotesOnAlignedSyllables } from './syllableGuidedPitchReanalyzer';
import {
  analyzeProjectACappellaKeyAndTuning,
  estimatePatternPhraseTuningCents,
  getKeySignatureInfo,
  type ACappellaKeyCandidate,
} from './aCappellaKeyAndTuningAnalyzer';
import { getEffectiveVocalBounds } from '../utils/ambitusStorage';
import { getPatternT1OffsetSec } from '../utils/anacrusisTimingHelper';
import { getBeatsPerMeasure } from '../utils/musicalMath';
import { sanitizePitchHz } from '../utils/pitchHzContract';
import {
  resolveEffectivePatternTuningCents,
  sanitizeVocalTuningCents,
} from '../utils/projectExtractionOptions';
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
  getKeySignatureInfo,
  shiftPitchCurveBySemitones,
};

export interface ProjectScaleAnalysisResult {
  tonic: string;
  rootPitchClass: number;
  scaleType: ScaleType;
  modeShortLabel: string;
  label: string;
  tonicSolfege: string;
  referencePitch: string;
  referencePitchSolfege: string;
  tuningOffset: number;
  vocalTuningCents: number;
  confidence: number;
  accidentalsCount: number;
  keySignatureBadge: string;
  alternatives: ACappellaKeyCandidate[];
  analyzedPatternsCount: number;
  totalVoicedFrames: number;
  updatedPatterns: VocalPatternItem[];
}

export type PhraseTuningUpdateMode = 'preserve' | 'shift_delta' | 'reset_zero' | 'recompute';

export interface ApplyDetectedScaleOptions {
  vocalTuningCents?: number;
  tuningDeltaCents?: number;
  phraseTuningMode?: PhraseTuningUpdateMode;
  scaleLockEnabled?: boolean;
  pendingScaleConfirmation?: boolean;
  pendingScaleSuggestion?: ProjectScaleSuggestion | null;
}

/**
 * Analyse conjointement la tonalité lisible et l'accordage vocal (en cents) sur tout le projet.
 */
export function analyzeFullProjectScale(
  patterns: VocalPatternItem[],
  lang: 'fr' | 'br' = 'fr',
  referencePitchHz?: number
): ProjectScaleAnalysisResult {
  const res = analyzeProjectACappellaKeyAndTuning(patterns, { lang, referencePitchHz });
  const solfegeArr = lang === 'br' ? SOLFEGE_NOTE_NAMES_BR : SOLFEGE_NOTE_NAMES;
  const octMatch = res.referencePitch.match(/(\d+)$/);
  const bestOctave = octMatch ? octMatch[1] : '3';
  const totalVoicedFrames = res.updatedPatterns.reduce(
    (acc, p) => acc + (p.rawPitchCurve?.filter((pt) => pt.voiced !== false && pt.midiFloat > 0).length ?? 0),
    0
  );

  return {
    tonic: res.root,
    rootPitchClass: res.rootPitchClass,
    scaleType: res.mode,
    modeShortLabel: res.label.split(' ').slice(1).join(' '),
    label: res.label,
    tonicSolfege: solfegeArr[res.rootPitchClass] ?? res.root,
    referencePitch: res.referencePitch,
    referencePitchSolfege: `${solfegeArr[res.rootPitchClass] ?? res.root}${bestOctave}`,
    tuningOffset: Math.round((-res.vocalTuningCents / 100) * 1000) / 1000,
    vocalTuningCents: res.vocalTuningCents,
    confidence: res.confidence,
    accidentalsCount: res.accidentalsCount,
    keySignatureBadge: res.keySignatureBadge,
    alternatives: res.alternatives,
    analyzedPatternsCount: res.analyzedPatternsCount,
    totalVoicedFrames,
    updatedPatterns: res.updatedPatterns,
  };
}

/**
 * Applique une tonalité et un accordage `vocalTuningCents` sur tout le projet en conservant `rawPitchCurve` brut à 0c.
 */
export function applyDetectedScaleToProject(
  project: ToadaProject,
  tonic: string,
  scaleType: ScaleType,
  referencePitch?: string,
  lang: 'fr' | 'br' = 'fr',
  options?: ApplyDetectedScaleOptions
): ToadaProject {
  const pc = getTonicSemitone(tonic);
  const cleanTonic = NOTE_NAMES[pc] || 'A';
  const shiftSt = Math.max(-6, Math.min(6, Math.round(project.transpositionSemitones ?? project.toadaMeta?.transpositionSemitones ?? 0)));
  const troupePc = (((pc + shiftSt) % 12) + 12) % 12;
  const troupeTonic = NOTE_NAMES[troupePc] || cleanTonic;
  const refPitch = referencePitch || `${cleanTonic}3`;
  const effLock = options?.scaleLockEnabled ?? (scaleType !== 'chromatic');
  const effScaleType: ScaleType = effLock ? scaleType : 'chromatic';
  const memorizedMode: ScaleType = scaleType === 'chromatic'
    ? ((project.sungScaleMode as ScaleType) && project.sungScaleMode !== 'chromatic' ? (project.sungScaleMode as ScaleType) : 'natural_minor')
    : scaleType;
  const sungLabel = formatProjectScaleLabel(cleanTonic, effScaleType, lang);
  const troupeLabel = formatProjectScaleLabel(troupeTonic, effScaleType, lang);
  const allowed = effScaleType === 'chromatic' ? null : buildAllowedPitchClasses(cleanTonic, effScaleType);
  const prevGlobalCents = sanitizeVocalTuningCents(project.vocalTuningCents);
  const phraseMode: PhraseTuningUpdateMode = options?.phraseTuningMode ?? 'preserve';
  const effTuningCents = phraseMode === 'reset_zero'
    ? 0
    : (typeof options?.tuningDeltaCents === 'number' && Number.isFinite(options.tuningDeltaCents)
      ? sanitizeVocalTuningCents(prevGlobalCents + options.tuningDeltaCents)
      : sanitizeVocalTuningCents(options?.vocalTuningCents ?? project.vocalTuningCents));
  const deltaCents = typeof options?.tuningDeltaCents === 'number' && Number.isFinite(options.tuningDeltaCents)
    ? Math.round(options.tuningDeltaCents)
    : (effTuningCents - prevGlobalCents);
  const beatsPerMeasure = getBeatsPerMeasure(project.timeSignature);
  const refPitchHz = sanitizePitchHz(project.referencePitchHz ?? project.toadaMeta?.referencePitchHz);

  const patterns = project.patterns.map((pat) => {
    const prevPatCents = resolveEffectivePatternTuningCents(project, pat);
    const hasFinitePhrase = typeof pat.phraseTuningCents === 'number' && Number.isFinite(pat.phraseTuningCents);
    let nextPhraseTuning: number | undefined;
    if (phraseMode === 'reset_zero') {
      nextPhraseTuning = hasFinitePhrase ? 0 : undefined;
    } else if (phraseMode === 'shift_delta') {
      nextPhraseTuning = hasFinitePhrase ? sanitizeVocalTuningCents(pat.phraseTuningCents! + deltaCents) : undefined;
    } else if (phraseMode === 'recompute') {
      nextPhraseTuning = estimatePatternPhraseTuningCents(pat, pc, effScaleType, effTuningCents, refPitchHz);
    } else {
      nextPhraseTuning = hasFinitePhrase ? sanitizeVocalTuningCents(pat.phraseTuningCents!) : undefined;
    }
    const effPatCents = nextPhraseTuning ?? effTuningCents;
    const patTuningChanged = effPatCents !== prevPatCents;
    const { phraseTuningCents: _dropPhraseTuning, ...patWithoutPhraseTuning } = pat;
    const phraseField = nextPhraseTuning !== undefined ? { phraseTuningCents: nextPhraseTuning } : {};

    const hasAnac = pat.hasAnacrusis !== false;
    const all = hasAnac ? [...(pat.anacrusisSteps || []), ...(pat.mainSteps || [])] : (pat.mainSteps || []);
    if (all.length === 0) {
      return {
        ...patWithoutPhraseTuning,
        ...phraseField,
        referencePitch: refPitch,
        ...(patTuningChanged ? { correctedAudioSamples: null } : {}),
      };
    }
    const bpm = pat.bpm ?? pat.baseBpm ?? project.bpm ?? 88;
    const resPerBeat = pat.pack?.metadata.beatResolutions?.[0] || 4;
    const beatDurationSec = 60 / Math.max(30, bpm);
    const measureDurationSec = beatsPerMeasure * beatDurationSec;
    const t1Off = getPatternT1OffsetSec(hasAnac, measureDurationSec, !pat.recordingResult?.pcm?.length ? pat.t1OffsetSec : undefined);
    const gridStartSec = hasAnac ? t1Off - measureDurationSec : t1Off;
    const pcm = pat.rawAudioSamples?.length ? pat.rawAudioSamples : null;
    const sr = pat.pack?.audio?.sampleRate || pat.recordingResult?.sampleRate || 44100;
    const vocalBounds = getEffectiveVocalBounds(pat.tessitura);
    let rawCurve = pat.rawPitchCurve?.length ? pat.rawPitchCurve : (pat.pitchCurve || []);
    if (rawCurve.length === 0 && pcm) {
      rawCurve = extractContinuousPitchCurve(pcm, { sampleRate: sr, totalDurationSec: pcm.length / sr, vocalBounds, referencePitchHz: refPitchHz });
    }
    const req = rawCurve.length > 0
      ? reanalyzeNotesOnAlignedSyllables({
          steps: all, pitchCurve: rawCurve, gridStartSec, stepDurationSec: beatDurationSec / resPerBeat, beatDurationSec,
          tonic: cleanTonic, scaleType: effScaleType, allowedPitchClasses: allowed, vocalBounds,
          referenceMidiNotes: pat.referenceMidiNotes, pcm, sampleRate: sr, t1Sec: t1Off,
          grooveOffsetSec: pat.grooveOffsetSec ?? 0, alphaRubato: pat.alphaRubato ?? 1, vocalTuningCents: effPatCents,
        })
      : applyScaleToSteps(all, cleanTonic, effScaleType);
    const tunedCurve = shiftPitchCurveBySemitones(rawCurve, effPatCents / 100);
    const anacLen = hasAnac ? (pat.anacrusisSteps?.length ?? 0) : 0;
    return {
      ...patWithoutPhraseTuning,
      ...phraseField,
      referencePitch: refPitch,
      rawPitchCurve: rawCurve,
      pitchCurve: tunedCurve,
      ...(patTuningChanged ? { correctedAudioSamples: null } : {}),
      anacrusisSteps: hasAnac ? req.slice(0, anacLen) : [],
      mainSteps: (hasAnac ? req.slice(anacLen) : req).map((s, idx) => ({ ...s, stepIndex: idx })),
    };
  });

  return {
    ...project,
    sungScaleRoot: cleanTonic,
    sungScaleMode: memorizedMode,
    scaleLockEnabled: effLock,
    vocalTuningCents: effTuningCents,
    ...(options?.pendingScaleConfirmation !== undefined ? { pendingScaleConfirmation: options.pendingScaleConfirmation } : {}),
    ...(options?.pendingScaleSuggestion !== undefined ? { pendingScaleSuggestion: options.pendingScaleSuggestion } : {}),
    transpositionSemitones: shiftSt,
    troupeScaleRoot: troupeTonic,
    toadaMeta: {
      ...(project.toadaMeta || {}),
      tonaliteDefaut: troupeLabel,
      tonaliteChanteeOrigine: sungLabel,
      transpositionSemitones: shiftSt,
      sungScaleRoot: cleanTonic,
      sungScaleMode: memorizedMode,
      troupeScaleRoot: troupeTonic,
    },
    patterns,
  };
}

/**
 * Exécute la détection conjointe a cappella (Tonalité lisible + Accordage en cents),
 * recale immédiatement les briques MIDI du projet et ouvre la bannière de confirmation.
 */
export function autoDetectAndApplyACappellaScaleToProject(project: ToadaProject, lang: 'fr' | 'br' = 'fr'): ToadaProject {
  const refHz = sanitizePitchHz(project.referencePitchHz ?? project.toadaMeta?.referencePitchHz);
  const res = analyzeProjectACappellaKeyAndTuning(project.patterns, { lang, referencePitchHz: refHz });
  if (res.analyzedPatternsCount === 0) return project;

  const suggestion: ProjectScaleSuggestion = {
    root: res.root,
    rootPitchClass: res.rootPitchClass,
    mode: res.mode,
    vocalTuningCents: res.vocalTuningCents,
    confidence: res.confidence,
    accidentalsCount: res.accidentalsCount,
    keySignatureBadge: res.keySignatureBadge,
    referencePitch: res.referencePitch,
    analyzedPatternsCount: res.analyzedPatternsCount,
    alternatives: res.alternatives.map((a) => ({
      root: a.root,
      rootPitchClass: a.rootPitchClass,
      mode: a.mode,
      vocalTuningCents: a.vocalTuningCents,
      confidence: a.confidence,
      accidentalsCount: a.accidentalsCount,
      keySignatureBadge: a.keySignatureBadge,
      label: a.label,
    })),
  };

  return applyDetectedScaleToProject(
    { ...project, patterns: res.updatedPatterns },
    res.root,
    res.mode,
    res.referencePitch,
    lang,
    {
      vocalTuningCents: res.vocalTuningCents,
      scaleLockEnabled: true,
      pendingScaleConfirmation: true,
      pendingScaleSuggestion: suggestion,
    }
  );
}
