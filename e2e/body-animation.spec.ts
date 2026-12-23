import { test, expect, Page } from '@playwright/test';
import fs from 'node:fs/promises';

async function ready(page: Page) {
  await page.goto('/');
  await page.waitForFunction(() => (window as any).__CHARACTER_GAME__?.scene.getScene('CharacterPlayground')?.player);
}

test('full catalog, 12 skins, eight views and interrupted body transitions with VFX off', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  await ready(page);
  const coverage = await page.evaluate(async () => {
    const s = (window as any).__CHARACTER_GAME__.scene.getScene('CharacterPlayground');
    s.scene.pause();
    // @ts-ignore Loaded by Vite in the game browser.
    const { ANIMATION_CATALOG } = await import('/src/characters/AnimationCatalog.ts');
    const ids = ['male', 'female', 'blaze', 'streamer', 'nerdy', 'frost', 'yuna', 'wony', 'nova', 'cr7', 'm10', 'neymar'];
    const core = ['idle', 'walking', 'running', 'sitting_down', 'seated_idle', 'standing_up', 'turning', 'talking', 'raise_one_hand', 'point_at_player', 'angry', 'crying', 'night_sleep', 'waking_up', 'werewolf_prowl', 'werewolf_howl', 'werewolf_attack'];
    let clips = 0, skins = 0, frames = 0, transitions = 0, minCanvasSize = Infinity;
    for (const id of ids) {
      s.player.setCharacter(id);
      const entries = ANIMATION_CATALOG;
      for (const entry of entries) {
        const p = s.player;
        p.stateMachine.reset(); p.animator.resetPose(); p.getRenderedBody().reset(p.direction); p.jumpZ = 0; p.jumpVelocityZ = 0;
        p.playDirectAnimation(entry.id);
        for (let elapsed = 0; elapsed < (entry.durationMs ?? 2000) + 350; elapsed += 50) {
          p.updateCharacter(50, entry.id === 'running' ? 1 : 0.65);
          for (const limb of ['leftArm', 'rightArm', 'leftLeg', 'rightLeg']) for (const joint of ['root', 'joint', 'end']) {
            const point = p.getRenderedBody().renderedSkeleton[limb][joint];
            if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) throw new Error(`${id}/${entry.id}: invalid ${limb}.${joint}`);
          }
          const body = p.getRenderedBody();
          minCanvasSize = Math.min(minCanvasSize, body.surface.canvas.width);
          if(!body.drawing) throw new Error('Missing rendered pose');
          frames++;
        }
        clips++;
      }
      for (const direction of ['south', 'south-east', 'east', 'north-east', 'north', 'north-west', 'west', 'south-west']) {
        s.player.setDirection(direction);
        for (let i = 0; i < 18; i++) s.player.updateCharacter(1000 / 60, 0);
      }
      skins++;
    }
    s.player.setCharacter('male');
    for (const a of core) for (const b of core) {
      const p = s.player;
      p.stateMachine.reset(); p.animator.resetPose(); p.jumpZ = 0; p.jumpVelocityZ = 0;
      p.playDirectAnimation(a);
      for (let i = 0; i < 12; i++) p.updateCharacter(50, 0.7);
      const before = structuredClone(p.getRenderedBody().renderedSkeleton);
      p.playDirectAnimation(b); p.updateCharacter(1000 / 120, 0.7);
      const after = p.getRenderedBody().renderedSkeleton;
      for (const limb of ['leftArm', 'rightArm', 'leftLeg', 'rightLeg']) for (const joint of ['root', 'joint', 'end']) {
        if (Math.hypot(before[limb][joint].x - after[limb][joint].x, before[limb][joint].y - after[limb][joint].y) > 8) throw new Error(`Abrupt joint transition ${a} -> ${b}: ${limb}.${joint}`);
      }
      transitions++;
    }
    return { catalogClips: ANIMATION_CATALOG.length, clips, skins, frames, transitions, minCanvasSize, vfx: s.vfx.vfxEnabled, particles: s.vfx.particles.getActiveCount() };
  });
  expect(coverage.skins).toBe(12); expect(coverage.catalogClips).toBeGreaterThan(100);
  expect(coverage.clips).toBe(coverage.catalogClips * 12); expect(coverage.transitions).toBe(289);
  expect(coverage.minCanvasSize).toBeGreaterThanOrEqual(256);
  expect(coverage.vfx).toBe(false); expect(coverage.particles).toBe(0); expect(errors).toEqual([]);
  await fs.mkdir('docs/animation-review', { recursive: true });
  await fs.writeFile('docs/animation-review/runtime-coverage.json', JSON.stringify(coverage, null, 2));
});

