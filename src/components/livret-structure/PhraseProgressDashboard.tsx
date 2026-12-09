/**
 * PhraseProgressDashboard.tsx
 * Table de bord par phrase au Livret 1 : affiche chaque phrase unique (Puxador / Coro),
 * ses badges structurels, ses 3 états SVG monochromes, ses accès directs 1-clic
 * et le détail Paroles / [Phon.] de la phrase sélectionnée (< 75 L utiles).
 */
import React, { useMemo } from 'react';
import { Mic, Music, Scissors } from 'lucide-react';
import { useToadaProject } from '../../context/ToadaProjectContext';
import { useVocalTransportStore, type LivretType } from '../../stores/useVocalTransportStore';
import { useLanguage } from '../../i18n/LanguageContext';
import { computePhraseProgressRows } from '../../utils/tripleSyncStatusHelper';
import { PhraseProgressCard } from './PhraseProgressCard';

interface PhraseProgressDashboardProps {
  selectedPhraseDetail?: React.ReactNode;
}

export const PhraseProgressDashboard: React.FC<PhraseProgressDashboardProps> = ({ selectedPhraseDetail }) => {
  const { project, activePattern, setActivePatternId } = useToadaProject();
  const setActiveLivret = useVocalTransportStore((s) => s.setActiveLivret);
  const { t } = useLanguage();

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
        {rows.map((row) => (
          <PhraseProgressCard
            key={row.pattern.id}
            row={row}
            isActive={row.pattern.id === activePattern.id}
            onSelect={setActivePatternId}
            onOpenLivret={openPhraseAt}
          />
        ))}
      </div>

      {selectedPhraseDetail && (
        <div className="pt-2.5 border-t border-[var(--cordel-border-sub)]">
          {selectedPhraseDetail}
        </div>
      )}
    </section>
  );
};
