import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createPokerServer } from '../server/dist/index.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');

function rectsOverlap(a, b, pad = 0) {
  return !(
    a.x + a.width - pad <= b.x ||
    b.x + b.width - pad <= a.x ||
    a.y + a.height - pad <= b.y ||
    b.y + b.height - pad <= a.y
  );
}

function attachMonitors(page, label, ownName) {
  const consoleErrors = [];
  const pageErrors = [];
  const socketLeaks = [];
  const observedStates = [];

  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      consoleErrors.push(`[${label}] console.error: ${msg.text()}`);
    }
  });

  page.on('pageerror', (err) => {
    pageErrors.push(`[${label}] pageerror: ${err.message}`);
  });

  page.on('websocket', (ws) => {
    ws.on('framereceived', (frame) => {
      const payload = typeof frame.payload === 'string' ? frame.payload : '';
      // Socket.IO event packet starts with 42["room:state", ...]
      if (!payload.startsWith('42')) return;
      try {
        const jsonStart = payload.indexOf('[');
        if (jsonStart === -1) return;
        const [eventName, data] = JSON.parse(payload.slice(jsonStart));
        if (eventName === 'room:state' && data?.gameState) {
          const gs = data.gameState;
          observedStates.push(gs);
          const isTrueShowdown =
            gs.showdownResult !== null && !gs.showdownResult.wonWithoutShowdown;

          if (!isTrueShowdown) {
            for (const seat of gs.seats) {
              if (seat.name !== ownName && seat.holeCards !== null) {
                socketLeaks.push(
                  `[${label}] Hand #${gs.handNumber} ${gs.street}: leaked holeCards for ${seat.name}`
                );
              }
            }
          }
          if (gs.deck !== undefined || gs.deckCursor !== undefined) {
            socketLeaks.push(`[${label}] Leaked server deck in PublicGameState!`);
          }
        }
      } catch {
        // Ignore non-JSON engine.io control frames
      }
    });
  });

  return { consoleErrors, pageErrors, socketLeaks, observedStates };
}

async function assertHudLayoutAndViewerCentered(page, ownName, otherHumanName) {
  const viewport = page.viewportSize();
  const canvasBox = await page.locator('canvas').boundingBox();
  assert(canvasBox && canvasBox.width > 900 && canvasBox.height > 500, `${ownName}: 3D canvas missing`);

  const ownLocator = page.locator(`[data-player-name="${ownName}"][data-is-viewer="true"]`);
  await ownLocator.waitFor({ state: 'visible', timeout: 10000 });
  const ownBox = await ownLocator.boundingBox();
  assert(ownBox, `${ownName}: viewer HUD plate missing`);

  const otherLocator = page.locator(`[data-player-name="${otherHumanName}"][data-is-viewer="false"]`);
  await otherLocator.waitFor({ state: 'visible', timeout: 10000 });
  const otherBox = await otherLocator.boundingBox();
  assert(otherBox, `${ownName}: other human HUD plate missing`);

  // Local player must be in the lower 6 o'clock region while opponent is across the table
  assert(
    ownBox.y > viewport.height * 0.52,
    `${ownName}: viewer seat y=${ownBox.y} should be in lower foreground (> ${viewport.height * 0.52})`
  );
  assert(
    otherBox.y < ownBox.y - 60,
    `${ownName}: opponent ${otherHumanName} y=${otherBox.y} should be above viewer y=${ownBox.y}`
  );

  // Check HUD plates do not clip outside viewport or overlap bottom dock / pot readout
  const potBox = await page.locator('[data-testid="pot-readout"]').boundingBox();
  const dockLocator = page.locator('[data-testid="action-dock"], [data-testid="waiting-dock"]').first();
  const dockBox = await dockLocator.boundingBox();

  const allPlates = await page.locator('[data-testid^="seat-hud-"]').all();
  for (const plate of allPlates) {
    const box = await plate.boundingBox();
    if (!box) continue;
    assert(
      box.x >= 0 && box.x + box.width <= viewport.width + 2,
      `${ownName}: HUD plate clipped horizontally (${box.x}..${box.x + box.width} in ${viewport.width})`
    );
    if (potBox) {
      assert(!rectsOverlap(box, potBox, 4), `${ownName}: HUD plate overlaps pot readout`);
    }
    if (dockBox) {
      assert(!rectsOverlap(box, dockBox, 4), `${ownName}: HUD plate overlaps bottom action dock`);
    }
  }
}

