import { test, expect } from '@playwright/test';

test('layer inspector, flame playback and shared village geometry', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/');
  await page.locator('#btn-open-maps').click();
  await page.locator('#mr-dbg-seat').click();
  await page.locator('#mr-dbg-col').click();
  const stools = page.locator('[data-map-layer="Stools"]');
  await stools.uncheck();
  expect(
    await page.evaluate(
      () =>
        (window as any).__PLAYGROUND_SCENE__.children.list.filter(
          (c: any) => c.texture?.key === 'map_stool' && c.visible,
        ).length,
    ),
  ).toBe(0);
  await stools.check();
  await page.locator('#mr-spawn-12').click();
  const result = await page.evaluate(() => {
    const s = (window as any).__PLAYGROUND_SCENE__,
      env = s.worldEnv;
    s.scene.pause();
    const snapshot = () => s.getRolePreviewActors().map((c: any) => [c.x, c.y, c.seatId, c.direction]);
    const positions = snapshot(),
      flame = env.flame;
    const frames = new Set();
    for (let i = 0; i < 32; i++) {
      env.update(40);
      frames.add(flame.frame.name);
    }
    const count = env.getActiveObjectCount();
    for (const phase of ['village_night', 'village_dawn', 'judgment_plaza', 'village_day']) {
      s.setWorldMap(phase);
      for (let i = 0; i < 30; i++) env.update(40);
      if (
        env.flame !== flame ||
        count !== env.getActiveObjectCount() ||
        JSON.stringify(snapshot()) !== JSON.stringify(positions)
      )
        throw Error(phase);
    }
    env.setAnimationsEnabled(false);
    const frozen = flame.frame.name;
    for (let i = 0; i < 7; i++) env.update(40);
    return { frames: frames.size, players: positions.length, frozen: flame.frame.name === frozen };
  });
  expect(result).toEqual({ frames: 8, players: 12, frozen: true });
  expect(errors).toEqual([]);
});

test('default male walks four ways, sits and gets up at every stool, then sits on the ground', async ({
  page,
}) => {
  await page.goto('/');
  await page.waitForFunction(() => (window as any).__PLAYGROUND_SCENE__?.player);
  const result = await page.evaluate(() => {
    const s = (window as any).__PLAYGROUND_SCENE__,
      p = s.player,
      ctrl = s.playerController;
    s.scene.pause();
    const step = (ticks: number, x = 0, y = 0) => {
      for (let i = 0; i < ticks; i++) ctrl.stepMovement(25, x, y, false);
    };
    const telemetry = () => p.getV3Body().getTelemetry();
    const dirs = [
      [1, 0],
      [-1, 0],
      [0, -1],
      [0, 1],
    ].map(([x, y]) => {
      p.setPosition(478, 385);
      step(9, x, y);
      return telemetry().direction;
    });
    step(20);
    for (const seat of s.seatManager.getSeats()) {
      p.setPosition(seat.standX, seat.standY);
      s.togglePlayerSit();
      step(100);
      if (p.x !== seat.x || p.y !== seat.y || telemetry().action !== 'chair' || p.seatId !== seat.seatId)
        throw Error('sit ' + seat.seatId + ' ' + p.seatId);
      s.togglePlayerSit();
      step(130);
      if (p.seatId || p.x !== seat.standX || p.y !== seat.standY || p.stateMachine.state !== 'IDLE')
        throw Error('exit ' + seat.seatId);
    }
    p.setPosition(478, 385);
    s.togglePlayerSit();
    step(25);
    const floor = telemetry().action;
    s.togglePlayerSit();
    step(110);
    return { dirs, floor, stood: p.stateMachine.state };
  });
  expect(result).toEqual({ dirs: ['east', 'west', 'north', 'south'], floor: 'floor', stood: 'IDLE' });
});
