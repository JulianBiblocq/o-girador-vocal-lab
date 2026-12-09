/**
 * phraseProgressHelper.ts
 * Calcul pur de l'avancement par phrase (Audio, Calage T1, Mélodie & Empreinte),
 * métadonnées structurelles (occurrences frise, mesures, +Ana, +1T, durée audio)
 * pour la table de bord du Livret 1 et le retour guidé depuis le Livret 4 (< 110 L utiles).
 */
import type { ToadaProject, VocalPatternItem } from '../types/toadaProject.types';
import { hasPatternRecordedAudio } from './sequenciadorMasterLock';
import { getPatternUsageCount } from './unusedPatternsPurger';

export interface PhraseProgressRow {
  pattern: VocalPatternItem;
  index: number;
  usageCount: number;
  measuresCount: number;
  anacrusisBadge: string | null;
  hasTailBeat: boolean;
  recordedDurationSec: number;
  hasAudio: boolean;
  isCalageDone: boolean;
  hasNotes: boolean;
  isMelodyValidated: boolean;
  hasPCenterAnchors: boolean;
}

export function resolveAnacrusisBadgeText(pat: VocalPatternItem): string | null {
  if (pat.hasAnacrusis === false) return null;
  const anaAnchors = (pat.timeAnchors || []).filter(
    (a) => a.measureOffset === 0 && !a.isRest && !a.isInitialRest && a.beat >= 1 && a.beat <= 4
  );
  if (anaAnchors.length > 0) return `+Ana T${Math.min(...anaAnchors.map((a) => a.beat))}`;
  if (typeof pat.anacrusisBeats === 'number' && pat.anacrusisBeats > 0 && pat.anacrusisBeats < 4) {
    return `+Ana T${4 + 1 - pat.anacrusisBeats}`;
  }
  return '+Ana';
}

export function resolvePatternRecordedDurationSec(pat: VocalPatternItem): number {
  const varRec = pat.variants?.[pat.activeVariantKey]?.recordingResult;
  const rec = pat.recordingResult?.pcm?.length ? pat.recordingResult : varRec;
  const pcmLen = rec?.pcm?.length || pat.rawAudioSamples?.length || 0;
  const sr = rec?.sampleRate || 44100;
  if (pcmLen <= 0) {
    const packDur = pat.pack?.audio?.durationSec ?? 0;
    return packDur > 0 && hasPatternRecordedAudio(pat) ? packDur : 0;
  }
  const trimStart = pat.trimStartSec ?? 0;
  const trimEnd = pat.trimEndSec ?? 0;
  if (trimEnd > trimStart && trimEnd <= pcmLen / sr + 0.5) {
    return Math.max(0.1, trimEnd - trimStart);
  }
  return Math.max(0.1, pcmLen / sr);
}

export function resolvePatternHasTailBeat(pat: VocalPatternItem): boolean {
  return pat.hasTailBeat !== false || pat.exitBeat === 1;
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
      usageCount: getPatternUsageCount(project, pattern.id),
      measuresCount: pattern.measuresCount,
      anacrusisBadge: resolveAnacrusisBadgeText(pattern),
      hasTailBeat: resolvePatternHasTailBeat(pattern),
      recordedDurationSec: resolvePatternRecordedDurationSec(pattern),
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
