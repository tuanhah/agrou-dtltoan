import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';
import sharp from 'sharp';

const BASE_URL = process.env.DTL_URL || 'http://127.0.0.1:5198';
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

async function cropBottom3(page, fullPath, outPath) {
  const mapBox = await page.locator('#game-container').boundingBox();
  const crop = {
    left: Math.round(mapBox.x + mapBox.width * 0.22),
    top: Math.round(mapBox.y + mapBox.height * 0.44),
    width: Math.round(mapBox.width * 0.56),
    height: Math.round(mapBox.height * 0.48),
  };
  await sharp(fullPath)
    .extract(crop)
    .resize({ width: 960, kernel: sharp.kernel.lanczos3 })
    .png()
    .toFile(outPath);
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

    await page.goto(`${BASE_URL}/?devPreview=1`, { waitUntil: 'networkidle' });
    const email = `seating_v3_${Date.now()}@dtl.test`;
    await page.waitForSelector('#dtl-btn-register', { timeout: 10000 });
    await page.click('#dtl-btn-register');
    await page.waitForSelector('#dtl-display-name', { timeout: 10000 });
    await page.fill('#dtl-display-name', 'Toàn');
    await page.fill('#dtl-email', email);
    await page.fill('#dtl-password', 'DtlPass123!');
    await page.fill('#dtl-confirm-password', 'DtlPass123!');
    await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/auth/register')),
      page.click('#dtl-auth-submit'),
    ]);
    await page.waitForSelector('#dtl-btn-quick-play', { timeout: 15000 });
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

    // 1. Start 12-player match in Daytime, dismiss Role Intro, set public Village Chief
    await page.evaluate(() => {
      window.__BOT_MATCH__.start(12, 'villager');
      window.__WEREWOLF_ENGINE__.beginDayDiscussion();
      window.__PLAYGROUND_SCENE__.worldEnv.transitionTimeOfDay('day', 0);
    });
    await page.waitForFunction(
      () => document.querySelector('#dtl-role-intro-dialog')?.hasAttribute('open') === true,
      undefined,
      { timeout: 6000 }
    );
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);

    // Set public Village Chief on seat 3 player (Huy/Phong) and verify ALL 12 composite seats + ZERO duplicate stools!
    const day12 = await page.evaluate(() => {
      const sc = window.__PLAYGROUND_SCENE__;
      const actors = [sc.player, ...sc.campfireActors];
      const chiefActor = actors[2];
      sc.setPublicChief(chiefActor.playerId);
      return {
        count: actors.length,
        visibleStools: sc.worldEnv.getVisibleStoolIds(),
        actors: actors.map((a) => ({
          id: a.playerId,
          name: a.displayName,
          char: a.characterId,
          seatId: a.seatId,
          dir: a.direction,
          composite: a.isUsingCompositeSeat(),
          frameId: a.getV3Body().getTelemetry().frameId,
        })),
      };
    });
    await page.waitForTimeout(150);

    assert(day12.count === 12, `Expected 12 seated actors, got ${day12.count}`);
    assert(
      day12.visibleStools.length === 0,
      `ZERO separate stools should be visible when all 12 seats are occupied by V3 composites! Got: ${JSON.stringify(day12.visibleStools)}`
    );
    for (const a of day12.actors) {
      assert(a.composite === true, `Actor ${a.name} (${a.seatId}) not using composite V3!`);
      assert(
        a.frameId.startsWith('seat_v3_'),
        `Actor ${a.name} (${a.seatId}) rendered non-V3 frame: ${a.frameId}`
      );
    }

    // Dismiss transient bottom toast during close-up crop so bottom-center stool legs are 100% visible
    await page.evaluate(() => {
      document.querySelectorAll('.shv2-public-toast').forEach((el) => el.classList.add('hidden'));
    });
    const dayFullPath = path.join(OUT_DIR, 'seating_v3_after_12p_day.png');
    await page.screenshot({ path: dayFullPath });
    await cropBottom3(page, dayFullPath, path.join(OUT_DIR, 'seating_v3_after_bottom3_male.png'));

    // 2. Switch local player at seat_07 (bottom center, north!) to FEMALE -> verify Female back-view composite!
    await page.evaluate(() => {
      const sc = window.__PLAYGROUND_SCENE__;
      sc.selectCharacter('female');
    });
    await page.waitForTimeout(180);
    const femBottom = await page.evaluate(() => {
      const sc = window.__PLAYGROUND_SCENE__;
      return {
        char: sc.player.characterId,
        seatId: sc.player.seatId,
        dir: sc.player.direction,
        composite: sc.player.isUsingCompositeSeat(),
        frameId: sc.player.getV3Body().getTelemetry().frameId,
        visibleStools: sc.worldEnv.getVisibleStoolIds(),
      };
    });
    assert(femBottom.char === 'female', 'Player did not switch to female');
    assert(femBottom.dir === 'north', `Bottom seat_07 must face north, got ${femBottom.dir}`);
    assert(femBottom.composite === true && femBottom.frameId === 'seat_v3_north', `Female bottom seat failed: ${JSON.stringify(femBottom)}`);
    assert(femBottom.visibleStools.length === 0, `Duplicate stool appeared on female switch: ${JSON.stringify(femBottom.visibleStools)}`);

    const femFullPath = path.join(OUT_DIR, 'seating_v3_after_12p_female_bottom.png');
    await page.screenshot({ path: femFullPath });
    await cropBottom3(page, femFullPath, path.join(OUT_DIR, 'seating_v3_after_bottom3_female.png'));

    // 3. Pointing & Emote atomic switching (no double stool when pointing, immediate V3 composite restore when cleared!)
    const pointCheck = await page.evaluate(() => {
      const sc = window.__PLAYGROUND_SCENE__;
      const target = sc.campfireActors[0];
      sc.selectLocalPointTarget(target.playerId, { actorId: sc.player.playerId, source: 'vote', playSound: false });
      return { targetId: target.playerId, seatId: sc.player.seatId };
    });
    await page.waitForTimeout(150);
    const duringPoint = await page.evaluate(() => {
      const sc = window.__PLAYGROUND_SCENE__;
      return {
        composite: sc.player.isUsingCompositeSeat(),
        pointOverride: sc.player.getV3Body().getTelemetry().isLocalPointOverride,
        visibleStools: sc.worldEnv.getVisibleStoolIds(),
      };
    });
    assert(duringPoint.pointOverride === true, 'Point target pose did not activate');
    assert(duringPoint.composite === false, 'Composite must turn off during pointing');
    assert(
      duringPoint.visibleStools.length === 1 && duringPoint.visibleStools[0] === pointCheck.seatId,
      `Expected ONLY pointing actor's separate stool (${pointCheck.seatId}), got ${JSON.stringify(duringPoint.visibleStools)}`
    );

    await page.evaluate(() => window.__PLAYGROUND_SCENE__.clearLocalPointTarget('vote'));
    await page.waitForTimeout(150);
    const afterPoint = await page.evaluate(() => {
      const sc = window.__PLAYGROUND_SCENE__;
      return {
        composite: sc.player.isUsingCompositeSeat(),
        frameId: sc.player.getV3Body().getTelemetry().frameId,
        dir: sc.player.direction,
        visibleStools: sc.worldEnv.getVisibleStoolIds(),
      };
    });
    assert(
      afterPoint.composite === true && afterPoint.frameId === 'seat_v3_north' && afterPoint.visibleStools.length === 0,
      `Failed atomic restore after pointing: ${JSON.stringify(afterPoint)}`
    );

    // 4. Nighttime lighting + eliminated player -> memorial grave (ZERO stool, ZERO composite on dead seat!)
    await page.evaluate(() => {
      const eng = window.__WEREWOLF_ENGINE__;
      const sc = window.__PLAYGROUND_SCENE__;
      const me = window.__ROLE_SKILL_MENU__.getActiveViewerId();
      eng.beginDayDiscussion();
      window.__ROLE_SKILL_MENU__.startDayVotePhase();
      const view = eng.getClientView(me);
      const victim = view.players.find((p) => p.isAlive && p.playerId !== me);
      const voters = view.players.filter((p) => p.isAlive && p.playerId !== victim.playerId).slice(0, 4);
      for (const v of voters) eng.submitDayVote(v.playerId, victim.playerId);
      eng.resolveDayVote(Date.now());
      sc.worldEnv.transitionTimeOfDay('night', 0);
    });
    await page.waitForTimeout(2400); // allow grave transition to complete

    const nightState = await page.evaluate(() => {
      const sc = window.__PLAYGROUND_SCENE__;
      return {
        graves: sc.seatGhost.getTelemetry().graves,
        visibleStools: sc.worldEnv.getVisibleStoolIds(),
        chiefCount: [sc.player, ...sc.campfireActors].filter((a) => a.hasChiefPlaque()).length,
      };
    });
    assert(nightState.graves.length >= 1, `Expected memorial grave, got ${JSON.stringify(nightState.graves)}`);
    assert(
      nightState.visibleStools.length === 0,
      `Dead seat & occupied seats must show 0 separate stools! Got ${JSON.stringify(nightState.visibleStools)}`
    );
    await page.screenshot({ path: path.join(OUT_DIR, 'seating_v3_after_12p_night_grave_chief.png') });

    // 5. Mixed 6-player match (6 occupied V3 composites + 6 empty stools) AND Free-roam Sit/Stand atomic restore!
    await page.evaluate(() => {
      window.__BOT_MATCH__.start(6, 'villager');
      window.__WEREWOLF_ENGINE__.beginDayDiscussion();
      window.__PLAYGROUND_SCENE__.worldEnv.transitionTimeOfDay('day', 0);
      document.querySelectorAll('.shv2-public-toast').forEach((el) => el.classList.add('hidden'));
    });
    await page.waitForFunction(
      () => document.querySelector('#dtl-role-intro-dialog')?.hasAttribute('open') === true,
      undefined,
      { timeout: 6000 }
    );
    await page.keyboard.press('Escape');
    await page.waitForTimeout(250);

    const mixed6 = await page.evaluate(() => {
      const sc = window.__PLAYGROUND_SCENE__;
      const actors = [sc.player, ...sc.campfireActors];
      return {
        actors: actors.length,
        compositeCount: actors.filter((a) => a.isUsingCompositeSeat()).length,
        visibleStools: sc.worldEnv.getVisibleStoolIds(),
      };
    });
    assert(mixed6.actors === 6 && mixed6.compositeCount === 6, `Expected 6 V3 composite actors: ${JSON.stringify(mixed6)}`);
    assert(mixed6.visibleStools.length === 6, `Expected 6 empty wooden stools in 6p match, got ${mixed6.visibleStools.length}`);
    await page.screenshot({ path: path.join(OUT_DIR, 'seating_v3_after_6p_mixed_empty.png') });

    // Stop match & clear bots -> sit local player alone (11 empty stools + 1 composite), then stand up (12 empty stools!)
    await page.evaluate(() => {
      window.__BOT_MATCH__.stop();
      const sc = window.__PLAYGROUND_SCENE__;
      sc.syncWerewolfMatchStage(
        [{ playerId: sc.player.playerId, displayName: sc.player.displayName, isAlive: true, seatId: 'seat_07' }],
        'day'
      );
      sc.seatGhost.bindSource(null);
      sc.worldEnv.resetSeatProps();
    });
    await page.waitForTimeout(220);
    const oneSeated = await page.evaluate(() => ({
      composite: window.__PLAYGROUND_SCENE__.player.isUsingCompositeSeat(),
      visibleStools: window.__PLAYGROUND_SCENE__.worldEnv.getVisibleStoolIds(),
    }));
    assert(oneSeated.composite === true, 'Single free-roam seated player should use V3 composite');
    assert(
      oneSeated.visibleStools.length === 11 && !oneSeated.visibleStools.includes('seat_07'),
      `Expected 11 empty stools (all except seat_07), got ${oneSeated.visibleStools.length}: ${JSON.stringify(oneSeated.visibleStools)}`
    );

    // Stand up -> all 12 empty stools MUST immediately restore atomically!
    await page.evaluate(() => {
      const sc = window.__PLAYGROUND_SCENE__;
      const seat7 = sc.seatManager.getSeat('seat_07');
      sc.seatManager.releasePlayerSeat(sc.player.playerId);
      sc.player.standUp(seat7.standX, seat7.standY);
    });
    // Immediate atomic check on stand start: composite turns off & all 12 stools visible!
    await page.waitForTimeout(60);
    const onStandStart = await page.evaluate(() => ({
      composite: window.__PLAYGROUND_SCENE__.player.isUsingCompositeSeat(),
      visibleStools: window.__PLAYGROUND_SCENE__.worldEnv.getVisibleStoolIds(),
    }));
    assert(onStandStart.composite === false && onStandStart.visibleStools.length === 12, `Stand start did not atomically restore stool: ${JSON.stringify(onStandStart)}`);

    await page.waitForFunction(
      () => window.__PLAYGROUND_SCENE__.player.stateMachine.state === 'IDLE',
      undefined,
      { timeout: 3500 }
    );
    const afterStand = await page.evaluate(() => ({
      composite: window.__PLAYGROUND_SCENE__.player.isUsingCompositeSeat(),
      state: window.__PLAYGROUND_SCENE__.player.stateMachine.state,
      isSeated: window.__PLAYGROUND_SCENE__.player.stateMachine.isSeated,
      visibleStools: window.__PLAYGROUND_SCENE__.worldEnv.getVisibleStoolIds(),
    }));
    assert(afterStand.composite === false && !afterStand.isSeated && afterStand.state === 'IDLE', `Player failed to finish standing: ${JSON.stringify(afterStand)}`);
    assert(afterStand.visibleStools.length === 12, `All 12 empty stools must remain visible after stand, got ${afterStand.visibleStools.length}`);
    await page.screenshot({ path: path.join(OUT_DIR, 'seating_v3_after_stand_12_empty.png') });

    assert(errors.length === 0, `Browser errors: ${errors.join(' | ')}`);
    console.log(
      JSON.stringify(
        {
          ok: true,
          day12Stools: day12.visibleStools.length,
          femBottom,
          duringPoint,
          afterPoint,
          nightGraves: nightState.graves.length,
          oneSeatedEmptyCount: oneSeated.visibleStools.length,
          afterStandEmptyCount: afterStand.visibleStools.length,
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
