import { expect, test } from '@playwright/test';
import { phoneProblems } from './helpers/phoneLayout';
import { act, api, cmd, connect, openInRoom, Player, register, say } from './helpers/roomPlayers';

/** The host switches rules on in the browser; the match in the room then follows them. */
const BASE = `http://localhost:${process.env.PLAYWRIGHT_PORT || 5193}`;
const PC = { width: 1366, height: 768 };
const PHONE = { width: 844, height: 390 };
test.setTimeout(150_000);

test('rules of the room, early vote and last words', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const people: Player[] = [];
  for (const n of ['Toàn', 'Linh', 'Minh', 'An', 'Vy', 'Nam']) people.push(await register(BASE, n));
  const [me, ...rest] = people;
  const timings = { cupid: 5, seer: 5, guard: 5, werewolves: 5, white_wolf: 5, witch: 5, pied_piper: 5, election: 15, discussion: 90, vote: 60, hunter: 5, chief: 5 };
  const { room } = await api(BASE, me, '/api/rooms', { name: 'Luật mới', maxPlayers: 6, timings, deck: { werewolf: 1 } });
  await page.setViewportSize(PC);
  await openInRoom(page, BASE, me, room.code);
  await expect(page.locator('#gh-room-code')).toContainText(room.code, { timeout: 40_000 });
  for (const p of rest) {
    await api(BASE, p, `/api/rooms/${room.code}/join`, {});
    await connect(BASE, p, room.code);
  }

  await page.click('#gh-settings');
  await page.click('#dtl-set-room');
  await page.click('[data-rs-tab=rules]');
  for (const id of ['calmFirstNight', 'lastWords', 'revealRoles']) await page.check(`[data-room-rule=${id}]`);
  await page.screenshot({ path: 'test-results/rules-tab-1366.png' });
  await page.setViewportSize(PHONE);
  await page.screenshot({ path: 'test-results/rules-tab-844.png' });
  await page.setViewportSize(PC);
  await page.click('#rs-submit');
  await expect.poll(() => rest[0].room.rules).toMatchObject({ calmFirstNight: true, lastWords: true, revealRoles: true, hiddenVotes: false });

  await page.click('[data-act=ready]');
  for (const p of rest) say(p, { t: 'ready', ready: true });
  await page.click('[data-act=start]');
  await page.locator('#dtl-ri-understood').click();
  // The others play every phase up to the talk; from there on this test decides
  const driver = setInterval(() => rest.forEach((p) => p.match?.view.phase !== 'DAY_DISCUSSION' && p.match?.view.voteSnapshot?.kind !== 'execution' && act(p)), 400);
  try {
    const ready = page.locator('[data-act=ready-vote]');
    await expect(ready).toBeVisible({ timeout: 60_000 });
    // Calm first night: everybody is still here
    await expect(page.locator('#gh-count')).toHaveText('6/6 còn sống');
    await page.click('#gh-open-roster');
    await expect(page.locator('#gh-roles')).toContainText('Ma Sói');
    await ready.click();
    await expect(ready).toHaveAttribute('aria-pressed', 'true');
    await page.screenshot({ path: 'test-results/early-vote-1366.png' });
    await page.click('#gh-open-roster');
    await page.setViewportSize(PHONE);
    await page.waitForTimeout(500);
    expect(await phoneProblems(page)).toEqual([]);
    await page.screenshot({ path: 'test-results/early-vote-844.png' });
    for (const p of rest.slice(0, 3)) cmd(p, { cmd: 'readyToVote', on: true });
    await expect(page.locator('#gh-phase-sub')).toHaveText('Bỏ phiếu');

    const condemned = rest.find((p) => p.match.view.selfRole !== 'werewolf')!;
    for (const p of rest) if (p !== condemned) cmd(p, { cmd: 'vote', target: condemned.id });
    cmd(condemned, { cmd: 'vote', target: me.id });
    await page.evaluate((id) => (window as any).__WEREWOLF_ENGINE__.run('player_001', { cmd: 'vote', target: id }, () => {}), condemned.id);
    await expect(page.locator('.phase-banner')).toContainText(`${condemned.name}, hãy nói lời cuối`, { timeout: 15_000 });
    await expect(page.locator('#gh-phase-sub')).toHaveText('Lời trăn trối');
    say(condemned, { t: 'chat', text: 'Mình là dân thật mà', tmp: 'z' });
    await expect(page.locator('#cv-messages')).toContainText('Mình là dân thật mà');
    await page.screenshot({ path: 'test-results/last-words-844.png' });
    await expect(page.locator('#gh-count')).toHaveText('5/6 còn sống', { timeout: 40_000 });
    await expect(page.locator(`.gh-seat[data-id="${condemned.id}"]`)).toContainText('Đã chết · ');
  } finally {
    clearInterval(driver);
    for (const p of rest) p.ws?.close();
  }
  expect(errors).toEqual([]);
});
