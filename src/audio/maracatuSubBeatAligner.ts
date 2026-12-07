/**
 * maracatuSubBeatAligner.ts
 * Moteur DSP de placement sub-temps Maracatu (s ∈ {0, 1, 2, 3}) piloté par les événements
 * vocaux continus « Event-First » (`VocalAcousticEvent[]`), tolérant le laid-back jusqu'à +65 ms
 * et interdisant la fusion R12 des syllabes répétées iso-hauteur (`Vo-vó`, `vi-ra-do`).
 */
import type { PitchCurvePoint } from '../types/vocalPack.types';
import type { VocalAcousticEvent } from './vocalEventTypes';

export interface SubBeatOnsetProfile {
  energies: Float32Array;
  onsets: Float32Array;
  hasImpulse: boolean[];
  impulseCount: number;
  attackEventsInBeat?: VocalAcousticEvent[];
  melismaEventsInBeat?: VocalAcousticEvent[];
  eventSubdivPositions?: number[];
  beatGrooveLagSec?: number;
}

export interface SubBeatAlignerOptions {
  audioToGrid?: (audioSec: number) => number;
  hasLeadingRest?: boolean;
  hasNextAnchoredBeat?: boolean;
}

function getSubBeatMeanMidi(curve: PitchCurvePoint[], startSec: number, endSec: number): number | null {
  if (!curve || curve.length === 0) {
    return null;
  }
  let sum = 0;
  let cnt = 0;
  for (let i = 0; i < curve.length; i++) {
    const p = curve[i];
    if (p.timeSec >= startSec && p.timeSec <= endSec && p.midiFloat >= 36 && p.midiFloat <= 96) {
      sum += p.midiFloat;
      cnt++;
    }
  }
  return cnt > 0 ? sum / cnt : null;
}

function profileBeatFromVocalEvents(
  vocalEvents: VocalAcousticEvent[],
  beatStartSec: number,
  beatDurationSec: number,
  resolution: number,
  options: SubBeatAlignerOptions
): SubBeatOnsetProfile {
  const energies = new Float32Array(resolution);
  const onsets = new Float32Array(resolution);
  const hasImpulse = new Array<boolean>(resolution).fill(false);
  const stepDur = beatDurationSec / Math.max(1, resolution);
  const audioToGrid = options.audioToGrid ?? ((t: number) => t);

  const roughWindowEvents = vocalEvents.filter((ev) => {
    const gP = audioToGrid(ev.pCenterSec);
    return gP >= beatStartSec - 0.025 && gP <= beatStartSec + beatDurationSec + 0.065;
  });
  const firstDownbeatCand = roughWindowEvents.find((ev) => {
    if (ev.onsetKind === 'legato_melisma') {
      return false;
    }
    const gP = audioToGrid(ev.pCenterSec);
    return gP >= beatStartSec - 0.025 && gP <= beatStartSec + 0.085;
  });
  const beatGrooveLagSec =
    !options.hasLeadingRest && firstDownbeatCand
      ? Math.max(0, Math.min(0.065, audioToGrid(firstDownbeatCand.pCenterSec) - beatStartSec))
      : 0;

  const tailTol = options.hasNextAnchoredBeat ? Math.min(0.020, beatGrooveLagSec * 0.4) : 0.065;
  const maxEndSec = beatStartSec + beatDurationSec + tailTol;

  const eventsInBeat = vocalEvents.filter((ev) => {
    const gP = audioToGrid(ev.pCenterSec);
    return gP >= beatStartSec - 0.025 && gP < maxEndSec;
  });
  const attackEventsInBeat = eventsInBeat.filter((ev) => ev.onsetKind !== 'legato_melisma');
  const melismaEventsInBeat = eventsInBeat.filter((ev) => ev.onsetKind === 'legato_melisma');
  const eventSubdivPositions: number[] = [];

  for (const ev of attackEventsInBeat) {
    const gP = audioToGrid(ev.pCenterSec);
    const relSub = Math.max(0, Math.min(resolution - 0.05, (gP - beatStartSec - beatGrooveLagSec) / stepDur));
    eventSubdivPositions.push(relSub);
    const s = Math.max(0, Math.min(resolution - 1, Math.round(relSub)));
    hasImpulse[s] = true;
    const strength = Math.max(0.25, ev.peakVowelEnergy) * (0.65 + 0.35 * ev.syllableDipConfidence);
    onsets[s] = Math.max(onsets[s], strength);
    energies[s] = Math.max(energies[s], Math.max(0.15, ev.peakVowelEnergy));
  }

  for (let s = 0; s < resolution; s++) {
    const sStart = beatStartSec + s * stepDur + beatGrooveLagSec;
    const sEnd = sStart + stepDur;
    for (const ev of vocalEvents) {
      const gS = audioToGrid(ev.pCenterSec);
      const gE = audioToGrid(ev.vowelEndSec);
      if (gE > sStart + 0.012 && gS < sEnd - 0.012) {
        energies[s] = Math.max(energies[s], Math.max(0.12, ev.peakVowelEnergy));
      }
    }
  }

  return {
    energies,
    onsets,
    hasImpulse,
    impulseCount: attackEventsInBeat.length,
    attackEventsInBeat,
    melismaEventsInBeat,
    eventSubdivPositions,
    beatGrooveLagSec,
  };
}

