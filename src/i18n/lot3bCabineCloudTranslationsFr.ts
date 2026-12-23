/**
 * lot3bCabineCloudTranslationsFr.ts
 * Traductions françaises pour le Lot 3B (Toasts Cordel, Cabine Cloud, Boucles & Aller-Retour Sequenciador).
 */
import type { Lot3bCabineCloudTranslations } from './lot3bCabineCloudTranslations.types';

export const lot3bCabineCloudTranslationsFr: Lot3bCabineCloudTranslations = {
  toastCloseLabel: 'Fermer la notification',
  navReopenSequenciadorBtn: 'Rouvrir dans Sequenciador',
  navReopenSequenciadorTitle: 'Rouvrir ce morceau directement dans Sequenciador via SSO',
  backingCloudBtn: 'Cloud Sequenciador',
  backingCloudBtnTitle: 'Charger un morceau complet ou une boucle d’atelier depuis le Cloud Sequenciador',
  backingStemBaque: 'Percussions seules',
  backingStemFullMix: 'Mix témoin',
  cloudBackingModalTitle: 'Accompagnement Cloud — Sequenciador',
  cloudBackingTabPresets: 'Morceaux Sequenciador',
  cloudBackingTabSections: "Boucles d'atelier",
  cloudBackingSearchPlaceholder: 'Rechercher un morceau ou une boucle…',
  cloudBackingLoading: 'Chargement depuis le Cloud…',
  cloudBackingRefreshBtn: 'Actualiser',
  cloudBackingEmptyPresets: 'Aucun morceau Sequenciador avec audio Cloud trouvé pour votre groupe.',
  cloudBackingEmptySections: "Aucune boucle d'atelier avec audio Cloud trouvée pour votre groupe.",
  cloudBackingLoadBtn: 'Charger',
  cloudBackingActiveBadge: 'Actif',
  cloudBackingPresetsNoteTitle: 'Piste percussions automatique (Double Bounce)',
  cloudBackingPresetsNoteBody:
    'Cantador charge automatiquement la piste percussions seules (baqueAudioUrl) lorsqu’elle est disponible, ou à défaut le dernier bounce Cloud du morceau dans Sequenciador. Si un ancien bounce unique contient déjà une voix, relancez une sauvegarde avec bounce dans Sequenciador pour séparer ou mettre à jour l’accompagnement percussif.',
  cloudBackingSectionsNoteTitle: 'Boucles continues avec résonance naturelle',
  cloudBackingSectionsNoteBody:
    'Les sections enregistrées dans Sequenciador démarrent juste après la mesure de précompte et tournent en boucle continue sur la barre de mesure, tout en laissant résonner naturellement les peaux et cloches par-dessus le Temps 1 suivant.',
  cloudBackingLoadedToast: 'Accompagnement « {name} » chargé en cabine ({bpm} BPM).',
  cloudBackingLoadErrorToast: 'Impossible de charger l’audio Cloud : {err}',
  cloudBackingFetchError: 'Erreur de lecture du catalogue Cloud Sequenciador.',
  cloudBackingVocalBadge: 'Avec voix',
  deepLinkUnsavedPresetToast:
    'Le rythme en cours dans Sequenciador n’était pas encore sauvegardé dans le Cloud : aucun Baque n’a été pré-chargé.',
  deepLinkPresetLoadedWithBackingToast:
    'Morceau « {name} » relié à Sequenciador avec accompagnement Cloud ({stem}).',
  deepLinkPresetLoadedToast:
    'Morceau « {name} » relié à Sequenciador ({bpm} BPM).',
  deepLinkPresetUnauthorizedToast:
    'Accès refusé ou morceau Sequenciador introuvable pour votre groupe.',
};
