/**
 * vocalPaperToProjectConverter.ts
 * Conversion d'un résultat de lecture optique multi-photos (VocalPaperBatchScanResult) en ToadaProject.
 * Gère la grille universelle 8 temps libres (1..3T d'anacrouse, 1M/2M, +T1, concaténation multi-lignes),
 * le clavier La->Sol#, l'Unisson et les vrais triolets (`tripletSlot: 1 | 2 | 3 | 'unused'`).
 */
import type {
  VocalPaperBatchScanResult, ScannedVocalPatternBlock, ScannedVocalStepCell, VocalPaperImportTargetConfig,
} from '../../types/vocalPaperWorkshop.types';
import {
  type ToadaProject, type VocalPatternItem, type ToadaArrangementSlot, type VocalRole, createDefaultVocalPattern,
} from '../../types/toadaProject.types';
import type { VocalStepData } from '../../types/vocalPack.types';
import { buildOrganizadorLineFromSteps } from '../stepsToOrganizadorLineBuilder';
import { extractTimeAnchors } from '../timeAnchorParser';
import { applyDualScaleToProject, computeSemitoneDistance } from '../scaleTranspositionHelper';
import { parseStoredScaleString } from '../../audio/projectScaleAnalyzer';
import { alignScannedPatternsWithOrganizadorLyrics } from './vocalPaperLyricsAligner';
import { normalizeScannedBlockToCanonical, mergeMultiLineScannedBlocks, isCellActive } from './vocalPaperBeatDecoder';
import { collectTripletBeatIndicesFromCells, expandCellsToStepMapWithTriplets } from './vocalPaperTripletHelper';
import { alignStepsWithReferenceMidiNotes } from '../../audio/forcedMelodyAligner';
import { resolveCanonicalToadaPackId } from '../toadaPackIdResolver';

const SEMITONE_FROM_A3: Record<string, number> = {
  A: 0, LA: 0, BB: 1, 'A#': 1, SIB: 1, 'SI♭': 1, 'LA#': 1, B: 2, SI: 2,
  C: 3, DO: 3, DÓ: 3, 'C#': 4, DB: 4, 'DO#': 4, 'DÓ#': 4, D: 5, RE: 5, RÉ: 5,
  EB: 6, 'D#': 6, MIB: 6, 'MI♭': 6, 'RE#': 6, 'RÉ#': 6, E: 7, MI: 7,
  F: 8, FA: 8, FÁ: 8, 'F#': 9, GB: 9, 'FA#': 9, 'FÁ#': 9, G: 10, SOL: 10, 'G#': 11, AB: 11, 'SOL#': 11, LAB: 11,
};
const MIDI_NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

export function keyboardNoteToMidi(pitchKey?: string, octaveShift = 0, baseA3Midi = 57): number {
  if (!pitchKey) return 60;
  const offset = SEMITONE_FROM_A3[pitchKey.trim().toUpperCase()] ?? 3;
  return Math.max(36, Math.min(84, baseA3Midi + offset + (octaveShift || 0) * 12));
}

export function midiToScientificNote(midi: number): string {
  const safe = Math.round(Math.max(24, Math.min(96, midi)));
  return `${MIDI_NOTE_NAMES[safe % 12]}${Math.floor(safe / 12) - 1}`;
}

export function hasActiveScannedCells(cells?: ScannedVocalStepCell[]): boolean {
  return Array.isArray(cells) && cells.some(isCellActive);
}

function formatSylCase(raw: string, isFirst: boolean): string {
  const trimmed = raw.trim().replace(/-+$/, '').replace(/[’‘]/g, "'");
  if (!trimmed) return '';
  const base = trimmed === trimmed.toUpperCase() && trimmed !== trimmed.toLowerCase() ? trimmed.toLowerCase() : trimmed;
  return isFirst ? base.charAt(0).toUpperCase() + base.slice(1) : base;
}

