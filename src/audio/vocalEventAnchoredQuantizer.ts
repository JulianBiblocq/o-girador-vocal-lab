/**
 * vocalEventAnchoredQuantizer.ts
 * Quantification Event-First en mode ancré (`timeAnchors.length > 0`) :
 * projette les attaques syllabiques (`rearticulated_syllable` / `initial_attack`)
 * sur les figures rythmiques Maracatu binaires ou triolets `³(...)` en préservant `0 / 𝄽` et `_`.
 */
import type { PitchCurvePoint, TripletSlot, VocalStepData } from '../types/vocalPack.types';
import type { TimeAnchor } from '../types/toadaDocument.types';
import { midiToNoteName } from '../utils/noteUtils';
import { snapMidiToScale, type ScaleType } from './scaleQuantizer';
import { computeVowelCoreMidi } from './pitchStepSegmentation';
import { findBestEventForWindow, mapBeatEventsToSubdivs } from './vocalEventGridProjector';
import {
  buildAnchoredBeatPlans,
  buildAnchoredInactiveOrTieStep,
  buildUnusedTripletStep,
} from './vocalEventAnchoredBeatPlanner';
import type { VocalAcousticEvent } from './vocalEventTypes';

export interface AnchoredBeatQuantizeParams {
  pitchCurve: PitchCurvePoint[];
  vocalEvents: VocalAcousticEvent[];
  audioToGrid: (audioSec: number) => number;
  beatMap: Record<string, TimeAnchor>;
  bpm: number;
  beatsPerMeasure: number;
  measuresCount: number;
  beatResolutions: number[];
  t1: number;
  hasAnac: boolean;
  anchorsHaveAnac: boolean;
  trimStartSec: number;
  trimEndSec: number;
  tuningOffset?: number;
  isScaleLocked: boolean;
  tonic: string;
  scaleType: ScaleType;
  allowedPitchClasses?: Set<number> | number[] | null;
  scaleSet: Set<number> | null;
  pcm?: Float32Array;
  sampleRate?: number;
}

/**
 * Quantifie les temps ancrés (anacrouse + mesures + sortie) à partir des événements `VocalAcousticEvent[]`
 * en respectant strictement `grammarVersion: 2` (`0 / 𝄽` = silence `active: false`, `_` = tenue ou mélisme).
 */
