/**
 * RepertoireTargetModal.tsx
 * Modale Cordel d'intégration multi-tenant d'une Toada Cantador dans un morceau du Répertoire Sequenciador (< 95 L utiles).
 */
import React from 'react';
import { createPortal } from 'react-dom';
import { Drum, Loader2, X, Clock, Target, Piano } from 'lucide-react';
import { ExportTwinMutualizerSection } from './ExportTwinMutualizerSection';
import { RepertoireTargetSongPicker } from './RepertoireTargetSongPicker';
import { RepertoireTargetSuccessPanel } from './RepertoireTargetSuccessPanel';
import { RepertoireTargetPlacementPicker } from './RepertoireTargetPlacementPicker';
import { CheckMarkIcon } from '../icons/CordelActionIcons';
import { useRepertoireTargetModalState } from './useRepertoireTargetModalState';

export interface RepertoireTargetModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const RepertoireTargetModal: React.FC<RepertoireTargetModalProps> = ({ isOpen, onClose }) => {
  const s = useRepertoireTargetModalState(isOpen);

  if (!isOpen) return null;

  return createPortal(
    <div className="fixed inset-0 z-[500] flex items-center justify-center bg-black/70 backdrop-blur-xs p-4 font-mono text-xs" onClick={onClose}>
      <div className="w-full max-w-xl cordel-card bg-[var(--cordel-surface)] text-[var(--cordel-text)] border-2 border-[var(--cordel-border)] p-4 rounded flex flex-col gap-2.5 max-h-[90vh] shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-[var(--cordel-border-sub)] pb-2">
          <div className="flex items-center gap-2 font-bold text-sm">
            <Drum className="w-4 h-4 text-theme-accent shrink-0" />
            <span>{s.t('exportTargetModalTitle', { repLabel: s.repLabel })}</span>
          </div>
          <button type="button" onClick={onClose} className="p-1 rounded hover:bg-black/10 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        {s.doneResult ? (
          <RepertoireTargetSuccessPanel result={s.doneResult} onClose={onClose} />
        ) : (
          <>
            <div className="p-2 rounded bg-amber-500/10 border border-amber-500/50 flex flex-col gap-1.5 text-[11px]">
              <div className="flex items-center gap-1.5 font-bold text-[#9a3412] dark:text-amber-300">
                <Clock className="w-3.5 h-3.5 shrink-0" />
                <span>{s.t('exportTempoSyncBanner', { recBpm: s.recordedBpm, seqBpm: s.sequenciadorBpm })}</span>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-amber-500/30">
                <div className="inline-flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => s.setSequenciadorExportMode('rhythm_only')}
                    className={`px-2 py-0.5 rounded font-bold inline-flex items-center gap-1 cursor-pointer ${s.exportMode === 'rhythm_only' ? 'bg-[#9a3412] text-white' : 'cordel-btn'}`}
                  >
                    <Drum className="w-3 h-3" />
                    <span>{s.t('exportModeRhythmNoMidi')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => s.setSequenciadorExportMode('full_notes')}
                    className={`px-2 py-0.5 rounded font-bold inline-flex items-center gap-1 cursor-pointer ${s.exportMode === 'full_notes' ? 'bg-theme-wood text-[#f4ecd8]' : 'cordel-btn'}`}
                  >
                    <Piano className="w-3 h-3" />
                    <span>{s.t('exportModeFullWithMidi')}</span>
                  </button>
                </div>
                <span className="inline-flex items-center gap-1 font-bold text-[#9a3412] dark:text-amber-300">
                  <Target className="w-3.5 h-3.5" />
                  {s.t('exportTroupeKeyLabel')} {s.dualScale.troupeScaleLabel}
                </span>
              </div>
            </div>

            <ExportTwinMutualizerSection
              project={s.project}
              groups={s.twinGroups}
              choices={s.twinChoices}
              onChangeChoice={(k, c) => s.setTwinChoices((prev) => ({ ...prev, [k]: c }))}
              unusedSummary={s.unusedSummary}
              purgeLocalUnused={s.purgeLocalUnused}
              onTogglePurgeLocalUnused={s.setPurgeLocalUnused}
            />

            <RepertoireTargetSongPicker
              repLabel={s.repLabel}
              loadingList={s.loadingList}
              filtered={s.filtered}
              selectedId={s.selectedId}
              onSelectId={s.setSelectedId}
              search={s.search}
              onSearchChange={s.setSearch}
              isCreatingNew={s.isCreatingNew}
              onToggleCreatingNew={() => s.setIsCreatingNew((v) => !v)}
              newTitle={s.newTitle}
              onNewTitleChange={s.setNewTitle}
              newBpm={s.newBpm}
              onNewBpmChange={s.setNewBpm}
            />

            {s.showPlacementPicker && (
              <RepertoireTargetPlacementPicker
                hasPlacedVocal={s.hasPlacedVocal}
                placementMode={s.placementMode}
                onChangeMode={s.setPlacementMode}
                m1Bpm={s.m1Bpm}
                recordedBpm={s.recordedBpm}
              />
            )}

            <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--cordel-border-sub)]">
              <span className="text-[11px] opacity-80 truncate">{s.progressMsg}</span>
              <div className="flex items-center gap-2">
                <button type="button" onClick={onClose} className="px-3 py-1.5 rounded cordel-btn font-bold cursor-pointer">
                  {s.t('dialogCancel')}
                </button>
                <button
                  type="button"
                  disabled={s.isSubmitting || (!s.isCreatingNew && !s.selectedMorceau)}
                  onClick={s.handleIntegrate}
                  className="px-3.5 py-1.5 rounded bg-emerald-700 hover:bg-emerald-600 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {s.isSubmitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckMarkIcon className="w-3.5 h-3.5" />}
                  <span>{s.t('exportIntegrateConfirmBtn')}</span>
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>,
    document.body
  );
};
