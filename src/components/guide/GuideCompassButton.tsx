/**
 * GuideCompassButton.tsx
 * Bouton Boussole Cordel du Guide Interactif — reprend exactement l'icône SVG `XiloCompass`
 * d'Organizador (tracé gravure monochrome `currentColor`) et ouvre le Guide sur le Pôle contextuel.
 */
import React from 'react';
import { useLanguage } from '../../i18n/LanguageContext';
import { useVocalTransportStore } from '../../stores/useVocalTransportStore';
import { useCantadorGuideStore } from './useCantadorGuideStore';

/** Icône SVG Boussole Cordel identique au tracé `XiloCompass` d'Organizador. */
export const OrganizadorCompassSvg: React.FC<{ size?: number; className?: string }> = ({
  size = 15,
  className = '',
}) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.5"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
    className={`shrink-0 ${className}`}
  >
    <circle cx="12" cy="12" r="10" strokeWidth="2.5" />
    <polygon points="12 3 14 10 21 12 14 14 12 21 10 14 3 12 10 10" strokeWidth="2" fill="currentColor" />
    <circle cx="12" cy="12" r="2" fill="none" strokeWidth="2.5" />
    <path d="M4 4 L6 6 M20 4 L18 6 M4 20 L6 18 M20 20 L18 18" strokeWidth="2" />
  </svg>
);

export const GuideCompassButton: React.FC = () => {
  const { t } = useLanguage();
  const activeLivret = useVocalTransportStore((s) => s.activeLivret);
  const viewRoleMode = useVocalTransportStore((s) => s.viewRoleMode);
  const isOpen = useCantadorGuideStore((s) => s.isOpen);
  const openContextualGuide = useCantadorGuideStore((s) => s.openContextualGuide);

  return (
    <button
      type="button"
      data-testid="guide-compass-btn"
      onClick={() => openContextualGuide(activeLivret, viewRoleMode === 'eleve')}
      title={t('guideCompassBtnTooltip')}
      aria-label={t('guideCompassBtnAria')}
      aria-expanded={isOpen}
      className={`h-8 px-1.5 2xl:px-2 text-[11px] font-mono font-bold inline-flex items-center gap-1 rounded cursor-pointer transition-colors shrink-0 ${
        isOpen
          ? 'bg-theme-wood text-[var(--cordel-on-primary)] border border-[var(--cordel-accent)]'
          : 'cordel-card-sm text-theme-ink hover:border-amber-500/60'
      }`}
    >
      <OrganizadorCompassSvg size={15} className={isOpen ? 'text-[var(--cordel-on-primary)]' : 'text-theme-accent'} />
      <span className="hidden sm:inline whitespace-nowrap">{t('guideCompassBtnLabel')}</span>
    </button>
  );
};
