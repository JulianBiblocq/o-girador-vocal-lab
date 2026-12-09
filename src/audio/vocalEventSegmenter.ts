/**
 * vocalEventSegmenter.ts
 * Segmenteur continu « Event-First » des événements vocaux (Lot 3 — logique ROSVOT / SwiftF0).
 * Opère à `hop = 5 ms` avant toute projection sur la grille rythmique pour produire `VocalAcousticEvent[]`
 * triés et sans chevauchement vocalique.
 */
import type { PitchCurvePoint } from '../types/vocalPack.types';
import { computePhoneticPCenterProfile, type PhoneticPCenterProfile } from './pCenterPhoneticDetector';
import { computeRobustEventMidiFloat, detectLegatoMelismaSplits } from './vocalEventMelismaDetector';
import { resolvePuxadorDspOverrides } from './puxadorProfileDspAdapter';
import {
  buildAlignedAcousticGrid,
  extractCoarseVoicedIslands,
  segmentVocalEventsFromCurveOnly,
  type CoarseVocalIsland,
} from './vocalEventIslandDetector';
import {
  mergePreAttackConsonantMicroFragments,
  splitIslandOnVoicedConsonantDips,
} from './vocalEventDipSplitter';
import type {
  AlignedAcousticGrid,
  VocalAcousticEvent,
  VocalEventOnsetKind,
  VocalEventSegmenterOptions,
} from './vocalEventTypes';

export { segmentVocalEventsFromCurveOnly };
export type { VocalAcousticEvent, VocalEventOnsetKind, VocalEventSegmenterOptions };

interface EventSubBoundary {
  sF: number;
  eF: number;
  pSec: number;
  physSec: number;
  kind: VocalEventOnsetKind;
  dipConf: number;
  isMel: boolean;
}

function finalizeSegmentVowelEndFrame(
  profile: PhoneticPCenterProfile,
  grid: AlignedAcousticGrid,
  startF: number,
  rawEndF: number,
  peakEnergy: number,
  roughMidi: number,
  sampleRate: number,
  sustainFloorGain = 1
): number {
  let endF = rawEndF;
  const decayThresh = sustainFloorGain !== 1 ? peakEnergy * 0.251 * sustainFloorGain : peakEnergy * 0.251;
  while (endF > startF + 4) {
    const eV = profile.eVowel[endF];
    const hfDom = sampleRate >= 8000 && profile.eHf[endF] > eV;
    const unstable =
      grid.voiced[endF] === 0 ||
      grid.conf[endF] < 0.72 ||
      Math.abs(grid.midi[endF] - roughMidi) > 2.5 ||
      hfDom;
    if (eV < decayThresh && unstable) {
      endF--;
    } else {
      break;
    }
  }
  return endF;
}

function splitNucleusWithMelismas(
  nuc: CoarseVocalIsland,
  coreStartF: number,
  melismaSplits: number[],
  originSec: number,
  hopSec: number
): EventSubBoundary[] {
  if (melismaSplits.length === 0) {
    return [{
      sF: coreStartF,
      eF: nuc.endF,
      pSec: nuc.pCenterSec,
      physSec: nuc.physicalOnsetSec,
      kind: nuc.onsetKind,
      dipConf: nuc.dipConfidence,
      isMel: false,
    }];
  }

  const out: EventSubBoundary[] = [];
  let prevF = coreStartF;
  let prevP = nuc.pCenterSec;
  let prevPhys = nuc.physicalOnsetSec;
  let prevKind = nuc.onsetKind;
  let prevDip = nuc.dipConfidence;
  let prevIsMel = false;

  for (const spF of melismaSplits) {
    const spSec = originSec + spF * hopSec;
    out.push({
      sF: prevF,
      eF: Math.max(prevF, spF - 1),
      pSec: prevP,
      physSec: prevPhys,
      kind: prevKind,
      dipConf: prevDip,
      isMel: prevIsMel,
    });
    prevF = spF;
    prevP = spSec;
    prevPhys = spSec;
    prevKind = 'legato_melisma';
    prevDip = 0;
    prevIsMel = true;
  }

  out.push({
    sF: prevF,
    eF: nuc.endF,
    pSec: prevP,
    physSec: prevPhys,
    kind: prevKind,
    dipConf: prevDip,
    isMel: prevIsMel,
  });
  return out;
}

/**
 * Segmente continûment le signal vocal à `hop = 5 ms` en événements `VocalAcousticEvent[]`
 * triés et sans chevauchement vocalique, avant toute projection sur la grille rythmique.
 */
