/**
 * phraseProgressHelper.ts
 * Calcul pur de l'avancement par phrase (Audio, Calage T1, Mélodie & Empreinte)
 * pour la table de bord du Livret 1 et le retour guidé depuis le Livret 4 (< 75 L utiles).
 */
import type { ToadaProject, VocalPatternItem } from '../types/toadaProject.types';
import { hasPatternRecordedAudio } from './sequenciadorMasterLock';

export interface PhraseProgressRow {
  pattern: VocalPatternItem;
  index: number;
  hasAudio: boolean;
  isCalageDone: boolean;
  hasNotes: boolean;
  isMelodyValidated: boolean;
  hasPCenterAnchors: boolean;
}

export function computePhraseProgressRows(project: ToadaProject): PhraseProgressRow[] {
  return (project.patterns || []).map((pattern, idx) => {
    const hasAudio = hasPatternRecordedAudio(pattern);
    const hasCalageMeta = Boolean(
      pattern.stepStatus?.trimmed === true ||
      pattern.hasCanonicalAlignment ||
      (typeof pattern.t1OffsetSec === 'number' &&
        Number.isFinite(pattern.t1OffsetSec) &&
        pattern.t1OffsetSec >= 0 &&
        ((pattern.trimEndSec ?? 0) > 0 || Boolean(pattern.pack)))
    );
    const isCalageDone = hasAudio && hasCalageMeta;
    const hasNotes = Boolean(
      pattern.mainSteps?.some((s) => s.active && s.note !== '───') ||
      pattern.anacrusisSteps?.some((s) => s.active && s.note !== '───')
    );
    const isMelodyValidated = Boolean(pattern.stepStatus?.notesValidated || pattern.isNotesValidated);
    const hasPCenterAnchors = Boolean((pattern.vocalSyllableAnchors?.length ?? 0) > 0);
    return {
      pattern,
      index: idx + 1,
      hasAudio,
      isCalageDone,
      hasNotes,
      isMelodyValidated,
      hasPCenterAnchors,
    };
  });
}

export function findNextUnvalidatedAudioPattern(
  project: ToadaProject,
  activePatternId: string
): { pattern: VocalPatternItem; displayIndex: number } | null {
  const patterns = project.patterns || [];
  if (patterns.length <= 1) return null;
  const startIdx = Math.max(0, patterns.findIndex((p) => p.id === activePatternId));
  for (let offset = 1; offset < patterns.length; offset++) {
    const idx = (startIdx + offset) % patterns.length;
    const candidate = patterns[idx];
    if (
      hasPatternRecordedAudio(candidate) &&
      !(candidate.stepStatus?.notesValidated || candidate.isNotesValidated)
    ) {
      return { pattern: candidate, displayIndex: idx + 1 };
    }
  }
  return null;
}
