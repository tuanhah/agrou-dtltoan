import { chromium } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const baseUrl = process.argv[2] || 'http://127.0.0.1:4173';
const outDir =
  process.argv[3] ||
  'C:/Users/dayla/.gemini/antigravity/brain/6f5a1c96-25b6-4379-baeb-d4f0c24c8ef7/scratch';

fs.mkdirSync(outDir, { recursive: true });

function assert(cond, msg) {
  if (!cond) throw new Error(`ASSERTION FAILED: ${msg}`);
}

const browser = await chromium.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox'],
});

const errors = [];
const failedRequests = [];

function attachListeners(page, tag) {
  page.on('pageerror', (e) => errors.push(`[${tag}] pageerror: ${e.message}`));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`[${tag}] console.error: ${msg.text()}`);
  });
  page.on('response', (res) => {
    if (res.status() >= 400) {
      failedRequests.push(`[${tag}] ${res.status()} ${res.url()}`);
    }
  });
}

try {
  // =========================================================================
  // PART 1: Preload, All 32 Poses (8 Dirs × 2 Postures × 2 Genders),
  //         Voting HUD V2 Private Selection (Dũng->Hà, Chi, Minh; Bình->Minh),
  //         Standing Map Click, Dynamic Moving Target, Resize, Cancel & Reduced Motion
  // =========================================================================
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await ctx.newPage();
  attachListeners(page, 'main');

  await page.goto(`${baseUrl}/?devPreview=1&char=female`, { waitUntil: 'networkidle' });
  await page.waitForFunction(() => Boolean(window.__PLAYGROUND_SCENE__?.pointTarget), undefined, {
    timeout: 15000,
  });
  await page.waitForTimeout(500);

  // 1. Verify all 32 Point Target V1 textures loaded alongside 82 male + 78 female textures
  const texCheck = await page.evaluate(() => {
    const keys = window.__PLAYGROUND_SCENE__.textures.getTextureKeys();
    return {
      pointV1Count: keys.filter((k) => k.startsWith('point_v1_')).length,
      malePointCount: keys.filter((k) => k.startsWith('point_v1_male_')).length,
      femalePointCount: keys.filter((k) => k.startsWith('point_v1_female_')).length,
      maleV3Count: keys.filter((k) => k.startsWith('sprite_default-male_')).length,
      femaleV1Count: keys.filter((k) => k.startsWith('sprite_default-female_')).length,
    };
  });
  console.log('1. TEXTURE LOAD CHECK:', JSON.stringify(texCheck));
  assert(texCheck.pointV1Count === 32, `Expected 32 point_v1 textures, got ${texCheck.pointV1Count}`);
  assert(texCheck.malePointCount === 16 && texCheck.femalePointCount === 16, 'Expected 16 male + 16 female pointing textures');

  // 2. Voting HUD V2 Private Directional Pointing: Dũng (Female, 6 o'clock) selects Hà (North), Chi (NW), Minh (NE)
  await page.click('#btn-open-voting-v2');
  await page.waitForFunction(
    () => !document.querySelector('#vhud-layer')?.classList.contains('hidden'),
    undefined,
    { timeout: 8000 }
  );
  await page.waitForTimeout(450);

  // Capture Dũng's baseline seat position & Hà's baseline vote count (0)
  const beforeSelectHa = await page.evaluate(() => {
    const sc = window.__PLAYGROUND_SCENE__;
    const haRow = document.querySelector('.vhud-row[data-target-id="vote_p5"] .vhud-row-count')?.textContent;
    return {
      x: sc.player.x,
      y: sc.player.y,
      seatId: sc.player.seatId,
      isSeated: sc.player.stateMachine.isSeated,
      haVotesText: haRow,
      sfxCount: sc.vfx.sfx.roleEffectsAudio.getPlaybackHistory().length,
    };
  });

  // Click Hà row -> local private pointing ONLY (must NOT submit vote yet!)
  await page.click('.vhud-row[data-target-id="vote_p5"]');
  await page.waitForFunction(
    () => window.__PLAYGROUND_SCENE__.pointTarget.getState().direction === 'north',
    undefined,
    { timeout: 6000 }
  );
  await page.waitForTimeout(350);

  const selectHa = await page.evaluate(() => {
    const sc = window.__PLAYGROUND_SCENE__;
    const pt = sc.pointTarget.getState();
    const tel = sc.player.getV3Body().getTelemetry();
    const haRow = document.querySelector('.vhud-row[data-target-id="vote_p5"] .vhud-row-count')?.textContent;
    const confirmEnabled = !(document.querySelector('#vhud-confirm-btn')).disabled;
    const snap = sc.player.toPlayerStateSnapshot();
    return {
      x: sc.player.x,
      y: sc.player.y,
      seatId: sc.player.seatId,
      isSeated: sc.player.stateMachine.isSeated,
      pt,
      tel,
      haVotesText: haRow,
      confirmEnabled,
      replicatedAnim: snap.animation,
      replicatedTargetId: snap.targetPlayerId,
      sfxCount: sc.vfx.sfx.roleEffectsAudio.getPlaybackHistory().length,
    };
  });
  console.log('2a. DŨNG SELECTS HÀ (NORTH):', JSON.stringify(selectHa));
  assert(selectHa.x === beforeSelectHa.x && selectHa.y === beforeSelectHa.y, 'Seated character must NOT move or shift collider');
  assert(selectHa.isSeated && selectHa.seatId === beforeSelectHa.seatId, 'Seated character must stay seated on stool');
  assert(selectHa.tel.textureKey === 'point_v1_female_seated_north', `Expected female_seated_north, got ${selectHa.tel.textureKey}`);
  assert(selectHa.haVotesText === beforeSelectHa.haVotesText, 'Selecting target must NOT submit vote before Confirm');
  assert(selectHa.confirmEnabled === true, 'Confirm button should enable on pending target');
  assert(selectHa.replicatedAnim !== 'pointing' && selectHa.replicatedTargetId === null, 'Private vote selection must NEVER leak into replicated snapshot');
  assert(selectHa.pt.active && selectHa.pt.direction === 'north', 'Point target state must report active north pointing');
  assert(selectHa.sfxCount > beforeSelectHa.sfxCount, 'Selection sound must trigger once on target selection');
  await page.screenshot({ path: path.join(outDir, 'pt_01_female_dung_selects_ha_north.png') });

  // Select diagonal target Chi (Northwest)
  await page.click('.vhud-row[data-target-id="vote_p3"]');
  await page.waitForFunction(
    () => window.__PLAYGROUND_SCENE__.pointTarget.getState().direction === 'northwest',
    undefined,
    { timeout: 6000 }
  );
  await page.waitForTimeout(300);
  const selectChi = await page.evaluate(() => ({
    pt: window.__PLAYGROUND_SCENE__.pointTarget.getState(),
    tex: window.__PLAYGROUND_SCENE__.player.getV3Body().getTelemetry().textureKey,
  }));
  console.log('2b. DŨNG SELECTS CHI (NORTHWEST):', JSON.stringify(selectChi));
  assert(selectChi.tex === 'point_v1_female_seated_northwest', `Expected northwest, got ${selectChi.tex}`);
  await page.screenshot({ path: path.join(outDir, 'pt_02_female_dung_selects_chi_northwest.png') });

  // Select diagonal target Minh (Northeast)
  await page.click('.vhud-row[data-target-id="vote_p7"]');
  await page.waitForFunction(
    () => window.__PLAYGROUND_SCENE__.pointTarget.getState().direction === 'northeast',
    undefined,
    { timeout: 6000 }
  );
  await page.waitForTimeout(300);
  const selectMinh = await page.evaluate(() => ({
    pt: window.__PLAYGROUND_SCENE__.pointTarget.getState(),
    tex: window.__PLAYGROUND_SCENE__.player.getV3Body().getTelemetry().textureKey,
  }));
  console.log('2c. DŨNG SELECTS MINH (NORTHEAST):', JSON.stringify(selectMinh));
  assert(selectMinh.tex === 'point_v1_female_seated_northeast', `Expected northeast, got ${selectMinh.tex}`);
  await page.screenshot({ path: path.join(outDir, 'pt_03_female_dung_selects_minh_northeast.png') });

  // Confirm dashed targeting line toggle controls are removed
  const lineToggleRemoved = await page.evaluate(
    () => !document.querySelector('#vhud-line-toggle') && !document.querySelector('#btn-point-line-toggle')
  );
  assert(lineToggleRemoved === true, 'Dashed targeting line toggle UI should be removed');

  // Switch DEV perspective to Bình (Male at 9 o'clock) -> verify Dũng's private pointing clears completely,
  // and Bình selecting Minh (3 o'clock) points strictly EAST!
  await page.selectOption('#vhud-dev-viewer-select', 'vote_p2');
  await page.waitForTimeout(300);
  const dungHiddenOnBinhView = await page.evaluate(() => {
    const sc = window.__PLAYGROUND_SCENE__;
    return {
      dungOverride: sc.player.getV3Body().getTelemetry().isLocalPointOverride,
      dungTex: sc.player.getV3Body().getTelemetry().textureKey,
    };
  });
  console.log('2d. PRIVACY ON DEV VIEWER SWITCH (BÌNH):', JSON.stringify(dungHiddenOnBinhView));
  assert(dungHiddenOnBinhView.dungOverride === false, 'Other viewer MUST NOT see Dũng private pointing override');

  // Bình (Male at 9 o'clock) selects Minh (3 o'clock) -> East across the fire!
  await page.click('.vhud-row[data-target-id="vote_p7"]');
  await page.waitForFunction(
    () => window.__PLAYGROUND_SCENE__.pointTarget.getState().direction === 'east',
    undefined,
    { timeout: 6000 }
  );
  await page.waitForTimeout(300);
  const binhSelectsMinh = await page.evaluate(() => {
    const sc = window.__PLAYGROUND_SCENE__;
    const binh = sc.findActorById('vote_p2');
    return {
      pt: sc.pointTarget.getState(),
      binhTex: binh?.getV3Body().getTelemetry().textureKey,
      binhGender: binh?.characterId,
    };
  });
  console.log('2e. BÌNH (MALE) SELECTS MINH (EAST):', JSON.stringify(binhSelectsMinh));
  assert(binhSelectsMinh.binhTex === 'point_v1_male_seated_east', `Expected male_seated_east, got ${binhSelectsMinh.binhTex}`);
  await page.screenshot({ path: path.join(outDir, 'pt_04_male_binh_selects_minh_east.png') });

  // Cancel selection on Bình -> restores ordinary seated pose cleanly
  await page.click('#vhud-cancel-pick-btn');
  await page.waitForTimeout(250);
  const afterCancelVote = await page.evaluate(() => {
    const sc = window.__PLAYGROUND_SCENE__;
    const binh = sc.findActorById('vote_p2');
    return {
      active: sc.pointTarget.getState().active,
      binhOverride: binh?.getV3Body().getTelemetry().isLocalPointOverride,
      binhTex: binh?.getV3Body().getTelemetry().textureKey,
    };
  });
  console.log('2f. AFTER CANCEL SELECTION:', JSON.stringify(afterCancelVote));
  assert(!afterCancelVote.active || afterCancelVote.binhOverride === false, 'Bình should restore normal seated pose on cancel');

  // Exit Voting HUD V2 cleanly
  await page.evaluate(() => {
    window.__VOTING_HUD_V2__?.destroy?.();
    const sc = window.__PLAYGROUND_SCENE__;
    sc.setWerewolfPreviewPhase('off');
    sc.resetPlayer();
  });
  await page.waitForTimeout(350);

  // 3. Exhaustive check of ALL 8 directions × 2 postures × 2 genders (32 poses) + resize invariance
  const all32Check = await page.evaluate(() => {
    const sc = window.__PLAYGROUND_SCENE__;
    const dirs = ['east', 'southeast', 'south', 'southwest', 'west', 'northwest', 'north', 'northeast'];
    const tested = [];
    // Spawn a test target dummy we can reposition around the actor at exact 45-degree angles
    sc.setV3PreviewTargetDummy('east');
    const dummy = sc.findActorById('v3_target_dummy');

    for (const charId of ['male', 'female']) {
      sc.selectCharacter(charId);
      for (const posture of ['standing', 'seated']) {
        if (posture === 'seated') {
          sc.player.stateMachine.transition('SITTING', { animation: 'seated_idle', force: true });
          sc.player.seatId = 'seat_test';
        } else {
          sc.player.seatId = null;
          sc.player.stateMachine.transition('IDLE', { animation: 'idle', force: true });
        }
        sc.player.setPosition(640, 480);

        for (let i = 0; i < dirs.length; i++) {
          const rad = (i * Math.PI) / 4;
          dummy.setPosition(640 + Math.cos(rad) * 160, 480 + Math.sin(rad) * 160);
          sc.selectLocalPointTarget(dummy.playerId, { source: 'playground', playSound: false });
          sc.pointTarget.update(16);
          const st = sc.pointTarget.getState();
          const tel = sc.player.getV3Body().getTelemetry();
          const expectedKey = `point_v1_${charId}_${posture}_${dirs[i]}`;
          if (tel.textureKey !== expectedKey || st.direction !== dirs[i]) {
            return { ok: false, expectedKey, actualKey: tel.textureKey, dir: st.direction };
          }
          tested.push(expectedKey);
        }
      }
    }

    sc.clearLocalPointTarget();
    sc.player.seatId = null;
    sc.player.stateMachine.transition('IDLE', { animation: 'idle', force: true });
    sc.setV3PreviewTargetDummy(null);
    return { ok: true, count: tested.length, uniqueCount: new Set(tested).size };
  });
  console.log('3. ALL 32 LIVE POSES (8 DIR × 2 POSTURE × 2 GENDER):', JSON.stringify(all32Check));
  assert(all32Check.ok && all32Check.uniqueCount === 32, `Expected 32 unique live poses, got ${JSON.stringify(all32Check)}`);

  // 4. Test standing click/tap on map, moving target auto-direction update, Reduced Motion, Resize, & Esc cancel
  await page.evaluate(() => {
    const sc = window.__PLAYGROUND_SCENE__;
    sc.selectCharacter('female');
    sc.resetPlayer();
    sc.player.setPosition(340, 460);
    sc.setV3PreviewTargetDummy('east');
    const dummy = sc.findActorById('v3_target_dummy');
    dummy.setPosition(470, 560); // Southeast of Female!
  });
  await page.waitForTimeout(250);
  // Click directly on the target character's canvas coordinates!
  const dummyScreenPt = await page.evaluate(() => {
    const sc = window.__PLAYGROUND_SCENE__;
    const dummy = sc.findActorById('v3_target_dummy');
    const cam = sc.cameras.main;
    const rect = sc.game.canvas.getBoundingClientRect();
    const cx = cam.scrollX + cam.width * 0.5;
    const cy = cam.scrollY + cam.height * 0.5;
    return {
      x: rect.left + cam.width * 0.5 + (dummy.x - cx) * cam.zoom,
      y: rect.top + cam.height * 0.5 + (dummy.y - 45 - cy) * cam.zoom,
    };
  });
  await page.mouse.click(dummyScreenPt.x, dummyScreenPt.y);
  await page.waitForFunction(
    () => window.__PLAYGROUND_SCENE__.pointTarget.getState().direction === 'southeast',
    undefined,
    { timeout: 6000 }
  );
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(outDir, 'pt_05_standing_female_clicks_target_southeast.png') });

  // Switch to Male standing, move target to West & resize viewport -> verify automatic direction update!
  await page.setViewportSize({ width: 960, height: 540 });
  await page.evaluate(() => {
    const sc = window.__PLAYGROUND_SCENE__;
    sc.selectCharacter('male');
    sc.setReducedMotion(true);
    const dummy = sc.findActorById('v3_target_dummy');
    dummy.setPosition(210, 462); // West of Male!
  });
  await page.waitForFunction(
    () => window.__PLAYGROUND_SCENE__.player.getV3Body().getTelemetry().textureKey === 'point_v1_male_standing_west',
    undefined,
    { timeout: 6000 }
  );
  await page.waitForTimeout(250);
  await page.screenshot({ path: path.join(outDir, 'pt_06_standing_male_target_moves_west.png') });

  // Press Escape -> clears selection & restores ordinary idle pose!
  await page.keyboard.press('Escape');
  await page.waitForFunction(
    () => !window.__PLAYGROUND_SCENE__.pointTarget.getState().active,
    undefined,
    { timeout: 6000 }
  );
  const afterEsc = await page.evaluate(() => window.__PLAYGROUND_SCENE__.player.getV3Body().getTelemetry());
  console.log('4. AFTER ESC RESTORE:', JSON.stringify(afterEsc));
  assert(!afterEsc.isLocalPointOverride && afterEsc.textureKey.startsWith('sprite_default-male_idle_'), 'Esc must restore original idle pose');

  await ctx.close();

  // =========================================================================
  // PART 2: Live Two-Client Multiplayer Privacy & Auto-Tracking Proof
  // =========================================================================
  const mpCtx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const clientA = await mpCtx.newPage();
  const clientB = await mpCtx.newPage();
  attachListeners(clientA, 'clientA');
  attachListeners(clientB, 'clientB');

  await clientA.goto(`${baseUrl}/?mpRoom=pt_privacy_mp&playerId=player_001&name=Dũng&char=female&x=310&y=490`, {
    waitUntil: 'networkidle',
  });
  await clientB.goto(`${baseUrl}/?mpRoom=pt_privacy_mp&playerId=player_002&name=Hà&char=male&x=435&y=400`, {
    waitUntil: 'networkidle',
  });
  await clientA.waitForFunction(() => window.__PLAYGROUND_SCENE__?.remotePlayers?.has('player_002'), undefined, {
    timeout: 12000,
  });
  await clientB.waitForFunction(() => window.__PLAYGROUND_SCENE__?.remotePlayers?.has('player_001'), undefined, {
    timeout: 12000,
  });
  await clientA.click('#btn-toggle-panel');
  await clientB.click('#btn-toggle-panel');
  await clientA.waitForTimeout(300);

  // Client A (Dũng, Female) privately selects Client B (Hà, Male at Northeast)
  await clientA.bringToFront();
  await clientA.evaluate(() => {
    window.__PLAYGROUND_SCENE__.selectLocalPointTarget('player_002', {
      actorId: 'player_001',
      source: 'playground',
      playSound: true,
      viewerId: 'player_001',
    });
  });
  await clientA.waitForFunction(
    () => window.__PLAYGROUND_SCENE__.player.getV3Body().getTelemetry().textureKey === 'point_v1_female_standing_northeast',
    undefined,
    { timeout: 6000 }
  );
  await clientA.waitForTimeout(350);
  await clientA.screenshot({ path: path.join(outDir, 'pt_07_mp_clientA_private_pointing.png') });

  // Switch to Client B -> verify ZERO private pointing leak on Client B!
  await clientB.bringToFront();
  await clientB.waitForTimeout(350);
  const privacyProof = await Promise.all([
    clientA.evaluate(() => ({
      localTel: window.__PLAYGROUND_SCENE__.player.getV3Body().getTelemetry(),
      localPt: window.__PLAYGROUND_SCENE__.pointTarget.getState(),
      netOut: window.__PLAYGROUND_SCENE__.network.getAllPlayerStates().find((p) => p.playerId === 'player_001'),
    })),
    clientB.evaluate(() => {
      const sc = window.__PLAYGROUND_SCENE__;
      const remoteA = sc.remotePlayers.get('player_001');
      return {
        remoteATel: remoteA?.getV3Body().getTelemetry(),
        clientBPtActive: sc.pointTarget.getState().active,
        netReceivedA: sc.network.getAllPlayerStates().find((p) => p.playerId === 'player_001'),
      };
    }),
  ]);
  console.log('5. TWO-CLIENT PRIVACY PROOF:', JSON.stringify(privacyProof));
  assert(privacyProof[0].localTel.textureKey === 'point_v1_female_standing_northeast', 'Client A must see own private pointing pose');
  assert(privacyProof[0].localPt.active === true, 'Client A must see own private target line/ring');
  assert(privacyProof[1].remoteATel?.isLocalPointOverride === false, 'Client B MUST NOT see Client A private pointing override');
  assert(!privacyProof[1].remoteATel?.textureKey.startsWith('point_v1_'), 'Client B MUST see ordinary idle sprite for Client A');
  assert(privacyProof[1].clientBPtActive === false, 'Client B MUST NOT see any private ring/line/chevron');
  assert(privacyProof[1].netReceivedA?.targetPlayerId === null, 'Network payload MUST NOT leak private targetPlayerId');
  await clientB.screenshot({ path: path.join(outDir, 'pt_08_mp_clientB_sees_ordinary_idle_privacy_proof.png') });

  // Move Client B to Southwest of Client A -> verify Client A automatically updates direction to southwest!
  await clientB.evaluate(() => {
    const sc = window.__PLAYGROUND_SCENE__;
    sc.player.setPosition(230, 560);
  });
  await clientA.bringToFront();
  await clientA.waitForFunction(
    () => window.__PLAYGROUND_SCENE__.player.getV3Body().getTelemetry().textureKey === 'point_v1_female_standing_southwest',
    undefined,
    { timeout: 8000 }
  );
  const afterTargetMoved = await clientA.evaluate(() => window.__PLAYGROUND_SCENE__.pointTarget.getState());
  console.log('6. AUTO-UPDATE ON MOVING REMOTE TARGET:', JSON.stringify(afterTargetMoved));
  assert(afterTargetMoved.direction === 'southwest', 'Client A must automatically turn southwest as Client B moves');

  // Disconnect Client B -> Client A's selection clears automatically and restores idle!
  await clientB.evaluate(() => window.__PLAYGROUND_SCENE__.network.disconnect());
  await clientA.waitForFunction(
    () => !window.__PLAYGROUND_SCENE__.pointTarget.getState().active,
    undefined,
    { timeout: 8000 }
  );
  const afterDisconnect = await clientA.evaluate(() => window.__PLAYGROUND_SCENE__.player.getV3Body().getTelemetry());
  console.log('7. AUTO-CLEAR ON TARGET DISCONNECT:', JSON.stringify(afterDisconnect));
  assert(!afterDisconnect.isLocalPointOverride && afterDisconnect.textureKey.startsWith('sprite_default-female_idle_'), 'Disconnect must restore original pose');

  await mpCtx.close();

  console.log('TOTAL ERRORS:', errors.length, errors);
  console.log('FAILED REQUESTS:', failedRequests.length, failedRequests);
  assert(errors.length === 0, `Runtime errors detected: ${errors.join('; ')}`);
  assert(failedRequests.length === 0, `Failed HTTP requests: ${failedRequests.join('; ')}`);
  console.log('ALL POINT TARGET V1 LIVE GAME TESTS PASSED!');
} finally {
  await browser.close();
}
