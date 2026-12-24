/**
 * ambitusStorage.ts
 * Lecture/écriture unifiée du Profil d'Ambitus (`vocal_lab_ambitus_profile_v1`),
 * réhydratation symétrique Cloud `/users/{uid}.vocalProfile` et bornes vocales effectives (< 160 L utiles).
 */
import type { VocalProfilePayload, TessitureType } from '../types/vocalProfile.types';
import type { VocalPatternItem } from '../types/toadaProject.types';
import type { TessituraRange } from '../types/tessitura.types';
import { noteNameToMidi, midiToNoteName, midiToFrequency } from './noteUtils';
import { getInMemoryDemoVocalProfile } from '../data/demo/demoSessionState';

export const AMBITUS_PROFILE_STORAGE_KEY = 'vocal_lab_ambitus_profile_v1';
const LEGACY_STORAGE_KEY = 'o_girador_vocal_profile';

export interface EffectiveVocalBounds {
  minMidi: number; maxMidi: number; comfortMidi: number; minHz: number; maxHz: number; isFromAmbitusTest: boolean;
}

export interface CloudVocalProfileRehydrateResult {
  applied: boolean;
  reason: 'invalid' | 'hydrated_empty_local' | 'cloud_newer' | 'local_newer_or_equal';
  profile: VocalProfilePayload | null;
}

export function determineTessiture(_lowestMidi: number, _highestMidi: number, centerMidi: number): TessitureType {
  if (centerMidi <= 46) return 'basse';
  if (centerMidi <= 52) return 'baryton';
  if (centerMidi <= 57) return 'tenor';
  if (centerMidi <= 62) return 'alto';
  return centerMidi <= 67 ? 'mezzo-soprano' : 'soprano';
}

export function createVocalProfilePayload(lowestMidi: number, highestMidi: number, stairsAccuracyPct?: number, persist = false): VocalProfilePayload {
  const center = Math.round((lowestMidi + highestMidi) / 2), range = Math.max(0, highestMidi - lowestMidi);
  const payload: VocalProfilePayload = {
    vocalProfile: {
      lowestSolidNote: midiToNoteName(lowestMidi), lowestMidi, highestSolidNote: midiToNoteName(highestMidi), highestMidi,
      comfortCenterNote: midiToNoteName(center), comfortCenterMidi: center, stairsAccuracyPct: stairsAccuracyPct ?? 90,
      tessiture: determineTessiture(lowestMidi, highestMidi, center), rangeSemitones: range,
      lastEvaluatedAt: new Date().toISOString(), sourceApp: 'o-girador-vocal-lab',
    },
  };
  if (persist) saveVocalProfile(payload);
  return payload;
}

export function saveVocalProfile(payload: VocalProfilePayload): void {
  try {
    const vp = payload.vocalProfile, low = vp.lowestMidi ?? noteNameToMidi(vp.lowestSolidNote);
    const high = vp.highestMidi ?? noteNameToMidi(vp.highestSolidNote), comfort = vp.comfortCenterMidi ?? noteNameToMidi(vp.comfortCenterNote);
    localStorage.setItem(AMBITUS_PROFILE_STORAGE_KEY, JSON.stringify({ ...payload, minMidi: low, maxMidi: high, comfortMidi: comfort, medianMidi: comfort }));
    localStorage.setItem(LEGACY_STORAGE_KEY, JSON.stringify(payload));
    if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('ogirador-ambitus-updated'));
  } catch {}
}

function readRawAmbitusObject(): any | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(AMBITUS_PROFILE_STORAGE_KEY) || localStorage.getItem(LEGACY_STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch { return null; }
}

function parseProfileTimestampMs(candidate: any): number {
  const raw = candidate?.updatedAt ?? candidate?.lastEvaluatedAt ?? candidate?.vocalProfile?.updatedAt ?? candidate?.vocalProfile?.lastEvaluatedAt;
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (typeof raw === 'string' && raw.trim().length > 0) {
    const parsed = Date.parse(raw);
    if (Number.isFinite(parsed)) return parsed;
  }
  if (raw && typeof raw.toMillis === 'function') {
    const ms = Number(raw.toMillis());
    if (Number.isFinite(ms)) return ms;
  }
  return Number.NaN;
}

