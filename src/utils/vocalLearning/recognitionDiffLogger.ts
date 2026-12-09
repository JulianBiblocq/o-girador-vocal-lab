/**
 * recognitionDiffLogger.ts
 * Journal circulaire local (plafonné à 200 entrées, exportable JSON) des validations
 * différentielles et compteurs structurels universels Maracatu (1-2-4, _2-3-4, +1T).
 */
import {
  detectValidatedMaracatuFigures,
  extractIntervalTransitions,
  type MaracatuFigureTag,
} from './maracatuFigureStats';

export { detectValidatedMaracatuFigures, extractIntervalTransitions, type MaracatuFigureTag };

export const MAX_RECOGNITION_DIFF_ENTRIES = 200;
const DIFF_LOG_STORAGE_KEY = 'o_girador_recognition_diff_log_v1';

export interface RecognitionDiffLogEntry {
  timestamp: number;
  profileId: string;
  patternId: string;
  learningCommitHash: string;
  appliedAxes: string[];
  maracatuFigures: MaracatuFigureTag[];
  intervalTransitions: Record<string, number>;
  correctedEventsCount: number;
}

export interface RecognitionDiffStoreState {
  entries: RecognitionDiffLogEntry[];
  universalMaracatuFigures: Record<MaracatuFigureTag, number>;
  universalIntervalTransitions: Record<string, number>;
}

let memoryState: RecognitionDiffStoreState = {
  entries: [],
  universalMaracatuFigures: { '1-2-4': 0, '_2-3-4': 0, '+1T': 0 },
  universalIntervalTransitions: {},
};

function readState(): RecognitionDiffStoreState {
  if (typeof localStorage === 'undefined') return memoryState;
  try {
    const raw = localStorage.getItem(DIFF_LOG_STORAGE_KEY);
    if (!raw) return memoryState;
    const parsed = JSON.parse(raw);
    return {
      entries: Array.isArray(parsed?.entries) ? parsed.entries.slice(-MAX_RECOGNITION_DIFF_ENTRIES) : [],
      universalMaracatuFigures: {
        '1-2-4': Number(parsed?.universalMaracatuFigures?.['1-2-4']) || 0,
        '_2-3-4': Number(parsed?.universalMaracatuFigures?.['_2-3-4']) || 0,
        '+1T': Number(parsed?.universalMaracatuFigures?.['+1T']) || 0,
      },
      universalIntervalTransitions:
        parsed?.universalIntervalTransitions && typeof parsed.universalIntervalTransitions === 'object'
          ? parsed.universalIntervalTransitions
          : {},
    };
  } catch {
    return memoryState;
  }
}

function writeState(next: RecognitionDiffStoreState): void {
  memoryState = next;
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(DIFF_LOG_STORAGE_KEY, JSON.stringify(next));
  } catch {
    /* ignore */
  }
}

export function appendRecognitionDiffLog(entry: RecognitionDiffLogEntry): RecognitionDiffStoreState {
  const cur = readState();
  const nextEntries = [...cur.entries, entry].slice(-MAX_RECOGNITION_DIFF_ENTRIES);
  const nextFigs = { ...cur.universalMaracatuFigures };
  for (const tag of entry.maracatuFigures) {
    nextFigs[tag] = (nextFigs[tag] || 0) + 1;
  }
  const nextTrans = { ...cur.universalIntervalTransitions };
  for (const [k, v] of Object.entries(entry.intervalTransitions)) {
    nextTrans[k] = (nextTrans[k] || 0) + v;
  }
  const next: RecognitionDiffStoreState = {
    entries: nextEntries,
    universalMaracatuFigures: nextFigs,
    universalIntervalTransitions: nextTrans,
  };
  writeState(next);
  return next;
}

export function getRecognitionDiffLog(): RecognitionDiffStoreState {
  return readState();
}

export function exportRecognitionDiffLogJson(): string {
  return JSON.stringify(readState(), null, 2);
}

export function clearRecognitionDiffLog(): void {
  writeState({
    entries: [],
    universalMaracatuFigures: { '1-2-4': 0, '_2-3-4': 0, '+1T': 0 },
    universalIntervalTransitions: {},
  });
}
