import { describe, expect, it, vi } from 'vitest';
import { ABSENT_MS, FORFEIT_MS } from '@/online/OnlineMatch';
import { BotMatchDirector } from '@/werewolf/BotMatchDirector';
import type { RoleId } from '@/werewolf/RoleDefinitions';
import { WerewolfServerEngine } from '@/werewolf/WerewolfServerEngine';
import { LAST_WORDS_SECONDS, engineRules, normalizeRules } from '../shared/roomRules.mjs';
import { FakeClient, World } from './helpers/roomWorld';

vi.setConfig({ testTimeout: 30_000 });

const ROLES: RoleId[] = ['werewolf', 'witch', 'villager', 'villager', 'villager', 'villager'];
function village(rules: Record<string, boolean>, roles = ROLES) {
  const engine = new WerewolfServerEngine('m', { strictNightTurnOrder: false, ...engineRules(rules) });
  engine.startMatch(roles.map((roleId, i) => ({ playerId: `p${i}`, displayName: `P${i}`, roleId })));
  return engine;
}
function toVote(engine: WerewolfServerEngine) {
  engine.beginDayDiscussion();
  engine.beginDayVote(0);
}

const phase = (w: World) => w.host.match!.view.phase;
const living = (w: World) => w.clients.filter((c) => c.match!.view.selfIsAlive);
function toDiscussion(w: World) {
  w.start();
  w.confirmAll();
  w.until(() => phase(w) === 'DAY_DISCUSSION');
}

describe('Optional rules', () => {
  it('takes only known rules set to true', () => {
    expect(normalizeRules({ lastWords: true, hiddenVotes: 'yes', hack: true })).toEqual({
      calmFirstNight: false, revealRoles: false, lastWords: true, revoteOnTie: false, hiddenVotes: false,
    });
    expect(Object.values(normalizeRules(null)).some(Boolean)).toBe(false);
  });

  it('harms nobody in a calm first night, and lets the wolves bite in the second', () => {
    const engine = village({ calmFirstNight: true });
    engine.beginNight();
    expect(engine.getClientView('p0').availableActions).not.toContain('werewolf_kill');
    expect(engine.submitNightAction('p0', 'werewolf_kill', ['p2']).ok).toBe(false);
    expect(engine.submitNightAction('p1', 'witch_poison', ['p2']).ok).toBe(false);
    engine.resolveNight();
    expect(engine.getClientView('p0').players.every((p) => p.isAlive)).toBe(true);
    engine.beginNight();
    expect(engine.submitNightAction('p0', 'werewolf_kill', ['p2']).ok).toBe(true);
  });

  it('shows the role of the dead only where the rule is on', () => {
    for (const revealRoles of [true, false]) {
      const engine = village({ revealRoles });
      toVote(engine);
      for (const id of ['p0', 'p1', 'p3']) engine.submitDayVote(id, 'p2', undefined, 1);
      engine.resolveDayVote(1);
      const seen = engine.getClientView('p3').players;
      expect(seen[2].visibleRoleId).toBe(revealRoles ? 'villager' : null);
      expect(seen[0].visibleRoleId).toBeNull();
    }
  });

  it('votes again once after a tie', () => {
    const engine = village({ revoteOnTie: true });
    const tie = () => {
      engine.submitDayVote('p0', 'p2', undefined, 1);
      engine.submitDayVote('p2', 'p0', undefined, 1);
    };
    toVote(engine);
    const first = engine.getClientView('p0', 1).voteSnapshot!.phaseId;
    tie();
    expect(engine.resolveDayVote(1).judgmentEvent!.outcome).toBe('revote_required');
    expect(engine.getClientView('p0', 1).voteSnapshot).toMatchObject({ totalVoted: 0, closed: false });
    expect(engine.getClientView('p0', 1).voteSnapshot!.phaseId).not.toBe(first);
    tie();
    expect(engine.resolveDayVote(1).judgmentEvent!.outcome).toBe('no_elimination_tie');
  });

  it('hides the counts until the vote is closed', () => {
    const engine = village({ hiddenVotes: true });
    toVote(engine);
    engine.submitDayVote('p0', 'p2', undefined, 1);
    expect(engine.getClientView('p3', 1).voteSnapshot!.counts).toEqual([]);
    engine.expireDayVote(2);
    expect(engine.getClientView('p3', 2).voteSnapshot!.counts[0]).toMatchObject({ targetId: 'p2', count: 1 });
  });

  it('tells which cards were dealt, not who holds them', () => {
    expect(village({}).getClientView('p3').rolesInPlay).toEqual([...ROLES].sort());
  });
});

