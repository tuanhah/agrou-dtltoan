import { describe, expect, it, vi } from 'vitest';
import { LOBBY_OFFLINE_MS, MATCH_EMPTY_MS } from '@/online/RoomHub';
import { FakeClient, World } from './helpers/roomWorld';

vi.setConfig({ testTimeout: 30_000 });

describe('Room lobby', () => {
  it('lets only the host start, and only when everybody is there and ready', () => {
    const w = new World(5);
    expect(w.host.room!.startProblem).toContain('Cần thêm 1 người');
    w.add();
    expect(w.host.room!.startProblem).toContain('5 người chưa sẵn sàng');
    for (const c of w.clients.slice(1)) c.say({ t: 'ready', ready: true });
    expect(w.host.room!.startProblem).toBeNull();
    w.clients[1].say({ t: 'start' });
    expect(w.clients[1].of('error').at(-1)!.error).toContain('chủ phòng');
    expect(w.host.match).toBeNull();
    w.clients[2].drop();
    expect(w.host.room!.startProblem).toContain('mất kết nối');
    w.host.say({ t: 'start' });
    expect(w.host.match).toBeNull();
  });

  it('never sends account ids or the password hash', () => {
    const w = new World(6, { isPrivate: true, password: 'mat-khau' });
    w.start();
    w.pass(5000);
    for (const c of w.clients) {
      const all = JSON.stringify(c.inbox);
      expect(all).not.toContain('acc_secret_');
      expect(all).not.toContain('passwordHash');
    }
  });

  it('asks for ready again after the host changes the settings', () => {
    const w = new World(6);
    for (const c of w.clients) c.say({ t: 'ready', ready: true });
    w.store.updateRoomSettings(w.host.userId, w.code, { timings: { vote: 90 } });
    expect(w.host.room!.members.every((m) => !m.ready)).toBe(true);
    expect(w.clients[3].room!.timings.vote).toBe(90);
  });

  it('refuses unknown maps', () => {
    const w = new World(1);
    expect(w.store.updateRoomSettings(w.host.userId, w.code, { mapId: 'classic' }).status).toBe(400);
    expect(w.store.updateRoomSettings(w.host.userId, w.code, { mapId: 'lang_anh_lua' }).status).toBe(200);
    expect(w.host.room!.mapId).toBe('lang_anh_lua');
  });

  it('hands over the host, kicks and closes', () => {
    const w = new World(3);
    w.clients[1].say({ t: 'kick', id: 'DTL-2' });
    expect(w.clients[2].closed).toBe(false);
    w.host.say({ t: 'kick', id: 'DTL-2' });
    expect(w.clients[2].of('bye')[0].reason).toBe('kicked');
    w.host.say({ t: 'transfer', id: 'DTL-1' });
    expect(w.clients[1].room!.isHost).toBe(true);
    w.store.leaveRoom(w.clients[1].userId, w.code);
    expect(w.host.room!.isHost).toBe(true);
    w.store.leaveRoom(w.host.userId, w.code);
    expect(w.host.of('bye')[0].reason).toBe('closed');
  });

  it('keeps a seat for a short drop and frees it after a long one', () => {
    const w = new World(3);
    w.clients[1].drop();
    w.pass(LOBBY_OFFLINE_MS / 2);
    expect(w.host.room!.members.find((m) => m.id === 'DTL-1')!.online).toBe(false);
    w.clients[1].connect();
    w.pass(LOBBY_OFFLINE_MS);
    expect(w.host.room!.members).toHaveLength(3);
    w.clients[1].drop();
    w.pass(LOBBY_OFFLINE_MS + 1000);
    expect(w.host.room!.members).toHaveLength(2);
  });

  it('replaces the older window of the same player', () => {
    const w = new World(2);
    const old = w.clients[1];
    const second = new FakeClient(w, old.userId, old.id).connect();
    expect(old.of('bye')[0].reason).toBe('replaced');
    old.drop();
    expect(w.host.room!.members.every((m) => m.online)).toBe(true);
    expect(second.closed).toBe(false);
  });

  it('shares lobby movement and gives a seat to one player only', () => {
    const w = new World(3);
    const s = { x: 500, y: 400, direction: 'south', animation: 'seated_idle', appearanceId: 'default-male', isSitting: true, isOnFloor: false, seatId: 'seat_01', emote: null, emoteAt: null, actionAt: null, targetId: null };
    w.clients[1].say({ t: 'state', s });
    expect(w.host.of('peer').at(-1)).toMatchObject({ id: 'DTL-1', s: { seatId: 'seat_01' } });
    w.clients[2].say({ t: 'state', s });
    expect(w.clients[2].of('seatTaken')).toHaveLength(1);
    expect(w.host.of('peer').some((p) => p.id === 'DTL-2')).toBe(false);
    w.clients[2].say({ t: 'state', s: { ...s, x: 'a' } });
    w.clients[2].say('rác');
    expect(w.host.of('peer').some((p) => p.id === 'DTL-2')).toBe(false);
  });
});

