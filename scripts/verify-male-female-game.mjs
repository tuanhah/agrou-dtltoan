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
  // PART 1: Single-Client Deep Functional & Visual Verification (Male + Female)
  // =========================================================================
  const ctx1 = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await ctx1.newPage();
  attachListeners(page, 'main');

  await page.goto(`${baseUrl}/?devPreview=1`, { waitUntil: 'networkidle' });
  await page.waitForFunction(() => Boolean(window.__PLAYGROUND_SCENE__?.player), undefined, { timeout: 15000 });
  await page.waitForTimeout(800);

  // 1. Verify BOTH 78-frame packs preloaded with collision-free namespaced keys
  const preloadStats = await page.evaluate(() => {
    const sc = window.__PLAYGROUND_SCENE__;
    const keys = sc.textures.getTextureKeys();
    const maleKeys = keys.filter((k) => k.startsWith('sprite_default-male_'));
    const femaleKeys = keys.filter((k) => k.startsWith('sprite_default-female_'));
    return {
      maleCount: maleKeys.length,
      femaleCount: femaleKeys.length,
      initialChar: sc.player.characterId,
      initialAppearance: sc.player.getAppearanceId(),
      initialUsingV3: sc.player.isUsingSpriteV3(),
      miniRosterChars: Array.from(document.querySelectorAll('.mini-char-card')).map((el) =>
        el.getAttribute('data-char')
      ),
    };
  });
  console.log('1. PRELOAD & ROSTER:', JSON.stringify(preloadStats));
  assert(preloadStats.maleCount === 82, `Expected 82 male textures (78 + 4 directional chair), got ${preloadStats.maleCount}`);
  assert(preloadStats.femaleCount === 78, `Expected 78 female textures, got ${preloadStats.femaleCount}`);
  assert(preloadStats.miniRosterChars.includes('male') && preloadStats.miniRosterChars.includes('female'), 'Mini roster must show both male and female');

  // 2. Select Default Female via UI card and verify appearance + HUD + JSON sync
  await page.click('.mini-char-card[data-char="female"]');
  await page.waitForFunction(
    () => document.querySelector('#hud-json')?.textContent?.includes('"default-female"'),
    undefined,
    { timeout: 6000 }
  );
  const femaleSelectStats = await page.evaluate(() => {
    const sc = window.__PLAYGROUND_SCENE__;
    const t = sc.player.getV3Body().getTelemetry();
    return {
      characterId: sc.player.characterId,
      appearanceId: sc.player.getAppearanceId(),
      isUsingSpriteV3: sc.player.isUsingSpriteV3(),
      hudChar: document.querySelector('#hud-char')?.textContent,
      telemetry: t,
      jsonText: document.querySelector('#hud-json')?.textContent,
    };
  });
  console.log('2. FEMALE SELECTED:', JSON.stringify({ ...femaleSelectStats, jsonText: undefined }));
  assert(femaleSelectStats.characterId === 'female', 'Player characterId should be female');
  assert(femaleSelectStats.appearanceId === 'default-female', 'Player appearanceId should be default-female');
  assert(femaleSelectStats.isUsingSpriteV3 === true, 'Female should use full-body SpriteV3Body');
  assert(femaleSelectStats.telemetry.textureKey.startsWith('sprite_default-female_'), 'Texture key must use female namespace');
  assert(femaleSelectStats.jsonText?.includes('"default-female"'), 'HUD JSON must display appearanceId default-female');
  await page.screenshot({ path: path.join(outDir, '01_female_selected_ui.png') });

  // Collapse right panel for clear world captures
  await page.click('#btn-toggle-panel');
  await page.waitForTimeout(300);

  // 3. Verify identical movement speeds & all 4 directions (East, West, South, North) for Female vs Male
  async function measureMovement(charId) {
    await page.evaluate((cid) => {
      const sc = window.__PLAYGROUND_SCENE__;
      sc.selectCharacter(cid);
      sc.resetPlayer();
      sc.player.setPosition(300, 480);
    }, charId);
    await page.waitForTimeout(150);

    // Run East (Shift + D) — wait until acceleration crosses into RUN state cleanly under SwiftShader
    const startX = await page.evaluate(() => window.__PLAYGROUND_SCENE__.player.x);
    await page.keyboard.down('Shift');
    await page.keyboard.down('KeyD');
    await page.waitForFunction(
      () => window.__PLAYGROUND_SCENE__.player.getState() === 'RUN' &&
        window.__PLAYGROUND_SCENE__.player.getV3Body().getTelemetry().frameId.startsWith('run_east_'),
      undefined,
      { timeout: 8000 }
    );
    await page.waitForTimeout(300);
    const runEast = await page.evaluate(() => {
      const sc = window.__PLAYGROUND_SCENE__;
      return {
        x: sc.player.x,
        y: sc.player.y,
        vx: Math.round(sc.playerController.vx),
        walkSpeed: sc.playerController.config.walkSpeed,
        runSpeed: sc.playerController.config.runSpeed,
        radius: sc.player.collisionRadius,
        t: sc.player.getV3Body().getTelemetry(),
      };
    });
    await page.keyboard.up('KeyD');
    await page.keyboard.up('Shift');
    await page.waitForFunction(
      () => window.__PLAYGROUND_SCENE__.player.getState() === 'IDLE',
      undefined,
      { timeout: 8000 }
    );
    const stopEast = await page.evaluate(() => window.__PLAYGROUND_SCENE__.player.getV3Body().getTelemetry());

    // Walk West (A)
    await page.keyboard.down('KeyA');
    await page.waitForFunction(
      () => window.__PLAYGROUND_SCENE__.player.getV3Body().getTelemetry().frameId.startsWith('walk_west_'),
      undefined,
      { timeout: 8000 }
    );
    const walkWest = await page.evaluate(() => window.__PLAYGROUND_SCENE__.player.getV3Body().getTelemetry());
    await page.keyboard.up('KeyA');
    await page.waitForFunction(() => window.__PLAYGROUND_SCENE__.player.getState() === 'IDLE', undefined, { timeout: 8000 });

    // Walk South (S)
    await page.keyboard.down('KeyS');
    await page.waitForFunction(
      () => window.__PLAYGROUND_SCENE__.player.getV3Body().getTelemetry().frameId.startsWith('walk_south_'),
      undefined,
      { timeout: 8000 }
    );
    const walkSouth = await page.evaluate(() => window.__PLAYGROUND_SCENE__.player.getV3Body().getTelemetry());
    await page.keyboard.up('KeyS');
    await page.waitForFunction(() => window.__PLAYGROUND_SCENE__.player.getState() === 'IDLE', undefined, { timeout: 8000 });

    // Walk North (W)
    await page.keyboard.down('KeyW');
    await page.waitForFunction(
      () => window.__PLAYGROUND_SCENE__.player.getV3Body().getTelemetry().frameId.startsWith('walk_north_'),
      undefined,
      { timeout: 8000 }
    );
    const walkNorth = await page.evaluate(() => window.__PLAYGROUND_SCENE__.player.getV3Body().getTelemetry());
    await page.keyboard.up('KeyW');
    await page.waitForFunction(() => window.__PLAYGROUND_SCENE__.player.getState() === 'IDLE', undefined, { timeout: 8000 });

    return {
      runDx: Math.round(runEast.x - startX),
      vx: runEast.vx,
      walkSpeed: runEast.walkSpeed,
      runSpeed: runEast.runSpeed,
      radius: runEast.radius,
      runEastFrame: runEast.t.frameId,
      runEastTex: runEast.t.textureKey,
      stopEastFrame: stopEast.frameId,
      walkWestFrame: walkWest.frameId,
      walkSouthFrame: walkSouth.frameId,
      walkNorthFrame: walkNorth.frameId,
    };
  }

  const femaleMove = await measureMovement('female');
  const maleMove = await measureMovement('male');
  console.log('3. MOVEMENT PARITY:', JSON.stringify({ femaleMove, maleMove }));
  assert(femaleMove.runEastFrame.startsWith('run_east_'), `Female run east frame: ${femaleMove.runEastFrame}`);
  assert(femaleMove.stopEastFrame === 'idle_east', `Female stop east frame: ${femaleMove.stopEastFrame}`);
  assert(femaleMove.walkWestFrame.startsWith('walk_west_'), `Female walk west frame: ${femaleMove.walkWestFrame}`);
  assert(femaleMove.walkSouthFrame.startsWith('walk_south_'), `Female walk south frame: ${femaleMove.walkSouthFrame}`);
  assert(femaleMove.walkNorthFrame.startsWith('walk_north_'), `Female walk north frame: ${femaleMove.walkNorthFrame}`);
  assert(femaleMove.walkSpeed === maleMove.walkSpeed && femaleMove.runSpeed === maleMove.runSpeed, 'Male & Female must share exact walk/run speeds');
  assert(femaleMove.radius === maleMove.radius, 'Male & Female must share exact collision radius');
  assert(femaleMove.runDx >= 10 && maleMove.runDx >= 10, 'Both characters must move cleanly across ground');
  assert(Math.abs(femaleMove.runDx - maleMove.runDx) <= 8, `Male/Female run distance parity mismatch: ${maleMove.runDx} vs ${femaleMove.runDx}`);

  // 4. Test Female Sitting on Floor (open clearing away from stools), Standing from Floor, Sitting on Stool, and Jumping
  await page.evaluate(() => {
    const sc = window.__PLAYGROUND_SCENE__;
    sc.selectCharacter('female');
    sc.resetPlayer();
    sc.player.setPosition(270, 486);
    sc.togglePlayerSit();
  });
  await page.waitForFunction(
    () => window.__PLAYGROUND_SCENE__.player.getV3Body().getTelemetry().frameId.startsWith('floor_'),
    undefined,
    { timeout: 8000 }
  );
  const floorSit = await page.evaluate(() => {
    const sc = window.__PLAYGROUND_SCENE__;
    return {
      state: sc.player.getState(),
      isOnFloor: sc.player.stateMachine.isOnFloor,
      canMove: sc.player.stateMachine.canMove(),
      t: sc.player.getV3Body().getTelemetry(),
    };
  });
  await page.screenshot({ path: path.join(outDir, '02_female_floor_sit.png') });
  console.log('4a. FEMALE FLOOR SIT:', JSON.stringify(floorSit));
  assert(floorSit.isOnFloor && !floorSit.canMove && floorSit.t.frameId.startsWith('floor_'), 'Female floor sit failed');

  // Stand up from floor
  await page.evaluate(() => window.__PLAYGROUND_SCENE__.togglePlayerSit());
  await page.waitForFunction(
    () => window.__PLAYGROUND_SCENE__.player.getState() === 'IDLE',
    undefined,
    { timeout: 8000 }
  );
  const afterStandFloor = await page.evaluate(() => ({
    state: window.__PLAYGROUND_SCENE__.player.getState(),
    canMove: window.__PLAYGROUND_SCENE__.player.stateMachine.canMove(),
    frame: window.__PLAYGROUND_SCENE__.player.getV3Body().getTelemetry().frameId,
  }));
  console.log('4b. STAND FROM FLOOR:', JSON.stringify(afterStandFloor));
  assert(afterStandFloor.state === 'IDLE' && afterStandFloor.canMove, 'Stand from floor did not return to IDLE');

  // Chair sit on campfire bench #10
  await page.evaluate(() => {
    const sc = window.__PLAYGROUND_SCENE__;
    sc.player.setPosition(398, 482);
    sc.interactionManager.trySitInSpecificSeat(sc.player, 'seat_10');
  });
  await page.waitForFunction(
    () => window.__PLAYGROUND_SCENE__.player.getV3Body().getTelemetry().frameId.startsWith('chair_'),
    undefined,
    { timeout: 10000 }
  );
  const chairSit = await page.evaluate(() => {
    const sc = window.__PLAYGROUND_SCENE__;
    return {
      state: sc.player.getState(),
      seatId: sc.player.seatId,
      canMove: sc.player.stateMachine.canMove(),
      t: sc.player.getV3Body().getTelemetry(),
    };
  });
  await page.screenshot({ path: path.join(outDir, '03_female_chair_sit.png') });
  console.log('4c. FEMALE CHAIR SIT:', JSON.stringify(chairSit));
  assert(chairSit.seatId === 'seat_10' && !chairSit.canMove && chairSit.t.frameId.startsWith('chair_'), 'Female chair sit failed');

  // Jump test: verify physics Y stays constant while visualLiftPx > 0
  const jumpBeforeY = await page.evaluate(() => {
    const sc = window.__PLAYGROUND_SCENE__;
    sc.resetPlayer();
    sc.player.setPosition(326, 488);
    sc.player.startJump();
    return sc.player.y;
  });
  await page.waitForFunction(
    () => {
      const t = window.__PLAYGROUND_SCENE__.player.getV3Body().getTelemetry();
      return t.frameId.includes('jump_') && t.visualLiftPx > 10;
    },
    undefined,
    { timeout: 8000 }
  );
  const jumpMid = await page.evaluate(() => {
    const sc = window.__PLAYGROUND_SCENE__;
    return { y: sc.player.y, t: sc.player.getV3Body().getTelemetry() };
  });
  await page.screenshot({ path: path.join(outDir, '04_female_jump_midair.png') });
  console.log('4d. FEMALE JUMP:', JSON.stringify({ jumpBeforeY, jumpMid }));
  assert(jumpMid.y === jumpBeforeY, 'Jump must not modify physics Y');
  assert(jumpMid.t.frameId.includes('jump_') && jumpMid.t.visualLiftPx > 5, 'Jump must apply visualLiftPx');
  await page.waitForFunction(() => window.__PLAYGROUND_SCENE__.player.getState() === 'IDLE', undefined, { timeout: 8000 });

  // 5. Dev Preview Panel: Side-by-Side Male V3 + Female V1 Parity across ALL 14 actions!
  await page.click('#btn-open-male-v3');
  await page.waitForTimeout(300);
  await page.click('[data-v3-appearance="default-female"]');
  await page.check('#v3-compare-both');
  await page.waitForTimeout(300);

  // Heart side-by-side targeting East (Right) -> wait for actual release pose + heart particles!
  await page.click('[data-v3-act="heart"]');
  await page.waitForFunction(
    () => window.__PLAYGROUND_SCENE__.player.getV3Body().getTelemetry().frameId === 'heart_east_release',
    undefined,
    { timeout: 8000 }
  );
  await page.waitForTimeout(250);
  await page.screenshot({ path: path.join(outDir, '05_side_by_side_heart_east.png') });

  // Point side-by-side targeting West (Left) -> wait for actual point hold pose!
  await page.click('[data-v3-act="point"]');
  await page.selectOption('#v3-target', 'west');
  await page.waitForFunction(
    () => window.__PLAYGROUND_SCENE__.player.getV3Body().getTelemetry().frameId === 'point_west_hold',
    undefined,
    { timeout: 8000 }
  );
  await page.screenshot({ path: path.join(outDir, '06_side_by_side_point_west.png') });

  // Verify ALL remaining actions on both Male & Female simultaneously
  const devEmoteResults = {};
  for (const act of ['like', 'dislike', 'think', 'vote', 'surprised', 'walk', 'run', 'chair', 'floor', 'stand', 'jump', 'idle']) {
    await page.click(`[data-v3-act="${act}"]`);
    if (act === 'vote') {
      await page.waitForFunction(
        () => window.__PLAYGROUND_SCENE__.player.getV3Body().getTelemetry().frameId.startsWith('vote_'),
        undefined,
        { timeout: 8000 }
      );
    } else if (act === 'surprised') {
      await page.waitForFunction(
        () => window.__PLAYGROUND_SCENE__.player.getV3Body().getTelemetry().frameId.startsWith('surprised_'),
        undefined,
        { timeout: 8000 }
      );
    } else {
      await page.waitForTimeout(260);
    }
    const state = await page.evaluate(() => {
      const sc = window.__PLAYGROUND_SCENE__;
      return {
        female: sc.player.getV3Body().getTelemetry(),
        male: sc.getV3ParityPartner()?.getV3Body().getTelemetry(),
      };
    });
    devEmoteResults[act] = {
      femaleFrame: state.female.frameId,
      femaleKey: state.female.textureKey,
      maleFrame: state.male?.frameId,
      maleKey: state.male?.textureKey,
    };
    assert(state.female.textureKey.startsWith('sprite_default-female_'), `Expected female tex on ${act}`);
    assert(state.male?.textureKey.startsWith('sprite_default-male_'), `Expected male tex on ${act}`);
    if (act === 'vote') {
      await page.screenshot({ path: path.join(outDir, '07_side_by_side_vote.png') });
    } else if (act === 'surprised') {
      await page.screenshot({ path: path.join(outDir, '08_side_by_side_surprised.png') });
    }
  }
  console.log('5. SIDE-BY-SIDE ALL 14 ACTIONS OK:', Object.keys(devEmoteResults).length + 2);
  await page.click('#v3-close');
  await page.waitForTimeout(300);

  // 6. 12-Player Campfire Seated (6 Male V3 + 6 Female V1) + Voting HUD V2 + Role Skill VFX
  await page.evaluate(() => window.__PLAYGROUND_SCENE__.populateTwelveSeatedPreview(true));
  await page.waitForTimeout(500);
  const campfireCast = await page.evaluate(() => {
    const sc = window.__PLAYGROUND_SCENE__;
    const actors = sc.getRolePreviewActors();
    return actors.map((a) => ({
      id: a.playerId,
      char: a.characterId,
      appearance: a.getAppearanceId(),
      v3: a.isUsingSpriteV3(),
      frame: a.getV3Body().getTelemetry().frameId,
    }));
  });
  const maleSeated = campfireCast.filter((a) => a.char === 'male').length;
  const femaleSeated = campfireCast.filter((a) => a.char === 'female').length;
  console.log('6. 12P CAMPFIRE CAST:', { total: campfireCast.length, maleSeated, femaleSeated });
  assert(maleSeated >= 5 && femaleSeated >= 5 && maleSeated + femaleSeated === 12, `Expected balanced Male+Female 12-seat cast, got ${maleSeated}M / ${femaleSeated}F`);
  await page.screenshot({ path: path.join(outDir, '09_12p_male_female_campfire.png') });

  // Open Anonymous Voting HUD V2 Showcase & cast vote -> verify no voter gesture leak!
  await page.click('#btn-open-voting-v2');
  await page.waitForTimeout(700);
  const voteBefore = await page.evaluate(() => {
    const sc = window.__PLAYGROUND_SCENE__;
    return {
      localChar: sc.player.characterId,
      localAnim: sc.player.stateMachine.animation,
      actors: sc.getRolePreviewActors().map((a) => `${a.displayName}:${a.characterId}`),
    };
  });
  await page.click('.vhud-row[data-target-id="vote_p1"]');
  await page.waitForTimeout(350);
  const voteAfter = await page.evaluate(() => {
    const sc = window.__PLAYGROUND_SCENE__;
    return {
      localAnim: sc.player.stateMachine.animation,
      frame: sc.player.getV3Body().getTelemetry().frameId,
      boardVisible: !document.querySelector('#vhud-layer')?.classList.contains('hidden'),
    };
  });
  console.log('7. ANONYMOUS VOTING HUD V2:', JSON.stringify({ voteBefore, voteAfter }));
  assert(voteAfter.boardVisible, 'Voting HUD V2 should be visible');
  assert(voteAfter.localAnim !== 'voting' && !voteAfter.frame.startsWith('vote_'), 'Anonymous vote must NOT trigger public directional vote gesture');
  await page.screenshot({ path: path.join(outDir, '10_voting_hud_male_female.png') });

  // Role skill anchor test: Guard shield & Witch heal between Female (local) and Male target
  await page.evaluate(() => {
    const sc = window.__PLAYGROUND_SCENE__;
    window.__VOTING_HUD_V2__?.destroy?.();
    sc.previewRoleAbility('witch_heal', ['vote_p2'], 'protected', 'night');
  });
  await page.waitForTimeout(950);
  await page.screenshot({ path: path.join(outDir, '11_role_skill_female_to_male.png') });

  await ctx1.close();

  // =========================================================================
  // PART 2: Real Two-Client Multiplayer Sync & Reconnect Test (Two Tabs!)
  // =========================================================================
  const mpCtx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const clientA = await mpCtx.newPage();
  const clientB = await mpCtx.newPage();
  attachListeners(clientA, 'clientA');
  attachListeners(clientB, 'clientB');

  await clientA.goto(`${baseUrl}/?mpRoom=parity_mp&playerId=player_001&name=Minh&char=male&x=310&y=476`, {
    waitUntil: 'networkidle',
  });
  await clientB.goto(`${baseUrl}/?mpRoom=parity_mp&playerId=player_002&name=Linh&char=female&x=428&y=476`, {
    waitUntil: 'networkidle',
  });
  await clientA.waitForFunction(() => Boolean(window.__PLAYGROUND_SCENE__?.player), undefined, { timeout: 15000 });
  await clientB.waitForFunction(() => Boolean(window.__PLAYGROUND_SCENE__?.player), undefined, { timeout: 15000 });

  // Wait until both clients see each other via BroadcastChannel!
  await clientA.waitForFunction(
    () => window.__PLAYGROUND_SCENE__?.remotePlayers?.has('player_002'),
    undefined,
    { timeout: 10000 }
  );
  await clientB.waitForFunction(
    () => window.__PLAYGROUND_SCENE__?.remotePlayers?.has('player_001'),
    undefined,
    { timeout: 10000 }
  );
  await clientA.click('#btn-toggle-panel');
  await clientB.click('#btn-toggle-panel');
  await clientA.waitForTimeout(400);

  // Client B (Female) sends Heart toward Client A (Male), while Client A sends Like!
  await clientB.bringToFront();
  await clientB.click('.emote-pill[data-slot="2"]'); // Heart targeting Male on the left (West!)
  await clientA.bringToFront();
  await clientA.click('.emote-pill[data-slot="3"]'); // Like
  await clientA.waitForFunction(
    () => window.__PLAYGROUND_SCENE__.remotePlayers.get('player_002')?.getV3Body().getTelemetry().action === 'heart',
    undefined,
    { timeout: 8000 }
  );
  await clientB.bringToFront();
  await clientB.waitForFunction(
    () => window.__PLAYGROUND_SCENE__.remotePlayers.get('player_001')?.getV3Body().getTelemetry().action === 'like',
    undefined,
    { timeout: 8000 }
  );
  await clientA.bringToFront();
  await clientA.waitForTimeout(350);

  const mpSyncState = await Promise.all([
    clientA.evaluate(() => {
      const sc = window.__PLAYGROUND_SCENE__;
      const r = sc.remotePlayers.get('player_002');
      return {
        local: { id: sc.player.playerId, app: sc.player.getAppearanceId(), t: sc.player.getV3Body().getTelemetry() },
        remote: r ? { id: r.playerId, app: r.getAppearanceId(), t: r.getV3Body().getTelemetry() } : null,
      };
    }),
    clientB.evaluate(() => {
      const sc = window.__PLAYGROUND_SCENE__;
      const r = sc.remotePlayers.get('player_001');
      return {
        local: { id: sc.player.playerId, app: sc.player.getAppearanceId(), t: sc.player.getV3Body().getTelemetry() },
        remote: r ? { id: r.playerId, app: r.getAppearanceId(), t: r.getV3Body().getTelemetry() } : null,
      };
    }),
  ]);
  console.log('8. LIVE 2-CLIENT MULTIPLAYER SYNC:', JSON.stringify(mpSyncState));
  assert(mpSyncState[0].local.app === 'default-male', 'Client A local should be default-male');
  assert(mpSyncState[0].remote?.app === 'default-female', 'Client A should see remote Client B as default-female');
  assert(mpSyncState[0].remote?.t.textureKey.startsWith('sprite_default-female_'), 'Client A remote must use female textures');
  assert(mpSyncState[0].remote?.t.action === 'heart', `Client A should see Female heart action, got ${mpSyncState[0].remote?.t.action}`);
  assert(mpSyncState[0].remote?.t.direction === 'west', `Female on right should face west toward Male on left, got ${mpSyncState[0].remote?.t.direction}`);
  assert(mpSyncState[1].local.app === 'default-female', 'Client B local should be default-female');
  assert(mpSyncState[1].remote?.app === 'default-male', 'Client B should see remote Client A as default-male');
  assert(mpSyncState[1].remote?.t.action === 'like', `Client B should see Male like action, got ${mpSyncState[1].remote?.t.action}`);

  await clientA.screenshot({ path: path.join(outDir, '12_multiplayer_clientA_male_sees_female_heart.png') });
  await clientB.screenshot({ path: path.join(outDir, '13_multiplayer_clientB_female_sees_male_like.png') });

  // Test live appearance switch + reconnect recovery across clients!
  await clientB.evaluate(() => window.__PLAYGROUND_SCENE__.selectCharacter('male'));
  await clientA.waitForTimeout(300);
  const afterSwitch = await clientA.evaluate(
    () => window.__PLAYGROUND_SCENE__.remotePlayers.get('player_002')?.getAppearanceId()
  );
  await clientB.evaluate(() => window.__PLAYGROUND_SCENE__.selectCharacter('female'));
  await clientA.waitForTimeout(300);
  await clientB.evaluate(() => window.__PLAYGROUND_SCENE__.reconnectMultiplayer());
  await clientA.waitForFunction(
    () => window.__PLAYGROUND_SCENE__?.remotePlayers?.get('player_002')?.getAppearanceId() === 'default-female',
    undefined,
    { timeout: 8000 }
  );
  const afterReconnect = await clientA.evaluate(() => {
    const r = window.__PLAYGROUND_SCENE__.remotePlayers.get('player_002');
    return { app: r?.getAppearanceId(), tex: r?.getV3Body().getTelemetry().textureKey };
  });
  console.log('9. LIVE SWITCH & RECONNECT:', JSON.stringify({ afterSwitch, afterReconnect }));
  assert(afterSwitch === 'default-male', 'Client A should see Client B switch live to default-male');
  assert(afterReconnect.app === 'default-female', 'Client A should see Client B as default-female after reconnect');
  assert(afterReconnect.tex?.startsWith('sprite_default-female_'), 'Texture must remain female after reconnect');

  await mpCtx.close();

  console.log('TOTAL ERRORS:', errors.length, errors);
  console.log('FAILED REQUESTS:', failedRequests.length, failedRequests);
  assert(errors.length === 0, `Encountered runtime errors: ${errors.join('; ')}`);
  assert(failedRequests.length === 0, `Encountered failed HTTP requests: ${failedRequests.join('; ')}`);
  console.log('ALL LIVE GAME VERIFICATION CHECKS PASSED!');
} finally {
  await browser.close();
}
