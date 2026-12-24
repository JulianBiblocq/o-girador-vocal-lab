/**
 * GuideHeaderAndSidebar.tsx
 * En-tête bilingue Cordel (bascule thème, FR | BR, fermeture) et colonne latérale de navigation
 * par pôles + recherche plein texte instantanée pour le Guide Interactif Cantador.
 */
import React from 'react';
import { Search, X, Sun, Moon } from 'lucide-react';
import type { GuidePoleDef, GuidePoleId } from '../../data/guide';
import { OrganizadorCompassSvg } from './GuideCompassButton';

interface HeaderProps {
  isFr: boolean;
  theme: 'light' | 'dark';
  title: string;
  subtitle: string;
  closeTooltip: string;
  onSetLocale: (loc: 'fr' | 'br') => void;
  onToggleTheme: () => void;
  onClose: () => void;
}

export const GuideModalHeader: React.FC<HeaderProps> = ({
  isFr,
  theme,
  title,
  subtitle,
  closeTooltip,
  onSetLocale,
  onToggleTheme,
  onClose,
}) => (
  <header className="px-4 sm:px-5 py-3 bg-[var(--cordel-surface)] border-b border-[var(--cordel-border-panel)] flex flex-wrap items-center justify-between gap-2.5 shrink-0 select-none">
    <div className="flex items-center gap-2.5 min-w-0">
      <div className="w-9 h-9 rounded-full border border-[var(--cordel-accent)] bg-[var(--cordel-subcard-bg)] text-theme-accent flex items-center justify-center shrink-0">
        <OrganizadorCompassSvg size={18} />
      </div>
      <div className="min-w-0">
        <h2 className="font-cactus font-bold text-sm sm:text-base uppercase tracking-wider text-theme-ink truncate">
          {title}
        </h2>
        <p className="text-[11px] font-mono text-[var(--cordel-secondary-text)] truncate">{subtitle}</p>
      </div>
    </div>

    <div className="flex items-center gap-1.5 shrink-0">
      <button
        type="button"
        onClick={onToggleTheme}
        className="h-8 w-8 cordel-card-sm inline-flex items-center justify-center cursor-pointer"
        title={isFr ? 'Mode clair / Mode sombre' : 'Modo claro / Modo escuro'}
      >
        {theme === 'dark' ? <Sun className="w-3.5 h-3.5 text-theme-accent" /> : <Moon className="w-3.5 h-3.5 text-theme-accent" />}
      </button>

      <div className="h-8 cordel-card-sm inline-flex items-center p-0.5 text-[11px] font-mono">
        <button
          type="button"
          onClick={() => onSetLocale('fr')}
          className={`h-full px-2 font-bold rounded cursor-pointer ${isFr ? 'bg-theme-wood text-[var(--cordel-on-primary)]' : 'opacity-70 hover:opacity-100'}`}
        >
          FR
        </button>
        <button
          type="button"
          onClick={() => onSetLocale('br')}
          className={`h-full px-2 font-bold rounded cursor-pointer ${!isFr ? 'bg-theme-wood text-[var(--cordel-on-primary)]' : 'opacity-70 hover:opacity-100'}`}
        >
          BR
        </button>
      </div>

      <button
        type="button"
        data-testid="guide-close-btn"
        onClick={onClose}
        title={closeTooltip}
        aria-label={closeTooltip}
        className="h-8 w-8 cordel-btn-primary inline-flex items-center justify-center cursor-pointer rounded"
      >
        <X className="w-4 h-4" />
      </button>
    </div>
  </header>
);

interface SidebarProps {
  poles: readonly GuidePoleDef[];
  activePoleId: GuidePoleId;
  searchQuery: string;
  searchPlaceholder: string;
  isFr: boolean;
  onSelectPole: (poleId: GuidePoleId) => void;
  onSearchChange: (q: string) => void;
}

export const GuideModalSidebar: React.FC<SidebarProps> = ({
  poles,
  activePoleId,
  searchQuery,
  searchPlaceholder,
  isFr,
  onSelectPole,
  onSearchChange,
}) => (
  <aside className="w-full md:w-64 lg:w-72 shrink-0 bg-[var(--cordel-surface)] border-b md:border-b-0 md:border-r border-[var(--cordel-border-panel)] p-3 flex flex-col gap-3 select-none">
    <div className="relative">
      <input
        type="text"
        data-testid="guide-search-input"
        value={searchQuery}
        onChange={(e) => onSearchChange(e.target.value)}
        placeholder={searchPlaceholder}
        className="w-full pl-3 pr-8 py-1.5 text-xs font-mono bg-[var(--cordel-bg)] text-theme-ink border border-[var(--cordel-border-panel)] rounded outline-none focus:border-[var(--cordel-accent)]"
      />
      {searchQuery ? (
        <button
          type="button"
          onClick={() => onSearchChange('')}
          aria-label={isFr ? 'Effacer la recherche' : 'Limpar pesquisa'}
          className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--cordel-secondary-text)] hover:text-theme-ink cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      ) : (
        <Search className="w-3.5 h-3.5 absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--cordel-secondary-text)] pointer-events-none" />
      )}
    </div>

    <nav className="flex md:flex-col gap-1.5 overflow-x-auto md:overflow-visible pb-1 md:pb-0">
      {poles.map((pole) => {
        const isActive = !searchQuery.trim() && pole.id === activePoleId;
        const label = isFr ? pole.title.fr : pole.title.pt;
        return (
          <button
            key={pole.id}
            type="button"
            data-testid={`guide-pole-btn-${pole.id}`}
            onClick={() => {
              onSearchChange('');
              onSelectPole(pole.id);
            }}
            className={`shrink-0 md:w-full text-left px-2.5 py-2 rounded border font-mono font-bold text-xs flex items-center gap-2 cursor-pointer transition-colors ${
              isActive
                ? 'bg-theme-wood text-[var(--cordel-on-primary)] border-[var(--cordel-accent)]'
                : 'bg-[var(--cordel-bg)] text-theme-ink border-[var(--cordel-border-sub)] hover:bg-[var(--cordel-subcard-bg)]'
            }`}
          >
            <span className="text-[10px] px-1.5 py-0.5 rounded border border-current/30 shrink-0">{pole.num}</span>
            <span className="truncate">{label}</span>
          </button>
        );
      })}
    </nav>
  </aside>
);
