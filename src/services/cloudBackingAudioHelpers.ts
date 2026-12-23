/**
 * cloudBackingAudioHelpers.ts
 * Helpers purs pour l'extraction de chemin Firebase Storage, le cache RAM borné et le mixage mono.
 */
const MAX_AUDIO_CACHE_ENTRIES = 12;
const decodedAudioCache = new Map<string, AudioBuffer>();

export function clearCloudBackingAudioCache(): void {
  decodedAudioCache.clear();
}

export function getCachedCloudBackingBuffer(key: string): AudioBuffer | undefined {
  return decodedAudioCache.get(key);
}

export function storeCloudBackingBuffer(key: string, buffer: AudioBuffer): void {
  if (decodedAudioCache.has(key)) {
    decodedAudioCache.delete(key);
  }
  decodedAudioCache.set(key, buffer);
  while (decodedAudioCache.size > MAX_AUDIO_CACHE_ENTRIES) {
    const oldestKey = decodedAudioCache.keys().next().value;
    if (oldestKey === undefined) break;
    decodedAudioCache.delete(oldestKey);
  }
}

export function extractAnyStoragePath(pathOrUrl?: string | null): string | null {
  const raw = String(pathOrUrl || '').trim();
  if (!raw) return null;
  if (!/^https?:\/\//i.test(raw) && !raw.startsWith('blob:') && !raw.startsWith('data:')) {
    return raw.replace(/^\/+/, '');
  }
  try {
    const parsed = new URL(raw);
    const encoded = parsed.pathname.split('/o/')[1];
    if (!encoded) return null;
    const decoded = decodeURIComponent(encoded);
    return decoded || null;
  } catch {
    return null;
  }
}

export function mixAudioBufferToMonoPcm(buffer: AudioBuffer): Float32Array {
  const len = buffer.length;
  if (buffer.numberOfChannels <= 1) {
    const mono = new Float32Array(len);
    mono.set(buffer.getChannelData(0));
    return mono;
  }
  const ch0 = buffer.getChannelData(0);
  const ch1 = buffer.getChannelData(1);
  const mixed = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    mixed[i] = 0.5 * (ch0[i] + ch1[i]);
  }
  return mixed;
}
