/**
 * PwaInstallButton.tsx
 * Bouton d'installation PWA libellé (icône SVG monochrome Cordel + « Installer » / « Instalar »), affiché tant que
 * l'application n'est pas installée, en Studio comme en Vue Élève (< 40 lignes).
 */
import React from 'react';
import { useLanguage } from '../../i18n/LanguageContext';
import { InstallIcon } from '../icons/CordelActionIcons';

interface Props { isInstalled: boolean; onInstall: () => void; }

export const PwaInstallButton: React.FC<Props> = ({ isInstalled, onInstall }) => {
  const { t } = useLanguage();
  if (isInstalled) return null;
  return (
    <button
      type="button" onClick={onInstall} title={t('pwaInstallBtn')} aria-label={t('pwaInstallBtn')}
      className="h-8 w-8 2xl:w-auto 2xl:px-2.5 cordel-btn-primary rounded text-xs font-mono font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
    >
      <InstallIcon className="w-3.5 h-3.5 shrink-0" />
      <span className="hidden 2xl:inline">{t('pwaInstallBtn')}</span>
    </button>
  );
};
