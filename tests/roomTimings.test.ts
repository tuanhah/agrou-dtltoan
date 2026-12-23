import { describe, expect, it, vi } from 'vitest';
import { DtlAuthStore } from '../server/dtlAuthCore.mjs';
import { PHASE_TIMINGS, TIMING_PRESETS, normalizeTimings } from '../shared/phaseTimings.mjs';
import { CANONICAL_NIGHT_ORDER } from '@/werewolf/WerewolfServerEngine';

vi.mock('@/ui/room-settings.css', () => ({}));

function setup() {
  const store = new DtlAuthStore({}) as any;
  for (const id of ['host', 'guest', 'stranger']) {
    store.usersById.set(id, { userId: id, publicId: id, displayName: id, character: 'male' });
  }
  const made = store.createRoom('host', { name: 'Làng', maxPlayers: 8, timings: { seer: 30, vote: 9999 } });
  const code = made.room.code as string;
  return { store, made, code, guest: store.joinRoom('guest', code) };
}

describe('Room timings config', () => {
  it('fills defaults, clamps to the limits and drops anything unknown', () => {
    const t = normalizeTimings({ seer: 1, guard: 9999, witch: '30', werewolves: NaN, discussion: 90.4, hack: 5 });
    expect(t).toMatchObject({ seer: 5, guard: 120, witch: 20, werewolves: 25, discussion: 90, vote: 60 });
    expect(Object.keys(t)).toEqual(Object.keys(PHASE_TIMINGS));
    for (const junk of [undefined, null, 'x', 3, []]) expect(normalizeTimings(junk).seer).toBe(15);
  });

  it('has presets inside the limits, ordered fast < default < long', () => {
    for (const preset of Object.values(TIMING_PRESETS)) expect(normalizeTimings(preset)).toEqual(preset);
    for (const id of Object.keys(PHASE_TIMINGS) as Array<keyof typeof PHASE_TIMINGS>) {
      expect(TIMING_PRESETS.fast[id]).toBeLessThan(TIMING_PRESETS.default[id]);
      expect(TIMING_PRESETS.default[id]).toBeLessThan(TIMING_PRESETS.long[id]);
    }
  });

  it('shows exactly the phases the game supports', async () => {
    const { ROOM_TIMING_ROWS } = await import('@/ui/RoomSettingsDialog');
    const ids = ROOM_TIMING_ROWS.map((r) => r.id);
    expect(ids).toEqual(Object.keys(PHASE_TIMINGS));
    expect(ids.slice(0, 7)).toEqual([...CANONICAL_NIGHT_ORDER]);
  });
});

describe('Room settings on the server', () => {
  it('keeps the host timings and gives them to everyone who joins', () => {
    const { store, made, guest } = setup();
    expect(made.room.timings).toMatchObject({ seer: 30, vote: 300, guard: 15 });
    expect(made.room.isHost).toBe(true);
    expect(guest.room.timings).toEqual(made.room.timings);
    expect(guest.room.isHost).toBe(false);
    expect(store.listRooms()[0].timings).toEqual(made.room.timings);
  });

  it('checks the player limit', () => {
    const { store, code } = setup();
    for (const maxPlayers of [5, 13, 7.5, 'abc', -1]) {
      expect(store.createRoom('host', { maxPlayers }).status).toBe(400);
      expect(store.updateRoomSettings('host', code, { maxPlayers }).status).toBe(400);
    }
    expect(store.createRoom('host', { maxPlayers: 7 }).room.maxPlayers).toBe(7);
  });

  it('will not shrink below the people already inside', () => {
    const { store, code } = setup();
    const room = store.rooms.get(code);
    while (room.players.length < 8) room.players.push({ userId: `x${room.players.length}` });
    expect(store.updateRoomSettings('host', code, { maxPlayers: 6 }).status).toBe(400);
  });

  it('only lets the host change settings, and members see the change', () => {
    const { store, code } = setup();
    expect(store.updateRoomSettings('guest', code, { timings: { seer: 60 } }).status).toBe(403);
    expect(store.updateRoomSettings('stranger', code, { timings: { seer: 60 } }).status).toBe(403);
    expect(store.getRoom('stranger', code).status).toBe(403);
    const before = store.getRoom('guest', code).room;
    expect(store.updateRoomSettings('host', code, { timings: { seer: 60 } }).status).toBe(200);
    const after = store.getRoom('guest', code).room;
    expect(after.timings).toEqual({ ...before.timings, seer: 60 });
    expect(after.revision).toBe(before.revision + 1);
  });

  it('locks settings during a match', () => {
    const { store, code } = setup();
    // Only the live room server starts and ends matches
    store.rooms.get(code).matchActive = true;
    expect(store.updateRoomSettings('host', code, { name: 'Khác' }).status).toBe(409);
    store.rooms.get(code).matchActive = false;
    expect(store.updateRoomSettings('host', code, { name: 'Khác' }).room.name).toBe('Khác');
  });

  it('handles the password when a room turns private, stays private and opens again', () => {
    const { store, code } = setup();
    expect(store.updateRoomSettings('host', code, { isPrivate: true, password: '' }).status).toBe(400);
    const made = store.updateRoomSettings('host', code, { isPrivate: true, password: 'bimat' });
    expect(JSON.stringify(made)).not.toMatch(/hash/i);
    store.updateRoomSettings('host', code, { isPrivate: true, password: '' });
    expect(store.joinRoom('stranger', code, 'sai').status).toBe(403);
    expect(store.joinRoom('stranger', code, 'bimat').status).toBe(200);
    store.updateRoomSettings('host', code, { isPrivate: false });
    expect(store.rooms.get(code).passwordHash).toBeNull();
  });

  it('hands the settings to the next host', () => {
    const { store, code } = setup();
    store.leaveRoom('host', code);
    expect(store.getRoom('guest', code).room).toMatchObject({ isHost: true });
    expect(store.updateRoomSettings('guest', code, { timings: { seer: 50 } }).status).toBe(200);
  });
});
