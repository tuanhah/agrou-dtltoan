import { expect, Page, test } from '@playwright/test';
import { Player, act, api, cmd, connect, openInRoom, register, say } from './helpers/roomPlayers';

/** Friends, player menu, notebook, scenes, history and titles, with real accounts and real rooms. */
const BASE = `http://localhost:${process.env.PLAYWRIGHT_PORT || 5193}`;
const QUICK = { cupid: 5, seer: 9, guard: 5, werewolves: 5, white_wolf: 5, witch: 5, pied_piper: 5, election: 15, discussion: 15, vote: 15, hunter: 5, chief: 5 };
const shot = (page: Page, name: string) => page.screenshot({ path: `test-results/upgrade-${name}.png` });

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && !m.location().url.endsWith('donate-qr.png') && errors.push(m.text()));
  return errors;
}
const makePlayers = async (names: string[]) => {
  const out: Player[] = [];
  for (const n of names) out.push(await register(BASE, n));
  return out;
};
/** Where a player's character is on the page. */
const spot = (page: Page, id: string) => page.evaluate((pid) => {
  const scene = (window as any).__PLAYGROUND_SCENE__;
  const actor = scene.findMatchActorById(pid) ?? scene.remotePlayers.get(pid);
  const cam = scene.cameras.main;
  const box = scene.game.canvas.getBoundingClientRect();
  const v = cam.worldView;
  return { x: box.left + ((actor.x - v.x) / v.width) * box.width, y: box.top + ((actor.y - 40 - v.y) / v.height) * box.height };
}, id);

/** Whole on the screen, and no panel with a sideways scroll bar. */
const fits = (page: Page, sel: string) => page.evaluate(async (s) => {
  const el = document.querySelector<HTMLElement>(s)!;
  // Measured at rest, not while it slides in
  await Promise.all(el.getAnimations().map((a) => a.finished));
  const r = el.getBoundingClientRect();
  const wide = [el, ...el.querySelectorAll<HTMLElement>('.k-modal-body, .jr-pages')].some((x) => x.scrollWidth > x.clientWidth + 1);
  return r.left >= -1 && r.top >= -1 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1 && !wide;
}, sel);

test.setTimeout(170_000);

test('friends, an invitation into a private room of 4, and the player menu', async ({ page, browser }) => {
  const errors = watchErrors(page);
  const [me, linh, minh, an] = await makePlayers(['Toàn', 'Linh', 'Minh', 'An']);
  await api(BASE, linh, '/api/friends/add', { publicId: me.id });

  const [n, v] = me.cookie.split('=');
  await page.context().addCookies([{ name: n, value: v, url: BASE }]);
  await page.goto('/lobby');
  await expect(page.locator('.dtl-friend-count')).toHaveText('1');
  await page.click('#dtl-btn-friends');
  await page.click('#dtl-friends [data-tab=received]');
  await page.click('#dtl-friends [data-do=accept]');
  await page.click('#dtl-friends [data-tab=friends]');
  await expect(page.locator('#dtl-friends .k-row')).toContainText('Linh');
  await page.keyboard.press('Escape');
  await expect(page.locator('#dtl-friends')).toHaveCount(0);

  // A request reaches the open page by itself
  await api(BASE, minh, '/api/friends/add', { publicId: me.id });
  await expect(page.locator('.k-noteCard', { hasText: 'Minh muốn kết bạn' })).toBeVisible();

  // The friend's private room: in without the password, by invitation only
  const { room } = await api(BASE, linh, '/api/rooms', { name: 'Phòng của Linh', maxPlayers: 8, isPrivate: true, password: '1234' });
  await connect(BASE, linh, room.code);
  await api(BASE, linh, `/api/rooms/${room.code}/invite`, { publicId: me.id });
  const invite = page.locator('.k-noteCard', { hasText: 'mời bạn vào' });
  await expect(invite).toContainText('Phòng của Linh');
  await shot(page, 'invite');
  await invite.getByRole('button', { name: 'Vào phòng' }).click();
  await expect(page.locator('#gh-room-code')).toContainText(room.code, { timeout: 40_000 });
  for (const p of [minh, an]) {
    await api(BASE, p, `/api/rooms/${room.code}/join`, { password: '1234' });
    await connect(BASE, p, room.code);
  }
  await expect(page.locator('.gh-seat[data-id]')).toHaveCount(4);
  say(an, { t: 'state', s: { x: 700, y: 640, direction: 'south', animation: 'idle', appearanceId: 'male', isSitting: false, isOnFloor: false, seatId: null, emote: null, emoteAt: null } });
  await expect.poll(() => page.evaluate((id) => Boolean((window as any).__PLAYGROUND_SCENE__.remotePlayers.get(id)), an.id)).toBe(true);

  // Menu from the list, then sound for this one player only
  await page.click('#gh-open-roster');
  await page.click(`.gh-seat[data-id="${an.id}"]`);
  const menu = page.locator('#player-menu');
  await expect(menu).toContainText(an.id);
  await expect(menu.getByRole('button', { name: 'Kết bạn' })).toBeVisible();
  await expect(menu.locator('[data-do=kick], [data-do=vote], [data-do=target], [data-mark]')).toHaveCount(0);
  await menu.locator('[data-do=mute]').click();
  await expect(page.locator(`.gh-seat[data-id="${an.id}"] .gh-seat-voice`)).toHaveCount(1);
  await shot(page, 'menu-lobby');
  await menu.locator('[data-do=mute]').click();
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();

  // Menu at a character, whole on the screen at every size
  for (const [width, height] of [[2560, 1440], [1920, 1080], [1366, 768], [1280, 720], [768, 1024], [844, 390]]) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(350);
    const at = await spot(page, an.id);
    await page.mouse.click(at.x, at.y);
    await expect(menu).toBeVisible();
    expect(await fits(page, '#player-menu'), `${width}x${height}`).toBe(true);
    await shot(page, `menu-${width}`);
    await page.mouse.click(5, 5);
    await expect(menu).toBeHidden();
  }
  await page.setViewportSize({ width: 1440, height: 900 });

  // Report, once
  await page.click('#gh-open-roster');
  await page.click(`.gh-seat[data-id="${an.id}"]`);
  await menu.locator('[data-do=report]').click();
  await page.locator('#dtl-report input[value=spam]').check();
  await page.click('#dtl-report [data-send]');
  await expect(page.locator('#dtl-toast')).toContainText('Đã gửi báo cáo');

  // Four people cannot start: the rule of six stands
  for (const p of [linh, minh, an]) say(p, { t: 'ready', ready: true });
  await page.click('[data-act=ready]');
  await expect.poll(() => linh.room?.startProblem ?? '').not.toBe('');
  for (const p of [linh, minh, an]) p.ws?.close();
  expect(errors).toEqual([]);
  void browser;
});

