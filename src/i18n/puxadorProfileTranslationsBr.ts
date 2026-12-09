/**
 * puxadorProfileTranslationsBr.ts
 * Dictionnaire portugais brésilien pour l'Impressão vocal do Puxador et la Calibração vocal adaptativa.
 */
import type { PuxadorProfileTranslations } from './puxadorProfileTranslations.types';

export const puxadorProfileTranslationsBr: PuxadorProfileTranslations = {
  puxadorStampTitle: 'Quem canta? Selecionar a Impressão vocal do Puxador (Calibração vocal adaptativa)',
  puxadorPopoverTitle: 'Quem canta?',
  puxadorAdaptiveLabel: 'Calibração vocal adaptativa',
  puxadorNeutralLabel: 'Voz neutra (sem adaptação)',
  puxadorPersonalDefaultName: 'Minha impressão vocal',
  puxadorLearnedCount: '{count} frases',
  puxadorNeutralReadOnlyHint: 'Modo neutro fixo: nenhuma memorização entre frases.',
  puxadorNewProfilePlaceholder: 'Nome do Puxador...',
  puxadorAddProfileBtn: 'Criar',
  puxadorDeleteProfileTitle: 'Excluir este perfil vocal',
  puxadorResetImprintBtn: 'Redefinir impressão',
  puxadorResetImprintToast: 'Impressão vocal redefinida para {name}',
  puxadorAxisTimbreLabel: 'Timbre',
  puxadorAxisAttackBreathLabel: 'Ataque e Sopro',
  puxadorAxisDictionLabel: 'Dicção',
  puxadorAxisGrooveLabel: 'Balanço',
  puxadorAxisNeutralState: 'Neutro',
  puxadorValidateLearnBtn: 'Validar e memorizar na impressão',
  puxadorValidateLearnTitle: 'Validar este padrão e calibrar os 4 eixos da Impressão vocal do Puxador',
  puxadorLearnedToast: 'Impressão « {name} » calibrada ({count} frases validadas)',
  puxadorValidatedNeutralToast: 'Padrão validado (modo Voz neutra sem adaptação)',
  puxadorAlreadyLearnedToast: 'Padrão validado (impressão já atualizada para esta tomada)',
};
