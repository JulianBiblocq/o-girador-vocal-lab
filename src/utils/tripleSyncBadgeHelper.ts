/**
 * tripleSyncBadgeHelper.ts
 * Construction des badges lisibles (icône, libellé court explicite et info-bulle FR/PT-BR)
 * pour chaque cible du Bilan Triple Sync (Organizador, Banque Vocale Cloud, Sequenciador) (< 105 L utiles).
 */
import type { TripleSyncTargetBadgeInfo, TripleSyncTargetState } from '../types/tripleSync.types';
import { lot11aStudioTriageTranslationsFr } from '../i18n/lot11aStudioTriageTranslationsFr';
import { lot11aStudioTriageTranslationsBr } from '../i18n/lot11aStudioTriageTranslationsBr';

type Dict = typeof lot11aStudioTriageTranslationsFr;

function getDict(language: 'fr' | 'br'): Dict {
  return language === 'br' ? lot11aStudioTriageTranslationsBr : lot11aStudioTriageTranslationsFr;
}

function fmt(template: string, params?: Record<string, string | number>): string {
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (_, k) => (params[k] !== undefined ? String(params[k]) : `{${k}}`));
}

export function buildOrganizadorTargetBadge(params: {
  state: TripleSyncTargetState;
  canSync: boolean;
  isLinked: boolean;
  validatedNotesCount: number;
  totalActivePatterns: number;
  language: 'fr' | 'br';
}): TripleSyncTargetBadgeInfo {
  const d = getDict(params.language);
  const counts = { validated: params.validatedNotesCount, total: params.totalActivePatterns };

  if (!params.canSync) {
    return { tone: 'incomplete', label: d.tripleSyncStateIncomplete, tooltip: d.tripleSyncOrgTipIncomplete };
  }
  if (params.state === 'synced') {
    return { tone: 'synced', label: d.tripleSyncStateSynced, tooltip: fmt(d.tripleSyncOrgTipSynced, counts) };
  }
  if (!params.isLinked) {
    return { tone: 'warning', label: d.tripleSyncBadgeUnlinked, tooltip: d.tripleSyncOrgTipUnlinked };
  }
  if (params.totalActivePatterns > 0 && params.validatedNotesCount < params.totalActivePatterns) {
    return { tone: 'warning', label: d.tripleSyncBadgeNotesToValidate, tooltip: fmt(d.tripleSyncOrgTipNotesToValidate, counts) };
  }
  return { tone: 'ready', label: d.tripleSyncStateReady, tooltip: fmt(d.tripleSyncOrgTipReady, counts) };
}

export function buildVocalPackTargetBadge(params: {
  state: TripleSyncTargetState;
  readyAudioCount: number;
  anchorsReadyCount: number;
  totalActivePatterns: number;
  language: 'fr' | 'br';
}): TripleSyncTargetBadgeInfo {
  const d = getDict(params.language);
  const counts = {
    audio: params.readyAudioCount,
    anchors: params.anchorsReadyCount,
    total: params.totalActivePatterns,
  };

  if (params.totalActivePatterns === 0) {
    return { tone: 'incomplete', label: d.tripleSyncStateIncomplete, tooltip: d.tripleSyncPackTipEmpty };
  }
  if (params.readyAudioCount === 0) {
    return { tone: 'incomplete', label: d.tripleSyncBadgeAudioMissing, tooltip: fmt(d.tripleSyncPackTipAudioMissing, counts) };
  }
  if (params.readyAudioCount < params.totalActivePatterns) {
    return { tone: 'warning', label: d.tripleSyncBadgePartialAudio, tooltip: fmt(d.tripleSyncPackTipPartialAudio, counts) };
  }
  if (params.state === 'synced') {
    return { tone: 'synced', label: d.tripleSyncStateSynced, tooltip: fmt(d.tripleSyncPackTipSynced, counts) };
  }
  return { tone: 'ready', label: d.tripleSyncStateReady, tooltip: fmt(d.tripleSyncPackTipReady, counts) };
}

export function buildSequenciadorTargetBadge(params: {
  state: TripleSyncTargetState;
  isLinked: boolean;
  readyPatternsCount: number;
  totalActivePatterns: number;
  language: 'fr' | 'br';
}): TripleSyncTargetBadgeInfo {
  const d = getDict(params.language);
  const counts = { ready: params.readyPatternsCount, total: params.totalActivePatterns };

  if (params.totalActivePatterns === 0 || params.readyPatternsCount === 0) {
    return { tone: 'incomplete', label: d.tripleSyncStateIncomplete, tooltip: fmt(d.tripleSyncSeqTipEmpty, counts) };
  }
  if (params.state === 'synced') {
    return { tone: 'synced', label: d.tripleSyncStateSynced, tooltip: fmt(d.tripleSyncSeqTipSynced, counts) };
  }
  if (!params.isLinked) {
    return { tone: 'warning', label: d.tripleSyncBadgeUnlinked, tooltip: fmt(d.tripleSyncSeqTipUnlinked, counts) };
  }
  return { tone: 'ready', label: d.tripleSyncStateReady, tooltip: fmt(d.tripleSyncSeqTipReady, counts) };
}
