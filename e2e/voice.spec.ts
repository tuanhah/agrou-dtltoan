import { Browser, chromium, expect, firefox, Page, test } from '@playwright/test';
import { act, api, connect, openInRoom, Player, register, say } from './helpers/roomPlayers';

/** Real audio through the real voice server: who receives whose sound in every part of a match. */
const BASE = `http://localhost:${process.env.PLAYWRIGHT_PORT || 5193}`;
// Drawing on the graphics card where there is one: several games at once are too much for the processor
const ARGS = [...(process.env.VOICE_SOFTWARE_GL ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : ['--enable-gpu']), '--use-fake-device-for-media-stream'];
/** VOICE_BROWSER=msedge or firefox runs the same checks there. */
const channel = process.env.VOICE_BROWSER ?? 'chrome';
const FAST = { cupid: 5, seer: 5, guard: 5, werewolves: 14, white_wolf: 5, witch: 5, pied_piper: 5, election: 15, discussion: 40, vote: 15, hunter: 5, chief: 5 };

// The shared settings name chrome.exe, which would silently replace the browser asked for here
test.use({ launchOptions: {} });
test.describe.configure({ mode: 'parallel' });
test.setTimeout(110_000);

const isFirefox = channel === 'firefox';
const launch = (allowMic = true) => isFirefox
  ? firefox.launch({
    firefoxUserPrefs: {
      'media.navigator.streams.fake': true, 'media.navigator.permission.disabled': allowMic,
      'permissions.default.microphone': allowMic ? 1 : 2, 'media.autoplay.default': 0,
    },
  })
  : chromium.launch({ channel, args: [...ARGS, allowMic ? '--use-fake-ui-for-media-stream' : '--deny-permission-prompts'] });

