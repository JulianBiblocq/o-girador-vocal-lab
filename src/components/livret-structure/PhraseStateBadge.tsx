/**
 * PhraseStateBadge.tsx
 * Pastille d'état SVG monochrome (Validé / À vérifier / Manquant) pour le tableau de bord du Livret 1 (< 35 L utiles).
 */
import React from 'react';
import { CheckCircle2, Circle } from 'lucide-react';

export const PhraseStateBadge: React.FC<{
  done: boolean;
  partial?: boolean;
  icon: React.ReactNode;
  label: string;
}> = ({ done, partial = false, icon, label }) => (
  <span
    title={label}
    className={`px-1.5 py-0.5 rounded border text-[10px] font-bold inline-flex items-center gap-1 whitespace-nowrap ${
      done
        ? 'bg-emerald-700/15 border-emerald-600/50 text-emerald-800 dark:text-emerald-300'
        : partial
          ? 'bg-amber-500/15 border-amber-500/50 text-[#9a3412] dark:text-amber-300'
          : 'border-[var(--cordel-border-sub)] text-[var(--cordel-secondary-text)] opacity-75'
    }`}
  >
    {icon}
    {done ? <CheckCircle2 className="w-3 h-3 shrink-0" /> : <Circle className="w-2.5 h-2.5 shrink-0" />}
  </span>
);
