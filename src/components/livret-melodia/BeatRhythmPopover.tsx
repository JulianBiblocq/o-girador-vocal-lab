/**
 * BeatRhythmPopover.tsx
 * Palette flottante horizontale Cordel de sélection de figure rythmique en 1 clic (< 120 lignes).
 */
import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { MARACATU_BEAT_PRESETS } from './beatRhythmHelpers';
import { useLanguage } from '../../i18n/LanguageContext';

interface BeatRhythmPopoverProps {
  beatIndex: number; anchorRect: DOMRect; matchedPresetId: string | null;
  onSelectPreset: (presetId: string) => void; onClose: () => void;
}

const PulseSvg: React.FC<{ kind: string }> = ({ kind }) => {
  if (kind === 'silence') {
    return <svg viewBox="0 0 18 12" className="w-4 h-3 shrink-0" fill="currentColor" aria-hidden="true">{[2, 6.5, 11, 15.5].map((cx) => <circle key={cx} cx={cx} cy="6" r="1.2" opacity="0.65" />)}</svg>;
  }
  if (kind === '1---') {
    return <svg viewBox="0 0 18 12" className="w-4 h-3 shrink-0" fill="currentColor" aria-hidden="true"><rect x="1" y="1.5" width="3.2" height="9" rx="0.8" /><rect x="5.2" y="5" width="11.8" height="2" rx="0.8" opacity="0.75" /></svg>;
  }
  if (kind === 'triplet') {
    return <svg viewBox="0 0 18 12" className="w-4 h-3 shrink-0" fill="currentColor" aria-hidden="true"><path d="M1.5 3.5V1.5H16.5V3.5" fill="none" stroke="currentColor" strokeWidth="1.2" />{[2, 7.4, 12.8].map((x) => <rect key={x} x={x} y="4.5" width="3.2" height="6.5" rx="0.7" />)}</svg>;
  }
  const activeMap: Record<string, number[]> = { '1-3': [0, 2], '2-4': [1, 3], '1-2-4': [0, 1, 3], '_2-3-4': [1, 2, 3], '1-2-3-4': [0, 1, 2, 3] };
  const onsets = new Set(activeMap[kind] || [0]);
  return (
    <svg viewBox="0 0 18 12" className="w-4 h-3 shrink-0" fill="currentColor" aria-hidden="true">
      {[0, 1, 2, 3].map((s) => onsets.has(s) ? <rect key={s} x={1 + s * 4.2} y="1.5" width="3" height="9" rx="0.7" /> : <rect key={s} x={1 + s * 4.2} y="8.2" width="3" height="2.2" rx="0.6" opacity="0.35" />)}
    </svg>
  );
};

export const BeatRhythmPopover: React.FC<BeatRhythmPopoverProps> = ({
  beatIndex, anchorRect, matchedPresetId, onSelectPreset, onClose,
}) => {
  const { t, language } = useLanguage();
  const popRef = useRef<HTMLDivElement>(null);
  const [coords, setCoords] = useState<{ left: number; top: number; placeAbove: boolean }>(() => {
    const placeAbove = anchorRect.top > 90;
    const estWidth = 680;
    const rawLeft = anchorRect.left + anchorRect.width / 2 - estWidth / 2;
    const left = Math.max(8, Math.min(window.innerWidth - estWidth - 8, rawLeft));
    return { left, top: placeAbove ? anchorRect.top - 6 : anchorRect.bottom + 6, placeAbove };
  });

  useEffect(() => {
    const el = popRef.current;
    if (el) {
      const w = el.offsetWidth;
      const rawLeft = anchorRect.left + anchorRect.width / 2 - w / 2;
      const left = Math.max(8, Math.min(window.innerWidth - w - 8, rawLeft));
      const placeAbove = anchorRect.top > el.offsetHeight + 16;
      setCoords({ left, top: placeAbove ? anchorRect.top - 6 : anchorRect.bottom + 6, placeAbove });
    }
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target || popRef.current?.contains(target)) return;
      if (target.closest(`[data-rhythm-trigger="${beatIndex}"]`)) return;
      onClose();
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    const onScrollOrResize = () => onClose();
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', onScrollOrResize);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onScrollOrResize);
    };
  }, [anchorRect, beatIndex, onClose]);

  const pick = (id: string) => { onSelectPreset(id); onClose(); };
  const btnCls = (active: boolean) =>
    `h-7 px-2.5 rounded border font-mono text-[11px] whitespace-nowrap inline-flex items-center gap-1.5 cursor-pointer transition-colors shrink-0 ${
      active
        ? 'bg-[#9a3412] text-[#f4ecd8] border-[#9a3412] font-black shadow-2xs'
        : 'cordel-card-sm text-theme-ink font-bold hover:border-amber-500/80 hover:bg-amber-500/15'
    }`;

  return createPortal(
    <div
      ref={popRef}
      role="dialog"
      aria-label={`T${beatIndex + 1}`}
      style={{ position: 'fixed', left: `${coords.left}px`, top: `${coords.top}px`, transform: coords.placeAbove ? 'translateY(-100%)' : 'none' }}
      className="z-[120] cordel-card border-2 border-[var(--cordel-border-panel)] shadow-xl px-2.5 py-1.5 rounded flex items-center gap-1.5 flex-nowrap overflow-x-auto max-w-[96vw] select-none"
    >
      <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-[#9a3412] dark:text-amber-300 font-mono text-[10px] font-black whitespace-nowrap shrink-0">
        T{beatIndex + 1}
      </span>
      <button type="button" onClick={() => pick('silence')} title={t('rhythmSilenceTitle')} className={btnCls(matchedPresetId === 'silence')}>
        <PulseSvg kind="silence" /><span>{t('rhythmSilenceBtn')}</span>
      </button>
      {MARACATU_BEAT_PRESETS.map((p) => (
        <button key={p.id} type="button" onClick={() => pick(p.id)} title={language === 'br' ? p.titleBr : p.titleFr} className={btnCls(matchedPresetId === p.id)}>
          <PulseSvg kind={p.id} /><span>{p.label}</span>
        </button>
      ))}
      <button type="button" onClick={() => pick('triplet')} className={btnCls(matchedPresetId === 'triplet')}>
        <PulseSvg kind="triplet" /><span>{t('rhythmTripletPopoverBtn')}</span>
      </button>
    </div>,
    document.body
  );
};
