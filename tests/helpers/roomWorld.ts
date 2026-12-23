import { expect } from 'vitest';
import { RoomHub, RoomStore } from '@/online/RoomHub';
import type { ChatLine, MatchCommand, MatchSnapshot, RoomSnapshot, ServerMessage } from '@/online/protocol';
import { DtlAuthStore } from '../../server/dtlAuthCore.mjs';

export function seeded(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
}

type Conn = NonNullable<ReturnType<RoomHub['connect']>>;

export class FakeClient {
  inbox: ServerMessage[] = [];
  closed = false;
  room: RoomSnapshot | null = null;
  match: MatchSnapshot | null = null;
  conn: Conn | null = null;
  constructor(readonly world: World, readonly userId: string, readonly id: string) {}
  connect() {
    this.closed = false;
    this.conn = this.world.hub.connect({ userId: this.userId, publicId: this.id }, this.world.code, {
      send: (text) => {
        const m = JSON.parse(text) as ServerMessage;
        this.inbox.push(m);
        if (m.t === 'room') this.room = m.room;
        if (m.t === 'match') this.match = m.m;
      },
      close: () => { this.closed = true; },
    });
    return this;
  }
  drop() { this.world.hub.disconnect(this.world.code, this.conn!); }
  say(msg: unknown) { this.world.hub.receive(this.world.code, this.conn!, JSON.stringify(msg)); }
  cmd(c: MatchCommand) {
    this.say({ t: 'cmd', rid: 'r', match: this.match?.view.matchId ?? '', c });
    return this.of('res').at(-1)!;
  }
  of<T extends ServerMessage['t']>(t: T) {
    return this.inbox.filter((m) => m.t === t) as Array<Extract<ServerMessage, { t: T }>>;
  }
  chats(): ChatLine[] { return this.of('chat').map((m) => m.m).filter((m) => !m.isSystem); }
}

export class World {
  now = 1_000_000;
  store = new DtlAuthStore();
  hub: RoomHub;
  code: string;
  clients: FakeClient[] = [];
  constructor(count: number, input: Record<string, unknown> = {}, seed = 7) {
    this.hub = new RoomHub(this.store as unknown as RoomStore, { now: () => this.now, rng: seeded(seed) });
    this.code = '';
    for (let i = 0; i < count; i++) this.add(input);
  }
  user(i: number) {
    const u = { userId: `acc_secret_${i}`, publicId: `DTL-${i}`, displayName: `Người ${i}`, character: i % 2 ? 'female' : 'male' };
    this.store.usersById.set(u.userId, u);
    return u;
  }
  add(input: Record<string, unknown> = {}) {
    const i = this.clients.length;
    const u = this.user(i);
    if (i === 0) this.code = this.store.createRoom(u.userId, { maxPlayers: 12, ...input }).room.code;
    else expect(this.store.joinRoom(u.userId, this.code, input.password as string).status).toBe(200);
    const c = new FakeClient(this, u.userId, u.publicId).connect();
    this.clients.push(c);
    return c;
  }
  get host() { return this.clients[0]; }
  start() {
    for (const c of this.clients.slice(1)) c.say({ t: 'ready', ready: true });
    this.host.say({ t: 'start' });
  }
  pass(ms: number) {
    for (const end = this.now + ms; this.now < end; ) {
      this.now += 250;
      this.hub.tick();
    }
  }
  until(ok: () => boolean, maxMs = 60 * 60_000) {
    const end = this.now + maxMs;
    while (!ok() && this.now < end) this.pass(250);
    expect(ok(), `phase ${this.host.match?.view.phase}`).toBe(true);
  }
  confirmAll() { for (const c of this.clients) c.cmd({ cmd: 'confirmRole' }); this.pass(250); }
}

/** Simple play: uses the first legal target of whatever the player may do now. */
export function act(c: FakeClient, rng: () => number) {
  const v = c.match?.view;
  if (!v) return;
  const others = v.players.filter((p) => p.isAlive && p.playerId !== v.viewerId).map((p) => p.playerId);
  const pick = () => others[Math.floor(rng() * others.length)];
  for (const action of v.availableActions) {
    if (v.nightUsedActions.includes(action)) continue;
    if (action === 'vote') { if (!v.voteSnapshot?.ownVoteTargetId) c.cmd({ cmd: 'vote', target: pick() }); }
    else if (action === 'hunter_shoot') c.cmd({ cmd: 'hunter', target: pick() });
    else if (action === 'chief_appoint') c.cmd({ cmd: 'chief', target: pick() });
    else if (action === 'little_girl_peek') c.cmd({ cmd: 'act', action, targets: [] });
    else if (action === 'witch_heal') c.cmd({ cmd: 'act', action, targets: [v.witchWolfVictimId!] });
    else if (action === 'cupid_link') c.cmd({ cmd: 'act', action, targets: [others[0], others[1]] });
    else c.cmd({ cmd: 'act', action, targets: [pick()] });
  }
}

/** Everything a player received must fit what their role may know. */
export function checkSecrets(c: FakeClient, roles: Map<string, string>) {
  for (const { m } of c.of('match')) {
    if (!m || m.view.phase === 'GAME_OVER') continue;
    const wolf = ['werewolf', 'white_wolf'].includes(m.view.selfRole!);
    expect(m.view.viewerId).toBe(c.id);
    expect(m.view.selfRole).toBe(roles.get(c.id));
    for (const p of m.view.players) {
      const mate = wolf && ['werewolf', 'white_wolf'].includes(roles.get(p.playerId)!);
      if (p.playerId !== c.id && !mate && p.isAlive) expect(p.visibleRoleId).toBeNull();
      expect(p.eliminationCause).toBeNull();
    }
    if (m.view.selfRole !== 'seer') expect(m.view.seerResults).toEqual([]);
    if (m.view.selfRole !== 'little_girl') expect(m.view.littleGirlPeekResults).toEqual([]);
    if (m.view.selfRole !== 'witch') expect(m.view.witchWolfVictimId).toBeNull();
    if (!wolf) expect(m.view.wolfPackTargetId).toBeNull();
    if (m.view.selfRole !== 'guard') expect(m.view.guardActiveProtectedId).toBeNull();
    if (m.view.selfIsAlive) expect(m.view.seatGhost.ghosts).toEqual([]);
  }
}

/** Plays whole online matches and checks everything each player received. */
export function playOnlineMatches(seats: number) {
  for (let seed = 1; seed <= 4; seed++) {
    const w = new World(seats, {}, seed * 31);
    const rng = seeded(seed);
    w.start();
    const roles = new Map(w.clients.map((c) => [c.id, c.match!.view.selfRole as string]));
    w.confirmAll();
    let guard = 0;
    while (w.host.match?.view.phase !== 'GAME_OVER' && guard++ < 20_000) {
      for (const c of w.clients) act(c, rng);
      w.pass(500);
    }
    expect(w.host.match!.view.victory).toBeTruthy();
    for (const c of w.clients) checkSecrets(c, roles);
    w.until(() => w.host.match === null, 60_000);
    expect(w.host.room).toMatchObject({ matchActive: false });
  }
}
