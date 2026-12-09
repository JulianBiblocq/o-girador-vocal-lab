/**
 * CopyScoreToSiblingsPopover.tsx
 * Pop-over compact Cordel accessible depuis la barre d'outils du Livret 4 pour calquer
 * la partition validée vers les phrases sœurs (Coro / couplets) sans muter leur audio (<= 135 L utiles).
 */
import React, { useState, useMemo, useRef, useEffect } from 'react';
import { Copy, Check, ShieldCheck, X } from 'lucide-react';
import { useLanguage } from '../../i18n/LanguageContext';
import { useToadaProject } from '../../context/ToadaProjectContext';
import {
  applyScoreCopyToSiblings,
  rankSiblingScoreTargets,
  type ScoreSiblingCopyMode,
} from '../../utils/scoreSiblingCopier';
import { refineGuidedSiblingsInWorker } from './scoreSiblingWorkerSync';

export const CopyScoreToSiblingsPopover: React.FC = () => {
  const { t, language } = useLanguage();
  const { project, activePattern, loadProject } = useToadaProject();
  const [isOpen, setIsOpen] = useState(false);
  const [mode, setMode] = useState<ScoreSiblingCopyMode>('copy_melody_rhythm');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const containerRef = useRef<HTMLDivElement>(null);

  const rankedTargets = useMemo(
    () => rankSiblingScoreTargets(project, activePattern.id),
    [project, activePattern.id]
  );

  useEffect(() => {
    if (!isOpen) return;
    const naturals = rankedTargets.filter((item) => item.isNaturalSibling).map((item) => item.pattern.id);
    setSelectedIds(naturals.length > 0 ? naturals : rankedTargets.slice(0, 1).map((item) => item.pattern.id));
  }, [isOpen, rankedTargets]);

  useEffect(() => {
    if (!isOpen) return;
    const onOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) setIsOpen(false);
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, [isOpen]);

  if (rankedTargets.length === 0) return null;

  const toggleId = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const selectAllNatural = () => {
    const naturals = rankedTargets.filter((r) => r.isNaturalSibling).map((r) => r.pattern.id);
    setSelectedIds(naturals.length > 0 ? naturals : rankedTargets.map((r) => r.pattern.id));
  };

  const handleApply = () => {
    if (selectedIds.length === 0) return;
    const res = applyScoreCopyToSiblings(project, activePattern.id, selectedIds, mode);
    loadProject(res.updatedProject);
    if (mode === 'guide_pitches_keep_rhythm') {
      refineGuidedSiblingsInWorker(res.updatedProject, activePattern.id, res.updatedIds, language, loadProject);
    }
    window.dispatchEvent(new CustomEvent('app-toast', {
      detail: { type: 'success', message: t('copyScoreSuccessToast', { count: res.updatedIds.length }) },
    }));
    setIsOpen(false);
  };

  return (
    <div ref={containerRef} className="relative inline-block">
      <button
        type="button"
        onClick={() => setIsOpen((v) => !v)}
        title={t('copyScoreBtnTitle')}
        className={`px-2 py-1 text-xs font-mono font-bold inline-flex items-center gap-1 rounded border cursor-pointer ${
          isOpen ? 'bg-theme-wood text-[#f4ecd8] border-amber-500' : 'cordel-card-sm text-theme-ink hover:border-amber-500/70'
        }`}
      >
        <Copy className="w-3.5 h-3.5 text-[#0f766e] dark:text-teal-300" />
        <span>{t('copyScoreBtn')}</span>
      </button>

      {isOpen && (
        <div className="absolute left-0 top-full mt-1.5 z-50 w-[330px] sm:w-[370px] cordel-card p-3 rounded border-2 border-[var(--cordel-wood)] shadow-xl flex flex-col gap-2.5 text-xs font-mono">
          <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-[var(--cordel-border-sub)]">
            <span className="font-black text-theme-ink">{t('copyScorePopoverTitle')}</span>
            <button type="button" onClick={() => setIsOpen(false)} className="p-0.5 opacity-70 hover:opacity-100 cursor-pointer">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="flex flex-col gap-1.5">
            {([
              ['copy_melody_rhythm', t('copyScoreModeALabel'), t('copyScoreModeAHint')],
              ['guide_pitches_keep_rhythm', t('copyScoreModeBLabel'), t('copyScoreModeBHint')],
            ] as const).map(([val, label, hint]) => (
              <label key={val} className={`p-1.5 rounded border cursor-pointer flex items-start gap-2 ${mode === val ? 'border-[#9a3412] bg-amber-500/10' : 'border-[var(--cordel-border-sub)] bg-[var(--cordel-surface)]'}`}>
                <input type="radio" name="copyScoreMode" checked={mode === val} onChange={() => setMode(val)} className="mt-0.5 accent-[#9a3412] cursor-pointer" />
                <div className="flex flex-col gap-0.5">
                  <span className="font-bold text-[11px]">{label}</span>
                  <span className="text-[10px] opacity-75">{hint}</span>
                </div>
              </label>
            ))}
          </div>

          <div className="flex items-center justify-between gap-2">
            <span className="text-[10.5px] font-bold text-emerald-800 dark:text-emerald-300 inline-flex items-center gap-1">
              <ShieldCheck className="w-3.5 h-3.5 shrink-0" /><span>{t('copyScoreAudioSafeNotice')}</span>
            </span>
            <button type="button" onClick={selectAllNatural} className="text-[10.5px] underline text-[#9a3412] dark:text-amber-300 cursor-pointer shrink-0">
              {t('copyScoreSelectAllNaturalBtn')}
            </button>
          </div>

          <div className="max-h-40 overflow-y-auto flex flex-col gap-1 cordel-scrollbar pr-0.5">
            {rankedTargets.map((item) => (
              <label key={item.pattern.id} className="flex items-center justify-between gap-2 px-2 py-1 rounded cordel-card-sm cursor-pointer">
                <div className="flex items-center gap-1.5 min-w-0">
                  <input type="checkbox" checked={selectedIds.includes(item.pattern.id)} onChange={() => toggleId(item.pattern.id)} className="accent-[#0f766e] cursor-pointer" />
                  <span className={`px-1 rounded text-[9.5px] font-bold ${item.pattern.role === 'puxador' ? 'bg-[#9a3412] text-[#f4ecd8]' : 'bg-[#0f766e] text-[#f4ecd8]'}`}>
                    {item.pattern.role === 'puxador' ? 'PUX' : 'COR'}
                  </span>
                  <span className="truncate font-bold text-[11px]">{item.pattern.name}</span>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  {item.isNaturalSibling && <span className="px-1 py-0 rounded bg-emerald-600/20 text-emerald-800 dark:text-emerald-300 text-[9.5px] font-bold">{t('copyScoreNaturalBadge')}</span>}
                  {item.hasDifferentLyrics && <span className="px-1 py-0 rounded bg-amber-500/20 text-amber-900 dark:text-amber-300 text-[9.5px] font-bold">{t('copyScoreDiffLyricsBadge')}</span>}
                  {item.hasOwnAudio && <span className="px-1 py-0 rounded bg-[var(--cordel-subcard-bg)] text-[9.5px] opacity-80">{t('copyScoreOwnAudioBadge')}</span>}
                </div>
              </label>
            ))}
          </div>

          <button
            type="button"
            disabled={selectedIds.length === 0}
            onClick={handleApply}
            className="cordel-btn-primary w-full py-1.5 px-3 rounded font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-40"
          >
            <Check className="w-3.5 h-3.5" />
            <span>{t('copyScoreApplyBtn', { count: selectedIds.length })}</span>
          </button>
        </div>
      )}
    </div>
  );
};
