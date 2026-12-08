/**
 * sequenciadorPatternStepConverter.ts
 * Conversion pure des pas vocaux Cantador vers les tableaux parallèles Sequenciador
 * (grammaire v2, mélismes `_`, normalisation v1 `'-'` / `'~'`, decays dynamiques).
 */
import { normalizeVocalStepsV1ToV2 } from './vocalGrammarV2';
import { sanitizeVocalStepsInvariants } from './vocalStepInvariants';

export interface ConvertedVocalSteps {
  activeSteps: any[];
  notes: string[];
  lyrics: string[];
  volumes: number[];
  decays: number[];
}

/**
 * Détermine si un pas vocal brut porte un événement actif (attaque, tenue ou mélisme).
 */
export function isVocalStepActive(s: any): boolean {
  if (!s || s.tripletSlot === 'unused') {
    return false;
  }
  const noteRaw = typeof s.note === 'string' ? s.note.trim() : '';
  const rawSyl = s.syllable ?? s.lyric ?? s.lyricSyllable;
  const sylRaw = typeof rawSyl === 'string' ? rawSyl.trim() : '';
  if (noteRaw === '0' || noteRaw === '𝄽' || sylRaw === '0' || sylRaw === '𝄽') {
    return false;
  }
  const isExplicitTie = Boolean(s.isTie) || noteRaw === '───' || sylRaw === '───';
  const isExplicitMelisma = Boolean(s.isMelisma) || (sylRaw === '_' && s.active !== false);
  if (s.active === false && !isExplicitTie) {
    return false;
  }
  if (s.midiNumber === null && !isExplicitTie && !isExplicitMelisma && s.active !== true) {
    return false;
  }
  const hasValidNote = Boolean(noteRaw && noteRaw !== '0' && noteRaw !== '𝄽');
  const hasValidSyl = Boolean(sylRaw && sylRaw !== '' && sylRaw !== '0' && sylRaw !== '𝄽');
  return Boolean(s.active || isExplicitTie || isExplicitMelisma || hasValidNote || hasValidSyl);
}

function prepareStepsForV2(rawSteps: any[]): any[] {
  const normalized = rawSteps.map((s) => {
    if (!s) {
      return { active: false, note: '', midiNumber: null, syllable: '', isTie: false, tripletSlot: 0 };
    }
    const syl = s.syllable ?? s.lyricSyllable ?? s.lyric ?? '';
    const active = s.active !== undefined ? Boolean(s.active) : isVocalStepActive(s);
    return { ...s, active, syllable: typeof syl === 'string' ? syl : '' };
  });
  const sanitized = sanitizeVocalStepsInvariants(normalized);
  return normalizeVocalStepsV1ToV2(sanitized as any[], 1);
}

