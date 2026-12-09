/**
 * HeaderUndoRedoButtons.tsx
 * Paire compacte de boutons Annuler / Rétablir dans l'en-tête Studio (< 70 lignes).
 * Icônes SVG monochromes currentColor, désactivation hors disponibilité ou pendant enregistrement.
 */
import React from 'react';
import { useToadaProject } from '../../context/ToadaProjectContext';
import { useVocalTransportStore } from '../../stores/useVocalTransportStore';
import { useLanguage } from '../../i18n/LanguageContext';
import { UndoIcon, RedoIcon } from '../icons/CordelActionIcons';

export const HeaderUndoRedoButtons: React.FC = () => {
  const { undo, redo, canUndo, canRedo, undoCount, redoCount } = useToadaProject();
  const isRecording = useVocalTransportStore((s) => s.isRecording);
  const { t } = useLanguage();

  const undoEnabled = canUndo && !isRecording;
  const redoEnabled = canRedo && !isRecording;

  const undoTitle = undoCount > 0 ? t('undoWithSteps', { count: undoCount }) : t('undo');
  const redoTitle = redoCount > 0 ? t('redoWithSteps', { count: redoCount }) : t('redo');

  return (
    <div className="h-8 cordel-card-sm inline-flex items-center overflow-hidden font-mono text-xs select-none shrink-0">
      <button
        type="button"
        onClick={undo}
        disabled={!undoEnabled}
        title={undoTitle}
        aria-label={undoTitle}
        className={`h-full px-1.5 inline-flex items-center justify-center gap-1 border-r border-[var(--cordel-border-sub)] transition-colors ${
          undoEnabled ? 'text-theme-ink hover:bg-white/10 cursor-pointer' : 'opacity-40 cursor-not-allowed'
        }`}
      >
        <UndoIcon className="w-3.5 h-3.5" />
        {undoCount > 0 && <span className="text-[10px] font-bold text-theme-accent">{undoCount}</span>}
      </button>
      <button
        type="button"
        onClick={redo}
        disabled={!redoEnabled}
        title={redoTitle}
        aria-label={redoTitle}
        className={`h-full px-1.5 inline-flex items-center justify-center gap-1 transition-colors ${
          redoEnabled ? 'text-theme-ink hover:bg-white/10 cursor-pointer' : 'opacity-40 cursor-not-allowed'
        }`}
      >
        <RedoIcon className="w-3.5 h-3.5" />
        {redoCount > 0 && <span className="text-[10px] font-bold text-theme-accent">{redoCount}</span>}
      </button>
    </div>
  );
};
