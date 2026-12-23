/**
 * CloudBackingPickerModal.tsx
 * Modale Cordel à 2 onglets (Morceaux Sequenciador / Boucles d'atelier) avec note explicative FR | PT-BR.
 */
import React from 'react';
import { createPortal } from 'react-dom';
import { Cloud, Drum, Info, RefreshCw, Repeat, Search, X } from 'lucide-react';
import { useLanguage } from '../../i18n/LanguageContext';
import { CloudBackingListView } from './CloudBackingListView';
import { useCloudBackingPicker } from './useCloudBackingPicker';

interface CloudBackingPickerModalProps {
  isOpen: boolean;
  onClose: () => void;
  projectId: string;
  groupId?: string | null;
  activeCloudSourceId?: string | null;
}

export const CloudBackingPickerModal: React.FC<CloudBackingPickerModalProps> = ({
  isOpen,
  onClose,
  projectId,
  groupId,
  activeCloudSourceId,
}) => {
  const { t } = useLanguage();
  const state = useCloudBackingPicker(isOpen, projectId, groupId, onClose);

  if (!isOpen) return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[520] flex items-center justify-center bg-black/70 backdrop-blur-xs p-4 font-mono text-xs"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl cordel-card bg-[var(--cordel-surface)] text-[var(--cordel-text)] border-2 border-[var(--cordel-border)] p-4 rounded flex flex-col gap-3 max-h-[88vh] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[var(--cordel-border-sub)] pb-2">
          <div className="flex items-center gap-2 font-bold text-sm">
            <Cloud className="w-4 h-4 text-theme-accent shrink-0" />
            <span>{t('cloudBackingModalTitle')}</span>
          </div>
          <button type="button" onClick={onClose} className="p-1 rounded hover:bg-black/10 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => state.setTab('presets')}
            className={`flex-1 py-1.5 px-2 rounded font-bold border inline-flex items-center justify-center gap-1.5 cursor-pointer ${
              state.tab === 'presets' ? 'bg-[#9a3412] text-white border-[#9a3412]' : 'cordel-card-sm'
            }`}
          >
            <Drum className="w-3.5 h-3.5" />
            <span>{t('cloudBackingTabPresets')} ({state.presetsCount})</span>
          </button>
          <button
            type="button"
            onClick={() => state.setTab('sections')}
            className={`flex-1 py-1.5 px-2 rounded font-bold border inline-flex items-center justify-center gap-1.5 cursor-pointer ${
              state.tab === 'sections' ? 'bg-theme-wood text-[#f4ecd8] border-theme-wood' : 'cordel-card-sm'
            }`}
          >
            <Repeat className="w-3.5 h-3.5" />
            <span>{t('cloudBackingTabSections')} ({state.sectionsCount})</span>
          </button>
        </div>

        <div className="p-2.5 rounded border border-amber-500/50 bg-amber-500/10 text-[11px] flex items-start gap-2 leading-snug">
          <Info className="w-4 h-4 text-amber-700 dark:text-amber-300 shrink-0 mt-0.5" />
          <div>
            <div className="font-bold text-[#9a3412] dark:text-amber-300">
              {state.tab === 'presets' ? t('cloudBackingPresetsNoteTitle') : t('cloudBackingSectionsNoteTitle')}
            </div>
            <p className="m-0 opacity-90">
              {state.tab === 'presets' ? t('cloudBackingPresetsNoteBody') : t('cloudBackingSectionsNoteBody')}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex-1 relative">
            <Search className="w-3.5 h-3.5 opacity-60 absolute left-2 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={state.search}
              onChange={(e) => state.setSearch(e.target.value)}
              placeholder={t('cloudBackingSearchPlaceholder')}
              className="w-full pl-7 pr-2 py-1.5 cordel-card-sm rounded text-xs"
            />
          </div>
          <button
            type="button"
            onClick={() => void state.refreshList()}
            disabled={state.isLoading}
            className="px-2.5 py-1.5 cordel-card-sm rounded font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${state.isLoading ? 'animate-spin' : ''}`} />
            <span className="hidden sm:inline">{t('cloudBackingRefreshBtn')}</span>
          </button>
        </div>

        <div className="flex-1 overflow-y-auto cordel-scrollbar flex flex-col gap-1.5 min-h-[160px] pr-1">
          <CloudBackingListView
            tab={state.tab}
            isLoading={state.isLoading}
            errorMsg={state.errorMsg}
            presets={state.filteredPresets}
            sections={state.filteredSections}
            stemChoices={state.stemChoices}
            onChangeStemChoice={state.setStemChoice}
            activeCloudSourceId={activeCloudSourceId}
            loadingItemId={state.loadingItemId}
            onLoadPreset={(item) => void state.handleLoadPreset(item)}
            onLoadSection={(item) => void state.handleLoadSection(item)}
          />
        </div>
      </div>
    </div>,
    document.body
  );
};