describe('Rules in a room', () => {
  it('lets only the host choose them, and locks them during a match', () => {
    const w = new World(6);
    expect(w.store.updateRoomSettings(w.clients[1].userId, w.code, { rules: { hiddenVotes: true } }).status).toBe(403);
    expect(w.store.updateRoomSettings(w.host.userId, w.code, { rules: { hiddenVotes: true } }).status).toBe(200);
    expect(w.clients[1].room!.rules.hiddenVotes).toBe(true);
    w.start();
    expect(w.store.updateRoomSettings(w.host.userId, w.code, { rules: {} }).status).toBe(409);
  });

  it('gives the condemned the floor, and only them', () => {
    const w = new World(6, { rules: { lastWords: true } });
    toDiscussion(w);
    w.until(() => phase(w) === 'DAY_VOTE');
    const [target, ...others] = living(w);
    for (const c of others) c.cmd({ cmd: 'vote', target: target.id });
    w.until(() => w.host.match!.stage?.id === 'last_words');
    expect(w.host.match!.stage).toMatchObject({ speakerId: target.id, seconds: LAST_WORDS_SECONDS });
    expect(others[0].cmd({ cmd: 'vote', target: others[1].id }).ok).toBe(false);
    others[0].say({ t: 'chat', text: 'chen ngang', tmp: 'x' });
    expect(others[0].of('chatFail').at(-1)!.error).toContain('lời cuối');
    target.say({ t: 'chat', text: 'mình là dân', tmp: 'y' });
    expect(others[0].chats().at(-1)!.text).toBe('mình là dân');
    expect(others[0].chats().some((m) => m.text === 'chen ngang')).toBe(false);
    w.pass(LAST_WORDS_SECONDS * 1000 + 1000);
    expect(target.match!.view.selfIsAlive).toBe(false);
  });
});

describe('Ready to vote', () => {
  it('ends the talk early once two thirds of the living want to, and refuses the dead and other phases', () => {
    const w = new World(6);
    w.start();
    w.confirmAll();
    expect(w.host.cmd({ cmd: 'readyToVote', on: true }).ok).toBe(false);
    w.until(() => phase(w) === 'DAY_DISCUSSION');
    const alive = living(w);
    const { needed } = alive[0].match!.ready!;
    expect(needed).toBe(Math.ceil((alive.length * 2) / 3));
    alive[0].cmd({ cmd: 'readyToVote', on: true });
    alive[0].cmd({ cmd: 'readyToVote', on: false });
    for (const c of alive.slice(0, needed - 1)) c.cmd({ cmd: 'readyToVote', on: true });
    w.pass(1000);
    expect(phase(w)).toBe('DAY_DISCUSSION');
    alive[needed - 1].cmd({ cmd: 'readyToVote', on: true });
    expect(phase(w)).toBe('DAY_VOTE');
  });
});

