/**
 * scaleTuningTranslationsBr.ts
 * Traduções em português do Brasil para o painel de Tonalidade e Afinação Vocal (Regra 0 estrita).
 */
import type { ScaleTuningTranslations } from './scaleTuningTranslations.types';

export const scaleTuningTranslationsBr: ScaleTuningTranslations = {
  scaleBannerDetectedTitle: 'Tonalidade detectada:',
  scaleBannerActiveTitle: 'Tonalidade ativa:',
  scaleBannerChromaticTitle: 'Modo Cromático livre (sem restrição de escala)',
  scaleBannerTunedCentsInfo: 'Voz afinada ({cents}c) em {hz} Hz',
  scaleBannerNaturalMatchInfo: 'Voz bruta intacta • Piano afinado ({synthCents}c)',
  scaleBannerPhraseTunedInfo: 'Voz afinada ({globalCents}c)',
  scaleBannerRawVoiceInfo: 'Voz bruta sem afinação (0c)',
  scaleBannerRenderModeNaturalBtn: 'Voz bruta (piano afinado)',
  scaleBannerRenderModeTuneVoiceBtn: 'Afinar a voz em {hz} Hz',
  scaleBannerRenderModeNaturalTitle: 'Manter a voz gravada 100 % intacta e afinar o piano guia e os acordes no diapasão natural do canto',
  scaleBannerRenderModeTuneVoiceTitle: 'Aplicar afinação vocal contínua para alinhar a voz ao diapasão {hz} Hz',
  scaleBannerValidateBtn: 'Validar',
  scaleBannerChromaticBtn: 'Cromático livre',
  scaleBannerReLockBtn: 'Reativar escala',
  scaleBannerTuningLabel: 'Afinação voz:',
  scaleBannerRawBtn: '0c Bruto',
  scaleBannerAlternativesLabel: 'Alternativas:',
  scaleBannerChangeToggle: 'Alterar',
  scaleBannerAutoDetectBtn: 'Detectar',
  scaleBannerToolbarBadgeTitle: 'Exibir ou ajustar a tonalidade e a afinação vocal (cents)',
  scaleBannerChromaticBadge: 'Cromático',
};