describe('Chat and voice', () => {
  it('limits length and speed on the server', () => {
    const w = new World(2);
    const c = w.clients[1];
    c.say({ t: 'chat', text: 'x'.repeat(241), tmp: 'a' });
    expect(c.of('chatFail').at(-1)!.error).toContain('240');
    for (let i = 0; i < 8; i++) { w.now += 300; c.say({ t: 'chat', text: `tin ${i}`, tmp: `t${i}` }); }
    expect(w.host.chats()).toHaveLength(5);
  });

  it('closes the village at night and keeps the dead among themselves', () => {
    const w = new World(8, { deck: { werewolf: 2 } });
    w.start();
    w.confirmAll();
    const wolves = w.clients.filter((c) => c.match!.view.selfRole === 'werewolf');
    const victims = w.clients.filter((c) => !wolves.includes(c));
    w.until(() => wolves[0].match!.view.nightStep === 'werewolves');
    wolves[0].say({ t: 'chat', text: 'đêm nay cắn ai', tmp: 'n' });
    expect(w.clients.flatMap((c) => c.chats())).toHaveLength(0);
    // Typing stays closed at night; the pack's voice channel is open to the pack alone
    expect(wolves[0].of('voice').at(-1)).toMatchObject({ channel: 'wolf_pack', sendTo: [wolves[1].id], hearFrom: [wolves[1].id] });
    for (const c of victims) expect(c.of('voice').at(-1)).toMatchObject({ channel: null, sendTo: [], hearFrom: [] });
    for (const x of wolves) expect(x.cmd({ cmd: 'act', action: 'werewolf_kill', targets: [victims[0].id] }).ok).toBe(true);
    w.until(() => w.host.match!.view.phase === 'DAY_DISCUSSION');
    const [dead, alive] = victims;
    expect(dead.match!.view.selfIsAlive).toBe(false);
    dead.say({ t: 'chat', text: 'tôi biết sói', tmp: 'd' });
    expect(w.clients.filter((c) => c !== dead).flatMap((c) => c.chats())).toHaveLength(0);
    expect(dead.chats().at(-1)!.channel).toBe('spirit_forest');
    alive.say({ t: 'chat', text: 'chào làng', tmp: 'v' });
    expect(dead.chats().at(-1)!.text).toBe('chào làng');
    expect(dead.of('voice').at(-1)).toMatchObject({ channel: 'spirit_forest', sendTo: [] });
    expect(dead.of('voice').at(-1)!.hearFrom).toContain(alive.id);
    dead.say({ t: 'speak', on: true, level: 0.8 });
    expect(alive.of('speak').some((m) => m.id === dead.id && m.on)).toBe(false);
    // A reload must not hand the living what the dead wrote
    alive.drop();
    alive.inbox = [];
    alive.connect();
    expect(JSON.stringify(alive.inbox)).not.toContain('tôi biết sói');
    expect(alive.match!.view.phase).toBe('DAY_DISCUSSION');
  });

  it('does not connect voices when the room has it switched off', () => {
    const w = new World(2, { micEnabled: false });
    expect(w.host.of('voice').at(-1)).toMatchObject({ sendTo: [], hearFrom: [] });
    w.host.say({ t: 'speak', on: true, level: 0.9 });
    expect(w.clients[1].of('speak')).toHaveLength(0);
  });
});

