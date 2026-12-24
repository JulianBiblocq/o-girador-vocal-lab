/**
 * GuideActionCardView.tsx
 * Carte détaillée d'une fiche-action du Guide Interactif Cantador (`ca-01` à `ca-16`) :
 * média adaptatif Jour/Nuit avec aperçu SVG Cordel silencieux, schéma vectoriel optionnel, étapes et astuce terrain.
 */
import React, { useState } from 'react';
import { Lightbulb, Link2 } from 'lucide-react';
import { resolveGuideMediaUrl, type GuideActionCard } from '../../data/guide';
import { GuideDiagramSvg, GuideMediaFallbackSvg } from './GuideDiagramSvg';
import { GuideRichText } from './GuideRichText';

interface Props {
  card: GuideActionCard;
  isFr: boolean;
  theme: 'light' | 'dark';
  isHighlighted?: boolean;
}

export const GuideActionCardView: React.FC<Props> = ({
  card,
  isFr,
  theme,
  isHighlighted = false,
}) => {
  const activeMediaUrl = resolveGuideMediaUrl(card.media, theme);
  const [failedMediaUrl, setFailedMediaUrl] = useState<string | null>(null);
  const mediaUnavailable = failedMediaUrl === activeMediaUrl;

  const title = isFr ? card.title.fr : card.title.pt;
  const goal = isFr ? card.goal.fr : card.goal.pt;
  const context = isFr ? card.context.fr : card.context.pt;
  const steps = isFr ? card.steps.fr : card.steps.pt;
  const tip = isFr ? card.tip.fr : card.tip.pt;
  const mediaAlt = isFr ? card.media.alt.fr : card.media.alt.pt;
  const shortcut = card.shortcut ? (isFr ? card.shortcut.fr : card.shortcut.pt) : null;
  const levelLabel = card.level === 'practice'
    ? (isFr ? 'Pratique / Élève' : 'Prática / Aluno')
    : (isFr ? 'Studio / Mestre' : 'Estúdio / Mestre');

  return (
    <article
      id={`guide-card-${card.id}`}
      data-testid={`guide-card-${card.id}`}
      className={`cordel-card flex flex-col justify-between overflow-hidden ${
        isHighlighted ? 'ring-2 ring-[var(--cordel-accent)] border-[var(--cordel-accent)]' : ''
      }`}
    >
      <div>
        <div className="px-3.5 py-2 bg-[var(--cordel-subcard-bg)] border-b border-[var(--cordel-border-sub)] flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="font-mono font-bold text-[10px] uppercase px-1.5 py-0.5 rounded bg-theme-wood text-[var(--cordel-on-primary)] shrink-0">
              {card.code}
            </span>
            <span
              className={`font-mono font-bold text-[10px] uppercase px-1.5 py-0.5 rounded text-[#f4ecd8] shrink-0 ${
                card.level === 'practice' ? 'bg-[var(--cordel-coro)]' : 'bg-[var(--cordel-puxador)]'
              }`}
            >
              {levelLabel}
            </span>
            {card.bridgeId && (
              <span className="font-mono text-[9.5px] px-1.5 py-0.5 rounded bg-[var(--cordel-bg)] border border-[var(--cordel-border-panel)] text-theme-accent inline-flex items-center gap-1 truncate">
                <Link2 className="w-2.5 h-2.5 shrink-0" />
                <span className="truncate">{card.bridgeId}</span>
              </span>
            )}
          </div>
          {shortcut && (
            <kbd className="font-mono font-bold text-[10px] px-1.5 py-0.5 rounded bg-[var(--cordel-bg)] text-theme-ink border border-[var(--cordel-border-panel)] shrink-0">
              {shortcut}
            </kbd>
          )}
        </div>

        <div className="px-3.5 pt-3">
          <div className="relative aspect-[3/1] sm:aspect-video w-full rounded overflow-hidden border border-[var(--cordel-border-panel)] bg-[var(--cordel-bg)]">
            {mediaUnavailable ? (
              <GuideMediaFallbackSvg code={card.code} kind={card.media.kind} isFr={isFr} />
            ) : card.media.kind === 'video' ? (
              <video
                key={activeMediaUrl}
                src={activeMediaUrl}
                aria-label={mediaAlt}
                autoPlay
                loop
                muted
                playsInline
                preload="metadata"
                onError={() => setFailedMediaUrl(activeMediaUrl)}
                className="w-full h-full object-cover block"
              />
            ) : (
              <img
                src={activeMediaUrl}
                alt={mediaAlt}
                loading="lazy"
                decoding="async"
                onError={() => setFailedMediaUrl(activeMediaUrl)}
                className="w-full h-full object-cover block"
              />
            )}
          </div>
        </div>

        <div className="p-3.5 flex flex-col gap-2.5">
          <h3 className="font-mono font-black text-[13.5px] text-theme-ink leading-snug tracking-tight">
            <GuideRichText text={title} />
          </h3>

          <div className="p-2.5 rounded bg-[var(--cordel-bg)] border border-[var(--cordel-border-sub)] border-l-[3px] border-l-[var(--cordel-accent)] flex flex-col gap-1">
            <p className="text-xs font-mono font-bold text-theme-accent leading-snug">
              <GuideRichText text={goal} />
            </p>
            <p className="text-[11px] font-mono text-[var(--cordel-secondary-text)] leading-relaxed">
              <GuideRichText text={context} />
            </p>
          </div>

          {card.diagramId && (
            <div className="pt-0.5">
              <GuideDiagramSvg diagramId={card.diagramId} isFr={isFr} />
            </div>
          )}

          <ol className="flex flex-col gap-1.5">
            {steps.map((step, idx) => (
              <li key={idx} className="flex items-start gap-2 text-xs font-mono text-theme-ink leading-relaxed">
                <span className="w-4 h-4 mt-0.5 shrink-0 flex items-center justify-center rounded bg-[var(--cordel-bg)] border border-[var(--cordel-border-panel)] text-[10px] font-bold text-theme-accent">
                  {idx + 1}
                </span>
                <span><GuideRichText text={step} /></span>
              </li>
            ))}
          </ol>
        </div>
      </div>

      <div className="mx-3.5 mb-3.5 p-2.5 rounded bg-[var(--cordel-bg)] border border-[var(--cordel-border-sub)] border-l-4 border-l-[var(--cordel-wood)] flex items-start gap-2">
        <Lightbulb className="w-3.5 h-3.5 shrink-0 mt-0.5 text-theme-accent" />
        <p className="text-[11px] font-mono text-[var(--cordel-secondary-text)] leading-snug">
          <strong className="uppercase text-[10px] text-theme-accent mr-1">
            {isFr ? 'Astuce terrain :' : 'Dica de ensaio:'}
          </strong>
          <GuideRichText text={tip} />
        </p>
      </div>
    </article>
  );
};
