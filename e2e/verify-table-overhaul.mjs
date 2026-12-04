import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createPokerServer } from '../server/dist/index.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');

function rectsOverlap(a, b, pad = 2) {
  return !(
    a.x + a.width - pad <= b.x ||
    b.x + b.width - pad <= a.x ||
    a.y + a.height - pad <= b.y ||
    b.y + b.height - pad <= a.y
  );
}

async function assertSeatPlatesClean(page, label, expectedCount) {
  const viewport = page.viewportSize();
  const plates = await page.locator('[data-testid^="seat-hud-"]').all();
  assert.equal(
    plates.length,
    expectedCount,
    `${label}: expected ${expectedCount} HUD plates, got ${plates.length}`
  );

  const potBox = await page.locator('[data-testid="pot-readout"]').boundingBox();
  const dockBox = await page
    .locator('[data-testid="action-dock"], [data-testid="waiting-dock"]')
    .first()
    .boundingBox();

  const boxes = [];
  for (const plate of plates) {
    const box = await plate.boundingBox();
    assert(box, `${label}: missing plate bounding box`);
    assert(
      box.x >= 0 && box.x + box.width <= viewport.width + 2,
      `${label}: plate clipped horizontally (${Math.round(box.x)}..${Math.round(box.x + box.width)})`
    );
    assert(
      box.y >= 0 && box.y + box.height <= viewport.height,
      `${label}: plate clipped vertically (${Math.round(box.y)}..${Math.round(box.y + box.height)})`
    );
    if (potBox) {
      assert(!rectsOverlap(box, potBox, 2), `${label}: seat plate overlaps pot readout`);
    }
    if (dockBox) {
      assert(!rectsOverlap(box, dockBox, 2), `${label}: seat plate overlaps bottom dock`);
    }
    boxes.push(box);
  }

  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      assert(
        !rectsOverlap(boxes[i], boxes[j], 2),
        `${label}: HUD plate #${i} overlaps HUD plate #${j} (${JSON.stringify(boxes[i])} vs ${JSON.stringify(boxes[j])})`
      );
    }
  }
}

async function launchGameWithBots(page, url, playerName, botCount, zeroBotDelayNote = false) {
  void zeroBotDelayNote;
  await page.goto(url, { waitUntil: 'networkidle' });
  await page.getByPlaceholder('e.g. Alex').fill(playerName);
  await page.getByRole('button', { name: 'Create Private Room' }).click();
  await page.waitForSelector('text=Table Lobby', { timeout: 10000 });

  const botSelect = page.locator('select').first();
  const diffs = ['high', 'cracked', 'mid', 'easy'];
  for (let i = 0; i < botCount; i++) {
    await botSelect.selectOption(diffs[i % diffs.length]);
    await page.getByRole('button', { name: 'Add Bot', exact: true }).click();
  }

  await page.getByRole('button', { name: 'Mark Ready' }).click();
  await page.getByRole('button', { name: 'Start Game' }).click();
  await page.locator('[data-testid="pot-readout"]').waitFor({ state: 'visible', timeout: 10000 });
}

async function run() {
  const PORT = 3012;
  const URL = `http://localhost:${PORT}`;
  // Real slight bot delay so we reliably capture pre-flop waiting dock in 9-max before hero turn
  const server = createPokerServer({
    port: PORT,
    serveClient: true,
    zeroBotDelay: false,
    betweenHandsDelayMs: 2200,
  });
  await server.listen(PORT);
  console.log(`Overhaul verification server listening on ${URL}`);

  const browser = await chromium.launch({
    headless: true,
    args: [
      '--use-gl=angle',
      '--use-angle=swiftshader',
      '--enable-webgl',
      '--ignore-gpu-blocklist',
    ],
  });

  const consoleErrors = [];
  const pageErrors = [];

  const attachErrMonitors = (page) => {
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => pageErrors.push(err.message));
  };

  try {
    // 1. Heads-Up (2 players - Preset A)
    {
      const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      const page = await ctx.newPage();
      attachErrMonitors(page);
      await launchGameWithBots(page, URL, 'Hero2P', 1);
      await page.waitForTimeout(1150);
      await assertSeatPlatesClean(page, '2P', 2);
      await page.screenshot({ path: path.join(ROOT_DIR, 'verify_2p.png') });
      console.log('Saved verify_2p.png');
      await ctx.close();
    }

    // 2. 6-Max (6 players - Preset A)
    {
      const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      const page = await ctx.newPage();
      attachErrMonitors(page);
      await launchGameWithBots(page, URL, 'Hero6P', 5);
      await page.waitForTimeout(950);
      await assertSeatPlatesClean(page, '6P', 6);
      await page.screenshot({ path: path.join(ROOT_DIR, 'verify_6p.png') });
      console.log('Saved verify_6p.png');
      await ctx.close();
    }

    // 3. 9-Max Full-Ring (9 players - Preset B): Capture waiting dock + posted blinds/bets, then Hero turn
    {
      const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      const page = await ctx.newPage();
      attachErrMonitors(page);
      await launchGameWithBots(page, URL, 'Hero9P', 8);

      // Wait shortly for camera transition & deal settle while waiting-dock is active
      await page.waitForTimeout(650);
      const waitDock = page.locator('[data-testid="waiting-dock"]');
      if (await waitDock.isVisible().catch(() => false)) {
        await assertSeatPlatesClean(page, '9P-Waiting', 9);
        await page.screenshot({ path: path.join(ROOT_DIR, 'verify_9p.png') });
        console.log('Saved verify_9p.png');
      } else {
        // If action reached Hero immediately (unlikely with zeroBotDelay=false), wait briefly or check seat plates
        await assertSeatPlatesClean(page, '9P', 9);
        await page.screenshot({ path: path.join(ROOT_DIR, 'verify_9p.png') });
        console.log('Saved verify_9p.png');
      }

      // Now wait until it is Hero's turn showing the expanded floating ActionBar dock + active street bets
      await page.locator('[data-testid="action-dock"]').waitFor({ state: 'visible', timeout: 25000 });
      await page.waitForTimeout(450);
      await assertSeatPlatesClean(page, '9P-HeroTurn', 9);

      const actionDockBox = await page.locator('[data-testid="action-dock"]').boundingBox();
      assert(actionDockBox && actionDockBox.y > 760, `Action dock should sit cleanly near bottom (${actionDockBox?.y})`);
      await page.screenshot({ path: path.join(ROOT_DIR, 'verify_hero_turn.png') });
      console.log('Saved verify_hero_turn.png');
      await ctx.close();
    }

    assert.equal(consoleErrors.length, 0, `Console errors:\n${consoleErrors.join('\n')}`);
    assert.equal(pageErrors.length, 0, `Page errors:\n${pageErrors.join('\n')}`);
    console.log('ALL OVERHAUL E2E CHECKS PASSED');
  } finally {
    await browser.close();
    await server.close();
  }
}

run().catch((err) => {
  console.error('Table overhaul E2E FAILED:', err);
  process.exit(1);
});
