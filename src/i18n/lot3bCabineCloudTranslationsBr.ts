/**
 * lot3bCabineCloudTranslationsBr.ts
 * Traduções em Português do Brasil para o Lote 3B (Toasts Cordel, Cabine Cloud, Loops e Sequenciador).
 */
import type { Lot3bCabineCloudTranslations } from './lot3bCabineCloudTranslations.types';

export const lot3bCabineCloudTranslationsBr: Lot3bCabineCloudTranslations = {
  toastCloseLabel: 'Fechar notificação',
  navReopenSequenciadorBtn: 'Reabrir no Sequenciador',
  navReopenSequenciadorTitle: 'Reabrir esta música diretamente no Sequenciador via SSO',
  backingCloudBtn: 'Cloud Sequenciador',
  backingCloudBtnTitle: 'Carregar uma música completa ou loop de oficina da nuvem do Sequenciador',
  backingStemBaque: 'Apenas percussão',
  backingStemFullMix: 'Mix guia',
  cloudBackingModalTitle: 'Acompanhamento Cloud — Sequenciador',
  cloudBackingTabPresets: 'Músicas Sequenciador',
  cloudBackingTabSections: 'Loops de oficina',
  cloudBackingSearchPlaceholder: 'Buscar uma música ou loop…',
  cloudBackingLoading: 'Carregando da nuvem…',
  cloudBackingRefreshBtn: 'Atualizar',
  cloudBackingEmptyPresets: 'Nenhuma música do Sequenciador com áudio na nuvem foi encontrada para o seu grupo.',
  cloudBackingEmptySections: 'Nenhum loop de oficina com áudio na nuvem foi encontrado para o seu grupo.',
  cloudBackingLoadBtn: 'Carregar',
  cloudBackingActiveBadge: 'Ativo',
  cloudBackingPresetsNoteTitle: 'Faixa de percussão automática (Double Bounce)',
  cloudBackingPresetsNoteBody:
    'O Cantador carrega automaticamente a faixa de percussão isolada (baqueAudioUrl) quando disponível, ou o último bounce na nuvem da música no Sequenciador. Se um bounce antigo único já contiver voz, basta refazer um salvamento com bounce no Sequenciador para separar ou atualizar o acompanhamento percussivo.',
  cloudBackingSectionsNoteTitle: 'Loops contínuos com ressonância natural',
  cloudBackingSectionsNoteBody:
    'As seções gravadas no Sequenciador iniciam logo após o compasso de contagem e giram em loop contínuo na barra de compasso, deixando a ressonância natural das alfaias, caixas e gonguê soar sobre o Tempo 1 seguinte.',
  cloudBackingLoadedToast: 'Acompanhamento « {name} » carregado na cabine ({bpm} BPM).',
  cloudBackingLoadErrorToast: 'Não foi possível carregar o áudio na nuvem: {err}',
  cloudBackingFetchError: 'Erro ao consultar o catálogo Cloud do Sequenciador.',
  cloudBackingVocalBadge: 'Com voz',
  deepLinkUnsavedPresetToast:
    'O ritmo atual no Sequenciador ainda não estava salvo na nuvem: nenhum Baque foi pré-carregado.',
  deepLinkPresetLoadedWithBackingToast:
    'Música « {name} » vinculada ao Sequenciador com acompanhamento Cloud ({stem}).',
  deepLinkPresetLoadedToast:
    'Música « {name} » vinculada ao Sequenciador ({bpm} BPM).',
  deepLinkPresetUnauthorizedToast:
    'Acesso negado ou música do Sequenciador não encontrada para o seu grupo.',
};
