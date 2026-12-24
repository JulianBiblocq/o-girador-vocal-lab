/**
 * ToadaLibraryList.tsx
 * Contenu du menu déroulant `Toadas ▾` : actions (Nouvelle Toada, Restauration `.json`, Organizador) et liste locale.
 */
import React from 'react';
import { Plus, Scroll, Trash2, Upload } from 'lucide-react';
import { useLanguage } from '../../i18n/LanguageContext';
import type { SavedToadaSummary } from '../../utils/toadaLibraryStorage';
import { DemoToadaIcon } from '../icons/CordelActionIcons';

interface Props {
  toadas: SavedToadaSummary[];
  activeProjectId: string;
  isStudioMode: boolean;
  isRestoring: boolean;
  groupLabel: string;
  onNewToada: () => void;
  onLoadDemoToada: () => void;
  onRestoreBackup: () => void;
  onOpenOrganizador: () => void;
  onSelect: (id: string) => void;
  onDelete: (e: React.MouseEvent, item: SavedToadaSummary) => void;
}

export const ToadaLibraryList: React.FC<Props> = ({
  toadas, activeProjectId, isStudioMode, isRestoring, groupLabel,
  onNewToada, onLoadDemoToada, onRestoreBackup, onOpenOrganizador, onSelect, onDelete,
}) => {
  const { t } = useLanguage();

  return (
    <div className="absolute top-9 left-0 z-[100] w-64 cordel-card p-1.5 bg-[var(--cordel-surface)] text-[var(--cordel-text)] border border-[var(--cordel-border-panel)] shadow-lg flex flex-col gap-1 text-xs font-mono max-h-80 overflow-y-auto cordel-scrollbar rounded">
      <div className="flex flex-col gap-1 pb-1.5 border-b border-[var(--cordel-border-sub)]">
        {isStudioMode && (
          <>
            <button type="button" onClick={onNewToada} className="w-full p-1.5 text-left flex items-center gap-2 hover:bg-[var(--cordel-subcard-bg)] rounded transition-colors cursor-pointer">
              <Plus className="w-3.5 h-3.5 text-theme-accent shrink-0" />
              <span className="font-bold">{t('newToada')}</span>
            </button>
            <button type="button" disabled={isRestoring} onClick={onRestoreBackup} className="w-full p-1.5 text-left flex items-center gap-2 hover:bg-[var(--cordel-subcard-bg)] rounded transition-colors cursor-pointer disabled:opacity-50">
              <Upload className="w-3.5 h-3.5 text-theme-accent shrink-0" />
              <span className="font-bold">{t('recoveryRestoreBackupMenuBtn')}</span>
            </button>
          </>
        )}
        <button type="button" onClick={onOpenOrganizador} className="w-full p-1.5 text-left flex items-center gap-2 hover:bg-[var(--cordel-subcard-bg)] rounded transition-colors cursor-pointer">
          <Scroll className="w-3.5 h-3.5 text-[var(--cordel-accent-text)] shrink-0" />
          <span className="font-bold">Toadas {groupLabel}</span>
        </button>
        <button
          type="button"
          data-testid="load-demo-toada-btn"
          onClick={onLoadDemoToada}
          className="w-full p-1.5 text-left flex items-start gap-2 hover:bg-[var(--cordel-subcard-bg)] rounded transition-colors cursor-pointer border border-dashed border-[var(--cordel-border-sub)]"
          title={t('demoLoadMenuSubtitle')}
        >
          <DemoToadaIcon className="w-3.5 h-3.5 text-[var(--cordel-puxador)] dark:text-amber-300 shrink-0 mt-0.5" />
          <span className="flex flex-col min-w-0 leading-tight">
            <span className="font-bold text-[11px]">{t('demoLoadMenuBtn')}</span>
            <span className="text-[9px] text-[var(--cordel-secondary-text)]">{t('demoLoadMenuSubtitle')}</span>
          </span>
        </button>
      </div>

      <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--cordel-accent-text)] px-1 pt-1">
        {t('myToadas')} ({toadas.length})
      </div>
      {toadas.length === 0 ? (
        <div className="py-2 text-center text-xs opacity-60 italic">{t('noSavedToadas')}</div>
      ) : (
        toadas.map((item) => {
          const isCurrent = item.id === activeProjectId;
          const rowClass = isCurrent
            ? 'bg-[var(--cordel-subcard-bg)] font-bold border border-[var(--cordel-accent)] text-[var(--cordel-text)]'
            : 'bg-[var(--cordel-surface)] hover:bg-[var(--cordel-subcard-bg)] border border-[var(--cordel-border-sub)] text-[var(--cordel-text)]';
          return (
            <div key={item.id} onClick={() => onSelect(item.id)} className={`p-1.5 flex items-center justify-between gap-1.5 cursor-pointer transition-colors rounded ${rowClass}`}>
              <div className="flex flex-col min-w-0 flex-1">
                <span className="truncate text-xs font-bold">{item.title}</span>
                <span className="text-[9px] text-[var(--cordel-text)] opacity-80">{item.bpm} BPM • {item.patternsCount} pats</span>
              </div>
              {isStudioMode && !isCurrent && (
                <button type="button" onClick={(e) => onDelete(e, item)} className="p-1 hover:text-red-500 cursor-pointer">
                  <Trash2 className="w-3 h-3 text-red-500/80" />
                </button>
              )}
            </div>
          );
        })
      )}
    </div>
  );
};
