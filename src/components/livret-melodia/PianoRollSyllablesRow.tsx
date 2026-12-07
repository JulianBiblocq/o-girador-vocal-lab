/**
 * PianoRollSyllablesRow.tsx
 * Ligne épinglée (Docked Footer) d'édition directe des syllabes sous les briques MIDI :
 * Champs dégagés à 100 % et couture de fusion `<->` visible uniquement au survol exact de la jonction (< 115 lignes).
 */
import React, { useRef, useMemo } from 'react';
import type { VocalStepData } from '../../types/vocalPack.types';
import { getStepHorizontalBoundsPx, findLastTiedStepIndex } from '../../utils/tripletBeatHelper';
import { joinSyllableWithPrevious } from '../../utils/syllableImpulseMerger';
import { useLanguage } from '../../i18n/LanguageContext';

interface PianoRollSyllablesRowProps {
  allSteps: VocalStepData[];
  gridWidth: number;
  readOnly?: boolean;
  onUpdateSteps: (newSteps: VocalStepData[], commit?: boolean) => void;
}

export const PianoRollSyllablesRow: React.FC<PianoRollSyllablesRowProps> = ({
  allSteps, gridWidth, readOnly, onUpdateSteps,
}) => {
  const { t, language } = useLanguage();
  const inputRefs = useRef<(HTMLInputElement | null)[]>([]);
  const dirtyRef = useRef(false);

  const activeNotes = useMemo(() => {
    const list: { stepIndex: number; note: string; syllable: string; spanSteps: number; rawWidth: number; x: number }[] = [];
    for (let i = 0; i < allSteps.length; i++) {
      const s = allSteps[i];
      if (s.tripletSlot === 'unused') continue;
      if (s.active && s.note !== '───') {
        const endIdx = findLastTiedStepIndex(allSteps, i);
        const bounds = getStepHorizontalBoundsPx(allSteps, i, gridWidth);
        if (!bounds.hidden && bounds.widthPx > 0) {
          list.push({
            stepIndex: i,
            note: s.note,
            syllable: s.syllable || '',
            spanSteps: endIdx - i + 1,
            rawWidth: bounds.widthPx,
            x: bounds.xPx,
          });
        }
        i = endIdx;
      }
    }
    return list;
  }, [allSteps, gridWidth]);

  const handleSyllableChange = (stepIdx: number, val: string) => {
    dirtyRef.current = true;
    onUpdateSteps(allSteps.map((st, i) => (i === stepIdx ? { ...st, syllable: val } : st)), false);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>, idx: number) => {
    if (e.key === 'Tab') {
      e.preventDefault();
      const nextIdx = e.shiftKey ? idx - 1 : idx + 1;
      if (nextIdx >= 0 && nextIdx < activeNotes.length) {
        inputRefs.current[nextIdx]?.focus();
        inputRefs.current[nextIdx]?.select();
      }
    } else if (e.key === 'Enter') {
      e.currentTarget.blur();
    }
  };

  return (
    <div
      className="flex items-center border-t-2 border-[var(--cordel-border-panel)] bg-[var(--cordel-subcard-bg)] select-none"
      style={{ width: `${64 + gridWidth}px`, height: '32px' }}
    >
      <div className="pianoroll-sticky-left sticky left-0 z-20 shrink-0 w-[64px] h-full bg-[var(--cordel-panel)] border-r-2 border-[var(--cordel-border-panel)] flex items-center justify-center">
        <span className="text-[7.5px] font-mono font-bold text-[#9a3412] dark:text-amber-300 tracking-wider uppercase">
          {language === 'br' ? 'SÍLABAS' : 'SYLLABES'}
        </span>
      </div>
      <div className="relative h-full" style={{ width: `${gridWidth}px` }}>
        {activeNotes.map((n, idx) => {
          const nextNote = idx < activeNotes.length - 1 ? activeNotes[idx + 1] : null;
          const seamX = nextNote ? Math.round((n.x + n.rawWidth + nextNote.x) / 2) : 0;
          return (
            <React.Fragment key={n.stepIndex}>
              <input
                ref={(el) => { inputRefs.current[idx] = el; }}
                type="text"
                disabled={readOnly}
                value={n.syllable}
                placeholder={n.note}
                onChange={(e) => handleSyllableChange(n.stepIndex, e.target.value)}
                onBlur={() => { if (dirtyRef.current) { dirtyRef.current = false; onUpdateSteps(allSteps, true); } }}
                onKeyDown={(e) => handleKeyDown(e, idx)}
                style={{ left: `${n.x + 0.5}px`, width: `${Math.max(18, n.rawWidth - 1)}px` }}
                className="letra-syllable-input absolute top-1 bottom-1 min-w-0 px-1 text-center text-[11px] font-semibold tracking-tight leading-none focus:outline-none focus:z-30 focus:ring-1 focus:ring-amber-500 transition-colors rounded-xs"
                title={t('syllableInputTitle', { note: n.note })}
              />
              {!readOnly && nextNote && (
                <div
                  style={{ left: `${seamX - 5}px` }}
                  className="group/seam absolute top-0 bottom-0 z-20 w-[10px] flex items-center justify-center"
                >
                  <span className="w-[1px] h-3 bg-[var(--cordel-border-panel)] opacity-45 group-hover/seam:opacity-0 transition-opacity pointer-events-none" aria-hidden="true" />
                  <button
                    type="button"
                    tabIndex={-1}
                    onClick={() => onUpdateSteps(joinSyllableWithPrevious(allSteps, nextNote.stepIndex), true)}
                    title={t('syllableJoinSeamTitle')}
                    className="opacity-0 scale-75 pointer-events-none group-hover/seam:opacity-100 group-hover/seam:scale-100 group-hover/seam:pointer-events-auto focus:opacity-100 focus:pointer-events-auto transition-all w-4 h-4 shrink-0 rounded-full bg-[#9a3412] hover:bg-amber-600 text-white flex items-center justify-center shadow-xs cursor-pointer"
                  >
                    <svg viewBox="0 0 14 14" className="w-2.5 h-2.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M4.5 4.5L2 7l2.5 2.5M9.5 4.5L12 7 9.5 9.5M3 7h8" />
                    </svg>
                  </button>
                </div>
              )}
            </React.Fragment>
          );
        })}
      </div>
    </div>
  );
};
