import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';

const BASE_URL = process.env.DTL_URL || 'http://127.0.0.1:5203';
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
    const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const page = await context.newPage();
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (m) => {
      if (m.type() === 'error' && !m.text().includes('donate-qr.png') && !m.text().includes('401')) {
        errors.push(`console.error: ${m.text()}`);
      }
    });

    await page.goto(`${BASE_URL}/?devPreview=1`, { waitUntil: 'networkidle' });
    await page.waitForSelector('#dtl-btn-settings', { timeout: 10000 });

    // 1. Click settings button -> unlocks AudioContext, plays UI click/open, shows new BGM & SFX sliders!
    await page.click('#dtl-btn-settings');
    await page.waitForSelector('#dtl-set-bgm-vol', { timeout: 5000 });
    await page.click('#dtl-set-test-audio');
    await page.waitForTimeout(180);

    const titleAudio = await page.evaluate(() => window.__DTL_AUDIO__.getTelemetry());
    assert(titleAudio.unlocked === true, `Audio did not unlock on click: ${JSON.stringify(titleAudio)}`);
    assert(titleAudio.contextState === 'running', `AudioContext not running: ${titleAudio.contextState}`);
    assert(titleAudio.musicMood === 'title', `Expected title mood, got ${titleAudio.musicMood}`);
    assert(titleAudio.recentCues.includes('phase:mayor_elected'), `Test audio button failed: ${JSON.stringify(titleAudio.recentCues)}`);
    await page.screenshot({ path: path.join(OUT_DIR, 'audio_1_settings_sliders.png') });

    await page.click('#dtl-set-done');

    // 2. Register -> Lobby -> verify 'tavern' BGM mood!
    const email = `audio_test_${Date.now()}@dtl.test`;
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
    await page.waitForSelector('#dtl-btn-quick-play', { timeout: 15000 });
    const lobbyAudio = await page.evaluate(() => window.__DTL_AUDIO__.getTelemetry());
    assert(lobbyAudio.musicMood === 'tavern', `Expected tavern mood in lobby, got ${lobbyAudio.musicMood}`);

    // 3. Enter Quick Play -> verify match phases, emotes, ambient audio, and Mayor fanfare!
    await page.click('#dtl-btn-quick-play');
    await page.waitForFunction(
      () =>
        Boolean(
          window.__BOT_MATCH__ &&
            window.__PLAYGROUND_SCENE__ &&
            window.__WEREWOLF_ENGINE__ &&
            window.__ROLE_SKILL_MENU__
        ),
      undefined,
      { timeout: 35000 }
    );

    await page.evaluate(() => {
      window.__BOT_MATCH__.start(8, 'villager');
    });
    await page.waitForFunction(
      () => document.querySelector('#dtl-role-intro-dialog')?.hasAttribute('open') === true,
      undefined,
      { timeout: 6000 }
    );
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);

    // Click several emotes -> verify distinct emote SFX cues fire!
    for (const slot of ['1', '2', '3', '4', '5', '8', '0']) {
      await page.click(`.gh-emote[data-slot="${slot}"]`);
      await page.waitForTimeout(110);
    }

    // Drive Night -> Dawn -> Chief Election -> Mayor Elected -> verify BGM moods & cues!
    const phaseReport = await page.evaluate(() => {
      const eng = window.__WEREWOLF_ENGINE__;
      const sc = window.__PLAYGROUND_SCENE__;
      const a = window.__DTL_AUDIO__;

      eng.beginNight();
      window.__ROLE_SKILL_MENU__.refresh();
      const nightProfile = sc.worldEnv.ambientAudio.getActiveProfile();

      eng.beginDayDiscussion();
      eng.beginChiefElection(30, Date.now());
      window.__ROLE_SKILL_MENU__.refresh();
      eng.submitDayVote(sc.player.playerId, sc.player.playerId, undefined, Date.now());
      eng.resolveDayVote(Date.now());
      window.__ROLE_SKILL_MENU__.refresh();
      const dayProfile = sc.worldEnv.ambientAudio.getActiveProfile();

      return {
        nightProfile,
        dayProfile,
        telemetry: a.getTelemetry(),
      };
    });

    assert(phaseReport.nightProfile === 'forest_night', `Expected forest_night ambient, got ${phaseReport.nightProfile}`);
    assert(
      phaseReport.dayProfile === 'forest_dawn' || phaseReport.dayProfile === 'forest_day',
      `Expected forest_dawn/forest_day ambient, got ${phaseReport.dayProfile}`
    );
    assert(phaseReport.telemetry.totalPlayedCount >= 12, `Expected many audio cues played, got ${phaseReport.telemetry.totalPlayedCount}`);
    assert(phaseReport.telemetry.recentCues.includes('emote:thumbs_up'), `Missing thumbs_up emote SFX: ${JSON.stringify(phaseReport.telemetry.recentCues)}`);
    assert(phaseReport.telemetry.recentCues.includes('emote:hand_heart'), `Missing hand_heart emote SFX: ${JSON.stringify(phaseReport.telemetry.recentCues)}`);
    assert(phaseReport.telemetry.recentCues.includes('phase:mayor_elected'), `Missing mayor_elected fanfare: ${JSON.stringify(phaseReport.telemetry.recentCues)}`);
    assert(errors.length === 0, `Errors detected:\n${errors.join('\n')}`);

    console.log('ALL DTL AUDIO SUITE LIVE CHROME CHECKS PASSED!');
    console.log(JSON.stringify({ titleMood: titleAudio.musicMood, lobbyMood: lobbyAudio.musicMood, totalPlayed: phaseReport.telemetry.totalPlayedCount, sampleCues: phaseReport.telemetry.recentCues.slice(-14) }, null, 2));
  } finally {
    await browser.close();
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