/**
 * Construit le profil d'attaques sub-temps à partir des événements continus `VocalAcousticEvent[]`
 * (ou d'un repli courbe F0 seule lorsque aucun événement PCM n'est disponible).
 */
export function computeVowelOnsetStrength(
  _pcm: Float32Array | undefined,
  _sampleRate: number | undefined,
  pitchCurve: PitchCurvePoint[],
  beatStartSec: number,
  beatDurationSec: number,
  resolution = 4,
  vocalEvents?: VocalAcousticEvent[],
  options: SubBeatAlignerOptions = {}
): SubBeatOnsetProfile {
  if (vocalEvents) {
    return profileBeatFromVocalEvents(vocalEvents, beatStartSec, beatDurationSec, resolution, options);
  }

  const energies = new Float32Array(resolution);
  const onsets = new Float32Array(resolution);
  const hasImpulse = new Array<boolean>(resolution).fill(false);
  const stepDur = beatDurationSec / Math.max(1, resolution);
  let prevMidi = getSubBeatMeanMidi(pitchCurve, beatStartSec - stepDur, beatStartSec);
  let impulseCount = 0;

  for (let s = 0; s < resolution; s++) {
    const sStart = beatStartSec + s * stepDur;
    const sEnd = sStart + stepDur;
    const curMidi = getSubBeatMeanMidi(pitchCurve, sStart, sEnd);
    if (curMidi !== null) {
      energies[s] = 0.25;
      const jump = prevMidi !== null ? Math.abs(curMidi - prevMidi) : 1.0;
      if (impulseCount === 0 || jump >= 0.85) {
        hasImpulse[s] = true;
        onsets[s] = 0.25;
        impulseCount++;
      }
      prevMidi = curMidi;
    }
  }

  return { energies, onsets, hasImpulse, impulseCount };
}

/**
 * Aligne les syllabes d'un temps sur la figure rythmique Maracatu optimale en interdisant
 * la réduction de `impulseCount` tant que les événements vocaux réels couvrent les syllabes.
 */
