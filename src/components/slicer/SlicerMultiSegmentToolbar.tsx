/**
 * SlicerMultiSegmentToolbar.tsx
 * Barre d'outils Slicer : Rôle (Puxador / Coro), Undo/Redo 12 pas, Métronome, T1 Maître, Trous/Chaîné & Sync (< 135 lignes).
 */
import React from 'react';
import { Volume2, VolumeX, Sparkles, Plus, Trash2, RefreshCw, Magnet, LayoutGrid, Link2, Check } from 'lucide-react';
import { useLanguage } from '../../i18n/LanguageContext';
import type { SlicerGapMode } from '../../utils/slicerAlignmentHelper';
import type { VocalRole } from '../../types/toadaProject.types';
import type { RoleReadinessCounts } from '../../utils/slicerSessionStore';
import { SlicerRoleSessionBar, type PostAssignBannerState } from './SlicerRoleSessionBar';
import { useActionFeedback } from '../common/useActionFeedback';
import { UndoIcon, RedoIcon } from '../icons/CordelActionIcons';

interface SlicerMultiSegmentToolbarProps {
  segmentCount: number; durationSec: number; bpm: number; gridOffsetSec: number;
  metronomeActive: boolean; cascadeMove: boolean; isSyncing?: boolean;
  gapMode?: SlicerGapMode; onGapModeChange?: (mode: SlicerGapMode) => void;
  activeRole: VocalRole; roleCounts: RoleReadinessCounts;
  hasPuxadorMaster: boolean; hasCoroMaster: boolean;
  postAssignBanner?: PostAssignBannerState | null;
  canUndo?: boolean; canRedo?: boolean; undoCount?: number; redoCount?: number;
  onUndo?: () => void; onRedo?: () => void;
  onSelectRoleSession: (role: VocalRole) => void;
  onLoadRoleFile: (role: VocalRole) => void;
  onCloseModal?: () => void;
  onToggleMetronome: () => void; onBpmChange?: (newBpm: number) => void;
  onNudgeOffset: (deltaSec: number) => void;
  onToggleCascade: () => void; onAlignOrganizador: () => void; onSyncOrganizador: () => void;
  onDetectSilences: () => void; onAddSegment: () => void; onAddPauseSegment?: () => void; onClearSegments: () => void;
}

