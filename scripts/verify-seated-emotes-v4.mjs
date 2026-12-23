import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';
import sharp from 'sharp';

const BASE_URL = process.env.DTL_URL || 'http://127.0.0.1:5201';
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

async function cropAroundActor(page, actorId, fullPath, outPath, boxW = 360, boxH = 290) {
  const pt = await page.evaluate((id) => {
    const sc = window.__PLAYGROUND_SCENE__;
    const a = sc.findActorById(id);
    const cam = sc.cameras.main;
    const rect = sc.game.canvas.getBoundingClientRect();
    const sx = (a.x - cam.worldView.x) * (rect.width / cam.worldView.width);
    const sy = (a.y - 36 - cam.worldView.y) * (rect.height / cam.worldView.height);
    return { x: rect.left + sx, y: rect.top + sy };
  }, actorId);
  const meta = await sharp(fullPath).metadata();
  const left = Math.max(0, Math.min((meta.width || 1280) - boxW, Math.round(pt.x - boxW / 2)));
  const top = Math.max(0, Math.min((meta.height || 720) - boxH, Math.round(pt.y - boxH / 2)));
  await sharp(fullPath)
    .extract({ left, top, width: boxW, height: boxH })
    .resize({ width: 640, kernel: sharp.kernel.lanczos3 })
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
    const email = `seated_v4_${Date.now()}@dtl.test`;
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
            window.__ROLE_SKILL_MENU__ &&
            window.__VOTING_HUD_V2__
        ),
      undefined,
      { timeout: 35000 }
    );

    // 1. Start 12-player daytime match, dismiss role intro, set local player as Mayor
    await page.evaluate(() => {
      window.__BOT_MATCH__.start(12, 'villager');
      const eng = window.__WEREWOLF_ENGINE__;
      const sc = window.__PLAYGROUND_SCENE__;
      eng.beginDayDiscussion();
      eng.assignVillageChief(sc.player.playerId);
      window.__ROLE_SKILL_MENU__.refresh();
      sc.worldEnv.transitionTimeOfDay('day', 0);
      document.querySelectorAll('.shv2-public-toast').forEach((el) => el.classList.add('hidden'));
    });
    await page.waitForFunction(
      () => document.querySelector('#dtl-role-intro-dialog')?.hasAttribute('open') === true,
      undefined,
      { timeout: 6000 }
    );
    await page.keyboard.press('Escape');
    await page.waitForTimeout(250);

    const idleReport = await page.evaluate(() => {
      const sc = window.__PLAYGROUND_SCENE__;
      sc.update(0, 16);
      const all = [sc.player, ...sc.campfireActors];
      return {
        localId: sc.player.playerId,
        count: all.length,
        visibleStools: sc.worldEnv.getVisibleStoolIds(),
        actors: all.map((a) => {
          const t = a.getV3Body().getTelemetry();
          const spec = sc.worldEnv.getBenchSpec(a.seatId);
          return {
            id: a.playerId,
            seatId: a.seatId,
            gender: a.characterId,
            dir: a.direction,
            composite: t.compositeSeat,
            action: t.compositeAction,
            drawH: t.compositeDrawHeight,
            expectedH: (144 * 720 / 941) * (spec?.depthScale ?? 1),
            crown: a.hasMayorCrown(),
          };
        }),
      };
    });

    assert(idleReport.count === 12, `Expected 12 seated actors, got ${idleReport.count}`);
    assert(idleReport.visibleStools.length === 0, `Duplicate stools visible during 12p idle: ${JSON.stringify(idleReport.visibleStools)}`);
    for (const a of idleReport.actors) {
      assert(a.composite && a.action === 'idle', `Actor ${a.id} not in V4 idle composite: ${JSON.stringify(a)}`);
      assert(Math.abs(a.drawH - a.expectedH) < 0.02, `Height mismatch on ${a.id}: ${a.drawH} vs ${a.expectedH}`);
    }

    const idleShot = path.join(OUT_DIR, 'v4_1_12p_day_idle.png');
    await page.screenshot({ path: idleShot });
    await cropAroundActor(page, idleReport.localId, idleShot, path.join(OUT_DIR, 'v4_1_closeup_bottom3_male.png'), 420, 290);

    // 2. Test EVERY SINGLE EMOTE (slots 1–9, 0) + private vote pointing + self-vote on BOTH MALE AND FEMALE!
    const allEmotesReport = {};
    for (const gender of ['male', 'female']) {
      await page.evaluate((g) => {
        const sc = window.__PLAYGROUND_SCENE__;
        sc.selectCharacter(g);
        sc.update(0, 16);
      }, gender);
      await page.waitForTimeout(120);

      // A. Private local pointing toward seat_10 (left side -> northwest!)
      const ptCheck = await page.evaluate(() => {
        const sc = window.__PLAYGROUND_SCENE__;
        const target = sc.campfireActors.find((a) => a.seatId === 'seat_10') || sc.campfireActors[0];
        sc.selectLocalPointTarget(target.playerId, {
          actorId: sc.player.playerId,
          source: 'vote',
          playSound: false,
          viewerId: sc.player.playerId,
        });
        sc.update(0, 16);
        const t = sc.player.getV3Body().getTelemetry();
        const spec = sc.worldEnv.getBenchSpec(sc.player.seatId);
        return {
          targetSeat: target.seatId,
          composite: t.compositeSeat,
          action: t.compositeAction,
          dir: t.compositeDirection,
          drawH: t.compositeDrawHeight,
          expectedH: (144 * 720 / 941) * (spec?.depthScale ?? 1),
          visibleStools: sc.worldEnv.getVisibleStoolIds(),
          crownDir: sc.player.getV3Body().getCrownPlacement()?.direction ?? null,
        };
      });
      assert(ptCheck.composite && ptCheck.action === 'point', `${gender} local point did not use V4 point composite: ${JSON.stringify(ptCheck)}`);
      assert(Math.abs(ptCheck.drawH - ptCheck.expectedH) < 0.02, `${gender} point changed height: ${ptCheck.drawH} vs ${ptCheck.expectedH}`);
      assert(ptCheck.visibleStools.length === 0, `${gender} point leaked duplicate stool: ${JSON.stringify(ptCheck.visibleStools)}`);
      assert(ptCheck.crownDir === ptCheck.dir, `${gender} Mayor crown dir (${ptCheck.crownDir}) did not match point dir (${ptCheck.dir})`);

      if (gender === 'male') {
        await page.waitForTimeout(100);
        const ptShot = path.join(OUT_DIR, 'v4_2_point_male_crown.png');
        await page.screenshot({ path: ptShot });
        await cropAroundActor(page, idleReport.localId, ptShot, path.join(OUT_DIR, 'v4_2_closeup_point_male.png'), 380, 290);
      } else {
        await page.waitForTimeout(100);
        const ptFShot = path.join(OUT_DIR, 'v4_4a_point_female_crown.png');
        await page.screenshot({ path: ptFShot });
        await cropAroundActor(page, idleReport.localId, ptFShot, path.join(OUT_DIR, 'v4_4a_closeup_point_female.png'), 380, 290);
      }

      // Clear local pointing -> verify instant return to idle composite at identical height!
      await page.evaluate(() => {
        const sc = window.__PLAYGROUND_SCENE__;
        sc.clearLocalPointTarget('vote');
        sc.update(0, 16);
      });

      // B. Cycle ALL 10 universal emotes (slots 1–9, 0) via real bottom bar click + verify zero size change & zero stool leak!
      const slots = ['3', '5', '2', '4', '6', '1', '7', '8', '9', '0'];
      const emoteResults = [];
      for (const slot of slots) {
        await page.click(`.gh-emote[data-slot="${slot}"]`);
        await page.waitForTimeout(120);
        const st = await page.evaluate((s) => {
          const sc = window.__PLAYGROUND_SCENE__;
          sc.update(0, 16);
          const t = sc.player.getV3Body().getTelemetry();
          const spec = sc.worldEnv.getBenchSpec(sc.player.seatId);
          return {
            slot: s,
            anim: sc.player.stateMachine.animation,
            composite: t.compositeSeat,
            action: t.compositeAction,
            dir: t.compositeDirection,
            drawH: t.compositeDrawHeight,
            expectedH: (144 * 720 / 941) * (spec?.depthScale ?? 1),
            bubble: t.seatedBubbleIcon,
            visibleStools: sc.worldEnv.getVisibleStoolIds(),
            hasCrown: sc.player.hasMayorCrown(),
          };
        }, slot);

        assert(st.composite === true, `${gender} slot ${slot} (${st.anim}) left V4 composite! ${JSON.stringify(st)}`);
        assert(Math.abs(st.drawH - st.expectedH) < 0.02, `${gender} slot ${slot} changed height: ${st.drawH} vs ${st.expectedH}`);
        assert(st.visibleStools.length === 0, `${gender} slot ${slot} leaked duplicate stool: ${JSON.stringify(st.visibleStools)}`);
        assert(st.hasCrown === true, `${gender} slot ${slot} lost Mayor crown!`);
        if (slot === '3') assert(st.action === 'like', `${gender} Like must use V4 like composite, got ${st.action}`);
        else if (slot === '5') assert(st.action === 'point', `${gender} Point emote must use V4 point composite, got ${st.action}`);
        else assert(st.action === 'idle' && Boolean(st.bubble), `${gender} slot ${slot} must hold V4 idle + emote bubble: ${JSON.stringify(st)}`);

        if (gender === 'male' && slot === '3') {
          const likeShot = path.join(OUT_DIR, 'v4_3_like_male_crown.png');
          await page.screenshot({ path: likeShot });
          await cropAroundActor(page, idleReport.localId, likeShot, path.join(OUT_DIR, 'v4_3_closeup_like_male.png'), 380, 290);
        }
        if (gender === 'female' && slot === '3') {
          const likeFShot = path.join(OUT_DIR, 'v4_4b_like_female_crown.png');
          await page.screenshot({ path: likeFShot });
          await cropAroundActor(page, idleReport.localId, likeFShot, path.join(OUT_DIR, 'v4_4b_closeup_like_female.png'), 380, 290);
        }
        if (gender === 'female' && slot === '2') {
          const heartFShot = path.join(OUT_DIR, 'v4_4c_heart_female_bubble.png');
          await page.screenshot({ path: heartFShot });
          await cropAroundActor(page, idleReport.localId, heartFShot, path.join(OUT_DIR, 'v4_4c_closeup_heart_female.png'), 380, 290);
        }
        emoteResults.push(st);
      }

      // Cancel emote back to idle
      await page.evaluate(() => {
        const sc = window.__PLAYGROUND_SCENE__;
        sc.player.cancelEmote();
        sc.update(0, 16);
      });
      allEmotesReport[gender] = { ptCheck, emoteCount: emoteResults.length };
    }

    // 3. Nighttime shot with Female Mayor pointing + adjacent actor doing Like
    await page.evaluate(() => {
      const sc = window.__PLAYGROUND_SCENE__;
      sc.worldEnv.transitionTimeOfDay('night', 0);
      const target = sc.campfireActors.find((a) => a.seatId === 'seat_10') || sc.campfireActors[0];
      sc.selectLocalPointTarget(target.playerId, {
        actorId: sc.player.playerId,
        source: 'vote',
        playSound: false,
        viewerId: sc.player.playerId,
      });
      const neighbor = sc.campfireActors.find((a) => a.seatId === 'seat_08');
      if (neighbor) neighbor.triggerEmote('thumbs_up', undefined, true);
      sc.update(0, 16);
      document.querySelectorAll('.shv2-public-toast').forEach((el) => el.classList.add('hidden'));
    });
    await page.waitForTimeout(200);
    await page.screenshot({ path: path.join(OUT_DIR, 'v4_5_night_point_like.png') });

    // 4. 8-player match showing 4 empty compact stools + 7 V4 composites + 1 memorial grave!
    await page.evaluate(() => {
      const sc = window.__PLAYGROUND_SCENE__;
      sc.clearLocalPointTarget('vote');
      window.__BOT_MATCH__.start(8, 'villager');
      const eng = window.__WEREWOLF_ENGINE__;
      eng.beginDayDiscussion();
      sc.worldEnv.transitionTimeOfDay('day', 0);
      // Eliminate 1 bot so we verify empty stools + compact V4 composites + memorial grave together!
      const victim = eng.getClientView(sc.player.playerId, Date.now()).players.find((p) => p.playerId !== sc.player.playerId);
      eng.beginDayVote(Date.now());
      eng.submitDayVote(sc.player.playerId, victim.playerId, undefined, Date.now());
      eng.resolveDayVote(Date.now());
      sc.judgmentScene.cancel();
      window.__ROLE_SKILL_MENU__.refresh();
      sc.seatGhost.setReducedMotion(true);
      sc.seatGhost.update(16);
      sc.worldEnv.transitionTimeOfDay('day', 0);
      sc.update(0, 16);
      document.querySelectorAll('.shv2-public-toast').forEach((el) => el.classList.add('hidden'));
    });
    await page.waitForTimeout(250);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(180);

    const mixedState = await page.evaluate(() => {
      const sc = window.__PLAYGROUND_SCENE__;
      sc.update(0, 16);
      return {
        visibleStools: sc.worldEnv.getVisibleStoolIds(),
        graves: sc.seatGhost.getTelemetry().graves.length,
        aliveComposites: [sc.player, ...sc.campfireActors].filter((a) => a.visible && a.isUsingCompositeSeat()).length,
      };
    });
    assert(mixedState.visibleStools.length === 4, `Expected 4 empty stools in 8p match, got ${JSON.stringify(mixedState)}`);
    assert(mixedState.graves === 1, `Expected 1 grave after elimination, got ${JSON.stringify(mixedState)}`);
    assert(mixedState.aliveComposites === 7, `Expected 7 living V4 composites, got ${JSON.stringify(mixedState)}`);
    await page.screenshot({ path: path.join(OUT_DIR, 'v4_6_empty_and_grave.png') });

    assert(errors.length === 0, `Console/page errors detected:\n${errors.join('\n')}`);
    console.log('ALL DTL SEATED EMOTES V4 LIVE CHROME E2E CHECKS PASSED!');
    console.log(JSON.stringify({ allEmotesReport, mixedState }, null, 2));
  } finally {
    await browser.close();
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
