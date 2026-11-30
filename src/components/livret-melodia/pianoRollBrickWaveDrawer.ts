/**
 * pianoRollBrickWaveDrawer.ts
 * Étage 5.2 : Rendu Melodyne 5 de la silhouette d'onde RMS gonflée (Blob vocal organique)
 * correspondant à la voix réelle de la syllabe et grisé fin des consonnes d'attaque (< 95 lignes).
 */
import type { VocalStepData } from '../../types/vocalPack.types';

export function drawBrickConsonantAndWaveOverlay(
  ctx: CanvasRenderingContext2D,
  step: VocalStepData,
  x: number,
  y: number,
  w: number,
  h: number,
  isMelisma: boolean
): number {
  const rawBins = step.waveEnvelopeBins;
  const bins = rawBins && rawBins.length >= 3
    ? rawBins
    : [0.10, 0.58, 0.92, 0.90, 0.80, 0.66, 0.42, 0.14];

  const cutRatio = step.melodyneStartRatio !== undefined
    ? step.melodyneStartRatio
    : (step.consonantHeadRatio ?? 0.08);
  const cutW = isMelisma ? 0 : Math.max(0, Math.min(w * 0.45, w * cutRatio));

  if (w >= 8 && h >= 8) {
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(x + 1, y + 1, Math.max(2, w - 2), Math.max(2, h - 2), 2.5);
    ctx.clip();

    // 1. Zone grisée fine sur la consonne d'attaque (non-voisée / transitoire)
    if (cutW > 2) {
      ctx.fillStyle = 'rgba(87, 83, 78, 0.48)';
      ctx.fillRect(x, y, cutW, h);
      ctx.strokeStyle = 'rgba(214, 211, 209, 0.24)';
      ctx.lineWidth = 0.9;
      for (let hx = x - h; hx < x + cutW + h; hx += 4.5) {
        ctx.beginPath(); ctx.moveTo(hx, y + h); ctx.lineTo(hx + h, y); ctx.stroke();
      }
      ctx.strokeStyle = 'rgba(231, 229, 228, 0.40)';
      ctx.beginPath(); ctx.moveTo(x + cutW, y + 1); ctx.lineTo(x + cutW, y + h - 1); ctx.stroke();
    }

    // 2. Silhouette d'onde RMS gonflée façon Melodyne 5 (compression douce pow 0.76)
    const midY = y + h * 0.5, maxHalfH = Math.max(2.2, h * 0.46), n = bins.length;
    const xs = new Array<number>(n), amps = new Array<number>(n);
    for (let b = 0; b < n; b++) {
      xs[b] = x + (b / (n - 1)) * w;
      const inConsonant = xs[b] < x + cutW;
      const shaped = Math.pow(Math.max(0.03, Math.min(1, bins[b])), 0.76);
      amps[b] = (inConsonant ? shaped * 0.55 : shaped) * maxHalfH;
    }

    ctx.beginPath();
    ctx.moveTo(xs[0], midY - amps[0]);
    for (let b = 0; b < n - 1; b++) {
      const mx = (xs[b] + xs[b + 1]) * 0.5, my = midY - (amps[b] + amps[b + 1]) * 0.5;
      ctx.quadraticCurveTo(xs[b], midY - amps[b], mx, my);
    }
    ctx.lineTo(xs[n - 1], midY - amps[n - 1]);
    ctx.lineTo(xs[n - 1], midY + amps[n - 1]);
    for (let b = n - 1; b > 0; b--) {
      const mx = (xs[b] + xs[b - 1]) * 0.5, my = midY + (amps[b] + amps[b - 1]) * 0.5;
      ctx.quadraticCurveTo(xs[b], midY + amps[b], mx, my);
    }
    ctx.lineTo(xs[0], midY + amps[0]);
    ctx.closePath();

    ctx.fillStyle = isMelisma ? 'rgba(186, 230, 253, 0.40)' : 'rgba(254, 240, 138, 0.42)';
    ctx.fill();
    ctx.strokeStyle = isMelisma ? 'rgba(125, 211, 252, 0.75)' : 'rgba(253, 224, 71, 0.72)';
    ctx.lineWidth = 1.05;
    ctx.stroke();
    ctx.restore();
  }

  return cutW;
}
