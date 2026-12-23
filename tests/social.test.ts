import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
// @ts-expect-error plain JavaScript server module
import { DtlAuthStore, createDtlApiMiddleware } from '../server/dtlAuthCore.mjs';
// @ts-expect-error plain JavaScript server module
import { attachSocialSocket } from '../server/socialSocket.mjs';
import { World, act, seeded } from './helpers/roomWorld';

const PASSWORD = 'matkhau-test';
interface Player { cookie: string; id: string; userId: string; inbox: any[]; leave: (() => void) | null }

let dir: string;
let store: any;
let server: http.Server;
let base: string;
let now: number;
let players: Player[];

const open = async () => {
  store = new DtlAuthStore({ persistPath: path.join(dir, 'store.json'), adminIds: 'DTL-100001' });
  store.social.now = () => now;
  server = http.createServer(createDtlApiMiddleware(store));
  attachSocialSocket(server, store, () => true);
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as any).port}`;
};
const shut = async () => {
  server.closeAllConnections();
  await new Promise((r) => server.close(r));
  store.social.close();
};
async function call(who: Player | null, method: string, url: string, body?: unknown) {
  const res = await fetch(`${base}/api/${url}`, {
    method, headers: { 'Content-Type': 'application/json', Cookie: who?.cookie ?? '' }, ...(body !== undefined && { body: JSON.stringify(body) }),
  });
  return { status: res.status, data: (await res.json()) as any };
}
const signUp = async (name: string): Promise<Player> => {
  const res = await fetch(`${base}/api/auth/register`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ displayName: name, email: `${name}@example.com`, password: PASSWORD }),
  });
  const { user } = (await res.json()) as any;
  return { cookie: (res.headers.get('set-cookie') ?? '').split(';')[0], id: user.publicId, userId: user.userId, inbox: [], leave: null };
};
/** Opens the notification line without a socket. */
const goOnline = (p: Player) => {
  p.leave = store.social.connect(store.usersById.get(p.userId), (m: any) => p.inbox.push(m));
};
const befriend = async (a: Player, b: Player) => {
  await call(a, 'POST', 'friends/add', { publicId: b.id });
  expect((await call(b, 'POST', 'friends/accept', { publicId: a.id })).data.relation).toBe('friend');
};
const result = (id: string, over: Record<string, unknown> = {}, people = players) => ({
  matchId: id, roomName: 'Làng thử', mode: 'Cổ điển', startedAt: now - 600_000, endedAt: now, winner: 'villager', reasonVi: 'Hết Sói', nights: 2, log: ['Đêm 1'],
  players: people.map((p, i) => ({
    playerId: p.id, displayName: `P${i}`, roleId: i === 0 ? 'werewolf' : 'seer', isAlive: i > 0, won: i > 0, isMvp: i === 1, score: 10 * i, highlights: ['Soi trúng Sói'],
    wasChief: false, wolfFinds: i === 1 ? 5 : 0, witchSaves: 0, guardBlocks: 0, correctVotes: 0, ...over,
  })),
});

beforeEach(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dtl-social-'));
  now = Date.now();
  await open();
  players = [];
  for (const name of ['an', 'binh', 'chi']) players.push(await signUp(name));
});
afterEach(async () => {
  await shut();
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('Friends', () => {
  it('needs a session on every address', async () => {
    for (const [method, url] of [
      ['GET', 'friends'], ['GET', 'friends?q=an'], ['POST', 'friends/add'], ['GET', 'players/me'], ['GET', 'matches'], ['GET', 'matches/x'],
      ['POST', 'reports'], ['POST', 'profile/title'], ['POST', 'rooms/X/invite'], ['POST', 'invites/x/accept'],
    ]) expect((await call(null, method, url, method === 'POST' ? {} : undefined)).status, url).toBe(401);
  });

  it('sends, takes back, declines, accepts and ends', async () => {
    const [an, binh] = players;
    goOnline(binh);
    expect((await call(an, 'POST', 'friends/add', { publicId: an.id })).status).toBe(400);
    expect((await call(an, 'POST', 'friends/add', { publicId: 'DTL-9' })).status).toBe(404);
    expect((await call(an, 'POST', 'friends/add', { publicId: { $ne: 1 } })).status).toBe(404);
    expect((await call(an, 'POST', 'friends/add', { publicId: binh.id })).data.relation).toBe('sent');
    expect(binh.inbox.at(-1)).toMatchObject({ t: 'request', from: { publicId: an.id } });
    // Nobody can accept their own request
    expect((await call(an, 'POST', 'friends/accept', { publicId: binh.id })).status).toBe(404);
    await call(an, 'POST', 'friends/cancel', { publicId: binh.id });
    expect((await call(binh, 'POST', 'friends/accept', { publicId: an.id })).status).toBe(404);
    await call(an, 'POST', 'friends/add', { publicId: binh.id });
    expect((await call(binh, 'POST', 'friends/decline', { publicId: an.id })).data.relation).toBe('none');
    await befriend(an, binh);
    const list = (await call(an, 'GET', 'friends')).data;
    expect(list.friends).toHaveLength(1);
    expect(list.friends[0]).toMatchObject({ publicId: binh.id, status: 'online' });
    expect(JSON.stringify(list)).not.toMatch(/userId|email|password|u_[0-9a-f]{8}/);
    await call(binh, 'POST', 'friends/remove', { publicId: an.id });
    expect((await call(an, 'GET', 'friends')).data.friends).toEqual([]);
  });

  it('makes friends when both ask, and only once', async () => {
    const [an, binh] = players;
    await call(an, 'POST', 'friends/add', { publicId: binh.id });
    expect((await call(binh, 'POST', 'friends/add', { publicId: an.id })).data.relation).toBe('friend');
    expect((await call(binh, 'POST', 'friends/add', { publicId: an.id })).status).toBe(409);
    expect((await call(an, 'GET', 'friends')).data).toMatchObject({ received: [], sent: [], friends: [{ publicId: binh.id }] });
  });

  it('keeps a blocked player away without telling them', async () => {
    const [an, binh] = players;
    await befriend(an, binh);
    goOnline(an);
    await call(an, 'POST', 'friends/block', { publicId: binh.id });
    const before = an.inbox.length;
    expect((await call(binh, 'POST', 'friends/add', { publicId: an.id })).status).toBe(200);
    expect(an.inbox).toHaveLength(before);
    expect((await call(an, 'GET', 'friends')).data).toMatchObject({ friends: [], received: [], blocked: [{ publicId: binh.id }] });
    expect((await call(binh, 'GET', 'friends?q=an')).data.results.map((r: any) => r.publicId)).not.toContain(an.id);
    expect((await call(binh, 'GET', `players/${an.id}`)).data.profile.relation).toBe('none');
    await call(an, 'POST', 'friends/unblock', { publicId: binh.id });
    await befriend(binh, an);
  });

  it('limits a flood of requests', async () => {
    const [an] = players;
    const others: Player[] = [];
    for (let i = 0; i < 11; i++) others.push(await signUp(`nguoi${i}`));
    const codes: number[] = [];
    for (const o of others) codes.push((await call(an, 'POST', 'friends/add', { publicId: o.id })).status);
    expect(codes.slice(0, 10).every((c) => c === 200)).toBe(true);
    expect(codes[10]).toBe(429);
  });
});

describe('Room invites', () => {
  const room = async (host: Player, input: Record<string, unknown> = {}) =>
    (await call(host, 'POST', 'rooms', { name: 'Làng vui', maxPlayers: 6, ...input })).data.room.code as string;

  it('lets a friend into a private room, once and in time', async () => {
    const [an, binh, chi] = players;
    const code = await room(an, { isPrivate: true, password: 'bimat' });
    const ask = (from: Player, to: Player) => call(from, 'POST', `rooms/${code}/invite`, { publicId: to.id });
    expect((await ask(an, binh)).status).toBe(403);
    await befriend(an, binh);
    expect((await ask(an, binh)).status).toBe(409);
    goOnline(binh);
    expect((await ask(binh, an)).status).toBe(403);
    expect((await ask(an, binh)).status).toBe(200);
    expect((await ask(an, binh)).status).toBe(409);
    const { invite } = binh.inbox.at(-1);
    expect(invite).toMatchObject({ code, from: { publicId: an.id }, playerCount: 1 });
    // The invitation is personal
    expect((await call(chi, 'POST', `invites/${invite.id}/accept`)).status).toBe(404);
    expect((await call(binh, 'POST', `invites/${invite.id}/accept`)).data.room.code).toBe(code);
    expect((await call(binh, 'POST', `invites/${invite.id}/accept`)).status).toBe(404);
    // A plain member of a private room may not invite
    await befriend(binh, chi);
    goOnline(chi);
    expect((await ask(binh, chi)).status).toBe(403);
  });

  it('refuses expired invites, full rooms, running matches and a host who left', async () => {
    const [an, binh, chi] = players;
    await befriend(an, binh);
    goOnline(binh);
    const code = await room(an);
    const send = async () => {
      now += 6 * 60_000;
      expect((await call(an, 'POST', `rooms/${code}/invite`, { publicId: binh.id })).status).toBe(200);
      return `invites/${binh.inbox.at(-1).invite.id}/accept`;
    };
    let url = await send();
    now += 121_000;
    expect((await call(binh, 'POST', url)).status).toBe(410);
    url = await send();
    const live = store.rooms.get(code);
    live.matchPlayerIds = [an.id];
    expect((await call(binh, 'POST', url)).status).toBe(409);
    live.matchPlayerIds = null;
    live.maxPlayers = 1;
    expect((await call(binh, 'POST', url)).status).toBe(409);
    live.maxPlayers = 6;
    await call(chi, 'POST', `rooms/${code}/join`, {});
    await call(an, 'POST', `rooms/${code}/leave`, {});
    expect((await call(binh, 'POST', url)).status).toBe(409);
    expect(live.players.some((p: any) => p.publicId === binh.id)).toBe(false);
  });

  it('moves a player out of the old lobby but never out of a running match', async () => {
    const [an, binh] = players;
    await befriend(an, binh);
    goOnline(binh);
    const [mine, other] = [await room(an), await room(binh)];
    await call(an, 'POST', `rooms/${mine}/invite`, { publicId: binh.id });
    const url = `invites/${binh.inbox.at(-1).invite.id}/accept`;
    store.rooms.get(other).matchPlayerIds = [binh.id];
    expect((await call(binh, 'POST', url)).status).toBe(409);
    store.rooms.get(other).matchPlayerIds = null;
    expect((await call(binh, 'POST', url)).status).toBe(200);
    expect(store.rooms.has(other)).toBe(false);
  });
});

describe('History, achievements and titles', () => {
  it('counts a match once and keeps it after a restart', async () => {
    const [an, binh, chi] = players;
    goOnline(binh);
    expect(store.recordMatch(result('M1', {}, [an, binh]))).toBe(true);
    expect(store.recordMatch(result('M1', {}, [an, binh]))).toBe(false);
    expect(binh.inbox.filter((m) => m.t === 'achievements')).toEqual([{ t: 'achievements', ids: ['new', 'detective'] }]);
    await shut();
    await open();
    const me = (await call(binh, 'GET', 'players/me')).data.profile;
    expect(me).toMatchObject({ matches: 1, wins: 1, mvps: 1, playMs: 600_000, favouriteRole: 'seer', relation: 'self' });
    expect(me.achievements.find((a: any) => a.id === 'detective')).toMatchObject({ progress: 5, unlockedAt: now });
    expect(me.achievements.find((a: any) => a.id === 'legend')).toMatchObject({ progress: 1, unlockedAt: null });
    const detail = await call(an, 'GET', 'matches/M1');
    expect(detail.data.match).toMatchObject({ winner: 'villager', mvpName: 'P1', players: [{ role: 'werewolf', isMe: true }, { role: 'seer', isMvp: true }] });
    // Only the people who played it may open a match
    expect((await call(chi, 'GET', 'matches/M1')).status).toBe(404);
  });

  it('shows newest matches first, page by page, without gaps', async () => {
    const [an] = players;
    for (let i = 0; i < 23; i++) {
      // Some end in the very same millisecond
      if (i % 3 === 0) now += 1000;
      store.recordMatch(result(`M${String(i).padStart(2, '0')}`, {}, [an]));
    }
    const seen: string[] = [];
    let next: string | null = '';
    const sizes: number[] = [];
    while (next !== null) {
      const { data }: any = await call(an, 'GET', `matches?before=${next}`);
      sizes.push(data.items.length);
      seen.push(...data.items.map((m: any) => m.id));
      next = data.next;
    }
    expect(sizes).toEqual([10, 10, 3]);
    expect(new Set(seen).size).toBe(23);
    expect(seen).toEqual([...seen].sort().reverse());
    expect((await call(an, 'GET', "matches?before=1' OR 1=1")).data.items).toHaveLength(10);
  });

  it('gives titles only for unlocked achievements; the browser cannot unlock anything', async () => {
    const [an, binh] = players;
    expect((await call(an, 'POST', 'profile/title', { id: 'new' })).status).toBe(403);
    // Matches with bots pay nothing: a result sent by the browser moves neither coins nor the career
    const coins = () => store.usersById.get([...store.usersById.values()].find((u: any) => u.publicId === an.id)!.userId).coins;
    const before = coins();
    expect((await call(an, 'POST', 'matches/practice-reward', { matchId: 'practice_1', outcome: 'mvp', score: 99 })).status).toBe(404);
    expect(coins()).toBe(before);
    expect((await call(an, 'GET', 'players/me')).data.profile).toMatchObject({ matches: 0, wins: 0, mvps: 0 });
    store.recordMatch(result('M1', {}, [an, binh]));
    expect((await call(an, 'POST', 'profile/title', { id: 'new' })).data.title).toBe('Người mới của làng');
    expect((await call(an, 'POST', 'profile/title', { id: 'legend' })).status).toBe(403);
    expect((await call(binh, 'GET', `players/${an.id}`)).data.profile).toMatchObject({ title: 'Người mới của làng', relation: 'none', status: null });
    expect((await call(an, 'POST', 'profile/title', { id: null })).data.title).toBeNull();
  });

  it.each([6, 8, 12])('writes down a real match of %i people exactly once', (seats) => {
    const w = new World(seats, { name: 'Làng thật' }, seats);
    for (const u of w.store.usersById.values()) w.store.usersByPublicId.set(u.publicId, u);
    const rng = seeded(seats);
    w.start();
    const roles = new Map(w.clients.map((c) => [c.id, c.match!.view.selfRole as string]));
    w.confirmAll();
    let recorded = 0;
    const record = w.store.recordMatch.bind(w.store);
    w.store.recordMatch = (m: any) => {
      recorded += 1;
      return record(m);
    };
    let dropped = false;
    for (let guard = 0; w.host.match?.view.phase !== 'GAME_OVER' && guard < 20_000; guard++) {
      expect(recorded).toBe(0);
      expect(w.store.social.matches(w.host.userId).items).toEqual([]);
      for (const c of w.clients) act(c, rng);
      if (!dropped && w.host.match?.view.phase === 'DAY_DISCUSSION') {
        // Coming back in the middle changes nothing
        w.clients[1].drop();
        w.clients[1].connect();
        dropped = true;
      }
      w.pass(500);
    }
    w.clients[2].drop();
    w.clients[2].connect();
    w.until(() => w.host.match === null, 60_000);
    expect(recorded).toBe(1);
    const all = w.clients.map((c) => w.store.social.matches(c.userId).items);
    expect(all.every((items: any[]) => items.length === 1)).toBe(true);
    const { match } = w.store.social.match(w.host.userId, all[0][0].id);
    expect(match).toMatchObject({ roomName: 'Làng thật', playerCount: seats });
    expect(match.endedAt).toBeGreaterThan(match.startedAt);
    expect(new Map(match.players.map((p: any) => [p.publicId, p.role]))).toEqual(roles);
    for (const c of w.clients) {
      expect(w.store.social.profile(c.userId, 'me').profile.achievements[0].unlockedAt).toBeTruthy();
    }
  });
});

describe('Reports and the notification line', () => {
  it('takes one report per person and hour, and shows it to the administrator', async () => {
    const [an, binh] = players;
    const send = (body: unknown) => call(binh, 'POST', 'reports', body);
    expect((await send({ publicId: an.id, reason: 'constructor' })).status).toBe(400);
    expect((await send({ publicId: binh.id, reason: 'spam' })).status).toBe(404);
    expect((await send({ publicId: an.id, reason: 'spam', note: 'x'.repeat(999) })).status).toBe(200);
    expect((await send({ publicId: an.id, reason: 'spam' })).status).toBe(429);
    expect((await call(binh, 'GET', 'admin/reports')).status).toBe(401);
    const { items } = store.social.reports(1);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ target: { publicId: an.id }, reason: 'Spam chat hoặc mic', doneAt: null });
    expect(items[0].note).toHaveLength(300);
    expect(store.social.finishReport(items[0].id, 'x', now)).toBe(true);
    expect(store.social.finishReport(items[0].id, 'x', now)).toBe(false);
  });

  it('connects with a session only', async () => {
    const url = `${base.replace('http', 'ws')}/ws/me`;
    const first = (cookie: string) => new Promise((resolve) => {
      const ws = new WebSocket(url, { headers: { Cookie: cookie } });
      ws.on('message', (m) => {
        resolve(JSON.parse(String(m)));
        ws.close();
      });
      ws.on('error', () => resolve('refused'));
    });
    expect(await first('')).toBe('refused');
    expect(await first(players[0].cookie)).toMatchObject({ t: 'hello', requests: 0, invites: [], achievements: [] });
  });
});
