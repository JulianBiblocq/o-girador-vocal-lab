/**
 * cloudCabineBackingsFilters.ts
 * Fonctions pures de filtrage multi-tenant et de normalisation pour les accompagnements Cloud
 * (`presets` et `sections`) utilisés par la Cabine Cantador.
 */
import { sanitizePitchHz } from '../utils/pitchHzContract';

export interface CloudBackingRawEntry {
  id: string;
  data: Record<string, any>;
}

export interface CloudPresetBackingItem {
  id: string;
  name: string;
  bpm: number;
  timeSignature: string;
  referencePitchHz: number;
  baqueAudioUrl: string | null;
  fullMixAudioUrl: string | null;
  baqueStoragePath: string | null;
  storagePath: string | null;
  hasBothStems: boolean;
  hasVocalTracks: boolean;
  groupId: string | null;
  updatedAt: number;
}

export interface CloudSectionBackingItem {
  id: string;
  name: string;
  bpm: number;
  timeSignature: string;
  measureCount: number;
  musicalDurationSec?: number;
  tailDurationSec?: number;
  audioUrl: string;
  storagePath: string | null;
  groupId: string | null;
  updatedAt: number;
}

function toCleanString(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function toValidBpm(value: unknown): number {
  const num = Number(value);
  return Number.isFinite(num) && num >= 30 && num <= 260 ? Math.round(num) : 96;
}

function toTimestampMs(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (value && typeof value === 'object' && typeof (value as { toMillis?: () => number }).toMillis === 'function') {
    try {
      return Number((value as { toMillis: () => number }).toMillis()) || 0;
    } catch {
      return 0;
    }
  }
  return 0;
}

/**
 * Contrôle strict d'isolation multi-tenant pour tout document `/presets` ou `/sections`.
 * Rejette toute ressource privée appartenant à un tiers ou dépourvue de `groupId` correspondant.
 */
export function isAuthorizedCloudBackingDoc(
  rawDoc: Record<string, any> | null | undefined,
  activeGroupId: string | null | undefined,
  currentUid: string | null | undefined
): boolean {
  if (!rawDoc || typeof rawDoc !== 'object') return false;

  const visibility = String(rawDoc.visibility || '').trim().toLowerCase();
  if (visibility === 'public' || visibility === 'admin_global' || rawDoc.isPublic === true) {
    return true;
  }

  const uid = String(currentUid || '').trim();
  const docOwner = String(rawDoc.ownerId || rawDoc.mestreId || rawDoc.userId || '').trim();
  if (uid && docOwner && docOwner === uid) {
    return true;
  }

  const normalizedActiveGroup = String(activeGroupId || '').trim().toLowerCase();
  const normalizedDocGroup = String(rawDoc.groupId || '').trim().toLowerCase();
  if (normalizedActiveGroup && normalizedDocGroup && normalizedDocGroup === normalizedActiveGroup) {
    return true;
  }

  return false;
}

export function filterAuthorizedCloudPresets(
  entries: CloudBackingRawEntry[],
  activeGroupId: string | null | undefined,
  currentUid: string | null | undefined
): CloudPresetBackingItem[] {
  const seenIds = new Set<string>();
  const items: CloudPresetBackingItem[] = [];

  for (const entry of entries) {
    if (!entry?.id || seenIds.has(entry.id)) continue;
    const raw = entry.data || {};
    const name = String(raw.name || raw.title || raw.metadata?.toada || entry.id).trim();
    if (/^test_e2e_/i.test(name)) continue;
    if (!isAuthorizedCloudBackingDoc(raw, activeGroupId, currentUid)) continue;

    const baqueAudioUrl = toCleanString(raw.baqueAudioUrl);
    const fullMixAudioUrl = toCleanString(raw.audioUrl);
    if (!baqueAudioUrl && !fullMixAudioUrl) continue;

    seenIds.add(entry.id);
    items.push({
      id: entry.id,
      name,
      bpm: toValidBpm(raw.bpm ?? raw.metadata?.officialBpm),
      timeSignature: toCleanString(raw.timeSignature) || '4/4',
      referencePitchHz: sanitizePitchHz(raw.referencePitchHz ?? raw.metadata?.referencePitchHz),
      baqueAudioUrl,
      fullMixAudioUrl,
      baqueStoragePath: toCleanString(raw.baqueStoragePath),
      storagePath: toCleanString(raw.storagePath),
      hasBothStems: Boolean(baqueAudioUrl && fullMixAudioUrl && baqueAudioUrl !== fullMixAudioUrl),
      hasVocalTracks: Boolean(raw.hasVocalTracks || raw.toadaPackId),
      groupId: toCleanString(raw.groupId)?.toLowerCase() ?? null,
      updatedAt: toTimestampMs(raw.updatedAt ?? raw.createdAt),
    });
  }

  return items.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0) || a.name.localeCompare(b.name));
}

export function filterAuthorizedCloudSections(
  entries: CloudBackingRawEntry[],
  activeGroupId: string | null | undefined,
  currentUid: string | null | undefined
): CloudSectionBackingItem[] {
  const seenIds = new Set<string>();
  const items: CloudSectionBackingItem[] = [];

  for (const entry of entries) {
    if (!entry?.id || seenIds.has(entry.id)) continue;
    const raw = entry.data || {};
    const name = String(raw.name || raw.title || entry.id).trim();
    if (/^test_e2e_/i.test(name)) continue;
    if (!isAuthorizedCloudBackingDoc(raw, activeGroupId, currentUid)) continue;

    const audioUrl = toCleanString(raw.audioUrl);
    if (!audioUrl) continue;

    const rawMusical = Number(raw.musicalDurationSec);
    const rawTail = Number(raw.tailDurationSec);
    const rawMeasures = Number(raw.measureCount ?? raw.measuresCount);
    seenIds.add(entry.id);
    items.push({
      id: entry.id,
      name,
      bpm: toValidBpm(raw.bpm),
      timeSignature: toCleanString(raw.timeSignature) || '4/4',
      measureCount: Number.isFinite(rawMeasures) && rawMeasures > 0 ? Math.round(rawMeasures) : 2,
      musicalDurationSec: Number.isFinite(rawMusical) && rawMusical > 0.05 ? rawMusical : undefined,
      tailDurationSec: Number.isFinite(rawTail) && rawTail >= 0 ? rawTail : undefined,
      audioUrl,
      storagePath: toCleanString(raw.storagePath),
      groupId: toCleanString(raw.groupId)?.toLowerCase() ?? null,
      updatedAt: toTimestampMs(raw.updatedAt ?? raw.createdAt),
    });
  }

  return items.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0) || a.name.localeCompare(b.name));
}
