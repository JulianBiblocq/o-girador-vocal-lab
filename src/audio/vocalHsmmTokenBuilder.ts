/**
 * vocalHsmmTokenBuilder.ts
 * Contrats typés HSMM et construction chronologique des jetons syllabiques & créneaux temporels
 * depuis les ancres `grammarVersion: 2` (`[1]..[12]`, `0/𝄽`, `_`, `-`, `'`) ou les paroles libres.
 */
import type { TimeAnchor } from '../types/toadaDocument.types';
import { splitTextIntoLetraSyllables } from '../utils/syllableSplitter';
import { buildBeatLyricsMap } from '../utils/timeAnchorParser';
import { computeBeatSyllableSubdivs } from '../utils/subbeatAnchorHelper';
import type { VocalAcousticEvent } from './vocalEventTypes';

export interface HsmmSyllableToken {
  index: number;
  text: string;
  anchorIndex: number;
  measureIndex: number;
  beatInMeasure: number;
  beatKey: string;
  beatStartStep: number;
  beatEndStep: number;
  expectedSubdiv: number;
  expectedGridSec?: number;
  isWordEnd: boolean;
  prevWasWordEnd: boolean;
  isExplicitMelisma: boolean;
  isDownbeatLocked: boolean;
  hasLeadingRest: boolean;
  hasTrailingPickup: boolean;
  hasExplicitSubdivs: boolean;
  isPhraseFinal: boolean;
}

export interface HsmmBeatSlotInfo {
  beatKey: string;
  measureIndex: number;
  beatInMeasure: number;
  beatStartStep: number;
  beatEndStep: number;
  beatStartSec: number;
  stepDurationSec: number;
  resolution: number;
  isRest: boolean;
  isInitialRest: boolean;
  isSustainedHold: boolean;
  hasLeadingRest: boolean;
  isExplicitLeadingSilence: boolean;
  anchor?: TimeAnchor;
}

export interface HsmmAlignedBrick {
  tokenIndices: number[];
  syllable: string;
  primaryEvent: VocalAcousticEvent;
  melismaEvents: VocalAcousticEvent[];
  anchorIndex: number;
  beatKey: string;
  beatStartStep: number;
  beatEndStep: number;
  expectedSubdiv: number;
  expectedGridSec?: number;
  isExplicitMelisma: boolean;
  hasExplicitSubdivs: boolean;
  isDownbeatLocked: boolean;
  hasLeadingRest: boolean;
  hasTrailingPickup: boolean;
}

export interface HsmmTokenBuilderResult {
  tokens: HsmmSyllableToken[];
  beatSlots: HsmmBeatSlotInfo[];
}

/**
 * Construit les métadonnées temporelles des temps et la séquence ordonnée de jetons syllabiques
 * depuis les `timeAnchors` (`grammarVersion: 2`) ou le texte libre `assignedLyricsText`.
 */
