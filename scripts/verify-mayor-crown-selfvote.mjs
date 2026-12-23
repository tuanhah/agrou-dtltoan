import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';
import sharp from 'sharp';

const BASE_URL = process.env.DTL_URL || 'http://127.0.0.1:5199';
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

async function worldToPagePoint(page, worldX, worldY) {
  return page.evaluate(
    ({ wx, wy }) => {
      const sc = window.__PLAYGROUND_SCENE__;
      const cam = sc.cameras.main;
      const rect = sc.game.canvas.getBoundingClientRect();
      const sx = (wx - cam.worldView.x) * (rect.width / cam.worldView.width);
      const sy = (wy - cam.worldView.y) * (rect.height / cam.worldView.height);
      return { x: rect.left + sx, y: rect.top + sy };
    },
    { wx: worldX, wy: worldY }
  );
}

async function cropAroundActor(page, actorId, fullPath, outPath, boxW = 300, boxH = 300) {
  const pt = await page.evaluate((id) => {
    const sc = window.__PLAYGROUND_SCENE__;
    const a = sc.findActorById(id);
    const cam = sc.cameras.main;
    const rect = sc.game.canvas.getBoundingClientRect();
    const sx = (a.x - cam.worldView.x) * (rect.width / cam.worldView.width);
    const sy = (a.y - 45 - cam.worldView.y) * (rect.height / cam.worldView.height);
    return { x: rect.left + sx, y: rect.top + sy };
  }, actorId);
  const meta = await sharp(fullPath).metadata();
  const left = Math.max(0, Math.min((meta.width || 1280) - boxW, Math.round(pt.x - boxW / 2)));
  const top = Math.max(0, Math.min((meta.height || 720) - boxH, Math.round(pt.y - boxH / 2)));
  await sharp(fullPath)
    .extract({ left, top, width: boxW, height: boxH })
    .resize({ width: 520, kernel: sharp.kernel.lanczos3 })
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
    const email = `mayor_crown_${Date.now()}@dtl.test`;
    await page.waitForSelector('#dtl-btn-register', { timeout: 10000 });
    await page.click('#dtl-btn-register');
    await page.waitForSelector('#dtl-display-name', { timeout: 10000 });
    await page.fill('#dtl-display-name', 'Phúc');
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

    // 1. Start 12-player match -> open Chief Election on Day 1
    await page.evaluate(() => {
      window.__BOT_MATCH__.start(12, 'villager');
      const eng = window.__WEREWOLF_ENGINE__;
      eng.beginDayDiscussion();
      eng.beginChiefElection(60, Date.now());
      window.__ROLE_SKILL_MENU__.refresh();
      window.__VOTING_HUD_V2__.sync(window.__PLAYGROUND_SCENE__.player.playerId);
    });
    await page.waitForFunction(
      () => document.querySelector('#dtl-role-intro-dialog')?.hasAttribute('open') === true,
      undefined,
      { timeout: 6000 }
    );
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);

    // Verify ZERO crowns before election resolves
    const preElection = await page.evaluate(() => {
      const sc = window.__PLAYGROUND_SCENE__;
      const all = [sc.player, ...sc.campfireActors];
      return {
        crowns: all.filter((a) => a.hasMayorCrown()).map((a) => a.playerId),
        selfBtnVisible: !document.querySelector('#vhud-self-vote-btn')?.hasAttribute('hidden'),
        title: document.querySelector('#vhud-title')?.textContent?.trim(),
        selfPos: { x: sc.player.x, y: sc.player.y },
      };
    });
    assert(preElection.crowns.length === 0, `Expected 0 crowns before election, got ${JSON.stringify(preElection.crowns)}`);
    assert(preElection.selfBtnVisible, 'Self-vote quick button must be visible during Chief Election');
    assert(preElection.title === 'BẦU TRƯỞNG LÀNG', `Unexpected vote title: ${preElection.title}`);

    // Click OWN avatar directly on the map canvas to self-select!
    const selfClickPt = await worldToPagePoint(page, preElection.selfPos.x, preElection.selfPos.y - 45);
    await page.mouse.click(selfClickPt.x, selfClickPt.y);
    await page.waitForTimeout(220);

    const afterSelfPick = await page.evaluate(() => {
      const sc = window.__PLAYGROUND_SCENE__;
      const ptState = sc.pointTarget.getState();
      return {
        ptActive: ptState.active,
        isSelfSelection: ptState.isSelfSelection,
        pointPose: sc.player.getLocalPointPose(),
        compositeSeat: sc.player.isUsingCompositeSeat(),
        ownChoice: document.querySelector('#vhud-own-choice')?.textContent?.trim(),
        confirmDisabled: document.querySelector('#vhud-confirm-btn')?.hasAttribute('disabled'),
      };
    });
    assert(afterSelfPick.ptActive && afterSelfPick.isSelfSelection, `Clicking own avatar did not trigger self-selection: ${JSON.stringify(afterSelfPick)}`);
    assert(afterSelfPick.pointPose === null, 'Self-selection must NOT apply a pointing pose override!');
    assert(afterSelfPick.compositeSeat === true, 'Self-selection must preserve Seating V3 composite pose!');
    assert(afterSelfPick.ownChoice?.includes('Bạn đã chọn chính mình'), `Missing self-selection label: ${afterSelfPick.ownChoice}`);
    assert(!afterSelfPick.confirmDisabled, 'Confirm button must be enabled after selecting self');

    await page.screenshot({ path: path.join(OUT_DIR, 'mayor_1_self_selected.png') });

    // Confirm self-vote for Chief Election!
    await page.click('#vhud-confirm-btn');
    await page.waitForTimeout(220);

    const afterSelfConfirm = await page.evaluate(() => {
      const sc = window.__PLAYGROUND_SCENE__;
      const eng = window.__WEREWOLF_ENGINE__;
      const me = sc.player.playerId;
      // Duplicate self-vote check on server: count MUST remain 1!
      eng.submitDayVote(me, me, undefined, Date.now());
      window.__VOTING_HUD_V2__.sync(me);
      const count = eng.getPublicVoteBroadcast(Date.now())?.counts.find((r) => r.targetId === me)?.count;
      return {
        count,
        ownChoice: document.querySelector('#vhud-own-choice')?.textContent?.trim(),
      };
    });
    assert(afterSelfConfirm.count === 1, `Duplicate self-vote failed: expected count 1, got ${afterSelfConfirm.count}`);
    assert(afterSelfConfirm.ownChoice?.includes('Bạn đã bỏ phiếu cho mình'), `Expected self-voted feedback, got: ${afterSelfConfirm.ownChoice}`);

    // Resolve Chief Election -> Phúc becomes Mayor!
    await page.evaluate(() => {
      window.__VOTING_HUD_V2__.resolveVote();
      window.__ROLE_SKILL_MENU__.refresh();
    });
    await page.waitForTimeout(250);

    const afterElection = await page.evaluate(() => {
      const sc = window.__PLAYGROUND_SCENE__;
      const all = [sc.player, ...sc.campfireActors];
      const crowned = all.filter((a) => a.hasMayorCrown());
      return {
        publicChief: sc.getPublicChief(),
        crownedIds: crowned.map((a) => a.playerId),
        crownPlacement: sc.player.getV3Body().getCrownPlacement(),
        toast: document.querySelector('#shv2-public-toast')?.textContent?.trim(),
        visibleStools: sc.worldEnv.getVisibleStoolIds(),
      };
    });
    assert(afterElection.crownedIds.length === 1 && afterElection.crownedIds[0] === afterElection.publicChief, `Expected ONLY local Mayor crowned, got: ${JSON.stringify(afterElection)}`);
    assert(afterElection.crownPlacement?.direction === 'north', `Bottom seat Mayor should wear north rear crown, got: ${afterElection.crownPlacement?.direction}`);
    assert(afterElection.toast?.includes('được bầu làm Trưởng Làng!'), `Missing Mayor announcement toast: ${afterElection.toast}`);
    assert(afterElection.visibleStools.length === 0, `Duplicate stools leaked: ${JSON.stringify(afterElection.visibleStools)}`);

    const rearShot = path.join(OUT_DIR, 'mayor_2_rear_crown_male.png');
    await page.screenshot({ path: rearShot });
    await cropAroundActor(page, afterElection.publicChief, rearShot, path.join(OUT_DIR, 'mayor_2_closeup_rear_male.png'), 280, 280);

    // 2. Test Day Vote Self-Vote as Mayor (weight = 2, triggers amber warning, switch away clears warning!)
    await page.evaluate(() => {
      const eng = window.__WEREWOLF_ENGINE__;
      const me = window.__PLAYGROUND_SCENE__.player.playerId;
      eng.beginDayVote(Date.now());
      window.__ROLE_SKILL_MENU__.refresh();
      window.__VOTING_HUD_V2__.sync(me);
    });
    await page.waitForTimeout(180);
    await page.click('#vhud-self-vote-btn');
    await page.waitForTimeout(150);
    await page.click('#vhud-confirm-btn');
    await page.waitForTimeout(220);

    const mayorDaySelfVote = await page.evaluate(() => {
      const sc = window.__PLAYGROUND_SCENE__;
      const eng = window.__WEREWOLF_ENGINE__;
      const me = sc.player.playerId;
      const count = eng.getPublicVoteBroadcast(Date.now())?.counts.find((r) => r.targetId === me)?.count;
      const warn = document.querySelector('#vhud-personal-warning')?.textContent?.trim();
      const warnHidden = document.querySelector('#vhud-personal-warning')?.hasAttribute('hidden');
      return { count, warn, warnHidden };
    });
    assert(mayorDaySelfVote.count === 2, `Mayor self-vote must count as 2, got ${mayorDaySelfVote.count}`);
    assert(!mayorDaySelfVote.warnHidden && mayorDaySelfVote.warn?.includes('2 phiếu'), `Expected amber warning at 2 votes: ${JSON.stringify(mayorDaySelfVote)}`);
    await page.screenshot({ path: path.join(OUT_DIR, 'mayor_3_day_selfvote_weight2.png') });

    // 3. Test Front-facing FEMALE Mayor at 12 o'clock (seat_01 -> south crown with emerald gems!) + Night view
    const femaleChiefInfo = await page.evaluate(() => {
      const sc = window.__PLAYGROUND_SCENE__;
      const eng = window.__WEREWOLF_ENGINE__;
      const all = [sc.player, ...sc.campfireActors];
      // Find seat_01 actor (12 o'clock facing south) and ensure she is Female
      const topActor = all.find((a) => a.seatId === 'seat_01') || sc.campfireActors[0];
      topActor.setCharacter('female');
      eng.beginDayDiscussion();
      eng.assignVillageChief(topActor.playerId);
      window.__VOTING_HUD_V2__.sync(sc.player.playerId);
      window.__ROLE_SKILL_MENU__.refresh();
      sc.worldEnv.transitionTimeOfDay('day', 0);
      document.querySelectorAll('.shv2-public-toast').forEach((el) => el.classList.add('hidden'));
      return {
        id: topActor.playerId,
        name: topActor.displayName,
        dir: topActor.direction,
        crown: topActor.getV3Body().getCrownPlacement(),
        crownedCount: all.filter((a) => a.hasMayorCrown()).length,
      };
    });
    await page.waitForTimeout(200);
    assert(femaleChiefInfo.crownedCount === 1, `Expected 1 crowned player, got ${femaleChiefInfo.crownedCount}`);
    assert(femaleChiefInfo.crown?.direction === 'south', `Expected south front crown on seat_01, got ${femaleChiefInfo.crown?.direction}`);

    const frontShot = path.join(OUT_DIR, 'mayor_4_front_crown_female_day.png');
    await page.screenshot({ path: frontShot });
    await cropAroundActor(page, femaleChiefInfo.id, frontShot, path.join(OUT_DIR, 'mayor_4_closeup_front_female.png'), 280, 280);

    // Nighttime view with side-facing Mayor (east / north-west)
    const nightChiefInfo = await page.evaluate(() => {
      const sc = window.__PLAYGROUND_SCENE__;
      const eng = window.__WEREWOLF_ENGINE__;
      const all = [sc.player, ...sc.campfireActors];
      const sideActor = all.find((a) => a.seatId === 'seat_05') || sc.campfireActors[1];
      eng.assignVillageChief(sideActor.playerId);
      window.__ROLE_SKILL_MENU__.refresh();
      sc.worldEnv.transitionTimeOfDay('night', 0);
      document.querySelectorAll('.shv2-public-toast').forEach((el) => el.classList.add('hidden'));
      return {
        id: sideActor.playerId,
        dir: sideActor.direction,
        crown: sideActor.getV3Body().getCrownPlacement(),
        crownedCount: all.filter((a) => a.hasMayorCrown()).length,
      };
    });
    await page.waitForTimeout(220);
    assert(nightChiefInfo.crownedCount === 1, `Expected 1 crowned player at night, got ${nightChiefInfo.crownedCount}`);
    const nightShot = path.join(OUT_DIR, 'mayor_5_night_crown.png');
    await page.screenshot({ path: nightShot });
    await cropAroundActor(page, nightChiefInfo.id, nightShot, path.join(OUT_DIR, 'mayor_5_closeup_night.png'), 280, 280);

    // 4. Mayor dies -> crown disappears (grave has NO crown!) -> succession -> crown moves to successor!
    const successionCheck = await page.evaluate(() => {
      const sc = window.__PLAYGROUND_SCENE__;
      const eng = window.__WEREWOLF_ENGINE__;
      const deadMayorId = sc.getPublicChief();
      eng.beginDayVote(Date.now());
      const living = eng.getClientView(sc.player.playerId, Date.now()).players.filter((p) => p.isAlive);
      for (const p of living) {
        eng.submitDayVote(p.playerId, deadMayorId, undefined, Date.now());
      }
      eng.resolveDayVote(Date.now());
      window.__VOTING_HUD_V2__.sync(sc.player.playerId);
      window.__ROLE_SKILL_MENU__.refresh();
      sc.seatGhost.update(16);
      sc.update(0, 16);

      const all = [sc.player, ...sc.campfireActors];
      const crownsDuringSuccession = all.filter((a) => a.hasMayorCrown()).map((a) => a.playerId);

      // Appoint living successor (seat_02 or next alive)
      const successor = living.find((p) => p.playerId !== deadMayorId && p.playerId !== sc.player.playerId);
      const appt = eng.appointChiefSuccessor(deadMayorId, successor.playerId);
      window.__ROLE_SKILL_MENU__.refresh();
      sc.update(0, 16);
      const crownsAfterSuccession = all.filter((a) => a.hasMayorCrown()).map((a) => a.playerId);
      return {
        deadMayorId,
        successorId: successor.playerId,
        apptOk: appt.ok,
        crownsDuringSuccession,
        crownsAfterSuccession,
      };
    });
    assert(successionCheck.crownsDuringSuccession.length === 0, `Dead Mayor must NOT wear crown during succession: ${JSON.stringify(successionCheck)}`);
    assert(successionCheck.apptOk && successionCheck.crownsAfterSuccession.length === 1 && successionCheck.crownsAfterSuccession[0] === successionCheck.successorId, `Crown did not move to living successor: ${JSON.stringify(successionCheck)}`);

    // 5. Standing + Emote + 4 directions on Male & Female (clearMatchStage -> free standing!)
    const standingCheck = await page.evaluate(() => {
      const sc = window.__PLAYGROUND_SCENE__;
      sc.clearMatchStage();
      sc.worldEnv.transitionTimeOfDay('day', 0);
      sc.player.setPosition(sc.tableCx, sc.tableCy + 85);
      sc.player.setDirection('south');
      sc.setPublicChief(sc.player.playerId);
      sc.update(0, 16);
      const southMale = sc.player.getV3Body().getCrownPlacement();

      sc.player.setDirection('east');
      sc.player.triggerEmote('hand_heart', undefined, true);
      sc.update(0, 16);
      const emoteMale = sc.player.getV3Body().getCrownPlacement();

      sc.selectCharacter('female');
      sc.player.setDirection('south');
      sc.player.stateMachine.transition('IDLE', { animation: 'idle', force: true });
      sc.update(0, 16);
      const southFemale = sc.player.getV3Body().getCrownPlacement();
      return { playerId: sc.player.playerId, southMale, emoteMale, southFemale, hasCrown: sc.player.hasMayorCrown() };
    });
    await page.waitForTimeout(180);
    assert(standingCheck.hasCrown && standingCheck.southMale && standingCheck.emoteMale && standingCheck.southFemale, `Standing/emote crown failed: ${JSON.stringify(standingCheck)}`);
    const standShot = path.join(OUT_DIR, 'mayor_6_standing_female.png');
    await page.screenshot({ path: standShot });
    await cropAroundActor(page, standingCheck.playerId, standShot, path.join(OUT_DIR, 'mayor_6_closeup_standing_female.png'), 280, 280);

    // 6. Mobile landscape viewport check (844x390) during voting with self-vote button
    await page.setViewportSize({ width: 844, height: 390 });
    await page.evaluate(() => {
      window.__BOT_MATCH__.start(8, 'villager');
      const eng = window.__WEREWOLF_ENGINE__;
      eng.beginDayDiscussion();
      eng.beginDayVote(Date.now());
      window.__ROLE_SKILL_MENU__.refresh();
      window.__VOTING_HUD_V2__.sync(window.__PLAYGROUND_SCENE__.player.playerId);
    });
    await page.waitForTimeout(250);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
    await page.screenshot({ path: path.join(OUT_DIR, 'mayor_7_mobile_voting.png') });

    assert(errors.length === 0, `Runtime console/page errors:\n${errors.join('\n')}`);
    console.log('ALL MAYOR CROWN & SELF-VOTE LIVE E2E CHECKS PASSED!');
    console.log(JSON.stringify({ preElection, afterSelfPick, afterSelfConfirm, mayorDaySelfVote, femaleChiefInfo, nightChiefInfo, successionCheck, standingCheck }, null, 2));
  } finally {
    await browser.close();
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