function normalizeCloudVocalProfile(cloudRaw: unknown): VocalProfilePayload | null {
  if (!cloudRaw || typeof cloudRaw !== 'object') return null;
  const src: any = (cloudRaw as any).vocalProfile && typeof (cloudRaw as any).vocalProfile === 'object'
    ? (cloudRaw as any).vocalProfile
    : cloudRaw;
  const low = typeof src.lowestMidi === 'number' && Number.isFinite(src.lowestMidi)
    ? Math.round(src.lowestMidi)
    : (typeof src.lowestSolidNote === 'string' ? noteNameToMidi(src.lowestSolidNote) : Number.NaN);
  const high = typeof src.highestMidi === 'number' && Number.isFinite(src.highestMidi)
    ? Math.round(src.highestMidi)
    : (typeof src.highestSolidNote === 'string' ? noteNameToMidi(src.highestSolidNote) : Number.NaN);
  if (!Number.isFinite(low) || !Number.isFinite(high) || high <= low || low < 24 || high > 108) return null;

  const center = typeof src.comfortCenterMidi === 'number' && Number.isFinite(src.comfortCenterMidi)
    ? Math.round(src.comfortCenterMidi)
    : Math.round((low + high) / 2);
  const tsMs = parseProfileTimestampMs(src);
  const lastEvaluatedAt = Number.isFinite(tsMs) ? new Date(tsMs).toISOString() : new Date().toISOString();
  return {
    vocalProfile: {
      lowestSolidNote: typeof src.lowestSolidNote === 'string' && src.lowestSolidNote.trim() ? src.lowestSolidNote.trim() : midiToNoteName(low),
      lowestMidi: low,
      highestSolidNote: typeof src.highestSolidNote === 'string' && src.highestSolidNote.trim() ? src.highestSolidNote.trim() : midiToNoteName(high),
      highestMidi: high,
      comfortCenterNote: typeof src.comfortCenterNote === 'string' && src.comfortCenterNote.trim() ? src.comfortCenterNote.trim() : midiToNoteName(center),
      comfortCenterMidi: center,
      stairsAccuracyPct: typeof src.stairsAccuracyPct === 'number' ? src.stairsAccuracyPct : 90,
      tessiture: src.tessiture || determineTessiture(low, high, center),
      rangeSemitones: Math.max(0, high - low),
      lastEvaluatedAt,
      sourceApp: 'o-girador-vocal-lab',
    },
  };
}

/**
 * Réhydrate le profil d'ambitus depuis `/users/{uid}.vocalProfile` sans jamais écraser
 * une mesure locale plus récente (arbitrage par horodatage `updatedAt` / `lastEvaluatedAt`).
 */
export function rehydrateVocalProfileFromCloud(cloudRaw: unknown): CloudVocalProfileRehydrateResult {
  const normalized = normalizeCloudVocalProfile(cloudRaw);
  if (!normalized) return { applied: false, reason: 'invalid', profile: loadVocalProfile() };

  const localProfile = loadVocalProfile();
  if (!localProfile) {
    saveVocalProfile(normalized);
    return { applied: true, reason: 'hydrated_empty_local', profile: normalized };
  }

  const cloudTs = parseProfileTimestampMs(cloudRaw);
  const localTs = parseProfileTimestampMs(localProfile);
  const isCloudStrictlyNewer =
    (Number.isFinite(cloudTs) && !Number.isFinite(localTs)) ||
    (Number.isFinite(cloudTs) && Number.isFinite(localTs) && cloudTs > localTs);

  if (isCloudStrictlyNewer) {
    saveVocalProfile(normalized);
    return { applied: true, reason: 'cloud_newer', profile: normalized };
  }
  return { applied: false, reason: 'local_newer_or_equal', profile: localProfile };
}

export function hasSavedAmbitusProfile(): boolean {
  const p = readRawAmbitusObject();
  if (!p) return Boolean(getInMemoryDemoVocalProfile());
  const minM = p.minMidi ?? p.lowestMidi ?? p.vocalProfile?.lowestMidi, maxM = p.maxMidi ?? p.highestMidi ?? p.vocalProfile?.highestMidi;
  return typeof minM === 'number' && typeof maxM === 'number' && maxM > minM;
}

