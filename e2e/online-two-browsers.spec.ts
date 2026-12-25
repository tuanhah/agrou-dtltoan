import { expect, Page, test } from '@playwright/test';
import { act, api, connect, openInRoom, Player, register, say } from './helpers/roomPlayers';

/** Two real pages in one room: voice, reload in the middle of a match, being kicked. */
const BASE = `http://localhost:${process.env.PLAYWRIGHT_PORT || 5193}`;
test.use({
  permissions: ['microphone'],
  launchOptions: {
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
  },
});
test.setTimeout(100_000);

const seatState = (page: Page) => page.evaluate(() => {
  const p = (window as any).__PLAYGROUND_SCENE__.player;
  return p.stateMachine.isSeated as boolean;
});

test('voice between two pages, reload mid-match, kick', async ({ browser }) => {
  const people: Player[] = [];
  for (const n of ['Toàn', 'Linh', 'Minh', 'An', 'Vy', 'Nam']) people.push(await register(BASE, n));
  const [a, b, ...rest] = people;
  const timings = { cupid: 5, seer: 5, guard: 5, werewolves: 5, white_wolf: 5, witch: 5, pied_piper: 5, election: 15, discussion: 60, vote: 15, hunter: 5, chief: 5 };
  const { room } = await api(BASE, a, '/api/rooms', { name: 'Voice', maxPlayers: 6, timings });
  for (const p of [b, ...rest]) await api(BASE, p, `/api/rooms/${room.code}/join`, {});
  for (const p of rest) await connect(BASE, p, room.code);

  const errors: string[] = [];
  const open = async (p: Player) => {
    const ctx = await browser.newContext({ viewport: { width: 1024, height: 600 }, permissions: ['microphone'] });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(e.message));
    await openInRoom(page, BASE, p, room.code);
    await expect(page.locator('#gh-room-code')).toContainText(room.code, { timeout: 40_000 });
    return page;
  };
  const pa = await open(a);
  const pb = await open(b);
  await expect.poll(() => seatState(pa), { timeout: 15_000 }).toBe(true);
  await expect.poll(() => seatState(pb), { timeout: 15_000 }).toBe(true);
  await pa.screenshot({ path: 'test-results/two-lobby.png' });

  // Nobody's microphone is on before they ask for it
  await expect(pa.locator('#cv-btn-mic')).toContainText('Mic tắt');
  for (const p of [pa, pb]) {
    await p.click('#cv-btn-mic');
    // Out of sight on computers: the sound panel has the same choice
    await p.locator('#cv-mode').selectOption('open', { force: true });
  }
  // Received sound, not just a connection: the audio bytes keep growing on both sides
  const heard = (page: Page) => page.evaluate(async () => {
    const by: Record<string, number> = (await (window as any).__VOICE_LINK__?.receivedBytes()) ?? {};
    return Object.values(by).reduce((a, b) => a + b, 0);
  });
  await expect.poll(() => heard(pa), { timeout: 20_000 }).toBeGreaterThan(2000);
  await expect.poll(() => heard(pb), { timeout: 20_000 }).toBeGreaterThan(2000);
  // The test microphone only beeps for a moment each second: look at every frame
  await pa.waitForFunction(() => document.querySelector('.gh-seat.speaking')?.textContent?.includes('Linh'), null, { timeout: 10_000, polling: 'raf' });

  // A match, then a reload in the middle of it
  await pa.click('[data-act=ready]');
  await pb.click('[data-act=ready]');
  for (const p of rest) say(p, { t: 'ready', ready: true });
  await pa.click('[data-act=start]');
  for (const p of [pa, pb]) await p.locator('#dtl-ri-understood').click();
  await expect.poll(() => rest[0].match?.view.phase).toBe('ROLE_REVEAL');
  rest.forEach((p) => act(p));
  await expect(pa.locator('#gh-phase-title')).toHaveText('Đêm 1', { timeout: 15_000 });
  // The election first, so that the reloaded page must also bring back the chief's sign
  const driver = setInterval(() => rest.forEach((p) => act(p)), 400);
  const signs = (page: Page) => page.evaluate(() => {
    const s = (window as any).__PLAYGROUND_SCENE__;
    return s ? [s.player, ...s.campfireActors].filter((x: any) => x.hasMayorCrown()).map((x: any) => x.displayName) : [];
  });
  const chief = () => rest.map((p) => p.match?.view.players.find((x: any) => x.isAlive && x.isVillageChief)?.displayName).find(Boolean);
  await expect.poll(chief, { timeout: 60_000 }).toBeTruthy();
  clearInterval(driver);
  await expect.poll(() => signs(pa)).toEqual([chief()]);
  const role = await pb.locator('.gh-role-text b').textContent();
  await pb.reload();
  await expect(pb.locator('#gh-phase-title')).toHaveText(/Đêm 1|Ngày 1/, { timeout: 40_000 });
  await expect(pb.locator('.gh-role-text b')).toHaveText(role!);
  await expect.poll(() => signs(pb), { timeout: 10_000 }).toEqual([chief()]);
  await expect(pb.locator('#dtl-ri-understood')).toBeHidden();
  await pb.screenshot({ path: 'test-results/two-reload.png' });
  for (const p of rest) p.ws?.close();
  await pa.close();
  await pb.close();
  expect(errors).toEqual([]);
});

test('a kicked player goes back to the lobby screen', async ({ page }) => {
  const [host, me] = [await register(BASE, 'Chủ'), await register(BASE, 'Khách')];
  const { room } = await api(BASE, host, '/api/rooms', { name: 'Kick', maxPlayers: 12 });
  await connect(BASE, host, room.code);
  await api(BASE, me, `/api/rooms/${room.code}/join`, {});
  await openInRoom(page, BASE, me, room.code);
  await expect(page.locator('#gh-room-code')).toContainText(room.code, { timeout: 40_000 });
  await expect(page.locator('[data-act=start]')).toHaveCount(0);
  say(host, { t: 'kick', id: me.id });
  await expect(page.locator('#dtl-btn-quick-play')).toBeVisible({ timeout: 10_000 });
  await page.screenshot({ path: 'test-results/kicked.png' });
  host.ws?.close();
});
