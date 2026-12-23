import { chromium } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const baseUrl = process.argv[2] || 'http://127.0.0.1:4173';
const outDir =
  process.argv[3] ||
  'C:/Users/dayla/.gemini/antigravity/brain/6f5a1c96-25b6-4379-baeb-d4f0c24c8ef7/scratch/judgment_v1';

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
  // PART 1: Preload, Real Voting HUD V2 -> Female Elimination (All 6 Phases),
  //         Audio Bus Verification, Non-Overlapping Stage Prop, Post-Phase Return
  // =========================================================================
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await ctx.newPage();
  attachListeners(page, 'main');

  await page.goto(`${baseUrl}/?devPreview=1&char=female`, { waitUntil: 'networkidle' });
  await page.waitForFunction(
    () => Boolean(window.__PLAYGROUND_SCENE__?.judgmentScene && window.__WEREWOLF_ENGINE__),
    undefined,
    { timeout: 15000 }
  );
  await page.waitForTimeout(450);

  // 1. Verify all 13 judgment_v1 textures loaded alongside Male V3, Female V1 & Point Target V1
  const texCounts = await page.evaluate(() => {
    const keys = window.__PLAYGROUND_SCENE__.textures.getTextureKeys();
    return {
      judgmentV1: keys.filter((k) => k.startsWith('judgment_v1_')).length,
      pointV1: keys.filter((k) => k.startsWith('point_v1_')).length,
      maleV3: keys.filter((k) => k.startsWith('sprite_default-male_')).length,
      femaleV1: keys.filter((k) => k.startsWith('sprite_default-female_')).length,
    };
  });
  console.log('1. TEXTURE LOAD CHECK:', JSON.stringify(texCounts));
  assert(texCounts.judgmentV1 === 13, `Expected 13 judgment_v1 textures, got ${texCounts.judgmentV1}`);

  // 2. Open live Voting HUD V2 showcase (Dũng = Female leads with 4 votes!)
  await page.click('#btn-open-voting-v2');
  await page.waitForFunction(
    () => !document.querySelector('#vhud-layer')?.classList.contains('hidden'),
    undefined,
    { timeout: 8000 }
  );
  await page.waitForTimeout(350);

  const beforeVoteResolve = await page.evaluate(() => {
    const sc = window.__PLAYGROUND_SCENE__;
    sc.vfx.sfx.roleEffectsAudio.clearPlaybackHistory();
    return {
      playerX: sc.player.x,
      playerY: sc.player.y,
      seatId: sc.player.seatId,
      baseZoom: sc.cameras.main.zoom,
    };
  });

  // Resolve day vote via real Voting HUD V2 button ("Chốt kết quả")!
  await page.click('#vhud-resolve-btn');
  await page.waitForFunction(
    () => window.__JUDGMENT_SCENE__?.isActive() === true,
    undefined,
    { timeout: 6000 }
  );

  const onJudgmentStart = await page.evaluate(() => {
    const sc = window.__PLAYGROUND_SCENE__;
    const eng = window.__WEREWOLF_ENGINE__;
    const j = sc.judgmentScene.getTelemetry();
    const vhudHidden = document.querySelector('#vhud-layer')?.classList.contains('hidden');
    return {
      serverPhase: eng.getPhase(),
      vhudHidden,
      j,
      playerX: sc.player.x,
      playerY: sc.player.y,
      seatId: sc.player.seatId,
      sfxHistory: sc.vfx.sfx.roleEffectsAudio.getPlaybackHistory().map((r) => ({ id: r.sfxId, played: r.played })),
    };
  });
  console.log('2a. FEMALE JUDGMENT START (DŨNG, 4 VOTES):', JSON.stringify(onJudgmentStart));
  assert(onJudgmentStart.serverPhase === 'NIGHT', `Server must transition immediately to NIGHT, got ${onJudgmentStart.serverPhase}`);
  assert(onJudgmentStart.vhudHidden === true, 'Voting HUD V2 must hide immediately after server phase transition');
  assert(onJudgmentStart.j.active === true, 'Judgment Scene V1 must activate');
  assert(onJudgmentStart.j.currentGender === 'female', `Expected female, got ${onJudgmentStart.j.currentGender}`);
  assert(onJudgmentStart.j.currentTargetName === 'Dũng', `Expected Dũng, got ${onJudgmentStart.j.currentTargetName}`);
  assert(onJudgmentStart.j.currentVoteCount === 4, `Expected 4 votes, got ${onJudgmentStart.j.currentVoteCount}`);
  assert(onJudgmentStart.j.revealedRoleId === null, 'Secret role MUST NOT leak when revealRoleOnDeath is false');
  assert(
    onJudgmentStart.playerX === beforeVoteResolve.playerX &&
      onJudgmentStart.playerY === beforeVoteResolve.playerY &&
      onJudgmentStart.seatId === beforeVoteResolve.seatId,
    'Authoritative player world coordinates & seat must NEVER be mutated for cinematic'
  );
  assert(
    onJudgmentStart.sfxHistory.some((r) => r.id === 'judgment_bell' && r.played),
    'judgment_bell SFX must fire at t=0'
  );

  // Sample & screenshot all key cinematic phases for Female character!
  const femaleShots = [
    { ms: 1950, expectedPhase: 'approach', file: 'jd_01_female_approach.png' },
    { ms: 3500, expectedPhase: 'spotlight', file: 'jd_02_female_spotlight.png' },
    { ms: 4780, expectedPhase: 'symbolic_transition', file: 'jd_03_female_symbolic_transition.png' },
    { ms: 6250, expectedPhase: 'spirit', file: 'jd_04_female_spirit_reveal.png' },
    { ms: 8100, expectedPhase: 'result', file: 'jd_05_female_result.png' },
  ];
  for (const shot of femaleShots) {
    await page.evaluate((ms) => window.__JUDGMENT_SCENE__.seekForTesting(ms), shot.ms);
    await page.waitForTimeout(120);
    const tel = await page.evaluate(() => window.__JUDGMENT_SCENE__.getTelemetry());
    assert(tel.phase === shot.expectedPhase, `At ${shot.ms}ms expected ${shot.expectedPhase}, got ${tel.phase}`);
    await page.screenshot({ path: path.join(outDir, shot.file) });
  }

  // Verify all 4 scheduled WAV SFX fired cleanly without duplicates!
  const sfxAfterFemale = await page.evaluate(() =>
    window.__PLAYGROUND_SCENE__.vfx.sfx.roleEffectsAudio
      .getPlaybackHistory()
      .filter((r) => r.sfxId.startsWith('judgment_') && r.played)
      .map((r) => r.sfxId)
  );
  console.log('2b. FEMALE JUDGMENT SFX SEQUENCE:', JSON.stringify(sfxAfterFemale));
  assert(
    JSON.stringify(sfxAfterFemale) ===
      JSON.stringify(['judgment_bell', 'judgment_footsteps', 'judgment_hush', 'judgment_spirit_depart']),
    `Unexpected SFX sequence: ${JSON.stringify(sfxAfterFemale)}`
  );

  // Wait for natural completion at 8.8s -> returns cleanly to live NIGHT phase & restores camera!
  await page.waitForFunction(() => window.__JUDGMENT_SCENE__.isActive() === false, undefined, { timeout: 6000 });
  await page.waitForTimeout(300);
  const afterComplete = await page.evaluate(() => {
    const sc = window.__PLAYGROUND_SCENE__;
    return {
      active: sc.judgmentScene.isActive(),
      layerHidden: document.querySelector('#judgment-scene-layer')?.classList.contains('hidden'),
      mapId: sc.worldEnv.currentMap,
      playerAlpha: sc.player.alpha,
    };
  });
  console.log('2c. AFTER NATURAL COMPLETION RETURN TO LIVE PHASE:', JSON.stringify(afterComplete));
  assert(afterComplete.active === false && afterComplete.layerHidden === true, 'Overlay must close cleanly on completion');
  assert(afterComplete.mapId === 'village_night', `Expected live village_night map after day vote, got ${afterComplete.mapId}`);
  await page.screenshot({ path: path.join(outDir, 'jd_06_post_judgment_live_night.png') });

  // =========================================================================
  // PART 2: Male Elimination, Mute, Reduced Motion, Resize & Mobile Portrait (390×844)
  // =========================================================================
  await page.click('#btn-sound-toggle'); // Mute SFX!
  await page.evaluate(() => {
    const sc = window.__PLAYGROUND_SCENE__;
    const eng = window.__WEREWOLF_ENGINE__;
    sc.setReducedMotion(true);
    sc.vfx.sfx.roleEffectsAudio.clearPlaybackHistory();
    sc.judgmentScene.resetEventGuard();

    const now = Date.now();
    eng.startMatch([
      { playerId: sc.player.playerId, displayName: 'Dũng', roleId: 'villager', gender: 'female' },
      { playerId: 'vote_p2', displayName: 'Bình', roleId: 'guard', gender: 'male' },
      { playerId: 'vote_p3', displayName: 'Chi', roleId: 'witch', gender: 'female' },
      { playerId: 'vote_p5', displayName: 'Hà', roleId: 'werewolf', gender: 'male' },
      { playerId: 'vote_p7', displayName: 'Minh', roleId: 'cupid', gender: 'male' },
    ]);
    eng.beginDayDiscussion();
    eng.beginDayVote(now);
    // 3 votes against Hà (Male Werewolf!)
    eng.submitDayVote(sc.player.playerId, 'vote_p5', 'm1', now + 10);
    eng.submitDayVote('vote_p2', 'vote_p5', 'm2', now + 20);
    eng.submitDayVote('vote_p3', 'vote_p5', 'm3', now + 30);
    window.__VOTING_HUD_V2__.sync(sc.player.playerId);
  });
  await page.waitForTimeout(250);
  await page.click('#vhud-resolve-btn');
  await page.waitForFunction(() => window.__JUDGMENT_SCENE__.isActive() === true, undefined, { timeout: 6000 });

  await page.evaluate(() => window.__JUDGMENT_SCENE__.seekForTesting(3400));
  await page.waitForTimeout(150);
  const maleReducedState = await page.evaluate(() => {
    const sc = window.__PLAYGROUND_SCENE__;
    return {
      j: sc.judgmentScene.getTelemetry(),
      mutedRecords: sc.vfx.sfx.roleEffectsAudio
        .getPlaybackHistory()
        .filter((r) => r.sfxId.startsWith('judgment_')),
    };
  });
  console.log('3a. MALE + REDUCED MOTION + MUTE:', JSON.stringify(maleReducedState));
  assert(maleReducedState.j.currentGender === 'male', 'Expected male character');
  assert(maleReducedState.j.currentTargetName === 'Hà', 'Expected target Hà');
  assert(maleReducedState.j.reducedMotion === true && maleReducedState.j.cameraZoomDelta === 0, 'Reduced motion must disable camera zoom');
  assert(
    maleReducedState.mutedRecords.length > 0 && maleReducedState.mutedRecords.every((r) => !r.played && r.reason === 'muted'),
    'Muted SFX bus must suppress all judgment audio cues'
  );
  await page.screenshot({ path: path.join(outDir, 'jd_07_male_spotlight_reduced_motion.png') });

  // Male spirit reveal + live mid-cinematic resize to mobile portrait (390×844)!
  await page.evaluate(() => {
    window.__PLAYGROUND_SCENE__.setReducedMotion(false);
    window.__JUDGMENT_SCENE__.seekForTesting(5400);
  });
  await page.waitForTimeout(120);
  await page.screenshot({ path: path.join(outDir, 'jd_08_male_spirit_reveal.png') });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => window.__JUDGMENT_SCENE__.seekForTesting(5700));
  await page.waitForTimeout(180);
  const mobileCheck = await page.evaluate(() => {
    const c = document.querySelector('#jscene-canvas');
    const skipBtn = document.querySelector('#btn-judgment-skip');
    const r = skipBtn?.getBoundingClientRect();
    return {
      canvasW: c?.clientWidth,
      canvasH: c?.clientHeight,
      skipInViewport: Boolean(r && r.right <= window.innerWidth && r.bottom <= window.innerHeight && r.width > 40),
    };
  });
  console.log('3b. MOBILE 390×844 RESIZE CHECK:', JSON.stringify(mobileCheck));
  assert(mobileCheck.skipInViewport === true, 'Skip button must remain cleanly inside mobile portrait viewport');
  await page.screenshot({ path: path.join(outDir, 'jd_09_mobile_390x844_male_spirit.png') });

  // Restore desktop viewport, click explicit Skip button & unmute
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.evaluate(() => {
    if (window.__JUDGMENT_SCENE__.isActive()) window.__JUDGMENT_SCENE__.seekForTesting(3200);
  });
  await page.click('#btn-judgment-skip');
  await page.waitForFunction(() => window.__JUDGMENT_SCENE__.isActive() === false, undefined, { timeout: 5000 });
  await page.click('#btn-sound-toggle'); // Unmute
  await page.waitForTimeout(200);

  // =========================================================================
  // PART 3: Zero Votes, Unresolved Tie, Invalid / Duplicate / Stale Events
  // =========================================================================
  const edgeChecks = await page.evaluate(() => {
    const sc = window.__PLAYGROUND_SCENE__;
    const eng = window.__WEREWOLF_ENGINE__;
    const now = Date.now();

    // 1. Zero votes -> MUST NOT activate Judgment Scene!
    eng.startMatch([
      { playerId: sc.player.playerId, displayName: 'Dũng', roleId: 'villager', gender: 'female' },
      { playerId: 'p2', displayName: 'Bình', roleId: 'werewolf', gender: 'male' },
      { playerId: 'p3', displayName: 'Chi', roleId: 'seer', gender: 'female' },
    ]);
    eng.beginDayVote(now);
    const zeroRes = eng.resolveDayVote(now + 100);
    const zeroDecision = sc.judgmentScene.handleServerEvent(zeroRes.judgmentEvent, {}, now + 100);

    // 2. Tie (no chief tie-breaker) -> MUST NOT activate Judgment Scene!
    eng.startMatch([
      { playerId: sc.player.playerId, displayName: 'Dũng', roleId: 'villager', gender: 'female' },
      { playerId: 'p2', displayName: 'Bình', roleId: 'werewolf', gender: 'male' },
      { playerId: 'p3', displayName: 'Chi', roleId: 'seer', gender: 'female' },
      { playerId: 'p4', displayName: 'Hà', roleId: 'guard', gender: 'male' },
    ]);
    eng.beginDayVote(now + 200);
    eng.submitDayVote(sc.player.playerId, 'p2', undefined, now + 210);
    eng.submitDayVote('p2', sc.player.playerId, undefined, now + 220);
    const tieRes = eng.resolveDayVote(now + 300);
    const tieDecision = sc.judgmentScene.handleServerEvent(tieRes.judgmentEvent, {}, now + 300);

    // 3. Invalid & Stale/Expired & Duplicate events -> ALL rejected!
    const invalidDecision = sc.judgmentScene.handleServerEvent(null, {}, now + 400);
    const staleDecision = sc.judgmentScene.handleServerEvent(
      {
        eventId: 'stale_ev_001',
        sequenceNo: 999991,
        matchId: 'stale_match',
        roundNumber: 1,
        sourcePhase: 'DAY_VOTE',
        nextPhase: 'NIGHT',
        outcome: 'eliminated',
        eliminated: [
          {
            playerId: 'p2',
            displayName: 'Bình',
            gender: 'male',
            finalVoteCount: 3,
            revealedRoleId: null,
            outcomeTextVi: 'Bình đã bị loại khỏi làng',
            order: 0,
          },
        ],
        summaryTextVi: 'Bình đã bị loại.',
        issuedAtMs: now - 30_000,
        expiresAtMs: now - 20_000,
        durationMs: 8800,
      },
      {},
      now + 400
    );

    const dupEv = {
      eventId: 'dup_ev_001',
      sequenceNo: 1,
      matchId: 'dup_match',
      roundNumber: 1,
      sourcePhase: 'DAY_VOTE',
      nextPhase: 'NIGHT',
      outcome: 'eliminated',
      eliminated: [
        {
          playerId: 'p2',
          displayName: 'Bình',
          gender: 'male',
          finalVoteCount: 3,
          revealedRoleId: null,
          outcomeTextVi: 'Bình đã bị loại khỏi làng',
          order: 0,
        },
      ],
      summaryTextVi: 'Bình đã bị loại.',
      issuedAtMs: now,
      expiresAtMs: now + 10_000,
      durationMs: 8800,
    };
    const firstAccept = sc.judgmentScene.handleServerEvent(dupEv, {}, now + 100);
    sc.judgmentScene.skip();
    const dupReject = sc.judgmentScene.handleServerEvent(dupEv, {}, now + 150);

    return {
      zeroOutcome: zeroRes.judgmentEvent?.outcome,
      zeroShouldPlay: zeroDecision.shouldPlay,
      tieOutcome: tieRes.judgmentEvent?.outcome,
      tieShouldPlay: tieDecision.shouldPlay,
      invalidReason: invalidDecision.reason,
      staleReason: staleDecision.reason,
      firstAccept: firstAccept.shouldPlay,
      dupReason: dupReject.reason,
      stillActive: sc.judgmentScene.isActive(),
    };
  });
  console.log('4. EDGE CASES (ZERO/TIE/INVALID/STALE/DUP):', JSON.stringify(edgeChecks));
  assert(edgeChecks.zeroOutcome === 'no_elimination_zero' && edgeChecks.zeroShouldPlay === false, 'Zero votes must not play');
  assert(edgeChecks.tieOutcome === 'no_elimination_tie' && edgeChecks.tieShouldPlay === false, 'Tie must not play');
  assert(edgeChecks.invalidReason === 'invalid_event', 'Invalid event must be rejected');
  assert(edgeChecks.staleReason === 'stale_or_expired', 'Stale event must be rejected');
  assert(edgeChecks.firstAccept === true && edgeChecks.dupReason === 'duplicate_event', 'Duplicate event must be rejected');
  assert(edgeChecks.stillActive === false, 'No overlay should remain open');

  await ctx.close();

  // =========================================================================
  // PART 4: Live Multi-Client Multiplayer Synchronization, Spectator, Local-Only Skip,
  //         & Late-Join / Reconnect Staleness Guard
  // =========================================================================
  const mpCtx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const clientA = await mpCtx.newPage();
  const clientB = await mpCtx.newPage();
  const clientC = await mpCtx.newPage(); // Spectator!
  attachListeners(clientA, 'mpA');
  attachListeners(clientB, 'mpB');
  attachListeners(clientC, 'mpC_spectator');

  await clientA.goto(`${baseUrl}/?mpRoom=judgment_live_mp&devPreview=1&playerId=player_001&name=Dũng&char=female`, {
    waitUntil: 'networkidle',
  });
  await clientB.goto(`${baseUrl}/?mpRoom=judgment_live_mp&playerId=player_002&name=Hà&char=male`, {
    waitUntil: 'networkidle',
  });
  await clientC.goto(`${baseUrl}/?mpRoom=judgment_live_mp&playerId=player_003&name=Linh&char=female&spectator=1`, {
    waitUntil: 'networkidle',
  });

  await Promise.all([
    clientA.waitForFunction(() => window.__PLAYGROUND_SCENE__?.remotePlayers?.size >= 2, undefined, { timeout: 12000 }),
    clientB.waitForFunction(() => window.__PLAYGROUND_SCENE__?.remotePlayers?.size >= 2, undefined, { timeout: 12000 }),
    clientC.waitForFunction(() => window.__PLAYGROUND_SCENE__?.remotePlayers?.size >= 2, undefined, { timeout: 12000 }),
  ]);

  // Client A confirms a real server vote eliminating player_002 (Hà, Male) with 4 votes -> broadcasts via BroadcastChannel!
  await clientA.bringToFront();
  await clientA.evaluate(() => {
    const sc = window.__PLAYGROUND_SCENE__;
    const eng = window.__WEREWOLF_ENGINE__;
    const now = Date.now();
    eng.startMatch([
      { playerId: 'player_001', displayName: 'Dũng', roleId: 'seer', gender: 'female' },
      { playerId: 'player_002', displayName: 'Hà', roleId: 'guard', gender: 'male' },
      { playerId: 'player_003', displayName: 'Linh', roleId: 'villager', gender: 'female' },
      { playerId: 'npc_1', displayName: 'Bình', roleId: 'witch', gender: 'male' },
      { playerId: 'npc_2', displayName: 'Chi', roleId: 'werewolf', gender: 'female' },
    ]);
    eng.beginDayDiscussion();
    eng.beginDayVote(now);
    eng.submitDayVote('player_001', 'player_002', 'mpv1', now + 10);
    eng.submitDayVote('player_003', 'player_002', 'mpv2', now + 20);
    eng.submitDayVote('npc_1', 'player_002', 'mpv3', now + 30);
    eng.submitDayVote('npc_2', 'player_002', 'mpv4', now + 40);
    window.__VOTING_HUD_V2__.sync('player_001');
  });
  await clientA.waitForTimeout(200);
  await clientA.click('#vhud-resolve-btn');

  // Verify ALL 3 multiplayer tabs enter the exact same PublicJudgmentEvent!
  await Promise.all([
    clientA.waitForFunction(() => window.__JUDGMENT_SCENE__?.isActive() === true, undefined, { timeout: 6000 }),
    clientB.waitForFunction(() => window.__JUDGMENT_SCENE__?.isActive() === true, undefined, { timeout: 6000 }),
    clientC.waitForFunction(() => window.__JUDGMENT_SCENE__?.isActive() === true, undefined, { timeout: 6000 }),
  ]);

  const mpSyncState = await Promise.all([
    clientA.evaluate(() => window.__JUDGMENT_SCENE__.getTelemetry()),
    clientB.evaluate(() => window.__JUDGMENT_SCENE__.getTelemetry()),
    clientC.evaluate(() => ({
      tel: window.__JUDGMENT_SCENE__.getTelemetry(),
      badgeText: document.querySelector('#jscene-badge')?.textContent ?? '',
    })),
  ]);
  console.log('5a. THREE-CLIENT SYNCED JUDGMENT:', JSON.stringify(mpSyncState));
  assert(
    mpSyncState[0].eventId === mpSyncState[1].eventId && mpSyncState[1].eventId === mpSyncState[2].tel.eventId,
    'All 3 multiplayer clients must receive the exact same server eventId'
  );
  assert(
    mpSyncState[1].currentGender === 'male' && mpSyncState[1].currentTargetName === 'Hà' && mpSyncState[1].revealedRoleId === null,
    'Client B must show Male target Hà with zero secret role leak'
  );
  assert(mpSyncState[2].tel.isSpectator === true && mpSyncState[2].badgeText.includes('Khán giả'), 'Client C must show spectator badge');

  // Client A clicks Skip -> ONLY Client A dismisses visual overlay; Client B & C continue playing!
  await clientA.click('#btn-judgment-skip');
  await clientA.waitForFunction(() => window.__JUDGMENT_SCENE__.isActive() === false, undefined, { timeout: 5000 });
  const skipIsolation = await Promise.all([
    clientA.evaluate(() => window.__JUDGMENT_SCENE__.isActive()),
    clientB.evaluate(() => window.__JUDGMENT_SCENE__.isActive()),
    clientC.evaluate(() => window.__JUDGMENT_SCENE__.isActive()),
  ]);
  console.log('5b. LOCAL-ONLY SKIP ISOLATION (A=false, B=true, C=true):', JSON.stringify(skipIsolation));
  assert(skipIsolation[0] === false && skipIsolation[1] === true && skipIsolation[2] === true, 'Skip must only affect clicking client');

  // Screenshot Client B (live observer) at spotlight & Client C (spectator) at spirit reveal!
  await clientB.bringToFront();
  await clientB.evaluate(() => window.__JUDGMENT_SCENE__.seekForTesting(3400));
  await clientB.waitForTimeout(150);
  await clientB.screenshot({ path: path.join(outDir, 'jd_10_mp_clientB_synced_judgment.png') });

  await clientC.bringToFront();
  await clientC.evaluate(() => window.__JUDGMENT_SCENE__.seekForTesting(6200));
  await clientC.waitForTimeout(150);
  await clientC.screenshot({ path: path.join(outDir, 'jd_11_mp_clientC_spectator_judgment.png') });

  // Reconnect Client B -> cancels active cinematic cleanly & does NOT replay seen eventId!
  await clientB.evaluate(() => window.__PLAYGROUND_SCENE__.reconnectMultiplayer());
  await clientB.waitForTimeout(350);
  const afterReconnectB = await clientB.evaluate(() => window.__JUDGMENT_SCENE__.getTelemetry());
  console.log('5c. AFTER CLIENT B RECONNECT (NO DUPLICATE REPLAY):', JSON.stringify(afterReconnectB));
  assert(afterReconnectB.active === false, 'Reconnect must cancel & never replay already-seen judgment event');

  await mpCtx.close();

  console.log('TOTAL ERRORS:', errors.length, errors);
  console.log('FAILED REQUESTS:', failedRequests.length, failedRequests);
  assert(errors.length === 0, `Runtime errors detected: ${errors.join('; ')}`);
  assert(failedRequests.length === 0, `Failed HTTP requests: ${failedRequests.join('; ')}`);
  console.log('ALL JUDGMENT SCENE V1 LIVE MULTIPLAYER TESTS PASSED!');
} finally {
  await browser.close();
}
