/**
 * GuideDiagramSvg.tsx
 * Schémas vectoriels SVG Cordel légers pour les fiches du Guide Interactif
 * et aperçu silencieux propre lorsqu'une capture `/guide/ca-XX-*.webp|webm` n'est pas encore générée.
 */
import React from 'react';
import type { GuideDiagramId } from '../../data/guide';

interface DiagramProps {
  diagramId: GuideDiagramId;
  isFr: boolean;
}

export const GuideDiagramSvg: React.FC<DiagramProps> = ({ diagramId, isFr }) => {
  if (diagramId === 'vocal-grammar-v2') {
    return (
      <svg viewBox="0 0 420 112" className="w-full h-auto block" role="img" aria-label={isFr ? 'Schéma Grammaire Vocale v2' : 'Diagrama Gramática Vocal v2'}>
        <rect x="2" y="2" width="416" height="108" rx="6" fill="var(--cordel-bg)" stroke="var(--cordel-border-panel)" strokeWidth="1.5" />
        <rect x="14" y="14" width="90" height="24" rx="4" fill="var(--cordel-puxador)" />
        <text x="59" y="30" textAnchor="middle" fill="#f4ecd8" fontSize="11" fontWeight="700" fontFamily="monospace">PUXADOR</text>
        <rect x="112" y="14" width="76" height="24" rx="4" fill="var(--cordel-coro)" />
        <text x="150" y="30" textAnchor="middle" fill="#f4ecd8" fontSize="11" fontWeight="700" fontFamily="monospace">CORO</text>
        <text x="204" y="30" fill="var(--cordel-secondary-text)" fontSize="10.5" fontFamily="monospace">grammarVersion: 2 · 60 FPS</text>
        {[
          { x: 14, sym: '0 / 𝄽', lbl: isFr ? 'Silence' : 'Pausa' },
          { x: 96, sym: '_', lbl: isFr ? 'Tenue / Mélisme' : 'Sustentação' },
          { x: 178, sym: '-', lbl: isFr ? 'Syllabe' : 'Sílaba' },
          { x: 260, sym: "'", lbl: isFr ? 'Élision' : 'Elisão' },
          { x: 342, sym: '/', lbl: isFr ? 'Soudure' : 'Ligadura' },
        ].map((item) => (
          <g key={item.sym} transform={`translate(${item.x}, 50)`}>
            <rect width="68" height="46" rx="4" fill="var(--cordel-surface)" stroke="var(--cordel-border-panel)" />
            <text x="34" y="21" textAnchor="middle" fill="var(--cordel-accent-text)" fontSize="13" fontWeight="800" fontFamily="monospace">{item.sym}</text>
            <text x="34" y="38" textAnchor="middle" fill="var(--cordel-text)" fontSize="8.5" fontFamily="monospace">{item.lbl}</text>
          </g>
        ))}
      </svg>
    );
  }

  if (diagramId === 'cabine-signal-chain') {
    const nodes = isFr
      ? ['Diapason La', 'Batuque seul', 'Cabine Micro', 'Trim T1']
      : ['Diapasão Lá', 'Batuque puro', 'Cabine Micro', 'Trim T1'];
    return (
      <svg viewBox="0 0 420 82" className="w-full h-auto block" role="img" aria-label={isFr ? 'Chaîne signal Cabine' : 'Cadeia de sinal Cabine'}>
        <rect x="2" y="2" width="416" height="78" rx="6" fill="var(--cordel-bg)" stroke="var(--cordel-border-panel)" strokeWidth="1.5" />
        {nodes.map((label, idx) => {
          const x = 14 + idx * 100;
          return (
            <g key={label}>
              <rect x={x} y="20" width="84" height="42" rx="4" fill="var(--cordel-surface)" stroke="var(--cordel-accent)" />
              <text x={x + 42} y="45" textAnchor="middle" fill="var(--cordel-text)" fontSize="9.5" fontWeight="700" fontFamily="monospace">{label}</text>
              {idx < nodes.length - 1 && (
                <path d={`M ${x + 86} 41 L ${x + 98} 41`} stroke="var(--cordel-accent-text)" strokeWidth="2" />
              )}
            </g>
          );
        })}
      </svg>
    );
  }

  if (diagramId === 'treino-ambitus-roda') {
    return (
      <svg viewBox="0 0 420 86" className="w-full h-auto block" role="img" aria-label={isFr ? 'Jauge Ambitus et compatibilité Toada' : 'Medidor Âmbito e encaixe Toada'}>
        <rect x="2" y="2" width="416" height="82" rx="6" fill="var(--cordel-bg)" stroke="var(--cordel-border-panel)" strokeWidth="1.5" />
        <text x="16" y="26" fill="var(--cordel-secondary-text)" fontSize="10" fontFamily="monospace">
          {isFr ? 'AMBITUS CHANTEUR : D3 ────── G3 (confort) ────── D4' : 'ÂMBITO CANTOR : D3 ────── G3 (conforto) ────── D4'}
        </text>
        <rect x="16" y="38" width="388" height="16" rx="8" fill="var(--cordel-surface)" stroke="var(--cordel-border-panel)" />
        <rect x="78" y="40" width="246" height="12" rx="6" fill="var(--cordel-coro)" opacity="0.88" />
        <text x="201" y="72" textAnchor="middle" fill="var(--cordel-text)" fontSize="10" fontWeight="700" fontFamily="monospace">
          {isFr ? 'Toada De Norte a Sul (E3 – C4) · Compatible 100 %' : 'Toada De Norte a Sul (E3 – C4) · Compatível 100 %'}
        </text>
      </svg>
    );
  }

  return (
    <svg viewBox="0 0 420 96" className="w-full h-auto block" role="img" aria-label={isFr ? 'Ponts Écosystème O Girador' : 'Pontes Ecossistema O Girador'}>
      <rect x="2" y="2" width="416" height="92" rx="6" fill="var(--cordel-bg)" stroke="var(--cordel-border-panel)" strokeWidth="1.5" />
      <rect x="155" y="30" width="110" height="36" rx="5" fill="var(--cordel-puxador)" />
      <text x="210" y="52" textAnchor="middle" fill="#f4ecd8" fontSize="11.5" fontWeight="800" fontFamily="monospace">CANTADOR</text>
      {[
        { x: 14, y: 12, label: 'Organizador' },
        { x: 14, y: 54, label: 'Afinador' },
        { x: 300, y: 12, label: 'Sequenciador' },
        { x: 300, y: 54, label: 'Orquestrador' },
      ].map((n) => (
        <g key={n.label}>
          <rect x={n.x} y={n.y} width="106" height="28" rx="4" fill="var(--cordel-surface)" stroke="var(--cordel-border-panel)" />
          <text x={n.x + 53} y={n.y + 18} textAnchor="middle" fill="var(--cordel-text)" fontSize="10" fontWeight="700" fontFamily="monospace">{n.label}</text>
          <line
            x1={n.x < 150 ? n.x + 106 : 265}
            y1={n.y + 14}
            x2={n.x < 150 ? 155 : n.x}
            y2={48}
            stroke="var(--cordel-accent-text)"
            strokeWidth="1.5"
            strokeDasharray="3 2"
          />
        </g>
      ))}
    </svg>
  );
};

