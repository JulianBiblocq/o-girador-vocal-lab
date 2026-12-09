/**
 * PianoRollViewportHeaderBar.tsx
 * Barre d'en-tête compacte du Piano Roll regroupant le titre de tessiture (« PIANO ROLL • C2 -> C5 »),
 * l'aide contextuelle, le sélecteur de hauteur de brique [ S | M | L ] et le zoom horizontal (< 105 L utiles).
 */
import React from 'react';
import { Piano, Drum, ZoomIn, Minus, Plus } from 'lucide-react';
import { formatMidiNoteLabel } from '../../utils/enharmonicNoteFormatter';
import { useLanguage } from '../../i18n/LanguageContext';
import type { PianoRollRowHeightPreset } from './pianoRollKeyboardMetrics';

export interface PianoRollViewportHeaderBarProps {
  isFolded: boolean;
  minMidi: number;
  maxMidi: number;
  preferFlats: boolean;
  zoomLevel: number;
  onSetZoom: (zoom: number) => void;
  rowHeightPreset: PianoRollRowHeightPreset;
  onChangeRowHeightPreset: (preset: PianoRollRowHeightPreset) => void;
  readOnly?: boolean;
}

export const PianoRollViewportHeaderBar: React.FC<PianoRollViewportHeaderBarProps> = ({
  isFolded,
  minMidi,
  maxMidi,
  preferFlats,
  zoomLevel,
  onSetZoom,
  rowHeightPreset,
  onChangeRowHeightPreset,
  readOnly = false,
}) => {
  const { t, language } = useLanguage();
  const isBr = language === 'br';
  const titleText = isFolded
    ? (isBr ? `PISTA RÍTMICA (NOTAS RECOLHIDAS • ${zoomLevel.toFixed(1)}x)` : `PISTE RYTHMIQUE (NOTES REPLIÉES • ${zoomLevel.toFixed(1)}x)`)
    : `PIANO ROLL • ${formatMidiNoteLabel(minMidi, preferFlats)} → ${formatMidiNoteLabel(maxMidi, preferFlats)} (${zoomLevel.toFixed(1)}x)`;
  const helpHint = readOnly
    ? t('rulerClickSeekHint')
    : isFolded
      ? t('pianoRollFoldedHelpHint')
      : t('pianoRollDirectHelpHint');

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono px-1 select-none">
      <div className="flex items-center gap-3 min-w-0">
        <span className="font-bold text-theme-accent flex items-center gap-1.5 shrink-0">
          {isFolded ? <Drum className="w-3.5 h-3.5" /> : <Piano className="w-3.5 h-3.5" />}
          <span>{titleText}</span>
        </span>
        <span className="text-[10px] text-theme-ink/70 hidden 2xl:inline truncate">{helpHint}</span>
      </div>

      {!readOnly && (
        <div className="flex items-center gap-1.5 shrink-0">
          {!isFolded && (
            <div
              className="flex items-center border border-theme-border/60 rounded overflow-hidden"
              title={t('pianoRollRowHeightTitle')}
            >
              {(['S', 'M', 'L'] as const).map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => onChangeRowHeightPreset(preset)}
                  className={`px-1.5 py-0.5 text-[10.5px] font-mono border-r last:border-r-0 border-theme-border/40 cursor-pointer ${
                    rowHeightPreset === preset
                      ? 'bg-theme-wood text-[#f4ecd8] font-bold'
                      : 'text-theme-ink/75 hover:bg-white/10'
                  }`}
                >
                  {preset}
                </button>
              ))}
            </div>
          )}

          <div className="flex items-center border border-theme-border/60 rounded overflow-hidden">
            <span className="px-1.5 py-0.5 text-xs text-theme-ink/60 border-r border-theme-border/40">
              <ZoomIn className="w-3.5 h-3.5" />
            </span>
            <button
              type="button"
              onClick={() => onSetZoom(zoomLevel / 1.25)}
              disabled={zoomLevel <= 1.01}
              title={t('pianoRollZoomOutAnchoredTitle')}
              className={`px-1.5 py-0.5 text-[11px] font-mono border-r border-theme-border/40 flex items-center justify-center ${
                zoomLevel > 1.01 ? 'text-theme-ink hover:bg-white/10 cursor-pointer' : 'opacity-40 cursor-not-allowed'
              }`}
            >
              <Minus className="w-3 h-3" />
            </button>
            {[1, 2, 4, 8].map((z) => (
              <button
                key={z}
                type="button"
                onClick={() => onSetZoom(z)}
                className={`px-2 py-0.5 text-[11px] font-mono border-r border-theme-border/40 cursor-pointer ${
                  Math.abs(zoomLevel - z) < 0.05 ? 'bg-theme-wood text-[#f4ecd8] font-bold' : 'text-theme-ink/70 hover:bg-white/10'
                }`}
              >
                {z}x
              </button>
            ))}
            <button
              type="button"
              onClick={() => onSetZoom(zoomLevel * 1.25)}
              disabled={zoomLevel >= 11.99}
              title={t('pianoRollZoomInAnchoredTitle')}
              className={`px-1.5 py-0.5 text-[11px] font-mono flex items-center justify-center ${
                zoomLevel < 11.99 ? 'text-theme-ink hover:bg-white/10 cursor-pointer' : 'opacity-40 cursor-not-allowed'
              }`}
            >
              <Plus className="w-3 h-3" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