describe('Online match', () => {
  it('finishes the night and the vote even when nobody acts', () => {
    const w = new World(7);
    w.start();
    w.until(() => w.host.match!.view.phase === 'NIGHT', 60_000);
    w.until(() => w.host.match!.view.phase === 'DAY_VOTE');
    w.until(() => w.host.match!.view.nightNumber === 2);
  });

  it('refuses night commands from the wrong role, the dead and strangers', () => {
    const w = new World(8, { deck: { werewolf: 2, seer: 1 } });
    w.start();
    w.confirmAll();
    w.until(() => w.host.match!.view.nightStep === 'werewolves');
    const villager = w.clients.find((c) => c.match!.view.selfRole === 'villager')!;
    const wolf = w.clients.find((c) => c.match!.view.selfRole === 'werewolf')!;
    expect(villager.cmd({ cmd: 'act', action: 'werewolf_kill', targets: [wolf.id] }).ok).toBe(false);
    expect(villager.cmd({ cmd: 'vote', target: wolf.id }).ok).toBe(false);
    expect(villager.cmd({ cmd: 'beginNight' } as never).ok).toBe(false);
    villager.say({ t: 'cmd', rid: 'x', match: 'ván cũ', c: { cmd: 'act', action: 'werewolf_kill', targets: [] } });
    expect(villager.of('res').at(-1)!.ok).toBe(false);
  });

  it('does not tell the others that somebody used a night skill', () => {
    const w = new World(8, { deck: { werewolf: 2, seer: 1 } });
    w.start();
    w.confirmAll();
    w.until(() => w.host.match!.view.nightStep === 'seer');
    const seer = w.clients.find((c) => c.match!.view.selfRole === 'seer')!;
    const others = w.clients.filter((c) => c !== seer);
    const before = others.map((c) => c.inbox.length);
    const target = others[0].id;
    expect(seer.cmd({ cmd: 'act', action: 'seer_inspect', targets: [target] }).ok).toBe(true);
    expect(seer.match!.view.seerResults).toHaveLength(1);
    expect(others.map((c) => c.inbox.length)).toEqual(before);
  });

  it('resumes the same role after a drop and keeps newcomers out', () => {
    const w = new World(7);
    w.start();
    w.confirmAll();
    const c = w.clients[4];
    const role = c.match!.view.selfRole;
    c.drop();
    w.pass(LOBBY_OFFLINE_MS + 5000);
    expect(w.host.room!.members).toHaveLength(7);
    c.match = null;
    c.connect();
    expect(c.match!.view.selfRole).toBe(role);
    const stranger = w.user(50);
    expect(w.store.joinRoom(stranger.userId, w.code).status).toBe(409);
    // Leaving on purpose does not stop the match, and the way back stays open
    w.store.leaveRoom(c.userId, w.code);
    expect(w.host.match).not.toBeNull();
    expect(w.store.joinRoom(c.userId, w.code).status).toBe(200);
    c.connect();
    expect(c.match!.view.selfRole).toBe(role);
  });

  it('keeps the match when the host leaves, and drops it when everybody is gone', () => {
    const w = new World(6);
    w.start();
    w.confirmAll();
    w.store.leaveRoom(w.host.userId, w.code);
    expect(w.clients[1].room).toMatchObject({ isHost: true, matchActive: true });
    for (const c of w.clients.slice(1)) c.drop();
    w.pass(MATCH_EMPTY_MS + 1000);
    expect(w.store.rooms.get(w.code)?.matchActive).toBe(false);
    w.pass(LOBBY_OFFLINE_MS + 1000);
    expect(w.store.rooms.has(w.code)).toBe(false);
  });
});
