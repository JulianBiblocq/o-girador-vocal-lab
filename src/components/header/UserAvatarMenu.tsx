/**
 * UserAvatarMenu.tsx
 * Avatar profil utilisateur rond Cordel, menu Auth et lanceur SSO complet de l'écosystème O Girador (< 160 L utiles).
 */
import React, { useState, useRef, useEffect } from 'react';
import { useOrganizadorAuth } from '../../hooks/useOrganizadorAuth';
import { useLanguage } from '../../i18n/LanguageContext';
import { launchEcosystemAppWithSso } from '../../services/crossAppSsoService';
import { ECOSYSTEM_MAP, type EcosystemApp } from '../../utils/ecosystemUrls';
import {
  User as UserIcon,
  LogOut,
  LogIn,
  Loader2,
  Smartphone,
  ExternalLink,
  Compass,
  BookOpen,
  ListMusic,
  Footprints,
  Gauge,
} from 'lucide-react';

interface UserAvatarMenuProps {
  isInstalled?: boolean;
  onInstall?: () => void;
}

interface SsoAppEntry {
  app: EcosystemApp;
  appLabel: string;
  labelKey:
    | 'navOpenOrquestrador'
    | 'navOpenOrganizadorRepertoire'
    | 'navOpenSequenciador'
    | 'navOpenDancador'
    | 'navOpenAfinador';
  Icon: React.ComponentType<{ className?: string }>;
}

const SSO_ECOSYSTEM_ENTRIES: readonly SsoAppEntry[] = [
  { app: 'orquestrador', appLabel: 'Orquestrador', labelKey: 'navOpenOrquestrador', Icon: Compass },
  { app: 'organizador', appLabel: 'Organizador', labelKey: 'navOpenOrganizadorRepertoire', Icon: BookOpen },
  { app: 'sequenciador', appLabel: 'Sequenciador', labelKey: 'navOpenSequenciador', Icon: ListMusic },
  { app: 'dancador', appLabel: 'Dançador', labelKey: 'navOpenDancador', Icon: Footprints },
  { app: 'afinador', appLabel: 'Afinador', labelKey: 'navOpenAfinador', Icon: Gauge },
];

