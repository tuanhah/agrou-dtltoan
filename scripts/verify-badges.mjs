import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';

const BASE_URL = process.env.DTL_URL || 'http://127.0.0.1:5211';
const OUT_DIR =
  process.env.DTL_SHOT_DIR ||
  'C:/Users/dayla/.gemini/antigravity/brain/6f5a1c96-25b6-4379-baeb-d4f0c24c8ef7/scratch';

fs.mkdirSync(OUT_DIR, { recursive: true });

function assert(cond, msg) {
  if (!cond) throw new Error(`ASSERTION FAILED: ${msg}`);
}

async function waitForServer(url, timeoutMs = 20000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const r = await fetch(url);
      if (r.ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

async function run() {
  await waitForServer(BASE_URL);
  const browser = await chromium.launch({
    headless: true,
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    args: [
      '--use-gl=angle',
      '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader',
      '--autoplay-policy=no-user-gesture-required',
    ],
  });

  const errors = [];
  try {
    const context = await browser.newContext({ viewport: { width: 1366, height: 800 } });
    const page = await context.newPage();
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (m) => {
      if (m.type() === 'error' && !m.text().includes('donate-qr.png') && !m.text().includes('401')) {
        errors.push(`console.error: ${m.text()}`);
      }
    });

    await page.goto(`${BASE_URL}/?devPreview=1`, { waitUntil: 'networkidle' });
    await page.waitForSelector('#dtl-btn-register', { timeout: 15000 });

    const email = `badge_e2e_${Date.now()}@dtl.test`;
    await page.click('#dtl-btn-register');
    await page.waitForSelector('#dtl-display-name');
    await page.fill('#dtl-display-name', 'Toàn');
    await page.fill('#dtl-email', email);
    await page.fill('#dtl-password', 'DtlPass123!');
    await page.fill('#dtl-confirm-password', 'DtlPass123!');
    await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/auth/register')),
      page.click('#dtl-auth-submit'),
    ]);

    await page.waitForSelector('#dtl-lobby-profile-pill', { timeout: 10000 });
    await page.waitForTimeout(300);
    const noticeClose = page.locator('#dtl-notice-board:not(.hidden) [data-close], #dtl-notice-board:not(.hidden) button');
    if (await noticeClose.count()) {
      await noticeClose.first().click();
      await page.waitForTimeout(150);
    }

    // 1. Default badge ('tree') must be visible right beside player's name in Lobby header pill!
    const treeBadge = page.locator('#dtl-lobby-profile-pill .dtl-inline-badge[data-badge-id="tree"]');
    assert((await treeBadge.count()) === 1, 'Default tree badge missing beside name in Lobby header');
    const treeLoaded = await treeBadge.evaluate((img) => img.complete && img.naturalWidth > 0);
    assert(treeLoaded, 'Default tree badge image did not load');

    // 2. Buy & equip Silver Wolf badge ('moon') via real API and sync Lobby -> badge updates LIVE!
    const moonUser = await page.evaluate(async () => {
      await fetch('/api/shop/buy', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ itemId: 'moon', idempotencyKey: `buy_moon_${Date.now()}` }),
      });
      const r = await fetch('/api/inventory/equip', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'badge', itemId: 'moon' }),
      });
      const d = await r.json();
      if (d.user) window.__DTL_TITLE__.syncExternalUserUpdate(d.user);
      return d.user;
    });
    assert(moonUser?.equip?.badge === 'moon', `Failed to equip moon badge: ${JSON.stringify(moonUser)}`);
    await page.waitForTimeout(200);

    const moonBadge = page.locator('#dtl-lobby-profile-pill .dtl-inline-badge[data-badge-id="moon"]');
    assert((await moonBadge.count()) === 1, 'Equipped moon badge missing beside name in Lobby header');
    await page.screenshot({ path: path.join(OUT_DIR, 'badge_1_lobby_pill.png') });

    // 3. Enter Village -> verify moon badge on Phaser overhead nameplate, sidebar roster, and self card!
    await page.click('#dtl-btn-quick-play');
    await page.waitForFunction(() => Boolean(window.__PLAYGROUND_SCENE__), null, { timeout: 35000 });
    await page.waitForTimeout(600);

    const gameState = await page.evaluate(() => {
      const scene = window.__PLAYGROUND_SCENE__;
      return {
        playerBadge: scene.player.getBadge(),
        hasTexture: scene.textures.exists('dtl_badge_moon'),
        rosterBadge: Boolean(document.querySelector('#gh-seats .gh-seat-name .dtl-inline-badge[data-badge-id="moon"]')),
        selfCardBadge: Boolean(document.querySelector('.gh-self-card .dtl-inline-badge[data-badge-id="moon"]')),
      };
    });
    assert(gameState.playerBadge === 'moon', `Character nameplate badge mismatch: ${JSON.stringify(gameState)}`);
    assert(gameState.hasTexture, 'Phaser texture dtl_badge_moon not loaded');
    assert(gameState.rosterBadge, 'Roster seat missing moon badge next to name');
    assert(gameState.selfCardBadge, 'Bottom-left self card missing moon badge next to name');

    await page.screenshot({ path: path.join(OUT_DIR, 'badge_2_ingame_nameplate_roster.png') });

    assert(errors.length === 0, `Runtime errors detected:\n${errors.join('\n')}`);
    console.log('ALL BADGE DISPLAY & SYNC CHECKS PASSED!', gameState);
  } finally {
    await browser.close();
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
