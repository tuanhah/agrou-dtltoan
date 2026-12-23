import { test, expect, Page } from '@playwright/test';

const SHOTS = 'docs/seat-ghost-v1/review';

async function boot(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await page.waitForFunction(() => {
    const w = window as any;
    return w.__PLAYGROUND_SCENE__ && w.__ROLE_SKILL_MENU__ && w.__WEREWOLF_ENGINE__;
  });
  return errors;
}

const telemetry = (page: Page) => page.evaluate(() => (window as any).__PLAYGROUND_SCENE__.seatGhost.getTelemetry());

async function startTwelve(page: Page) {
  await page.evaluate(() => {
    const w = window as any;
    w.__PLAYGROUND_SCENE__.setReducedMotion(false);
    w.__ROLE_SKILL_MENU__.startInteractiveDemoMatch('villager');
  });
  await page.waitForTimeout(400);
}

test('12 players: seat lock, night deaths -> graves, ghost view and control', async ({ page }) => {
  const errors = await boot(page);
  await startTwelve(page);

  // 1. All 12 seated on distinct server seats; living locomotion is locked.
  const seated = await page.evaluate(() => {
    const w = window as any;
    const s = w.__PLAYGROUND_SCENE__;
    const view = w.__WEREWOLF_ENGINE__.getClientView(s.player.playerId);
    return {
      players: view.players.length,
      seats: new Set(view.players.map((p: any) => p.seatId)).size,
      actorsOnSeats: view.players.every((p: any) => {
        const a = s.findMatchActorById(p.playerId);
        const seat = s.seatManager.getSeat(p.seatId);
        return a && seat && Math.abs(a.x - seat.x) < 0.5 && Math.abs(a.y - seat.y) < 0.5;
      }),
      locked: s.isSeatLocked(),
      x: s.player.x,
      y: s.player.y,
    };
  });
  expect(seated).toMatchObject({ players: 12, seats: 12, actorsOnSeats: true, locked: true });
  await page.locator('#game-container canvas').click({ position: { x: 5, y: 300 } });
  await page.keyboard.down('d');
  await page.keyboard.down('Shift');
  await page.waitForTimeout(600);
  await page.keyboard.up('Shift');
  await page.keyboard.up('d');
  await page.keyboard.press('e');
  await page.keyboard.press('Space');
  await page.waitForTimeout(250);
  const after = await page.evaluate(() => {
    const s = (window as any).__PLAYGROUND_SCENE__;
    return { x: s.player.x, y: s.player.y, seatId: s.player.seatId };
  });
  expect(after.x).toBeCloseTo(seated.x, 3);
  expect(after.y).toBeCloseTo(seated.y, 3);
  expect(after.seatId).toBeTruthy();

  // 2. Two simultaneous night deaths (wolf bite + witch poison).
  const night = await page.evaluate(() => {
    const w = window as any;
    const e = w.__WEREWOLF_ENGINE__;
    const a = e.submitNightAction('sim_wolf', 'werewolf_kill', ['sim_seer']);
    const b = e.submitNightAction('sim_witch', 'witch_poison', ['sim_piper']);
    const res = w.__ROLE_SKILL_MENU__.resolveNightPhase();
    return { a: a.ok, b: b.ok, dead: res.eliminatedIds.sort() };
  });
  expect(night).toEqual({ a: true, b: true, dead: ['sim_piper', 'sim_seer'] });

  // Mid-transition: chair/avatar fading, grave rising.
  await page.waitForTimeout(1000);
  const mid = await telemetry(page);
  expect(mid.graves).toHaveLength(2);
  expect(mid.graves.every((g: any) => g.alpha > 0 && g.alpha < 1)).toBe(true);
  await page.screenshot({ path: `${SHOTS}/transition-mid.png` });

  await page.waitForTimeout(1600);
  const living = await page.evaluate(() => {
    const s = (window as any).__PLAYGROUND_SCENE__;
    const t = s.seatGhost.getTelemetry();
    const stoolAlpha = t.graves.map((g: any) => s.worldEnv.stoolBySeat.get(g.seatId).alpha);
    const deadActorsVisible = ['sim_seer', 'sim_piper'].map((id) => s.findMatchActorById(id).visible);
    const spec = t.graves.map((g: any) => s.worldEnv.getBenchSpec(g.seatId));
    return { t, stoolAlpha, deadActorsVisible, onStool: t.graves.every((g: any, i: number) => Math.abs(g.x - spec[i].spriteX) <= 1) };
  });
  expect(living.t.viewerStatus).toBe('alive');
  expect(living.t.graves.map((g: any) => g.name).sort()).toEqual(['An', 'Khoa']);
  expect(living.t.graves.every((g: any) => g.alpha === 1)).toBe(true);
  expect(living.t.ghosts).toHaveLength(0);
  expect(living.stoolAlpha).toEqual([0, 0]);
  expect(living.deadActorsVisible).toEqual([false, false]);
  expect(living.onStool).toBe(true);
  await page.screenshot({ path: `${SHOTS}/living-view.png` });

  // 3. Switch perspective to a dead player: ghosts of both dead players appear, gendered.
  await page.evaluate(() => (window as any).__ROLE_SKILL_MENU__.setActiveViewer('sim_seer'));
  await page.waitForFunction(() => (window as any).__PLAYGROUND_SCENE__.seatGhost.getTelemetry().ghosts.length === 2);
  const ghostView = await page.evaluate(() => {
    const s = (window as any).__PLAYGROUND_SCENE__;
    const ghosts = [...s.seatGhost.ghosts.values()].map((g: any) => [g.playerId, g.sprite.texture.key]);
    const cv = (window as any).__CHAT_VOICE_HUD__.getTelemetry();
    const voteOk = (window as any).__WEREWOLF_ENGINE__.getClientView('sim_seer').availableActions;
    return { t: s.seatGhost.getTelemetry(), ghosts, cv: { channel: cv.channel, alive: cv.alive }, voteOk };
  });
  expect(ghostView.t.viewerStatus).toBe('dead');
  expect(ghostView.t.localGhostControl).toBe(true);
  expect(ghostView.ghosts.sort()).toEqual([
    ['sim_piper', 'sg_ghost_male'],
    ['sim_seer', 'sg_ghost_female'],
  ]);
  expect(ghostView.cv).toEqual({ channel: 'spirit_forest', alive: false });
  expect(ghostView.voteOk).toEqual([]);
  await expect(page.locator('#cv-input')).toBeEnabled();
  await page.screenshot({ path: `${SHOTS}/ghost-view.png` });

  // 4. WASD flight: ghost moves, grave stays, living actors stay seated.
  const before = await telemetry(page);
  const seerGrave = before.graves.find((g: any) => g.playerId === 'sim_seer');
  const seerGhost0 = before.ghosts.find((g: any) => g.playerId === 'sim_seer');
  await page.locator('#game-container canvas').click({ position: { x: 5, y: 5 }, force: true }).catch(() => undefined);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.down('a');
  await page.waitForTimeout(700);
  await page.keyboard.up('a');
  await page.waitForTimeout(250);
  const flown = await telemetry(page);
  const seerGhost1 = flown.ghosts.find((g: any) => g.playerId === 'sim_seer');
  expect(seerGhost1.x).toBeLessThan(seerGhost0.x - 40);
  expect(seerGhost1.facing).toBe('west');
  const graveNow = flown.graves.find((g: any) => g.playerId === 'sim_seer');
  expect([graveNow.x, graveNow.y]).toEqual([seerGrave.x, seerGrave.y]);

  // 5. Click-to-fly toward a map point.
  const clickTarget = await page.evaluate(() => {
    const s = (window as any).__PLAYGROUND_SCENE__;
    const cam = s.cameras.main;
    const r = s.game.canvas.getBoundingClientRect();
    return { x: r.left + (640 - cam.worldView.x) * cam.zoom + cam.x, y: r.top + (420 - cam.worldView.y) * cam.zoom + cam.y };
  });
  await page.mouse.click(clickTarget.x, clickTarget.y);
  await page.waitForTimeout(2500);
  const clicked = (await telemetry(page)).ghosts.find((g: any) => g.playerId === 'sim_seer');
  expect(Math.hypot(clicked.x - 640, clicked.y - 420)).toBeLessThan(Math.hypot(seerGhost1.x - 640, seerGhost1.y - 420) - 50);

  // 6. Back to living perspective: ghosts are gone (not just hidden).
  await page.evaluate(() => {
    const w = window as any;
    w.__ROLE_SKILL_MENU__.setActiveViewer(w.__PLAYGROUND_SCENE__.player.playerId);
  });
  await page.waitForFunction(() => (window as any).__PLAYGROUND_SCENE__.seatGhost.getTelemetry().viewerStatus === 'alive');
  const livingAgain = await page.evaluate(() => {
    const s = (window as any).__PLAYGROUND_SCENE__;
    return { t: s.seatGhost.getTelemetry(), ghostObjects: s.seatGhost.ghosts.size };
  });
  expect(livingAgain.t.ghosts).toHaveLength(0);
  expect(livingAgain.ghostObjects).toBe(0);
  expect(livingAgain.t.graves).toHaveLength(2);

  // 7. Reconnect: snapshot rehydrates instantly, no replayed transition, no duplicates.
  await page.evaluate(() => (window as any).__PLAYGROUND_SCENE__.seatGhost.resync());
  await page.waitForFunction(
    () => (window as any).__PLAYGROUND_SCENE__.seatGhost.getTelemetry().graves.length > 0,
  );
  const rehydrated = await telemetry(page);
  expect(rehydrated.graves).toHaveLength(2);
  expect(rehydrated.graves.every((g: any) => g.alpha === 1)).toBe(true);
  const graveObjects = await page.evaluate(
    () =>
      (window as any).__PLAYGROUND_SCENE__.children.list.filter(
        (c: any) => c.texture?.key === 'sg_memorial_grave' && c.active,
      ).length,
  );
  expect(graveObjects).toBe(2);

  // 8. New match: every grave/ghost removed, stools and avatars restored.
  await startTwelve(page);
  const reset = await page.evaluate(() => {
    const s = (window as any).__PLAYGROUND_SCENE__;
    const t = s.seatGhost.getTelemetry();
    const stools = [...s.worldEnv.stoolBySeat.values()].map((i: any) => i.alpha);
    const graves = s.children.list.filter((c: any) => c.texture?.key === 'sg_memorial_grave' && c.active).length;
    return { graves: t.graves.length, objs: graves, stools: stools.every((a: number) => a === 1), visible: ['sim_seer', 'sim_piper'].every((id) => s.findMatchActorById(id).visible) };
  });
  expect(reset).toEqual({ graves: 0, objs: 0, stools: true, visible: true });
  expect(errors).toEqual([]);
});

