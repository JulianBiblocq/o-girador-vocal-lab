/**
 * usePianoRollViewport.ts — Hook de zoom [1x..12x] du Piano Roll ancré sur `playheadSec` (ou sous le curseur
 * souris si aucune barre n'est placée), appliqué de façon synchrone en `useLayoutEffect` (< 95 lignes).
 */
import { useRef, useState, useLayoutEffect, useEffect, useCallback } from 'react';

export const MIN_PIANOROLL_ZOOM = 1, MAX_PIANOROLL_ZOOM = 12;

export function secToGridX(sec: number, gridWidth: number, tGridStart = 0, gridDurationSec = 1): number {
  return Math.max(0, Math.min(1, (sec - tGridStart) / Math.max(0.001, gridDurationSec))) * gridWidth;
}

export interface AnchoredZoomCalcParams {
  oldGridWidth: number; newGridWidth: number; viewportGridWidth: number;
  oldScrollLeft: number; playheadSec: number; tGridStart?: number; gridDurationSec: number; mouseGridX?: number | null;
}

export function computePlayheadAnchoredScrollLeft(p: AnchoredZoomCalcParams) {
  const oldW = Math.max(1, p.oldGridWidth), newW = Math.max(1, p.newGridWidth), vpW = Math.max(1, p.viewportGridWidth);
  const maxScroll = Math.max(0, newW - vpW);
  if (p.playheadSec > 0.001) {
    const playheadXOld = secToGridX(p.playheadSec, oldW, p.tGridStart ?? 0, p.gridDurationSec);
    const anchorRatio = playheadXOld / oldW;
    const isVisible = p.oldScrollLeft <= playheadXOld && playheadXOld <= p.oldScrollLeft + vpW;
    const screenOffsetPx = isVisible ? (playheadXOld - p.oldScrollLeft) : vpW * 0.5;
    const playheadXNew = anchorRatio * newW;
    return { newScrollLeft: Math.max(0, Math.min(maxScroll, playheadXNew - screenOffsetPx)), anchorRatio, screenOffsetPx, playheadXNew };
  }
  const mGridX = p.mouseGridX !== undefined && p.mouseGridX !== null
    ? Math.max(0, Math.min(oldW, p.mouseGridX))
    : (p.oldScrollLeft > 0 ? Math.min(oldW, p.oldScrollLeft + vpW * 0.5) : 0);
  const anchorRatio = mGridX / oldW, screenOffsetPx = Math.max(0, Math.min(vpW, mGridX - p.oldScrollLeft));
  const playheadXNew = anchorRatio * newW;
  return { newScrollLeft: Math.max(0, Math.min(maxScroll, playheadXNew - screenOffsetPx)), anchorRatio, screenOffsetPx, playheadXNew };
}

export interface UsePianoRollViewportOptions {
  baseWidth: number; leftKeyWidth: number; tGridStart: number; gridDurationSec: number; resolvePlayheadSec: () => number;
}

export function usePianoRollViewport(opts: UsePianoRollViewportOptions) {
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const [zoomLevel, setZoomLevel] = useState(1);
  const zoomRef = useRef(1), pendingScrollLeftRef = useRef<number | null>(null), optsRef = useRef(opts);
  optsRef.current = opts;
  const gridWidth = Math.round(opts.baseWidth * zoomLevel);

  const syncScrolledXAttr = useCallback(() => {
    const el = scrollContainerRef.current;
    if (el) el.dataset.scrolledX = el.scrollLeft > 0.5 ? 'true' : 'false';
  }, []);

  const setZoomAnchoredOnPlayhead = useCallback((targetZoom: number, mouseClientX?: number) => {
    const cur = optsRef.current, el = scrollContainerRef.current;
    const clamped = Math.round(Math.max(MIN_PIANOROLL_ZOOM, Math.min(MAX_PIANOROLL_ZOOM, targetZoom)) * 100) / 100;
    if (Math.abs(clamped - zoomRef.current) < 1e-4) return;
    const oldGridWidth = Math.round(cur.baseWidth * zoomRef.current), newGridWidth = Math.round(cur.baseWidth * clamped);
    const oldScrollLeft = pendingScrollLeftRef.current ?? (el ? el.scrollLeft : 0);
    const mouseGridX = typeof mouseClientX === 'number' && el
      ? oldScrollLeft + Math.max(0, Math.min(cur.baseWidth, mouseClientX - el.getBoundingClientRect().left - cur.leftKeyWidth))
      : null;
    const { newScrollLeft } = computePlayheadAnchoredScrollLeft({
      oldGridWidth, newGridWidth, viewportGridWidth: cur.baseWidth, oldScrollLeft,
      playheadSec: cur.resolvePlayheadSec(), tGridStart: cur.tGridStart, gridDurationSec: cur.gridDurationSec, mouseGridX,
    });
    pendingScrollLeftRef.current = newScrollLeft; zoomRef.current = clamped; setZoomLevel(clamped);
  }, []);

  useLayoutEffect(() => {
    if (pendingScrollLeftRef.current !== null && scrollContainerRef.current) {
      scrollContainerRef.current.scrollLeft = pendingScrollLeftRef.current;
      pendingScrollLeftRef.current = null; syncScrolledXAttr();
    }
  }, [gridWidth, syncScrolledXAttr]);

  useEffect(() => {
    const el = scrollContainerRef.current; if (!el) return;
    const onWheel = (e: WheelEvent) => { if (e.ctrlKey || e.metaKey) { e.preventDefault(); setZoomAnchoredOnPlayhead(zoomRef.current * (e.deltaY < 0 ? 1.25 : 0.8), e.clientX); } };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [setZoomAnchoredOnPlayhead]);

  return { zoomLevel, gridWidth, scrollContainerRef, setZoomAnchoredOnPlayhead, syncScrolledXAttr };
}
