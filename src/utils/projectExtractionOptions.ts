/**
 * projectExtractionOptions.ts
 * Résolution canonique et centralisée des options d'extraction DSP v3.0
 * (bornes d'ambitus effectives, diapason `referencePitchHz`, gamme active et empreinte de cache F0).
 */
import type { ToadaProject, VocalPatternItem, VoiceTuningRenderMode } from '../types/toadaProject.types';
import type { PuxadorVocalProfile } from '../types/puxadorVocalProfile.types';
import { getEffectiveVocalBounds, type EffectiveVocalBounds } from './ambitusStorage';
import { sanitizePitchHz } from './pitchHzContract';
import { midiToFrequency } from './noteUtils';
import { buildAllowedPitchClasses, type ScaleType } from '../audio/scaleQuantizer';
import { resolveProjectDualScale } from './scaleTranspositionHelper';
import { buildPuxadorProfileFingerprint } from '../audio/puxadorProfileDspAdapter';

export const DEFAULT_VOICE_TUNING_RENDER_MODE: VoiceTuningRenderMode = 'natural_synth_match';

export interface ProjectExtractionOptions {
  vocalBounds: EffectiveVocalBounds;
  referencePitchHz: number;
  tonic: string;
  scaleType: ScaleType;
  allowedPitchClasses: number[] | null;
  vocalTuningCents: number;
  scaleLockEnabled: boolean;
}

/**
 * Borne et arrondit le décalage d'accordage vocal studio en cents dans `[-100, +100]`.
 */
export function sanitizeVocalTuningCents(cents?: number | null): number {
  if (typeof cents !== 'number' || !Number.isFinite(cents)) return 0;
  return Math.max(-100, Math.min(100, Math.round(cents)));
}

/**
 * Résout l'accordage vocal continu unique (en cents) du chant :
 * utilise exclusivement `project.vocalTuningCents` (zéro saut audio inter-phrases `phraseTuningCents`).
 */
export function resolveEffectivePatternTuningCents(
  project?: Partial<ToadaProject> | null,
  _pattern?: Partial<VocalPatternItem> | null
): number {
  return sanitizeVocalTuningCents(project?.vocalTuningCents);
}

/**
 * Résout le mode de rendu d'accordage vocal (`'natural_synth_match'` par défaut :
 * voix brute 100 % bit-exacte intacte et synthé témoin / accords accordés au chant).
 */
export function resolveVoiceTuningRenderMode(
  project?: Partial<ToadaProject> | null
): VoiceTuningRenderMode {
  return project?.voiceTuningRenderMode === 'tune_voice_to_ref'
    ? 'tune_voice_to_ref'
    : DEFAULT_VOICE_TUNING_RENDER_MODE;
}

/**
 * Retourne le décalage (en cents) appliqué aux fréquences synthétisées (piano témoin et accords) :
 * `-vocalTuningCents` en mode `'natural_synth_match'`, ou `0` en mode `'tune_voice_to_ref'`.
 */
export function resolveSynthDetuneCents(
  vocalTuningCents?: number | null,
  renderMode: VoiceTuningRenderMode = DEFAULT_VOICE_TUNING_RENDER_MODE
): number {
  if (renderMode === 'tune_voice_to_ref') {
    return 0;
  }
  return -sanitizeVocalTuningCents(vocalTuningCents);
}

/**
 * Calcule la fréquence synthétisée (Hz) d'une note MIDI accordée sur le diapason naturel du chant :
 * `f_synth = f_ref * 2^(-vocalTuningCents / 1200)`, sans jamais modifier `project.referencePitchHz`.
 */
export function computeMatchedSynthNoteFrequencyHz(
  midi: number,
  referencePitchHz?: unknown,
  vocalTuningCents?: number | null,
  renderMode: VoiceTuningRenderMode = DEFAULT_VOICE_TUNING_RENDER_MODE
): number {
  const baseHz = midiToFrequency(midi, referencePitchHz);
  const detuneCents = resolveSynthDetuneCents(vocalTuningCents, renderMode);
  if (detuneCents === 0) {
    return baseHz;
  }
  return baseHz * Math.pow(2, detuneCents / 1200);
}

