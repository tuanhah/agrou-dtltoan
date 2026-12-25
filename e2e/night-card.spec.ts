import { expect, Page, test } from '@playwright/test';

/** What a player learns or decides at night stands in the middle of a phone, and a left match goes silent. */
test.use({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });
test.beforeEach(async ({ page }) => {
  const user = {
    userId: 'e2e', publicId: 'DTL-000000', displayName: 'Bạn', email: 'e2e@example.com', avatar: 'male', character: 'male',
    profileAvatar: { type: 'game', id: 'male' }, ownedAvatars: ['male'], coins: 0, owned: [],
    equip: { badge: null, frame: null }, settings: { sound: true, reducedMotion: false }, createdAt: 0,
  };
  await page.route('**/api/auth/me', (route) => route.fulfill({ json: { ok: true, authenticated: true, user } }));
});

async function practice(page: Page, role: string) {
  await page.goto('/');
  await page.click('#dtl-btn-quick-play', { timeout: 15_000 });
  await page.waitForFunction(() => (window as any).__BOT_MATCH__ && (window as any).__PLAYGROUND_SCENE__, null, { timeout: 60_000 });
  await page.evaluate(() => (window as any).__BOT_MATCH__.openSetup());
  await page.selectOption('#bot-seats', '8');
  await page.selectOption('#bot-role', role);
  await page.click('#bot-start');
  await page.click('#dtl-ri-understood');
}

const card = (page: Page) => page.locator('#night-card');
async function inTheMiddle(page: Page) {
  const box = (await card(page).boundingBox())!;
  expect(Math.abs(box.x + box.width / 2 - 422)).toBeLessThan(4);
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height).toBeLessThanOrEqual(390);
}
const used = (page: Page, list: 'nightUsedActions' | 'nightSkippedActions') =>
  page.evaluate((key) => (window as any).__WEREWOLF_ENGINE__.getClientView('player_001')[key], list);

test('the seer reads the vision in the middle of the screen', async ({ page }) => {
  await practice(page, 'seer');
  await page.waitForFunction(() => (window as any).__ROLE_SKILL_MENU__.getTargeting()?.valid.length, null, { timeout: 30_000 });
  const wolf = await page.evaluate(() => {
    const menu = (window as any).__ROLE_SKILL_MENU__;
    menu.pickTargetById(menu.getTargeting().valid[0]);
    menu.confirmSelectedSkill();
    return (window as any).__WEREWOLF_ENGINE__.getClientView('player_001').seerResults[0].isWerewolfFaction;
  });
  await expect(card(page)).toContainText(wolf ? 'LÀ PHE MA SÓI' : 'KHÔNG PHẢI MA SÓI');
  await inTheMiddle(page);
  await page.waitForTimeout(3500);
  await page.screenshot({ path: 'test-results/night-card-seer.png' });
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.waitForTimeout(400);
  await page.screenshot({ path: 'test-results/night-card-seer-1366.png' });
  await page.setViewportSize({ width: 844, height: 390 });
  await card(page).locator('[data-night=close]').tap();
  await expect(card(page)).toBeHidden();
});

test('the witch sees the victim, saves, then declines the poison', async ({ page }) => {
  await practice(page, 'witch');
  await page.evaluate(() => (window as any).__BOT_MATCH__.setSpeed(4));
  await expect(card(page)).toBeVisible({ timeout: 40_000 });
  await page.evaluate(() => (window as any).__BOT_MATCH__.setSpeed(1));
  await inTheMiddle(page);
  await page.screenshot({ path: 'test-results/night-card-witch.png' });
  const heal = card(page).locator('[data-night=heal]');
  if (await heal.count()) {
    await heal.tap();
    await expect(card(page)).toContainText('Đã dùng bình cứu');
    expect(await used(page, 'nightUsedActions')).toContain('witch_heal');
  }
  await page.screenshot({ path: 'test-results/night-card-witch-2.png' });
  // The poison needs a person from the map: the card makes room, and small windows keep every bench free
  await card(page).locator('[data-night=poison]').tap();
  await expect(card(page)).toBeHidden();
  await expect(page.locator('.shv2-ask')).toContainText('đầu độc');
  await page.screenshot({ path: 'test-results/night-card-poison.png' });
  await page.locator('[data-shv2-skip=witch_poison]').tap();
  await expect(card(page)).toBeHidden();
  expect(await used(page, 'nightUsedActions')).not.toContain('witch_poison');
});

test('the little girl holds the button in the middle to peek', async ({ page }) => {
  await practice(page, 'little_girl');
  await page.evaluate(() => (window as any).__BOT_MATCH__.setSpeed(4));
  const hold = page.locator('[data-shv2-primary=hold]:enabled');
  await expect(hold).toBeVisible({ timeout: 40_000 });
  await page.evaluate(() => (window as any).__BOT_MATCH__.setSpeed(1));
  const box = (await hold.boundingBox())!;
  expect(Math.abs(box.x + box.width / 2 - 422)).toBeLessThan(5);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await expect.poll(() => page.evaluate(() => (window as any).__WEREWOLF_ENGINE__.getClientView('player_001').littleGirlPeekResults.length), { timeout: 8000 }).toBe(1);
  await page.mouse.up();
});

test('a finished match shows its scores on a phone', async ({ page }) => {
  await practice(page, 'villager');
  await page.evaluate(() => (window as any).__BOT_MATCH__.setSpeed(40));
  const list = page.locator('.result-dialog .match-scoreboard-list');
  await expect.poll(async () => {
    const skip = page.locator('.jscene-controls button:visible, .cine-skip:visible').first();
    if (await skip.count()) await skip.click({ timeout: 500 }).catch(() => {});
    return list.count();
  }, { timeout: 90_000 }).toBe(1);
  // It once had no height at all: nobody could see who had been who
  expect((await list.boundingBox())!.height).toBeGreaterThan(110);
});

test('leaving a match stops the sounds of the village, coming back starts them', async ({ page }) => {
  await practice(page, 'villager');
  const sound = () => page.evaluate(() => (window as any).__PLAYGROUND_SCENE__.worldEnv.ambientAudio.ctx?.state);
  await expect.poll(sound).toBe('running');
  await page.click('#gh-leave');
  await page.click('#dtl-confirm-leave-ok');
  await expect.poll(sound).toBe('suspended');
  // A tap wakes sleeping sound on phones: not this one
  await page.locator('#dtl-btn-quick-play').waitFor();
  await page.touchscreen.tap(5, 5);
  await page.waitForTimeout(500);
  expect(await sound()).toBe('suspended');
  await page.click('#dtl-btn-quick-play');
  await expect.poll(sound).toBe('running');
});
