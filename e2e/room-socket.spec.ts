import { expect, test } from '@playwright/test';
import { act, api, cmd, connect, register, say } from './helpers/roomPlayers';

/** Room rules over real HTTP and WebSocket connections; no browser page needed. */
const BASE = `http://localhost:${process.env.PLAYWRIGHT_PORT || 5193}`;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const last = (p: any, t: string) => p.inbox.filter((m: any) => m.t === t).at(-1);

test.setTimeout(45_000);
test('private and full rooms, host rights, kick, reconnect mid-match', async () => {
  const people = [];
  for (let i = 0; i < 8; i++) people.push(await register(BASE, `Người ${i}`));
  const [host, a, b, c, d, e, late, stranger] = people;
  const { room } = await api(BASE, host, '/api/rooms', { name: 'Phòng kín', maxPlayers: 6, isPrivate: true, password: '1234' });
  const code = room.code;
  await expect(api(BASE, a, `/api/rooms/${code}/join`, { password: 'sai' })).rejects.toThrow(/40\d/);
  await connect(BASE, host, code);
  for (const p of [a, b, c, d, e]) {
    await api(BASE, p, `/api/rooms/${code}/join`, { password: '1234' });
    await connect(BASE, p, code);
  }
  await expect(api(BASE, late, `/api/rooms/${code}/join`, { password: '1234' })).rejects.toThrow(/40\d/);

  // Not in the room: no live connection
  await connect(BASE, stranger, code).catch(() => {});
  await wait(200);
  expect(stranger.room).toBeNull();
  expect(last(stranger, 'bye')).toBeTruthy();

  // Only the host starts, kicks and hands over
  for (const p of [host, a, b, c, d, e]) say(p, { t: 'ready', ready: true });
  await wait(150);
  say(a, { t: 'start' });
  say(a, { t: 'kick', id: b.id });
  await wait(200);
  expect(host.match).toBeNull();
  expect(host.room.members).toHaveLength(6);
  say(host, { t: 'kick', id: e.id });
  await wait(200);
  expect(host.room.members).toHaveLength(5);
  expect(last(e, 'bye')).toBeTruthy();
  await api(BASE, late, `/api/rooms/${code}/join`, { password: '1234' });
  await connect(BASE, late, code);
  say(late, { t: 'ready', ready: true });
  await wait(150);
  say(host, { t: 'start' });
  await expect.poll(() => late.match?.view.phase).toBe('ROLE_REVEAL');

  // Reconnecting in the middle of a match gives the same role back and no one else's
  const role = b.match.view.selfRole;
  b.ws!.close();
  await expect.poll(() => host.room.members.find((p: any) => p.id === b.id).online).toBe(false);
  b.match = null;
  await connect(BASE, b, code);
  await expect.poll(() => b.match?.view.selfRole).toBe(role);
  const wolf = (r: string | null) => r === 'werewolf' || r === 'white_wolf';
  for (const p of b.match.view.players) if (p.playerId !== b.id && !wolf(role)) expect(p.visibleRoleId).toBeNull();
  for (const p of [host, a, b, c, d, late]) act(p);
  await expect.poll(() => host.match.view.phase, { timeout: 10_000 }).toBe('NIGHT');

  // Acting out of turn or voting at night is refused
  cmd(a, { cmd: 'vote', target: host.id });
  await expect.poll(() => last(a, 'res')?.r?.ok ?? last(a, 'res')?.ok).toBe(false);
  for (const p of people) p.ws?.close();
});
