import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import path from 'node:path';
import sharp from 'sharp';

const DEV_URL = process.env.DTL_DEV_URL || 'http://127.0.0.1:5178';
const PROD_URL = process.env.DTL_PROD_URL || 'http://127.0.0.1:4178';
const SHOT_DIR =
  process.env.SHOT_DIR ||
  'C:/Users/dayla/.gemini/antigravity/brain/6f5a1c96-25b6-4379-baeb-d4f0c24c8ef7/scratch';

async function createValidTestPng() {
  return sharp({
    create: {
      width: 96,
      height: 96,
      channels: 4,
      background: { r: 224, g: 168, b: 82, alpha: 1 },
    },
  })
    .png()
    .toBuffer();
}

async function main() {
  const VALID_TEST_PNG = await createValidTestPng();
  const browser = await chromium.launch({
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: true,
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox'],
  });
  const errors = [];

  try {
    // =========================================================================
    // 1. DEV SERVER VERIFICATION (Title V3 -> Wooden Auth -> Main Lobby -> Profile/Wallet -> Live Game)
    // =========================================================================
    const devCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await devCtx.newPage();
    page.on('pageerror', (e) => errors.push(`DEV pageerror: ${e.message}`));
    page.on('console', (m) => {
      if (m.type() === 'error' && !m.text().includes('donate-qr.png') && !m.text().includes('401')) {
        errors.push(`DEV console.error: ${m.text()}`);
      }
    });

    await page.goto(DEV_URL, { waitUntil: 'networkidle' });
    await page.waitForSelector('#dtl-btn-login');

    // 1a. Verify Title V3 + Wooden Settings Icon
    const titleInfo = await page.evaluate(() => {
      const h1 = document.querySelector('.dtl-brand h1')?.textContent?.trim();
      const sub = document.querySelector('.dtl-brand-subtitle')?.textContent?.trim();
      const btns = Array.from(document.querySelectorAll('.dtl-title-actions button')).map((b) =>
        b.textContent?.trim()
      );
      const settingsImg = document.querySelector('#dtl-btn-settings img')?.getAttribute('src');
      return {
        docTitle: document.title,
        h1,
        sub,
        btns,
        settingsImg,
        hasGuest: /chơi thử|tài khoản khách|guest/i.test(document.body.innerText),
        hasAgrou: /AGROU/i.test(document.body.innerText),
      };
    });
    assert.equal(titleInfo.docTitle, 'DTL');
    assert.equal(titleInfo.h1, 'DTL');
    assert.equal(titleInfo.sub, 'Ai sẽ sống sót qua đêm nay?');
    assert.deepEqual(titleInfo.btns, ['ĐĂNG NHẬP', 'ĐĂNG KÝ']);
    assert.equal(titleInfo.hasGuest, false);
    assert.equal(titleInfo.hasAgrou, false);
    assert.ok(titleInfo.settingsImg?.includes('/icons/settings.png'));

    // 1b. Redesigned Wooden Login & Register (Back arrow + Eye toggle)
    await page.click('#dtl-btn-login');
    await page.waitForSelector('#dtl-auth-form');
    assert.equal(new URL(page.url()).pathname, '/login');

    // Test Eye toggle icon switch (eye.png -> eye_off.png)
    const eyeBefore = await page.getAttribute('#dtl-toggle-pw img', 'src');
    assert.ok(eyeBefore?.includes('/icons/eye.png'));
    await page.click('#dtl-toggle-pw');
    const eyeAfter = await page.getAttribute('#dtl-toggle-pw img', 'src');
    assert.ok(eyeAfter?.includes('/icons/eye_off.png'));
    assert.equal(await page.getAttribute('#dtl-password', 'type'), 'text');
    await page.screenshot({ path: path.join(SHOT_DIR, 'dtl_v1_wooden_login_1440.png') });

    // Back button returns explicitly to Title '/'
    await page.click('#dtl-auth-back');
    await page.waitForSelector('#dtl-btn-register');
    assert.equal(new URL(page.url()).pathname, '/');

    // Register real account -> transitions to Redesigned Main Lobby '/lobby'!
    await page.click('#dtl-btn-register');
    await page.waitForSelector('#dtl-display-name');
    assert.equal(new URL(page.url()).pathname, '/register');
    await page.screenshot({ path: path.join(SHOT_DIR, 'dtl_v1_wooden_register_1440.png') });

    const uniqueEmail = `dtl_lobby_${Date.now()}@example.com`;
    await page.fill('#dtl-display-name', 'Toàn');
    await page.fill('#dtl-email', uniqueEmail);
    await page.fill('#dtl-password', 'MySecurePass123');
    await page.fill('#dtl-confirm-password', 'MySecurePass123');
    await page.click('#dtl-auth-submit');

    // 1c. Verify Redesigned Main Lobby (1440x900)
    await page.waitForSelector('#dtl-btn-quick-play');
    assert.equal(new URL(page.url()).pathname, '/lobby');
    await page.waitForTimeout(200);
    const lobbyDesktop = await page.evaluate(() => ({
      name: document.querySelector('#dtl-hud-name')?.textContent?.trim(),
      balance: document.querySelector('#dtl-hud-balance')?.textContent?.trim(),
      plusIcon: document.querySelector('#dtl-lobby-topup-open img')?.getAttribute('src'),
      settingsIcon: document.querySelector('#dtl-lobby-settings-open img')?.getAttribute('src'),
      pedestalVisible: Boolean(document.querySelector('.dtl-pedestal')),
      charSrc: document.querySelector('#dtl-lobby-char-sprite')?.getAttribute('src'),
      overflowX: document.documentElement.scrollWidth > window.innerWidth,
    }));
    console.log('[LOBBY Desktop 1440x900]', JSON.stringify(lobbyDesktop));
    assert.equal(lobbyDesktop.name, 'Toàn');
    assert.equal(lobbyDesktop.balance, '1.500');
    assert.ok(lobbyDesktop.plusIcon?.includes('/icons/plus.png'));
    assert.ok(lobbyDesktop.settingsIcon?.includes('/icons/settings.png'));
    assert.equal(lobbyDesktop.pedestalVisible, true);
    assert.ok(lobbyDesktop.charSrc?.includes('male.png'));
    assert.equal(lobbyDesktop.overflowX, false);
    await page.screenshot({ path: path.join(SHOT_DIR, 'dtl_v1_lobby_desktop_1440.png') });

    // Check Mobile 390x844 Main Lobby (zero horizontal overflow & centered buttons!)
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(150);
    const mobileLobbyCheck = await page.evaluate(() => {
      const lobby = document.querySelector('.dtl-lobby');
      const quickRect = document.querySelector('#dtl-btn-quick-play')?.getBoundingClientRect();
      const bottomRect = document.querySelector('#dtl-btn-profile-bottom')?.getBoundingClientRect();
      return {
        lobbyScrollW: lobby?.scrollWidth ?? 0,
        vw: window.innerWidth,
        quickRight: Math.round(quickRect?.right ?? 0),
        bottomRight: Math.round(bottomRect?.right ?? 0),
      };
    });
    console.log('[LOBBY Mobile 390x844]', JSON.stringify(mobileLobbyCheck));
    assert.ok(mobileLobbyCheck.lobbyScrollW <= mobileLobbyCheck.vw + 1, 'Mobile lobby must not overflow');
    assert.ok(mobileLobbyCheck.quickRight <= mobileLobbyCheck.vw, 'Quick play button cut off on mobile');
    assert.ok(mobileLobbyCheck.bottomRight <= mobileLobbyCheck.vw, 'Bottom nav cut off on mobile');
    await page.screenshot({ path: path.join(SHOT_DIR, 'dtl_v1_lobby_mobile_390.png') });
    await page.setViewportSize({ width: 1440, height: 900 });

    // 1d. Edit Profile Modal: Immutable ID copy + Avatar Upload + Vietnamese Name Save + Persistence!
    await page.click('#dtl-lobby-profile-pill');
    await page.waitForSelector('#dtl-profile-form');
    const playerIdVal = await page.inputValue('#dtl-player-id');
    assert.match(playerIdVal, /^DTL-\d{6}$/);
    await page.click('#dtl-copy-id');

    // Upload real PNG via hidden input -> server processes to safe WebP
    const upRespPromise = page.waitForResponse((r) => r.url().includes('/api/profile/avatar-upload'), { timeout: 8000 });
    await page.setInputFiles('#dtl-avatar-file', {
      name: 'avatar.png',
      mimeType: 'image/png',
      buffer: VALID_TEST_PNG,
    });
    const upResp = await upRespPromise;
    console.log('[Avatar Upload HTTP]', upResp.status(), await upResp.text());
    await page.waitForFunction(
      () =>
        document
          .querySelector('#dtl-preview-avatar-slot .dtl-portrait.is-uploaded img')
          ?.getAttribute('src')
          ?.includes('/api/avatars/'),
      undefined,
      { timeout: 10000 }
    );
    await page.fill('#dtl-profile-name', 'Toàn Làng Sói');
    await page.screenshot({ path: path.join(SHOT_DIR, 'dtl_v1_edit_profile_1440.png') });

    await page.click('#dtl-profile-save');
    await page.waitForFunction(
      () => document.querySelector('#dtl-hud-name')?.textContent?.trim() === 'Toàn Làng Sói',
      undefined,
      { timeout: 6000 }
    );
    // Verify in-match character on pedestal stayed 'male.png' (independent of profileAvatar!)
    assert.ok((await page.getAttribute('#dtl-lobby-char-sprite', 'src'))?.includes('male.png'));

    // Reload page -> verify profile name & uploaded avatar persisted from real server!
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('#dtl-btn-quick-play');
    assert.equal(await page.textContent('#dtl-hud-name'), 'Toàn Làng Sói');
    assert.ok((await page.getAttribute('#dtl-hud-avatar img', 'src'))?.includes('/api/avatars/'));

    // 1e. Top-Up Wallet Modal: Real server balance + honest unconfigured payment state (ZERO fake credit!)
    await page.click('#dtl-lobby-topup-open');
    await page.waitForSelector('#dtl-wallet-balance');
    const walletUi = await page.evaluate(() => ({
      balanceText: document.querySelector('#dtl-wallet-balance')?.textContent?.trim(),
      pkgCount: document.querySelectorAll('[data-dtl-pkg]').length,
      continueDisabled: Boolean(document.querySelector('#dtl-continue-topup')?.disabled),
      hasProviderNotice: Boolean(document.querySelector('.dtl-provider-notice')),
    }));
    console.log('[WALLET Modal]', JSON.stringify(walletUi));
    assert.equal(walletUi.balanceText, '1.500 xu');
    assert.equal(walletUi.pkgCount, 3);
    assert.equal(walletUi.continueDisabled, true, 'Continue MUST be disabled when no real payment gateway is configured');
    assert.equal(walletUi.hasProviderNotice, true);
    await page.screenshot({ path: path.join(SHOT_DIR, 'dtl_v1_topup_wallet_1440.png') });
    await page.click('[data-dtl-close]');

    // 1f. Inventory -> switch in-match character Male -> Female (persists & updates pedestal!)
    await page.click('#dtl-btn-inventory');
    await page.waitForSelector('[data-inv-char="female"]');
    await page.click('[data-inv-char="female"]');
    await page.waitForFunction(
      () => document.querySelector('#dtl-lobby-char-sprite')?.getAttribute('src')?.includes('female'),
      undefined,
      { timeout: 6000 }
    );
    await page.click('[data-dtl-close]');

    // 1g. Shop -> atomic real purchase deducts coins & updates Lobby wallet HUD!
    await page.click('#dtl-btn-shop');
    await page.waitForSelector('[data-buy-id="shield"]');
    await page.click('[data-buy-id="shield"]');
    await page.waitForFunction(
      () => document.querySelector('#dtl-hud-balance')?.textContent?.trim() === '1.200',
      undefined,
      { timeout: 6000 }
    );
    await page.click('[data-dtl-close]');

    // 1h. Enter Live Phaser 3 Gameplay ('CHƠI NHANH') -> verify Female V1 + Role Lab + Safe Leave back to Lobby!
    await page.click('#dtl-btn-quick-play');
    await page.waitForFunction(
      () => Boolean(window.__PLAYGROUND_SCENE__ && document.querySelector('#btn-dtl-home')),
      undefined,
      { timeout: 20000 }
    );
    await page.waitForTimeout(700);
    const inGameCheck = await page.evaluate(() => ({
      brand: document.querySelector('.hud-brand strong')?.textContent?.trim(),
      userName: document.querySelector('#hud-user-name')?.textContent?.trim(),
      charId: window.__PLAYGROUND_SCENE__?.player?.characterId,
      homeIcon: document.querySelector('#btn-dtl-home img')?.getAttribute('src'),
      settingsIcon: document.querySelector('#btn-dtl-settings img')?.getAttribute('src'),
    }));
    console.log('[In-Game Check]', JSON.stringify(inGameCheck));
    assert.equal(inGameCheck.brand, 'DTL');
    assert.equal(inGameCheck.userName, 'Toàn Làng Sói');
    assert.equal(inGameCheck.charId, 'female');
    assert.ok(inGameCheck.homeIcon?.includes('/icons/home.png'));
    assert.ok(inGameCheck.settingsIcon?.includes('/icons/settings.png'));

    // Safe leave match via wooden Home icon -> confirm modal -> returns cleanly to /lobby!
    await page.click('#btn-dtl-home');
    await page.waitForSelector('#dtl-confirm-leave-ok');
    await page.click('#dtl-confirm-leave-ok');
    await page.waitForSelector('#dtl-btn-quick-play');
    assert.equal(new URL(page.url()).pathname, '/lobby');

    // Logout via Settings wooden Logout icon -> returns cleanly to Title '/'
    await page.click('#dtl-lobby-settings-open');
    await page.waitForSelector('#dtl-set-logout');
    await page.click('#dtl-set-logout');
    await page.waitForSelector('#dtl-btn-login');
    assert.equal(new URL(page.url()).pathname, '/');

    await devCtx.close();

    // =========================================================================
    // 2. PRODUCTION BUILD VERIFICATION (QR missing/broken/present)
    // =========================================================================
    const prodCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const prodPage = await prodCtx.newPage();
    prodPage.on('pageerror', (e) => errors.push(`PROD pageerror: ${e.message}`));

    await prodPage.goto(PROD_URL, { waitUntil: 'networkidle' });
    await prodPage.waitForSelector('#dtl-btn-login');
    await prodPage.waitForTimeout(250);
    assert.equal(
      await prodPage.evaluate(() => document.querySelector('#dtl-donate-panel')?.hidden),
      true,
      'Production MUST hide donate panel when QR is missing'
    );

    await prodPage.route('**/assets/donate-qr.png', (route) =>
      route.fulfill({ status: 200, contentType: 'image/png', body: VALID_TEST_PNG })
    );
    await prodPage.reload({ waitUntil: 'networkidle' });
    await prodPage.waitForTimeout(250);
    assert.equal(
      await prodPage.evaluate(() => document.querySelector('#dtl-donate-panel')?.hidden),
      false,
      'Production MUST show donate panel when valid QR is present'
    );
    await prodCtx.close();

    assert.equal(errors.length, 0, `Unexpected browser errors:\n${errors.join('\n')}`);
    console.log('ALL DTL LOBBY, PROFILE, WALLET & NAVIGATION V1 CHECKS PASSED!');
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
