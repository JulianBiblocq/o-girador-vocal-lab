/**
 * CabinePuxadorReminderBar.tsx
 * Rappel compact et cliquable « Qui chante ? » en barre de préparation Cabine (Livret 2),
 * synchronisé avec PuxadorProfileStampPopover de l'en-tête et permettant une bascule rapide vers Voix neutre.
 */
import React, { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, RefreshCw } from 'lucide-react';
import { PUXADOR_PROFILE_IDS, type PuxadorVocalProfile } from '../../types/puxadorVocalProfile.types';
import { usePuxadorProfileStore } from '../../store/usePuxadorProfileStore';
import { useToadaProject } from '../../context/ToadaProjectContext';
import { useLanguage } from '../../i18n/LanguageContext';
import { VoiceprintSvgIcon } from '../header/PuxadorProfileAxesSummary';

interface CabinePuxadorReminderBarProps {
  disabled?: boolean;
}

export const CabinePuxadorReminderBar: React.FC<CabinePuxadorReminderBarProps> = ({ disabled = false }) => {
  const { project, setProjectSilent } = useToadaProject();
  const { t } = useLanguage();
  const profiles = usePuxadorProfileStore((s) => s.profiles);
  const activeProfileId = usePuxadorProfileStore((s) => s.activeProfileId);
  const selectProfile = usePuxadorProfileStore((s) => s.selectProfile);

  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const activeProfile = profiles.find((p) => p.id === activeProfileId) ?? profiles[0];
  const lastNonNeutral = profiles.find((p) => !p.isNeutral && p.id !== activeProfile?.id)
    ?? profiles.find((p) => p.id === PUXADOR_PROFILE_IDS.PERSONAL)
    ?? profiles.find((p) => !p.isNeutral);

  useEffect(() => {
    const projProfId = project.activePuxadorProfileId;
    if (projProfId && projProfId !== activeProfileId && profiles.some((p) => p.id === projProfId)) {
      selectProfile(projProfId);
    }
  }, [project.id, project.activePuxadorProfileId, activeProfileId, profiles, selectProfile]);

  useEffect(() => {
    const onOut = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) setIsOpen(false);
    };
    const onClose = () => setIsOpen(false);
    document.addEventListener('mousedown', onOut);
    window.addEventListener('cordel-close-popovers', onClose);
    return () => {
      document.removeEventListener('mousedown', onOut);
      window.removeEventListener('cordel-close-popovers', onClose);
    };
  }, []);

  const resolveLabel = (prof?: PuxadorVocalProfile): string => {
    if (!prof) return t('puxadorPersonalDefaultName');
    if (prof.isNeutral) return t('puxadorNeutralLabel');
    if (prof.isPersonalDefault) return t('puxadorPersonalDefaultName');
    return prof.name;
  };

  const applyProfile = (id: string) => {
    if (disabled) return;
    selectProfile(id);
    setProjectSilent((prev) => (prev.activePuxadorProfileId === id ? prev : { ...prev, activePuxadorProfileId: id }));
    setIsOpen(false);
  };

  const handleQuickNeutralToggle = () => {
    if (disabled || !activeProfile) return;
    if (activeProfile.isNeutral) {
      if (lastNonNeutral) applyProfile(lastNonNeutral.id);
    } else {
      applyProfile(PUXADOR_PROFILE_IDS.NEUTRAL);
    }
  };

  const isNeutral = Boolean(activeProfile?.isNeutral);

  return (
    <div
      ref={containerRef}
      className="relative flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 rounded cordel-card-sm border border-[var(--cordel-border-sub)] text-[11px] font-mono select-none"
    >
      <div className="flex items-center gap-2 min-w-0">
        <span className="font-bold text-[var(--cordel-secondary-text)] uppercase tracking-wider shrink-0">
          {t('cabineWhoSingsLabel')}
        </span>
        <button
          type="button"
          disabled={disabled}
          onClick={() => setIsOpen((v) => !v)}
          title={t('cabineWhoSingsSwitchTitle')}
          className="px-2 py-0.5 cordel-card-sm rounded font-bold inline-flex items-center gap-1.5 cursor-pointer hover:border-amber-500/70 disabled:opacity-50 max-w-[260px]"
        >
          <VoiceprintSvgIcon className="w-3.5 h-3.5 text-theme-accent shrink-0" />
          <span className="truncate text-[var(--cordel-text)]">{resolveLabel(activeProfile)}</span>
          {!isNeutral && (
            <span className="px-1 rounded bg-theme-wood text-[var(--cordel-on-primary)] text-[10px] font-black shrink-0">
              {activeProfile?.validatedBlocksCount ?? 0}
            </span>
          )}
          <ChevronDown className="w-3 h-3 opacity-60 shrink-0" />
        </button>
      </div>

      <button
        type="button"
        disabled={disabled}
        onClick={handleQuickNeutralToggle}
        title={t('cabineWhoSingsSwitchTitle')}
        className={`px-2 py-0.5 rounded font-bold inline-flex items-center gap-1 cursor-pointer border transition-colors disabled:opacity-50 ${
          isNeutral
            ? 'bg-stone-700 text-[#f4ecd8] border-stone-500'
            : 'cordel-card-sm text-[var(--cordel-text)] hover:border-amber-500/70'
        }`}
      >
        <RefreshCw className="w-3 h-3 text-theme-accent shrink-0" />
        <span>{isNeutral ? t('cabineWhoSingsQuickTogglePersonal') : t('cabineWhoSingsQuickToggleNeutral')}</span>
      </button>

      {isOpen && !disabled && (
        <div className="absolute left-2.5 top-full mt-1 z-[90] w-72 max-w-[92vw] cordel-card p-2 bg-[var(--cordel-surface)] text-[var(--cordel-text)] border border-[var(--cordel-border-panel)] shadow-lg flex flex-col gap-1 rounded">
          {profiles.map((prof) => {
            const isSelected = prof.id === activeProfile?.id;
            return (
              <button
                key={prof.id}
                type="button"
                onClick={() => applyProfile(prof.id)}
                className={`w-full px-2 py-1 rounded text-left flex items-center justify-between gap-2 cursor-pointer border ${
                  isSelected
                    ? 'cordel-btn-primary border-[var(--cordel-border)] font-black'
                    : 'cordel-card-sm border-transparent hover:border-[var(--cordel-border-sub)]'
                }`}
              >
                <span className="inline-flex items-center gap-1.5 truncate">
                  {isSelected && <Check className="w-3 h-3 shrink-0" />}
                  <span className="truncate">{resolveLabel(prof)}</span>
                </span>
                {!prof.isNeutral && <span className="text-[10px] opacity-80 shrink-0">{prof.validatedBlocksCount}</span>}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
