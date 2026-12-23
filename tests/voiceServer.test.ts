import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { RoomHub, RoomStore, VoiceClaims, VoiceMedia } from '@/online/RoomHub';
import type { ServerMessage } from '@/online/protocol';
import { iceServersFor, readVoiceConfig } from '../server/voiceConfig.mjs';
import { VoiceSfu } from '../server/voiceSfu.mjs';
import { VoiceTokens } from '../server/voiceToken.mjs';
import { FakeClient, World, seeded } from './helpers/roomWorld';

/** Records what the hub orders; the tokens are the real ones. */
class FakeMedia implements VoiceMedia {
  tokens = new VoiceTokens('x'.repeat(32), 60);
  routes = new Map<string, string[]>();
  asked: Array<{ id: string; op: string }> = [];
  left: string[] = [];
  onReset: ((code: string) => void) | null = null;
  issue(c: VoiceClaims, now: number) { return this.tokens.issue(c, now); }
  verify(t: unknown, c: VoiceClaims, now: number) { return this.tokens.verify(t, c, now); }
  setRoutes(_code: string, routes: Map<string, string[]>) { this.routes = routes; }
  request(_c: string, id: string, _n: unknown, q: { op: string }) { this.asked.push({ id, op: q.op }); return Promise.resolve({}); }
  leave(_c: string, id: string) { this.left.push(id); }
  closeRoom() {}
}

function voiceWorld(count: number, deck?: Record<string, number>, micEnabled = true) {
  const w = new World(0);
  const media = new FakeMedia();
  w.hub = new RoomHub(w.store as unknown as RoomStore, { now: () => w.now, rng: seeded(7), voice: media });
  for (let i = 0; i < count; i++) w.add({ ...(deck && { deck }), micEnabled });
  const hears = (c: FakeClient) => [...(media.routes.get(c.id) ?? [])].sort();
  const grant = (c: FakeClient) => c.of('voice').at(-1)!;
  const role = (c: FakeClient) => c.match!.view.selfRole!;
  return { w, media, hears, grant, role };
}
const ids = (list: FakeClient[]) => list.map((c) => c.id).sort();
const settle = () => new Promise((r) => setTimeout(r));