export function buildStepsAndLyricsFromScannedBlock(
  rawBlock: ScannedVocalPatternBlock, baseA3Midi = 57, timeSignature?: string
): { anacrusisSteps: VocalStepData[]; mainSteps: VocalStepData[]; assignedLyricsText: string; hasAnacrusis: boolean; hasTailBeat: boolean; measuresCount: 1 | 2 | 3 | 4; anacrusisBeats: number } {
  const block = normalizeScannedBlockToCanonical(rawBlock, timeSignature || rawBlock.timeSignature);
  let isFirstSyl = true;
  let lastMidi = 60;
  let lyricsAcc = '';
  const hasAnacrusis = Boolean(block.hasAnacrusis);
  const hasTailBeat = Boolean(block.hasTailBeat);

  const buildArray = (cells: ScannedVocalStepCell[] = [], totalSteps: number): VocalStepData[] => {
    const tripletBeats = collectTripletBeatIndicesFromCells(cells);
    const map = expandCellsToStepMapWithTriplets(cells, totalSteps, tripletBeats);

    return Array.from({ length: totalSteps }, (_, idx) => {
      const beatIdx = Math.floor(idx / 4);
      const subIdx = idx % 4;
      const inTripletBeat = tripletBeats.has(beatIdx);
      if (inTripletBeat && subIdx === 3) {
        return {
          stepIndex: idx, active: false, isTie: false, note: 'C4', midiNumber: 0,
          syllable: '', tripletSlot: 'unused', velocity: 0, decay: 0,
        };
      }
      const tripletSlot = inTripletBeat ? ((subIdx + 1) as 1 | 2 | 3) : undefined;
      const tField = tripletSlot ? { tripletSlot } : {};
      const cell = map.get(idx);
      const rawSyl = (cell?.syllable || '').trim();
      const isTie = Boolean(cell?.isTie || rawSyl === '───' || rawSyl === '---' || rawSyl === '───►');
      const isRestToken = rawSyl === '0' || rawSyl === '𝄽';
      if ((!isTie && !rawSyl && !cell?.pitchKey) || isRestToken) {
        return {
          stepIndex: idx, active: false, isTie: false, note: 'C4', midiNumber: 0,
          syllable: '', ...tField, velocity: 0, decay: 0,
        };
      }
      if (isTie) {
        return {
          stepIndex: idx, active: true, isTie: true, note: '───', midiNumber: lastMidi,
          syllable: '───', ...tField, velocity: 82, decay: 100,
        };
      }
      const octShift = typeof cell?.octaveShift === 'number' ? cell.octaveShift : typeof cell?.octave === 'number' ? cell.octave - 4 : 0;
      const midi = block.rhythmOnlyMode ? 60 : keyboardNoteToMidi(cell?.pitchKey, octShift, baseA3Midi);
      lastMidi = midi;
      const joinsNext = rawSyl.endsWith('-');
      const cleanSyl = formatSylCase(rawSyl, isFirstSyl);
      if (cleanSyl) {
        isFirstSyl = false;
        lyricsAcc += joinsNext ? cleanSyl : `${cleanSyl} `;
      }
      return {
        stepIndex: idx, active: true, isTie: false, note: midiToScientificNote(midi), midiNumber: midi,
        syllable: cleanSyl || 'la', syllableAttack: true, ...tField, velocity: 92, decay: 100,
      };
    });
  };

  const anaTotal = block.anacrusisTotalSteps ?? 8;
  const anacrusisSteps = hasAnacrusis ? buildArray(block.anacrusisCells, anaTotal) : [];
  const measuresCount = Math.max(1, block.measuresCount || 1) as 1 | 2 | 3 | 4;
  const mainCount = measuresCount * 16;
  const baseMain = buildArray(block.mainCells, mainCount);
  const tailSteps = hasTailBeat ? buildArray(block.tailCells, 4).map((s, i) => ({ ...s, stepIndex: mainCount + i })) : [];
  return {
    anacrusisSteps,
    mainSteps: [...baseMain, ...tailSteps],
    assignedLyricsText: block.officialLyricsText?.trim() || lyricsAcc.trim().replace(/\s{2,}/g, ' '),
    hasAnacrusis,
    hasTailBeat,
    measuresCount,
    anacrusisBeats: hasAnacrusis ? (block.anacrusisBeatsCount ?? 2) : 0,
  };
}