test('campfire phase controls, speaker attention, voting, persistent sleep, waking and wolf actions', async ({ page }) => {
  await ready(page);
  await page.selectOption('#sel-werewolf-phase', 'discussion');
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => {
    const d = (window as any).__CHARACTER_GAME__.scene.getScene('CharacterPlayground').werewolfDirector;
    return d.players.filter((p: any) => p.stateMachine.isSpeaking).length;
  })).toBe(1);
  await page.click('#btn-next-speaker');
  expect(await page.evaluate(() => (window as any).__CHARACTER_GAME__.scene.getScene('CharacterPlayground').werewolfDirector.speaker.playerId)).toBe('campfire_1');
  await page.selectOption('#sel-werewolf-phase', 'vote');
  expect(await page.evaluate(() => {
    const s = (window as any).__CHARACTER_GAME__.scene.getScene('CharacterPlayground'); s.scene.pause();
    for (let i = 0; i < 60; i++) for (const p of s.werewolfDirector.players) p.updateCharacter(1000 / 60);
    s.uiRefreshTimer = 1000; s.update(0, 16);
    const arm = s.player.getRenderedBody().renderedSkeleton.rightArm;
    return arm.end.y < arm.root.y - 20;
  })).toBe(true);
  await page.screenshot({ path: 'docs/animation-review/campfire-vote.png' });
  await page.selectOption('#sel-werewolf-phase', 'night');
  const sleep = await page.evaluate(() => {
    const s = (window as any).__CHARACTER_GAME__.scene.getScene('CharacterPlayground'); s.scene.pause();
    for (let i = 0; i < 120; i++) for (const p of s.werewolfDirector.players) p.updateCharacter(50);
    s.uiRefreshTimer = 1000; s.update(0, 16);
    return s.werewolfDirector.players.map((p: any) => ({ animation: p.stateMachine.animation, seated: p.stateMachine.isSeated, eyes: p.getRenderedBody().renderedSkeleton.eyeOpen }));
  });
  for (const p of sleep) { expect(p.animation).toBe('night_sleep'); expect(p.seated).toBe(true); expect(p.eyes).toBeLessThan(0.02); }
  await page.screenshot({ path: 'docs/animation-review/campfire-night.png' });
  await page.selectOption('#sel-werewolf-phase', 'dawn');
  const dawn = await page.evaluate(() => {
    const s = (window as any).__CHARACTER_GAME__.scene.getScene('CharacterPlayground');
    for (let i = 0; i < 65; i++) for (const p of s.werewolfDirector.players) p.updateCharacter(50);
    return s.werewolfDirector.players.map((p: any) => ({ animation: p.stateMachine.animation, seated: p.stateMachine.isSeated }));
  });
  for (const p of dawn) { expect(p.animation).toBe('seated_idle'); expect(p.seated).toBe(true); }
  await page.selectOption('#sel-werewolf-phase', 'werewolf');
  expect(await page.evaluate(() => {
    const s = (window as any).__CHARACTER_GAME__.scene.getScene('CharacterPlayground');
    for (let i = 0; i < 40; i++) for (const p of s.werewolfDirector.players) p.updateCharacter(50);
    return s.werewolfDirector.players[1].stateMachine.animation;
  })).toBe('werewolf_prowl');
  await page.selectOption('#sel-werewolf-phase', 'off');
  expect(await page.evaluate(() => (window as any).__CHARACTER_GAME__.scene.getScene('CharacterPlayground').werewolfDirector)).toBeNull();
  const stress = await page.evaluate(() => {
    const s = (window as any).__CHARACTER_GAME__.scene.getScene('CharacterPlayground');
    s.setStressTestMode(true);
    for (let i = 0; i < 60; i++) s.update(i * 16, 16);
    return { count: s.bots.length, finite: s.bots.every((b: any) => Number.isFinite(b.character.getRenderedBody().renderedSkeleton.neck.x)), particles: s.vfx.particles.getActiveCount() };
  });
  expect(stress.count).toBe(12); expect(stress.finite).toBe(true); expect(stress.particles).toBe(0);
  await page.screenshot({ path: 'docs/animation-review/twelve-player-stress.png' });
});