/**
 * Résout les paramètres acoustiques et harmoniques partagés pour un projet et un bloc donnés.
 * Ne verrouille la gamme diatonique que si le projet possède une tonalité stockée non chromatique
 * ou une grille personnalisée de classes de hauteur (`customPitchClasses`), et respecte `scaleLockEnabled === false`.
 */
export function resolveProjectExtractionOptions(
  project?: Partial<ToadaProject> | null,
  pattern?: Partial<VocalPatternItem> | null
): ProjectExtractionOptions {
  const referencePitchHz = sanitizePitchHz(
    project?.referencePitchHz ?? project?.toadaMeta?.referencePitchHz
  );
  const vocalBounds = getEffectiveVocalBounds(pattern?.tessitura, referencePitchHz);
  const vocalTuningCents = resolveEffectivePatternTuningCents(project, pattern);
  const scaleLockEnabled = project?.scaleLockEnabled !== false;
  const customPitchClasses = project?.customPitchClasses ?? null;
  const hasCustomSet = Boolean(
    customPitchClasses && customPitchClasses.length > 0 && customPitchClasses.length < 12
  );
  const hasStoredScale = Boolean(
    project?.sungScaleRoot ||
      project?.toadaMeta?.tonaliteDefaut ||
      project?.toadaMeta?.tonaliteChanteeOrigine
  );

  let tonic = (pattern?.referencePitch || 'C4').replace(/\d+$/, '') || 'C';
  let scaleType: ScaleType = 'chromatic';
  let allowedPitchClasses: number[] | null = null;

  if (project && (hasStoredScale || hasCustomSet)) {
    const dual = resolveProjectDualScale(project as ToadaProject, 'fr');
    if (hasStoredScale && scaleLockEnabled && dual.sungScaleMode !== 'chromatic') {
      tonic = dual.sungScaleRoot;
      scaleType = dual.sungScaleMode;
    } else if (hasStoredScale) {
      tonic = dual.sungScaleRoot;
    }
    if (scaleLockEnabled && (scaleType !== 'chromatic' || hasCustomSet)) {
      allowedPitchClasses = Array.from(
        buildAllowedPitchClasses(tonic, scaleType, customPitchClasses)
      );
    }
  }

  return {
    vocalBounds,
    referencePitchHz,
    tonic,
    scaleType,
    allowedPitchClasses,
    vocalTuningCents,
    scaleLockEnabled: scaleLockEnabled && scaleType !== 'chromatic',
  };
}

/**
 * Construit une empreinte légère en O(1) permettant d'éviter la ré-extraction SWIPE'/pYIN
 * lorsque ni l'audio source, ni les bornes/trim/T1, ni le diapason ou l'ambitus n'ont changé.
 */
export function buildPatternAnalysisFingerprint(params: {
  pcmLength: number;
  t1OffsetSec?: number;
  trimStartSec?: number;
  trimEndSec?: number;
  vocalBounds?: Partial<EffectiveVocalBounds>;
  referencePitchHz?: number;
  puxadorProfile?: PuxadorVocalProfile | null;
}): string {
  const t1 = Math.round((params.t1OffsetSec ?? 0) * 1000);
  const ts = Math.round((params.trimStartSec ?? 0) * 1000);
  const te = Math.round((params.trimEndSec ?? 0) * 1000);
  const minM = params.vocalBounds?.minMidi ?? 36;
  const maxM = params.vocalBounds?.maxMidi ?? 84;
  const hz = Math.round((params.referencePitchHz ?? 440) * 10);
  const profSig = params.puxadorProfile ? `:${buildPuxadorProfileFingerprint(params.puxadorProfile)}` : '';
  return `${params.pcmLength}:${t1}:${ts}:${te}:${minM}-${maxM}:${hz}${profSig}`;
}
