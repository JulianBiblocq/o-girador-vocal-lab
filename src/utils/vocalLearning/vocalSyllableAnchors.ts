/**
 * vocalSyllableAnchors.ts
 * Construction, rebasage et assainissement du contrat compact `vocalSyllableAnchors`
 * destiné au futur lecteur AudioWorklet à tempo élastique de Sequenciador (< 50 Ko, zéro binaire).
 */
import type { VocalStepData, VocalSyllableAnchor } from '../../types/vocalPack.types';
import { findLastTiedStepIndex, getStepTimeWindowSec } from '../../utils/tripletBeatHelper';

export function roundMsSec(sec: number): number {
  if (!Number.isFinite(sec)) return 0;
  return Math.round(Math.max(0, sec) * 1000) / 1000;
}

export function isVocalAttackStep(step?: VocalStepData | null): step is VocalStepData {
  return Boolean(step && step.active && !step.isTie && step.note !== '───' && step.tripletSlot !== 'unused');
}

export function clampConsonantHeadRatio(audioStartSec: number, pCenterSec: number, syllableDurationSec: number): number {
  const safeDur = Math.max(0.02, syllableDurationSec);
  const raw = Math.max(0, pCenterSec - audioStartSec) / safeDur;
  return Math.round(Math.max(0, Math.min(0.85, raw)) * 1000) / 1000;
}

function buildStepAnchor(
  steps: VocalStepData[],
  index: number,
  gridStartSec: number,
  beatDurationSec: number,
  isAnacrusis: boolean
): VocalSyllableAnchor | null {
  const st = steps[index];
  if (!isVocalAttackStep(st)) {
    return null;
  }
  const hasAudioMeta =
    st.physicalOnsetSec !== undefined ||
    st.pCenterSec !== undefined ||
    st.audioStartSec !== undefined ||
    st.audioEndSec !== undefined;
  if (!hasAudioMeta && beatDurationSec <= 0) {
    return null;
  }
  const endIdx = findLastTiedStepIndex(steps, index);
  const nomStart = getStepTimeWindowSec(steps, index, gridStartSec, beatDurationSec);
  const nomEnd = getStepTimeWindowSec(steps, endIdx, gridStartSec, beatDurationSec);

  const rawStart = st.physicalOnsetSec ?? st.audioStartSec ?? nomStart.startSec;
  const audioStartSec = roundMsSec(rawStart);
  const rawPCenter = Math.max(audioStartSec, st.pCenterSec ?? st.audioStartSec ?? audioStartSec);
  const pCenterSec = roundMsSec(rawPCenter);
  const syllableEndSec = Math.max(pCenterSec + 0.02, st.audioEndSec ?? nomEnd.endSec);
  const consonantHeadRatio = clampConsonantHeadRatio(audioStartSec, pCenterSec, syllableEndSec - audioStartSec);

  return {
    stepIndex: index,
    ...(isAnacrusis ? { isAnacrusis: true } : {}),
    audioStartSec,
    pCenterSec,
    consonantHeadRatio,
  };
}

/**
 * Extrait les ancres fines `vocalSyllableAnchors` d'un pattern vocal à partir de ses pas
 * (`anacrusisSteps` + `mainSteps`) et des instants `physicalOnsetSec`, `pCenterSec`, `audioEndSec`.
 */
export function extractVocalSyllableAnchorsFromSteps(params: {
  anacrusisSteps?: VocalStepData[];
  mainSteps?: VocalStepData[];
  hasAnacrusis?: boolean;
  bpm?: number;
  beatsPerMeasure?: number;
  t1OffsetSec?: number;
  beatResolutions?: number[];
}): VocalSyllableAnchor[] {
  const anac = params.anacrusisSteps || [];
  const main = params.mainSteps || [];
  const hasAnyAudioField = [...anac, ...main].some(
    (s) =>
      Boolean(
        s &&
          s.active &&
          !s.isTie &&
          (s.physicalOnsetSec !== undefined || s.pCenterSec !== undefined || s.audioStartSec !== undefined)
      )
  );
  if (!hasAnyAudioField) {
    return [];
  }

  const bpm = Math.max(30, Number(params.bpm) || 88);
  const beatsPerMeasure = Math.max(1, Number(params.beatsPerMeasure) || 4);
  const beatDurationSec = 60 / bpm;
  const measureDurationSec = beatsPerMeasure * beatDurationSec;
  const hasAnac = params.hasAnacrusis !== false && anac.length > 0;
  const t1Sec = params.t1OffsetSec ?? (hasAnac ? measureDurationSec : 0.15);
  const anacGridStart = hasAnac ? Math.max(0, t1Sec - measureDurationSec) : t1Sec;
  const anchors: VocalSyllableAnchor[] = [];

  for (let i = 0; i < anac.length; i++) {
    const a = buildStepAnchor(anac, i, anacGridStart, beatDurationSec, true);
    if (a) anchors.push(a);
  }
  for (let i = 0; i < main.length; i++) {
    const a = buildStepAnchor(main, i, t1Sec, beatDurationSec, false);
    if (a) anchors.push(a);
  }
  return anchors;
}

