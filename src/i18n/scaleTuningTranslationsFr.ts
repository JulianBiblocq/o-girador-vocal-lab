/**
 * scaleTuningTranslationsFr.ts
 * Traductions françaises du bandeau Tonalité & Accordage Studio (zéro IA, Règle 0 stricte).
 */
import type { ScaleTuningTranslations } from './scaleTuningTranslations.types';

export const scaleTuningTranslationsFr: ScaleTuningTranslations = {
  scaleBannerDetectedTitle: 'Tonalité détectée :',
  scaleBannerActiveTitle: 'Tonalité active :',
  scaleBannerChromaticTitle: 'Mode Chromatique libre (sans contrainte de gamme)',
  scaleBannerTunedCentsInfo: 'Voix accordée ({cents}c) sur {hz} Hz',
  scaleBannerNaturalMatchInfo: 'Voix brute intacte • Piano accordé ({synthCents}c)',
  scaleBannerPhraseTunedInfo: 'Voix accordée ({globalCents}c)',
  scaleBannerRawVoiceInfo: 'Voix brute non accordée (0c)',
  scaleBannerRenderModeNaturalBtn: 'Voix brute (piano accordé)',
  scaleBannerRenderModeTuneVoiceBtn: 'Accorder la voix à {hz} Hz',
  scaleBannerRenderModeNaturalTitle: 'Conserver la voix enregistrée 100 % intacte et accorder le piano témoin et les accords au diapason du chant',
  scaleBannerRenderModeTuneVoiceTitle: 'Appliquer un accordage vocal continu pour aligner la voix sur le diapason {hz} Hz',
  scaleBannerValidateBtn: 'Valider',
  scaleBannerChromaticBtn: 'Chromatique libre',
  scaleBannerReLockBtn: 'Réactiver la gamme',
  scaleBannerTuningLabel: 'Accord voix :',
  scaleBannerRawBtn: '0c Brut',
  scaleBannerAlternativesLabel: 'Alternatives :',
  scaleBannerChangeToggle: 'Modifier',
  scaleBannerAutoDetectBtn: 'Détecter',
  scaleBannerToolbarBadgeTitle: 'Afficher ou ajuster la tonalité et l’accordage vocal (cents)',
  scaleBannerChromaticBadge: 'Chromatique',
};