export function loadVocalProfile(): VocalProfilePayload | null {
  const p = readRawAmbitusObject();
  if (!p) return getInMemoryDemoVocalProfile();
  if (p.vocalProfile) return p as VocalProfilePayload;
  return typeof p.minMidi === 'number' && typeof p.maxMidi === 'number' ? createVocalProfilePayload(p.minMidi, p.maxMidi, 90, false) : null;
}

export function getEffectiveVocalBounds(projectTessitura?: TessituraRange, referencePitchHz?: number): EffectiveVocalBounds {
  const p = readRawAmbitusObject();
  if (p) {
    const rawMin = p.minMidi ?? p.lowestMidi ?? p.vocalProfile?.lowestMidi, rawMax = p.maxMidi ?? p.highestMidi ?? p.vocalProfile?.highestMidi;
    if (typeof rawMin === 'number' && typeof rawMax === 'number' && rawMax >= rawMin) {
      const comfortMidi = p.comfortMidi ?? p.medianMidi ?? p.vocalProfile?.comfortCenterMidi ?? Math.round((rawMin + rawMax) / 2);
      const minMidi = Math.max(30, rawMin - 2), maxMidi = Math.min(92, rawMax + 2);
      return { minMidi, maxMidi, comfortMidi, minHz: midiToFrequency(minMidi, referencePitchHz), maxHz: midiToFrequency(maxMidi, referencePitchHz), isFromAmbitusTest: true };
    }
  }
  if (projectTessitura && projectTessitura.presetId !== 'libre') {
    const minMidi = projectTessitura.minPitchMidi, maxMidi = projectTessitura.maxPitchMidi, comfortMidi = Math.round((minMidi + maxMidi) / 2);
    return { minMidi, maxMidi, comfortMidi, minHz: midiToFrequency(minMidi, referencePitchHz), maxHz: midiToFrequency(maxMidi, referencePitchHz), isFromAmbitusTest: false };
  }
  // Ambitus vocal humain universel libre [C2 (36) .. C6 (84)] sans pénalité ni repliement d'octave
  return { minMidi: 36, maxMidi: 84, comfortMidi: 60, minHz: midiToFrequency(36, referencePitchHz), maxHz: midiToFrequency(84, referencePitchHz), isFromAmbitusTest: false };
}

/**
 * Indique si l'utilisateur a verrouillé une tessiture explicite (profil Ambitus testé ou preset Grave/Médium/Aigu/Custom).
 */
export function hasRestrictiveVocalBounds(
  projectTessitura?: TessituraRange,
  vocalBounds?: Partial<EffectiveVocalBounds>
): boolean {
  if (vocalBounds?.isFromAmbitusTest) return true;
  if (projectTessitura && projectTessitura.presetId !== 'libre') return true;
  if (hasSavedAmbitusProfile()) return true;
  if (typeof vocalBounds?.minMidi === 'number' && vocalBounds.minMidi > 36) return true;
  if (typeof vocalBounds?.maxMidi === 'number' && vocalBounds.maxMidi < 84) return true;
  return false;
}

export function analyzeToadaCompatibility(payload: VocalProfilePayload, patterns: VocalPatternItem[]) {
  let minMidi = 127, maxMidi = 0;
  patterns.forEach((pat) => [...(pat.anacrusisSteps || []), ...(pat.mainSteps || [])].forEach((s) => {
    if (s.active && s.note !== '───') { const m = s.midiNumber || noteNameToMidi(s.note); if (m < minMidi) minMidi = m; if (m > maxMidi) maxMidi = m; }
  }));
  if (minMidi > maxMidi) return { isCompatible: true, suggestedTranspositionSemitones: 0, minMidi: 60, maxMidi: 60 };
  const uLow = noteNameToMidi(payload.vocalProfile.lowestSolidNote), uHigh = noteNameToMidi(payload.vocalProfile.highestSolidNote);
  const uCenter = noteNameToMidi(payload.vocalProfile.comfortCenterNote), tCenter = Math.round((minMidi + maxMidi) / 2), isCompatible = minMidi >= uLow && maxMidi <= uHigh;
  return { isCompatible, suggestedTranspositionSemitones: isCompatible ? 0 : (uCenter - tCenter), minMidi, maxMidi };
}
