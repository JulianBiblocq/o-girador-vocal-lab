/**
 * vocalEventAnchoredBeatPlanner.ts
 * Planification des temps ancrés avant quantification : collecte des événements non consommés
 * (tolérant `-0.28 T` d'anticipation), filtrage des subdivisions réellement figées et arbitrage
 * Binaire vs Triolet `³(...)` par mini-Viterbi 1D inter-temps.
 */
import type { PitchCurvePoint, TripletSlot, VocalStepData } from '../types/vocalPack.types';
import type { TimeAnchor } from '../types/toadaDocument.types';
import { hasExplicitInternalSubdivs } from '../utils/subbeatAnchorHelper';
import {
  computeVowelOnsetStrength,
  scoreMaracatuSubBeatPattern,
  type SubBeatOnsetProfile,
} from './maracatuSubBeatAligner';
import { scorePhraseBeatsBinaryVsTriplet, type BeatGridScoreInput } from './tripletGridScorer';
import type { VocalAcousticEvent } from './vocalEventTypes';

export interface AnchoredBeatPlan {
  beatIndex: number;
  beatStartTime: number;
  resolution: number;
  anchor?: TimeAnchor;
  isInitialRest: boolean;
  isExplicitRest: boolean;
  isSustainedHold: boolean;
  hasLeadingRest: boolean;
  sylCount: number;
  onsetProfile: SubBeatOnsetProfile;
  subdivs: number[];
  isTriplet: boolean;
}

/**
 * Prépare la séquence complète des temps d'une phrase ancrée et résout globalement
 * le placement sub-temps Binaire vs Triolet `³(...)`.
 */
