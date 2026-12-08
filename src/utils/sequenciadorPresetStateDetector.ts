/**
 * sequenciadorPresetStateDetector.ts
 * Prédicat pur et déterministe identifiant une coquille Sequenciador vierge
 * (y compris un gabarit de Batuque à 83 BPM avec `measureAssignments` pré-cochés et `activeSteps` de silence)
 * afin d'empêcher tout écrasement du tempo réel de Cantador (< 90 lignes utiles).
 */

const SILENCE_STEP_TOKENS = new Set(['0', '𝄽', '']);
const SILENCE_TEXT_TOKENS = new Set(['0', '𝄽', '───', '']);
const VOCAL_MEDIA_MODES = new Set(['micro', 'recorded', 'audio']);

function isSignificantStep(step: unknown): boolean {
  if (!step || step === 0) {
    return false;
  }
  if (typeof step === 'string') {
    return !SILENCE_STEP_TOKENS.has(step.trim());
  }
  if (typeof step === 'number') {
    return Number.isFinite(step) && step !== 0;
  }
  if (typeof step === 'boolean') {
    return step;
  }
  if (typeof step === 'object') {
    const obj = step as Record<string, unknown>;
    if ('active' in obj) {
      return Boolean(obj.active);
    }
    return Boolean(obj.velocity || obj.note);
  }
  return false;
}

function hasAnySignificantToken(arr: unknown, allowDash = false): boolean {
  if (!Array.isArray(arr)) {
    return false;
  }
  for (const item of arr) {
    if (item === null || item === undefined) {
      continue;
    }
    const str = String(item).trim();
    if (allowDash ? !SILENCE_TEXT_TOKENS.has(str) : !SILENCE_STEP_TOKENS.has(str)) {
      return true;
    }
  }
  return false;
}

function hasTrackVocalOrActiveContent(track: Record<string, any>): boolean {
  if (!track || track.isBusFolder) {
    return false;
  }
  const patterns: any[] = Array.isArray(track.patterns) ? track.patterns : [];
  for (const pat of patterns) {
    if (!pat || typeof pat !== 'object') {
      continue;
    }
    const mode = typeof pat.vocalMode === 'string' ? pat.vocalMode.trim().toLowerCase() : '';
    if (
      Boolean(pat.hasVocalAudio) ||
      Boolean(pat.vocalAudioUrl) ||
      Boolean(pat.vocalClip) ||
      Boolean(pat.vocalAudioData) ||
      VOCAL_MEDIA_MODES.has(mode)
    ) {
      return true;
    }
    if (
      (Array.isArray(pat.activeSteps) && pat.activeSteps.some(isSignificantStep)) ||
      (Array.isArray(pat.preRollActiveSteps) && pat.preRollActiveSteps.some(isSignificantStep)) ||
      (Array.isArray(pat.tailActiveSteps) && pat.tailActiveSteps.some(isSignificantStep))
    ) {
      return true;
    }
    if (
      Array.isArray(pat.variations) &&
      pat.variations.some((v: any) => Array.isArray(v?.steps) && v.steps.some(isSignificantStep))
    ) {
      return true;
    }
    if (
      hasAnySignificantToken(pat.notes, true) ||
      hasAnySignificantToken(pat.lyrics, true) ||
      hasAnySignificantToken(pat.preRollNotes, true) ||
      hasAnySignificantToken(pat.preRollLyrics, true) ||
      hasAnySignificantToken(pat.tailNotes, true) ||
      hasAnySignificantToken(pat.tailLyrics, true)
    ) {
      return true;
    }
  }
  return false;
}

function hasActiveLegacyCircle(circles: unknown): boolean {
  if (!Array.isArray(circles)) {
    return false;
  }
  return circles.some((circle: any) => {
    if (!circle) {
      return false;
    }
    if (Array.isArray(circle)) {
      return circle.some(isSignificantStep);
    }
    return (
      (Array.isArray(circle.activeSteps) && circle.activeSteps.some(isSignificantStep)) ||
      (Array.isArray(circle.steps) && circle.steps.some(isSignificantStep)) ||
      (Array.isArray(circle.hits) && circle.hits.some(isSignificantStep)) ||
      hasAnySignificantToken(circle.notes, true)
    );
  });
}

function isMeasureBpmsUniformOrEmpty(measureBpms: unknown): boolean {
  if (!Array.isArray(measureBpms) || measureBpms.length === 0) {
    return true;
  }
  const valid = measureBpms.filter((v) => typeof v === 'number' && Number.isFinite(v) && v > 0);
  if (valid.length <= 1) {
    return true;
  }
  const first = Math.round(valid[0]);
  return valid.every((v) => Math.round(v) === first);
}

/**
 * Détermine si un document `/presets/{id}` Sequenciador est une coquille vide
 * (aucun `toadaPackId`, aucun coup actif, aucun média vocal, aucune section/signal/courbe BPM).
 */
export function isEmptySequenciadorPreset(
  rawDoc?: Record<string, any> | null,
  parsed?: Record<string, any> | null
): boolean {
  if (rawDoc?.toadaPackId || parsed?.metadata?.toadaPackId) {
    return false;
  }
  const hasStructuralArrays = Array.isArray(parsed?.tracks) || Array.isArray(parsed?.circles);
  if (!hasStructuralArrays) {
    const hasExplicitMasterMeta =
      parsed?.metadata?.officialBpm !== undefined ||
      rawDoc?.officialBpm !== undefined ||
      Boolean(parsed?.metadata?.troupeKey || rawDoc?.troupeKey) ||
      parsed?.metadata?.transpositionSemitones !== undefined ||
      rawDoc?.transpositionSemitones !== undefined;
    if (hasExplicitMasterMeta) {
      return false;
    }
  }
  if (Array.isArray(parsed?.tracks) && parsed.tracks.some(hasTrackVocalOrActiveContent)) {
    return false;
  }
  if (hasActiveLegacyCircle(parsed?.circles)) {
    return false;
  }
  if (Array.isArray(parsed?.songSections) && parsed.songSections.length > 0) {
    return false;
  }
  if (
    Array.isArray(parsed?.measureSignals) &&
    parsed.measureSignals.some((sig: unknown) => sig !== null && sig !== undefined && sig !== '')
  ) {
    return false;
  }
  return isMeasureBpmsUniformOrEmpty(parsed?.measureBpms);
}
