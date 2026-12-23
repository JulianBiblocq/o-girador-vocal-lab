/**
 * cloudBackingAudioLoader.ts
 * Téléchargement et décodage AudioBuffer des accompagnements Cloud (presets et boucles /sections)
 * avec priorité Firebase Storage `getBytes`, repli `fetch`, et cache RAM borné (zéro IndexedDB).
 */
import { getBytes, ref } from 'firebase/storage';
import { getSharedAudioContext } from '../audio/sharedAudioContext';
import {
  getActiveBackingTrack,
  setActiveBackingTrack,
  type BackingTrackData,
  type BackingTrackSourceKind,
  type BackingTrackStemKind,
} from '../utils/backingTrackStorage';
import { storage } from './firebaseClient';
import {
  clearCloudBackingAudioCache,
  extractAnyStoragePath,
  getCachedCloudBackingBuffer,
  mixAudioBufferToMonoPcm,
  storeCloudBackingBuffer,
} from './cloudBackingAudioHelpers';

export { clearCloudBackingAudioCache, extractAnyStoragePath, mixAudioBufferToMonoPcm };

async function fetchRawAudioBytes(
  storagePathOrUrl: string | null | undefined,
  fallbackUrl?: string | null
): Promise<ArrayBuffer> {
  const candidatePath =
    extractAnyStoragePath(storagePathOrUrl) || extractAnyStoragePath(fallbackUrl);

  if (candidatePath) {
    try {
      const bytes = await getBytes(ref(storage, candidatePath));
      return bytes.slice(0);
    } catch (storageErr) {
      if (!fallbackUrl && !/^https?:\/\//i.test(String(storagePathOrUrl || ''))) {
        throw storageErr;
      }
    }
  }

  const httpUrl =
    (fallbackUrl && /^https?:\/\//i.test(fallbackUrl) ? fallbackUrl : null) ||
    (storagePathOrUrl && /^https?:\/\//i.test(storagePathOrUrl) ? storagePathOrUrl : null);

  if (!httpUrl) {
    throw new Error('URL audio Cloud introuvable.');
  }

  const response = await fetch(httpUrl);
  if (!response.ok) {
    throw new Error(`HTTP ${response.status} lors du chargement audio Cloud.`);
  }
  return response.arrayBuffer();
}

export async function loadCloudBackingAudioBuffer(
  storagePathOrUrl: string | null | undefined,
  fallbackUrl?: string | null
): Promise<AudioBuffer> {
  const cacheKey = String(storagePathOrUrl || fallbackUrl || '').trim();
  if (!cacheKey) {
    throw new Error('Référence audio Cloud vide.');
  }
  const cached = getCachedCloudBackingBuffer(cacheKey);
  if (cached) {
    return cached;
  }

  const rawBytes = await fetchRawAudioBytes(storagePathOrUrl, fallbackUrl);
  const ctx = await getSharedAudioContext();
  const decoded = await ctx.decodeAudioData(rawBytes.slice(0));
  storeCloudBackingBuffer(cacheKey, decoded);
  if (fallbackUrl && fallbackUrl !== cacheKey) {
    storeCloudBackingBuffer(fallbackUrl, decoded);
  }
  return decoded;
}

export interface LoadCloudBackingTrackParams {
  projectId: string;
  sourceKind: Exclude<BackingTrackSourceKind, 'local'>;
  cloudSourceId: string;
  fileName: string;
  storagePath?: string | null;
  audioUrl?: string | null;
  referenceBpm: number;
  isLoop?: boolean;
  musicalDurationSec?: number;
  tailDurationSec?: number;
  selectedStem?: BackingTrackStemKind;
  hasBothStems?: boolean;
  baqueAudioUrl?: string | null;
  fullMixAudioUrl?: string | null;
  baqueStoragePath?: string | null;
  measureCount?: number;
  timeSignature?: string;
}

export async function loadCloudBackingTrackToActive(
  params: LoadCloudBackingTrackParams
): Promise<BackingTrackData> {
  const audioBuffer = await loadCloudBackingAudioBuffer(params.storagePath, params.audioUrl);
  const existing = getActiveBackingTrack(params.projectId);
  const isLoop = Boolean(params.isLoop);
  const track: BackingTrackData = {
    projectId: params.projectId,
    fileName: params.fileName,
    pcm: mixAudioBufferToMonoPcm(audioBuffer),
    sampleRate: audioBuffer.sampleRate,
    referenceBpm: params.referenceBpm > 20 ? params.referenceBpm : 88,
    firstDownbeatOffsetSec: 0,
    volume: existing?.volume ?? 0.65,
    enabled: true,
    loopTrack: isLoop,
    sourceKind: params.sourceKind,
    cloudSourceId: params.cloudSourceId,
    isLoop,
    musicalDurationSec: params.musicalDurationSec,
    tailDurationSec: params.tailDurationSec,
    selectedStem: params.selectedStem,
    hasBothStems: params.hasBothStems,
    baqueAudioUrl: params.baqueAudioUrl ?? null,
    fullMixAudioUrl: params.fullMixAudioUrl ?? null,
    baqueStoragePath: params.baqueStoragePath ?? null,
    storagePath: params.storagePath ?? null,
    measureCount: params.measureCount,
    timeSignature: params.timeSignature,
    audioBuffer,
  };
  setActiveBackingTrack(track, params.projectId);
  return track;
}
