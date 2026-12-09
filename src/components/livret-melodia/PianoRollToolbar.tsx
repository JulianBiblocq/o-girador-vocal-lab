/**
 * PianoRollToolbar.tsx — Barre d'outils épurée sur 1 ligne bilingue (FR / PT-BR) du Piano Roll (< 130 L utiles) :
 * Modes Rythme/Mélodie, Validation, 5 outils Smart/Edition, Undo/Redo, Cadrage, Calque Sœurs et Cherche-Notes Arbitre.
 */
import React from 'react';
import type { PianoRollTool } from './pianoRollInteractions';
import {
  MousePointer, Pencil, Scissors, Link2, Eraser,
  Target, Drum, Piano, Globe, Check, Compass,
} from 'lucide-react';
import { UndoIcon, RedoIcon } from '../icons/CordelActionIcons';
import { useLanguage } from '../../i18n/LanguageContext';
import { useToadaProject } from '../../context/ToadaProjectContext';
import { resolvePatternStepStatus } from '../../utils/projectProgressTracker';

export interface PianoRollToolbarProps {
  activeTool: PianoRollTool; onSelectTool: (tool: PianoRollTool) => void;
  foldNotesView?: boolean; onToggleFoldNotes?: (folded: boolean) => void; onApplyFoldToAllPatterns?: (folded: boolean) => void;
  alignedPatternsCount?: number; totalPatternsCount?: number;
  canUndo?: boolean; canRedo?: boolean; historyCount?: number; onUndo?: () => void; onRedo?: () => void;
  onSnapToGreenLine?: () => void;
  copyScoreSlot?: React.ReactNode;
  arbiterOpen?: boolean;
  onToggleArbiter?: () => void;
  uncertainCount?: number;
}

