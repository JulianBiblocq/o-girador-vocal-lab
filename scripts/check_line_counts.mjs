import fs from 'node:fs';
import path from 'node:path';
import {
  countUsefulLines,
  getUsefulLineCeiling,
  isExemptFromLineLimit,
} from '../.agents/hooks/pre_write_guard.mjs';

let overLimitCount = 0;

function walk(dir) {
  for (const f of fs.readdirSync(dir)) {
    const p = path.join(dir, f);
    if (fs.statSync(p).isDirectory()) {
      walk(p);
    } else if (/\.(ts|tsx|js|jsx|mjs|cjs|css|scss)$/.test(p)) {
      if (isExemptFromLineLimit(p)) continue;
      const useful = countUsefulLines(fs.readFileSync(p, 'utf8'));
      const ceiling = getUsefulLineCeiling(p);
      if (useful > ceiling) {
        console.error(`⚠️ > ${ceiling} L utiles: ${useful} L utiles dans ${p}`);
        overLimitCount++;
      }
    }
  }
}

walk('./src');
if (overLimitCount === 0) {
  console.log('✅ Tous les fichiers de src/ respectent la Loi Unifiée (<= 220/280 lignes utiles, locales/i18n exemptés).');
} else {
  console.error(`❌ ${overLimitCount} fichier(s) dépassent le plafond de lignes utiles (220/280).`);
  process.exit(1);
}
