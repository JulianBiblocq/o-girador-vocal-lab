/**
 * vocalPaperWorkshop.types.ts
 * Contrat de données de l'Atelier Papier du Chant (Impression A4 Paysage 100 % N&B & Lecture Optique Multi-Photos) (< 120 lignes).
 * Séparation stricte : Patterns neutres (P1..Pn) sur les feuilles de motifs, attribution Pux/Cor sur la Feuille Séquence.
 */
import type { TimeSignatureString } from './vocalPack.types';
import type { ScaleType } from '../audio/scaleQuantizer';

export type VocalSheetType = 'sequence' | 'notes_1m' | 'notes_2m' | 'rhythm_only' | 'instructions' | 'tab_4e';

export type VocalPatternNumberingMode = 'blank' | 'continuous' | 'per_sheet';

export type VocalSheetOpticalCode =
  | 'CHANT-SEQ'
  | 'CHANT-NOTES'
  | 'CHANT-NOTES-1M'
  | 'CHANT-NOTES-2M'
  | 'CHANT-RYTHME'
  | 'CHANT-GUIDE'
  | 'CHANT-TAB-4E';

export type KeyboardOctaveNote =
  | 'G#' | 'G' | 'F#' | 'F' | 'E' | 'D#' | 'Eb' | 'D' | 'C#' | 'C' | 'B' | 'A#' | 'Bb' | 'A';

export interface VocalPaperPrintOptions {
  sheetType: VocalSheetType;
  title?: string;
  bpm?: number;
  timeSignature?: TimeSignatureString;
  sungKey?: string;
  troupeKey?: string;
  scaleMode?: ScaleType;
  patternsCount?: number;
  startPatternNumber?: number;
  patternNumberingMode?: VocalPatternNumberingMode;
  blankPatternLabels?: boolean;
  rhythmMeasuresPerLine?: 1 | 2;
  prefillFromProject?: boolean;
  prefillPatterns?: Array<{ code?: string; lyricsText?: string; referenceMidiNotes?: number[] }>;
}

export interface VocalPaperCartQuantities {
  sequence: number;
  notes: number;
  rhythm: number;
  instructions: number;
  tab4e?: number;
}

export interface ScannedVocalStepCell {
  stepIndex: number;
  durationSteps?: number;
  syllable?: string;
  isTie?: boolean;
  pitchKey?: KeyboardOctaveNote | string;
  octave?: number;
  octaveShift?: number;
  isTriplet?: boolean;
  tripletSlot?: 1 | 2 | 3 | 'unused';
}

export interface ScannedTab4EBeat {
  beatNumber?: number | string | null;
  isTriplet?: boolean;
  subdivisions?: Array<number | string>;
  notes?: string[];
  syllables?: string[];
}

export interface ScannedVocalPatternBlock {
  code: string;
  name?: string;
  officialLyricsText?: string;
  sheetCode: VocalSheetOpticalCode;
  timeSignature?: TimeSignatureString;
  measuresCount?: 1 | 2 | 3 | 4;
  hasAnacrusis?: boolean;
  hasTailBeat?: boolean;
  rhythmOnlyMode: boolean;
  beatNumbers?: Array<number | string | null>;
  tripletBeats?: number[];
  beats?: ScannedTab4EBeat[];
  subdivisionLine?: string;
  notesLine?: string;
  syllablesLine?: string;
  cells?: ScannedVocalStepCell[];
  anacrusisCells?: ScannedVocalStepCell[];
  mainCells: ScannedVocalStepCell[];
  tailCells?: ScannedVocalStepCell[];
}

export interface ScannedSequenceMeasureColumn {
  measureNumber: number;
  puxCode: string | null;
  corCode: string | null;
}

export interface VocalPaperBatchScanResult {
  title?: string;
  bpm?: number;
  timeSignature?: TimeSignatureString;
  sungKey?: string;
  troupeKey?: string;
  scaleMode?: ScaleType;
  sequenceColumns: ScannedSequenceMeasureColumn[];
  patterns: ScannedVocalPatternBlock[];
  detectedSheetCodes: VocalSheetOpticalCode[];
}

export interface VocalPaperPhotoQueueItem {
  id: string;
  fileName: string;
  rawDataUrl: string;
  processedDataUrl: string;
  detectedCornerCount: number;
  detectedOrientation: 'portrait' | 'landscape';
  status: 'ready' | 'scanning' | 'done' | 'error';
  detectedCode?: VocalSheetOpticalCode;
  errorMessage?: string;
}

export interface VocalPaperImportTargetConfig {
  title: string;
  bpm: number;
  timeSignature: TimeSignatureString;
  sungKey: string;
  troupeKey: string;
  scaleMode: ScaleType;
  organizadorDocId: string;
  createNewOrganizadorDoc: boolean;
  sequenciadorPresetId: string;
  syncToOrganizador: boolean;
  syncToSequenciador: boolean;
}
