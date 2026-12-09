/**
 * vocalSyllableAnchorsBackfill.ts
 * Recalcul automatique, pur et idempotent des ancres fines `vocalSyllableAnchors`
 * sur les motifs vocaux enregistrés avant le Lot 10 (avec audio local et pas actifs) (< 155 L utiles).
 */
import { DEFAULT_TOADA_BPM, type ToadaProject, type VocalPatternItem } from '../types/toadaProject.types';
import type { VocalStepData, VocalSyllableAnchor } from '../types/vocalPack.types';
import { getBeatsPerMeasure } from './musicalMath';
import { resolvePatternPlaybackBuffer } from './patternAudioGeometry';
import { getStepTimeWindowSec } from './tripletBeatHelper';
import {
  areVocalSyllableAnchorsSynchronized,
  clampConsonantHeadRatio,
  collectVocalAttackTargets,
  extractVocalSyllableAnchorsFromSteps,
  roundMsSec,
  type VocalAttackTarget,
} from './vocalLearning/vocalSyllableAnchors';
import {
  classifySyllablePhoneticOnset,
  computePhoneticPCenterProfile,
  locatePhoneticPCenterWindow,
  type PhoneticPCenterProfile,
} from '../audio/pCenterPhoneticDetector';

export interface AnchorsBackfillResult {
  project: ToadaProject;
  backfilledCount: number;
}

function hasValidStepAudioMeta(step: VocalStepData): boolean {
  const isFin = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
  return isFin(step.physicalOnsetSec) || isFin(step.pCenterSec) || isFin(step.audioStartSec);
}

function hasLocalAudioCandidate(pattern: VocalPatternItem): boolean {
  return Boolean(
    pattern.correctedAudioSamples?.length ||
    pattern.rawAudioSamples?.length ||
    pattern.recordingResult?.pcm?.length ||
    Object.values(pattern.variants || {}).some((v) => Boolean(v?.recordingResult?.pcm?.length))
  );
}

function locateStepAnchor(
  tgt: VocalAttackTarget,
  ctx: { gridStart: number; beatDur: number; bufDur: number; profile: PhoneticPCenterProfile; prevFloorSec: number }
): VocalSyllableAnchor {
  const nom = getStepTimeWindowSec(tgt.steps, tgt.stepIndex, ctx.gridStart, ctx.beatDur, true);
  const nomStart = Math.max(0, Math.min(ctx.bufDur, nom.startSec));
  const nomEnd = Math.max(nomStart + 0.02, Math.min(ctx.bufDur, nom.endSec));
  let audioStartSec: number;
  let pCenterSec: number;
  let sylEndSec: number;

  if (hasValidStepAudioMeta(tgt.step)) {
    audioStartSec = roundMsSec(tgt.step.physicalOnsetSec ?? tgt.step.audioStartSec ?? nomStart);
    pCenterSec = roundMsSec(Math.max(audioStartSec, tgt.step.pCenterSec ?? tgt.step.audioStartSec ?? audioStartSec));
    sylEndSec = Math.max(pCenterSec + 0.02, tgt.step.audioEndSec ?? nomEnd);
  } else {
    const sylText = tgt.step.syllable ?? (tgt.step as { lyric?: string }).lyric ?? '';
    const phonetic = classifySyllablePhoneticOnset(sylText);
    const searchStartSec = Math.max(ctx.prevFloorSec, nomStart - 0.045);
    const upperBound = Math.min(nomEnd - 0.01, nomStart + Math.max(0.085, phonetic.maxConsonantWindowSec + 0.02));
    const searchEndSec = Math.min(ctx.bufDur, Math.max(searchStartSec + 0.02, Math.max(nomStart + 0.06, upperBound)));
    const loc = locatePhoneticPCenterWindow({
      profile: ctx.profile,
      searchStartSec,
      searchEndSec,
      expectedSec: nomStart,
      syllableText: sylText,
      previousVowelEndSec: ctx.prevFloorSec,
      mode: 'strongest',
    });
    pCenterSec = roundMsSec(Math.max(ctx.prevFloorSec, loc.found ? loc.pCenterSec : nomStart));
    audioStartSec = loc.found ? roundMsSec(Math.max(ctx.prevFloorSec, Math.min(pCenterSec, loc.physicalOnsetSec))) : pCenterSec;
    sylEndSec = Math.max(pCenterSec + 0.02, nomEnd);
  }

  return {
    stepIndex: tgt.stepIndex,
    ...(tgt.isAnacrusis ? { isAnacrusis: true } : {}),
    audioStartSec,
    pCenterSec,
    consonantHeadRatio: clampConsonantHeadRatio(audioStartSec, pCenterSec, sylEndSec - audioStartSec),
  };
}