test('judgment cinematic plays first, then exactly one grave at the seat', async ({ page }) => {
  const errors = await boot(page);
  await startTwelve(page);
  await page.evaluate(() => {
    const w = window as any;
    w.__ROLE_SKILL_MENU__.resolveNightPhase();
    w.__ROLE_SKILL_MENU__.startDayVotePhase();
    const e = w.__WEREWOLF_ENGINE__;
    const view = e.getClientView(w.__PLAYGROUND_SCENE__.player.playerId);
    for (const p of view.players) if (p.isAlive && p.playerId !== 'sim_villager') e.submitDayVote(p.playerId, 'sim_villager');
    w.__ROLE_SKILL_MENU__.startNextNightPhase();
  });
  await page.waitForTimeout(500);
  const during = await page.evaluate(() => {
    const s = (window as any).__PLAYGROUND_SCENE__;
    return { active: s.judgmentScene.isActive(), graves: s.seatGhost.getTelemetry().graves.length };
  });
  expect(during).toEqual({ active: true, graves: 0 });
  await page.waitForFunction(() => !(window as any).__PLAYGROUND_SCENE__.judgmentScene.isActive(), null, {
    timeout: 30_000,
  });
  await page.waitForTimeout(2600);
  const done = await page.evaluate(() => {
    const s = (window as any).__PLAYGROUND_SCENE__;
    const t = s.seatGhost.getTelemetry();
    const spec = s.worldEnv.getBenchSpec(t.graves[0]?.seatId);
    return { graves: t.graves.map((g: any) => g.name), atSeat: spec && Math.abs(t.graves[0].x - spec.spriteX) <= 1 };
  });
  expect(done).toEqual({ graves: ['Hà'], atSeat: true });
  await page.screenshot({ path: `${SHOTS}/after-judgment.png` });
  expect(errors).toEqual([]);
});

test('reduced motion swaps state without the animated transition', async ({ page }) => {
  await boot(page);
  await startTwelve(page);
  await page.evaluate(() => {
    const w = window as any;
    w.__PLAYGROUND_SCENE__.setReducedMotion(true);
    w.__WEREWOLF_ENGINE__.submitNightAction('sim_wolf', 'werewolf_kill', ['sim_guard']);
    w.__ROLE_SKILL_MENU__.resolveNightPhase();
  });
  await page.waitForFunction(() => (window as any).__PLAYGROUND_SCENE__.seatGhost.getTelemetry().graves.length > 0);
  const t = await telemetry(page);
  expect(t.graves).toHaveLength(1);
  expect(t.graves[0].alpha).toBe(1);
});
