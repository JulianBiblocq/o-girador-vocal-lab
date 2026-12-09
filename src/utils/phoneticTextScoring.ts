/**
 * phoneticTextScoring.ts
 * Décodage d'entités HTML, normalisation phonétique PT-BR <-> notation française
 * et score de correspondance par fenêtre pour `phoneticLineExtractor.ts` (< 100 L utiles).
 */
const NAMED_ENTITIES: Record<string, string> = {
  nbsp: ' ',
  amp: '&',
  apos: "'",
  quot: '"',
  lt: '<',
  gt: '>',
  rsquo: "'",
  lsquo: "'",
  ldquo: '"',
  rdquo: '"',
  ndash: '-',
  mdash: '-',
  hellip: '...',
  ccedil: 'ç',
  Ccedil: 'Ç',
  atilde: 'ã',
  Atilde: 'Ã',
  otilde: 'õ',
  Otilde: 'Õ',
  eacute: 'é',
  Eacute: 'É',
  egrave: 'è',
  ecirc: 'ê',
  aacute: 'á',
  agrave: 'à',
  acirc: 'â',
  iacute: 'í',
  oacute: 'ó',
  ocirc: 'ô',
  uacute: 'ú',
};

const PHONETIC_RULES: Array<[RegExp, string]> = [
  [/tch/g, 't'],
  [/dj/g, 'd'],
  [/ch|sh/g, 'x'],
  [/nh|gn/g, 'n'],
  [/qu|ck/g, 'k'],
  [/c(?=[ei])/g, 's'],
  [/c/g, 'k'],
  [/z/g, 's'],
  [/ou/g, 'u'],
  [/ein|em|en|im|in/g, 'en'],
  [/ao|au|oun|am|an|om|on|um|un/g, 'an'],
  [/o/g, 'u'],
  [/[ey]/g, 'i'],
  [/([a-z])\1+/g, '$1'],
];

export function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&#(\d+);/g, (_, dec) => String.fromCharCode(Number(dec)))
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/&([a-zA-Z]+);/g, (full, name) => NAMED_ENTITIES[name] ?? full);
}

export function toPhoneticCanon(text: string): string {
  let out = decodeHtmlEntities(text)
    .replace(/<[^>]+>/g, ' ')
    .replace(/\[[^\]]+\]/g, ' ')
    .replace(/(?<![\p{L}\d])0(?![\p{L}\d])|𝄽|───/gu, ' ')
    .toLowerCase()
    .replace(/(?<=[\p{L}])['’](?=[\p{L}])/gu, '')
    .replace(/ç/g, 's')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  for (const [pattern, replacement] of PHONETIC_RULES) {
    out = out.replace(pattern, replacement);
  }
  return out;
}

function diceBigrams(a: string, b: string): number {
  const s1 = a.replace(/\s+/g, '');
  const s2 = b.replace(/\s+/g, '');
  if (s1.length < 2 || s2.length < 2) {
    return s1 === s2 && s1.length > 0 ? 1 : 0;
  }
  const counts = new Map<string, number>();
  for (let i = 0; i < s1.length - 1; i++) {
    const bg = s1.slice(i, i + 2);
    counts.set(bg, (counts.get(bg) || 0) + 1);
  }
  let inter = 0;
  for (let i = 0; i < s2.length - 1; i++) {
    const bg = s2.slice(i, i + 2);
    const cur = counts.get(bg) || 0;
    if (cur > 0) {
      inter++;
      counts.set(bg, cur - 1);
    }
  }
  return (2 * inter) / (s1.length - 1 + s2.length - 1);
}

export function scorePhoneticWindow(lyricCanon: string, winCanon: string): number {
  const lToks = lyricCanon.split(' ').filter(Boolean);
  const wToks = winCanon.split(' ').filter(Boolean);
  if (lToks.length === 0 || wToks.length === 0) return 0;
  const wMap = new Map<string, number>();
  for (const w of wToks) {
    wMap.set(w, (wMap.get(w) || 0) + 1);
  }
  let matched = 0;
  for (const l of lToks) {
    const cur = wMap.get(l) || 0;
    if (cur > 0) {
      matched++;
      wMap.set(l, cur - 1);
    }
  }
  const tokF1 = (2 * matched) / (lToks.length + wToks.length);
  const bg = diceBigrams(lyricCanon, winCanon);
  const lenRatio = Math.min(lyricCanon.length, winCanon.length) / Math.max(lyricCanon.length, winCanon.length, 1);
  return (0.45 * tokF1 + 0.55 * bg) * (0.72 + 0.28 * lenRatio);
}
