import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { RoleId } from '@/werewolf/RoleDefinitions';
import {
  ChatChannelAuthority,
  INITIAL_COMMUNICATION_STATE,
  derivePhaseCommPermissions,
  deriveVoiceMicState,
  isChatAllowed,
  isSpeakerVisibleToViewer,
  isVoicePermitted,
} from '@/werewolf/ChatVoiceRuntime';
import {
  DEFAULT_SEAT_ANCHORS,
  SEAT_GHOST_MANIFEST,
  SeatGhostAuthority,
  memorialTransitionState,
} from '@/werewolf/SeatGhostAuthority';
import { WerewolfServerEngine } from '@/werewolf/WerewolfServerEngine';

const T = SEAT_GHOST_MANIFEST.transition.durationMs;

const TWELVE: Array<{ playerId: string; displayName: string; roleId: RoleId; gender: 'male' | 'female' }> = [
  { playerId: 'p01', displayName: 'Bạn', roleId: 'villager', gender: 'male' },
  { playerId: 'wolf', displayName: 'Minh', roleId: 'werewolf', gender: 'male' },
  { playerId: 'guard', displayName: 'Lan', roleId: 'guard', gender: 'female' },
  { playerId: 'witch', displayName: 'Hùng', roleId: 'witch', gender: 'male' },
  { playerId: 'hunter', displayName: 'Vy', roleId: 'hunter', gender: 'female' },
  { playerId: 'seer', displayName: 'An', roleId: 'seer', gender: 'female' },
  { playerId: 'cupid', displayName: 'Nam', roleId: 'cupid', gender: 'male' },
  { playerId: 'v1', displayName: 'Linh', roleId: 'villager', gender: 'female' },
  { playerId: 'elder', displayName: 'Dũng', roleId: 'elder', gender: 'male' },
  { playerId: 'v2', displayName: 'Hà', roleId: 'villager', gender: 'female' },
  { playerId: 'v3', displayName: 'Toàn', roleId: 'villager', gender: 'male' },
  { playerId: 'v4', displayName: 'Chi', roleId: 'villager', gender: 'female' },
];

function twelvePlayerMatch(id = 'sg12') {
  const engine = new WerewolfServerEngine(id, { strictNightTurnOrder: false });
  engine.startMatch(TWELVE);
  for (const p of TWELVE) engine.confirmRoleReveal(p.playerId);
  engine.beginNight();
  return engine;
}

describe('Seat & Ghost V1 — seat ownership (12 players)', () => {
  it('assigns 12 unique fixed seats and keeps them across phases', () => {
    const engine = twelvePlayerMatch();
    const view = engine.getClientView('p01');
    const seatIds = view.players.map((p) => p.seatId);
    expect(seatIds.every(Boolean)).toBe(true);
    expect(new Set(seatIds).size).toBe(12);
    // Local player gets the front-centre stool like the existing campfire stage.
    expect(view.players[0].seatId).toBe('seat_07');
    expect(view.seatGhost.seats).toHaveLength(12);
    expect(view.seatGhost.seats.every((s) => s.playerId)).toBe(true);

    engine.resolveNight();
    engine.beginDayVote();
    const after = engine.getClientView('p01').players.map((p) => p.seatId);
    expect(after).toEqual(seatIds);
  });

  it('keeps unused stools as empty seats (never graves)', () => {
    const engine = new WerewolfServerEngine('sg8', { strictNightTurnOrder: false });
    engine.startMatch(TWELVE.slice(0, 8));
    const sg = engine.getSeatGhostView('p01');
    expect(sg.seats).toHaveLength(12);
    expect(sg.seats.filter((s) => s.playerId === null)).toHaveLength(4);
    expect(sg.memorials).toHaveLength(0);
  });

  it('rejects living locomotion and seat changes during the round', () => {
    const engine = twelvePlayerMatch();
    expect(engine.requestSeatChange('p01', 'seat_01')).toBe(false);
    expect(engine.submitGhostMove('p01', 1, 0, 16, Date.now() + 10_000)).toBe(false);
    const sg = engine.getSeatGhostView('p01');
    expect(sg.permissions.locomotion).toBe(false);
    expect(sg.permissions.ghostControl).toBe(false);
    expect(sg.permissions.vote).toBe(true);
  });

  it('rejects invalid seat assignments', () => {
    const a = new SeatGhostAuthority();
    const p = { playerId: 'x', displayName: 'X', gender: 'male' as const };
    expect(() => a.startRound('r', [p, p])).toThrow();
    expect(() =>
      a.startRound('r', Array.from({ length: 13 }, (_, i) => ({ ...p, playerId: 'p' + i }))),
    ).toThrow();
  });
});

