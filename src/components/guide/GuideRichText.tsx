/**
 * GuideRichText.tsx
 * Rendu propre des jetons techniques entourés d'accents graves (`referencePitchHz`, `_`, `?mode=eleve`)
 * en pastilles `<code>` Cordel lisibles en Mode Clair comme en Mode Sombre (< 35 lignes).
 */
import React from 'react';

interface Props {
  text: string;
}

export const GuideRichText: React.FC<Props> = ({ text }) => {
  const parts = text.split(/(`[^`]+`)/g);
  return (
    <>
      {parts.map((part, idx) => {
        if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
          return (
            <code
              key={idx}
              className="px-1 py-0.2 rounded bg-[var(--cordel-subcard-bg)] border border-[var(--cordel-border-sub)] text-theme-ink font-mono text-[0.92em] font-bold"
            >
              {part.slice(1, -1)}
            </code>
          );
        }
        return <React.Fragment key={idx}>{part}</React.Fragment>;
      })}
    </>
  );
};