describe('Players who are away', () => {
  it('does not wait for the vote of somebody gone for long, but does for a short drop', () => {
    const w = new World(6, { timings: { vote: 120 } });
    toDiscussion(w);
    w.until(() => phase(w) === 'DAY_VOTE');
    const [gone, ...here] = living(w).filter((c) => c !== w.host);
    gone.drop();
    for (const c of [w.host, ...here]) c.cmd({ cmd: 'vote', target: here[0].id });
    w.pass(ABSENT_MS / 2);
    expect(phase(w)).toBe('DAY_VOTE');
    w.pass(ABSENT_MS);
    expect(phase(w)).not.toBe('DAY_VOTE');
  });

  /** One wolf, hanged on Day 1: the village wins. `leave` runs in the discussion for one villager. */
  function wonWithout(leave: (w: World, who: FakeClient) => void) {
    const w = new World(7, { deck: { werewolf: 1 }, rules: { calmFirstNight: true } });
    const paid: Array<{ publicId: string; won: boolean }> = [];
    const original = w.store.awardMatchRewards.bind(w.store);
    w.store.awardMatchRewards = (id: string, entries: typeof paid, at: number) => {
      paid.push(...entries);
      return original(id, entries, at);
    };
    toDiscussion(w);
    const wolf = w.clients.find((c) => c.match!.view.selfRole === 'werewolf')!;
    const villagers = w.clients.filter((c) => c !== wolf);
    const who = villagers.at(-1)!;
    leave(w, who);
    w.until(() => (villagers[0].match!.view.phase) === 'DAY_VOTE');
    for (const c of villagers) if (c !== who) c.cmd({ cmd: 'vote', target: wolf.id });
    w.until(() => villagers[0].match!.view.phase === 'GAME_OVER');
    return { who, paid, seen: villagers[0].match!.view.scoreboard! };
  }

  it('pays nothing to a winner who left the match alive', () => {
    const { who, paid, seen } = wonWithout((w, c) => w.store.leaveRoom(c.userId, w.code));
    expect(paid.find((p) => p.publicId === who.id)!.won).toBe(false);
    expect(paid.filter((p) => p.won)).toHaveLength(5);
    expect(seen.entries.find((e) => e.playerId === who.id)).toMatchObject({ won: false, rewardCoins: 0 });
  });

  it('pays nothing after a long absence, but pays somebody who came back', () => {
    const lost = wonWithout((_, c) => c.drop());
    expect(lost.paid.find((p) => p.publicId === lost.who.id)!.won).toBe(false);
    const back = wonWithout((w, c) => {
      c.drop();
      w.pass(FORFEIT_MS / 6);
      c.connect();
    });
    expect(back.paid.find((p) => p.publicId === back.who.id)!.won).toBe(true);
  });
});

describe('Practice clock', () => {
  function practice(rules: Record<string, boolean> = {}) {
    const engine = new WerewolfServerEngine('bots', engineRules(rules));
    const clock = { now: 1_000_000 };
    const said: string[] = [];
    const director = new BotMatchDirector(engine, 'me', {
      changed: () => {}, resolveNight: () => engine.resolveNight(), startVote: () => engine.beginDayVote(clock.now),
      resolveVote: () => engine.resolveDayVote(clock.now), say: (_, text) => said.push(text), gameOver: () => {},
    });
    director.start({ displayName: 'Bạn', gender: 'male' }, 8, 'villager');
    engine.beginNight();
    const run = (ms: number) => {
      for (let t = 0; t < ms; t += 250) {
        clock.now += 250;
        director.tick(clock.now);
      }
    };
    const until = (done: () => boolean) => {
      for (let i = 0; i < 4000 && !done(); i++) run(250);
      expect(done()).toBe(true);
    };
    return { engine, director, run, until, clock, said };
  }

  it('stands still during a vote while paused, and runs three times faster at ×3', () => {
    const { engine, director, run, until, clock } = practice();
    until(() => engine.getPhase() === 'DAY_VOTE');
    director.paused = true;
    run(90_000);
    director.paused = false;
    expect(engine.getPhase()).toBe('DAY_VOTE');
    expect(engine.isDayVoteExpired(clock.now)).toBe(false);
    director.speed = 3;
    run(11_000);
    expect(engine.getPhase()).toBe('DAY_DISCUSSION');
  });

  it('hears the last words before the hanging', () => {
    const { engine, director, until } = practice({ lastWords: true, calmFirstNight: true });
    until(() => director.currentStage()?.id === 'last_words');
    const { speakerId } = director.currentStage()!;
    expect(engine.getPhase()).toBe('DAY_VOTE');
    until(() => engine.getPhase() !== 'DAY_VOTE');
    expect(engine.getClientView('me').players.find((p) => p.playerId === speakerId)!.isAlive).toBe(false);
  });
});