test('8 players: scenes, notebook, vote from the menu, then history and titles', async ({ page }) => {
  const errors = watchErrors(page);
  const players = await makePlayers(['Toàn', 'Linh', 'Minh', 'An', 'Vy', 'Nam', 'Hà', 'Khoa']);
  const [me, ...rest] = players;
  const { room } = await api(BASE, me, '/api/rooms', { name: 'Làng Tám Người', maxPlayers: 8, timings: QUICK, deck: { werewolf: 3, seer: 1, guard: 1, witch: 1 } });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript(() => {
    const seen: string[] = ((window as any).__SCENES__ = []);
    new MutationObserver(() => {
      const el = document.querySelector<HTMLElement>('.cine');
      const name = el && !el.hidden ? el.classList[1] : '';
      if (name && seen[seen.length - 1] !== name) seen.push(name);
    }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'hidden'] });
  });
  await openInRoom(page, BASE, me, room.code);
  await expect(page.locator('#gh-room-code')).toContainText(room.code, { timeout: 40_000 });
  for (const p of rest) {
    await api(BASE, p, `/api/rooms/${room.code}/join`, {});
    await connect(BASE, p, room.code);
  }
  await expect(page.locator('#gh-journal')).toBeHidden();
  await page.click('[data-act=ready]');
  for (const p of rest) say(p, { t: 'ready', ready: true });
  await page.click('[data-act=start]');
  await expect(page.locator('.cine.start')).toBeVisible();
  await page.waitForTimeout(700);
  await shot(page, 'scene-start');
  // The role card waits for the opening scene, then comes by itself
  await page.locator('#dtl-ri-understood').click();
  rest.forEach((p) => act(p));

  const view = () => page.evaluate(() => (window as any).__WEREWOLF_ENGINE__.getClientView('player_001'));
  let hold = true;
  const driver = setInterval(() => rest.forEach((p) => {
    if (hold && p.match?.view.phase === 'DAY_VOTE') return;
    const villager = rest.find((x) => x.match?.view.selfIsAlive && x.match.view.selfRole === 'villager');
    // The wolves leave the player in the browser alone, so that they get to vote
    const v = p.match?.view;
    if (v?.availableActions.includes('werewolf_kill') && !v.nightUsedActions.includes('werewolf_kill')) {
      const prey = villager ?? rest.find((x) => x.match?.view.selfIsAlive && x.match.view.selfRole !== 'werewolf');
      if (prey) cmd(p, { cmd: 'act', action: 'werewolf_kill', targets: [prey.id] });
    } else act(p, villager?.id);
  }), 400);
  const taken = new Set<string>();
  let voted = false;
  let noted = false;
  try {
    const end = Date.now() + 110_000;
    while (Date.now() < end) {
      const now = await view();
      const scene = await page.evaluate(() => { const el = document.querySelector<HTMLElement>('.cine'); return el && !el.hidden ? el.classList[1] : ''; });
      if (scene && !taken.has(scene)) {
        taken.add(scene);
        await page.waitForTimeout(500);
        await shot(page, `scene-${scene}`);
      }
      if (!noted && now.phase === 'NIGHT' && !scene) {
        noted = true;
        const other = now.players.find((p: any) => p.playerId !== now.viewerId);
        await page.keyboard.press('n');
        const row = page.locator(`#dtl-journal [data-id="${other.playerId}"]`);
        await row.locator('[data-mark=wolf]').click();
        await row.locator('select').selectOption('witch');
        await row.locator('input').fill('Im lặng khi bỏ phiếu');
        await expect(page.locator('#dtl-journal article')).toHaveCount(7);
        expect(await fits(page, '#dtl-journal')).toBe(true);
        await shot(page, 'journal');
        await page.keyboard.press('Escape');
        await expect(page.locator('#dtl-journal')).toBeHidden();
        await page.keyboard.press('n');
        await expect(row.locator('input')).toHaveValue('Im lặng khi bỏ phiếu');
        await expect(row.locator('[data-mark=wolf]')).toHaveAttribute('aria-pressed', 'true');
        await page.keyboard.press('n');
        await page.locator('#gh-journal').click();
        await page.locator('#dtl-journal [data-close]').click();
      }
      if (!voted && now.phase === 'DAY_VOTE' && now.selfIsAlive && !scene) {
        const target = now.players.find((p: any) => p.isAlive && p.playerId !== now.viewerId);
        const at = await spot(page, target.playerId);
        // The left button keeps its meaning (choose); the right one opens the menu
        await page.mouse.click(at.x, at.y, { button: 'right' });
        const menu = page.locator('#player-menu');
        await expect(menu.locator('[data-do=vote]')).toHaveText('Chọn để bỏ phiếu');
        await shot(page, 'menu-vote');
        await menu.locator('[data-do=vote]').click();
        await expect(page.locator('#vhud-own-choice')).toContainText('Chưa chốt');
        await page.click('#vhud-confirm-btn');
        await expect(page.locator('#vhud-own-choice')).toContainText('Phiếu của bạn: ', { timeout: 5000 });
        voted = true;
        hold = false;
      } else if (now.phase === 'DAY_VOTE' && !now.selfIsAlive) hold = false;
      if (now.phase === 'GAME_OVER' && (await page.locator('#gh-result:not(.hidden)').count())) break;
      await page.waitForTimeout(150);
    }
    await expect(page.locator('#gh-result li[data-player-id]')).toHaveCount(8);
    expect(voted).toBe(true);
    // People against people: the winners' coins are shown and reach the wallet
    await expect(page.locator('#gh-result .match-coin-pill').first()).toBeVisible();
    const board = (await view()).scoreboard.entries.find((e: any) => e.playerId === 'player_001');
    const session = await page.evaluate(() => fetch('/api/auth/me').then((r) => r.json()));
    expect(session.user.coins).toBe(1500 + board.rewardCoins);
    await shot(page, 'result');
    const scenes: string[] = await page.evaluate(() => (window as any).__SCENES__);
    expect(scenes.slice(0, 4)).toEqual(['start', 'night', 'wolves', 'dawn']);
    expect(scenes).toContain('vote');
    expect(scenes[scenes.length - 1]).toBe('end');
    expect(noted).toBe(true);

    // The first finished match opens the first title
    await expect(page.locator('.k-noteCard', { hasText: 'Người mới của làng' })).toBeVisible();
    await shot(page, 'achievement');
    await page.locator('.k-noteCard', { hasText: 'Người mới của làng' }).getByRole('button').click();
    await page.click('#gh-result [data-close]', { force: true }).catch(() => {});
    await page.locator('[data-title=new]').click();
    await expect(page.locator('[data-title=new]')).toHaveText('Đang dùng');
    await shot(page, 'titles');
    await page.click('#dtl-player-profile [data-tab=history]');
    await expect(page.locator('.pf-match')).toHaveCount(1);
    await shot(page, 'history');
    await page.click('.pf-match');
    await expect(page.locator('.pf-player')).toHaveCount(8);
    for (const [width, height] of [[1920, 1080], [768, 1024], [844, 390], [390, 844], [1440, 900]]) {
      await page.setViewportSize({ width, height });
      await page.waitForTimeout(150);
      expect(await fits(page, '#dtl-player-profile .k-modal'), `${width}x${height}`).toBe(true);
      await shot(page, `match-${width}`);
    }
  } finally {
    clearInterval(driver);
    for (const p of rest) p.ws?.close();
  }
  expect(errors).toEqual([]);
});