describe('Seat & Ghost V1 — server-final deaths', () => {
  it('turns one night death into exactly one memorial on the victim seat', () => {
    const engine = twelvePlayerMatch();
    const seat = engine.getClientView('v1').players.find((p) => p.playerId === 'v1')!.seatId;
    // Targeted but not yet resolved: nothing public happens.
    expect(engine.submitNightAction('wolf', 'werewolf_kill', ['v1']).ok).toBe(true);
    expect(engine.getSeatGhostView('p01').memorials).toHaveLength(0);

    engine.resolveNight();
    const sg = engine.getSeatGhostView('p01');
    expect(sg.memorials).toHaveLength(1);
    expect(sg.memorials[0]).toMatchObject({ playerId: 'v1', seatId: seat, displayName: 'Linh', source: 'night' });
    // Memorial is public but never carries role or cause.
    expect(Object.keys(sg.memorials[0])).not.toContain('roleId');
    expect(Object.keys(sg.memorials[0])).not.toContain('cause');
  });

  it('creates no memorial when the victim is saved by the guard', () => {
    const engine = twelvePlayerMatch();
    engine.submitNightAction('wolf', 'werewolf_kill', ['v1']);
    engine.submitNightAction('guard', 'guard_protect', ['v1']);
    engine.resolveNight();
    expect(engine.getSeatGhostView('p01').memorials).toHaveLength(0);
  });

  it('creates no memorial when the Elder survives with an extra life', () => {
    const engine = twelvePlayerMatch();
    engine.submitNightAction('wolf', 'werewolf_kill', ['elder']);
    engine.resolveNight();
    expect(engine.getSeatGhostView('p01').memorials).toHaveLength(0);
  });

  it('publishes simultaneous deaths as one batch without moving seats', () => {
    const engine = twelvePlayerMatch();
    const before = engine.getClientView('p01').players.map((p) => p.seatId);
    engine.submitNightAction('wolf', 'werewolf_kill', ['v1']);
    engine.submitNightAction('witch', 'witch_poison', ['v2']);
    engine.resolveNight();
    const sg = engine.getSeatGhostView('p01');
    expect(sg.memorials.map((m) => m.playerId).sort()).toEqual(['v1', 'v2']);
    expect(new Set(sg.memorials.map((m) => m.deathId)).size).toBe(1);
    expect(engine.getClientView('p01').players.map((p) => p.seatId)).toEqual(before);
  });

  it('handles Lovers heartbreak + Hunter final shot chain', () => {
    const engine = twelvePlayerMatch();
    expect(engine.submitNightAction('cupid', 'cupid_link', ['hunter', 'v1']).ok).toBe(true);
    engine.submitNightAction('wolf', 'werewolf_kill', ['hunter']);
    engine.resolveNight();
    expect(engine.getPhase()).toBe('HUNTER_REVENGE');
    let sg = engine.getSeatGhostView('p01');
    expect(sg.memorials.map((m) => m.playerId).sort()).toEqual(['hunter', 'v1']);

    // Dead Hunter still owns the final-shot window, but no ordinary vote/skills/locomotion.
    const hunterView = engine.getClientView('hunter');
    expect(hunterView.selfIsAlive).toBe(false);
    expect(hunterView.availableActions).toEqual(['hunter_shoot']);
    expect(hunterView.seatGhost.permissions.vote).toBe(false);

    expect(engine.submitHunterShot('hunter', 'v3').ok).toBe(true);
    sg = engine.getSeatGhostView('p01');
    expect(sg.memorials).toHaveLength(3);
    expect(sg.memorials.find((m) => m.playerId === 'v3')?.source).toBe('hunter');
  });

  it('judgment creates exactly one memorial; ties create none', () => {
    const engine = twelvePlayerMatch();
    engine.resolveNight();
    engine.beginDayVote();
    const voters = TWELVE.map((p) => p.playerId).filter((id) => id !== 'v4');
    for (const v of voters) expect(engine.submitDayVote(v, 'v4').ok).toBe(true);
    const res = engine.resolveDayVote();
    expect(res.judgmentEvent?.outcome).toBe('eliminated');
    const sg = engine.getSeatGhostView('p01');
    expect(sg.memorials).toHaveLength(1);
    expect(sg.memorials[0]).toMatchObject({ playerId: 'v4', source: 'judgment' });

    const tie = twelvePlayerMatch('tie');
    tie.resolveNight();
    tie.beginDayVote();
    tie.submitDayVote('p01', 'v1');
    tie.submitDayVote('wolf', 'v2');
    tie.resolveDayVote();
    expect(tie.getSeatGhostView('p01').memorials).toHaveLength(0);
  });

  it('ignores duplicate death ids and already-dead players (idempotent)', () => {
    const a = new SeatGhostAuthority();
    a.startRound('r1', TWELVE.map(({ playerId, displayName, gender }) => ({ playerId, displayName, gender })));
    expect(a.publishDeaths({ deathId: 'd1', playerIds: ['v1'], source: 'night', atMs: 0 })).toHaveLength(1);
    expect(a.publishDeaths({ deathId: 'd1', playerIds: ['v1'], source: 'night', atMs: 0 })).toHaveLength(0);
    expect(a.publishDeaths({ deathId: 'd2', playerIds: ['v1'], source: 'night', atMs: 0 })).toHaveLength(0);
    expect(a.publishDeaths({ deathId: 'd3', playerIds: ['nobody'], source: 'night', atMs: 0 })).toHaveLength(0);
    expect(a.getRevision()).toBe(1);
    expect(a.getView('p01', 0).memorials).toHaveLength(1);
  });

  it('a new match resets graves, ghosts and reassigns seats', () => {
    const engine = twelvePlayerMatch();
    engine.submitNightAction('wolf', 'werewolf_kill', ['v1']);
    engine.resolveNight();
    const round1 = engine.getSeatGhostView('p01').roundId;
    engine.startMatch(TWELVE);
    const sg = engine.getSeatGhostView('v1');
    expect(sg.roundId).not.toBe(round1);
    expect(sg.memorials).toHaveLength(0);
    expect(sg.ghosts).toHaveLength(0);
    expect(sg.viewerStatus).toBe('alive');
  });
});

