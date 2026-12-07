/**
 * vocalEventGridProjector.ts
 * Projection des événements continus `VocalAcousticEvent[]` sur la grille rythmique
 * en mode libre (sans ancres) et résolution d'événements en mode ancré / ré-quantification.
 */
import type { PitchCurvePoint, VocalStepData } from '../types/vocalPack.types';
import { midiToNoteName } from '../utils/noteUtils';
import { snapMidiToScale, type ScaleType } from './scaleQuantizer';
import type { VocalAcousticEvent } from './vocalEventTypes';

export interface GridStepSlot {
  stepIndex: number;
  startSec: number;
  endSec: number;
  durationSec: number;
}

/**
 * Déduit le mapping affine `audioSec -> gridSec` si `pitchCurve` a subi une projection rubato
 * (`projectPitchCurveToMetricGrid`), sinon retourne l'identité.
 */
export function inferAudioToGridMapper(pitchCurve: PitchCurvePoint[]): (audioSec: number) => number {
  const pairs: Array<{ a: number; g: number }> = [];
  for (let i = 0; i < pitchCurve.length; i++) {
    const pt = pitchCurve[i];
    if (typeof pt.audioTimeSec === 'number' && Number.isFinite(pt.audioTimeSec)) {
      pairs.push({ a: pt.audioTimeSec, g: pt.timeSec });
    }
  }
  if (pairs.length < 2) {
    return (t: number) => t;
  }

  const first = pairs[0];
  const last = pairs[pairs.length - 1];
  const da = last.a - first.a;
  if (Math.abs(da) < 1e-4) {
    return (t: number) => t + (first.g - first.a);
  }
  const slope = (last.g - first.g) / da;
  const intercept = first.g - slope * first.a;
  if (Math.abs(slope - 1) < 0.002 && Math.abs(intercept) < 0.002) {
    return (t: number) => t;
  }
  return (t: number) => slope * t + intercept;
}

/**
 * Construit la topologie des pas de grille (anacrouse `m = -1`, mesures `0..measuresCount-1`, sortie `m = measuresCount`).
 */
export function buildQuantizerGridSlots(params: {
  t1OffsetSec: number;
  beatDurationSec: number;
  measureDurationSec: number;
  beatsPerMeasure: number;
  measuresCount: number;
  beatResolutions: number[];
  hasAnacrusis: boolean;
}): GridStepSlot[] {
  const {
    t1OffsetSec,
    beatDurationSec,
    measureDurationSec,
    beatsPerMeasure,
    measuresCount,
    beatResolutions,
    hasAnacrusis,
  } = params;
  const startM = hasAnacrusis ? -1 : 0;
  const slots: GridStepSlot[] = [];
  let idx = 0;

  for (let m = startM; m <= measuresCount; m++) {
    const mBaseSec = m === -1 ? t1OffsetSec - measureDurationSec : t1OffsetSec + m * measureDurationSec;
    const beatsInThisM = m === measuresCount ? 1 : beatsPerMeasure;
    for (let b = 0; b < beatsInThisM; b++) {
      const beatStart = mBaseSec + b * beatDurationSec;
      const resolution = beatResolutions[b] || 4;
      const stepDuration = beatDurationSec / resolution;
      for (let s = 0; s < resolution; s++) {
        const startSec = beatStart + s * stepDuration;
        slots.push({
          stepIndex: idx++,
          startSec,
          endSec: startSec + stepDuration,
          durationSec: stepDuration,
        });
      }
    }
  }
  return slots;
}

/**
 * Trouve l'événement vocalique le mieux recouvert par la fenêtre `[startSec, endSec]` (en temps grille).
 */
export function findBestEventForWindow(
  events: VocalAcousticEvent[],
  audioToGrid: (audioSec: number) => number,
  startSec: number,
  endSec: number
): VocalAcousticEvent | null {
  let best: VocalAcousticEvent | null = null;
  let bestScore = 0;
  for (const ev of events) {
    const gStart = audioToGrid(ev.pCenterSec);
    const gEnd = Math.max(gStart + 0.015, audioToGrid(ev.vowelEndSec));
    const overlap = Math.max(0, Math.min(endSec, gEnd) - Math.max(startSec, gStart));
    const centerDist = Math.abs(gStart - startSec);
    const score = overlap > 0 ? overlap + (centerDist < 0.045 ? 0.02 : 0) : 0;
    if (score > bestScore) {
      bestScore = score;
      best = ev;
    }
  }
  return best;
}

/**
 * Associe les attaques vocaliques et mélismes détectés dans un temps aux subdivisions cibles.
 */
