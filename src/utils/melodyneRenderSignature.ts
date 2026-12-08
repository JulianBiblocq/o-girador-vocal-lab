/**
 * melodyneRenderSignature.ts
 * Calcul pur et déterministe de la signature de rendu audio Melodyne/TD-PSOLA par valeur acoustique
 * (évite toute boucle de recalcul lors des mises à jour de référence d'objet `activePattern`).
 */
import type { MelodyneRegion, VocalStepData } from '../types/vocalPack.types';
import type { VoiceTuningRenderMode } from '../types/toadaProject.types';
import { DEFAULT_VOICE_TUNING_RENDER_MODE, sanitizeVocalTuningCents } from './projectExtractionOptions';

export const EMPTY_MELODYNE_REGIONS: MelodyneRegion[] = [];

export interface MelodyneRenderSignatureParams {
  patternId?: string;
  rawPcmLength: number;
  sampleRate: number;
  vocalTuningCents?: number;
  voiceTuningRenderMode?: VoiceTuningRenderMode;
  transpositionSemitones?: number;
  referencePitchHz?: number;
  tGridStart?: number;
  gridDur?: number;
  totalDurationSec?: number;
  regions?: MelodyneRegion[];
  allSteps: VocalStepData[];
}

const isManualRegion = (r: MelodyneRegion): boolean =>
  !(typeof r.id === 'string' && r.id.startsWith('variaudio_brk_'));

export function serializeMelodyneRegions(regions?: MelodyneRegion[]): string {
  if (!regions || regions.length === 0) {
    return '';
  }
  const manual = regions.filter(isManualRegion);
  if (manual.length === 0) {
    return '';
  }
  return manual
    .map((r) => {
      const s = Math.round(r.startSec * 1000);
      const e = Math.round(r.endSec * 1000);
      const c = Math.round(r.pitchCenterPct ?? 0);
      const d = Math.round(r.driftCorrectionPct ?? 80);
      const f = Math.round(r.flattenPct ?? 0);
      const ov = r.targetMidiOverride ?? '';
      return `${s}:${e}:${c}:${d}:${f}:${ov}`;
    })
    .join(',');
}

/**
 * Détermine si un rendu audio TD-PSOLA est réellement requis.
 * En mode `'natural_synth_match'` (défaut), retourne `false` lorsque `Voix === 0 %`
 * (aucun `melodynePullPct > 0` ni région active) et `transpositionSemitones === 0`,
 * préservant la voix brute 100 % bit-exacte intacte.
 */
export function hasActiveMelodyneRenderWork(
  vocalTuningCents: number | undefined,
  regions: MelodyneRegion[],
  allSteps: VocalStepData[],
  voiceTuningRenderMode: VoiceTuningRenderMode = DEFAULT_VOICE_TUNING_RENDER_MODE,
  transpositionSemitones = 0
): boolean {
  const hasRegionActive = regions.some(
    (r) =>
      isManualRegion(r) &&
      ((r.pitchCenterPct ?? 0) > 0 ||
        (r.driftCorrectionPct ?? 0) > 0 ||
        (r.flattenPct ?? 0) > 0)
  );
  if (hasRegionActive) {
    return true;
  }
  const hasBrickPull = allSteps.some(
    (s) => s.active && !s.isTie && s.note !== '───' && (s.melodynePullPct ?? 0) > 0
  );
  if (hasBrickPull) {
    return true;
  }
  if (Math.round(transpositionSemitones) !== 0) {
    return true;
  }
  if (voiceTuningRenderMode === 'tune_voice_to_ref') {
    return Math.abs(sanitizeVocalTuningCents(vocalTuningCents)) >= 3;
  }
  return false;
}

export function buildMelodyneRenderSignature(params: MelodyneRenderSignatureParams): string {
  const patternId = params.patternId || 'default';
  const effTuningCents = sanitizeVocalTuningCents(params.vocalTuningCents);
  const renderMode = params.voiceTuningRenderMode ?? DEFAULT_VOICE_TUNING_RENDER_MODE;
  const transposition = Math.round(params.transpositionSemitones ?? 0);
  const refHz = Math.round((params.referencePitchHz ?? 440) * 10);
  const grid = [
    Math.round((params.tGridStart ?? 0) * 1000),
    Math.round((params.gridDur ?? 0) * 1000),
    Math.round((params.totalDurationSec ?? 0) * 1000),
  ].join(':');
  const regionsSig = serializeMelodyneRegions(params.regions);
  const stepsSig = params.allSteps
    .filter((s) => s.active && s.tripletSlot !== 'unused')
    .map((s) => {
      const isTie = s.isTie || s.note === '───' ? 1 : 0;
      const pull = Math.round(s.melodynePullPct ?? 0);
      const startRatio =
        s.melodyneStartRatio !== undefined ? Math.round(s.melodyneStartRatio * 1000) : '';
      const aStart = s.audioStartSec !== undefined ? Math.round(s.audioStartSec * 1000) : '';
      const aEnd = s.audioEndSec !== undefined ? Math.round(s.audioEndSec * 1000) : '';
      return `${s.stepIndex}:${s.midiNumber ?? ''}:${isTie}:${pull}:${startRatio}:${aStart}:${aEnd}`;
    })
    .join(',');

  return [
    patternId,
    params.rawPcmLength,
    params.sampleRate,
    effTuningCents,
    renderMode,
    transposition,
    refHz,
    grid,
    regionsSig,
    stepsSig,
  ].join('|');
}
