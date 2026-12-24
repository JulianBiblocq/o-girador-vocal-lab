/**
 * GuidePanoramaView.tsx
 * Vue Panorama (Pôle 0) du Guide Interactif Cantador : promesse autonome et connectée,
 * 4 piliers vocaux, 2 parcours types (Mestre / Puxador Référent & Chanteur / Élève) et accès aux 5 Pôles.
 */
import React from 'react';
import { ArrowRight, Layers, Mic, Music, Cloud } from 'lucide-react';
import { CANTADOR_PANORAMA, type GuidePoleDef, type GuidePoleId } from '../../data/guide';
import { GuideRichText } from './GuideRichText';

interface Props {
  isFr: boolean;
  poles: readonly GuidePoleDef[];
  onSelectPole: (poleId: GuidePoleId) => void;
}

function renderPillarIcon(icon: 'layers' | 'mic' | 'music' | 'cloud') {
  const cls = 'w-4 h-4 text-theme-accent shrink-0';
  if (icon === 'layers') return <Layers className={cls} />;
  if (icon === 'mic') return <Mic className={cls} />;
  if (icon === 'music') return <Music className={cls} />;
  return <Cloud className={cls} />;
}

export const GuidePanoramaView: React.FC<Props> = ({ isFr, poles, onSelectPole }) => {
  const actionPoles = poles.filter((p) => p.id !== 'panorama');
  const totalCards = actionPoles.reduce((sum, p) => sum + p.cards.length, 0);

  return (
    <div className="flex flex-col gap-4">
      <div className="cordel-card-sm p-3.5 border-l-4 border-l-[var(--cordel-puxador)]">
        <p className="text-xs sm:text-sm font-mono text-theme-ink leading-relaxed">
          {isFr ? CANTADOR_PANORAMA.promise.fr : CANTADOR_PANORAMA.promise.pt}
        </p>
      </div>

      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {CANTADOR_PANORAMA.pillars.map((pillar) => (
          <div key={pillar.id} className="cordel-card-sm p-3 flex flex-col gap-1.5">
            <div className="flex items-center gap-2">
              {renderPillarIcon(pillar.icon)}
              <h4 className="font-mono font-black text-[11.5px] uppercase tracking-wide text-theme-ink leading-snug">
                {isFr ? pillar.title.fr : pillar.title.pt}
              </h4>
            </div>
            <p className="text-[11px] font-mono text-[var(--cordel-secondary-text)] leading-snug">
              <GuideRichText text={isFr ? pillar.description.fr : pillar.description.pt} />
            </p>
          </div>
        ))}
      </section>

      <section className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
        {CANTADOR_PANORAMA.tracks.map((track) => {
          const pts = isFr ? track.points.fr : track.points.pt;
          const isStudio = track.id === 'studio';
          return (
            <div key={track.id} className="cordel-card p-3.5 flex flex-col gap-2.5">
              <div className="flex items-center gap-2 border-b border-[var(--cordel-border-sub)] pb-2">
                <span
                  className={`text-[10px] font-mono font-bold uppercase px-2 py-0.5 rounded text-[#f4ecd8] ${
                    isStudio ? 'bg-[var(--cordel-puxador)]' : 'bg-[var(--cordel-coro)]'
                  }`}
                >
                  {(isFr ? track.badge.fr : track.badge.pt).replace(/`/g, '')}
                </span>
              </div>
              <h4 className="font-mono font-black text-[13px] text-theme-ink leading-snug">
                {isFr ? track.title.fr : track.title.pt}
              </h4>
              <ul className="flex flex-col gap-1.5">
                {pts.map((pt, idx) => (
                  <li key={idx} className="flex items-start gap-2 text-xs font-mono text-theme-ink leading-relaxed">
                    <span className="w-4 h-4 mt-0.5 shrink-0 flex items-center justify-center text-[10px] font-bold rounded bg-[var(--cordel-bg)] border border-[var(--cordel-border-panel)] text-theme-accent">
                      {idx + 1}
                    </span>
                    <span><GuideRichText text={pt} /></span>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </section>

      <section className="flex flex-col gap-2">
        <h4 className="font-mono font-bold text-xs uppercase tracking-wider text-theme-accent">
          {isFr
            ? `Explorer les 5 Pôles du Guide Cantador (${totalCards} fiches bilingues) :`
            : `Explorar os 5 Polos do Guia Cantador (${totalCards} fichas bilíngues):`}
        </h4>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {actionPoles.map((pole) => (
            <button
              key={pole.id}
              type="button"
              onClick={() => onSelectPole(pole.id)}
              className="text-left p-3 cordel-card hover:border-[var(--cordel-accent)] flex flex-col justify-between gap-2 cursor-pointer transition-colors group"
            >
              <div className="flex flex-col gap-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono font-bold text-[10px] px-1.5 py-0.5 rounded bg-theme-wood text-[var(--cordel-on-primary)]">
                    {isFr ? `PÔLE ${pole.num}` : `POLO ${pole.num}`}
                  </span>
                  <ArrowRight className="w-3.5 h-3.5 text-theme-accent group-hover:translate-x-0.5 transition-transform shrink-0" />
                </div>
                <span className="font-cactus font-bold text-xs uppercase text-theme-ink mt-1">
                  {isFr ? pole.title.fr : pole.title.pt}
                </span>
                <p className="text-[11px] font-mono text-[var(--cordel-secondary-text)] leading-snug">
                  {isFr ? pole.subtitle.fr : pole.subtitle.pt}
                </p>
              </div>
              <span className="text-[10px] font-mono font-bold uppercase text-theme-accent">
                {pole.cards.length} {isFr ? 'fiches pratiques' : 'fichas práticas'}
              </span>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
};
