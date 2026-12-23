import { chromium } from '@playwright/test';
import path from 'node:path';

const mode = process.argv[2] || 'ingame';
const baseUrl = process.argv[3] || 'http://localhost:4173';
const outDir = 'C:/Users/dayla/.gemini/antigravity/brain/28db69f3-0b7b-4bf7-ab57-4216d0009a50/scratch';

const browser = await chromium.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox', '--allow-file-access-from-files'],
});

if (mode === 'preview') {
  const p = await browser.newPage({ viewport: { width: 1100, height: 820 } });
  await p.goto('file:///d:/agrou-dtltoan/vendor/agrou-male-v3/preview/index.html', { waitUntil: 'load' });
  await p.waitForTimeout(1000);
  await p.screenshot({ path: path.join(outDir, 'v3_preview_run.png') });
  console.log('PREVIEW LOAD:', await p.textContent('#load'));
} else {
  const p = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  const failedUrls = [];
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('response', (res) => {
    if (res.status() >= 400 && res.url().includes('male_v3')) {
      failedUrls.push(`${res.status()} ${res.url()}`);
    }
  });

  await p.goto(`${baseUrl}/?devPreview=1`, { waitUntil: 'networkidle' });
  await p.waitForTimeout(2200);

  // Collapse right sidebar for crisp full-screen inspection
  await p.evaluate(() => {
    const h = Array.from(document.querySelectorAll('button')).find((b) => b.textContent?.includes('Hide Panel'));
    if (h) h.click();
  });
  await p.waitForTimeout(400);

  // Verify V3 sprite renderer is active and all 78 textures exist in Phaser
  const v3Status = await p.evaluate(() => {
    const sc = window.__PLAYGROUND_SCENE__;
    const loadedV3Keys = sc.textures.getTextureKeys().filter((k) => k.startsWith('v3_male_'));
    return {
      isUsingSpriteV3: sc.player.isUsingSpriteV3(),
      v3TextureCount: loadedV3Keys.length,
      telemetry: sc.player.getV3Body().getTelemetry(),
    };
  });
  console.log('IN-GAME V3 STATUS:', JSON.stringify(v3Status));

  // 1. Live gameplay: Idle + Walk East + Run East + Jump
  await p.screenshot({ path: path.join(outDir, 'ingame_v3_idle.png') });

  // Hold Shift + D to run east
  await p.keyboard.down('Shift');
  await p.keyboard.down('KeyD');
  await p.waitForTimeout(360);
  const runEastInfo = await p.evaluate(() => {
    const sc = window.__PLAYGROUND_SCENE__;
    return { x: Math.round(sc.player.x), y: Math.round(sc.player.y), dir: sc.player.direction, t: sc.player.getV3Body().getTelemetry() };
  });
  await p.screenshot({ path: path.join(outDir, 'ingame_v3_run_east.png') });
  await p.keyboard.up('KeyD');
  await p.keyboard.up('Shift');
  await p.waitForTimeout(250);
  const afterStopInfo = await p.evaluate(() => window.__PLAYGROUND_SCENE__.player.getV3Body().getTelemetry());
  console.log('RUN EAST:', JSON.stringify(runEastInfo), 'STOPPED ->', afterStopInfo.frameId);

  // 2. Test Floor sit (E away from chair -> cross-legged floor sit) + Stand up (E -> standFromFloor)
  await p.evaluate(() => {
    const sc = window.__PLAYGROUND_SCENE__;
    sc.resetPlayer();
    sc.player.setPosition(300, 488);
    sc.togglePlayerSit();
  });
  await p.waitForTimeout(1200);
  const floorSitInfo = await p.evaluate(() => {
    const sc = window.__PLAYGROUND_SCENE__;
    return { state: sc.player.getState(), isOnFloor: sc.player.stateMachine.isOnFloor, canMove: sc.player.stateMachine.canMove(), t: sc.player.getV3Body().getTelemetry() };
  });
  await p.screenshot({ path: path.join(outDir, 'ingame_v3_floor_sit.png') });
  console.log('FLOOR SIT:', JSON.stringify(floorSitInfo));

  // Stand up from floor
  await p.evaluate(() => window.__PLAYGROUND_SCENE__.togglePlayerSit());
  await p.waitForTimeout(1400);
  const afterStandFloor = await p.evaluate(() => ({
    state: window.__PLAYGROUND_SCENE__.player.getState(),
    canMove: window.__PLAYGROUND_SCENE__.player.stateMachine.canMove(),
    frame: window.__PLAYGROUND_SCENE__.player.getV3Body().getTelemetry().frameId,
  }));
  console.log('STAND FROM FLOOR:', JSON.stringify(afterStandFloor));

  // 3. Test Chair sit (sit on wooden bench #10)
  await p.evaluate(() => {
    const sc = window.__PLAYGROUND_SCENE__;
    sc.player.setPosition(398, 482);
    sc.interactionManager.trySitInSpecificSeat(sc.player, 'seat_10');
  });
  await p.waitForTimeout(1800);
  const chairSitInfo = await p.evaluate(() => {
    const sc = window.__PLAYGROUND_SCENE__;
    return { state: sc.player.getState(), seatId: sc.player.seatId, t: sc.player.getV3Body().getTelemetry() };
  });
  await p.screenshot({ path: path.join(outDir, 'ingame_v3_chair_sit.png') });
  console.log('CHAIR SIT:', JSON.stringify(chairSitInfo));

  // Stand up from chair & test Jump (Space -> peak mid-air frame with parabolic visualLift!)
  await p.evaluate(() => {
    const sc = window.__PLAYGROUND_SCENE__;
    sc.resetPlayer();
    sc.player.setPosition(326, 488);
    sc.player.startJump();
  });
  await p.waitForTimeout(1250);
  const jumpInfo = await p.evaluate(() => window.__PLAYGROUND_SCENE__.player.getV3Body().getTelemetry());
  await p.screenshot({ path: path.join(outDir, 'ingame_v3_jump.png') });
  console.log('JUMP MID-AIR:', JSON.stringify(jumpInfo));
  await p.waitForTimeout(1400);

  // 4. Open Dev-Only Male V3 Preview Panel & test Heart (with Player 2 on right), Point West, Think, Vote, Surprised
  await p.click('#btn-open-male-v3');
  await p.waitForTimeout(300);

  // Heart targeting right (East) -> verify heart projectile + target-facing!
  await p.click('[data-v3-act="heart"]');
  await p.waitForTimeout(1400);
  const heartInfo = await p.evaluate(() => window.__PLAYGROUND_SCENE__.player.getV3Body().getTelemetry());
  await p.screenshot({ path: path.join(outDir, 'ingame_v3_heart_panel.png') });
  console.log('HEART TARGET EAST:', JSON.stringify(heartInfo));

  // Point targeting Left (West) -> verify target switches left & character faces West!
  await p.click('[data-v3-act="point"]');
  await p.selectOption('#v3-target', 'west');
  await p.waitForTimeout(1200);
  const pointWestInfo = await p.evaluate(() => window.__PLAYGROUND_SCENE__.player.getV3Body().getTelemetry());
  await p.screenshot({ path: path.join(outDir, 'ingame_v3_point_west.png') });
  console.log('POINT TARGET WEST:', JSON.stringify(pointWestInfo));

  // Exercise remaining dev panel states & verify zero errors
  for (const act of ['like', 'dislike', 'think', 'vote', 'surprised', 'walk', 'run', 'idle']) {
    await p.click(`[data-v3-act="${act}"]`);
    await p.waitForTimeout(160);
  }
  await p.click('#v3-close');
  await p.waitForTimeout(300);

  // 5. Verify 12-player seated campfire compatibility (Default Male V3 sits smoothly alongside all 11 other skins!)
  await p.evaluate(() => {
    const sc = window.__PLAYGROUND_SCENE__;
    sc.populateTwelveSeatedPreview(true);
  });
  await p.waitForTimeout(600);
  await p.screenshot({ path: path.join(outDir, 'ingame_v3_with_12_players.png') });

  console.log('ERRORS:', errors.length, errors);
  console.log('FAILED V3 ASSETS:', failedUrls.length, failedUrls);
}

await browser.close();
