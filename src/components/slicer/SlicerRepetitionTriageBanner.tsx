/**
 * SlicerRepetitionTriageBanner.tsx
 * Bandeau récapitulatif du Sas de Tri des répétitions (Slicer Multi-Blocs) :
 * affiché dès qu'une phrase possède >= 2 tranches candidates, permet l'écoute A vs B
 * et le choix de la prise retenue avant assignation (< 165 L utiles).
 */
import React from 'react';
import { AlertTriangle, CheckCircle2, Circle, Play, Repeat, Square } from 'lucide-react';
import type { SliceSegment } from '../../types/slicerSegments.types';
import type { SliceTriageAnalysis } from '../../utils/slicerRepetitionTriageHelper';
import { useLanguage } from '../../i18n/LanguageContext';

interface SlicerRepetitionTriageBannerProps {
  triage: SliceTriageAnalysis;
  segments: SliceSegment[];
  playingSegmentId: string | null;
  onPlaySegment: (seg: SliceSegment) => void;
  onSelectWinningTake: (patternId: string, sliceId: string) => void;
}

export const SlicerRepetitionTriageBanner: React.FC<SlicerRepetitionTriageBannerProps> = ({
  triage,
  segments,
  playingSegmentId,
  onPlaySegment,
  onSelectWinningTake,
}) => {
  const { t } = useLanguage();
  if (triage.groups.length === 0) return null;

  return (
    <div className="cordel-card p-2.5 rounded border border-amber-500/60 bg-amber-500/10 flex flex-col gap-2 text-xs font-mono">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-1.5 border-b border-amber-500/30">
        <span className="font-black text-[#9a3412] dark:text-amber-300 inline-flex items-center gap-1.5">
          <Repeat className="w-3.5 h-3.5 shrink-0" />
          <span>{t('slicerTriageBannerTitle', { count: triage.groups.length })}</span>
        </span>
        <span className="text-[10.5px] text-[var(--cordel-secondary-text)]">
          {t('slicerTriageBannerHint')}
        </span>
      </div>

      <div className="flex flex-col gap-1.5">
        {triage.groups.map((group) => {
          const isPux = group.role === 'puxador';
          return (
            <div
              key={group.patternId}
              className="p-2 rounded border border-[var(--cordel-border-sub)] bg-[var(--cordel-surface)] flex flex-wrap items-center justify-between gap-2"
            >
              <div className="flex items-center gap-1.5 min-w-0">
                <span
                  className={`px-1.5 py-0.5 rounded text-[9.5px] font-black uppercase text-white shrink-0 ${
                    isPux ? 'bg-[#9a3412]' : 'bg-[#0f766e]'
                  }`}
                >
                  {isPux ? 'PUX' : 'COR'}
                </span>
                <span className="font-bold text-theme-ink truncate">{group.patternName}</span>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {group.candidates.map((cand) => {
                  const seg = segments.find((s) => s.id === cand.segmentId);
                  const isPlaying = playingSegmentId === cand.segmentId;
                  const letter = String.fromCharCode(64 + cand.occurrenceIndex);
                  return (
                    <div
                      key={cand.segmentId}
                      className={`inline-flex items-center gap-1 px-1.5 py-1 rounded border transition-colors ${
                        cand.isWinner
                          ? 'border-emerald-600/70 bg-emerald-700/15 text-emerald-900 dark:text-emerald-200'
                          : 'border-[var(--cordel-border-sub)] bg-[var(--cordel-subcard-bg)] opacity-85'
                      }`}
                    >
                      {seg && (
                        <button
                          type="button"
                          onClick={() => onPlaySegment(seg)}
                          title={t('slicerTriageListenTakeTitle', { n: cand.segmentIndex + 1 })}
                          className="p-0.5 cordel-btn rounded cursor-pointer shrink-0"
                        >
                          {isPlaying ? (
                            <Square className="w-3 h-3 fill-current text-amber-500" />
                          ) : (
                            <Play className="w-3 h-3 fill-current text-theme-accent" />
                          )}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onSelectWinningTake(group.patternId, cand.segmentId)}
                        className="inline-flex items-center gap-1 font-bold text-[10.5px] cursor-pointer"
                      >
                        {cand.isWinner ? (
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        ) : (
                          <Circle className="w-3.5 h-3.5 opacity-60 shrink-0" />
                        )}
                        <span>
                          {letter} (#{cand.segmentIndex + 1} • {cand.quality.durationSec.toFixed(1)}s)
                        </span>
                      </button>
                      <span className="px-1 py-0.2 rounded bg-black/10 dark:bg-white/10 text-[9.5px] font-bold">
                        {t('slicerTriageScoreBadge', { score: cand.quality.score })}
                      </span>
                      {cand.quality.isClipped && (
                        <span className="px-1 py-0.2 rounded bg-red-600/20 text-red-700 dark:text-red-300 text-[9.5px] font-bold inline-flex items-center gap-0.5">
                          <AlertTriangle className="w-2.5 h-2.5 shrink-0" />
                          <span>{t('slicerTriageClippedBadge')}</span>
                        </span>
                      )}
                      {cand.quality.isTruncated && (
                        <span className="px-1 py-0.2 rounded bg-amber-600/20 text-amber-800 dark:text-amber-300 text-[9.5px] font-bold">
                          {t('slicerTriageTruncatedBadge')}
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
