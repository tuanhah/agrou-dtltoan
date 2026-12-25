import { expect, test } from '@playwright/test';

/** The game sits behind the login screen: answer the session check without creating a real account. */
test.beforeEach(async ({ page }) => {
  const user = {
    userId: 'e2e', publicId: 'DTL-000000', displayName: 'Bạn', email: 'e2e@example.com', avatar: 'male', character: 'male',
    profileAvatar: { type: 'game', id: 'male' }, ownedAvatars: ['male'], coins: 0, owned: [],
    equip: { badge: null, frame: null }, settings: { sound: false, reducedMotion: false }, createdAt: 0,
  };
  await page.route('**/api/auth/me', (route) => route.fulfill({ json: { ok: true, authenticated: true, user } }));
});

/** The browser remembers which role guides were read; a new match after a reload must still show its own. */
test('bot match: the role is shown again after a reload', async ({ page }) => {
  await page.goto('/');
  for (let i = 0; i < 2; i++) {
    if (i) await page.reload();
    await page.click('#dtl-btn-quick-play', { timeout: 15_000 });
    await page.click('#btn-open-bots', { timeout: 30_000 });
    await page.selectOption('#bot-seats', '6');
    await page.click('#bot-start');
    await page.locator('#dtl-ri-understood').click({ timeout: 10_000 });
    await expect(page.locator('#gh-phase-title')).toHaveText('Đêm 1');
  }
});

/** Plays a full match against bots through the real UI, using whatever controls are offered. */
test('bot match: setup, play through and see the result', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto('/');
  await page.click('#dtl-btn-quick-play', { timeout: 15_000 });
  await page.waitForFunction(() => (window as any).__BOT_MATCH__ && (window as any).__PLAYGROUND_SCENE__);

  await page.click('#btn-open-bots');
  await page.selectOption('#bot-seats', '6');
  await page.selectOption('#bot-role', 'seer');
  await page.click('#bot-start');
  await page.locator('#dtl-ri-understood').click();
  const banner = page.locator('#phase-banner');
  await expect(banner).toContainText('dậy đi');
  await expect(banner).toContainText('Tiên Tri dậy đi, hãy soi một người.', { timeout: 30_000 });
  await expect(banner.locator('.phb-you')).toBeVisible();
  await page.screenshot({ path: 'test-results/bot-banner.png' });
  await page.setViewportSize({ width: 844, height: 390 });
  await page.waitForTimeout(500);
  await page.screenshot({ path: 'test-results/bot-banner-phone.png' });
  await page.setViewportSize({ width: 1366, height: 768 });
  await expect(page.locator('#rfx-resolve-night')).toHaveCount(0);
  // Same rules and order, just a faster match clock than the player's ×3 button
  await page.evaluate(() => (window as any).__BOT_MATCH__.setSpeed(8));

  const panel = page.locator('#rfx-skill-menu');
  const result = page.locator('#bot-modal li[data-player-id]');
  let sawChat = false;
  let sawVote = false;
  // With a dead human the bots finish the election within a second at this speed: watch every frame
  await page.evaluate(() => {
    const w = window as any;
    w.__sawElection = false;
    setInterval(() => (w.__sawElection ||= w.__WEREWOLF_ENGINE__.getPhase() === 'DAY_VOTE' && document.querySelector('#vhud-title')?.textContent === 'BẦU TRƯỞNG LÀNG'), 50);
  });
  let shotElection = false;
  // The board lists everybody only while the player list is open
  if ((await page.locator('#gh-open-roster').getAttribute('aria-expanded')) === 'false') await page.click('#gh-open-roster');
  const deadline = Date.now() + 100_000;
  while (!(await result.count()) && Date.now() < deadline) {
    const phase = await page.evaluate(() => (window as any).__WEREWOLF_ENGINE__.getPhase());
    if (phase === 'NIGHT' && (await panel.locator('.shv2-ask, [data-shv2-clear]').count())) {
      const target = await page.evaluate(() => (window as any).__ROLE_SKILL_MENU__.getTargeting()?.valid[0]);
      if (target) {
        await page.evaluate((id) => (window as any).__ROLE_SKILL_MENU__.pickTargetById(id), target);
        await panel.locator('[data-shv2-primary]').click({ timeout: 1000 }).catch(() => {});
      }
    } else if (phase === 'DAY_DISCUSSION') {
      // The dawn scene plays first; the talk itself (15 s at this speed) may not end before an election was seen
      await expect.poll(() => page.evaluate(() => (window as any).__sawElection), { timeout: 8000 }).toBe(true);
      if (!sawChat) await page.screenshot({ path: 'test-results/bot-chief.png' });
      if (!sawChat && (await page.getByText(/đáng nghi|chưa rõ ai|treo nhầm|có gì lạ|mình nghi|sẽ bầu/i).count())) {
        sawChat = true;
        await page.screenshot({ path: 'test-results/bot-chat.png' });
      }
      if (sawChat) await page.locator('#bot-vote-now').click({ timeout: 1000 }).catch(() => {});
    } else if (phase === 'DAY_VOTE') {
      const row = page.locator('.vhud-row:not([disabled])').first();
      // A player who died in the night watches the vote without choosing
      const alive = await page.evaluate(() => (window as any).__WEREWOLF_ENGINE__.getClientView('player_001').selfIsAlive);
      if (!sawVote && (await (alive ? row : page.locator('.vhud-board')).isVisible())) {
        sawVote = true;
        console.log('vote seen, alive:', alive);
        await expect(page.locator('#vhud-resolve-btn')).toBeHidden();
      }
      await row.click({ timeout: 1000 }).catch(() => {});
      if (!shotElection && (await page.locator('#vhud-title').textContent()) === 'BẦU TRƯỞNG LÀNG') {
        shotElection = true;
        await page.screenshot({ path: 'test-results/bot-election.png' });
      }
      await page.locator('#vhud-confirm-btn').click({ timeout: 1000 }).catch(() => {});
      await page.screenshot({ path: 'test-results/bot-vote.png' });
    }
    // The map shows exactly the living chief's sign, whatever the phase, and nobody sits on a grave
    await expect.poll(() => page.evaluate(() => {
      const w = window as any, s = w.__PLAYGROUND_SCENE__, v = w.__WEREWOLF_ENGINE__.getClientView('player_001');
      const chief = v.players.filter((p: any) => p.isAlive && p.isVillageChief).map((p: any) => p.playerId).join();
      const signs = [s.player, ...s.campfireActors].filter((a: any) => a.hasMayorCrown()).map((a: any) => a.playerId).join();
      const onGrave = v.players.filter((p: any) => !p.isAlive && s.findMatchActorById(p.playerId)?.visible).length;
      return v.phase === 'LOBBY' || (signs === chief && (v.phase !== 'NIGHT' || v.nightNumber < 2 || onGrave === 0));
    }), { timeout: 8000 }).toBe(true);
    await page.waitForTimeout(400);
  }
  await expect(result).toHaveCount(6);
  await expect(page.locator('#bot-modal')).toContainText('Chơi với bot không nhận xu');
  await expect(page.locator('#bot-modal .match-coin-pill')).toHaveCount(0);
  await page.screenshot({ path: 'test-results/bot-result.png' });
  expect(sawChat).toBe(true);
  expect(sawVote).toBe(true);
  await page.locator('#bot-modal [data-bot-close]').click();
  await expect(page.locator('body')).not.toHaveClass(/bot-match/);
  expect(errors).toEqual([]);
});
