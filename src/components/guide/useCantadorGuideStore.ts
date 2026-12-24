/**
 * useCantadorGuideStore.ts
 * Store externe léger (`useSyncExternalStore`) pilotant l'ouverture contextuelle,
 * la recherche plein texte et le deep-link `?guide=1|pole-X|ca-XX` du Guide Interactif Cantador.
 */
import { useSyncExternalStore } from 'react';
import {
  findCantadorGuideCard,
  findPoleIdForGuideCard,
  mapLivretToGuidePole,
  type GuidePoleId,
} from '../../data/guide';
import type { LivretType } from '../../stores/useVocalTransportStore';

const VALID_POLES: readonly GuidePoleId[] = ['panorama', 'pole-1', 'pole-2', 'pole-3', 'pole-4', 'pole-5'];

export interface CantadorGuideState {
  isOpen: boolean;
  activePoleId: GuidePoleId;
  highlightedCardId: string | null;
  searchQuery: string;
  openGuide: (poleId?: GuidePoleId, cardId?: string | null) => void;
  openContextualGuide: (activeLivret: LivretType, isEleve: boolean) => void;
  closeGuide: () => void;
  setActivePoleId: (poleId: GuidePoleId) => void;
  setSearchQuery: (query: string) => void;
}

function readInitialGuideFromUrl(): { isOpen: boolean; poleId: GuidePoleId; cardId: string | null } {
  if (typeof window === 'undefined') return { isOpen: false, poleId: 'panorama', cardId: null };
  try {
    const params = new URLSearchParams(window.location.search);
    const raw = (params.get('guide') || '').trim().toLowerCase();
    if (!raw || raw === '0' || raw === 'false') return { isOpen: false, poleId: 'panorama', cardId: null };

    if (VALID_POLES.includes(raw as GuidePoleId)) {
      return { isOpen: true, poleId: raw as GuidePoleId, cardId: null };
    }
    const card = findCantadorGuideCard(raw);
    if (card) {
      return { isOpen: true, poleId: card.poleId, cardId: card.id };
    }
    const livret = (params.get('livret') || '').toLowerCase() as LivretType;
    const isEleve = (params.get('mode') || '').toLowerCase() === 'eleve';
    const contextual = livret || isEleve ? mapLivretToGuidePole(livret || 'treino', isEleve) : 'panorama';
    return { isOpen: true, poleId: contextual, cardId: null };
  } catch {
    return { isOpen: false, poleId: 'panorama', cardId: null };
  }
}

const listeners = new Set<() => void>();
const notify = () => listeners.forEach((fn) => fn());
const subscribe = (cb: () => void) => {
  listeners.add(cb);
  return () => listeners.delete(cb);
};

const initial = readInitialGuideFromUrl();

let guideState: CantadorGuideState = {
  isOpen: initial.isOpen,
  activePoleId: initial.poleId,
  highlightedCardId: initial.cardId,
  searchQuery: '',

  openGuide: (poleId, cardId = null) => {
    const resolvedPole = poleId ?? (cardId ? findPoleIdForGuideCard(cardId) : 'panorama');
    guideState = {
      ...guideState,
      isOpen: true,
      activePoleId: resolvedPole,
      highlightedCardId: cardId,
    };
    notify();
  },

  openContextualGuide: (activeLivret, isEleve) => {
    const contextualPole = mapLivretToGuidePole(activeLivret, isEleve);
    guideState = {
      ...guideState,
      isOpen: true,
      activePoleId: contextualPole,
      highlightedCardId: null,
      searchQuery: '',
    };
    notify();
  },

  closeGuide: () => {
    if (typeof window !== 'undefined' && window.location.search.includes('guide=')) {
      try {
        const url = new URL(window.location.href);
        url.searchParams.delete('guide');
        window.history.replaceState(null, '', url.pathname + url.search + url.hash);
      } catch {
        // Environnement sans historique modifiable
      }
    }
    if (!guideState.isOpen && !guideState.highlightedCardId) return;
    guideState = { ...guideState, isOpen: false, highlightedCardId: null };
    notify();
  },

  setActivePoleId: (activePoleId) => {
    guideState = { ...guideState, activePoleId, highlightedCardId: null };
    notify();
  },

  setSearchQuery: (searchQuery) => {
    guideState = { ...guideState, searchQuery };
    notify();
  },
};

export function useCantadorGuideStore<T = CantadorGuideState>(
  selector?: (s: CantadorGuideState) => T
): T {
  return useSyncExternalStore(subscribe, () =>
    selector ? selector(guideState) : (guideState as unknown as T)
  );
}

useCantadorGuideStore.getState = () => guideState;