export const PianoRollToolbar: React.FC<PianoRollToolbarProps> = (props) => {
  const {
    activeTool, onSelectTool, foldNotesView = false, onToggleFoldNotes, onApplyFoldToAllPatterns,
    alignedPatternsCount, totalPatternsCount, canUndo, canRedo, historyCount, onUndo, onRedo,
    onSnapToGreenLine, copyScoreSlot, arbiterOpen = false, onToggleArbiter, uncertainCount = 0,
  } = props;
  const { t, language } = useLanguage();
  const isBr = language === 'br';
  const { activePattern, project, updatePatternStepStatus } = useToadaProject();
  const patStatus = resolvePatternStepStatus(activePattern, project);
  const tools: { id: PianoRollTool; label: string; icon: React.FC<{ className?: string }> }[] = [
    { id: 'pointer', label: isBr ? 'Seleção' : 'Sélection', icon: MousePointer },
    { id: 'draw_move', label: isBr ? 'Lápis' : 'Crayon', icon: Pencil },
    { id: 'cut', label: isBr ? 'Tesoura' : 'Ciseaux', icon: Scissors },
    { id: 'glue', label: isBr ? 'Cola' : 'Colle', icon: Link2 },
    { id: 'erase', label: isBr ? 'Borracha' : 'Gomme', icon: Eraser },
  ];

  return (
    <div className="cordel-card p-2 w-full flex flex-wrap xl:flex-nowrap items-center justify-between gap-1.5 select-none">
      <div className="flex flex-wrap xl:flex-nowrap items-center gap-1.5 w-full">
        {onToggleFoldNotes && (
          <div className="flex items-center gap-1">
            <div className="flex items-center border border-[var(--cordel-border-sub)] rounded overflow-hidden">
              <button type="button" onClick={() => onToggleFoldNotes(true)} className={`px-2 py-1 text-xs font-mono font-bold flex items-center gap-1 border-r border-[var(--cordel-border-sub)] cursor-pointer ${foldNotesView ? 'bg-[#9a3412] text-white' : 'text-theme-ink/75 hover:bg-white/10'}`} title={isBr ? 'Recolher notas em uma única linha rítmica' : 'Replier le Piano Roll sur une seule ligne rythmique'}>
                <Drum className="w-3.5 h-3.5" /><span>{isBr ? 'Ritmo' : 'Rythme'}</span>
              </button>
              <button type="button" onClick={() => onToggleFoldNotes(false)} className={`px-2 py-1 text-xs font-mono font-bold flex items-center gap-1 cursor-pointer ${!foldNotesView ? 'bg-theme-wood text-[#f4ecd8]' : 'text-theme-ink/75 hover:bg-white/10'}`} title={isBr ? 'Expandir todas as notas (C2..C5)' : 'Déplier la grille complète des notes (C2..C5)'}>
                <Piano className="w-3.5 h-3.5" /><span>{isBr ? 'Melodia' : 'Mélodie'}</span>
              </button>
            </div>
            {onApplyFoldToAllPatterns && (
              <button type="button" onClick={() => onApplyFoldToAllPatterns(foldNotesView)} className="px-2 py-1 text-[11px] font-mono font-bold flex items-center gap-1 rounded cordel-card-sm cursor-pointer" title={isBr ? 'Aplicar a todos os padrões da toada' : 'Appliquer ce mode à tous les patterns du chant'}>
                <Globe className="w-3 h-3 text-theme-accent" /><span>{isBr ? 'Todos' : 'Tout'}</span>
              </button>
            )}
            {typeof alignedPatternsCount === 'number' && typeof totalPatternsCount === 'number' && (
              <span className="px-2 py-0.5 rounded bg-emerald-600/15 border border-emerald-500/40 text-emerald-900 dark:text-emerald-300 text-[10.5px] font-mono font-bold" title={isBr ? 'Padrões alinhados' : 'Patterns calés'}>
                {alignedPatternsCount}/{totalPatternsCount}
              </span>
            )}
            <button type="button" onClick={() => updatePatternStepStatus(activePattern.id, { rhythmValidated: !patStatus.rhythmValidated })} className={`px-2 py-1 text-[11px] font-mono font-bold flex items-center gap-1 rounded border cursor-pointer ${patStatus.rhythmValidated ? 'bg-emerald-700 text-white border-emerald-500' : 'border-emerald-500/50 bg-emerald-600/10 text-emerald-900 dark:text-emerald-300'}`} title={isBr ? 'Validar o ritmo e as sílabas deste bloco' : 'Valider le rythme et les syllabes de ce pattern'}>
              <Check className="w-3 h-3" /><span>{isBr ? 'Ritmo OK' : 'Rythme OK'}</span>
            </button>
            <button type="button" onClick={() => updatePatternStepStatus(activePattern.id, { notesValidated: !patStatus.notesValidated })} className={`px-2 py-1 text-[11px] font-mono font-bold flex items-center gap-1 rounded border cursor-pointer ${patStatus.notesValidated ? 'bg-emerald-700 text-white border-emerald-500' : 'border-emerald-500/50 bg-emerald-600/10 text-emerald-900 dark:text-emerald-300'}`} title={isBr ? 'Validar as notas (melodia) deste bloco' : 'Valider les hauteurs de notes de ce pattern'}>
              <Check className="w-3 h-3" /><span>{isBr ? 'Notas OK' : 'Notes OK'}</span>
            </button>
          </div>
        )}

        <div className="flex items-center border border-[var(--cordel-border-sub)] rounded overflow-hidden">
          {tools.map(({ id, label, icon: Icon }) => (
            <button key={id} type="button" onClick={() => onSelectTool(id)} title={label} className={`px-2 py-1 text-xs font-mono flex items-center gap-1 border-r last:border-r-0 border-[var(--cordel-border-sub)] cursor-pointer ${activeTool === id ? 'bg-theme-wood text-[#f4ecd8] font-bold' : 'text-theme-ink/75 hover:bg-white/10'}`}>
              <Icon className="w-3.5 h-3.5" /><span className="hidden 2xl:inline">{label}</span>
            </button>
          ))}
        </div>

        <div className="flex items-center border border-[var(--cordel-border-sub)] rounded overflow-hidden">
          <button type="button" onClick={onUndo} disabled={!canUndo} title={t('undo')} className={`px-2 py-1 text-xs font-mono flex items-center gap-1 border-r border-[var(--cordel-border-sub)] ${canUndo ? 'text-theme-ink hover:bg-white/10 cursor-pointer' : 'opacity-40 cursor-not-allowed'}`}>
            <UndoIcon className="w-3.5 h-3.5" />{historyCount !== undefined && historyCount > 0 && <span className="text-[10px] text-theme-accent font-bold">({historyCount})</span>}
          </button>
          <button type="button" onClick={onRedo} disabled={!canRedo} title={t('redo')} className={`px-2 py-1 text-xs font-mono flex items-center gap-1 ${canRedo ? 'text-theme-ink hover:bg-white/10 cursor-pointer' : 'opacity-40 cursor-not-allowed'}`}><RedoIcon className="w-3.5 h-3.5" /></button>
        </div>

        {!foldNotesView && onSnapToGreenLine && (
          <button type="button" onClick={onSnapToGreenLine} title={isBr ? 'Alinhar notas na linha verde' : 'Poser les notes sur la ligne verte'} className="px-2 py-1 text-xs font-mono font-bold flex items-center gap-1 border border-emerald-500/60 bg-emerald-600/15 text-emerald-900 dark:text-emerald-300 rounded cursor-pointer">
            <Target className="w-3.5 h-3.5" /><span>{isBr ? 'Alinhar' : 'Cadrer'}</span>
          </button>
        )}

        {copyScoreSlot}

        {onToggleArbiter && (
          <button
            type="button"
            onClick={onToggleArbiter}
            title={t('arbiterToolbarBtnTitle')}
            className={`px-2 py-1 text-xs font-mono font-bold inline-flex items-center gap-1 rounded border cursor-pointer ${
              arbiterOpen
                ? 'bg-[#9a3412] text-[#f4ecd8] border-[#9a3412]'
                : 'cordel-card-sm text-theme-ink hover:border-amber-500/70'
            }`}
          >
            <Compass className="w-3.5 h-3.5 shrink-0" />
            <span>{t('arbiterToolbarBtn')}</span>
            {uncertainCount > 0 && (
              <span className="px-1 py-0 rounded bg-amber-500 text-stone-950 text-[10px] font-black">
                {uncertainCount}?
              </span>
            )}
          </button>
        )}
      </div>
    </div>
  );
};