describe('Who may talk to whom, decided by the server', () => {
  it('follows a match: lobby, night, wolves, day, the dead, the end', () => {
    const { w, hears, grant, role } = voiceWorld(8, { werewolf: 1, white_wolf: 1, seer: 1, little_girl: 1 });
    for (const c of w.clients) {
      expect(grant(c).channel).toBe('village');
      expect(hears(c)).toEqual(ids(w.clients.filter((x) => x !== c)));
    }
    w.start();
    for (const c of w.clients) expect([grant(c).channel, hears(c)]).toEqual([null, []]);
    w.confirmAll();
    const wolves = w.clients.filter((c) => ['werewolf', 'white_wolf'].includes(role(c)));
    const others = w.clients.filter((c) => !wolves.includes(c));
    expect(wolves).toHaveLength(2);
    // Other calls of the night: nobody, not even the wolves
    w.until(() => w.host.match!.view.nightStep === 'seer');
    for (const c of w.clients) expect([grant(c).channel, hears(c)]).toEqual([null, []]);

    const before = others.map((c) => c.inbox.filter((m) => m.t !== 'match').length);
    w.until(() => w.host.match!.view.nightStep === 'werewolves');
    expect(grant(wolves[0])).toMatchObject({ channel: 'wolf_pack', sendTo: [wolves[1].id], hearFrom: [wolves[1].id] });
    for (const c of others) expect([grant(c).channel, hears(c)]).toEqual([null, []]);
    wolves[0].say({ t: 'speak', on: true, level: 0.7 });
    wolves[0].say({ t: 'speak', on: false, level: 0 });
    expect(wolves[1].of('speak').map((m) => [m.id, m.on, m.channel])).toEqual([[wolves[0].id, true, 'wolf_pack'], [wolves[0].id, false, 'wolf_pack']]);
    for (const x of wolves) x.cmd({ cmd: 'act', action: 'werewolf_kill', targets: [others[0].id] });
    w.pass(2000);
    expect(w.host.match!.view.nightStep).toBe('werewolves');
    // Nobody else, the little girl included, got one message more: neither channel, nor names, nor timing
    expect(others.map((c) => c.inbox.filter((m) => m.t !== 'match').length)).toEqual(before);
    for (const c of others) expect(JSON.stringify(c.inbox)).not.toContain('wolf_pack');

    w.until(() => w.host.match!.view.phase === 'DAY_DISCUSSION');
    const [dead, ...living] = others;
    expect(dead.match!.view.selfIsAlive).toBe(false);
    expect(grant(dead).channel).toBe('spirit_forest');
    for (const c of [...living, ...wolves]) expect(hears(c)).not.toContain(dead.id);
    expect(hears(dead)).toEqual(ids([...living, ...wolves]));
    dead.say({ t: 'speak', on: true, level: 0.9 });
    dead.say({ t: 'speak', on: false, level: 0 });
    for (const c of [...living, ...wolves]) expect(c.of('speak').some((m) => m.id === dead.id)).toBe(false);

    // Both wolves alive and equal numbers never come with a white wolf: play until the end
    for (let i = 0; i < 4000 && w.host.match && w.host.match.view.phase !== 'GAME_OVER'; i++) {
      for (const c of w.clients) {
        const v = c.match!.view;
        const target = v.players.find((p) => p.isAlive && !ids(wolves).includes(p.playerId) && p.playerId !== c.id)?.playerId
          ?? v.players.find((p) => p.isAlive && p.playerId !== c.id)?.playerId;
        if (v.availableActions.includes('vote') && target && !v.voteSnapshot?.ownVoteTargetId) c.cmd({ cmd: 'vote', target });
      }
      w.pass(500);
    }
    expect(w.host.match!.view.phase).toBe('GAME_OVER');
    for (const c of w.clients) expect([grant(c).channel, hears(c).length]).toEqual(['village', 7]);
  });

  it('gives a lone wolf no channel and a muted room no voice at all', () => {
    const lone = voiceWorld(6, { werewolf: 1 });
    lone.w.start();
    lone.w.confirmAll();
    lone.w.until(() => lone.w.host.match!.view.nightStep === 'werewolves');
    for (const c of lone.w.clients) expect(lone.grant(c).channel).toBeNull();
    const silent = voiceWorld(3, undefined, false);
    for (const c of silent.w.clients) expect([silent.grant(c).channel, silent.hears(c)]).toEqual([null, []]);
  });

  it('takes voice requests only with a valid, current token and never publishes without a channel', async () => {
    const { w, media, grant } = voiceWorld(6, { werewolf: 2 });
    const c = w.clients[1];
    const ask = (token: string, op: string) => { c.say({ t: 'sfu', rid: 'r', token, q: { op } }); return c.of('sfuRes').at(-1); };
    const lobby = grant(c).token;
    ask(lobby, 'join');
    await settle();
    expect(media.asked).toEqual([{ id: c.id, op: 'join' }]);
    expect(ask('', 'send')!.error).toBe('token');
    expect(ask(grant(w.clients[2]).token, 'send')!.error).toBe('token');
    expect(ask(`${lobby.slice(0, -2)}AA`, 'send')!.error).toBe('token');
    w.start();
    // A token of the lobby is worthless once the match began, and the new one opens no microphone
    expect(ask(lobby, 'produce')!.error).toBe('token');
    expect(ask(grant(c).token, 'produce')!.error).toBe('forbidden');
    const old = grant(c).token;
    w.now += 61_000;
    expect(ask(old, 'join')!.error).toBe('token');
    expect(grant(c).token).not.toBe(old);
    expect(media.asked).toHaveLength(1);
    c.drop();
    expect(media.left).toEqual([c.id]);
  });
});

describe('Voice configuration', () => {
  it('keeps defaults for bad values and refuses a weak secret', () => {
    const c = readVoiceConfig({ DTL_VOICE_PORT: '80', DTL_VOICE_BITRATE: 'x', DTL_ICE_SERVERS: '{' });
    expect([c.port, c.bitrate, c.iceServers]).toEqual([44400, 28_000, []]);
    expect(() => readVoiceConfig({ DTL_VOICE_SECRET: 'short' })).toThrow('32');
  });
  it('makes TURN passwords that expire', () => {
    const c = readVoiceConfig({ DTL_TURN_URLS: 'turn:a:3478, turns:a:5349', DTL_TURN_SECRET: 's' });
    const [one] = iceServersFor(c, 1_000_000);
    expect(one.urls).toEqual(['turn:a:3478', 'turns:a:5349']);
    expect(Number(one.username.split(':')[0])).toBe(1000 + c.turnSeconds);
    expect(iceServersFor(c, 1_000_000)[0].username).not.toBe(one.username);
  });
});