async function clickBestAction(page, mode) {
  const dock = page.locator('[data-testid="action-dock"]');
  if (!(await dock.isVisible())) return null;

  if (mode === 'raise') {
    const raiseBtn = dock.locator('button:has-text("Raise to"), button:has-text("Bet ")').first();
    if (await raiseBtn.isVisible().catch(() => false)) {
      await raiseBtn.click();
      return 'RAISE';
    }
  }

  if (mode === 'fold') {
    const foldBtn = dock.locator('button:has-text("Fold")').first();
    if (await foldBtn.isVisible().catch(() => false)) {
      await foldBtn.click();
      return 'FOLD';
    }
  }

  const checkBtn = dock.locator('button:has-text("Check")').first();
  if (await checkBtn.isVisible().catch(() => false)) {
    await checkBtn.click();
    return 'CHECK';
  }

  const callBtn = dock.locator('button:has-text("Call ")').first();
  if (await callBtn.isVisible().catch(() => false)) {
    await callBtn.click();
    return 'CALL';
  }

  const allInBtn = dock.locator('button:has-text("All-In")').first();
  if (await allInBtn.isVisible().catch(() => false)) {
    await allInBtn.click();
    return 'ALL_IN';
  }

  return null;
}

async function run() {
  const PORT = 3009;
  const URL = `http://localhost:${PORT}`;
  const server = createPokerServer({
    port: PORT,
    serveClient: true,
    zeroBotDelay: true,
    betweenHandsDelayMs: 2500,
  });
  await server.listen(PORT);
  console.log(`E2E server listening on ${URL}`);

  const browser = await chromium.launch({
    headless: true,
    args: [
      '--use-gl=angle',
      '--use-angle=swiftshader',
      '--enable-webgl',
      '--ignore-gpu-blocklist',
    ],
  });

  try {
    const contextA = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const contextB = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const pageA = await contextA.newPage();
    const pageB = await contextB.newPage();

    const monA = attachMonitors(pageA, 'PlayerA', 'Alice');
    const monB = attachMonitors(pageB, 'PlayerB', 'Bob');

    // 1. Player A creates room & adds 2 bots (High + Cracked)
    await pageA.goto(URL, { waitUntil: 'networkidle' });
    await pageA.getByPlaceholder('e.g. Alex').fill('Alice');
    await pageA.getByRole('button', { name: 'Create Private Room' }).click();

    await pageA.waitForSelector('text=Table Lobby', { timeout: 10000 });
    const roomCode = (await pageA.locator('span.font-mono.text-amber-400').first().innerText()).trim();
    assert.match(roomCode, /^[A-Z0-9]{4,8}$/, `Unexpected room code: ${roomCode}`);
    console.log(`Created room ${roomCode}`);

    // Add 1 High bot and 1 Cracked bot
    const botSelect = pageA.locator('select').first();
    await botSelect.selectOption('high');
    await pageA.getByRole('button', { name: 'Add Bot', exact: true }).click();
    await botSelect.selectOption('cracked');
    await pageA.getByRole('button', { name: 'Add Bot', exact: true }).click();

    await pageA.getByRole('button', { name: 'Mark Ready' }).click();

    // 2. Player B joins the room and marks Ready
    await pageB.goto(URL, { waitUntil: 'networkidle' });
    await pageB.getByRole('button', { name: 'Join Room' }).click();
    await pageB.getByPlaceholder('e.g. Alex').fill('Bob');
    await pageB.getByPlaceholder('6-CHAR CODE').fill(roomCode);
    await pageB.getByRole('button', { name: 'Join Table' }).click();

    await pageB.waitForSelector('text=Table Lobby', { timeout: 10000 });
    await pageB.getByRole('button', { name: 'Mark Ready' }).click();

    // 3. Player A starts game
    await pageA.getByRole('button', { name: 'Start Game' }).click();

    await pageA.locator('[data-testid="pot-readout"]').waitFor({ state: 'visible', timeout: 10000 });
    await pageB.locator('[data-testid="pot-readout"]').waitFor({ state: 'visible', timeout: 10000 });
    await pageA.waitForTimeout(700);

    // 4. Verify 6 o'clock seat rotation & clean layout on BOTH clients
    await assertHudLayoutAndViewerCentered(pageA, 'Alice', 'Bob');
    await assertHudLayoutAndViewerCentered(pageB, 'Bob', 'Alice');

    await pageA.screenshot({ path: path.join(ROOT_DIR, 'verify_playerA.png') });
    await pageB.screenshot({ path: path.join(ROOT_DIR, 'verify_playerB.png') });
    console.log('Saved verify_playerA.png and verify_playerB.png');

    // 5. Drive Hand #1 & Hand #2 through real actions
    let sawTrueShowdown = false;
    let sawFoldAction = false;
    let sawRaiseAction = false;
    let highestHandSeen = 1;
    let showdownScreenshotSaved = false;

    const deadline = Date.now() + 55_000;
    while (Date.now() < deadline) {
      const latestA = monA.observedStates[monA.observedStates.length - 1];
      const latestB = monB.observedStates[monB.observedStates.length - 1];
      const curHand = Math.max(latestA?.handNumber ?? 1, latestB?.handNumber ?? 1);
      if (curHand > highestHandSeen) highestHandSeen = curHand;

      // Capture genuine Showdown screenshot & verify 5 community cards + revealed hands
      if (
        latestA?.showdownResult &&
        !latestA.showdownResult.wonWithoutShowdown &&
        !showdownScreenshotSaved
      ) {
        assert.equal(latestA.communityCards.length, 5, 'True SHOWDOWN must have 5 community cards');
        const revealedKeys = Object.keys(latestA.showdownResult.revealedHands);
        assert(revealedKeys.length >= 2, 'True SHOWDOWN must reveal >= 2 hands');
        const stageText = await pageA.locator('[data-testid="stage-caption"]').innerText();
        assert(stageText.includes('SHOWDOWN'), `Expected SHOWDOWN caption, got: ${stageText}`);
        await pageA.waitForTimeout(750);
        await pageA.screenshot({ path: path.join(ROOT_DIR, 'verify_showdown.png') });
        sawTrueShowdown = true;
        showdownScreenshotSaved = true;
        console.log('Saved verify_showdown.png on true SHOWDOWN');
      }

      if (highestHandSeen >= 2 && (sawFoldAction || !latestA?.handInProgress) && sawRaiseAction) {
        if (highestHandSeen >= 3 || (highestHandSeen === 2 && !latestA?.handInProgress)) {
          break;
        }
      }

      // Hand #1: play passive (Call/Check) so at least Alice & Bob reach a genuine 5-card SHOWDOWN!
      // Hand #2+: exercise Raise and Fold interactions.
      const pickMode = (handNum) => {
        if (handNum === 1) return 'passive';
        if (!sawRaiseAction) return 'raise';
        if (!sawFoldAction) return 'fold';
        return 'passive';
      };

      const actA = await clickBestAction(pageA, pickMode(curHand));
      if (actA === 'RAISE') sawRaiseAction = true;
      if (actA === 'FOLD') sawFoldAction = true;

      const actB = await clickBestAction(pageB, pickMode(curHand));
      if (actB === 'RAISE') sawRaiseAction = true;
      if (actB === 'FOLD') sawFoldAction = true;

      await pageA.waitForTimeout(220);
    }

    assert(highestHandSeen >= 2, `Expected at least 2 hands played, saw hand #${highestHandSeen}`);
    assert(sawTrueShowdown, 'Expected a genuine 5-card SHOWDOWN in Hand #1');
    assert(sawRaiseAction, 'Expected at least one human Raise/Bet action in Hand #2');
    assert(sawFoldAction, 'Expected at least one human Fold action in Hand #2');

    // 6. Verify 1280x720 responsive viewport on both clients
    await pageA.setViewportSize({ width: 1280, height: 720 });
    await pageB.setViewportSize({ width: 1280, height: 720 });
    await pageA.waitForTimeout(450);
    await assertHudLayoutAndViewerCentered(pageA, 'Alice', 'Bob');
    await assertHudLayoutAndViewerCentered(pageB, 'Bob', 'Alice');

    // 7. Assert zero errors & zero hidden-card leaks across both browsers
    const allErrors = [
      ...monA.consoleErrors,
      ...monA.pageErrors,
      ...monA.socketLeaks,
      ...monB.consoleErrors,
      ...monB.pageErrors,
      ...monB.socketLeaks,
    ];
    assert.deepEqual(allErrors, [], `Found errors or card leaks:\n${allErrors.join('\n')}`);

    console.log(
      `PASS: 2-Player E2E verified cleanly (hands=${highestHandSeen}, trueShowdown=${sawTrueShowdown}, raise=${sawRaiseAction}, fold=${sawFoldAction}, 0 errors, 0 card leaks)`
    );
  } finally {
    await browser.close();
    await server.close();
  }
}

run().catch((err) => {
  console.error('E2E Verification Failed:', err);
  process.exit(1);
});
