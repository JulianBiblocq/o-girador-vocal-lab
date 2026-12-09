/**
 * PhraseProgressCard.tsx
 * Carte cliquable de phrase au Livret 1 affichant ses badges structurels
 * (xN frise, XM, +Ana, +1T, durée audio), ses 3 états SVG et ses accès 1-clic (< 130 L utiles).
 */
import React from 'react';
import { Mic, Music, Scissors } from 'lucide-react';
import type { PhraseProgressRow } from '../../utils/phraseProgressHelper';
import type { LivretType } from '../../stores/useVocalTransportStore';
import { useLanguage } from '../../i18n/LanguageContext';
import { VoiceprintSvgIcon } from '../header/PuxadorProfileAxesSummary';
import { PhraseStateBadge } from './PhraseStateBadge';

interface PhraseProgressCardProps {
  row: PhraseProgressRow;
  isActive: boolean;
  onSelect: (patternId: string) => void;
  onOpenLivret: (patternId: string, livret: LivretType) => void;
}

export const PhraseProgressCard: React.FC<PhraseProgressCardProps> = ({
  row,
  isActive,
  onSelect,
  onOpenLivret,
}) => {
  const { t, language } = useLanguage();
  const isBr = language === 'br';
  const measureSuffix = isBr ? 'C' : 'M';
  const isPux = row.pattern.role === 'puxador';
  const nextLivret: LivretType = !row.hasAudio ? 'prise' : !row.isCalageDone ? 'calage' : 'melodia';

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onSelect(row.pattern.id);
    }
  };

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => onSelect(row.pattern.id)}
      onKeyDown={handleKeyDown}
      className={`p-2 rounded flex flex-wrap items-center justify-between gap-2 transition-colors cursor-pointer ${
        isActive
          ? 'border-2 border-amber-500 ring-1 ring-amber-500/40 bg-amber-500/12 shadow-xs'
          : 'border border-[var(--cordel-border-sub)] bg-[var(--cordel-subcard-bg)] hover:border-amber-500/50'
      }`}
    >
      <div className="flex flex-col gap-1 min-w-0 flex-1">
        <div className="flex items-center gap-1.5 min-w-0">
          <span
            className={`px-1.5 py-0.5 rounded text-[9.5px] font-black uppercase text-white shrink-0 ${
              isPux ? 'bg-[#9a3412]' : 'bg-[#0f766e]'
            }`}
          >
            {isPux ? 'PUX' : 'COR'}
          </span>
          <span className="font-bold text-theme-ink truncate">
            #{row.index} • {row.pattern.name}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1 text-[9.5px] font-bold">
          {row.usageCount > 0 ? (
            <span className="px-1 py-0.2 rounded border bg-teal-600/15 text-teal-800 dark:text-teal-300 border-teal-600/40">
              x{row.usageCount} {isBr ? 'friso' : 'frise'}
            </span>
          ) : (
            <span className="px-1 py-0.2 rounded border bg-amber-500/20 text-amber-900 dark:text-amber-300 border-amber-500/50">
              {isBr ? 'Não usado (0x)' : 'Inutilisé (0x)'}
            </span>
          )}
          <span className="px-1 py-0.2 rounded border bg-stone-500/15 text-theme-ink border-[var(--cordel-border-sub)]">
            {row.measuresCount}{measureSuffix}
          </span>
          {row.anacrusisBadge && (
            <span className="px-1 py-0.2 rounded border bg-amber-500/20 text-amber-800 dark:text-amber-300 border-amber-500/50">
              {row.anacrusisBadge}
            </span>
          )}
          {row.hasTailBeat && (
            <span className="px-1 py-0.2 rounded border bg-emerald-600/15 text-emerald-800 dark:text-emerald-300 border-emerald-600/40">
              +1T
            </span>
          )}
          {row.recordedDurationSec > 0 && (
            <span className="px-1 py-0.2 rounded border bg-emerald-600/12 text-emerald-800 dark:text-emerald-300 border-emerald-600/35">
              {row.recordedDurationSec.toFixed(1)}s
            </span>
          )}
        </div>
      </div>

      <div className="flex items-center gap-1 shrink-0">
        <PhraseStateBadge
          done={row.hasAudio}
          icon={<Mic className="w-3 h-3 shrink-0" />}
          label={`${t('phraseDashboardAudioCol')}: ${row.hasAudio ? t('phraseStateDone') : t('phraseStateMissing')}`}
        />
        <PhraseStateBadge
          done={row.isCalageDone}
          partial={row.hasAudio && !row.isCalageDone}
          icon={<Scissors className="w-3 h-3 shrink-0" />}
          label={`${t('phraseDashboardCalageCol')}: ${row.isCalageDone ? t('phraseStateDone') : row.hasAudio ? t('phraseStateDraft') : t('phraseStateMissing')}`}
        />
        <PhraseStateBadge
          done={row.isMelodyValidated}
          partial={row.hasNotes && !row.isMelodyValidated}
          icon={row.hasPCenterAnchors ? <VoiceprintSvgIcon className="w-3 h-3 shrink-0" /> : <Music className="w-3 h-3 shrink-0" />}
          label={`${t('phraseDashboardMelodyCol')}: ${row.isMelodyValidated ? t('phraseStateDone') : row.hasNotes ? t('phraseStateDraft') : t('phraseStateMissing')}`}
        />
      </div>

      <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
        <button
          type="button"
          onClick={() => onOpenLivret(row.pattern.id, 'prise')}
          className={`px-2 py-0.5 rounded text-[10.5px] font-bold inline-flex items-center gap-1 cursor-pointer border ${
            nextLivret === 'prise'
              ? 'cordel-btn-primary border-[var(--cordel-border)]'
              : 'cordel-card-sm hover:border-amber-500/70'
          }`}
        >
          <Mic className="w-3 h-3" />
          <span>{t('phraseActionRecordBtn')}</span>
        </button>
        <button
          type="button"
          onClick={() => onOpenLivret(row.pattern.id, 'calage')}
          className={`px-2 py-0.5 rounded text-[10.5px] font-bold inline-flex items-center gap-1 cursor-pointer border ${
            nextLivret === 'calage'
              ? 'cordel-btn-primary border-[var(--cordel-border)]'
              : 'cordel-card-sm hover:border-amber-500/70'
          }`}
        >
          <Scissors className="w-3 h-3" />
          <span>{t('phraseActionCalageBtn')}</span>
        </button>
        <button
          type="button"
          onClick={() => onOpenLivret(row.pattern.id, 'melodia')}
          className={`px-2 py-0.5 rounded text-[10.5px] font-bold inline-flex items-center gap-1 cursor-pointer border ${
            nextLivret === 'melodia' && !row.isMelodyValidated
              ? 'cordel-btn-primary border-[var(--cordel-border)]'
              : 'cordel-card-sm hover:border-amber-500/70'
          }`}
        >
          <Music className="w-3 h-3" />
          <span>{t('phraseActionMelodiaBtn')}</span>
        </button>
      </div>
    </div>
  );
};
