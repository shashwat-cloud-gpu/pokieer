import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createPokerServer } from '../server/dist/index.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');

async function run() {
  const PORT = 3011;
  const URL = `http://localhost:${PORT}`;
  const server = createPokerServer({
    port: PORT,
    serveClient: true,
    zeroBotDelay: true,
    betweenHandsDelayMs: 1500,
  });
  await server.listen(PORT);
  console.log(`Surgical 3D verification server listening on ${URL}`);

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
  let latestGameState = null;

  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();

    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(msg.text());
      }
    });
    page.on('pageerror', (err) => {
      pageErrors.push(err.message);
    });
    page.on('websocket', (ws) => {
      ws.on('framereceived', (frame) => {
        const payload = typeof frame.payload === 'string' ? frame.payload : '';
        if (!payload.startsWith('42')) return;
        try {
          const jsonStart = payload.indexOf('[');
          if (jsonStart === -1) return;
          const [eventName, data] = JSON.parse(payload.slice(jsonStart));
          if (eventName === 'room:state' && data?.gameState) {
            latestGameState = data.gameState;
          }
        } catch {
          // ignore
        }
      });
    });

    await page.goto(URL, { waitUntil: 'networkidle' });
    await page.getByPlaceholder('e.g. Alex').fill('HeroTester');
    await page.getByRole('button', { name: 'Create Private Room' }).click();
    await page.waitForSelector('text=Table Lobby', { timeout: 10000 });

    // Add 3 bots for realistic multi-seat felt geometry
    const botSelect = page.locator('select').first();
    await botSelect.selectOption('high');
    await page.getByRole('button', { name: 'Add Bot', exact: true }).click();
    await botSelect.selectOption('cracked');
    await page.getByRole('button', { name: 'Add Bot', exact: true }).click();
    await botSelect.selectOption('high');
    await page.getByRole('button', { name: 'Add Bot', exact: true }).click();

    await page.getByRole('button', { name: 'Mark Ready' }).click();
    await page.getByRole('button', { name: 'Start Game' }).click();

    await page.locator('[data-testid="pot-readout"]').waitFor({ state: 'visible', timeout: 10000 });

    // Wait until Hero is Dealer (seatIndex 0 or rotated) with Hero hole cards live so we also verify D puck clearance near Hero
    const startWait = Date.now();
    while (Date.now() - startWait < 25000) {
      const heroSeat = latestGameState?.seats?.find((s) => s.name === 'HeroTester');
      if (
        latestGameState &&
        heroSeat &&
        heroSeat.hasHoleCards &&
        latestGameState.dealerSeatIndex === heroSeat.seatIndex &&
        latestGameState.street !== 'SHOWDOWN'
      ) {
        break;
      }
      const dock = page.locator('[data-testid="action-dock"]');
      if (await dock.isVisible().catch(() => false)) {
        const foldBtn = dock.locator('button:has-text("Fold")').first();
        const checkBtn = dock.locator('button:has-text("Check")').first();
        if (await foldBtn.isVisible().catch(() => false)) {
          await foldBtn.click();
        } else if (await checkBtn.isVisible().catch(() => false)) {
          await checkBtn.click();
        }
      }
      await page.waitForTimeout(250);
    }

    // Wait for deal animation + resting settle while cursor is safely parked away from cards
    await page.mouse.move(24, 24);
    await page.waitForTimeout(900);

    // Park mouse away from Hero cards and capture RESTING state
    await page.mouse.move(24, 24);
    await page.waitForTimeout(450);
    await page.screenshot({ path: path.join(ROOT_DIR, 'verify_cards_resting.png') });
    console.log('Saved verify_cards_resting.png');

    // Sweep mouse onto Hero's foreground cards (lower-center-right, ~x=765, y=655 in 1440x900)
    // and check cursor/pointer over canvas triggers lift
    await page.mouse.move(765, 655, { steps: 10 });
    await page.waitForTimeout(600);
    await page.screenshot({ path: path.join(ROOT_DIR, 'verify_cards_lifted.png') });
    console.log('Saved verify_cards_lifted.png');

    assert.equal(consoleErrors.length, 0, `Console errors detected:\n${consoleErrors.join('\n')}`);
    assert.equal(pageErrors.length, 0, `Page errors detected:\n${pageErrors.join('\n')}`);
    console.log('SURGICAL CARD VERIFICATION PASSED');
  } finally {
    await browser.close();
    await server.close();
  }
}

run().catch((err) => {
  console.error('Surgical card verification FAILED:', err);
  process.exit(1);
});
