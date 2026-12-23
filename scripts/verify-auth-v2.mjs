import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';

const BASE_URL = process.env.DTL_URL || 'http://127.0.0.1:5196';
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

const VIEWPORTS = [
  { name: '1920x1080', width: 1920, height: 1080, expectDesktop2Col: true, mustFitVertical: true },
  { name: '1366x768', width: 1366, height: 768, expectDesktop2Col: true, mustFitVertical: true },
  { name: '1280x720', width: 1280, height: 720, expectDesktop2Col: true, mustFitVertical: true },
  { name: '2560x1440', width: 2560, height: 1440, expectDesktop2Col: true, mustFitVertical: true },
  { name: '3440x1440', width: 3440, height: 1440, expectDesktop2Col: true, mustFitVertical: true },
  { name: '1024x768', width: 1024, height: 768, expectDesktop2Col: true, mustFitVertical: false },
  { name: '768x1024', width: 768, height: 1024, expectDesktop2Col: false, mustFitVertical: true },
  { name: '390x844', width: 390, height: 844, expectDesktop2Col: false, mustFitVertical: true },
  { name: '320x568', width: 320, height: 568, expectDesktop2Col: false, mustFitVertical: false },
  { name: '844x390_landscape', width: 844, height: 390, expectDesktop2Col: false, mustFitVertical: false },
  { name: '960x540_zoom200', width: 960, height: 540, expectDesktop2Col: false, mustFitVertical: false },
];

async function measureLayout(page) {
  return page.evaluate(() => {
    const panel = document.querySelector('#dtl-auth-panel');
    const submit = document.querySelector('#dtl-auth-submit');
    const back = document.querySelector('#dtl-auth-back');
    const email = document.querySelector('#dtl-email');
    const rotateOverlay = document.querySelector('#dtl-rotate-overlay');
    const rPanel = panel?.getBoundingClientRect();
    const rSubmit = submit?.getBoundingClientRect();
    const rBack = back?.getBoundingClientRect();
    const emailStyle = email ? getComputedStyle(email) : null;
    const rotateStyle = rotateOverlay ? getComputedStyle(rotateOverlay) : null;
    return {
      vw: window.innerWidth,
      vh: window.innerHeight,
      scrollW: document.documentElement.scrollWidth,
      rootScrollW: document.querySelector('#dtl-title-root')?.scrollWidth ?? 0,
      panel: rPanel
        ? {
            left: Math.round(rPanel.left),
            top: Math.round(rPanel.top),
            right: Math.round(rPanel.right),
            bottom: Math.round(rPanel.bottom),
            width: Math.round(rPanel.width),
            height: Math.round(rPanel.height),
          }
        : null,
      submitHeight: rSubmit ? Math.round(rSubmit.height) : 0,
      backHeight: rBack ? Math.round(rBack.height) : 0,
      emailFontSize: emailStyle ? parseFloat(emailStyle.fontSize) : 0,
      rotateVisible: rotateStyle ? rotateStyle.display !== 'none' : false,
    };
  });
}