export const SlicerMultiSegmentToolbar: React.FC<SlicerMultiSegmentToolbarProps> = ({
  durationSec, bpm, gridOffsetSec, metronomeActive, cascadeMove, isSyncing,
  gapMode = 'with_gaps', onGapModeChange,
  activeRole, roleCounts, hasPuxadorMaster, hasCoroMaster, postAssignBanner,
  canUndo = false, canRedo = false, undoCount = 0, redoCount = 0, onUndo, onRedo,
  onSelectRoleSession, onLoadRoleFile, onCloseModal,
  onToggleMetronome, onBpmChange, onNudgeOffset, onToggleCascade, onAlignOrganizador, onSyncOrganizador,
  onDetectSilences, onAddSegment, onAddPauseSegment, onClearSegments,
}) => {
  const { t } = useLanguage();
  const alignFeedback = useActionFeedback(t('slicerAppliedFeedback'));
  const syncFeedback = useActionFeedback(t('slicerAppliedFeedback'));

  return (
    <div className="flex flex-col gap-1.5 p-2 bg-theme-bg/60 border border-theme-border/60 rounded text-xs font-mono">
      <div className="pb-1.5 border-b border-[var(--cordel-border-sub)]">
        <SlicerRoleSessionBar activeRole={activeRole} counts={roleCounts} hasPuxadorMaster={hasPuxadorMaster} hasCoroMaster={hasCoroMaster} postAssignBanner={postAssignBanner} onSelectRoleSession={onSelectRoleSession} onLoadRoleFile={onLoadRoleFile} onCloseModal={onCloseModal} />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 pb-1.5 border-b border-[var(--cordel-border-sub)]">
        <div className="flex flex-wrap items-center gap-1.5">
          {onUndo && onRedo && (
            <div className="flex items-center border border-[var(--cordel-border-sub)] rounded overflow-hidden">
              <button type="button" onClick={onUndo} disabled={!canUndo} title={undoCount > 0 ? `${t('undo')} (${undoCount})` : t('undo')} className={`h-7 px-2 flex items-center gap-1 border-r border-[var(--cordel-border-sub)] ${canUndo ? 'text-theme-ink hover:bg-white/10 cursor-pointer' : 'opacity-40 cursor-not-allowed'}`}>
                <UndoIcon className="w-3.5 h-3.5" />
                {undoCount > 0 && <span className="text-[10px] text-theme-accent font-bold">{undoCount}</span>}
              </button>
              <button type="button" onClick={onRedo} disabled={!canRedo} title={redoCount > 0 ? `${t('redo')} (${redoCount})` : t('redo')} className={`h-7 px-2 flex items-center gap-1 ${canRedo ? 'text-theme-ink hover:bg-white/10 cursor-pointer' : 'opacity-40 cursor-not-allowed'}`}>
                <RedoIcon className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
          <button type="button" onClick={onToggleMetronome} className={`h-7 px-2.5 rounded font-bold flex items-center gap-1.5 cursor-pointer transition-colors ${metronomeActive ? 'bg-amber-500 text-stone-950 font-black shadow-xs' : 'cordel-card-sm text-theme-ink/80 hover:text-theme-ink'}`} title={t('slicerMetronomeTitle')}>
            {metronomeActive ? <Volume2 className="w-3.5 h-3.5 fill-current" /> : <VolumeX className="w-3.5 h-3.5" />}
            <span>{t('slicerMetronomeBtn')}</span>
          </button>
          <div className="flex items-center gap-1 cordel-card-sm px-1.5 py-0.5 rounded text-[11px]">
            <span className="text-[var(--cordel-secondary-text)]">BPM:</span>
            <button type="button" onClick={() => onBpmChange?.(Math.max(30, bpm - 1))} className="px-1 py-0.2 hover:bg-theme-accent/20 rounded cursor-pointer font-bold">-1</button>
            <strong className="text-amber-500 font-black px-0.5">{bpm}</strong>
            <button type="button" onClick={() => onBpmChange?.(Math.min(220, bpm + 1))} className="px-1 py-0.2 hover:bg-theme-accent/20 rounded cursor-pointer font-bold">+1</button>
          </div>
          <div className="flex items-center gap-0.5 cordel-card-sm px-1.5 py-0.5 rounded text-[11px]">
            <span className="text-[var(--cordel-secondary-text)] mr-1">{t('slicerMasterT1Label')} <strong>{gridOffsetSec.toFixed(2)}s</strong></span>
            <button type="button" onClick={() => onNudgeOffset(-0.05)} className="px-1 py-0.2 hover:bg-theme-accent/20 rounded cursor-pointer font-bold">-50ms</button>
            <button type="button" onClick={() => onNudgeOffset(-0.01)} className="px-1 py-0.2 hover:bg-theme-accent/20 rounded cursor-pointer font-bold">-10ms</button>
            <button type="button" onClick={() => onNudgeOffset(0.01)} className="px-1 py-0.2 hover:bg-theme-accent/20 rounded cursor-pointer font-bold">+10ms</button>
            <button type="button" onClick={() => onNudgeOffset(0.05)} className="px-1 py-0.2 hover:bg-theme-accent/20 rounded cursor-pointer font-bold">+50ms</button>
          </div>
          {onGapModeChange && (
            <div className="flex items-center border border-[var(--cordel-border-sub)] rounded overflow-hidden text-[11px]">
              <button type="button" onClick={() => onGapModeChange('with_gaps')} className={`h-7 px-2 font-bold cursor-pointer transition-colors ${gapMode === 'with_gaps' ? 'bg-amber-600 text-white' : 'bg-[var(--cordel-subcard-bg)] text-theme-ink/75 hover:opacity-100'}`}>{t('slicerGapWithHolesBtn')}</button>
              <button type="button" onClick={() => onGapModeChange('chained')} className={`h-7 px-2 font-bold cursor-pointer transition-colors border-l border-[var(--cordel-border-sub)] flex items-center gap-1 ${gapMode === 'chained' ? 'bg-emerald-700 text-white' : 'bg-[var(--cordel-subcard-bg)] text-theme-ink/75 hover:opacity-100'}`}>
                <Link2 className="w-3 h-3" /><span>{t('slicerGapChainedBtn')}</span>
              </button>
            </div>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <button type="button" onClick={onToggleCascade} className={`h-7 px-2 cordel-card-sm text-[11px] rounded flex items-center gap-1 cursor-pointer transition-colors ${cascadeMove ? 'bg-amber-600/30 text-amber-700 dark:text-amber-400 border-amber-500/50 font-bold' : 'opacity-70 hover:opacity-100'}`} title={t('slicerCascadeTitle')}>
            <Magnet className="w-3 h-3" /><span className="hidden sm:inline">{t('slicerCascadeBtn')}</span>
          </button>
          <button type="button" onClick={() => alignFeedback.trigger(() => onAlignOrganizador())} className={alignFeedback.getButtonClass('h-7 px-2.5 cordel-btn-primary font-bold flex items-center gap-1.5 cursor-pointer bg-theme-wood text-[#f4ecd8]')} title={t('slicerAlignOrganizadorTitle')}>
            {alignFeedback.isSuccess ? <Check className="w-3.5 h-3.5" /> : <LayoutGrid className="w-3.5 h-3.5" />}
            <span>{alignFeedback.isSuccess ? alignFeedback.successLabel : t('slicerAlignOrganizadorBtn')}</span>
          </button>
          <button type="button" onClick={() => syncFeedback.trigger(() => onSyncOrganizador())} disabled={isSyncing || syncFeedback.isLoading} className={syncFeedback.getButtonClass('h-7 px-2 cordel-card-sm text-[11px] font-bold flex items-center gap-1 cursor-pointer text-amber-600 dark:text-amber-400 hover:bg-amber-500/10 rounded')} title={t('slicerSyncFirestoreTitle')}>
            {syncFeedback.isSuccess ? <Check className="w-3 h-3" /> : <RefreshCw className={`w-3 h-3 ${isSyncing || syncFeedback.isLoading ? 'animate-spin' : ''}`} />}
            <span className="hidden md:inline">{syncFeedback.isSuccess ? syncFeedback.successLabel : 'Sync'}</span>
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <button type="button" onClick={onDetectSilences} className="h-7 px-2.5 cordel-card-sm font-bold flex items-center gap-1.5 cursor-pointer hover:bg-amber-600/20 text-theme-ink" title={t('slicerDetectRmsTitle')}>
            <Sparkles className="w-3.5 h-3.5 text-amber-500" /><span>{t('slicerAutoDetectPhrasesBtn')}</span>
          </button>
          <button type="button" onClick={onAddSegment} className="h-7 px-2 cordel-card-sm flex items-center gap-1 cursor-pointer hover:bg-theme-accent/20">
            <Plus className="w-3 h-3 text-theme-accent" /><span>{t('slicerAddSegmentBtn')}</span>
          </button>
          {onAddPauseSegment && (
            <button type="button" onClick={onAddPauseSegment} className="h-7 px-2 cordel-card-sm font-bold flex items-center gap-1 cursor-pointer hover:bg-stone-500/20 text-theme-ink" title={t('slicerAddPauseTitle')}>
              <span>{t('slicerAddPauseBtn')}</span>
            </button>
          )}
          <button type="button" onClick={onClearSegments} className="h-7 px-2 cordel-card-sm text-red-500 dark:text-red-400 hover:text-red-400 border border-red-500/40 hover:bg-red-950/30 flex items-center gap-1 cursor-pointer">
            <Trash2 className="w-3 h-3" /><span className="hidden sm:inline">{t('slicerClearSegmentsBtn')}</span>
          </button>
        </div>
        <span className="text-[11px] text-[var(--cordel-secondary-text)]">{t('slicerTotalDurationLabel', { role: activeRole === 'puxador' ? 'Puxador' : 'Coro' })} <strong>{durationSec.toFixed(1)}s</strong></span>
      </div>
    </div>
  );
};