/** Aperçu SVG Cordel silencieux affiché avant le tournage HD du Lot 5 (zéro icône d'image cassée). */
export const GuideMediaFallbackSvg: React.FC<{ code: string; kind: 'video' | 'image'; isFr: boolean }> = ({
  code,
  kind,
  isFr,
}) => (
  <svg viewBox="0 0 360 120" className="w-full h-full block" role="img" aria-label={code}>
    <rect x="1" y="1" width="358" height="118" rx="4" fill="var(--cordel-bg)" stroke="var(--cordel-border-sub)" />
    <path d="M24 78 Q 72 34, 124 68 T 224 58 T 336 66" fill="none" stroke="var(--cordel-accent)" strokeWidth="2.2" opacity="0.65" />
    <path d="M24 88 Q 92 52, 160 76 T 336 74" fill="none" stroke="var(--cordel-coro)" strokeWidth="1.5" strokeDasharray="4 4" opacity="0.55" />
    <rect x="128" y="24" width="104" height="26" rx="4" fill="var(--cordel-surface)" stroke="var(--cordel-border-panel)" />
    <text x="180" y="41" textAnchor="middle" fill="var(--cordel-accent-text)" fontSize="11" fontWeight="800" fontFamily="monospace">
      {code} · {kind === 'video' ? (isFr ? 'CAPSULE' : 'VÍDEO') : (isFr ? 'APERÇU' : 'VISUAL')}
    </text>
    <text x="180" y="102" textAnchor="middle" fill="var(--cordel-secondary-text)" fontSize="9.5" fontFamily="monospace">
      {isFr ? 'Illustration Cordel — Studio Cantador' : 'Ilustração Cordel — Estúdio Cantador'}
    </text>
  </svg>
);
