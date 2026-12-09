/**
 * tripleSync.types.ts
 * Contrats de typage pour le Bilan Triple Sync (Organizador, Banque Vocale Cloud, Sequenciador) (< 45 L utiles).
 */
import type { SequenciadorExportMode } from './toadaProject.types';

export type TripleSyncTargetState = 'synced' | 'ready' | 'incomplete';

export interface TripleSyncStatusSummary {
  organizador: {
    state: TripleSyncTargetState;
    documentId: string | null;
    isLinked: boolean;
    hasLyrics: boolean;
    grammarVersion: number;
    troupeKey: string;
    officialBpm: number;
    canSync: boolean;
  };
  vocalPack: {
    state: TripleSyncTargetState;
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
    linkedPresetId: string | null;
    isLinked: boolean;
    isMasterDriven: boolean;
    exportMode: SequenciadorExportMode;
    readyPatternsCount: number;
    totalActivePatterns: number;
    canSyncDirect: boolean;
  };
}
