/**
 * PuxadorProfileStampPopover.tsx
 * Poinçon compact « Qui chante ? » (Empreinte vocale du Puxador & Calibration vocale adaptative)
 * dans l'en-tête Studio, sans jargon interdit et avec icônes SVG monochromes currentColor.
 */
import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { PUXADOR_PROFILE_IDS } from '../../types/puxadorVocalProfile.types';
import { usePuxadorProfileStore } from '../../store/usePuxadorProfileStore';
import { useToadaProject } from '../../context/ToadaProjectContext';
import { useLanguage } from '../../i18n/LanguageContext';
import { PuxadorProfileAxesSummary, VoiceprintSvgIcon } from './PuxadorProfileAxesSummary';

export const PuxadorProfileStampPopover: React.FC = () => {
  const { project, setProjectSilent } = useToadaProject();
  const { t } = useLanguage();
  const profiles = usePuxadorProfileStore((s) => s.profiles);
  const activeProfileId = usePuxadorProfileStore((s) => s.activeProfileId);
  const selectProfile = usePuxadorProfileStore((s) => s.selectProfile);
  const createProfile = usePuxadorProfileStore((s) => s.createProfile);
  const deleteProfile = usePuxadorProfileStore((s) => s.deleteProfile);
  const resetProfileImprint = usePuxadorProfileStore((s) => s.resetProfileImprint);

  const [isOpen, setIsOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const popRef = useRef<HTMLDivElement>(null);

  const activeProfile = profiles.find((p) => p.id === activeProfileId) ?? profiles[0];

  useEffect(() => {
    const projProfId = project.activePuxadorProfileId;
    if (projProfId && projProfId !== activeProfileId && profiles.some((p) => p.id === projProfId)) {
      selectProfile(projProfId);
    }
  }, [project.id, project.activePuxadorProfileId, activeProfileId, profiles, selectProfile]);

  useEffect(() => {
    const onOut = (e: MouseEvent) => {
      if (popRef.current && !popRef.current.contains(e.target as Node)) setIsOpen(false);
    };
    const onClose = () => setIsOpen(false);
    document.addEventListener('mousedown', onOut);
    window.addEventListener('cordel-close-popovers', onClose);
    return () => {
      document.removeEventListener('mousedown', onOut);
      window.removeEventListener('cordel-close-popovers', onClose);
    };
  }, []);

  const handleSelectProfile = (id: string) => {
    selectProfile(id);
    setProjectSilent((prev) => (prev.activePuxadorProfileId === id ? prev : { ...prev, activePuxadorProfileId: id }));
  };

  const handleCreateProfile = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed) return;
    const created = createProfile(trimmed);
    setProjectSilent((prev) => ({ ...prev, activePuxadorProfileId: created.id }));
    setNewName('');
  };

  const handleReset = () => {
    if (!activeProfile || activeProfile.isNeutral) return;
    resetProfileImprint(activeProfile.id);
    const label = activeProfile.isPersonalDefault ? t('puxadorPersonalDefaultName') : activeProfile.name;
    window.dispatchEvent(new CustomEvent('app-toast', { detail: { type: 'info', message: t('puxadorResetImprintToast', { name: label }) } }));
  };

  const resolveLabel = (prof?: typeof activeProfile) =>
    prof?.isNeutral ? t('puxadorNeutralLabel') : prof?.isPersonalDefault ? t('puxadorPersonalDefaultName') : prof?.name || t('puxadorPersonalDefaultName');
  const displayName = resolveLabel(activeProfile);

  return (
    <div className="relative inline-flex items-center" ref={popRef}>
      <button
        type="button"
        onClick={() => setIsOpen((v) => !v)}
        title={t('puxadorStampTitle')}
        className="h-8 px-1.5 2xl:px-2 cordel-card-sm text-xs font-mono font-bold inline-flex items-center gap-1 whitespace-nowrap hover:border-amber-500/70 transition-colors cursor-pointer max-w-[92px] 2xl:max-w-[175px]"
      >
        <VoiceprintSvgIcon className="w-3.5 h-3.5 text-theme-accent shrink-0" />
        <span className="truncate text-[var(--cordel-text)]">{displayName}</span>
        {!activeProfile?.isNeutral && (
          <span className="px-1 py-0.2 rounded bg-theme-wood text-[var(--cordel-on-primary)] text-[10px] font-black shrink-0">
            {activeProfile?.validatedBlocksCount ?? 0}
          </span>
        )}
        <ChevronDown className="w-3 h-3 opacity-60 shrink-0" />
      </button>

      {isOpen && (
        <div className="absolute top-9 right-0 z-[100] w-80 max-w-[92vw] cordel-card p-3 bg-[var(--cordel-surface)] text-[var(--cordel-text)] border border-[var(--cordel-border-panel)] shadow-lg flex flex-col gap-2 text-xs font-mono rounded">
          <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-[var(--cordel-border-sub)]">
            <div className="flex flex-col">
              <span className="font-black uppercase text-[var(--cordel-text)]">{t('puxadorPopoverTitle')}</span>
              <span className="text-[10px] opacity-75">{t('puxadorAdaptiveLabel')}</span>
            </div>
            <span className="text-[10px] font-bold opacity-80">
              {t('puxadorLearnedCount', { count: activeProfile?.validatedBlocksCount ?? 0 })}
            </span>
          </div>

          <div className="flex flex-col gap-1 max-h-40 overflow-y-auto cordel-scrollbar">
            {profiles.map((prof) => {
              const isSelected = prof.id === activeProfile?.id;
              const isSys = prof.isNeutral || prof.id === PUXADOR_PROFILE_IDS.PERSONAL;
              const label = resolveLabel(prof);
              return (
                <div key={prof.id} className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => handleSelectProfile(prof.id)}
                    className={`flex-1 px-2 py-1 rounded text-left flex items-center justify-between gap-1.5 cursor-pointer border ${isSelected ? 'cordel-btn-primary border-[var(--cordel-border)] font-black' : 'cordel-card-sm border-transparent hover:border-[var(--cordel-border-sub)]'}`}
                  >
                    <span className="truncate">{label}</span>
                    {!prof.isNeutral && <span className="text-[10px] opacity-80 shrink-0">{prof.validatedBlocksCount}</span>}
                  </button>
                  {!isSys && (
                    <button
                      type="button"
                      onClick={() => deleteProfile(prof.id)}
                      title={t('puxadorDeleteProfileTitle')}
                      className="p-1 cordel-card-sm hover:text-red-500 cursor-pointer rounded"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>

          <form onSubmit={handleCreateProfile} className="flex items-center gap-1.5 pt-1 border-t border-[var(--cordel-border-sub)]">
            <input
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder={t('puxadorNewProfilePlaceholder')}
              className="flex-1 min-w-0 px-2 py-1 cordel-card-sm bg-transparent text-xs font-mono text-[var(--cordel-text)] rounded"
            />
            <button type="submit" className="px-2 py-1 cordel-btn-primary rounded font-bold inline-flex items-center gap-1 cursor-pointer shrink-0">
              <Plus className="w-3 h-3" />
              <span>{t('puxadorAddProfileBtn')}</span>
            </button>
          </form>

          {activeProfile?.isNeutral ? (
            <p className="text-[11px] opacity-75 pt-1 border-t border-[var(--cordel-border-sub)]">
              {t('puxadorNeutralReadOnlyHint')}
            </p>
          ) : (
            <>
              {activeProfile && <PuxadorProfileAxesSummary profile={activeProfile} />}
              <button
                type="button"
                onClick={handleReset}
                className="w-full mt-0.5 py-1 px-2 cordel-card-sm rounded font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer hover:border-amber-500/70"
              >
                <RotateCcw className="w-3 h-3 text-theme-accent" />
                <span>{t('puxadorResetImprintBtn')}</span>
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
};
