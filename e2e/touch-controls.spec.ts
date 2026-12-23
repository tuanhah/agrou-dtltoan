import { CDPSession, expect, Page, test } from '@playwright/test';
import { phoneProblems } from './helpers/phoneLayout';

/** Playing with fingers on a phone held sideways: walk, sit, emotes, hold to talk. */
test.use({
  viewport: { width: 852, height: 295 }, hasTouch: true, isMobile: true, permissions: ['microphone'],
  launchOptions: { channel: 'chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] },
});
test.setTimeout(100_000);

const user = {
  userId: 'e2e', publicId: 'DTL-000000', displayName: 'Toàn', email: 'e2e@example.com', avatar: 'male', character: 'male',
  profileAvatar: { type: 'game', id: 'male' }, ownedAvatars: ['male'], coins: 1500, owned: [], equip: { badge: null, frame: null },
  settings: { sound: false, reducedMotion: false }, createdAt: 0,
};
const me = (page: Page) => page.evaluate(() => {
  const p = (window as any).__PLAYGROUND_SCENE__.player;
  return { x: p.x, y: p.y, seat: p.seatId as string | null, animation: p.stateMachine.animation as string };
});
/** Page position of a place in the village. */
const place = (page: Page, x: number, y: number) => page.evaluate(([wx, wy]) => {
  const s = (window as any).__PLAYGROUND_SCENE__;
  const box = s.game.canvas.getBoundingClientRect();
  const v = s.cameras.main.worldView;
  return { x: box.left + ((wx - v.x) / v.width) * box.width, y: box.top + ((wy - v.y) / v.height) * box.height };
}, [x, y]);
const touch = (cdp: CDPSession, type: 'touchStart' | 'touchMove' | 'touchEnd', at?: { x: number; y: number }) =>
  cdp.send('Input.dispatchTouchEvent', { type, touchPoints: at ? [at] : [] });
const middle = async (page: Page, sel: string) => {
  const b = (await page.locator(sel).boundingBox())!;
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
};

/** The same screen with the browser's bars open and closed, on a large and a small phone. */
const sweep = async (page: Page, label: string) => {
  for (const [width, height] of [[852, 383], [740, 340], [667, 320], [667, 375], [852, 295]]) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(350);
    expect(await phoneProblems(page), `${label} ${width}x${height}`).toEqual([]);
  }
};

test('touch: stick, benches, emote ring, hold to talk, then a match', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route('**/api/auth/me', (r) => r.fulfill({ json: { ok: true, authenticated: true, user } }));
  await page.goto('/');
  await page.locator('#dtl-btn-quick-play').tap();
  await page.waitForFunction(() => (window as any).__BOT_MATCH__ && (window as any).__PLAYGROUND_SCENE__?.player, null, { timeout: 40_000 });
  await expect(page.locator('.tc-stick')).toBeVisible();
  const cdp = await page.context().newCDPSession(page);
  await page.waitForTimeout(800);
  await sweep(page, 'before a match');
  await page.screenshot({ path: 'test-results/touch-start.png' });

  // The stick walks while it is held, and stops when it is let go
  const stick = await middle(page, '.tc-stick');
  const before = await me(page);
  await touch(cdp, 'touchStart', stick);
  await touch(cdp, 'touchMove', { x: stick.x + 45, y: stick.y });
  await expect.poll(async () => (await me(page)).x - before.x).toBeGreaterThan(60);
  await page.screenshot({ path: 'test-results/touch-walk.png' });
  await touch(cdp, 'touchEnd');
  await expect.poll(async () => (await me(page)).animation).toBe('idle');

  // A bench across the fire: walks around it and sits down
  const seat = await page.evaluate(() => (window as any).__PLAYGROUND_SCENE__.seatManager.getSeats().reduce((a: any, b: any) => (b.x > a.x ? b : a)));
  let at = await place(page, seat.x, seat.y - 10);
  await page.touchscreen.tap(at.x, at.y);
  await expect.poll(async () => (await me(page)).seat, { timeout: 25_000 }).toBe(seat.seatId);
  await expect(page.locator('[data-tc="sit"]')).toHaveText('Đứng');
  await page.waitForTimeout(700);

  // A tap on the own character opens the ring; it stays open until something is chosen
  const pickEmote = async (slot: string, animation: string, shot: string) => {
    const p = await me(page);
    at = await place(page, p.x, p.y - 40);
    await page.touchscreen.tap(at.x, at.y);
    await expect(page.locator('.tc-ring')).toBeVisible();
    await page.waitForTimeout(400);
    await expect(page.locator('.tc-ring')).toBeVisible();
    const outside = await page.locator('.tc-ring button').evaluateAll((els) => els.filter((el) => {
      const r = el.getBoundingClientRect();
      return r.left < 0 || r.top < 0 || r.right > innerWidth || r.bottom > innerHeight;
    }).length);
    expect(outside).toBe(0);
    await page.screenshot({ path: `test-results/${shot}` });
    await page.locator(`.tc-ring [data-slot="${slot}"]`).tap();
    await expect(page.locator('.tc-ring')).toBeHidden();
    await expect.poll(async () => (await me(page)).animation).toBe(animation);
  };
  await pickEmote('2', 'hand_heart', 'touch-ring.png');
  await page.waitForTimeout(2400);

  // The stick stands the character up; the jump button jumps
  await touch(cdp, 'touchStart', stick);
  await touch(cdp, 'touchMove', { x: stick.x - 45, y: stick.y });
  await expect.poll(async () => (await me(page)).seat, { timeout: 8_000 }).toBeNull();
  await expect.poll(async () => seat.x - (await me(page)).x, { timeout: 10_000 }).toBeGreaterThan(20);
  await touch(cdp, 'touchEnd');
  await expect.poll(async () => (await me(page)).animation).toBe('idle');
  await page.locator('[data-tc="jump"]').tap();
  await expect.poll(async () => (await me(page)).animation).toBe('jumping');

  // Hold to talk is there with the microphone still off, also when "open" was chosen before
  await page.locator('#cv-mode').selectOption('open', { force: true });
  const hold = page.locator('#cv-btn-hold');
  await expect(hold).toBeEnabled();
  const finger = await middle(page, '#cv-btn-hold');
  await touch(cdp, 'touchStart', finger);
  await expect(hold).toHaveClass(/active/, { timeout: 8_000 });
  await expect(page.locator('#cv-mode')).toHaveValue('ptt');
  await page.screenshot({ path: 'test-results/touch-talk.png' });
  await touch(cdp, 'touchEnd');
  await expect(hold).not.toHaveClass(/active/);

  // In a match everybody stays seated: no stick, but the ring still opens
  await page.locator('#btn-open-bots').tap();
  await page.selectOption('#bot-seats', '8');
  await page.locator('#bot-start').tap();
  await page.locator('#dtl-ri-understood').tap();
  await expect(page.locator('.tc-stick')).toBeHidden();
  await sweep(page, 'in a match');
  await page.locator('[data-tc="emote"]').tap();
  await expect(page.locator('.tc-ring')).toBeVisible();
  await page.waitForTimeout(300);
  await page.screenshot({ path: 'test-results/touch-match.png' });
  await page.locator('.tc-ring [data-slot="8"]').tap();
  await expect.poll(async () => (await me(page)).animation).toBe('laughing');
  expect(errors).toEqual([]);
});