/**
 * Décale les ancres fines lors d'un recadrage de tampon audio (ex. `slicePatternPcm`).
 */
export function rebaseVocalSyllableAnchors(
  anchors: VocalSyllableAnchor[] | undefined,
  timeShiftSec: number
): VocalSyllableAnchor[] {
  if (!Array.isArray(anchors) || anchors.length === 0) return [];
  const shift = Number.isFinite(timeShiftSec) ? timeShiftSec : 0;
  return anchors.map((a) => {
    const audioStartSec = roundMsSec(a.audioStartSec + shift);
    const pCenterSec = roundMsSec(Math.max(audioStartSec, a.pCenterSec + shift));
    const consonantHeadRatio = Math.round(Math.max(0, Math.min(0.85, a.consonantHeadRatio || 0)) * 1000) / 1000;
    return {
      stepIndex: a.stepIndex,
      ...(a.isAnacrusis ? { isAnacrusis: true } : {}),
      audioStartSec,
      pCenterSec,
      consonantHeadRatio,
    };
  });
}

/**
 * Assainit un tableau d'ancres existant (arrondi ms, `audioStartSec <= pCenterSec`, ratio dans `[0..0.85]`).
 */
export function sanitizeVocalSyllableAnchors(anchors?: VocalSyllableAnchor[] | null): VocalSyllableAnchor[] {
  if (!Array.isArray(anchors) || anchors.length === 0) return [];
  return rebaseVocalSyllableAnchors(anchors, 0);
}

export interface VocalAttackTarget {
  steps: VocalStepData[];
  stepIndex: number;
  isAnacrusis: boolean;
  step: VocalStepData;
}

/**
 * Collecte dans l'ordre chronologique tous les pas d'attaque syllabiques actifs (anacrouse puis corps).
 */
export function collectVocalAttackTargets(params: {
  anacrusisSteps?: VocalStepData[];
  mainSteps?: VocalStepData[];
  hasAnacrusis?: boolean;
}): { hasAnac: boolean; anac: VocalStepData[]; main: VocalStepData[]; targets: VocalAttackTarget[] } {
  const hasAnac = params.hasAnacrusis !== false && (params.anacrusisSteps?.length ?? 0) > 0;
  const anac = hasAnac ? (params.anacrusisSteps || []) : [];
  const main = params.mainSteps || [];
  const targets: VocalAttackTarget[] = [];
  anac.forEach((step, stepIndex) => {
    if (isVocalAttackStep(step)) targets.push({ steps: anac, stepIndex, isAnacrusis: true, step });
  });
  main.forEach((step, stepIndex) => {
    if (isVocalAttackStep(step)) targets.push({ steps: main, stepIndex, isAnacrusis: false, step });
  });
  return { hasAnac, anac, main, targets };
}

/**
 * Vérifie que `vocalSyllableAnchors` correspond 1:1 aux attaques actives et respecte ses bornes géométriques.
 */
export function areVocalSyllableAnchorsSynchronized(
  anchors: VocalSyllableAnchor[] | undefined,
  targets: VocalAttackTarget[]
): boolean {
  if (!Array.isArray(anchors) || anchors.length !== targets.length) return false;
  return targets.every((tgt, k) => {
    const a = anchors[k];
    if (!a || a.stepIndex !== tgt.stepIndex || Boolean(a.isAnacrusis) !== tgt.isAnacrusis) return false;
    if (!Number.isFinite(a.audioStartSec) || !Number.isFinite(a.pCenterSec) || !Number.isFinite(a.consonantHeadRatio)) {
      return false;
    }
    return a.audioStartSec >= 0 && a.pCenterSec >= a.audioStartSec && a.consonantHeadRatio >= 0 && a.consonantHeadRatio <= 0.85;
  });
}
