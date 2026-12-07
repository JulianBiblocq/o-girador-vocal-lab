/**
 * vocalEventAnchoredQuantizer.ts
 * Quantification Event-First en mode ancré (`timeAnchors.length > 0`) :
 * projette les attaques syllabiques (`rearticulated_syllable` / `initial_attack`)
 * sur les figures rythmiques Maracatu et préserve les mélismes `_` et silences `0 / 𝄽`.
 */
import type { PitchCurvePoint, VocalStepData } from '../types/vocalPack.types';
import type { TimeAnchor } from '../types/toadaDocument.types';
import { midiToNoteName } from '../utils/noteUtils';
import { snapMidiToScale, type ScaleType } from './scaleQuantizer';
import { computeVowelCoreMidi } from './pitchStepSegmentation';
import { computeVowelOnsetStrength, scoreMaracatuSubBeatPattern } from './maracatuSubBeatAligner';
import { findBestEventForWindow } from './vocalEventGridProjector';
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
  isScaleLocked: boolean;
  tonic: string;
  scaleType: ScaleType;
  allowedPitchClasses?: Set<number> | number[] | null;
  scaleSet: Set<number> | null;
  pcm?: Float32Array;
  sampleRate?: number;
}

function mapBeatEventsToSubdivs(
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
  const startM = hasAnac ? -1 : 0;
  const allSteps: VocalStepData[] = [];
  let globalStepIndex = 0;

  for (let m = startM; m <= measuresCount; m++) {
    const mBaseSec = m === -1 ? t1 - measureDuration : t1 + m * measureDuration;
    const beatsInThisM = m === measuresCount ? 1 : beatsPerMeasure;
    const mOffset = hasAnac && anchorsHaveAnac ? (m === -1 ? 0 : m + 1) : m;

    for (let b = 0; b < beatsInThisM; b++) {
      const beatStartTime = mBaseSec + b * beatDuration;
      const resolution = beatResolutions[b] || 4;
      const stepDuration = beatDuration / resolution;
      const anchor = beatMap[`${mOffset}_${b + 1}`];
      const nextKey = `${b + 1 < beatsInThisM ? mOffset : mOffset + 1}_${b + 1 < beatsInThisM ? b + 2 : 1}`;
      const nextAnchor = beatMap[nextKey];
      const hasNextAnchoredBeat = Boolean(
        nextAnchor &&
        !nextAnchor.isRest &&
        !nextAnchor.isInitialRest &&
        !nextAnchor.isSustainedHold &&
        (nextAnchor.syllables?.length || 0) > 0
      );

      const isInitialRest = anchor?.isInitialRest === true;
      const isExplicitRest = anchor?.isRest === true && !anchor?.isSustainedHold;
      const isSustainedHold = anchor?.isSustainedHold === true;
      const hasLeadingRest = anchor?.hasLeadingRest === true;
      const sylCount = anchor?.syllables?.length || 0;

      const onsetProfile = computeVowelOnsetStrength(
        pcm,
        sampleRate,
        pitchCurve,
        beatStartTime,
        beatDuration,
        resolution,
        vocalEvents,
        { audioToGrid, hasLeadingRest, hasNextAnchoredBeat }
      );
      const hasExplicitUnderscore = Boolean(
        hasLeadingRest ||
        anchor?.isDownbeatLocked ||
        anchor?.hasTrailingPickup ||
        (anchor?.textSlice && /[_𝄽]/u.test(anchor.textSlice))
      );
      const maracatuFit = scoreMaracatuSubBeatPattern({
        syllableCount: sylCount,
        profile: onsetProfile,
        hasLeadingRest,
        hasTrailingPickup: anchor?.hasTrailingPickup,
        isDownbeatLocked: anchor?.isDownbeatLocked,
        explicitSubdivs: anchor?.syllableSubdivs,
        hasExplicitUnderscore,
      });

      const subdivTargets = new Set<number>(maracatuFit.subdivs);
      const startSub = maracatuFit.subdivs.length > 0 ? maracatuFit.subdivs[0] : (hasLeadingRest ? 1 : 0);
      const { subToAttack, subToMelisma } = mapBeatEventsToSubdivs(
        maracatuFit.subdivs,
        onsetProfile.attackEventsInBeat ?? [],
        onsetProfile.melismaEventsInBeat ?? [],
        audioToGrid,
        beatStartTime,
        stepDuration,
        resolution,
        onsetProfile.beatGrooveLagSec ?? 0
      );

      const beatPitch =
        computeVowelCoreMidi(pitchCurve, beatStartTime, beatStartTime + beatDuration, 0, scaleSet) ??
        (sylCount > 0 && !isInitialRest && !isExplicitRest
          ? computeVowelCoreMidi(pitchCurve, beatStartTime, beatStartTime + beatDuration * 1.6, 0, scaleSet)
          : null);
      let hasVoicedInBeat = false;

      for (let s = 0; s < resolution; s++) {
        const stepStart = beatStartTime + s * stepDuration;
        const stepEnd = stepStart + stepDuration;
        const prevStep = allSteps[allSteps.length - 1];

        if (isInitialRest || isExplicitRest || stepStart >= trimEndSec || (hasLeadingRest && s === 0)) {
          allSteps.push({
            stepIndex: globalStepIndex++,
            active: false,
            note: '',
            midiNumber: isInitialRest || isExplicitRest ? null : 0,
            velocity: 0,
            decay: stepDuration,
          });
          continue;
        }

        if (sylCount > 0 && s < startSub) {
          const evBefore = findBestEventForWindow(vocalEvents, audioToGrid, stepStart, stepEnd);
          const sVoiced = Boolean(evBefore || computeVowelCoreMidi(pitchCurve, stepStart, stepEnd, 0) !== null);
          if (!hasLeadingRest && prevStep?.active && (prevStep.midiNumber ?? 0) > 0 && sVoiced) {
            allSteps.push({
              stepIndex: globalStepIndex++,
              active: true,
              note: '───',
              midiNumber: prevStep.midiNumber,
              syllable: '',
              syllableAttack: false,
              isTie: true,
              velocity: 90,
              decay: stepDuration,
            });
          } else {
            allSteps.push({
              stepIndex: globalStepIndex++,
              active: false,
              note: '',
              midiNumber: 0,
              velocity: 0,
              decay: stepDuration,
            });
          }
          continue;
        }

        const mappedAttack = subToAttack.get(s) ?? null;
        const mappedMelisma = subToMelisma.get(s) ?? null;
        const windowEv = mappedAttack ?? mappedMelisma ?? findBestEventForWindow(vocalEvents, audioToGrid, stepStart, stepEnd);
        let localPitch = windowEv
          ? { midi: Math.round(windowEv.preliminaryMidiFloat), midiFloat: windowEv.preliminaryMidiFloat }
          : computeVowelCoreMidi(pitchCurve, stepStart, stepEnd, 0, scaleSet);

        if (!localPitch && sylCount > 0 && s >= startSub && beatPitch && (subdivTargets.has(s) || hasVoicedInBeat)) {
          localPitch = computeVowelCoreMidi(pitchCurve, stepStart, beatStartTime + beatDuration, 0, scaleSet) ?? beatPitch;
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
          isTie: canTie,
          velocity: canTie ? 90 : 100,
          decay: stepDuration,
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
  }

  return allSteps;
}
