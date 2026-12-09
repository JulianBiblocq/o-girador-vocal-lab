/**
 * puxadorProfileStorage.ts
 * Persistance locale immédiate et synchronisation Cloud légère des profils Puxador
 * (zéro import Firebase statique pour compatibilité Worker/Node).
 */
import { PUXADOR_PROFILE_IDS, type PuxadorVocalProfile } from '../types/puxadorVocalProfile.types';
import {
  createNamedPuxadorProfile,
  createNeutralProfile,
  createPersonalDefaultProfile,
  hasActiveProfileBiases,
  resetPuxadorProfileBiases,
  sanitizePuxadorProfile,
} from './puxadorProfileDefaults';

export {
  createNamedPuxadorProfile,
  createNeutralProfile,
  createPersonalDefaultProfile,
  hasActiveProfileBiases,
  resetPuxadorProfileBiases,
  sanitizePuxadorProfile,
};

const STORAGE_KEY = 'o_girador_puxador_vocal_profiles_v1';

interface StoredProfilesPayload {
  activeProfileId: string;
  profiles: PuxadorVocalProfile[];
}

let memoryFallbackPayload: StoredProfilesPayload | null = null;

function normalizePayload(raw: any): StoredProfilesPayload {
  const list: PuxadorVocalProfile[] = Array.isArray(raw?.profiles)
    ? raw.profiles.filter((p: any) => p?.id && p?.name).map(sanitizePuxadorProfile)
    : [];
  if (!list.some((p) => p.id === PUXADOR_PROFILE_IDS.PERSONAL)) {
    list.unshift(createPersonalDefaultProfile());
  }
  if (!list.some((p) => p.id === PUXADOR_PROFILE_IDS.NEUTRAL)) {
    list.push(createNeutralProfile());
  }
  const activeId =
    typeof raw?.activeProfileId === 'string' && list.some((p) => p.id === raw.activeProfileId)
      ? raw.activeProfileId
      : PUXADOR_PROFILE_IDS.PERSONAL;
  return { activeProfileId: activeId, profiles: list };
}

export function loadPuxadorProfilesFromLocal(): StoredProfilesPayload {
  if (typeof localStorage === 'undefined') {
    return normalizePayload(memoryFallbackPayload);
  }
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return normalizePayload(raw ? JSON.parse(raw) : null);
  } catch {
    return normalizePayload(null);
  }
}

export function savePuxadorProfilesToLocal(profiles: PuxadorVocalProfile[], activeProfileId: string): void {
  const payload = normalizePayload({ profiles, activeProfileId });
  memoryFallbackPayload = payload;
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  } catch {
    /* quota navigateur dépassé */
  }
}

export function clearPuxadorProfilesLocalStorage(): void {
  memoryFallbackPayload = null;
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      /* ignore */
    }
  }
}

export async function syncPuxadorProfilesToCloud(
  profiles: PuxadorVocalProfile[],
  activeProfileId: string
): Promise<void> {
  if (typeof window === 'undefined' || typeof navigator === 'undefined' || !navigator.onLine) return;
  try {
    const [{ auth, db }, { doc, setDoc }] = await Promise.all([
      import('../firebase/config'),
      import('firebase/firestore'),
    ]);
    const uid = auth.currentUser?.uid;
    if (!uid) return;
    await setDoc(
      doc(db, 'users', uid),
      {
        puxadorVocalProfiles: {
          activeProfileId,
          profiles: profiles.map((p) => ({ ...p, learnedCommitHashes: p.learnedCommitHashes.slice(-40) })),
          updatedAt: Date.now(),
        },
      },
      { merge: true }
    );
  } catch {
    /* synchronisation cloud optionnelle silencieuse */
  }
}
