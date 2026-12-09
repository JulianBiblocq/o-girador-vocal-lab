/**
 * tripleSync.types.ts
 * Contrats de typage pour le Bilan Triple Sync (Organizador, Banque Vocale Cloud, Sequenciador) (< 45 L utiles).
 */
import type { SequenciadorExportMode } from './toadaProject.types';

export type TripleSyncTargetState = 'synced' | 'ready' | 'incomplete';

export type TripleSyncBadgeTone = 'synced' | 'ready' | 'warning' | 'incomplete';

export interface TripleSyncTargetBadgeInfo {
  tone: TripleSyncBadgeTone;
  label: string;
  tooltip: string;
}

export interface TripleSyncStatusSummary {
  organizador: {
    state: TripleSyncTargetState;
    badge: TripleSyncTargetBadgeInfo;
    documentId: string | null;
    isLinked: boolean;
    hasLyrics: boolean;
    validatedNotesCount: number;
    totalActivePatterns: number;
    grammarVersion: number;
    troupeKey: string;
    officialBpm: number;
    canSync: boolean;
  };
  vocalPack: {
    state: TripleSyncTargetState;
    badge: TripleSyncTargetBadgeInfo;
    packId: string;
    readyAudioCount: number;
    notesReadyCount: number;
    anchorsReadyCount: number;
    totalActivePatterns: number;
    hasPublishedUrl: boolean;
    canPublish: boolean;
  };
  sequenciador: {
    state: TripleSyncTargetState;
    badge: TripleSyncTargetBadgeInfo;
    linkedPresetId: string | null;
    isLinked: boolean;
    isMasterDriven: boolean;
    exportMode: SequenciadorExportMode;
    readyPatternsCount: number;
    totalActivePatterns: number;
    canSyncDirect: boolean;
  };
}