async function run() {
  await waitForServer(BASE_URL);

  const browser = await chromium.launch({
    headless: true,
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  });

  const errors = [];
  const report = [];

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

    // 1. Verify Title Screen: `6–12 người chơi · Yêu cầu đăng nhập tài khoản` MUST be gone!
    await page.goto(BASE_URL, { waitUntil: 'networkidle' });
    await page.waitForSelector('#dtl-btn-login', { timeout: 10000 });
    const titleText = await page.textContent('#dtl-title-root');
    assert(!titleText.includes('6–12 người chơi'), 'Title note still visible!');
    assert(!titleText.includes('Yêu cầu đăng nhập tài khoản'), 'Title subtitle note still visible!');
    await page.screenshot({ path: path.join(OUT_DIR, 'auth_v2_title_clean_1920x1080.png') });

    // 2. Navigate to Login via real Title button
    await page.click('#dtl-btn-login');
    await page.waitForSelector('#dtl-auth-panel[data-mode="login"]', { timeout: 10000 });

    // Capture & audit EVERY required viewport for BOTH Login & Register!
    const shotsToKeep = new Set([
      '1920x1080',
      '1366x768',
      '1280x720',
      '2560x1440',
      '3440x1440',
      '1024x768',
      '768x1024',
      '390x844',
      '320x568',
      '844x390_landscape',
    ]);

    for (const vp of VIEWPORTS) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.waitForTimeout(120);

      // Login mode
      if ((await page.getAttribute('#dtl-auth-panel', 'data-mode')) !== 'login') {
        await page.click('#dtl-tab-login');
        await page.waitForTimeout(80);
      }
      const loginM = await measureLayout(page);
      assert(loginM.rotateVisible === false, `${vp.name} login blocked by rotate overlay!`);
      assert(loginM.scrollW <= vp.width + 1, `${vp.name} login horizontal overflow: ${loginM.scrollW} > ${vp.width}`);
      assert(loginM.rootScrollW <= vp.width + 1, `${vp.name} login root overflow: ${loginM.rootScrollW} > ${vp.width}`);
      assert(loginM.panel.left >= 0 && loginM.panel.right <= vp.width + 1, `${vp.name} login panel clipped horizontally: ${JSON.stringify(loginM.panel)}`);
      assert(loginM.emailFontSize >= 15.5, `${vp.name} email font too small: ${loginM.emailFontSize}`);
      assert(loginM.backHeight >= 36 && loginM.submitHeight >= 48, `${vp.name} tap targets too small: ${JSON.stringify(loginM)}`);
      if (vp.expectDesktop2Col) {
        assert(loginM.panel.right <= Math.round(vp.width * 0.56), `${vp.name} login panel intrudes on characters: right=${loginM.panel.right}`);
      }
      if (vp.mustFitVertical) {
        assert(loginM.panel.bottom <= vp.height + 2, `${vp.name} login overflows height: bottom=${loginM.panel.bottom} > ${vp.height}`);
      }
      if (shotsToKeep.has(vp.name)) {
        await page.screenshot({ path: path.join(OUT_DIR, `auth_v2_login_${vp.name}.png`) });
      }

      // Register mode (in-place tab switch, ZERO background reload)
      await page.click('#dtl-tab-register');
      await page.waitForTimeout(80);
      const regM = await measureLayout(page);
      assert(regM.rotateVisible === false, `${vp.name} register blocked by rotate overlay!`);
      assert(regM.scrollW <= vp.width + 1, `${vp.name} register horizontal overflow: ${regM.scrollW} > ${vp.width}`);
      assert(regM.panel.width === loginM.panel.width, `${vp.name} login/register width mismatch: ${loginM.panel.width} vs ${regM.panel.width}`);
      assert(regM.panel.left === loginM.panel.left, `${vp.name} login/register X-axis shift: ${loginM.panel.left} vs ${regM.panel.left}`);
      if (vp.mustFitVertical) {
        assert(regM.panel.bottom <= vp.height + 2, `${vp.name} register overflows height: bottom=${regM.panel.bottom} > ${vp.height}`);
      }
      if (shotsToKeep.has(vp.name)) {
        await page.screenshot({ path: path.join(OUT_DIR, `auth_v2_register_${vp.name}.png`) });
      }

      report.push({ viewport: vp.name, login: loginM.panel, register: regM.panel });
    }

    // 3. Interactive Functional & Security Audit at 1920x1080
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.waitForTimeout(100);

    // Mark the scene-art DOM node to prove switching tabs does NOT remount/reload background art!
    await page.evaluate(() => {
      document.querySelector('.dtl-auth-scene-art').dataset.persistTag = 'alive-1';
    });
    await page.fill('#dtl-email', 'keep_me@dtl.test');
    await page.fill('#dtl-password', 'TempSecret123');
    await page.fill('#dtl-confirm-password', 'TempSecret123');

    // Verify independent eye toggles on BOTH password and confirm password
    await page.click('#dtl-toggle-pw');
    await page.click('#dtl-toggle-confirm-pw');
    assert((await page.getAttribute('#dtl-password', 'type')) === 'text', 'Password eye toggle failed');
    assert((await page.getAttribute('#dtl-confirm-password', 'type')) === 'text', 'Confirm password eye toggle failed');

    // Switch back to Login -> email preserved, passwords cleared, eyes reset, scene-art preserved!
    await page.click('#dtl-tab-login');
    await page.waitForTimeout(80);
    const tabState = await page.evaluate(() => ({
      scenePersist: document.querySelector('.dtl-auth-scene-art')?.dataset.persistTag,
      email: document.querySelector('#dtl-email').value,
      pw: document.querySelector('#dtl-password').value,
      pwType: document.querySelector('#dtl-password').type,
      pwAuto: document.querySelector('#dtl-password').autocomplete,
      path: window.location.pathname,
    }));
    assert(tabState.scenePersist === 'alive-1', 'Background art reloaded on tab switch!');
    assert(tabState.email === 'keep_me@dtl.test', `Email not preserved: ${tabState.email}`);
    assert(tabState.pw === '', 'Password not cleared on tab switch!');
    assert(tabState.pwType === 'password', 'Password eye not reset on tab switch!');
    assert(tabState.pwAuto === 'current-password', `Wrong login autocomplete: ${tabState.pwAuto}`);
    assert(tabState.path === '/login', `Wrong pathname: ${tabState.path}`);

    // Validation error + focus management
    await page.fill('#dtl-email', 'bad-email');
    await page.click('#dtl-auth-submit');
    const invalidState = await page.evaluate(() => ({
      errHidden: document.querySelector('#dtl-auth-error').hidden,
      errText: document.querySelector('#dtl-auth-error').textContent,
      invalidAttr: document.querySelector('#dtl-email').getAttribute('aria-invalid'),
      activeId: document.activeElement?.id,
    }));
    assert(!invalidState.errHidden && invalidState.errText.length > 0, 'Validation error not shown');
    assert(invalidState.invalidAttr === 'true', 'aria-invalid not set on email');
    assert(invalidState.activeId === 'dtl-email', `Focus not moved to invalid field: ${invalidState.activeId}`);

    // Back button returns to Title (/)
    await page.click('#dtl-auth-back');
    await page.waitForSelector('#dtl-btn-register', { timeout: 5000 });
    assert((await page.evaluate(() => window.location.pathname)) === '/', 'Back button did not return to /');

    // Real end-to-end Register -> Lobby -> Logout -> Wrong Login (401) -> Real Login -> Lobby
    const testEmail = `auth_v2_${Date.now()}@dtl.test`;
    await page.click('#dtl-btn-register');
    await page.waitForSelector('#dtl-auth-panel[data-mode="register"]', { timeout: 5000 });
    await page.fill('#dtl-display-name', 'Minh Toàn');
    await page.fill('#dtl-email', testEmail);
    await page.fill('#dtl-password', 'DtlStrongPass123!');
    await page.fill('#dtl-confirm-password', 'DtlStrongPass123!');
    await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/auth/register') && r.status() === 201),
      page.click('#dtl-auth-submit'),
    ]);
    await page.waitForSelector('#dtl-btn-quick-play', { timeout: 10000 });

    // Logout via Settings -> back to Title -> test wrong password (401) -> test valid login (200)
    await page.click('#dtl-lobby-settings-open');
    await page.waitForSelector('#dtl-set-logout', { timeout: 5000 });
    await page.click('#dtl-set-logout');
    await page.waitForSelector('#dtl-btn-login', { timeout: 5000 });

    await page.click('#dtl-btn-login');
    await page.waitForSelector('#dtl-auth-panel[data-mode="login"]', { timeout: 5000 });
    await page.fill('#dtl-email', testEmail);
    await page.fill('#dtl-password', 'WrongPass999!');
    await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/auth/login') && r.status() === 401),
      page.click('#dtl-auth-submit'),
    ]);
    await page.waitForFunction(() => document.querySelector('#dtl-auth-error')?.hidden === false, undefined, { timeout: 5000 });

    await page.fill('#dtl-password', 'DtlStrongPass123!');
    await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/auth/login') && r.status() === 200),
      page.click('#dtl-auth-submit'),
    ]);
    await page.waitForSelector('#dtl-btn-quick-play', { timeout: 10000 });

    assert(errors.length === 0, `Browser errors: ${errors.join(' | ')}`);
    console.log(JSON.stringify({ ok: true, report, tabState }, null, 2));
  } finally {
    await browser.close();
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
