import { expect, Page, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  const user = {
    userId: 'e2e', publicId: 'DTL-000000', displayName: 'Bạn', email: 'e2e@example.com', avatar: 'male', character: 'male',
    profileAvatar: { type: 'game', id: 'male' }, ownedAvatars: ['male'], coins: 0, owned: [],
    equip: { badge: null, frame: null }, settings: { sound: false, reducedMotion: false }, createdAt: 0,
  };
  await page.route('**/api/auth/me', (route) => route.fulfill({ json: { ok: true, authenticated: true, user } }));
});

/** Who carries the TRƯỞNG LÀNG sign on the map right now. */
const signs = (page: Page) => page.evaluate(() => {
  const s = (window as any).__PLAYGROUND_SCENE__;
  return [s.player, ...s.campfireActors].filter((a: any) => a.visible && a.hasMayorCrown()).map((a: any) => a.playerId);
});

/** Players whose drawing does not match the direction from their seat to the fire. */
const lookingAway = (page: Page) => page.evaluate(() => {
  const s = (window as any).__PLAYGROUND_SCENE__;
  return [s.player, ...s.campfireActors].filter((a: any) => a.visible).flatMap((a: any) => {
    const seat = s.seatManager.getSeat(a.seatId), frame = a.v3Body.currentFrameId as string;
    const dx = s.tableCx - seat.x;
    const side = Math.abs(dx) < 20 ? !/east|west/.test(frame) : frame.includes(dx > 0 ? 'east' : 'west');
    return frame === `seat_v4_idle_${seat.facing}` && side ? [] : [`${a.playerId} ${frame}`];
  });
});

for (const count of [6, 12]) test(`${count} players face the fire and only the public chief has the sign`, async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await page.click('#dtl-btn-quick-play', { timeout: 15_000 });
  await page.waitForFunction(() => (window as any).__BOT_MATCH__ && (window as any).__PLAYGROUND_SCENE__);
  await page.evaluate((n) => (window as any).__BOT_MATCH__.start(n, 'villager'), count);
  await page.locator('#dtl-ri-understood').click({ timeout: 20_000 });
  await page.locator('#bot-pause').click();
  // Set up directly in the engine, then let the screen read it like any other update
  const engine = (call: string, ...args: unknown[]) =>
    page.evaluate(([c, a]: any) => {
      const w = window as any;
      w.__WEREWOLF_ENGINE__[c](...a);
      w.__ROLE_SKILL_MENU__.refresh();
    }, [call, args] as any);
  const bots: string[] = await page.evaluate(() => (window as any).__PLAYGROUND_SCENE__.campfireActors.map((a: any) => a.playerId));

  await expect.poll(() => lookingAway(page)).toEqual([]);
  expect(await signs(page)).toEqual([]);

  // Announced, handed over, and gone with a dead holder
  await engine('assignVillageChief', bots[0]);
  await expect.poll(() => signs(page)).toEqual([bots[0]]);
  await engine('assignVillageChief', bots[1]);
  await expect.poll(() => signs(page)).toEqual([bots[1]]);
  await engine('setPlayerAliveForLab', bots[1], false);
  await expect.poll(() => signs(page)).toEqual([]);

  // Aiming and emotes end in the seated pose again
  await page.keyboard.press('3');
  await page.evaluate((id) => {
    const s = (window as any).__PLAYGROUND_SCENE__;
    s.player.setDirection('east');
    s.selectLocalPointTarget(id, { playSound: false });
  }, bots[2]);
  await page.waitForTimeout(300);
  await page.evaluate(() => (window as any).__PLAYGROUND_SCENE__.clearLocalPointTarget());
  await expect.poll(() => lookingAway(page), { timeout: 8000 }).toEqual([]);

  // A spectator sees the same public sign
  await engine('assignVillageChief', bots[2]);
  await engine('setPlayerAliveForLab', 'player_001', false);
  await expect.poll(() => signs(page)).toEqual([bots[2]]);
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `test-results/seating-${count}.png` });
  expect(errors).toEqual([]);
});
