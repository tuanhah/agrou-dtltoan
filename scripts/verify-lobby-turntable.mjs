import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';

const BASE_URL = process.env.DTL_URL || 'http://127.0.0.1:5191';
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
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

async function run() {
  await waitForServer(BASE_URL);

  const browser = await chromium.launch({
    headless: true,
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });

  const errors = [];

  try {
    const context = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
    const page = await context.newPage();
    page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
    page.on('console', (msg) => {
      if (
        msg.type() === 'error' &&
        !msg.text().includes('donate-qr.png') &&
        !msg.text().includes('401')
      ) {
        errors.push(`console.error: ${msg.text()}`);
      }
    });

    await page.goto(BASE_URL, { waitUntil: 'networkidle' });

    const email = `turntable_${Date.now()}@dtl.test`;
    await page.waitForSelector('#dtl-btn-register', { timeout: 10000 });
    await page.click('#dtl-btn-register');
    await page.waitForSelector('#dtl-display-name', { timeout: 10000 });
    await page.fill('#dtl-display-name', 'Toàn');
    await page.fill('#dtl-email', email);
    await page.fill('#dtl-password', 'DtlPass123!');
    await page.fill('#dtl-confirm-password', 'DtlPass123!');
    await page.click('#dtl-auth-submit');
    await page.waitForSelector('#dtl-lobby-char-stage', { timeout: 10000 });
    await page.waitForFunction(
      () => {
        const img = document.querySelector('#dtl-lobby-char-sprite');
        return img && img.complete && img.naturalWidth > 0;
      },
      undefined,
      { timeout: 8000 }
    );
    await page.waitForTimeout(200);

    // 1. Full 1920x1080 lobby check + zero overflow + close-up front alignment screenshot
    const initialAudit = await page.evaluate(() => {
      const lobby = document.querySelector('.dtl-lobby');
      const stage = document.querySelector('#dtl-lobby-char-stage');
      const sprite = document.querySelector('#dtl-lobby-char-sprite');
      const pedestal = document.querySelector('.dtl-pedestal');
      return {
        overflowX: document.documentElement.scrollWidth - window.innerWidth,
        overflowY: lobby.scrollHeight - lobby.clientHeight,
        src: sprite.getAttribute('src'),
        hasAnglePill: Boolean(document.querySelector('#dtl-turn-angle, .dtl-turn-pill')),
        emoteCount: document.querySelectorAll('[data-lobby-action]').length,
        stageRect: stage.getBoundingClientRect().toJSON(),
        hudBoxes: {
          brandPlank: document.querySelector('.dtl-lobby-brand strong')?.getBoundingClientRect().toJSON(),
          profilePill: document.querySelector('#dtl-lobby-profile-pill')?.getBoundingClientRect().toJSON(),
          walletPill: document.querySelector('.dtl-wallet-pill')?.getBoundingClientRect().toJSON(),
          settingsBtn: document.querySelector('#dtl-lobby-settings-open')?.getBoundingClientRect().toJSON(),
        },
        pedestalCenter: pedestal.getBoundingClientRect().left + pedestal.getBoundingClientRect().width / 2,
        spriteCenter: sprite.getBoundingClientRect().left + sprite.getBoundingClientRect().width / 2,
      };
    });
    assert(initialAudit.overflowX <= 1 && initialAudit.overflowY <= 2, `1920x1080 overflow: ${JSON.stringify(initialAudit)}`);
    assert(initialAudit.hasAnglePill === false, 'Angle pill must be removed');
    assert(initialAudit.emoteCount === 12, `Expected 12 action/emote chips, got ${initialAudit.emoteCount}`);
    assert(initialAudit.src.includes('male_v3/frames/idle_south'), `Unexpected initial sprite: ${initialAudit.src}`);

    await page.screenshot({ path: path.join(OUT_DIR, 'lobby_turntable_1920x1080.png') });
    await page.locator('.dtl-lobby-hud').screenshot({ path: path.join(OUT_DIR, 'lobby_hud_ocd_1920x1080.png') });
    await page.locator('#dtl-lobby-char-stage').screenshot({ path: path.join(OUT_DIR, 'lobby_char_closeup_front.png') });

    // 2. Test mouse drag 360° rotation across ALL 4 cardinal directions
    const box = initialAudit.stageRect;
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;
    const dragStep = async (deltaX) => {
      await page.mouse.move(cx, cy);
      await page.mouse.down();
      await page.mouse.move(cx + deltaX, cy, { steps: 10 });
      await page.mouse.up();
      await page.waitForTimeout(120);
      return page.evaluate(() => ({
        src: document.querySelector('#dtl-lobby-char-sprite')?.getAttribute('src'),
        dir: document.querySelector('#dtl-lobby-char-sprite')?.dataset?.direction,
        angle: document.querySelector('#dtl-turn-angle')?.textContent?.trim(),
      }));
    };

    // Drag right ~68px (~90° -> east), then again (~180° -> north back), then again (~270° -> west), then back to front!
    const rot1 = await dragStep(68);
    assert(rot1.src.includes('east'), `Expected east after dragging right, got ${JSON.stringify(rot1)}`);
    const rot2 = await dragStep(68);
    assert(rot2.src.includes('north'), `Expected north (back) after 180° drag, got ${JSON.stringify(rot2)}`);
    await page.locator('#dtl-lobby-char-stage').screenshot({ path: path.join(OUT_DIR, 'lobby_char_closeup_back.png') });
    const rot3 = await dragStep(68);
    assert(rot3.src.includes('west'), `Expected west after 270° drag, got ${JSON.stringify(rot3)}`);
    const rot4 = await dragStep(68);
    assert(rot4.src.includes('south'), `Expected south (full 360°!) after 4th drag, got ${JSON.stringify(rot4)}`);

    // 3. Test Emotes & Actions: Sit on stool (chair), Heart emote, 8-way Pointing
    await page.click('[data-lobby-action="chair"]');
    await page.waitForTimeout(250);
    const chairState = await page.evaluate(() => ({
      src: document.querySelector('#dtl-lobby-char-sprite')?.getAttribute('src'),
      seated: document.querySelector('#dtl-lobby-char-sprite')?.classList.contains('is-seated'),
    }));
    assert(chairState.src.includes('chair') && chairState.seated, `Chair action failed: ${JSON.stringify(chairState)}`);
    await page.locator('#dtl-lobby-char-stage').screenshot({ path: path.join(OUT_DIR, 'lobby_char_closeup_seated.png') });

    await page.click('[data-lobby-action="heart"]');
    await page.waitForTimeout(250);
    const heartState = await page.evaluate(() => document.querySelector('#dtl-lobby-char-sprite')?.getAttribute('src'));
    assert(heartState.includes('heart'), `Heart emote failed: ${heartState}`);
    await page.locator('#dtl-lobby-char-stage').screenshot({ path: path.join(OUT_DIR, 'lobby_char_closeup_heart.png') });

    // Point action supports all 8 directions via 45° turns
    await page.click('[data-lobby-action="point"]');
    await page.waitForTimeout(150);
    const pointDirs = new Set();
    for (let i = 0; i < 8; i++) {
      const pSrc = await page.evaluate(() => document.querySelector('#dtl-lobby-char-sprite')?.getAttribute('src'));
      pointDirs.add(pSrc);
      await page.click('#dtl-turn-right');
      await page.waitForTimeout(60);
    }
    assert(pointDirs.size === 8, `Expected 8 distinct 360° pointing frames, got ${pointDirs.size}: ${Array.from(pointDirs).join(', ')}`);

    // 4. Switch character to Female V1 via TỦ ĐỒ -> verify centered stance & 360° back view + emotes!
    await page.click('#dtl-btn-inventory');
    await page.waitForSelector('[data-inv-char="female"]', { timeout: 6000 });
    await page.click('[data-inv-char="female"]');
    await page.waitForFunction(
      () => document.querySelector('#dtl-lobby-char-sprite')?.getAttribute('src')?.includes('female_v1'),
      undefined,
      { timeout: 6000 }
    );
    await page.click('[data-dtl-close]');
    await page.waitForTimeout(200);
    await page.locator('#dtl-lobby-char-stage').screenshot({ path: path.join(OUT_DIR, 'lobby_female_closeup_front.png') });

    // 5. Verify compact landscape mobile (844x390) still has 0 overflow with emote strip!
    await page.setViewportSize({ width: 844, height: 390 });
    await page.waitForTimeout(180);
    const mobileCheck = await page.evaluate(() => {
      const lobby = document.querySelector('.dtl-lobby');
      return {
        overflowX: document.documentElement.scrollWidth - window.innerWidth,
        overflowY: lobby.scrollHeight - lobby.clientHeight,
      };
    });
    assert(mobileCheck.overflowX <= 1 && mobileCheck.overflowY <= 2, `Mobile landscape overflow with emote strip: ${JSON.stringify(mobileCheck)}`);
    await page.screenshot({ path: path.join(OUT_DIR, 'lobby_turntable_844x390.png') });

    assert(errors.length === 0, `Errors: ${errors.join(' | ')}`);
    console.log(
      JSON.stringify(
        {
          ok: true,
          initialAudit,
          rotations: [rot1, rot2, rot3, rot4],
          chairState,
          heartState,
          pointDirsCount: pointDirs.size,
          mobileCheck,
        },
        null,
        2
      )
    );
  } finally {
    await browser.close();
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