export function convertVocalPaperScanToProject(
  currentProject: ToadaProject, scanResult: VocalPaperBatchScanResult, targetConfig?: Partial<VocalPaperImportTargetConfig>, organizadorDoc?: any
): ToadaProject {
  const bpm = Number(targetConfig?.bpm || scanResult.bpm || currentProject.bpm || 88);
  const timeSignature = targetConfig?.timeSignature || scanResult.timeSignature || currentProject.timeSignature || '4/4';
  const title = (targetConfig?.title || scanResult.title || currentProject.title || 'Toada Manuscrit').trim();
  const refDoc = organizadorDoc || currentProject.toadaMeta;
  const mergedPatterns = mergeMultiLineScannedBlocks(scanResult.patterns || [], timeSignature);
  const alignedPatterns = refDoc ? alignScannedPatternsWithOrganizadorLyrics(mergedPatterns, refDoc) : mergedPatterns;
  const blockMap = new Map<string, { block: ScannedVocalPatternBlock; cardIdx: number }>();
  alignedPatterns.forEach((b, idx) => blockMap.set(b.code.trim().toUpperCase(), { block: b, cardIdx: idx }));

  const createdPatterns: VocalPatternItem[] = [];
  const roleInstanceMap = new Map<string, VocalPatternItem>();
  const getOrCreatePattern = (code: string, role: VocalRole, isTutti = false): VocalPatternItem | null => {
    const normCode = code.trim().toUpperCase();
    const key = `${normCode}_${role}`;
    if (roleInstanceMap.has(key)) return roleInstanceMap.get(key)!;
    const entry = blockMap.get(normCode);
    if (!entry) return null;
    const { block, cardIdx } = entry;
    const { anacrusisSteps: rawAna, mainSteps: rawMain, assignedLyricsText, hasAnacrusis, hasTailBeat, measuresCount, anacrusisBeats } =
      buildStepsAndLyricsFromScannedBlock(block, 57, timeSignature);
    const refMidis = currentProject.patterns[cardIdx]?.referenceMidiNotes;
    const combined = block.rhythmOnlyMode && refMidis?.length ? alignStepsWithReferenceMidiNotes({ steps: [...rawAna, ...rawMain], referenceMidiNotes: refMidis }) : null;
    const anacrusisSteps = combined ? combined.slice(0, rawAna.length) : rawAna;
    const mainSteps = combined ? combined.slice(rawAna.length) : rawMain;
    const pat = createDefaultVocalPattern(role, block.name || `${normCode} (${role === 'puxador' ? 'Pux' : 'Cor'})`, measuresCount, bpm, 'C4');
    Object.assign(pat, {
      cardIndex: cardIdx, measuresCount, hasAnacrusis, anacrusisBeats, hasTailBeat, exitBeat: hasTailBeat ? 1 : undefined,
      foldNotesView: Boolean(block.rhythmOnlyMode && !combined), referenceMidiNotes: refMidis, anacrusisSteps, mainSteps,
      assignedLyricsText: assignedLyricsText || block.name || normCode, isMidiInitialized: true, midiLocked: true,
      stepStatus: { recorded: false, trimmed: false, rhythmValidated: true, notesValidated: Boolean(!block.rhythmOnlyMode || combined), variantsReady: false },
    });
    pat.rawLineCode = buildOrganizadorLineFromSteps(pat, { isTutti });
    pat.timeAnchors = extractTimeAnchors(pat.rawLineCode.replace(/^\*+|\*+$/g, ''), 4, !hasAnacrusis, 2).timeAnchors;
    createdPatterns.push(pat);
    roleInstanceMap.set(key, pat);
    return pat;
  };

  const slots: ToadaArrangementSlot[] = [];
  const normSeq = (c?: string | null) => (!c || ['X', '-', '—', '_'].includes(c.trim().toUpperCase()) ? null : c.trim().toUpperCase());
  if (scanResult.sequenceColumns.length > 0) {
    scanResult.sequenceColumns.forEach((col, i) => {
      const pCode = normSeq(col.puxCode);
      const cCode = normSeq(col.corCode);
      if (!pCode && !cCode) {
        const prev = slots[slots.length - 1];
        if (prev && !prev.puxadorPatternId && !prev.coroPatternId) prev.advanceMeasures = (prev.advanceMeasures || 1) + 1;
        else slots.push({ slotId: `slot-pause-${i + 1}`, puxadorPatternId: null, coroPatternId: null, advanceMeasures: 1 });
        return;
      }
      const isUnison = Boolean(pCode && cCode && pCode === cCode);
      const puxPat = pCode ? getOrCreatePattern(pCode, 'puxador', isUnison) : null;
      const corPat = cCode ? getOrCreatePattern(cCode, 'coro', isUnison) : null;
      if (isUnison && puxPat && corPat) corPat.linkedSourcePatternId = puxPat.id;
      slots.push({ slotId: `slot-seq-${i + 1}`, puxadorPatternId: puxPat?.id || null, coroPatternId: corPat?.id || null, advanceMeasures: Math.max(puxPat?.measuresCount || 1, corPat?.measuresCount || 1) });
    });
  } else {
    alignedPatterns.forEach((b, idx) => {
      const pat = getOrCreatePattern(b.code, 'puxador', false);
      if (pat) slots.push({ slotId: `slot-auto-${idx + 1}`, puxadorPatternId: pat.id, coroPatternId: null, advanceMeasures: pat.measuresCount });
    });
  }

  const nextProj: ToadaProject = {
    ...currentProject, id: resolveCanonicalToadaPackId(currentProject, refDoc), title, bpm, timeSignature,
    patterns: createdPatterns.length > 0 ? createdPatterns : currentProject.patterns,
    slots: slots.length > 0 ? slots : currentProject.slots,
    activePatternId: createdPatterns[0]?.id || currentProject.activePatternId,
    sequenciadorExportMode: alignedPatterns.some((p) => !p.rhythmOnlyMode) ? 'full_notes' : 'rhythm_only',
  };
  const parsedSung = parseStoredScaleString(targetConfig?.sungKey || scanResult.sungKey) || { tonic: currentProject.sungScaleRoot || 'C', scaleType: (targetConfig?.scaleMode || scanResult.scaleMode || 'major') as any };
  const parsedTroupe = parseStoredScaleString(targetConfig?.troupeKey || scanResult.troupeKey);
  const shiftSt = parsedTroupe ? computeSemitoneDistance(parsedSung.tonic, parsedTroupe.tonic) : (currentProject.transpositionSemitones || 0);
  return applyDualScaleToProject(nextProj, parsedSung.tonic, parsedSung.scaleType, shiftSt, 'C4', 'fr');
}
