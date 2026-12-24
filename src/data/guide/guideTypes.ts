/**
 * guideTypes.ts
 * Contrat typé du Guide Interactif de Cantador (Panorama + Pôles 1 à 5, fiches `ca-01` à `ca-16`).
 * Compatible avec l'architecture de Sequenciador et la synchronisation `sync:guides` d'Orquestrador.
 */
import type { LivretType } from '../../stores/useVocalTransportStore';

export type GuidePoleId = 'panorama' | 'pole-1' | 'pole-2' | 'pole-3' | 'pole-4' | 'pole-5';
export type GuideLanguage = 'fr' | 'pt';
export type GuideCardLevel = 'studio' | 'practice';
export type GuideMediaKind = 'video' | 'image';
export type GuideDiagramId =
  | 'vocal-grammar-v2'
  | 'cabine-signal-chain'
  | 'treino-ambitus-roda'
  | 'ecosystem-bridges';

export interface LocalizedText {
  readonly fr: string;
  readonly pt: string;
}

export interface LocalizedSteps {
  readonly fr: readonly string[];
  readonly pt: readonly string[];
}

export interface GuideCardMedia {
  readonly kind: GuideMediaKind;
  readonly urlLight: string;
  readonly urlDark: string;
  readonly alt: LocalizedText;
}

export interface GuideActionCard {
  readonly id: string;
  readonly code: string;
  readonly orquestradorId?: string;
  readonly poleId: Exclude<GuidePoleId, 'panorama'>;
  readonly level: GuideCardLevel;
  readonly shortcut?: LocalizedText;
  readonly title: LocalizedText;
  readonly goal: LocalizedText;
  readonly context: LocalizedText;
  readonly steps: LocalizedSteps;
  readonly tip: LocalizedText;
  readonly diagramId?: GuideDiagramId;
  readonly bridgeId?: string;
  readonly bridgeAlias?: string;
  readonly media: GuideCardMedia;
}

export interface GuidePoleDef {
  readonly id: GuidePoleId;
  readonly num: string;
  readonly title: LocalizedText;
  readonly subtitle: LocalizedText;
  readonly cards: readonly GuideActionCard[];
}

export interface GuidePanoramaPillar {
  readonly id: string;
  readonly icon: 'layers' | 'mic' | 'music' | 'cloud';
  readonly title: LocalizedText;
  readonly description: LocalizedText;
}

export interface GuidePanoramaTrack {
  readonly id: 'studio' | 'practice';
  readonly badge: LocalizedText;
  readonly title: LocalizedText;
  readonly points: LocalizedSteps;
}

export interface GuidePanoramaDef {
  readonly promise: LocalizedText;
  readonly pillars: readonly GuidePanoramaPillar[];
  readonly tracks: readonly GuidePanoramaTrack[];
}

/** Construit les chemins médias locaux Jour / Nuit normalisés `/guide/<id>-<light|dark>.<ext>`. */
export function buildCantadorGuideMedia(
  id: string,
  kind: GuideMediaKind,
  altFr: string,
  altPt: string
): GuideCardMedia {
  const ext = kind === 'video' ? 'webm' : 'webp';
  return {
    kind,
    urlLight: `/guide/${id}-light.${ext}`,
    urlDark: `/guide/${id}-dark.${ext}`,
    alt: { fr: altFr, pt: altPt },
  };
}

/** Sélectionne l'URL média correspondant au thème actif (`light` ou `dark`). */
export function resolveGuideMediaUrl(media: GuideCardMedia, theme: 'light' | 'dark'): string {
  return theme === 'dark' ? media.urlDark : media.urlLight;
}

/** Convertit la locale Cantador (`fr` | `br`) en clé du référentiel guide (`fr` | `pt`). */
export function toGuideLanguage(locale: 'fr' | 'br' | 'pt'): GuideLanguage {
  return locale === 'fr' ? 'fr' : 'pt';
}

/** Mappe le Livret actif (ou la vue Élève `?mode=eleve`) vers son Pôle contextuel d'ouverture. */
export function mapLivretToGuidePole(livret: LivretType, isEleve: boolean): GuidePoleId {
  if (isEleve || livret === 'treino') return 'pole-3';
  if (livret === 'structure' || livret === 'prise' || livret === 'calage') return 'pole-1';
  if (livret === 'melodia') return 'pole-2';
  if (livret === 'reglages') return 'pole-5';
  return 'panorama';
}