export function scoreMaracatuSubBeatPattern(params: {
  syllableCount: number;
  profile: SubBeatOnsetProfile;
  hasLeadingRest?: boolean;
  hasTrailingPickup?: boolean;
  isDownbeatLocked?: boolean;
  explicitSubdivs?: number[];
  hasExplicitUnderscore?: boolean;
}): { subdivs: number[]; impulseCount: number } {
  const {
    syllableCount,
    profile,
    hasLeadingRest = false,
    hasTrailingPickup = false,
    isDownbeatLocked = false,
    explicitSubdivs,
  } = params;
  if (syllableCount <= 0) {
    return { subdivs: [], impulseCount: 0 };
  }
  if (explicitSubdivs && explicitSubdivs.length === syllableCount) {
    return { subdivs: explicitSubdivs, impulseCount: syllableCount };
  }

  const maxE = Math.max(0, ...profile.energies);
  const maxO = Math.max(1e-6, ...profile.onsets);
  const hasAudio = maxE > 1e-4;
  const realAttackCount = profile.attackEventsInBeat?.length;
  let effCount: number;
  if (realAttackCount !== undefined) {
    effCount = realAttackCount >= syllableCount ? Math.min(4, syllableCount) : Math.max(1, realAttackCount);
  } else {
    effCount =
      hasAudio && profile.impulseCount >= 1 && profile.impulseCount < syllableCount
        ? profile.impulseCount
        : Math.min(4, syllableCount);
  }

  const sScore = (s: number): number =>
    hasAudio ? 0.65 * (profile.onsets[s] / maxO) + 0.35 * (profile.energies[s] / Math.max(1e-6, maxE)) : 0;

  const posList = profile.eventSubdivPositions;
  const pickBest = (cands: Array<{ pat: number[]; bonus: number }>): number[] => {
    let best = cands[0].pat;
    let bestVal = -Infinity;
    for (const c of cands) {
      let v = c.pat.reduce((acc, idx) => acc + sScore(idx), 0) + c.bonus;
      if (isDownbeatLocked && c.pat[0] === 0) {
        v += 0.25;
      }
      if (posList && posList.length >= c.pat.length) {
        let alignSum = 0;
        for (let k = 0; k < c.pat.length; k++) {
          const diff = c.pat[k] - posList[k];
          alignSum += Math.exp(-(diff * diff) / (2 * 0.55 * 0.55));
        }
        v += 0.55 * (alignSum / c.pat.length);
      }
      if (v > bestVal) {
        bestVal = v;
        best = c.pat;
      }
    }
    return best;
  };

  if (effCount === 1) {
    if (!hasLeadingRest) {
      const subdivs =
        !hasAudio || isDownbeatLocked || profile.energies[0] >= 0.22 * maxE
          ? [0]
          : pickBest([
              { pat: [0], bonus: 0.2 },
              { pat: [1], bonus: 0 },
              { pat: [2], bonus: 0.05 },
              { pat: [3], bonus: 0 },
            ]);
      return { subdivs, impulseCount: 1 };
    }
    return {
      subdivs: pickBest([
        { pat: [1], bonus: 0.1 },
        { pat: [2], bonus: hasTrailingPickup ? 0.05 : 0.22 },
        { pat: [3], bonus: hasTrailingPickup ? 0.28 : 0.05 },
      ]),
      impulseCount: 1,
    };
  }

  if (effCount === 2) {
    if (!hasLeadingRest) {
      return {
        subdivs: pickBest([
          { pat: [0, 2], bonus: 0.22 },
          { pat: [0, 3], bonus: 0.16 + (hasTrailingPickup ? 0.20 : 0) },
          { pat: [0, 1], bonus: 0.08 },
        ]),
        impulseCount: 2,
      };
    }
    return {
      subdivs: pickBest([
        { pat: [1, 3], bonus: 0.24 + (hasTrailingPickup ? 0.15 : 0) },
        { pat: [1, 2], bonus: 0.12 },
        { pat: [2, 3], bonus: 0.10 },
      ]),
      impulseCount: 2,
    };
  }

  if (effCount === 3) {
    if (hasLeadingRest) {
      return { subdivs: [1, 2, 3], impulseCount: 3 };
    }
    const cands: Array<{ pat: number[]; bonus: number }> = [
      { pat: [0, 1, 3], bonus: 0.30 },
      { pat: [0, 2, 3], bonus: 0.18 },
      { pat: [0, 1, 2], bonus: hasAudio && profile.energies[3] < 0.15 * maxE ? 0.12 : 0.04 },
    ];
    return { subdivs: pickBest(cands), impulseCount: 3 };
  }

  return { subdivs: [0, 1, 2, 3], impulseCount: 4 };
}