export function quantizeAnchoredBeatsWithEvents(params: AnchoredBeatQuantizeParams): VocalStepData[] {
  const {
    pitchCurve,
    vocalEvents,
    audioToGrid,
    beatMap,
    bpm,
    beatsPerMeasure,
    measuresCount,
    beatResolutions,
    t1,
    hasAnac,
    anchorsHaveAnac,
    trimStartSec,
    trimEndSec,
    tuningOffset = 0,
    isScaleLocked,
    tonic,
    scaleType,
    allowedPitchClasses,
    scaleSet,
    pcm,
    sampleRate,
  } = params;

  const beatDuration = 60 / bpm;
  const measureDuration = beatsPerMeasure * beatDuration;
  const beatPlans = buildAnchoredBeatPlans({
    pitchCurve,
    vocalEvents,
    audioToGrid,
    beatMap,
    beatDuration,
    measureDuration,
    beatsPerMeasure,
    measuresCount,
    beatResolutions,
    t1,
    hasAnac,
    anchorsHaveAnac,
    pcm,
    sampleRate,
  });

  const allSteps: VocalStepData[] = [];
  let globalStepIndex = 0;

  for (const plan of beatPlans) {
    const {
      beatStartTime,
      resolution,
      anchor,
      isInitialRest,
      isExplicitRest,
      isSustainedHold,
      hasLeadingRest,
      sylCount,
      onsetProfile,
      subdivs,
      isTriplet,
    } = plan;
    const usableCount = isTriplet ? 3 : resolution;
    const stepDuration = beatDuration / usableCount;
    const subdivTargets = new Set<number>(subdivs);
    const startSub = subdivs.length > 0 ? subdivs[0] : (hasLeadingRest ? 1 : 0);
    const { subToAttack, subToMelisma } = mapBeatEventsToSubdivs(
      subdivs,
      onsetProfile.attackEventsInBeat ?? [],
      onsetProfile.melismaEventsInBeat ?? [],
      audioToGrid,
      beatStartTime,
      stepDuration,
      usableCount,
      onsetProfile.beatGrooveLagSec ?? 0
    );

    const beatPitch =
      computeVowelCoreMidi(pitchCurve, beatStartTime, beatStartTime + beatDuration, tuningOffset, scaleSet) ??
      (sylCount > 0 && !isInitialRest && !isExplicitRest
        ? computeVowelCoreMidi(pitchCurve, beatStartTime, beatStartTime + beatDuration * 1.6, tuningOffset, scaleSet)
        : null);
    let hasVoicedInBeat = false;

    for (let s = 0; s < resolution; s++) {
      if (isTriplet && s === 3) {
        allSteps.push(buildUnusedTripletStep(globalStepIndex++));
        continue;
      }

      const tripletSlot: TripletSlot | undefined = isTriplet ? ((s + 1) as TripletSlot) : undefined;
      const tripletField = tripletSlot !== undefined ? { tripletSlot } : {};
      const stepStart = beatStartTime + s * stepDuration;
      const stepEnd = stepStart + stepDuration;
      let prevStep: VocalStepData | undefined;
      for (let p = allSteps.length - 1; p >= 0; p--) {
        if (allSteps[p].tripletSlot !== 'unused') {
          prevStep = allSteps[p];
          break;
        }
      }

      if (isInitialRest || isExplicitRest || stepStart >= trimEndSec || (hasLeadingRest && s === 0)) {
        const allowLeadingTie =
          hasLeadingRest &&
          s === 0 &&
          !isInitialRest &&
          !isExplicitRest &&
          !anchor?.hasExplicitLeadingSilence &&
          Boolean(prevStep?.active && (prevStep.midiNumber ?? 0) > 0);
        allSteps.push(
          buildAnchoredInactiveOrTieStep({
            stepIndex: globalStepIndex++,
            isTie: Boolean(allowLeadingTie && prevStep),
            midiNumber:
              allowLeadingTie && prevStep
                ? prevStep.midiNumber
                : isInitialRest || isExplicitRest || anchor?.hasExplicitLeadingSilence
                  ? null
                  : 0,
            decay: stepDuration,
            tripletSlot,
          })
        );
        continue;
      }

      if (sylCount > 0 && s < startSub) {
        const evBefore = findBestEventForWindow(vocalEvents, audioToGrid, stepStart, stepEnd);
        const sVoiced = Boolean(evBefore || computeVowelCoreMidi(pitchCurve, stepStart, stepEnd, 0) !== null);
        const canTieBefore = Boolean(!hasLeadingRest && prevStep?.active && (prevStep.midiNumber ?? 0) > 0 && sVoiced);
        allSteps.push(
          buildAnchoredInactiveOrTieStep({
            stepIndex: globalStepIndex++,
            isTie: canTieBefore,
            midiNumber: canTieBefore && prevStep ? prevStep.midiNumber : 0,
            decay: stepDuration,
            tripletSlot,
          })
        );
        continue;
      }

      const mappedAttack = subToAttack.get(s) ?? null;
      const mappedMelisma = subToMelisma.get(s) ?? null;
      const windowEv = mappedAttack ?? mappedMelisma ?? findBestEventForWindow(vocalEvents, audioToGrid, stepStart, stepEnd);
      let localPitch = windowEv
        ? {
            midi: Math.round(windowEv.preliminaryMidiFloat - tuningOffset),
            midiFloat: windowEv.preliminaryMidiFloat - tuningOffset,
          }
        : computeVowelCoreMidi(pitchCurve, stepStart, stepEnd, tuningOffset, scaleSet);

      if (!localPitch && sylCount > 0 && s >= startSub && beatPitch && (subdivTargets.has(s) || hasVoicedInBeat)) {
        localPitch = computeVowelCoreMidi(pitchCurve, stepStart, beatStartTime + beatDuration, tuningOffset, scaleSet) ?? beatPitch;
      }

      const lockedByAnchor = sylCount > 0 && s >= startSub;
      if (!localPitch && !lockedByAnchor && (!windowEv || stepEnd <= trimStartSec)) {
        allSteps.push({
          stepIndex: globalStepIndex++,
          active: false,
          note: '',
          midiNumber: 0,
          velocity: 0,
          decay: stepDuration,
          ...tripletField,
        });
        continue;
      }

      const curFloat = localPitch ? localPitch.midiFloat : 57;
      const targetMidi = isScaleLocked
        ? snapMidiToScale(curFloat, tonic, scaleType, allowedPitchClasses)
        : Math.round(curFloat);
      const isFirstVoicedWithSyl = !hasVoicedInBeat && sylCount > 0;
      hasVoicedInBeat = true;

      const isSubdivAttack = (sylCount > 0 && subdivTargets.has(s)) || Boolean(anchor?.isDownbeatLocked && s === 0);
      const allowAcousticSplit = sylCount === 0 && !isSustainedHold;
      const acousticAttack = Boolean(
        windowEv &&
          windowEv.onsetKind !== 'legato_melisma' &&
          Math.abs(audioToGrid(windowEv.pCenterSec) - stepStart) <= stepDuration * 0.65
      );
      const isMel = Boolean(
        !isSubdivAttack &&
          (mappedMelisma || (windowEv?.onsetKind === 'legato_melisma' && prevStep?.active && prevStep.midiNumber !== targetMidi))
      );
      const hasAttack = !isSustainedHold && !isMel && (isFirstVoicedWithSyl || isSubdivAttack || (allowAcousticSplit && acousticAttack));
      const canTie = Boolean(
        prevStep &&
          prevStep.active &&
          ((isSustainedHold && !isMel) || (!hasAttack && !isMel && (sylCount > 0 || prevStep.midiNumber === targetMidi)))
      );
      const effectiveMidi = canTie && (isSustainedHold || sylCount > 0) ? (prevStep?.midiNumber ?? targetMidi) : targetMidi;

      allSteps.push({
        stepIndex: globalStepIndex++,
        active: true,
        note: canTie ? '───' : midiToNoteName(effectiveMidi),
        midiNumber: effectiveMidi,
        syllable: isMel ? '_' : '',
        syllableAttack: hasAttack,
        isMelisma: isMel,
        isAutoMelisma: isMel,
        isTie: canTie,
        velocity: canTie ? 90 : 100,
        decay: stepDuration,
        ...tripletField,
        ...(!canTie && windowEv
          ? {
              originalVoiceMidi: Math.round(windowEv.preliminaryMidiFloat * 100) / 100,
              physicalOnsetSec: windowEv.physicalOnsetSec,
              pCenterSec: windowEv.pCenterSec,
              audioStartSec: windowEv.pCenterSec,
              audioEndSec: windowEv.vowelEndSec,
            }
          : {}),
      });
    }
  }

  return allSteps;
}