export function mapBeatEventsToSubdivs(
  subdivs: number[],
  attackEvents: VocalAcousticEvent[],
  melismaEvents: VocalAcousticEvent[],
  audioToGrid: (audioSec: number) => number,
  beatStartTime: number,
  stepDuration: number,
  resolution: number,
  grooveLagSec: number
): { subToAttack: Map<number, VocalAcousticEvent>; subToMelisma: Map<number, VocalAcousticEvent> } {
  const subToAttack = new Map<number, VocalAcousticEvent>();
  const subdivTargets = new Set<number>(subdivs);

  subdivs.forEach((subIdx, k) => {
    if (attackEvents.length === subdivs.length && attackEvents[k]) {
      subToAttack.set(subIdx, attackEvents[k]);
    } else if (attackEvents.length > 0) {
      const slotTime = beatStartTime + subIdx * stepDuration + grooveLagSec;
      let bestEv = attackEvents[0];
      let bestDist = Infinity;
      for (const ev of attackEvents) {
        const d = Math.abs(audioToGrid(ev.pCenterSec) - slotTime);
        if (d < bestDist) {
          bestDist = d;
          bestEv = ev;
        }
      }
      subToAttack.set(subIdx, bestEv);
    }
  });

  const subToMelisma = new Map<number, VocalAcousticEvent>();
  for (const melEv of melismaEvents) {
    const rel = (audioToGrid(melEv.pCenterSec) - beatStartTime - grooveLagSec) / stepDuration;
    const melSub = Math.max(0, Math.min(resolution - 1, Math.round(rel)));
    if (!subdivTargets.has(melSub)) {
      subToMelisma.set(melSub, melEv);
    }
  }

  return { subToAttack, subToMelisma };
}

/**
 * Projette directement `VocalAcousticEvent[]` sur les pas de grille en mode libre (sans ancres)
 * en résolvant toute collision de deux événements courts sur deux pas consécutifs sans jamais les fusionner en `───`.
 */
export function projectVocalEventsFreeMode(params: {
  events: VocalAcousticEvent[];
  slots: GridStepSlot[];
  audioToGrid: (audioSec: number) => number;
  trimStartSec: number;
  trimEndSec: number;
  tuningOffset?: number;
  isScaleLocked: boolean;
  tonic: string;
  scaleType: ScaleType;
  allowedPitchClasses?: Set<number> | number[] | null;
}): VocalStepData[] {
  const {
    events,
    slots,
    audioToGrid,
    trimStartSec,
    trimEndSec,
    tuningOffset = 0,
    isScaleLocked,
    tonic,
    scaleType,
    allowedPitchClasses,
  } = params;

  const steps: VocalStepData[] = slots.map((sl) => ({
    stepIndex: sl.stepIndex,
    active: false,
    note: '',
    midiNumber: 0,
    velocity: 0,
    decay: sl.durationSec,
  }));

  if (events.length === 0 || slots.length === 0) {
    return steps;
  }

  const placements: Array<{ ev: VocalAcousticEvent; attackIdx: number; endIdx: number }> = [];
  let minAllowedIdx = 0;

  for (const ev of events) {
    const gP = audioToGrid(ev.pCenterSec);
    const gEnd = Math.max(gP + 0.015, audioToGrid(ev.vowelEndSec));
    if (gEnd <= trimStartSec || gP >= trimEndSec) {
      continue;
    }

    let bestIdx = -1;
    let bestDist = Infinity;
    for (let i = minAllowedIdx; i < slots.length; i++) {
      if (slots[i].startSec >= trimEndSec) {
        break;
      }
      const dist = Math.abs(gP - slots[i].startSec);
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = i;
      }
    }
    if (bestIdx === -1) {
      continue;
    }

    placements.push({ ev, attackIdx: bestIdx, endIdx: bestIdx });
    minAllowedIdx = bestIdx + 1;
  }

  for (let p = 0; p < placements.length; p++) {
    const cur = placements[p];
    const nextAttackIdx = p + 1 < placements.length ? placements[p + 1].attackIdx : slots.length;
    const gEnd = Math.max(audioToGrid(cur.ev.pCenterSec) + 0.015, audioToGrid(cur.ev.vowelEndSec));
    let endIdx = cur.attackIdx;

    for (let i = cur.attackIdx + 1; i < nextAttackIdx; i++) {
      if (slots[i].startSec >= trimEndSec) {
        break;
      }
      const overlap = Math.min(slots[i].endSec, gEnd) - slots[i].startSec;
      if (overlap >= Math.min(0.030, slots[i].durationSec * 0.25)) {
        endIdx = i;
      } else {
        break;
      }
    }

    const rawMidi = cur.ev.preliminaryMidiFloat;
    const calMidi = rawMidi - tuningOffset;
    const midi = isScaleLocked
      ? snapMidiToScale(calMidi, tonic, scaleType, allowedPitchClasses)
      : Math.round(calMidi);
    const isMel = cur.ev.onsetKind === 'legato_melisma';

    steps[cur.attackIdx] = {
      stepIndex: cur.attackIdx,
      active: true,
      note: midiToNoteName(midi),
      midiNumber: midi,
      originalVoiceMidi: Math.round(rawMidi * 100) / 100,
      syllable: isMel ? '_' : '',
      syllableAttack: !isMel,
      isMelisma: isMel,
      isTie: false,
      velocity: 100,
      decay: slots[cur.attackIdx].durationSec,
      physicalOnsetSec: cur.ev.physicalOnsetSec,
      pCenterSec: cur.ev.pCenterSec,
      audioStartSec: cur.ev.pCenterSec,
      audioEndSec: cur.ev.vowelEndSec,
    };

    for (let t = cur.attackIdx + 1; t <= endIdx; t++) {
      steps[t] = {
        stepIndex: t,
        active: true,
        note: '───',
        midiNumber: midi,
        syllable: '',
        syllableAttack: false,
        isMelisma: false,
        isTie: true,
        velocity: 90,
        decay: slots[t].durationSec,
      };
    }
  }

  return steps;
}
