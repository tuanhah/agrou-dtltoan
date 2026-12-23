import { describe, expect, it, vi } from 'vitest';
import { BotBrain, parseTableTalk } from '@/werewolf/BotBrain';
import { BotMatchDirector } from '@/werewolf/BotMatchDirector';
import { PLAYABLE_BASE_ROLES, RoleId } from '@/werewolf/RoleDefinitions';
import { normalizeTimings } from '../shared/phaseTimings.mjs';
import { CANONICAL_NIGHT_ORDER, WerewolfServerEngine } from '@/werewolf/WerewolfServerEngine';

function seeded(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
}

/** Plays a whole match on a fake clock; the human never touches anything (AFK). */
function playMatch(seed: number, seats: number, role?: RoleId) {
  const rng = seeded(seed);
  const engine = new WerewolfServerEngine('bots', {}, rng);
  const lines: string[] = [];
  let over = false;
  const director = new BotMatchDirector(
    engine, 'me',
    {
      changed: () => {},
      resolveNight: () => engine.resolveNight(),
      startVote: () => engine.beginDayVote(now),
      resolveVote: () => engine.resolveDayVote(now),
      say: (_, text) => lines.push(text),
      gameOver: () => { over = true; },
    },
    rng
  );
  let now = 1_000_000;
  director.start({ displayName: 'Bạn', gender: 'male' }, seats, role);
  const myRole = engine.getClientView('me').selfRole;
  engine.beginNight();
  let ticks = 0;
  while (!over && ticks++ < 40_000) {
    now += 250;
    director.tick(now);
  }
  return { engine, over, lines, myRole, minutes: (now - 1_000_000) / 60_000 };
}

// Whole simulated matches: slow on a busy machine, so allow more than the default 5 s
vi.setConfig({ testTimeout: 30_000 });

describe('Bot matches', () => {
  const winners = new Set<string>();

  it.each([6, 7, 8, 9, 10, 11, 12])('always finish with %i seats, even when the human is away', (seats) => {
    for (let seed = 1; seed <= 25; seed++) {
      const m = playMatch(seed * 97 + seats, seats);
      expect(m.over, `seed ${seed} phase ${m.engine.getPhase()}`).toBe(true);
      expect(m.lines.length).toBeGreaterThan(0);
      expect(m.minutes).toBeLessThan(60);
      winners.add(m.engine.getClientView('me').victory!.winner);
    }
  });

  it('can be won by both the village and the wolves', () => {
    expect(winners).toContain('villager');
    expect(winners).toContain('werewolf');
  });

  it('deals the requested role and still finishes', () => {
    for (const role of PLAYABLE_BASE_ROLES) {
      const m = playMatch(7, 9, role);
      expect(m.myRole).toBe(role);
      expect(m.over, role).toBe(true);
    }
  });

  it.each([
    ['default', normalizeTimings(undefined)],
    ['room', normalizeTimings({ seer: 8, werewolves: 40, witch: 5, guard: 5, vote: 30 })],
  ])('calls every dealt role for its fixed time each night, dead or alive (%s timings)', (_, timings) => {
    const rng = seeded(5);
    const engine = new WerewolfServerEngine('calls', {}, rng);
    let now = 1_000_000;
    let over = false;
    const director = new BotMatchDirector(engine, 'me', {
      changed: () => {}, resolveNight: () => engine.resolveNight(), startVote: () => engine.beginDayVote(now),
      resolveVote: () => engine.resolveDayVote(now), say: () => {}, gameOver: () => { over = true; },
    }, rng);
    director.start({ displayName: 'Bạn', gender: 'male' }, 12, undefined, timings);
    const roles = engine.getClientView('me').players.map((p) => engine.getClientView(p.playerId).selfRole);
    engine.beginNight();
    const ms: Record<string, number> = {};
    while (!over) {
      now += 250;
      const v = engine.getClientView('me');
      if (v.phase === 'NIGHT') ms[`${v.nightNumber}:${v.nightStep}`] = (ms[`${v.nightNumber}:${v.nightStep}`] ?? 0) + 250;
      director.tick(now);
    }
    const nights = engine.getClientView('me').nightNumber;
    expect(nights).toBeGreaterThan(1);
    expect(engine.rules.dayVoteDurationSeconds).toBe(timings.vote);
    for (let n = 1; n <= nights; n++) {
      const expected = CANONICAL_NIGHT_ORDER.filter((s) =>
        s === 'werewolves' || (roles.includes(s) && (s !== 'cupid' || n === 1) && (s !== 'white_wolf' || n % 2 === 0)));
      const called = Object.keys(ms).filter((k) => k.startsWith(`${n}:`)).map((k) => k.split(':')[1]);
      expect(called).toEqual(expected);
      for (const step of expected) {
        expect(Math.abs(ms[`${n}:${step}`] / 1000 - timings[step])).toBeLessThanOrEqual(0.5);
      }
    }
  });

  it('bot wolves follow the human wolf instead of splitting the pack', () => {
    const engine = new WerewolfServerEngine('pack', {});
    engine.startMatch([
      { playerId: 'me', displayName: 'Bạn', roleId: 'werewolf' },
      { playerId: 'bot_1', displayName: 'Khoa', roleId: 'werewolf' },
      ...['a', 'b', 'c', 'd'].map((id) => ({ playerId: id, displayName: id, roleId: 'villager' as const })),
    ]);
    engine.beginNight();
    engine.submitNightAction('me', 'werewolf_kill', ['c']);
    expect(new BotBrain().nightMoves(engine.getClientView('bot_1'))).toEqual([
      { type: 'act', action: 'werewolf_kill', targets: ['c'] },
    ]);
  });

  it('a seer claim made in human chat moves the village vote', () => {
    const engine = new WerewolfServerEngine('claim', {});
    engine.startMatch(
      (['seer', 'werewolf', 'villager', 'villager', 'villager', 'villager'] as RoleId[]).map((roleId, i) => ({
        playerId: i === 0 ? 'me' : `bot_${i}`, displayName: ['Bạn', 'Khoa', 'Linh', 'Vy', 'Huy', 'Nhi'][i], roleId,
      }))
    );
    engine.beginDayDiscussion();
    engine.beginDayVote();
    const brain = new BotBrain(seeded(3));
    brain.hear(parseTableTalk('toi soi Khoa la soi', 'me', 1, engine.getClientView('me').players));
    for (const id of ['bot_2', 'bot_3', 'bot_4', 'bot_5']) {
      expect(brain.vote(engine.getClientView(id))).toBe('bot_1');
    }
    expect(brain.vote(engine.getClientView('bot_1'))).toBe('me');
  });
});

describe('Table talk parser', () => {
  const players = ['Khoa', 'Vy', 'Ngọc'].map((displayName, i) => ({ playerId: `p${i}`, displayName, isAlive: true }));
  const read = (text: string) => parseTableTalk(text, 'me', 1, players).map((c) => `${c.targetId}:${c.kind}`);

  it.each([
    ['Khoa là sói', ['p0:suspect']],
    ['mình nghi ngoc voi vy', ['p1:suspect', 'p2:suspect']],
    ['Mình là Tiên Tri, Ngọc là Sói', ['p2:seer_wolf']],
    ['toi soi khoa la soi', ['p0:seer_wolf']],
    ['đã soi Vy, không phải sói', ['p1:seer_clear']],
    ['Khoa vô tội', ['p0:trust']],
    ['tin mình đi, treo Khoa', ['p0:suspect']],
    ['chào Khoa', []],
    ['ai là sói vậy', []],
  ])('%s', (text, expected) => {
    expect(read(text)).toEqual(expected);
  });
});