function fillMissingAttackLyrics(activeSteps: any[], lyrics: string[], assignedText?: string): void {
  const full = (assignedText || '').trim();
  if (!full) {
    return;
  }
  const attackIdxs = activeSteps
    .map((a, i) => (a && lyrics[i]?.trim() !== '───' && lyrics[i]?.trim() !== '_' ? i : -1))
    .filter((i) => i >= 0);
  let cursor = 0;
  for (let k = 0; k < attackIdxs.length; k++) {
    const idx = attackIdxs[k];
    const curSyl = lyrics[idx];
    if (curSyl) {
      let pos = full.toLowerCase().indexOf(curSyl.toLowerCase(), cursor);
      if (pos < 0 && curSyl.includes("'")) {
        pos = full.toLowerCase().indexOf(curSyl.replace(/'/g, ' ').toLowerCase(), cursor);
      }
      if (pos >= 0) {
        cursor = pos + curSyl.length;
      }
    } else if (k + 1 < attackIdxs.length && lyrics[attackIdxs[k + 1]]) {
      const nextPos = full.toLowerCase().indexOf(lyrics[attackIdxs[k + 1]].toLowerCase(), cursor);
      if (nextPos > cursor) {
        const gap = full.slice(cursor, nextPos).trim();
        if (gap) {
          lyrics[idx] = gap;
          cursor = nextPos;
        }
      }
    }
  }
}

/**
 * Convertit un tableau de pas Cantador en tableaux parallèles Sequenciador (grammaire v2).
 */
export function convertStepsForSequenciador(
  rawSteps: any[] = [],
  count: number,
  roleSymbol: 'P' | 'C',
  ignorePitch: boolean,
  assignedLyricsText?: string
): ConvertedVocalSteps {
  const prepared = prepareStepsForV2(rawSteps);
  const activeSteps: any[] = Array(count).fill(0);
  const notes: string[] = Array(count).fill('');
  const lyrics: string[] = Array(count).fill('');
  const volumes: number[] = Array(count).fill(70);
  const decays: number[] = Array(count).fill(10);

  let lastActivePitch = '';
  let attackHeadIdx = -1;
  let spanSteps = 0;

  const finalizeHold = () => {
    if (attackHeadIdx >= 0) {
      decays[attackHeadIdx] = Math.min(100, Math.max(10, spanSteps * 10));
      attackHeadIdx = -1;
      spanSteps = 0;
    }
  };

  for (let idx = 0; idx < count; idx++) {
    const s = prepared[idx];
    if (!s || !isVocalStepActive(s)) {
      finalizeHold();
      lastActivePitch = '';
      continue;
    }
    const noteRaw = typeof s.note === 'string' ? s.note.trim() : '';
    const sylStr = typeof (s.syllable ?? s.lyricSyllable ?? s.lyric) === 'string'
      ? String(s.syllable ?? s.lyricSyllable ?? s.lyric)
      : '';
    const sylRaw = sylStr.trim();
    const trailingSpace = sylStr.endsWith(' ') ? ' ' : '';
    const isIsoHold =
      Boolean(s.isTie) ||
      noteRaw === '───' ||
      noteRaw === '-' ||
      sylRaw === '───' ||
      ((sylRaw === '-' || sylRaw === '~' || sylRaw === '_') &&
        (!noteRaw || noteRaw === '───' || noteRaw === '-' || noteRaw === '~' || noteRaw === lastActivePitch));
    const isMelisma = !isIsoHold && (Boolean(s.isMelisma) || sylRaw === '_') && Boolean(lastActivePitch);
    const vel = typeof s.velocity === 'number' && Number.isFinite(s.velocity) && s.velocity > 0 ? s.velocity : undefined;

    if (isIsoHold) {
      if (!lastActivePitch && (!noteRaw || noteRaw === '───' || noteRaw === '-' || noteRaw === '~' || noteRaw === '0')) {
        finalizeHold();
        continue;
      }
      const holdPitch = lastActivePitch || noteRaw || 'C4';
      lastActivePitch = holdPitch;
      activeSteps[idx] = roleSymbol;
      notes[idx] = ignorePitch ? '───' : holdPitch;
      lyrics[idx] = `───${trailingSpace}`;
      if (vel !== undefined) volumes[idx] = vel;
      if (attackHeadIdx >= 0) spanSteps += 1;
      else { attackHeadIdx = idx; spanSteps = 1; }
    } else if (isMelisma) {
      const currentPitch = noteRaw && noteRaw !== '0' && noteRaw !== '───' ? noteRaw : lastActivePitch;
      lastActivePitch = currentPitch;
      activeSteps[idx] = roleSymbol;
      notes[idx] = ignorePitch ? '───' : currentPitch;
      lyrics[idx] = `_${trailingSpace}`;
      if (vel !== undefined) volumes[idx] = vel;
      if (attackHeadIdx >= 0) spanSteps += 1;
      else { attackHeadIdx = idx; spanSteps = 1; }
    } else {
      finalizeHold();
      const currentPitch = noteRaw && noteRaw !== '0' && noteRaw !== '───' ? noteRaw : (lastActivePitch || 'C4');
      lastActivePitch = currentPitch;
      attackHeadIdx = idx;
      spanSteps = 1;
      activeSteps[idx] = roleSymbol;
      notes[idx] = ignorePitch ? '' : currentPitch;
      lyrics[idx] = sylRaw && sylRaw !== '_' && sylRaw !== '0' && sylRaw !== '𝄽' ? sylStr : '';
      if (vel !== undefined) volumes[idx] = vel;
    }
  }
  finalizeHold();
  fillMissingAttackLyrics(activeSteps, lyrics, assignedLyricsText);
  return { activeSteps, notes, lyrics, volumes, decays };
}