test('keyboard movement, rendered pose captures, pause, frame stepping and replay', async ({ page }) => {
  await ready(page);
  const startX = await page.evaluate(() => (window as any).__CHARACTER_GAME__.scene.getScene('CharacterPlayground').player.x);
  await page.keyboard.down('KeyD');
  await expect.poll(() => page.evaluate(() => (window as any).__CHARACTER_GAME__.scene.getScene('CharacterPlayground').player.x), { timeout: 8000 }).toBeGreaterThan(startX + 8);
  await page.keyboard.up('KeyD');
  await page.evaluate(() => {
    const s = (window as any).__CHARACTER_GAME__.scene.getScene('CharacterPlayground');
    s.resetPlayer(); s.scene.pause(); s.cameras.main.setZoom(2.6).centerOn(s.player.x, s.player.y - 85);
    s.player.setLayerVisibility({ overheadUI: false });
  });
  await fs.mkdir('docs/animation-review/after', { recursive: true });
  await page.locator('#ui-overlay').evaluate(el => { el.style.visibility = 'hidden'; });
  for (const action of ['idle', 'walking', 'running', 'seated_idle', 'talking', 'raise_one_hand', 'point_at_player', 'sleeping', 'angry', 'night_sleep', 'voting', 'werewolf_howl']) {
    await page.evaluate(action => {
      const s = (window as any).__CHARACTER_GAME__.scene.getScene('CharacterPlayground');
      s.player.stateMachine.reset(); s.player.animator.resetPose(); s.player.playDirectAnimation(action);
      for (let i = 0; i < 45; i++) s.player.updateCharacter(1000 / 60, action === 'running' ? 1 : 0.6);
    }, action);
    await page.waitForTimeout(50); await page.screenshot({ path: `docs/animation-review/after/${action}.png` });
  }
  const pause = await page.evaluate(() => {
    const p = (window as any).__CHARACTER_GAME__.scene.getScene('CharacterPlayground').player;
    p.playDirectAnimation('waving'); for (let i = 0; i < 30; i++) p.updateCharacter(1000 / 60);
    p.animationPaused = true;
    const before = JSON.stringify(p.getRenderedBody().renderedSkeleton); p.updateCharacter(50);
    const after = JSON.stringify(p.getRenderedBody().renderedSkeleton); p.stepAnimationFrame(33);
    const stepped = JSON.stringify(p.getRenderedBody().renderedSkeleton);
    p.animationPaused = false; p.playDirectAnimation('waving'); p.updateCharacter(16);
    return { before, after, stepped, elapsed: p.stateMachine.stateElapsedMs };
  });
  expect(pause.before).toBe(pause.after); expect(pause.stepped).not.toBe(pause.after); expect(pause.elapsed).toBeLessThan(25);
  await fs.mkdir('docs/animation-review/skins', { recursive: true });
  for (const id of ['male', 'female', 'blaze', 'streamer', 'nerdy', 'frost', 'yuna', 'wony', 'nova', 'cr7', 'm10', 'neymar']) {
    await page.evaluate(id => {
      const s = (window as any).__CHARACTER_GAME__.scene.getScene('CharacterPlayground');
      s.player.stateMachine.reset(); s.player.setCharacter(id); s.player.setDirection('south'); s.player.animator.resetPose();
      s.player.playDirectAnimation('waving');
      for (let i = 0; i < 60; i++) s.player.updateCharacter(1000 / 60);
    }, id);
    await page.waitForTimeout(30);
    await page.screenshot({ path: `docs/animation-review/skins/${id}.png`, clip: { x: 550, y: 350, width: 340, height: 390 } });
  }
});

