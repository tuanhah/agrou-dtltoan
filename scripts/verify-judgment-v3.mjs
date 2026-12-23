import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';

const BASE_URL = process.env.DTL_URL || 'http://127.0.0.1:5195';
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
    const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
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

    // Load with ?devPreview=1 so __JUDGMENT_SCENE__ & __PLAYGROUND_SCENE__ telemetry handles are exposed
    await page.goto(`${BASE_URL}/?devPreview=1`, { waitUntil: 'networkidle' });

    const email = `judge_v3_${Date.now()}@dtl.test`;
    await page.waitForSelector('#dtl-btn-register', { timeout: 10000 });
    await page.click('#dtl-btn-register');
    await page.waitForSelector('#dtl-display-name', { timeout: 10000 });
    await page.fill('#dtl-display-name', 'Toàn');
    await page.fill('#dtl-email', email);
    await page.fill('#dtl-password', 'DtlPass123!');
    await page.fill('#dtl-confirm-password', 'DtlPass123!');
    await Promise.all([
      page.waitForResponse((res) => res.url().includes('/api/auth/register'), { timeout: 10000 }),
      page.click('#dtl-auth-submit'),
    ]);
    await page.waitForSelector('#dtl-btn-quick-play', { timeout: 15000 });
    await page.click('#dtl-btn-quick-play');

    await page.waitForFunction(
      () =>
        Boolean(
          window.__BOT_MATCH__ &&
            window.__WEREWOLF_ENGINE__ &&
            window.__VOTING_HUD_V2__ &&
            window.__JUDGMENT_SCENE__ &&
            window.__PLAYGROUND_SCENE__
        ),
      undefined,
      { timeout: 20000 }
    );

    // 1. Start a 12-player Bot Match, dismiss Role Intro V1
    await page.evaluate(() => window.__BOT_MATCH__.start(12, 'seer'));
    await page.waitForFunction(
      () => document.querySelector('#dtl-role-intro-dialog')?.hasAttribute('open') === true,
      undefined,
      { timeout: 6000 }
    );
    await page.keyboard.press('Escape');
    await page.waitForTimeout(150);

    // 2. Eliminate a FEMALE player via authoritative server day vote & trigger live Judgment Instant V3!
    const femaleTarget = await page.evaluate(() => {
      const eng = window.__WEREWOLF_ENGINE__;
      const sm = window.__ROLE_SKILL_MENU__;
      const me = sm.getActiveViewerId();
      eng.beginDayDiscussion();
      sm.startDayVotePhase();
      const view = eng.getClientView(me);
      const fem = view.players.find((p) => p.isAlive && p.playerId !== me && p.gender === 'female');
      const voters = view.players.filter((p) => p.isAlive && p.playerId !== fem.playerId).slice(0, 4);
      for (const v of voters) {
        eng.submitDayVote(v.playerId, fem.playerId);
      }
      window.__VOTING_HUD_V2__.resolveVote();
      return { id: fem.playerId, name: fem.displayName, gender: fem.gender };
    });

    await page.waitForFunction(
      () => window.__JUDGMENT_SCENE__?.getTelemetry().active === true,
      undefined,
      { timeout: 5000 }
    );

    // Frame 0 (instant_cut): BOTH uniformed guards & hovering victim immediately present, NO walk/escort!
    await page.evaluate(() => window.__JUDGMENT_SCENE__.seekForTesting(120, true));
    await page.waitForTimeout(80);
    const t0 = await page.evaluate(() => ({
      tel: window.__JUDGMENT_SCENE__.getTelemetry(),
      rosterCount: window.__WEREWOLF_ENGINE__.getClientView(window.__ROLE_SKILL_MENU__.getActiveViewerId()).players.length,
    }));
    assert(t0.tel.version === '3.0.0', `Expected V3, got ${t0.tel.version}`);
    assert(t0.tel.phase === 'instant_cut', `Expected instant_cut at 120ms, got ${t0.tel.phase}`);
    assert(t0.tel.stageCutawayActive === true, 'Expected stageCutawayActive=true');
    assert(t0.tel.guardNpcIds.length === 2, `Expected 2 guards on frame 0, got ${JSON.stringify(t0.tel.guardNpcIds)}`);
    assert(t0.tel.guardPose === 'idle', `Expected idle guards at 120ms, got ${t0.tel.guardPose}`);
    assert(t0.tel.currentGender === 'female', `Expected female victim, got ${t0.tel.currentGender}`);
    assert(t0.rosterCount === 12, `Guards must NEVER inflate roster beyond 12, got ${t0.rosterCount}`);
    await page.screenshot({ path: path.join(OUT_DIR, 'judgment_v3_female_01_instant_cut.png') });

    // Phase 2: ceremonial_lift (1100..3000ms) -> guards synchronized in gesture pose!
    await page.evaluate(() => window.__JUDGMENT_SCENE__.seekForTesting(1950, true));
    await page.waitForTimeout(80);
    const tLift = await page.evaluate(() => window.__JUDGMENT_SCENE__.getTelemetry());
    assert(tLift.phase === 'ceremonial_lift' && tLift.guardPose === 'gesture', `Expected gesture lift: ${JSON.stringify(tLift)}`);
    await page.screenshot({ path: path.join(OUT_DIR, 'judgment_v3_female_02_lift_gesture.png') });

    // Phase 3: spirit_transform (3000..4800ms) -> blue spirit ascends, guards back to idle!
    await page.evaluate(() => window.__JUDGMENT_SCENE__.seekForTesting(3850, true));
    await page.waitForTimeout(80);
    const tSpirit = await page.evaluate(() => window.__JUDGMENT_SCENE__.getTelemetry());
    assert(tSpirit.phase === 'spirit_transform' && tSpirit.guardPose === 'idle', `Expected spirit_transform: ${JSON.stringify(tSpirit)}`);
    await page.screenshot({ path: path.join(OUT_DIR, 'judgment_v3_female_03_spirit.png') });

    // Phase 4 & 5: memorial (4800..7100ms) & result (7100..9000ms) -> live village map, real grave on victim's seat, ZERO ghost for living viewer!
    await page.evaluate(() => window.__JUDGMENT_SCENE__.seekForTesting(5200, true));
    await page.waitForTimeout(2350); // allow real 2.2s SeatGhostLayer crossfade to complete on live map!
    await page.evaluate(() => window.__JUDGMENT_SCENE__.seekForTesting(7600, true));
    await page.waitForTimeout(120);
    const tLivingMap = await page.evaluate(() => ({
      tel: window.__JUDGMENT_SCENE__.getTelemetry(),
      sg: window.__PLAYGROUND_SCENE__.seatGhost.getTelemetry(),
    }));
    assert(tLivingMap.tel.phase === 'result', `Expected result phase, got ${tLivingMap.tel.phase}`);
    assert(tLivingMap.tel.stageCutawayActive === false, 'Stage cutaway must be off on live map');
    assert(tLivingMap.tel.guardNpcIds.length === 0, 'Guards must disappear on live map');
    assert(tLivingMap.tel.ghostAuthorizedForViewer === false, 'Living viewer must NOT see persistent ghost');
    assert(
      tLivingMap.sg.graves.some((g) => g.playerId === femaleTarget.id && g.alpha > 0.9),
      `Victim grave missing on live map: ${JSON.stringify(tLivingMap.sg.graves)}`
    );
    assert(tLivingMap.sg.ghosts.length === 0, `Living viewer leaked persistent ghosts: ${JSON.stringify(tLivingMap.sg.ghosts)}`);
    await page.screenshot({ path: path.join(OUT_DIR, 'judgment_v3_female_04_live_map_grave.png') });

    // Escape skip closes cleanly + grave stays permanently + duplicate replay blocked!
    await page.keyboard.press('Escape');
    await page.waitForTimeout(80);
    const afterSkip = await page.evaluate(() => {
      const eng = window.__WEREWOLF_ENGINE__;
      const me = window.__ROLE_SKILL_MENU__.getActiveViewerId();
      const lastEv = eng.getClientView(me).lastJudgmentEvent;
      const dupDecision = window.__JUDGMENT_SCENE__.handleServerEvent(lastEv, { viewerId: me });
      return {
        active: window.__JUDGMENT_SCENE__.getTelemetry().active,
        dupReason: dupDecision.reason,
        gravesRemain: window.__PLAYGROUND_SCENE__.seatGhost.getTelemetry().graves.length,
      };
    });
    assert(!afterSkip.active, 'Escape did not close Judgment V3');
    assert(afterSkip.dupReason === 'duplicate_event', `Expected duplicate_event rejection, got ${afterSkip.dupReason}`);
    assert(afterSkip.gravesRemain >= 1, 'Memorial grave disappeared after closing cinematic');

    // 3. Fresh 12-player match eliminating the LOCAL MALE player -> verify Male art AND dead-viewer persistent ghost!
    await page.evaluate(() => window.__BOT_MATCH__.start(12, 'villager'));
    await page.waitForFunction(
      () => document.querySelector('#dtl-role-intro-dialog')?.hasAttribute('open') === true,
      undefined,
      { timeout: 6000 }
    );
    await page.keyboard.press('Escape');
    await page.waitForTimeout(150);

    await page.evaluate(() => {
      const eng = window.__WEREWOLF_ENGINE__;
      const sm = window.__ROLE_SKILL_MENU__;
      const me = sm.getActiveViewerId();
      eng.beginDayDiscussion();
      sm.startDayVotePhase();
      const view = eng.getClientView(me);
      const voters = view.players.filter((p) => p.isAlive && p.playerId !== me).slice(0, 4);
      for (const v of voters) {
        eng.submitDayVote(v.playerId, me);
      }
      window.__VOTING_HUD_V2__.resolveVote();
    });

    await page.waitForFunction(
      () => window.__JUDGMENT_SCENE__?.getTelemetry().active === true,
      undefined,
      { timeout: 5000 }
    );

    await page.evaluate(() => window.__JUDGMENT_SCENE__.seekForTesting(120, true));
    await page.waitForTimeout(80);
    const tMale0 = await page.evaluate(() => window.__JUDGMENT_SCENE__.getTelemetry());
    assert(tMale0.currentGender === 'male' && tMale0.phase === 'instant_cut', `Expected male instant_cut: ${JSON.stringify(tMale0)}`);
    await page.screenshot({ path: path.join(OUT_DIR, 'judgment_v3_male_01_instant_cut.png') });

    // Jump to memorial -> let SeatGhostLayer animate grave + authorized blue ghost for the eliminated viewer!
    await page.evaluate(() => window.__JUDGMENT_SCENE__.seekForTesting(5200, true));
    await page.waitForTimeout(2350);
    await page.evaluate(() => window.__JUDGMENT_SCENE__.seekForTesting(7600, true));
    await page.waitForTimeout(120);
    const tDeadMap = await page.evaluate(() => ({
      tel: window.__JUDGMENT_SCENE__.getTelemetry(),
      sg: window.__PLAYGROUND_SCENE__.seatGhost.getTelemetry(),
    }));
    assert(tDeadMap.tel.ghostAuthorizedForViewer === true, `Eliminated viewer should be ghost-authorized: ${JSON.stringify(tDeadMap.tel)}`);
    assert(tDeadMap.sg.graves.length >= 1 && tDeadMap.sg.ghosts.length >= 1, `Expected grave & ghost for dead viewer: ${JSON.stringify(tDeadMap.sg)}`);
    await page.screenshot({ path: path.join(OUT_DIR, 'judgment_v3_male_02_dead_viewer_ghost.png') });

    // 4. Mobile Landscape (844x390) visual check during stage cutaway
    await page.setViewportSize({ width: 844, height: 390 });
    await page.evaluate(() => window.__JUDGMENT_SCENE__.seekForTesting(1950, true));
    await page.waitForTimeout(150);
    await page.screenshot({ path: path.join(OUT_DIR, 'judgment_v3_mobile_landscape_844x390.png') });

    assert(errors.length === 0, `Browser errors: ${errors.join(' | ')}`);
    console.log(
      JSON.stringify(
        {
          ok: true,
          femaleTarget,
          t0: t0.tel,
          tLift,
          tSpirit,
          livingGraves: tLivingMap.sg.graves,
          livingGhostsCount: tLivingMap.sg.ghosts.length,
          deadViewerGraves: tDeadMap.sg.graves,
          deadViewerGhosts: tDeadMap.sg.ghosts,
          afterSkip,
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