export function buildAnchoredBeatPlans(params: {
  pitchCurve: PitchCurvePoint[];
  vocalEvents: VocalAcousticEvent[];
  audioToGrid: (audioSec: number) => number;
  beatMap: Record<string, TimeAnchor>;
  beatDuration: number;
  measureDuration: number;
  beatsPerMeasure: number;
  measuresCount: number;
  beatResolutions: number[];
  t1: number;
  hasAnac: boolean;
  anchorsHaveAnac: boolean;
  pcm?: Float32Array;
  sampleRate?: number;
}): AnchoredBeatPlan[] {
  const {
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
  } = params;
  const startM = hasAnac ? -1 : 0;
  const consumedEvents = new Set<VocalAcousticEvent>();
  const plans: AnchoredBeatPlan[] = [];
  let beatIdx = 0;

  for (let m = startM; m <= measuresCount; m++) {
    const mBaseSec = m === -1 ? t1 - measureDuration : t1 + m * measureDuration;
    const beatsInThisM = m === measuresCount ? 1 : beatsPerMeasure;
    const mOffset = hasAnac && anchorsHaveAnac ? (m === -1 ? 0 : m + 1) : m;

    for (let b = 0; b < beatsInThisM; b++) {
      const beatStartTime = mBaseSec + b * beatDuration;
      const resolution = beatResolutions[b] || 4;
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
        { audioToGrid, hasLeadingRest, hasNextAnchoredBeat, consumedEvents }
      );
      if (sylCount > 0 && !isInitialRest && !isExplicitRest && !isSustainedHold) {
        for (const ev of onsetProfile.attackEventsInBeat ?? []) {
          consumedEvents.add(ev);
        }
      }

      const hasFixedGrammarSubdivs = Boolean(
        anchor?.syllableSubdivs?.length === sylCount &&
          (anchor?.hasExplicitSubdivs === true || hasExplicitInternalSubdivs(anchor?.textSlice || ''))
      );
      const maracatuFit = scoreMaracatuSubBeatPattern({
        syllableCount: sylCount,
        profile: onsetProfile,
        hasLeadingRest,
        hasTrailingPickup: anchor?.hasTrailingPickup,
        isDownbeatLocked: anchor?.isDownbeatLocked,
        explicitSubdivs: hasFixedGrammarSubdivs ? anchor?.syllableSubdivs : undefined,
      });

      plans.push({
        beatIndex: beatIdx++,
        beatStartTime,
        resolution,
        anchor,
        isInitialRest,
        isExplicitRest,
        isSustainedHold,
        hasLeadingRest,
        sylCount,
        onsetProfile,
        subdivs: maracatuFit.subdivs,
        isTriplet: false,
      });
    }
  }

  const tripletEligibleIdx: number[] = [];
  const scoreInputs: BeatGridScoreInput[] = [];
  for (let i = 0; i < plans.length; i++) {
    const p = plans[i];
    const attacks = p.onsetProfile.attackEventsInBeat ?? [];
    const hasFixed = Boolean(
      p.anchor?.syllableSubdivs?.length === p.sylCount &&
        (p.anchor?.hasExplicitSubdivs === true || hasExplicitInternalSubdivs(p.anchor?.textSlice || ''))
    );
    if (
      p.isInitialRest ||
      p.isExplicitRest ||
      p.isSustainedHold ||
      p.sylCount <= 0 ||
      attacks.length !== p.sylCount
    ) {
      continue;
    }
    const nextPlan = plans[i + 1];
    const nextAttacks =
      nextPlan && !nextPlan.hasLeadingRest && !nextPlan.isExplicitRest && !nextPlan.isInitialRest
        ? nextPlan.onsetProfile.attackEventsInBeat
        : undefined;
    const nextBeatFirstOnsetGridSec = nextAttacks?.length ? audioToGrid(nextAttacks[0].pCenterSec) : undefined;

    tripletEligibleIdx.push(i);
    scoreInputs.push({
      beatIndex: p.beatIndex,
      beatStartSec: p.beatStartTime,
      beatDurationSec: beatDuration,
      resolution: p.resolution,
      onsetGridSecs: attacks.map((ev) => audioToGrid(ev.pCenterSec)),
      nextBeatFirstOnsetGridSec,
      isDownbeatLocked: Boolean(p.anchor?.isDownbeatLocked),
      hasLeadingRest: p.hasLeadingRest,
      hasTrailingPickup: Boolean(p.anchor?.hasTrailingPickup),
      explicitSubdivs: hasFixed ? p.anchor?.syllableSubdivs : undefined,
    });
  }

  const decisions = scorePhraseBeatsBinaryVsTriplet(scoreInputs);
  for (let k = 0; k < tripletEligibleIdx.length; k++) {
    const plan = plans[tripletEligibleIdx[k]];
    const dec = decisions[k];
    if (dec.subdivs.length === plan.sylCount) {
      plan.subdivs = dec.subdivs;
      plan.isTriplet = dec.isTriplet && plan.resolution === 4;
    }
  }
  return plans;
}

/**
 * Construit le pas fantôme `tripletSlot: 'unused'` (indice `+3` d'un temps en triolet).
 */
export function buildUnusedTripletStep(stepIndex: number): VocalStepData {
  return {
    stepIndex,
    active: false,
    note: '',
    midiNumber: null,
    syllable: '',
    syllableAttack: false,
    isMelisma: false,
    isTie: false,
    isUncertain: false,
    tripletSlot: 'unused',
    velocity: 0,
    decay: 0,
  };
}

/**
 * Construit un pas de silence ou de tenue entrante (`───`) sur le 1er pas d'un temps
 * ou avant la première attaque syllabique d'un temps ancré.
 */
export function buildAnchoredInactiveOrTieStep(params: {
  stepIndex: number;
  isTie: boolean;
  midiNumber: number | null;
  decay: number;
  tripletSlot?: TripletSlot;
}): VocalStepData {
  const { stepIndex, isTie, midiNumber, decay, tripletSlot } = params;
  const tripletField = tripletSlot !== undefined ? { tripletSlot } : {};
  if (isTie) {
    return {
      stepIndex,
      active: true,
      note: '───',
      midiNumber,
      syllable: '',
      syllableAttack: false,
      isMelisma: false,
      isTie: true,
      isUncertain: false,
      velocity: 90,
      decay,
      ...tripletField,
    };
  }
  return {
    stepIndex,
    active: false,
    note: '',
    midiNumber,
    isUncertain: false,
    velocity: 0,
    decay,
    ...tripletField,
  };
}