test('resolved wall collisions, seat approach, standing departure and slow motion use the live controller', async ({ page }) => {
  await ready(page);
  const result = await page.evaluate(() => {
    const s = (window as any).__CHARACTER_GAME__.scene.getScene('CharacterPlayground'); s.scene.pause();
    s.resetPlayer();
    const movedDirections = [];
    // Clear ground west of the fire. The old (300,650) lies under foreground rocks.
    const origin = {x:478,y:385};
    for (const [x, y] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      s.player.setPosition(origin.x, origin.y); s.playerController.vx = s.playerController.vy = 0;
      for (let i = 0; i < 30; i++) s.playerController.stepMovement(1000 / 60, x, y, false);
      movedDirections.push((s.player.x - origin.x) * x + (s.player.y - origin.y) * y > 10);
    }
    s.player.setPosition(s.roomBounds.maxX - s.player.collisionRadius, 540);
    s.playerController.vx = s.playerController.vy = 0; s.player.animator.resetPose();
    for (let i = 0; i < 50; i++) s.playerController.stepMovement(1000 / 60, 1, 0, true);
    const blockedStride = s.player.animator.bodyMotion.phaseDistance;
    const blockedState = s.player.stateMachine.state;
    s.resetPlayer(); const beforeSit = { x: s.player.x, y: s.player.y };
    s.togglePlayerSit(); s.playerController.stepMovement(1000 / 60, 0, 0, false);
    const firstSitStep = Math.hypot(s.player.x - beforeSit.x, s.player.y - beforeSit.y);
    for (let i = 0; i < 70; i++) s.playerController.stepMovement(50, 0, 0, false);
    const seated = s.player.stateMachine.isSeated;
    s.togglePlayerSit();
    for (let i = 0; i < 80; i++) s.playerController.stepMovement(50, 0, 0, false);
    const stood = s.player.stateMachine.state === 'IDLE';
    s.player.playDirectAnimation('night_sleep'); s.player.setPlaybackSpeed(0.25);
    s.player.playDirectAnimation('waking_up');
    for (let i = 0; i < 100; i++) s.player.updateCharacter(50);
    const slowBefore = s.player.stateMachine.animation;
    for (let i = 0; i < 100; i++) s.player.updateCharacter(50);
    return { movedDirections, blockedStride, blockedState, firstSitStep, seated, stood, slowBefore, slowAfter: s.player.stateMachine.animation, particles: s.vfx.particles.getActiveCount() };
  });
  expect(result.movedDirections.every(Boolean)).toBe(true);
  expect(result.blockedStride).toBe(0); expect(result.blockedState).toBe('IDLE');
  expect(result.firstSitStep).toBeLessThan(2); expect(result.seated).toBe(true); expect(result.stood).toBe(true);
  expect(result.slowBefore).toBe('waking_up'); expect(result.slowAfter).toBe('seated_idle'); expect(result.particles).toBe(0);
});

test('role ability body stages cannot turn visual effects back on during animation review', async ({ page }) => {
  await ready(page);
  const result = await page.evaluate(() => {
    const s = (window as any).__CHARACTER_GAME__.scene.getScene('CharacterPlayground'); s.scene.pause();
    s.previewRoleAbility('seer_inspect', [], 'success', 'night');
    let sawBodyAction = false;
    for (let i = 0; i < 90; i++) {
      s.update(i * 50, 50);
      if (s.player.stateMachine.animation === 'role_seer_cast') sawBodyAction = true;
    }
    return { sawBodyAction, vfx: s.vfx.vfxEnabled, poolEnabled: s.vfx.particles.enabled, particles: s.vfx.particles.getActiveCount(), equipment:s.player.getRenderedBody().drawing.role?.equip??false, projectiles: s.roleVfx.projectiles.length, glow: s.roleVfx.moonlightGlow.alpha };
  });
  expect(result.sawBodyAction).toBe(true);
  expect(result.vfx).toBe(false); expect(result.poolEnabled).toBe(false);
  expect(result.particles).toBe(0); expect(result.equipment).toBe(false); expect(result.projectiles).toBe(0); expect(result.glow).toBe(0);
});