export const UserAvatarMenu: React.FC<UserAvatarMenuProps> = ({ isInstalled = false, onInstall }) => {
  const { currentUser, photoURL, groupId, isLoading, loginWithGoogle, logout } = useOrganizadorAuth();
  const { t, locale } = useLanguage();
  const [isOpen, setIsOpen] = useState(false);
  const [failedAvatarSrc, setFailedAvatarSrc] = useState<string | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const avatarSrc = photoURL || currentUser?.photoURL || null;
  const avatarError = Boolean(avatarSrc && failedAvatarSrc === avatarSrc);

  useEffect(() => {
    const onClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setIsOpen(false);
    };
    const onClosePopovers = () => setIsOpen(false);
    document.addEventListener('mousedown', onClickOutside);
    window.addEventListener('cordel-close-popovers', onClosePopovers);
    return () => {
      document.removeEventListener('mousedown', onClickOutside);
      window.removeEventListener('cordel-close-popovers', onClosePopovers);
    };
  }, []);

  if (isLoading) {
    return (
      <div className="w-8 h-8 rounded-full cordel-card-sm flex items-center justify-center bg-[var(--cordel-subcard-bg)] text-[var(--cordel-secondary-text)] shrink-0">
        <Loader2 className="w-3.5 h-3.5 animate-spin" />
      </div>
    );
  }

  const displayName = currentUser?.displayName || currentUser?.email?.split('@')[0] || '';
  const initial = displayName ? displayName.charAt(0).toUpperCase() : '';
  const groupLabel = groupId ? groupId.charAt(0).toUpperCase() + groupId.slice(1).toLowerCase() : '';
  const visibleApps = SSO_ECOSYSTEM_ENTRIES.filter((entry) => ECOSYSTEM_MAP[entry.app]?.enabled !== false);

  return (
    <div className="relative inline-flex items-center" ref={menuRef}>
      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        title={currentUser ? displayName : (t('authLogin') || 'Connexion')}
        className="w-8 h-8 rounded-full overflow-hidden border border-[var(--cordel-border-sub)] shadow-sm cursor-pointer flex items-center justify-center bg-[var(--cordel-subcard-bg)] hover:opacity-90 transition-opacity shrink-0"
      >
        {avatarSrc && !avatarError ? (
          <img
            src={avatarSrc}
            alt=""
            referrerPolicy="no-referrer"
            onError={() => setFailedAvatarSrc(avatarSrc)}
            className="w-full h-full object-cover"
          />
        ) : currentUser ? (
          <span className="font-bold text-xs text-theme-ink font-mono">{initial}</span>
        ) : (
          <UserIcon className="w-4 h-4 text-theme-ink opacity-70" />
        )}
      </button>

      {isOpen && (
        <div className="absolute top-11 right-0 z-[100] w-64 cordel-card p-2.5 bg-[var(--cordel-surface)] text-[var(--cordel-text)] border border-[var(--cordel-border-panel)] shadow-lg flex flex-col gap-2 text-xs font-mono rounded">
          {!isInstalled && onInstall && (
            <button
              type="button"
              onClick={() => { setIsOpen(false); onInstall(); }}
              className="w-full p-1.5 flex items-center gap-2 text-[var(--cordel-accent-text)] hover:bg-[var(--cordel-subcard-bg)] rounded transition-colors cursor-pointer border border-[var(--cordel-border-sub)]"
            >
              <Smartphone className="w-3.5 h-3.5" />
              <span className="font-bold">{t('pwaInstallBtn') || (locale === 'br' ? 'Instalar' : 'Installer')}</span>
            </button>
          )}
          {currentUser ? (
            <>
              <div className="flex flex-col gap-0.5 pb-2 border-b border-[var(--cordel-border-sub)]">
                <span className="font-bold truncate text-[11px]">{displayName}</span>
                <span className="text-[10px] opacity-70 truncate">{currentUser.email}</span>
                {groupLabel && (
                  <span className="text-[10px] text-[var(--cordel-accent-text)] font-semibold mt-0.5">
                    {t('authGroupPrefix', { group: groupLabel })}
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => { setIsOpen(false); logout(); }}
                className="w-full p-1.5 flex items-center gap-2 text-red-700 dark:text-red-400 hover:bg-[var(--cordel-subcard-bg)] rounded transition-colors cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span className="font-bold">{t('authLogout') || 'Se déconnecter'}</span>
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => { setIsOpen(false); loginWithGoogle(); }}
              className="w-full p-2 flex items-center justify-center gap-2 cordel-btn-primary font-bold cursor-pointer rounded"
            >
              <LogIn className="w-3.5 h-3.5" />
              <span>{t('authLogin') || 'Se connecter'}</span>
            </button>
          )}
          <div className="flex flex-col gap-1 pt-1.5 border-t border-[var(--cordel-border-sub)]">
            {visibleApps.map(({ app, appLabel, labelKey, Icon }) => (
              <button
                key={app}
                type="button"
                onClick={() => {
                  setIsOpen(false);
                  void launchEcosystemAppWithSso(app, '', { appLabel });
                }}
                className="w-full p-1.5 flex items-center justify-between gap-2 hover:bg-[var(--cordel-subcard-bg)] rounded transition-colors cursor-pointer text-left"
              >
                <span className="inline-flex items-center gap-2 min-w-0">
                  <Icon className="w-3.5 h-3.5 opacity-80 shrink-0" />
                  <span className="font-bold truncate">{t(labelKey)}</span>
                </span>
                <ExternalLink className="w-3 h-3 opacity-70 shrink-0" />
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
