/**
 * usePuxadorProfileStore.ts
 * Store global isolé des profils d'empreinte vocale par Puxador (« Qui chante ? »).
 * Gère le profil personnel par défaut, la Voix neutre en lecture seule et les profils nommés.
 */
import { useSyncExternalStore } from 'react';
import { PUXADOR_PROFILE_IDS, type PuxadorVocalProfile } from '../types/puxadorVocalProfile.types';
import {
  clearPuxadorProfilesLocalStorage,
  createNamedPuxadorProfile,
  loadPuxadorProfilesFromLocal,
  resetPuxadorProfileBiases,
  sanitizePuxadorProfile,
  savePuxadorProfilesToLocal,
  syncPuxadorProfilesToCloud,
} from './puxadorProfileStorage';

export interface PuxadorProfileStoreState {
  profiles: PuxadorVocalProfile[];
  activeProfileId: string;
  getActiveProfile: () => PuxadorVocalProfile;
  selectProfile: (id: string) => void;
  createProfile: (name: string) => PuxadorVocalProfile;
  renameProfile: (id: string, nextName: string) => void;
  deleteProfile: (id: string) => void;
  resetProfileImprint: (id: string) => PuxadorVocalProfile | null;
  commitLearnedProfile: (updated: PuxadorVocalProfile) => PuxadorVocalProfile;
  resetStoreForTesting: () => void;
}

const listeners = new Set<() => void>();
const notify = (): void => {
  listeners.forEach((fn) => fn());
};
const subscribe = (cb: () => void): (() => void) => {
  listeners.add(cb);
  return () => listeners.delete(cb);
};

function persistAndSync(profiles: PuxadorVocalProfile[], activeProfileId: string): void {
  savePuxadorProfilesToLocal(profiles, activeProfileId);
  void syncPuxadorProfilesToCloud(profiles, activeProfileId);
}

const initialPayload = loadPuxadorProfilesFromLocal();

let state: PuxadorProfileStoreState = {
  profiles: initialPayload.profiles,
  activeProfileId: initialPayload.activeProfileId,

  getActiveProfile: () => {
    return (
      state.profiles.find((p) => p.id === state.activeProfileId) ??
      state.profiles.find((p) => p.id === PUXADOR_PROFILE_IDS.PERSONAL) ??
      state.profiles[0]
    );
  },

  selectProfile: (id) => {
    if (!state.profiles.some((p) => p.id === id) || state.activeProfileId === id) {
      return;
    }
    state = { ...state, activeProfileId: id };
    persistAndSync(state.profiles, state.activeProfileId);
    notify();
  },

  createProfile: (name) => {
    const created = createNamedPuxadorProfile(name);
    const nextProfiles = [...state.profiles.filter((p) => !p.isNeutral), created, ...state.profiles.filter((p) => p.isNeutral)];
    state = { ...state, profiles: nextProfiles, activeProfileId: created.id };
    persistAndSync(state.profiles, state.activeProfileId);
    notify();
    return created;
  },

  renameProfile: (id, nextName) => {
    const trimmed = nextName.trim();
    if (!trimmed) return;
    const target = state.profiles.find((p) => p.id === id);
    if (!target || target.isNeutral || target.name === trimmed) return;
    const now = Date.now();
    const nextProfiles = state.profiles.map((p) => (p.id === id ? { ...p, name: trimmed, updatedAt: now } : p));
    state = { ...state, profiles: nextProfiles };
    persistAndSync(state.profiles, state.activeProfileId);
    notify();
  },

  deleteProfile: (id) => {
    const target = state.profiles.find((p) => p.id === id);
    if (!target || target.isNeutral || target.isPersonalDefault) return;
    const nextProfiles = state.profiles.filter((p) => p.id !== id);
    const nextActiveId = state.activeProfileId === id ? PUXADOR_PROFILE_IDS.PERSONAL : state.activeProfileId;
    state = { ...state, profiles: nextProfiles, activeProfileId: nextActiveId };
    persistAndSync(state.profiles, state.activeProfileId);
    notify();
  },

  resetProfileImprint: (id) => {
    const target = state.profiles.find((p) => p.id === id);
    if (!target || target.isNeutral) return null;
    const resetted = resetPuxadorProfileBiases(target);
    const nextProfiles = state.profiles.map((p) => (p.id === id ? resetted : p));
    state = { ...state, profiles: nextProfiles };
    persistAndSync(state.profiles, state.activeProfileId);
    notify();
    return resetted;
  },

  commitLearnedProfile: (updated) => {
    const current = state.profiles.find((p) => p.id === updated.id);
    if (!current || current.isNeutral || updated.isNeutral) {
      return current ?? state.getActiveProfile();
    }
    const clean = sanitizePuxadorProfile(updated);
    const nextProfiles = state.profiles.map((p) => (p.id === clean.id ? clean : p));
    state = { ...state, profiles: nextProfiles };
    persistAndSync(state.profiles, state.activeProfileId);
    notify();
    return clean;
  },

  resetStoreForTesting: () => {
    clearPuxadorProfilesLocalStorage();
    const fresh = loadPuxadorProfilesFromLocal();
    state = { ...state, profiles: fresh.profiles, activeProfileId: fresh.activeProfileId };
    notify();
  },
};

export function usePuxadorProfileStore<T = PuxadorProfileStoreState>(
  selector?: (s: PuxadorProfileStoreState) => T
): T {
  return useSyncExternalStore(subscribe, () => (selector ? selector(state) : (state as unknown as T)));
}

usePuxadorProfileStore.getState = () => state;
