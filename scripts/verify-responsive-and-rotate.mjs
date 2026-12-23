import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';

const BASE_URL = process.env.DTL_URL || 'http://127.0.0.1:5189';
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

    // 1. Register account -> land on Main Lobby
    const email = `lobby_scale_${Date.now()}@dtl.test`;
    await page.waitForSelector('#dtl-btn-register', { timeout: 10000 });
    await page.click('#dtl-btn-register');
    await page.waitForSelector('#dtl-display-name', { timeout: 10000 });
    await page.fill('#dtl-display-name', 'Toàn');
    await page.fill('#dtl-email', email);
    await page.fill('#dtl-password', 'DtlPass123!');
    await page.fill('#dtl-confirm-password', 'DtlPass123!');
    await page.click('#dtl-auth-submit');
    await page.waitForSelector('#dtl-btn-quick-play', { timeout: 10000 });

    const measureLobby = () =>
      page.evaluate(() => {
        const lobby = document.querySelector('.dtl-lobby');
        const quick = document.querySelector('#dtl-btn-quick-play');
        const charStage = document.querySelector('.dtl-character-stage');
        const gear = document.querySelector('#dtl-btn-inventory');
        const shop = document.querySelector('#dtl-btn-shop');
        const rotate = document.querySelector('#dtl-rotate-overlay');
        return {
          vp: { w: window.innerWidth, h: window.innerHeight },
          overflowX: document.documentElement.scrollWidth - window.innerWidth,
          overflowY: lobby.scrollHeight - lobby.clientHeight,
          quickRect: quick.getBoundingClientRect().toJSON(),
          charRect: charStage.getBoundingClientRect().toJSON(),
          gearRect: gear.getBoundingClientRect().toJSON(),
          shopRect: shop.getBoundingClientRect().toJSON(),
          rotateDisplay: getComputedStyle(rotate).display,
          rotateHidden: rotate.getAttribute('aria-hidden'),
        };
      });

    // 2. Verify Lobby at 1920x1080, 2560x1440, 1280x720, and 844x390 (mobile landscape)
    const viewports = [
      { name: '1920x1080', w: 1920, h: 1080, minQuickW: 620, minCharH: 460 },
      { name: '2560x1440', w: 2560, h: 1440, minQuickW: 850, minCharH: 600 },
      { name: '1280x720', w: 1280, h: 720, minQuickW: 420, minCharH: 300 },
      { name: '844x390_mobile_landscape', w: 844, h: 390, minQuickW: 220, minCharH: 165 },
    ];

    const report = {};

    for (const v of viewports) {
      await page.setViewportSize({ width: v.w, height: v.h });
      await page.waitForTimeout(180);
      const m = await measureLobby();
      report[v.name] = m;

      assert(m.rotateDisplay === 'none' && m.rotateHidden === 'true', `${v.name}: rotate overlay should be hidden`);
      assert(m.overflowX <= 1, `${v.name}: horizontal overflow ${m.overflowX}`);
      assert(m.overflowY <= 2, `${v.name}: vertical overflow ${m.overflowY}`);
      assert(m.quickRect.width >= v.minQuickW, `${v.name}: CHƠI NHANH too narrow (${m.quickRect.width} < ${v.minQuickW})`);
      assert(m.charRect.height >= v.minCharH, `${v.name}: Character stage too small (${m.charRect.height} < ${v.minCharH})`);
      assert(m.shopRect.bottom <= v.h + 2, `${v.name}: bottom bar clipped (${m.shopRect.bottom} > ${v.h})`);

      await page.screenshot({ path: path.join(OUT_DIR, `lobby_scaled_${v.name}.png`) });
    }

    // 3. Verify Mobile Portrait (390x844) BLOCKS portrait play and demands landscape rotation!
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(200);
    const portraitCheck = await page.evaluate(() => {
      const rotate = document.querySelector('#dtl-rotate-overlay');
      const title = document.querySelector('#dtl-rotate-title')?.textContent?.trim();
      const desc = document.querySelector('#dtl-rotate-desc')?.textContent?.trim();
      return {
        display: getComputedStyle(rotate).display,
        ariaHidden: rotate.getAttribute('aria-hidden'),
        title,
        desc,
        hasBlockedClass: document.documentElement.classList.contains('dtl-portrait-blocked'),
      };
    });
    report.portrait_390x844 = portraitCheck;

    assert(portraitCheck.display === 'flex', `Portrait 390x844 must show rotate overlay, got ${portraitCheck.display}`);
    assert(portraitCheck.ariaHidden === 'false', 'Portrait rotate overlay aria-hidden must be false');
    assert(portraitCheck.hasBlockedClass === true, 'dtl-portrait-blocked class missing in portrait');
    assert(portraitCheck.title?.includes('xoay ngang'), `Unexpected rotate title: ${portraitCheck.title}`);
    assert(portraitCheck.desc?.includes('không được hỗ trợ'), `Unexpected rotate desc: ${portraitCheck.desc}`);

    await page.screenshot({ path: path.join(OUT_DIR, 'mobile_portrait_rotate_390x844.png') });

    // 4. Rotate back to Mobile Landscape (844x390) -> overlay immediately disappears, enter live 12p game & test Role Intro V1 in landscape!
    await page.setViewportSize({ width: 844, height: 390 });
    await page.waitForTimeout(180);
    const backToLandscape = await page.evaluate(() => ({
      display: getComputedStyle(document.querySelector('#dtl-rotate-overlay')).display,
      blocked: document.documentElement.classList.contains('dtl-portrait-blocked'),
    }));
    assert(backToLandscape.display === 'none' && !backToLandscape.blocked, 'Rotate overlay did not hide on landscape return');

    await page.click('#dtl-btn-quick-play');
    await page.waitForFunction(
      () => Boolean(window.__BOT_MATCH__ && document.querySelector('#dtl-role-intro-dialog')),
      undefined,
      { timeout: 20000 }
    );
    await page.evaluate(() => window.__BOT_MATCH__.start(12, 'seer'));
    await page.waitForFunction(
      () => document.querySelector('#dtl-role-intro-dialog')?.hasAttribute('open') === true,
      undefined,
      { timeout: 6000 }
    );
    await page.waitForTimeout(360);
    const landscapeIntro = await page.evaluate(() => {
      const dialog = document.querySelector('#dtl-role-intro-dialog');
      const card = document.querySelector('#dtl-ri-role-card');
      const rect = card.getBoundingClientRect();
      return {
        overflowX: dialog.scrollWidth - dialog.clientWidth,
        cardRatio: rect.width / rect.height,
        visible: getComputedStyle(dialog).visibility,
      };
    });
    assert(landscapeIntro.overflowX <= 2, `Mobile landscape Role Intro overflowX: ${landscapeIntro.overflowX}`);
    assert(Math.abs(landscapeIntro.cardRatio - 2 / 3) < 0.03, `Mobile landscape card ratio distorted: ${landscapeIntro.cardRatio}`);
    await page.screenshot({ path: path.join(OUT_DIR, 'role_intro_mobile_landscape_844x390.png') });

    // Rotate to portrait while Role Intro <dialog> is open -> rotate overlay MUST take over cleanly with dialog hidden!
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(180);
    const portraitOverDialog = await page.evaluate(() => ({
      rotateDisplay: getComputedStyle(document.querySelector('#dtl-rotate-overlay')).display,
      dialogVisibility: getComputedStyle(document.querySelector('#dtl-role-intro-dialog')).visibility,
    }));
    assert(portraitOverDialog.rotateDisplay === 'flex', 'Rotate overlay did not appear over game');
    assert(portraitOverDialog.dialogVisibility === 'hidden', 'Top-layer dialog was not hidden during portrait lock');

    assert(errors.length === 0, `Errors encountered: ${errors.join(' | ')}`);
    console.log(JSON.stringify({ ok: true, report, landscapeIntro, portraitOverDialog }, null, 2));
  } finally {
    await browser.close();
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
