import { expect, Page, test } from '@playwright/test';
import { Player, act, api, connect, openInRoom, register, say } from './helpers/roomPlayers';

/**
 * A real 12-player room: one player in the browser, eleven on plain room connections.
 * It registers accounts, so run it against a copy of the project, not the server people play on.
 */
const BASE = `http://localhost:${process.env.PLAYWRIGHT_PORT || 5193}`;
const NAMES = ['Toàn', 'Linh', 'Minh', 'An', 'Vy', 'Nam', 'Hà', 'Khoa', 'Lan', 'Huy', 'Mai', 'Dũng'];
const SIZES = [[1920, 1080], [1600, 900], [1366, 768], [1280, 720], [1024, 768], [844, 390], [667, 375]];

/** Nothing may stick out of the window, overlap another panel, or squash the map. */
async function checkLayout(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = [];
    const shown = (sel: string) => {
      const el = document.querySelector<HTMLElement>(sel);
      const r = el?.getBoundingClientRect();
      return el && r && r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden' ? { el, r } : null;
    };
    const parts = ['.gh-header', '.gh-viewport', '.gh-dock', '.gh-roster', '.vhud-board', '.cv-chat-panel'];
    const boxes = parts.map((sel) => ({ sel, box: shown(sel) })).filter((x) => x.box);
    for (const { sel, box } of boxes) {
      const r = box!.r;
      if (r.left < -1 || r.top < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1) out.push(`${sel} leaves the window`);
      // Phones show the map a little larger than its slot; the slot cuts the trees at the edges
      if (sel !== '.gh-viewport' && box!.el.scrollWidth > box!.el.clientWidth + 1) out.push(`${sel} content wider than the panel`);
    }
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
      const [a, b] = [boxes[i].box!.r, boxes[j].box!.r];
      if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1) out.push(`${boxes[i].sel} overlaps ${boxes[j].sel}`);
    }
    // Dock parts stay in their own column and inside the dock
    // Phones held sideways have no dock: its parts stand in two columns beside the map, inside the window
    const dock = shown('.gh-dock')?.r ?? new DOMRect(0, 0, innerWidth, innerHeight);
    const map = shown('.gh-viewport')!.r;
    for (const el of document.querySelectorAll<HTMLElement>('.gh-dock button, .gh-dock select, .gh-dock small, .gh-dock b, .gh-header button, .gh-header b, .gh-header h1')) {
      const r = el.getBoundingClientRect();
      if (!r.width || el.closest('.gh-emote-box, .shv2-journal')) continue;
      const part = el.closest('.gh-dock > div, .gh-header > div') as HTMLElement;
      const slot = part.getBoundingClientRect();
      if (!part.matches('.gh-emotes') && Math.min(slot.right, map.right) - Math.max(slot.left, map.left) > 1 && Math.min(slot.bottom, map.bottom) - Math.max(slot.top, map.top) > 1) out.push(`${part.className} covers the map`);
      if (r.left < slot.left - 2 || r.right > slot.right + 2) out.push(`${el.id || el.className || el.textContent} leaves its slot`);
      if (el.closest('.gh-dock') && (r.top < dock.top - 1 || r.bottom > dock.bottom + 1)) out.push(`${el.id || el.className || el.textContent} leaves the dock`);
    }
    const canvas = document.querySelector('#game-container canvas')!;
    const c = canvas.getBoundingClientRect();
    if (Math.abs(c.width / c.height - 1672 / 941) > 0.03) out.push(`map ratio ${c.width}x${c.height}`);
    return out;
  });
}

/** Twelve accounts in one room; the first one is in the browser. */
async function fullRoom(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  // The donation QR picture is supplied by the owner and may not be there yet
  page.on('console', (m) => m.type() === 'error' && !m.location().url.endsWith('donate-qr.png') && errors.push(m.text()));
  const players: Player[] = [];
  for (const n of NAMES) players.push(await register(BASE, n));
  const [me, ...rest] = players;
  const quick = { cupid: 5, seer: 9, guard: 5, werewolves: 5, white_wolf: 5, witch: 5, pied_piper: 5, election: 15, discussion: 15, vote: 15, hunter: 5, chief: 5 };
  const { room } = await api(BASE, me, '/api/rooms', { name: 'Làng Ánh Lửa', maxPlayers: 12, timings: quick, deck: { werewolf: 5, seer: 1, guard: 1, witch: 1 } });
  const code = room.code as string;
  await page.setViewportSize({ width: 1920, height: 1080 });
  await openInRoom(page, BASE, me, code);
  await expect(page.locator('#gh-room-code')).toContainText(code, { timeout: 40_000 });

  const problems: string[] = [];
  const sweep = async (label: string) => {
    for (const [width, height] of SIZES) {
      await page.setViewportSize({ width, height });
      await page.waitForTimeout(200);
      for (const p of await checkLayout(page)) problems.push(`${label} ${width}x${height}: ${p}`);
      await page.screenshot({ path: `test-results/${label}-${width}.png` });
    }
    await page.setViewportSize({ width: 1920, height: 1080 });
  };
  const fill = async () => {
    for (const p of rest) {
      await api(BASE, p, `/api/rooms/${code}/join`, {});
      await connect(BASE, p, code);
    }
    await expect(page.locator('.gh-seat[data-id]')).toHaveCount(12);
  };
  return { me, rest, errors, problems, sweep, fill };
}

