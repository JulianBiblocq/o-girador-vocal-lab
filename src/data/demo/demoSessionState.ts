/**
 * demoSessionState.ts
 * État en mémoire de la session de démonstration (`?demo=1`) et du profil d'ambitus éphémère.
 * Ne persiste jamais dans IndexedDB ni localStorage afin de préserver les données de l'utilisateur.
 */
import type { VocalProfilePayload } from '../../types/vocalProfile.types';

export const DEMO_TOADA_ID = 'toada-demo-de-norte-a-sul';

const DEMO_AMBITUS_PROFILE: VocalProfilePayload = {
  vocalProfile: {
    lowestSolidNote: 'D3',
    lowestMidi: 50,
    highestSolidNote: 'D4',
    highestMidi: 62,
    comfortCenterNote: 'G3',
    comfortCenterMidi: 55,
    stairsAccuracyPct: 92,
    tessiture: 'tenor',
    rangeSemitones: 12,
    lastEvaluatedAt: '2026-01-01T12:00:00.000Z',
    sourceApp: 'o-girador-vocal-lab',
  },
};

function readInitialDemoUrlFlag(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const raw = new URLSearchParams(window.location.search).get('demo');
    return raw === '1' || raw === 'true';
  } catch {
    return false;
  }
}

let demoSessionActive = readInitialDemoUrlFlag();

/** Indique si la session courante a été ouverte en mode démonstration non persistant (`?demo=1`). */
export function isDemoSessionActive(): boolean {
  return demoSessionActive;
}

/** Active ou désactive explicitement l'isolation mémoire de la session de démonstration. */
export function setDemoSessionActive(active: boolean): void {
  demoSessionActive = active;
}

/** Indique si le paramètre d'URL `?demo=1` est présent dans la barre d'adresse courante. */
export function hasDemoUrlParam(): boolean {
  return readInitialDemoUrlFlag();
}

/**
 * Retourne un profil d'ambitus de démonstration en mémoire (`D3 → D4`, centre `G3`)
 * uniquement lorsque `?demo=1` est actif, sans jamais écrire dans `localStorage`.
 */
export function getInMemoryDemoVocalProfile(): VocalProfilePayload | null {
  if (!demoSessionActive) return null;
  return {
    vocalProfile: { ...DEMO_AMBITUS_PROFILE.vocalProfile },
  };
}
