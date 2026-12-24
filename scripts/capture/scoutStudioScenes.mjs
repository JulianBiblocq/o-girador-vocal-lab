/**
 * scoutStudioScenes.mjs
 * Passe 1 (--scout) : captures visuelles de l'en-tête Studio (FR / PT-BR), des menus déroulants,
 * et des Livrets 1 à 4 sur `?demo=1` (De Norte a Sul).
 */
import { CANTADOR_BASE_URL } from './captureFirewallAndServer.mjs';
import { openScoutContext, snapScout, shouldRunScout } from './scoutHelpers.mjs';

async function closeHeaderPopovers(page) {
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('cordel-close-popovers')));
  await page.waitForTimeout(120);
}

async function closeTopModal(page) {
  await page.keyboard.press('Escape');
  await page.waitForTimeout(180);
  const closeBtn = page.locator('.fixed.inset-0 button:has(svg.lucide-x)').last();
  if (await closeBtn.isVisible().catch(() => false)) {
    await closeBtn.click();
    await page.waitForTimeout(200);
  }
}

async function clickHeaderButton(page, matcher) {
  await closeHeaderPopovers(page);
  const btn = page.locator('header button').filter({ hasText: matcher }).first();
  if (await btn.isVisible().catch(() => false)) {
    await btn.click();
    return true;
  }
  return false;
}

async function captureStudioMenus(page, theme, outDir, diagnostics) {
  if (await clickHeaderButton(page, /De Norte a Sul|Toadas/i)) {
    await snapScout(page, outDir, `menu-toadas-${theme}`, diagnostics);
  }
  if (await clickHeaderButton(page, /88 BPM/i)) {
    await snapScout(page, outDir, `menu-bpm-${theme}`, diagnostics);
  }
  if (await clickHeaderButton(page, /Ré|Dm|Minor|Mineur|Menor/i)) {
    await snapScout(page, outDir, `menu-tonalite-${theme}`, diagnostics);
  }
  if (await clickHeaderButton(page, /Matériel|Áudio/i)) {
    await snapScout(page, outDir, `menu-materiel-${theme}`, diagnostics);
  }
  const puxBtn = page.locator('header button[title*="chante"], header button[title*="canta"]').first();
  if (await puxBtn.isVisible().catch(() => false)) {
    await closeHeaderPopovers(page);
    await puxBtn.click();
    await snapScout(page, outDir, `menu-puxador-${theme}`, diagnostics);
  }
  if (await clickHeaderButton(page, /Sync|Salvar/i)) {
    await snapScout(page, outDir, `menu-sync-${theme}`, diagnostics);
  }
  await closeHeaderPopovers(page);
  const avatarBtn = page.locator('header button.rounded-full').last();
  if (await avatarBtn.isVisible().catch(() => false)) {
    await avatarBtn.click();
    await snapScout(page, outDir, `menu-avatar-sso-${theme}`, diagnostics);
  }
  await closeHeaderPopovers(page);
}

/** Capture tous les écrans Studio (En-tête, Menus, Livrets 1 à 4) pour un thème donné. */
export async function runScoutStudioScenes(browser, netStats, { theme, outDir, onlySet, diagnostics }) {
  const { context, page } = await openScoutContext(browser, netStats, { theme, lang: 'fr' });
  try {
    await page.goto(`${CANTADOR_BASE_URL}/?demo=1&theme=${theme}&lang=fr&livret=structure`, { waitUntil: 'domcontentloaded' });
    await page.locator('header').waitFor({ state: 'visible', timeout: 15000 });
    await page.waitForTimeout(800);

    if (shouldRunScout(onlySet, 'studio-header-fr')) {
      await snapScout(page, outDir, `studio-header-fr-${theme}`, diagnostics);
    }
    if (shouldRunScout(onlySet, 'studio-menus')) {
      await captureStudioMenus(page, theme, outDir, diagnostics);
    }
    if (shouldRunScout(onlySet, 'livret1-structure')) {
      await snapScout(page, outDir, `livret1-structure-${theme}`, diagnostics, { fullPage: true });
      if (await clickHeaderButton(page, /Sync|Salvar/i)) {
        const paperBtn = page.locator('header button').filter({ hasText: /Atelier Papier|Oficina de Papel/i }).first();
        if (await paperBtn.isVisible().catch(() => false)) {
          await paperBtn.click();
          await page.waitForTimeout(550);
          await snapScout(page, outDir, `livret1-atelier-papier-${theme}`, diagnostics);
          const tabScores = page.getByRole('button', { name: /Partitions|Partituras|2 portées/i }).first();
          if (await tabScores.isVisible().catch(() => false)) {
            await tabScores.click();
            await page.waitForTimeout(450);
            await snapScout(page, outDir, `livret1-partition-2portees-${theme}`, diagnostics);
          }
          await closeTopModal(page);
        }
      }
    }
    if (shouldRunScout(onlySet, 'livret2-cabine')) {
      await page.locator('nav[aria-label="Bandeirolas Studio"] button').nth(1).click();
      await page.waitForTimeout(550);
      await snapScout(page, outDir, `livret2-cabine-${theme}`, diagnostics, { fullPage: true });
    }
    if (shouldRunScout(onlySet, 'livret3-calage')) {
      await page.locator('nav[aria-label="Bandeirolas Studio"] button').nth(2).click();
      await page.waitForTimeout(650);
      await snapScout(page, outDir, `livret3-calage-${theme}`, diagnostics);
      const slicerBtn = page.getByRole('button', { name: /^Slicer$/i }).first();
      if (await slicerBtn.isVisible().catch(() => false)) {
        await slicerBtn.click();
        await page.waitForTimeout(450);
        await snapScout(page, outDir, `livret3-slicer-${theme}`, diagnostics);
        await closeTopModal(page);
      }
    }
    if (shouldRunScout(onlySet, 'livret4-melodia')) {
      await page.locator('nav[aria-label="Bandeirolas Studio"] button').nth(3).click();
      await page.waitForTimeout(900);
      const chordsBtn = page.getByRole('button', { name: /Accords|Acordes/i }).first();
      if (await chordsBtn.isVisible().catch(() => false)) await chordsBtn.click();
      await page.waitForTimeout(450);
      await snapScout(page, outDir, `livret4-melodia-${theme}`, diagnostics);
      const arbiterBtn = page.getByRole('button', { name: /Cherche-Notes|Busca-Notas/i }).first();
      if (await arbiterBtn.isVisible().catch(() => false)) {
        await arbiterBtn.click();
        await page.waitForTimeout(450);
        await snapScout(page, outDir, `livret4-arbiter-${theme}`, diagnostics);
        await arbiterBtn.click();
      }
      if (await clickHeaderButton(page, /Sync|Salvar/i)) {
        const lexBtn = page.locator('header button').filter({ hasText: /Lexique|Léxico/i }).first();
        if (await lexBtn.isVisible().catch(() => false)) {
          await lexBtn.click();
          await page.waitForTimeout(450);
          await snapScout(page, outDir, `livret4-lexique-qcm-${theme}`, diagnostics);
          await closeTopModal(page);
        }
      }
    }
    if (shouldRunScout(onlySet, 'studio-header-pt')) {
      const brBtn = page.locator('header button', { hasText: /^BR$/ }).first();
      if (await brBtn.isVisible().catch(() => false)) {
        await brBtn.click();
        await page.waitForTimeout(350);
        await snapScout(page, outDir, `studio-header-pt-${theme}`, diagnostics);
      }
    }
  } finally {
    await context.close();
  }
}