describe('Seat & Ghost V1 — visibility & ghost movement', () => {
  const setup = () => {
    const a = new SeatGhostAuthority();
    a.startRound('r1', TWELVE.map(({ playerId, displayName, gender }) => ({ playerId, displayName, gender })));
    a.publishDeaths({ deathId: 'd1', playerIds: ['v1', 'wolf'], source: 'night', atMs: 1000 });
    return a;
  };

  it('living viewers get graves only; dead viewers also get ghosts', () => {
    const a = setup();
    const living = a.getView('p01', 5000);
    expect(living.memorials).toHaveLength(2);
    expect(living.ghosts).toHaveLength(0);
    expect(JSON.stringify(living)).not.toMatch(/"ghosts":\[\{/);

    const dead = a.getView('v1', 5000);
    expect(dead.viewerStatus).toBe('dead');
    expect(dead.ghosts.map((g) => g.playerId).sort()).toEqual(['v1', 'wolf']);
    expect(dead.ghosts.find((g) => g.playerId === 'v1')?.gender).toBe('female');
    expect(dead.permissions).toMatchObject({ vote: false, skills: false, ghostChannel: true });
  });

  it('ghost spawns at its seat and only moves after the 2.2s reveal', () => {
    const a = setup();
    const seatId = a.getSeatId('v1')!;
    const anchor = DEFAULT_SEAT_ANCHORS.find((s) => s.seatId === seatId)!;
    const g0 = a.getView('v1', 1000).ghosts.find((g) => g.playerId === 'v1')!;
    expect([g0.x, g0.y]).toEqual([anchor.x, anchor.y]);
    expect(a.moveGhost('v1', 1, 0, 16, 1000 + T - 1)).toBe(false);
    expect(a.getView('v1', 1000 + T).permissions.ghostControl).toBe(true);
    expect(a.moveGhost('v1', 1, 0, 50, 1000 + T + 50)).toBe(true);
  });

  it('normalizes diagonal speed, caps by server clock and clamps to bounds', () => {
    const a = setup();
    const t0 = 1000 + T;
    const start = a.getView('v1', t0).ghosts.find((g) => g.playerId === 'v1')!;
    a.moveGhost('v1', 1, 1, 100, t0 + 100);
    const p1 = a.getView('v1', t0).ghosts.find((g) => g.playerId === 'v1')!;
    const dist = Math.hypot(p1.x - start.x, p1.y - start.y);
    expect(dist).toBeCloseTo(SEAT_GHOST_MANIFEST.ghostMotion.speed * 0.1, 3);

    // Flooding many messages in the same server instant cannot add distance.
    for (let i = 0; i < 50; i++) a.moveGhost('v1', 1, 1, 100, t0 + 100);
    const p2 = a.getView('v1', t0).ghosts.find((g) => g.playerId === 'v1')!;
    expect([p2.x, p2.y]).toEqual([p1.x, p1.y]);

    // Long flight west/up stays inside bounds and faces west.
    let t = t0 + 100;
    for (let i = 0; i < 400; i++) a.moveGhost('v1', -1, -1, 100, (t += 100));
    const p3 = a.getView('v1', t).ghosts.find((g) => g.playerId === 'v1')!;
    const b = SEAT_GHOST_MANIFEST.ghostMotion.bounds;
    expect(p3.x).toBeCloseTo(b.minX, 5);
    expect(p3.y).toBeCloseTo(b.minY, 5);
    expect(p3.facing).toBe('west');
    // Vertical-only motion keeps the last horizontal facing.
    a.moveGhost('v1', 0, 1, 100, (t += 100));
    expect(a.getView('v1', t).ghosts.find((g) => g.playerId === 'v1')!.facing).toBe('west');

    // Non-finite input is ignored.
    expect(a.moveGhost('v1', Number.NaN, 0, 16, t + 100)).toBe(false);
  });

  it('memorial stays on the seat while the ghost flies away', () => {
    const a = setup();
    const seatId = a.getSeatId('v1');
    let t = 1000 + T;
    for (let i = 0; i < 20; i++) a.moveGhost('v1', 1, 0, 100, (t += 100));
    const v = a.getView('p01', t);
    expect(v.memorials.find((m) => m.playerId === 'v1')?.seatId).toBe(seatId);
    expect(v.seats.find((s) => s.seatId === seatId)?.playerId).toBe('v1');
  });

  it('engine projections never send ghost transforms to living viewers', () => {
    const engine = twelvePlayerMatch();
    engine.submitNightAction('wolf', 'werewolf_kill', ['v1']);
    engine.resolveNight();
    expect(engine.getClientView('p01').seatGhost.ghosts).toHaveLength(0);
    expect(engine.getClientView('v1').seatGhost.ghosts).toHaveLength(1);
    // Dead players cannot vote.
    engine.beginDayVote();
    expect(engine.submitDayVote('v1', 'wolf').ok).toBe(false);
  });

  it('follows the 2.2s memorial transition timeline', () => {
    expect(memorialTransitionState(0)).toMatchObject({ chair: 1, grave: 0, ghost: 0, avatar: 1 });
    const mid = memorialTransitionState(1100);
    expect(mid.chair).toBe(0);
    expect(mid.grave).toBeGreaterThan(0);
    expect(mid.ghost).toBeGreaterThan(0);
    expect(memorialTransitionState(T)).toMatchObject({ progress: 1, chair: 0, grave: 1, ghost: 1, avatar: 0 });
  });
});

describe('Seat & Ghost V1 — ghost-only chat & voice', () => {
  const state = (p: ReturnType<typeof derivePhaseCommPermissions>) => ({ ...INITIAL_COMMUNICATION_STATE, ...p });

  it('eliminated players chat and talk only in the spirit channel, at any phase', () => {
    for (const matchPhase of ['NIGHT', 'DAY_DISCUSSION', 'DAY_VOTE'] as const) {
      const ghost = state(derivePhaseCommPermissions({ matchPhase, isAlive: false, isEliminatedPlayer: true }));
      expect(ghost.channel).toBe('spirit_forest');
      expect(isChatAllowed(ghost)).toBe(true);
      expect(isVoicePermitted({ ...ghost, permissionState: 'granted' })).toBe(true);
      expect(deriveVoiceMicState(ghost)).not.toBe('forbidden-by-phase');
    }
    // Without server confirmation of elimination (e.g. URL spectator) nothing is granted.
    const observer = state(derivePhaseCommPermissions({ matchPhase: 'DAY_DISCUSSION', isAlive: false }));
    expect(isChatAllowed(observer)).toBe(false);
    expect(isVoicePermitted(observer)).toBe(false);
  });

  it('living players keep the village channel and never see spirit speakers', () => {
    const living = state(derivePhaseCommPermissions({ matchPhase: 'DAY_DISCUSSION', isAlive: true }));
    expect(living.channel).toBe('village');
    expect(isChatAllowed(living)).toBe(true);
    const night = state(derivePhaseCommPermissions({ matchPhase: 'NIGHT', isAlive: true }));
    expect(isChatAllowed(night)).toBe(false);
    const spirit = { playerId: 'v1', channel: 'spirit_forest' as const, authorized: true, speaking: true, level: 0.8, updatedAtMs: 0 };
    expect(isSpeakerVisibleToViewer(living, spirit)).toBe(false);
  });

  it('server chat authority keeps the channels separated', () => {
    const auth = new ChatChannelAuthority();
    const base = { senderName: 'Linh', gender: 'female' as const, rawText: 'xin chào', phase: 'night' as const };
    expect(auth.submitMessage({ ...base, senderId: 'v1', channel: 'spirit_forest', senderAlive: false, nowMs: 1 }).ok).toBe(true);
    expect(auth.submitMessage({ ...base, senderId: 'v2', channel: 'village', senderAlive: false, phase: 'day', nowMs: 2 }).ok).toBe(false);
    expect(auth.submitMessage({ ...base, senderId: 'p01', channel: 'spirit_forest', senderAlive: true, nowMs: 3 }).ok).toBe(false);
    const livingHistory = auth.getVisibleHistory({ alive: true, isSpectator: false, phase: 'day' });
    expect(livingHistory.some((m) => m.channel === 'spirit_forest')).toBe(false);
  });
});

describe('Seat & Ghost V1 — assets', () => {
  it('ships the alpha grave (480×552) and both ghost sprites', async () => {
    const base = path.resolve('public/assets/seat-ghost-v1');
    const grave = await sharp(path.join(base, 'props/memorial_grave.png')).metadata();
    expect([grave.width, grave.height, grave.hasAlpha]).toEqual([480, 552, true]);
    const male = await sharp(path.join(base, 'characters/male_ghost.png')).metadata();
    const female = await sharp(path.join(base, 'characters/female_ghost.png')).metadata();
    expect([male.width, male.height]).toEqual(SEAT_GHOST_MANIFEST.ghostNative.male);
    expect([female.width, female.height]).toEqual(SEAT_GHOST_MANIFEST.ghostNative.female);
    expect(fs.existsSync(path.join(base, 'sfx/spirit_depart.wav'))).toBe(true);
  });
});
