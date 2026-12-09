/**
 * PhraseProgressDashboard.tsx
 * Table de bord par phrase au Livret 1 : affiche chaque phrase unique (Puxador / Coro),
 * ses 3 états SVG monochromes (Audio, Calage T1, Mélodie & Empreinte) et les accès directs 1-clic (< 155 L utiles).
 */
import React, { useMemo } from 'react';
import { Mic, Music, Scissors } from 'lucide-react';
import { useToadaProject } from '../../context/ToadaProjectContext';
import { useVocalTransportStore, type LivretType } from '../../stores/useVocalTransportStore';
import { useLanguage } from '../../i18n/LanguageContext';
import { computePhraseProgressRows } from '../../utils/tripleSyncStatusHelper';
import { VoiceprintSvgIcon } from '../header/PuxadorProfileAxesSummary';
import { PhraseStateBadge } from './PhraseStateBadge';

export const PhraseProgressDashboard: React.FC = () => {
  const { project, activePattern, setActivePatternId } = useToadaProject();
  const setActiveLivret = useVocalTransportStore((s) => s.setActiveLivret);
  const { t, language } = useLanguage();
  const isBr = language === 'br';
  const measureSuffix = isBr ? 'C' : 'M';

  const rows = useMemo(() => computePhraseProgressRows(project), [project]);
  if (rows.length === 0) return null;

  const readyCount = rows.filter((r) => r.hasAudio && r.isCalageDone && r.isMelodyValidated).length;

  const openPhraseAt = (patternId: string, livret: LivretType) => {
    setActivePatternId(patternId);
    setActiveLivret(livret);
  };

  return (
    <section className="cordel-card p-3 rounded flex flex-col gap-2.5 text-xs font-mono">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-1.5 border-b border-[var(--cordel-border-sub)]">
        <span className="font-black uppercase tracking-wider text-theme-ink">
          {t('phraseDashboardTitle')}
        </span>
        <div className="flex flex-wrap items-center gap-2 text-[10.5px] font-bold text-[var(--cordel-secondary-text)]">
          <span className="inline-flex items-center gap-1"><Mic className="w-3 h-3" />{t('phraseDashboardAudioCol')}</span>
          <span className="inline-flex items-center gap-1"><Scissors className="w-3 h-3" />{t('phraseDashboardCalageCol')}</span>
          <span className="inline-flex items-center gap-1"><Music className="w-3 h-3" />{t('phraseDashboardMelodyCol')}</span>
          <span className="px-2 py-0.5 rounded bg-theme-wood text-[var(--cordel-on-primary)] font-black">
            {readyCount}/{rows.length}
          </span>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
        {rows.map((row) => {
          const isPux = row.pattern.role === 'puxador';
          const isActive = row.pattern.id === activePattern.id;
          const nextLivret: LivretType = !row.hasAudio ? 'prise' : !row.isCalageDone ? 'calage' : 'melodia';

          return (
            <div
              key={row.pattern.id}
              className={`p-2 rounded border flex flex-wrap items-center justify-between gap-2 transition-colors ${
                isActive
                  ? 'border-amber-500 bg-amber-500/10'
                  : 'border-[var(--cordel-border-sub)] bg-[var(--cordel-subcard-bg)]'
              }`}
            >
              <div className="flex flex-col gap-0.5 min-w-0 flex-1">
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
                  <span className="text-[10px] opacity-70 shrink-0">
                    ({row.pattern.measuresCount}{measureSuffix})
                  </span>
                </div>
                {row.pattern.assignedLyricsText && (
                  <span className="text-[10.5px] text-[var(--cordel-secondary-text)] truncate">
                    {row.pattern.assignedLyricsText}
                  </span>
                )}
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

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => openPhraseAt(row.pattern.id, 'prise')}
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
                  onClick={() => openPhraseAt(row.pattern.id, 'calage')}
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
                  onClick={() => openPhraseAt(row.pattern.id, 'melodia')}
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
        })}
      </div>
    </section>
  );
};