test.setTimeout(260_000);
test('lobby of 12: chat, ready, start button, layout at every size', async ({ page }) => {
  const { rest, errors, problems, sweep, fill } = await fullRoom(page);
  // Alone the host cannot start, and no development tool is on screen
  await expect(page.locator('[data-act=start]')).toBeDisabled();
  await expect(page.locator('#dev-tools, #btn-open-bots, #hud-panel')).toHaveCount(0);
  await fill();
  say(rest[0], { t: 'chat', text: 'Mọi người sẵn sàng chưa? <b>x</b>', tmp: 'a' });
  await expect(page.locator('#cv-messages')).toContainText('Mọi người sẵn sàng chưa? <b>x</b>');
  await page.fill('#cv-input', 'Mình sẵn sàng rồi!');
  await page.press('#cv-input', 'Enter');
  await expect.poll(() => rest[3].inbox.some((m) => m.t === 'chat' && m.m.text === 'Mình sẵn sàng rồi!')).toBe(true);
  await expect(page.locator('.cv-msg.is-pending')).toHaveCount(0);
  await page.click('[data-act=ready]');
  await expect(page.locator('[data-act=start]')).toBeDisabled();
  for (const p of rest) say(p, { t: 'ready', ready: true });
  await expect(page.locator('[data-act=start]')).toBeEnabled();

  await sweep('lobby');
  for (const p of rest) p.ws?.close();
  expect(problems).toEqual([]);
  expect(errors).toEqual([]);
});

test('12 players: a whole match from start to result', async ({ page }) => {
  const { rest, errors, problems, sweep, fill } = await fullRoom(page);
  await fill();
  await page.click('[data-act=ready]');
  for (const p of rest) say(p, { t: 'ready', ready: true });

  await page.click('[data-act=start]');
  await page.locator('#dtl-ri-understood').click();
  rest.forEach((p) => act(p));
  const role = () => page.evaluate(() => (window as any).__WEREWOLF_ENGINE__.getClientView('player_001'));
  const doneSizes = new Set<string>();
  const driver = setInterval(() => rest.forEach((p) => {
    // Everybody votes for one villager, so there is a hanging to watch and the wolves win soon
    if (p.match?.view.phase === 'DAY_VOTE' && !doneSizes.has('vote')) return;
    const villager = rest.find((x) => x.match?.view.selfIsAlive && x.match.view.selfRole === 'villager');
    act(p, villager?.id);
  }), 400);
  try {
    const result = page.locator('#gh-result li[data-player-id]');
    let sawJudgment = false;
    const deadline = Date.now() + 170_000;
    while (!(await result.count()) && Date.now() < deadline) {
      const v = await role();
      if (v.phase === 'NIGHT' && !doneSizes.has('night')) {
        doneSizes.add('night');
        await sweep('night');
      }
      if (v.phase === 'DAY_DISCUSSION' && !doneSizes.has('day')) {
        doneSizes.add('day');
        await page.screenshot({ path: 'test-results/day-1920.png' });
      }
      if (v.phase === 'DAY_VOTE' && !doneSizes.has('vote')) {
        await expect(page.locator('#vhud-resolve-btn')).toBeHidden();
        // Day 1 opens with the election of the chief
        await expect(page.locator('#gh-phase-sub')).toHaveText('Bầu Trưởng Làng');
        await expect(page.locator('#vhud-title')).toHaveText('BẦU TRƯỞNG LÀNG');
        if (v.selfIsAlive) {
          await page.locator('.vhud-row:not([disabled])').first().click();
          await sweep('vote');
          await page.click('#vhud-confirm-btn');
          await expect(page.locator('#vhud-own-choice')).toContainText('Phiếu của bạn: ', { timeout: 5000 });
        }
        doneSizes.add('vote');
      }
      if (!sawJudgment && (await page.locator('.jscene-layer:not(.hidden)').count())) {
        sawJudgment = true;
        await page.waitForTimeout(1500);
        await page.screenshot({ path: 'test-results/judgment-1920.png' });
      }
      const primary = page.locator('[data-shv2-primary=target]');
      if (v.phase === 'NIGHT' && (await primary.count())) {
        const seat = page.locator('.gh-seat.pick').first();
        if (await seat.count()) {
          await seat.click({ timeout: 1000 }).catch(() => {});
          await page.screenshot({ path: `test-results/skill-${v.selfRole}.png` });
          await primary.click({ timeout: 1000 }).catch(() => {});
        }
      }
      if (!v.selfIsAlive && !doneSizes.has('ghost')) {
        doneSizes.add('ghost');
        await page.waitForTimeout(3000);
        await page.screenshot({ path: 'test-results/ghost-1920.png' });
      }
      await page.waitForTimeout(250);
    }
    await expect(result).toHaveCount(12);
    await page.screenshot({ path: 'test-results/result-1920.png' });
    expect(sawJudgment).toBe(true);
    await page.click('#gh-result [data-close]');
    await expect(page.locator('#gh-phase-title')).toHaveText('Sảnh chờ', { timeout: 40_000 });
    await page.waitForTimeout(500);
    await page.screenshot({ path: 'test-results/lobby-again-1920.png' });
  } finally {
    clearInterval(driver);
    for (const p of rest) p.ws?.close();
  }
  expect(problems).toEqual([]);
  expect(errors).toEqual([]);
});
