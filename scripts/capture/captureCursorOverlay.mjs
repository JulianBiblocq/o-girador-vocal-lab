/**
 * captureCursorOverlay.mjs
 * Curseur vectoriel Cordel animé et onde de clic (WAAPI) pour les captures du Guide Cantador.
 * Adapté du studio étalon de Sequenciador (aucune mutation d'état React).
 */

export const GUIDE_CURSOR_INIT_SCRIPT = `
(() => {
  if (window.__OG_CANTADOR_CURSOR_MOUNTED__) return;
  window.__OG_CANTADOR_CURSOR_MOUNTED__ = true;

  function mountGuideCursor() {
    if (!document.body || document.getElementById('__og_capture_cursor__')) return;
    const style = document.createElement('style');
    style.textContent = \`
      * { cursor: none !important; }
      #__og_capture_cursor__ {
        position: fixed; left: 0; top: 0; width: 26px; height: 26px;
        pointer-events: none; z-index: 2147483647;
        transform: translate3d(640px, 360px, 0);
        will-change: transform, opacity;
        opacity: 0;
        filter: drop-shadow(1.5px 2px 2px rgba(0, 0, 0, 0.55));
      }
      .__og_click_ripple__ {
        position: fixed; left: 0; top: 0; width: 36px; height: 36px;
        margin-left: -18px; margin-top: -18px; border-radius: 9999px;
        border: 3px solid var(--cordel-accent);
        background: color-mix(in srgb, var(--cordel-accent) 24%, transparent);
        pointer-events: none; z-index: 2147483646;
        will-change: transform, opacity;
      }
    \`;
    document.head.appendChild(style);

    const cursor = document.createElement('div');
    cursor.id = '__og_capture_cursor__';
    cursor.innerHTML = \`
      <svg viewBox="0 0 28 28" width="26" height="26" xmlns="http://www.w3.org/2000/svg">
        <path d="M3 2 L3 23 L9 17.5 L13.2 25.5 L16.8 23.8 L12.5 15.8 L20.5 15.8 Z"
              fill="var(--cordel-bg)" stroke="var(--cordel-text)" stroke-width="2.2" stroke-linejoin="round"/>
        <circle cx="5.5" cy="5.5" r="1.6" fill="var(--cordel-accent)"/>
      </svg>
    \`;
    document.body.appendChild(cursor);

    window.__setGuideCursorVisible = (visible) => {
      cursor.style.opacity = visible ? '1' : '0';
    };

    window.addEventListener('pointermove', (e) => {
      cursor.style.transform = \`translate3d(\${Math.round(e.clientX)}px, \${Math.round(e.clientY)}px, 0)\`;
    }, { passive: true, capture: true });

    window.addEventListener('pointerdown', (e) => {
      if (cursor.style.opacity === '0') return;
      const ripple = document.createElement('div');
      ripple.className = '__og_click_ripple__';
      ripple.style.transform = \`translate3d(\${Math.round(e.clientX)}px, \${Math.round(e.clientY)}px, 0) scale(0.35)\`;
      document.body.appendChild(ripple);
      const anim = ripple.animate(
        [
          { transform: \`translate3d(\${Math.round(e.clientX)}px, \${Math.round(e.clientY)}px, 0) scale(0.35)\`, opacity: 0.95 },
          { transform: \`translate3d(\${Math.round(e.clientX)}px, \${Math.round(e.clientY)}px, 0) scale(1.65)\`, opacity: 0 },
        ],
        { duration: 380, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' }
      );
      anim.onfinish = () => ripple.remove();
    }, { passive: true, capture: true });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mountGuideCursor, { once: true });
  } else {
    mountGuideCursor();
  }
})();
`;

function easeInOutCubic(t) {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

/** Déplace le curseur en douceur vers (targetX, targetY) avec courbe cubique. */
export async function smoothMoveCursor(page, cursorState, targetX, targetY, durationMs = 420) {
  const steps = Math.max(8, Math.round(durationMs / 16));
  const startX = cursorState.x;
  const startY = cursorState.y;
  for (let i = 1; i <= steps; i++) {
    const p = easeInOutCubic(i / steps);
    const x = startX + (targetX - startX) * p;
    const y = startY + (targetY - startY) * p;
    await page.mouse.move(x, y);
    await page.waitForTimeout(16);
  }
  cursorState.x = targetX;
  cursorState.y = targetY;
}

/** Déplace le curseur sur le centre d'un sélecteur visible puis clique. */
export async function clickLocatorCenter(page, cursorState, locator, durationMs = 320) {
  const first = locator.first();
  await first.waitFor({ state: 'visible', timeout: 8000 });
  const box = await first.boundingBox();
  if (!box) throw new Error('Élément cible sans boundingBox');
  const tx = box.x + box.width / 2;
  const ty = box.y + box.height / 2;
  await smoothMoveCursor(page, cursorState, tx, ty, durationMs);
  await page.mouse.click(tx, ty);
  return { x: tx, y: ty, box };
}