async function open(browser: Browser, p: Player, code: string, viewport = { width: 900, height: 540 }, mic = true, asleep = false): Promise<Page> {
  const ctx = await browser.newContext({ viewport, baseURL: BASE, permissions: mic && !isFirefox ? ['microphone'] : [] });
  // A step that hangs says so at once
  ctx.setDefaultTimeout(12_000);
  ctx.setDefaultNavigationTimeout(60_000);
  const page = await ctx.newPage();
  expect(await page.evaluate(() => navigator.userAgent)).toMatch({ msedge: /Edg\//, firefox: /Firefox\// }[channel] ?? /Chrome\/(?!.*Edg)/);
  await openInRoom(page, BASE, p, code);
  await expect(page.locator('#gh-room-code')).toContainText(code, { timeout: 60_000 });
  if (asleep) await page.evaluate(() => (window as any).__CHARACTER_GAME__.loop.sleep());
  return page;
}
const talk = async (page: Page) => {
  await page.click('#cv-btn-mic');
  await page.selectOption('#cv-mode', 'open');
  await expect(page.locator('#cv-btn-mic')).toContainText('Mic bật');
};
const bytes = (page: Page) => page.evaluate(() => (window as any).__VOICE_LINK__.receivedBytes() as Promise<Record<string, number>>);
/** Ids whose sound arrives now: more than the few bytes of an empty line in 1.5 seconds. */
async function heard(page: Page): Promise<string[]> {
  const a = await bytes(page);
  await page.waitForTimeout(1500);
  const b = await bytes(page);
  return Object.keys(b).filter((id) => b[id] - (a[id] ?? 0) > 1200).sort();
}
const telemetry = (page: Page) => page.evaluate(() => (window as any).__CHAT_VOICE_HUD__.getTelemetry());

async function room(count: number, body: Record<string, unknown> = {}) {
  const people: Player[] = [];
  for (let i = 0; i < count; i++) people.push(await register(BASE, `Người ${i + 1}`));
  const { room: r } = await api(BASE, people[0], '/api/rooms', { name: 'Voice', maxPlayers: Math.max(6, count), timings: FAST, ...body });
  for (const p of people.slice(1)) await api(BASE, p, `/api/rooms/${r.code}/join`, {});
  return { people, code: r.code as string };
}

test('a whole match: lobby, night, wolves, day, the dead', async () => {
  const browser = await launch();
  const { people, code } = await room(6, { deck: { werewolf: 2 } });
  // Seats are kept while the pages load one after another; the picture stands still to spare the processor
  for (const p of people) await connect(BASE, p, code);
  const pages: Page[] = [];
  for (const p of people) pages.push(await open(browser, p, code, undefined, true, true));
  for (const page of pages) await talk(page);
  // Nobody hears an id they should not; each page names itself by the local alias, never here
  const others = (i: number, of = people.map((_, k) => k)) => of.filter((k) => k !== i).map((k) => people[k].id).sort();
  await expect.poll(() => heard(pages[0]), { timeout: 30_000 }).toEqual(others(0));
  await expect.poll(() => heard(pages[5]), { timeout: 30_000 }).toEqual(others(5));

  for (const page of pages) await page.click('[data-act=ready]');
  await pages[0].click('[data-act=start]');
  for (const page of pages) await page.locator('#dtl-ri-understood').click();
  const view = (page: Page) => page.evaluate(() => {
    const m = (window as any).__PLAYGROUND_SCENE__.network.match;
    return m && { phase: m.view.phase, step: m.view.nightStep, role: m.view.selfRole, alive: m.view.selfIsAlive, match: m.view.matchId };
  });
  await expect.poll(async () => (await view(pages[0]))?.phase, { timeout: 30_000 }).toBe('NIGHT');
  const roles = await Promise.all(pages.map(async (p) => (await view(p))!.role as string));
  const wolves = roles.flatMap((r, i) => (r === 'werewolf' ? [i] : []));
  const villagers = roles.flatMap((r, i) => (r === 'werewolf' ? [] : [i]));
  expect(wolves).toHaveLength(2);

  await expect.poll(async () => (await view(pages[0]))?.step, { timeout: 40_000 }).toBe('werewolves');
  // Microphones came back by themselves for the pack only
  await expect.poll(() => heard(pages[wolves[0]]), { timeout: 10_000 }).toEqual([people[wolves[1]].id]);
  expect(await Promise.all(villagers.map((i) => heard(pages[i])))).toEqual(villagers.map(() => []));
  for (const i of villagers) expect((await telemetry(pages[i])).micState).toBe('forbidden-by-phase');
  expect((await telemetry(pages[wolves[0]])).voiceChannel).toBe('wolf_pack');
  await pages[wolves[0]].screenshot({ path: 'test-results/voice-wolves.png' });
  const victim = villagers[0];
  for (const i of wolves) {
    await pages[i].evaluate((target) => {
      const net = (window as any).__PLAYGROUND_SCENE__.network;
      return net.command({ cmd: 'act', action: 'werewolf_kill', targets: [target] });
    }, people[victim].id);
  }

  await expect.poll(async () => (await view(pages[wolves[0]]))?.phase, { timeout: 60_000 }).not.toBe('NIGHT');
  expect((await view(pages[victim]))!.alive).toBe(false);
  const living = people.map((_, k) => k).filter((k) => k !== victim);
  // The dead hear the village, the village does not hear the dead
  await expect.poll(() => heard(pages[wolves[0]]), { timeout: 15_000 }).toEqual(others(wolves[0], living));
  expect(await heard(pages[victim])).toEqual(others(victim));
  expect((await telemetry(pages[victim])).voiceChannel).toBe('spirit_forest');
  await browser.close();
});

test('push-to-talk, single players, hearing, quality, leaving', async () => {
  const browser = await launch();
  const { people, code } = await room(2);
  const [a, b] = [await open(browser, people[0], code, { width: 1366, height: 768 }), await open(browser, people[1], code)];
  expect((await telemetry(a)).micEnabled).toBe(false);
  await b.click('#cv-btn-mic');
  await expect(b.locator('#cv-btn-mic')).toContainText('Mic bật');
  expect(await heard(a)).toEqual([]);
  await b.locator('body').press('Escape');
  await b.keyboard.down('KeyV');
  await expect.poll(() => heard(a), { timeout: 15_000 }).toEqual([people[1].id]);
  await a.waitForFunction(() => document.querySelector('.gh-seat.speaking .gh-seat-voice.mic'), null, { polling: 'raf', timeout: 10_000 });
  await a.screenshot({ path: 'test-results/voice-speaking.png' });
  await b.keyboard.up('KeyV');
  await expect.poll(() => heard(a), { timeout: 10_000 }).toEqual([]);

  // The panel stands beside the map, never on it
  const mapBefore = await a.locator('.gh-map').boundingBox();
  await a.click('#cv-btn-sound');
  await expect(a.locator('.vp-player')).toHaveCount(1);
  expect(await a.locator('.gh-map').boundingBox()).toEqual(mapBefore);
  const [panel, map] = [await a.locator('.vp').boundingBox(), await a.locator('.gh-map').boundingBox()];
  expect(panel!.x).toBeGreaterThanOrEqual(map!.x + map!.width);
  await expect(a.locator('#vp-quality')).toContainText('trễ', { timeout: 10_000 });
  const element = () => a.evaluate(() => {
    const [v] = [...(window as any).__VOICE_LINK__.voices.values()];
    return { volume: Math.round(v.audio.volume * 100), muted: v.audio.muted };
  });
  await a.locator('#vp-master').fill('50');
  await a.locator('.vp-player input').fill('40');
  expect(await element()).toEqual({ volume: 20, muted: false });
  await a.screenshot({ path: 'test-results/voice-panel.png' });
  await a.locator('.vp-player button').click();
  expect((await element()).muted).toBe(true);
  await expect(a.locator('.gh-seat-voice')).toHaveCount(1);
  await a.locator('.vp-player button').click();
  // The check uses its own copy: the game microphone stays closed
  await a.click('#vp-test');
  await a.waitForFunction(() => document.querySelectorAll('#vp-meter i.on').length > 2, null, { polling: 'raf', timeout: 10_000 });
  expect((await telemetry(a)).micEnabled).toBe(false);
  await a.click('.vp-close');

  // Not hearing also stops the download
  await b.selectOption('#cv-mode', 'open');
  await expect.poll(() => heard(a), { timeout: 10_000 }).toEqual([people[1].id]);
  await a.click('#cv-btn-hear');
  await expect.poll(() => heard(a), { timeout: 10_000 }).toEqual([]);
  await a.click('#cv-btn-hear');
  await expect.poll(() => heard(a), { timeout: 10_000 }).toEqual([people[1].id]);

  // Leaving gives the microphone back
  const track = await b.evaluateHandle(() => (window as any).__CHAT_VOICE_HUD__.getVoiceAdapter().getStream().getAudioTracks()[0]);
  await b.evaluate(() => (window as any).__DTL_TITLE__.requestReturnToLobby());
  await b.click('#dtl-confirm-leave-ok');
  await expect.poll(() => track.evaluate((t: MediaStreamTrack) => t.readyState)).toBe('ended');
  await expect.poll(() => bytes(a)).toEqual({});
  await browser.close();
});

test('comes back after the network is gone', async () => {
  const browser = await launch();
  const { people, code } = await room(2);
  const [a, b] = [await open(browser, people[0], code), await open(browser, people[1], code)];
  await talk(b);
  await expect.poll(() => heard(a), { timeout: 20_000 }).toEqual([people[1].id]);
  await b.evaluate(() => (window as any).__PLAYGROUND_SCENE__.network.socket.close());
  // Same microphone, without another click
  await expect.poll(() => heard(a), { timeout: 30_000 }).toEqual([people[1].id]);
  expect((await telemetry(b)).streamAcquisitionCount).toBe(1);
  // Only the audio connection breaks
  await b.evaluate(() => (window as any).__VOICE_LINK__.retry());
  await expect(b.locator('#cv-btn-mic')).toHaveAttribute('data-mic', 'lost');
  await expect.poll(() => heard(a), { timeout: 30_000 }).toEqual([people[1].id]);
  await browser.close();
});

test('refused permission, missing device, unplugged microphone', async () => {
  const browser = await launch(false);
  const { people, code } = await room(1);
  const page = await open(browser, people[0], code, undefined, false);
  await page.click('#cv-btn-mic');
  await expect(page.locator('#cv-voice-status')).toContainText('Micro bị chặn');
  expect((await telemetry(page)).micEnabled).toBe(false);
  await page.evaluate(() => { navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('', 'NotFoundError')); });
  await page.click('#cv-btn-mic');
  await expect(page.locator('#cv-voice-status')).toContainText('Không tìm thấy micro');
  await page.evaluate(() => {
    navigator.mediaDevices.getUserMedia = async () => new AudioContext().createMediaStreamDestination().stream;
  });
  await page.click('#cv-btn-mic');
  await expect(page.locator('#cv-btn-mic')).toContainText('Mic bật');
  await page.evaluate(() => (window as any).__CHAT_VOICE_HUD__.getVoiceAdapter().getStream().getAudioTracks()[0].onended());
  await expect(page.locator('#cv-voice-status')).toContainText('ngắt kết nối');
  await browser.close();
});

test('a tampered client gets nothing', async () => {
  const { people, code } = await room(6, { deck: { werewolf: 2 } });
  for (const p of people) await connect(BASE, p, code);
  const last = (p: Player, t: string) => p.inbox.filter((m) => m.t === t).at(-1);
  const ask = async (p: Player, q: unknown, token = last(p, 'voice').token) => {
    const rid = String(Math.random());
    say(p, { t: 'sfu', rid, token, q });
    await expect.poll(() => p.inbox.find((m) => m.t === 'sfuRes' && m.rid === rid)).toBeTruthy();
    return p.inbox.find((m) => m.t === 'sfuRes' && m.rid === rid);
  };
  // Everybody's arrival changes everybody's rights: wait for the last change
  await expect.poll(() => people.every((p) => last(p, 'voice')?.sendTo.length === 5)).toBe(true);
  const lobbyToken = last(people[1], 'voice').token;
  for (const p of people) expect((await ask(p, { op: 'join' })).ok).toBe(true);
  for (const p of people.slice(1)) say(p, { t: 'ready', ready: true });
  await expect.poll(() => people[0].room.startProblem).toBeNull();
  say(people[0], { t: 'start' });
  await expect.poll(() => people.every((p) => p.match)).toBe(true);
  people.forEach((p) => act(p));
  await expect.poll(() => people[0].match.view.nightStep, { timeout: 40_000 }).toBe('werewolves');
  const villager = people.find((p) => p.match.view.selfRole !== 'werewolf')!;
  const wolf = people.find((p) => p.match.view.selfRole === 'werewolf')!;
  await expect.poll(() => last(wolf, 'voice').channel).toBe('wolf_pack');
  expect(last(villager, 'voice')).toMatchObject({ channel: null, sendTo: [], hearFrom: [] });
  expect((await ask(villager, { op: 'send' })).error).toBe('forbidden');
  expect((await ask(villager, { op: 'send' }, last(wolf, 'voice').token)).error).toBe('token');
  expect((await ask(villager, { op: 'join' }, lobbyToken)).error).toBe('token');
  say(wolf, { t: 'speak', on: true, level: 0.8 });
  say(wolf, { t: 'speak', on: false, level: 0 });
  await new Promise((r) => setTimeout(r, 500));
  for (const p of people.filter((x) => x.match.view.selfRole !== 'werewolf')) {
    expect(p.inbox.some((m) => m.t === 'speak')).toBe(false);
    expect(JSON.stringify(p.inbox)).not.toContain('wolf_pack');
  }
  people.forEach((p) => p.ws?.close());
});