describe('Media server (real mediasoup worker)', () => {
  let sfu: Awaited<ReturnType<typeof VoiceSfu.start>>;
  beforeAll(async () => { sfu = await VoiceSfu.start({ ...readVoiceConfig({}), port: 45100 }); });
  afterAll(() => sfu.close());

  const rtp = (ssrc: number, mime = 'audio/opus') => ({
    mid: '0', codecs: [{ mimeType: mime, payloadType: 111, clockRate: 48000, channels: 2, parameters: {} }],
    encodings: [{ ssrc }], rtcp: { cname: `c${ssrc}` },
  });
  const until = async (ok: () => boolean) => {
    for (let i = 0; i < 1000 && !ok(); i++) await new Promise((r) => setTimeout(r, 10));
    expect(ok()).toBe(true);
  };
  async function room(code: string, names: string[], routes: Map<string, string[]>) {
    const got = new Map<string, ServerMessage[]>(names.map((n) => [n, []]));
    const ask = (id: string, q: unknown) => sfu.request(code, id, (m: ServerMessage) => got.get(id)!.push(m), q, routes);
    for (const [i, id] of names.entries()) {
      const { caps } = await ask(id, { op: 'join' });
      await ask(id, { op: 'recv', caps });
      await ask(id, { op: 'send' });
      await ask(id, { op: 'produce', rtp: rtp(1000 + i) });
      await ask(id, { op: 'mute', on: false });
    }
    const member = (id: string) => sfu.rooms.get(code)!.members.get(id)!;
    return { got, ask, member, hears: (id: string) => [...member(id).consumers.keys()].sort() };
  }
  const all = (names: string[]) => new Map(names.map((n) => [n, names.filter((x) => x !== n)]));

  it('streams exactly the allowed pairs and stops publishers nobody may hear', async () => {
    const names = ['a', 'b', 'c', 'd'];
    const r = await room('R1', names, all(names));
    await until(() => names.every((n) => r.hears(n).length === 3));

    // Night with a and b as wolves
    const night = new Map([['a', ['b']], ['b', ['a']], ['c', []], ['d', []]]);
    for (const n of names) r.got.get(n)!.length = 0;
    sfu.setRoutes('R1', night);
    // No waiting: the rights are gone the moment the call returns
    expect(names.map(r.hears)).toEqual([['b'], ['a'], [], []]);
    await until(() => r.member('c').producer.paused && r.member('d').producer.paused);
    expect(r.member('a').producer.paused).toBe(false);
    expect(r.got.get('c')!.every((m) => m.t === 'sfuGone')).toBe(true);
    // The villager tries to open up all the same: still nothing reaches anybody
    await r.ask('c', { op: 'mute', on: false });
    expect(r.member('c').producer.paused).toBe(true);

    sfu.setRoutes('R1', all(names));
    await until(() => names.every((n) => r.hears(n).length === 3));
    await until(() => !r.member('c').producer.paused);
    await r.ask('a', { op: 'mute', on: true });
    await until(() => r.member('a').producer.paused);
    sfu.leave('R1', 'a');
    expect(r.hears('b')).toEqual(['c', 'd']);
    for (const n of ['b', 'c', 'd']) sfu.leave('R1', n);
    expect(sfu.rooms.size).toBe(0);
    expect(sfu.workers[0].rooms).toBe(0);
  });

  it('never delivers a stream whose right was taken away while it was being opened', async () => {
    const names = ['a', 'b'];
    const none = new Map([['a', []], ['b', []]]) as Map<string, string[]>;
    const r = await room('R2', names, none);
    for (let i = 0; i < 20; i++) {
      sfu.setRoutes('R2', all(names));
      sfu.setRoutes('R2', none);
    }
    await new Promise((done) => setTimeout(done, 150));
    expect([r.hears('a'), r.hears('b')]).toEqual([[], []]);
    expect([...r.got.values()].flat()).toEqual([]);
    sfu.closeRoom('R2');
  });

  it('keeps rooms apart and refuses video, second streams and floods', async () => {
    const r1 = await room('R3', ['a', 'b'], all(['a', 'b']));
    const r2 = await room('R4', ['x', 'y'], all(['x', 'y']));
    await until(() => r1.hears('a').length === 1 && r2.hears('x').length === 1);
    expect([r1.hears('a'), r2.hears('x')]).toEqual([['b'], ['y']]);
    await expect(r1.ask('a', { op: 'produce', rtp: rtp(5) })).rejects.toThrow('bad request');
    const solo = new Map([['v', []]]) as Map<string, string[]>;
    const ask = (q: unknown) => sfu.request('R5', 'v', () => {}, q, solo);
    await ask({ op: 'join' });
    await ask({ op: 'send' });
    await expect(ask({ op: 'produce', rtp: rtp(9, 'video/VP8') })).rejects.toThrow();
    let refused = '';
    for (let i = 0; i < 100; i++) await ask({ op: 'mute', on: false }).catch((e: Error) => { refused = e.message; });
    expect(refused).toBe('busy');
    for (const c of ['R3', 'R4', 'R5']) sfu.closeRoom(c);
  });

  it('restarts a crashed worker and asks its rooms to join again', async () => {
    await room('R6', ['a', 'b'], all(['a', 'b']));
    const lost: string[] = [];
    sfu.onReset = (code: string) => lost.push(code);
    process.kill(sfu.workers[0].worker.pid);
    await until(() => lost.length === 1);
    expect(lost).toEqual(['R6']);
    const again = await room('R6', ['a', 'b'], all(['a', 'b']));
    await until(() => again.hears('a').length === 1);
    sfu.closeRoom('R6');
  });
});