export function segmentVocalAcousticEvents(
  pcm: Float32Array,
  sampleRate: number,
  analysisCurve: PitchCurvePoint[],
  options: VocalEventSegmenterOptions = {}
): VocalAcousticEvent[] {
  if (!pcm?.length || sampleRate <= 0 || !analysisCurve?.length) {
    return [];
  }

  const minNucleusGapSec = options.minNucleusGapSec ?? 0.055;
  const minFinalAtoneSec = options.minFinalAtoneSec ?? 0.025;
  const minMelismaPlateauSec = options.minMelismaPlateauSec ?? 0.075;
  const melismaStepThresholdSt = options.melismaStepThresholdSt ?? 0.95;
  const dspOverrides = resolvePuxadorDspOverrides(options.puxadorProfile);
  const sustainFloorGain = dspOverrides ? dspOverrides.sustainReleaseFloorGain : 1;
  const prosogramAdaptive = dspOverrides?.prosogramAdaptive;

  const profile =
    options.pCenterProfile ??
    computePhoneticPCenterProfile(pcm, sampleRate, {
      hopSec: options.hopSec ?? 0.005,
      startSec: options.startSec,
      endSec: options.endSec,
      pitchCurve: analysisCurve,
    });
  if (profile.count < 4) {
    return [];
  }

  const grid = buildAlignedAcousticGrid(profile, analysisCurve);
  const coarse = extractCoarseVoicedIslands(profile, grid, sampleRate, minFinalAtoneSec, sustainFloorGain);
  const splitNuclei = coarse.flatMap((isl) =>
    splitIslandOnVoicedConsonantDips(profile, grid, isl, sampleRate, minNucleusGapSec, minFinalAtoneSec)
  );
  const syllabicNuclei = mergePreAttackConsonantMicroFragments(splitNuclei, profile);

  const rawEvents: VocalAcousticEvent[] = [];
  for (const nuc of syllabicNuclei) {
    const coreStartF = Math.max(nuc.startF, Math.min(nuc.endF, nuc.pCenterF));
    const melismaSplits = detectLegatoMelismaSplits({
      midi: grid.midi,
      voiced: grid.voiced,
      startF: coreStartF,
      endF: nuc.endF,
      hopSec: profile.hopSec,
      minPlateauSec: minMelismaPlateauSec,
      stepThresholdSt: melismaStepThresholdSt,
    });
    const boundaries = splitNucleusWithMelismas(nuc, coreStartF, melismaSplits, profile.originSec, profile.hopSec);

    for (const sub of boundaries) {
      let peakE = 0;
      for (let k = sub.sF; k <= sub.eF; k++) {
        if (profile.eVowel[k] > peakE) {
          peakE = profile.eVowel[k];
        }
      }
      const rough = computeRobustEventMidiFloat(grid.midi, grid.voiced, grid.conf, sub.sF, sub.eF, profile.hopSec, profile.eVowel, prosogramAdaptive);
      if (rough.midiFloat <= 0) {
        continue;
      }
      const cleanEndF = sub.isMel
        ? sub.eF
        : finalizeSegmentVowelEndFrame(profile, grid, sub.sF, sub.eF, peakE, rough.midiFloat, sampleRate, sustainFloorGain);
      const pitchStats = computeRobustEventMidiFloat(grid.midi, grid.voiced, grid.conf, sub.sF, cleanEndF, profile.hopSec, profile.eVowel, prosogramAdaptive);
      if (pitchStats.midiFloat <= 0) {
        continue;
      }
      const rawEndSec = profile.originSec + (cleanEndF + 1) * profile.hopSec;
      rawEvents.push({
        eventIndex: rawEvents.length,
        physicalOnsetSec: Math.round(sub.physSec * 10000) / 10000,
        pCenterSec: Math.round(sub.pSec * 10000) / 10000,
        vowelEndSec: Math.round(Math.max(sub.pSec + 0.015, rawEndSec) * 10000) / 10000,
        preliminaryMidiFloat: pitchStats.midiFloat,
        meanConfidence: pitchStats.meanConfidence,
        peakVowelEnergy: Math.round(peakE * 10000) / 10000,
        onsetKind: sub.kind,
        syllableDipConfidence: sub.dipConf,
        isSustainedPitchStep: sub.isMel,
      });
    }
  }

  for (let i = 0; i < rawEvents.length; i++) {
    rawEvents[i].eventIndex = i;
    if (i > 0 && rawEvents[i].physicalOnsetSec < rawEvents[i - 1].vowelEndSec) {
      rawEvents[i].physicalOnsetSec = rawEvents[i - 1].vowelEndSec;
    }
    if (i + 1 < rawEvents.length && rawEvents[i].vowelEndSec > rawEvents[i + 1].physicalOnsetSec) {
      rawEvents[i].vowelEndSec = Math.max(rawEvents[i].pCenterSec, rawEvents[i + 1].physicalOnsetSec);
    }
  }

  return rawEvents;
}