export function buildHsmmSyllableTokens(params: {
  bpm: number;
  beatsPerMeasure: number;
  measuresCount: number;
  beatResolutions: number[];
  hasAnacrusis: boolean;
  t1OffsetSec: number;
  timeAnchors?: TimeAnchor[];
  assignedLyricsText?: string;
}): HsmmTokenBuilderResult {
  const {
    bpm,
    beatsPerMeasure,
    measuresCount,
    beatResolutions,
    hasAnacrusis,
    t1OffsetSec,
    timeAnchors = [],
    assignedLyricsText,
  } = params;
  const beatDuration = 60 / Math.max(30, bpm || 88);
  const measureDuration = beatsPerMeasure * beatDuration;
  const startM = hasAnacrusis ? -1 : 0;
  const beatSlots: HsmmBeatSlotInfo[] = [];
  const tokens: HsmmSyllableToken[] = [];
  const beatMap = timeAnchors.length > 0 ? buildBeatLyricsMap(timeAnchors, hasAnacrusis) : {};
  const anchorsHaveAnac =
    timeAnchors.length > 0 &&
    timeAnchors[0].measureOffset === 0 &&
    timeAnchors[0].beat > 1 &&
    timeAnchors.some((a) => a.measureOffset >= 1);

  let stepCursor = 0;
  let prevWasWordEnd = true;
  let anchorCounter = 0;

  for (let m = startM; m <= measuresCount; m++) {
    const mBaseSec = m === -1 ? t1OffsetSec - measureDuration : t1OffsetSec + m * measureDuration;
    const beatsInThisM = m === measuresCount ? 1 : beatsPerMeasure;
    const mOffset = hasAnacrusis && anchorsHaveAnac ? (m === -1 ? 0 : m + 1) : m;

    for (let b = 0; b < beatsInThisM; b++) {
      const beatStartSec = mBaseSec + b * beatDuration;
      const resolution = beatResolutions[b] || 4;
      const stepDurationSec = beatDuration / resolution;
      const beatKey = `${mOffset}_${b + 1}`;
      const beatStartStep = stepCursor;
      const beatEndStep = stepCursor + resolution;
      stepCursor = beatEndStep;

      const anchor = beatMap[beatKey];
      const isInitialRest = anchor?.isInitialRest === true;
      const isExplicitRest = anchor?.isRest === true && !anchor?.isSustainedHold;
      const isSustainedHold = anchor?.isSustainedHold === true;
      const hasLeadingRest = anchor?.hasLeadingRest === true;
      const isExplicitLeadingSilence = Boolean(
        anchor?.hasExplicitLeadingSilence === true ||
          (hasLeadingRest && anchor?.textSlice && /^[0𝄽]/u.test(anchor.textSlice.trim()))
      );

      beatSlots.push({
        beatKey,
        measureIndex: m,
        beatInMeasure: b,
        beatStartStep,
        beatEndStep,
        beatStartSec,
        stepDurationSec,
        resolution,
        isRest: isExplicitRest,
        isInitialRest,
        isSustainedHold,
        hasLeadingRest,
        isExplicitLeadingSilence,
        anchor,
      });

      if (!anchor || isInitialRest || isExplicitRest || isSustainedHold) {
        if (isExplicitRest || isInitialRest) prevWasWordEnd = true;
        continue;
      }

      const rawSyls = anchor.syllables?.length
        ? anchor.syllables
        : anchor.textSlice
          ? splitTextIntoLetraSyllables(anchor.textSlice)
          : [];
      if (rawSyls.length === 0) continue;

      const subdivs =
        anchor.syllableSubdivs?.length === rawSyls.length
          ? anchor.syllableSubdivs
          : computeBeatSyllableSubdivs(anchor.textSlice || '', rawSyls, hasLeadingRest, Boolean(anchor.hasTrailingPickup));
      const curAnchorIdx = anchorCounter++;
      const hasExplicitSubdivs = Boolean(
        anchor.syllableSubdivs?.length === rawSyls.length &&
          (hasLeadingRest ||
            anchor.isDownbeatLocked ||
            anchor.hasTrailingPickup ||
            (anchor.textSlice && /[_𝄽0]/u.test(anchor.textSlice)))
      );

      for (let sIdx = 0; sIdx < rawSyls.length; sIdx++) {
        const text = rawSyls[sIdx];
        const clean = text.trim();
        if (!clean) continue;
        const sub = Math.max(
          0,
          Math.min(resolution - 1, subdivs[sIdx] ?? Math.min(resolution - 1, (hasLeadingRest ? 1 : 0) + sIdx))
        );
        const isWordEnd = /\s$/.test(text) && !clean.endsWith('-');
        tokens.push({
          index: tokens.length,
          text,
          anchorIndex: curAnchorIdx,
          measureIndex: m,
          beatInMeasure: b,
          beatKey,
          beatStartStep,
          beatEndStep,
          expectedSubdiv: sub,
          expectedGridSec: beatStartSec + sub * stepDurationSec,
          isWordEnd,
          prevWasWordEnd,
          isExplicitMelisma: clean === '_',
          isDownbeatLocked: Boolean(anchor.isDownbeatLocked),
          hasLeadingRest,
          hasTrailingPickup: Boolean(anchor.hasTrailingPickup),
          hasExplicitSubdivs,
          isPhraseFinal: false,
        });
        prevWasWordEnd = isWordEnd;
      }
    }
  }

  if (timeAnchors.length === 0 && assignedLyricsText?.trim()) {
    const rawSyls = splitTextIntoLetraSyllables(assignedLyricsText);
    let freePrevEnd = true;
    for (const text of rawSyls) {
      const clean = text.trim();
      if (!clean) continue;
      const isWordEnd = /\s$/.test(text) && !clean.endsWith('-');
      tokens.push({
        index: tokens.length,
        text,
        anchorIndex: 0,
        measureIndex: 0,
        beatInMeasure: 0,
        beatKey: 'free',
        beatStartStep: 0,
        beatEndStep: stepCursor,
        expectedSubdiv: 0,
        isWordEnd,
        prevWasWordEnd: freePrevEnd,
        isExplicitMelisma: clean === '_',
        isDownbeatLocked: false,
        hasLeadingRest: false,
        hasTrailingPickup: false,
        hasExplicitSubdivs: false,
        isPhraseFinal: false,
      });
      freePrevEnd = isWordEnd;
    }
  }

  if (tokens.length > 0) {
    tokens[tokens.length - 1].isPhraseFinal = true;
  }
  return { tokens, beatSlots };
}
