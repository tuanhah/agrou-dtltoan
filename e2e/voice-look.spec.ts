import { expect, test } from '@playwright/test';
import { api, connect, openInRoom, register } from './helpers/roomPlayers';

/** How voice looks: in the world, on a phone held sideways, and before a game. */
const BASE = `http://localhost:${process.env.PLAYWRIGHT_PORT || 5193}`;
test.use({ permissions: ['microphone'], launchOptions: { channel: 'chrome', args: ['--enable-gpu', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] } });
test.setTimeout(90_000);

test('speaking sign, phone panel and microphone check before a room', async ({ browser }) => {
  const people = [await register(BASE, 'Toàn'), await register(BASE, 'Linh Đan')];
  const { room } = await api(BASE, people[0], '/api/rooms', { name: 'Voice', maxPlayers: 12 });
  await api(BASE, people[1], `/api/rooms/${room.code}/join`, {});
  await connect(BASE, people[1], room.code);
  const seat = { x: 500, y: 400, direction: 'south', animation: 'seated_idle', appearanceId: 'default-female', isSitting: true, isOnFloor: false, seatId: 'seat_06', emote: null, emoteAt: null, actionAt: null, targetId: null };
  people[1].ws!.send(JSON.stringify({ t: 'state', s: seat }));
  const speaking = setInterval(() => people[1].ws!.send(JSON.stringify({ t: 'speak', on: true, level: 0.7 })), 200);

  const desk = await (await browser.newContext({ viewport: { width: 1366, height: 768 }, permissions: ['microphone'] })).newPage();
  await openInRoom(desk, BASE, people[0], room.code);
  await expect(desk.locator('.gh-seat.speaking')).toContainText('Linh Đan', { timeout: 40_000 });
  await desk.waitForFunction((id) => (window as any).__PLAYGROUND_SCENE__.findActorById(id)?.isVoiceSpeakingVisualActive(), people[1].id);
  await desk.waitForTimeout(600);
  await desk.screenshot({ path: 'test-results/look-speaking.png' });
  await desk.click('#cv-btn-sound');
  await desk.waitForTimeout(300);
  await desk.screenshot({ path: 'test-results/look-panel.png' });
  await desk.close();

  const phone = await (await browser.newContext({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true, permissions: ['microphone'] })).newPage();
  await openInRoom(phone, BASE, people[0], room.code);
  await expect(phone.locator('#gh-room-code')).toContainText(room.code, { timeout: 40_000 });
  await phone.tap('#cv-btn-mic');
  await expect(phone.locator('#cv-btn-mic')).toContainText('Mic bật');
  await phone.screenshot({ path: 'test-results/look-phone-dock.png' });
  await phone.tap('#cv-btn-sound');
  await expect(phone.locator('.vp-player')).toHaveCount(1);
  await phone.screenshot({ path: 'test-results/look-phone.png' });
  await phone.close();
  clearInterval(speaking);

  const lobby = await (await browser.newContext({ viewport: { width: 1366, height: 768 }, permissions: ['microphone'] })).newPage();
  const [name, value] = people[1].cookie.split('=');
  await lobby.context().addCookies([{ name, value, url: BASE }]);
  await lobby.goto(BASE);
  await lobby.click('#dtl-lobby-settings-open');
  await lobby.click('#dtl-set-voice');
  await lobby.click('#vp-test');
  await lobby.waitForFunction(() => document.querySelectorAll('#vp-meter i.on').length > 2, null, { polling: 'raf' });
  await lobby.screenshot({ path: 'test-results/look-lobby.png' });
  await lobby.click('#vp-echo');
  await expect(lobby.locator('#vp-test-note')).toContainText('Xong', { timeout: 15_000 });
  await lobby.keyboard.press('Escape');
  await expect(lobby.locator('.vp')).toHaveCount(0);
  people[1].ws!.close();
});
