/**
 * scoreSiblingRanking.ts
 * Classement et extraction pure des cibles sœurs pour `scoreSiblingCopier.ts` (< 80 L utiles).
 */
import type { ToadaProject, VocalPatternItem } from '../types/toadaProject.types';
import type { VocalStepData } from '../types/vocalPack.types';
import { reconstructWordsFromSteps } from './syllableAligner';

export type ScoreSiblingCopyMode = 'copy_melody_rhythm' | 'guide_pitches_keep_rhythm';

export interface SiblingScoreTarget {
  pattern: VocalPatternItem;
  isNaturalSibling: boolean;
  sameMeasures: boolean;
  sameAnacrusis: boolean;
  hasOwnAudio: boolean;
  hasDifferentLyrics: boolean;
}

export const isVocalAttackStep = (s?: VocalStepData | null): boolean =>
  Boolean(s && s.active && !s.isTie && s.note !== '───' && s.tripletSlot !== 'unused');

export function normalizeLyricsForCompare(text?: string): string {
  return (text || '').replace(/<\/?u[^>]*>/gi, '').replace(/[-_]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
}

export function resolvePatternLyricsText(pattern: VocalPatternItem): string {
  if (pattern.assignedLyricsText && pattern.assignedLyricsText.trim().length > 0) {
    return pattern.assignedLyricsText.trim();
  }
  const combined = [...(pattern.anacrusisSteps || []), ...(pattern.mainSteps || [])];
  return reconstructWordsFromSteps(combined);
}

/**
 * Classe les phrases cibles potentielles en plaçant en tête les sœurs naturelles
 * (même `measuresCount` et même `hasAnacrusis`, ex. répons Coro ou couplet frère).
 */
export function rankSiblingScoreTargets(project: ToadaProject, sourcePatternId: string): SiblingScoreTarget[] {
  const source = project.patterns.find((p) => p.id === sourcePatternId);
  if (!source) return [];
  const srcLyricsNorm = normalizeLyricsForCompare(resolvePatternLyricsText(source));
  const srcHasAnac = source.hasAnacrusis !== false;

  const ranked = project.patterns
    .filter((p) => p.id !== sourcePatternId)
    .map((p) => {
      const sameMeasures = p.measuresCount === source.measuresCount;
      const sameAnacrusis = (p.hasAnacrusis !== false) === srcHasAnac;
      const hasOwnAudio = Boolean(p.recordingResult?.pcm?.length || p.rawAudioSamples?.length);
      const tgtLyricsNorm = normalizeLyricsForCompare(resolvePatternLyricsText(p));
      return {
        pattern: p,
        isNaturalSibling: sameMeasures && sameAnacrusis,
        sameMeasures,
        sameAnacrusis,
        hasOwnAudio,
        hasDifferentLyrics: Boolean(tgtLyricsNorm && tgtLyricsNorm !== srcLyricsNorm),
      };
    });

  ranked.sort((a, b) => {
    if (a.isNaturalSibling !== b.isNaturalSibling) return a.isNaturalSibling ? -1 : 1;
    if (a.sameMeasures !== b.sameMeasures) return a.sameMeasures ? -1 : 1;
    if (a.pattern.role !== b.pattern.role) return a.pattern.role !== source.role ? -1 : 1;
    return (a.pattern.cardIndex ?? 0) - (b.pattern.cardIndex ?? 0);
  });
  return ranked;
}

/**
 * Extrait la suite ordonnée des hauteurs MIDI actives de la phrase source (`referenceMidiNotes`).
 */
export function extractActiveMidiSequence(pattern: VocalPatternItem): number[] {
  const combined = [...(pattern.anacrusisSteps || []), ...(pattern.mainSteps || [])];
  return combined
    .filter((s) => isVocalAttackStep(s) && typeof s.midiNumber === 'number' && s.midiNumber > 0)
    .map((s) => Math.round(s.midiNumber!));
}

export function cloneSourceStepStructure(step: VocalStepData, idx: number): VocalStepData {
  return {
    ...step,
    stepIndex: idx,
    active: Boolean(step.active),
    note: step.note || '',
    midiNumber: step.midiNumber ?? null,
    isTie: Boolean(step.isTie),
    isMelisma: Boolean(step.isMelisma),
    tripletSlot: step.tripletSlot,
    isUncertain: false,
    alternativeNote: undefined,
    doubtReason: undefined,
    melodynePullPct: 0,
    audioStartSec: undefined,
    audioEndSec: undefined,
    physicalOnsetSec: undefined,
    pCenterSec: undefined,
    originalVoiceMidi: undefined,
    waveEnvelopeBins: undefined,
  };
}