/**
 * Vérifie rapidement (sans calcul DSP) si au moins un motif du projet nécessite un recalcul d'ancres P-Center.
 */
export function hasPendingVocalSyllableAnchorsBackfill(project: ToadaProject): boolean {
  return (project.patterns || []).some((pat) => {
    if (!hasLocalAudioCandidate(pat)) return false;
    const { targets } = collectVocalAttackTargets(pat);
    return targets.length > 0 && !areVocalSyllableAnchorsSynchronized(pat.vocalSyllableAnchors, targets);
  });
}

/**
 * Reconstruit les ancres P-Center manquantes ou désynchronisées d'un motif disposant d'audio local.
 * Retourne `null` si le motif est déjà à jour, sans pas actif ou sans tampon audio local.
 */
export function backfillPatternVocalSyllableAnchors(
  pattern: VocalPatternItem,
  projectBpm: number,
  beatsPerMeasure = 4
): VocalSyllableAnchor[] | null {
  const { hasAnac, anac, main, targets } = collectVocalAttackTargets(pattern);
  if (targets.length === 0 || areVocalSyllableAnchorsSynchronized(pattern.vocalSyllableAnchors, targets)) return null;

  const resolved = resolvePatternPlaybackBuffer(pattern, projectBpm, { beatsPerMeasure });
  if (!resolved || resolved.pcm.length === 0 || resolved.sampleRate <= 0) return null;

  if (targets.every((t) => hasValidStepAudioMeta(t.step))) {
    const direct = extractVocalSyllableAnchorsFromSteps({
      anacrusisSteps: anac,
      mainSteps: main,
      hasAnacrusis: hasAnac,
      bpm: resolved.recordedBpm,
      beatsPerMeasure,
      t1OffsetSec: resolved.t1OffsetSec,
      beatResolutions: pattern.pack?.metadata?.beatResolutions,
    });
    return direct.length === targets.length ? direct : null;
  }

  const beatDur = 60 / Math.max(30, resolved.recordedBpm);
  const anacGridStart = hasAnac ? resolved.t1OffsetSec - (anac.length / 4) * beatDur : resolved.t1OffsetSec;
  const pitchCurve = pattern.rawPitchCurve?.length ? pattern.rawPitchCurve : pattern.pitchCurve;
  const profile = computePhoneticPCenterProfile(resolved.pcm, resolved.sampleRate, { pitchCurve });
  const anchors: VocalSyllableAnchor[] = [];
  let prevFloorSec = 0;

  for (const tgt of targets) {
    const anchor = locateStepAnchor(tgt, {
      gridStart: tgt.isAnacrusis ? anacGridStart : resolved.t1OffsetSec,
      beatDur,
      bufDur: resolved.bufferDurationSec,
      profile,
      prevFloorSec,
    });
    prevFloorSec = Math.max(prevFloorSec, anchor.pCenterSec + 0.025);
    anchors.push(anchor);
  }
  return anchors;
}

/**
 * Complète les ancres P-Center manquantes sur tous les motifs éligibles du projet.
 * Retourne la même référence `project` lorsque `backfilledCount === 0` (zéro re-render React superflu).
 */
export function ensureProjectVocalSyllableAnchors(project: ToadaProject): AnchorsBackfillResult {
  const patterns = project.patterns || [];
  if (patterns.length === 0) return { project, backfilledCount: 0 };
  const projectBpm = Number(project.bpm || project.toadaMeta?.bpmDefaut || DEFAULT_TOADA_BPM);
  const beatsPerMeasure = getBeatsPerMeasure(project.timeSignature);
  let backfilledCount = 0;
  let nextPatterns: VocalPatternItem[] | null = null;

  for (let i = 0; i < patterns.length; i++) {
    const pat = patterns[i];
    const nextAnchors = backfillPatternVocalSyllableAnchors(pat, projectBpm, beatsPerMeasure);
    if (!nextAnchors || nextAnchors.length === 0) continue;
    if (!nextPatterns) nextPatterns = patterns.slice();
    const nextPack = pat.pack
      ? { ...pat.pack, grid: { ...pat.pack.grid, vocalSyllableAnchors: nextAnchors } }
      : pat.pack;
    nextPatterns[i] = { ...pat, vocalSyllableAnchors: nextAnchors, ...(nextPack ? { pack: nextPack } : {}) };
    backfilledCount++;
  }

  return nextPatterns && backfilledCount > 0
    ? { project: { ...project, patterns: nextPatterns }, backfilledCount }
    : { project, backfilledCount: 0 };
}
