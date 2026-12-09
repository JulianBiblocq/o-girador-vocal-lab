/**
 * puxadorProfileTranslationsFr.ts
 * Dictionnaire français pour l'Empreinte vocale du Puxador et la Calibration vocale adaptative.
 */
import type { PuxadorProfileTranslations } from './puxadorProfileTranslations.types';

export const puxadorProfileTranslationsFr: PuxadorProfileTranslations = {
  puxadorStampTitle: 'Qui chante ? Sélectionner l’Empreinte vocale du Puxador (Calibration vocale adaptative)',
  puxadorPopoverTitle: 'Qui chante ?',
  puxadorAdaptiveLabel: 'Calibration vocale adaptative',
  puxadorNeutralLabel: 'Voix neutre (sans adaptation)',
  puxadorPersonalDefaultName: 'Mon empreinte vocale',
  puxadorLearnedCount: '{count} phrases',
  puxadorNeutralReadOnlyHint: 'Mode neutre figé : aucune mémorisation entre phrases.',
  puxadorNewProfilePlaceholder: 'Nom du Puxador...',
  puxadorAddProfileBtn: 'Créer',
  puxadorDeleteProfileTitle: 'Supprimer ce profil vocal',
  puxadorResetImprintBtn: "Réinitialiser l'empreinte",
  puxadorResetImprintToast: 'Empreinte vocale réinitialisée pour {name}',
  puxadorAxisTimbreLabel: 'Timbre',
  puxadorAxisAttackBreathLabel: 'Attaque & Souffle',
  puxadorAxisDictionLabel: 'Diction',
  puxadorAxisGrooveLabel: 'Balanço',
  puxadorAxisNeutralState: 'Neutre',
  puxadorValidateLearnBtn: "Valider & mémoriser dans l'empreinte",
  puxadorValidateLearnTitle: 'Valider ce motif et calibrer les 4 axes de l’Empreinte vocale du Puxador',
  puxadorLearnedToast: 'Empreinte « {name} » calibrée ({count} phrases validées)',
  puxadorValidatedNeutralToast: 'Motif validé (mode Voix neutre sans adaptation)',
  puxadorAlreadyLearnedToast: 'Motif validé (empreinte déjà à jour pour cette prise)',
};
