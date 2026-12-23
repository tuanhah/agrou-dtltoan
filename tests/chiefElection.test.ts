import { describe, expect, it } from 'vitest';
import { WerewolfServerEngine } from '@/werewolf/WerewolfServerEngine';
import { World } from './helpers/roomWorld';

const T0 = 1_000_000;
function dayOne(rng = () => 0) {
  const e = new WerewolfServerEngine('m', {}, rng);
  e.startMatch(['a', 'b', 'c', 'd', 'e', 'w'].map((id) => ({ playerId: id, displayName: id, roleId: id === 'w' ? 'werewolf' as const : 'villager' as const })));
  e.beginDayDiscussion();
  return e;
}
const chief = (e: WerewolfServerEngine) => e.getClientView('a', T0).players.filter((p) => p.isVillageChief).map((p) => p.playerId);

describe('Chief election on Day 1', () => {
  it('gives the title to the player with most votes, kills nobody and opens the discussion', () => {
    const e = dayOne();
    expect(e.isChiefElectionDue()).toBe(true);
    e.beginChiefElection(30, T0);
    expect(e.getClientView('a', T0).voteSnapshot).toMatchObject({ kind: 'chief', durationSeconds: 30, deadlineMs: T0 + 30_000 });
    // Alive players may self-vote in Chief Election (and replacing their vote updates atomically without double counting)
    expect(e.submitDayVote('a', 'a', undefined, T0).ok).toBe(true);
    expect(e.getPublicVoteBroadcast(T0)?.counts.find((r) => r.targetId === 'a')?.count).toBe(1);
    for (const id of ['a', 'c', 'd']) expect(e.submitDayVote(id, 'b', undefined, T0).ok).toBe(true);
    expect(e.getPublicVoteBroadcast(T0)?.counts.find((r) => r.targetId === 'a')?.count).toBe(0);
    e.submitDayVote('b', 'b', undefined, T0);
    expect(e.getPublicVoteBroadcast(T0)?.counts.find((r) => r.targetId === 'b')?.count).toBe(4);
    expect(e.resolveDayVote(T0)).toEqual({ executedId: null, eliminatedIds: [], judgmentEvent: null });
    const v = e.getClientView('a', T0);
    expect(v).toMatchObject({ phase: 'DAY_DISCUSSION', dayNumber: 1 });
    expect(v.players.every((p) => p.isAlive)).toBe(true);
    expect(chief(e)).toEqual(['b']);
    expect(e.isChiefElectionDue()).toBe(false);

    // The next vote is a hanging again, with the chief's ballot counting twice and breaking the tie
    e.beginDayVote(T0);
    e.submitDayVote('b', 'w', undefined, T0);
    e.submitDayVote('w', 'c', undefined, T0);
    e.submitDayVote('d', 'c', undefined, T0);
    expect(e.resolveDayVote(T0).executedId).toBe('w');
  });

  it('draws lots on a tie and leaves the title vacant without votes', () => {
    const tie = dayOne(() => 0.99);
    tie.beginChiefElection(30, T0);
    tie.submitDayVote('a', 'b', undefined, T0);
    tie.submitDayVote('b', 'c', undefined, T0);
    tie.resolveDayVote(T0);
    expect(chief(tie)).toEqual(['c']);

    const none = dayOne();
    none.beginChiefElection(30, T0);
    none.resolveDayVote(T0);
    expect(chief(none)).toEqual([]);
    expect(none.isChiefElectionDue()).toBe(false);
    none.beginNight();
    none.beginDayDiscussion();
    expect(none.isChiefElectionDue()).toBe(false);
  });

  it('runs in a room before the first discussion, with its own time', () => {
    const w = new World(6, { timings: { election: 20 } });
    w.start();
    w.confirmAll();
    w.until(() => w.host.match!.view.dayNumber === 1);
    expect(w.host.match!.view).toMatchObject({ phase: 'DAY_VOTE', voteSnapshot: { kind: 'chief', durationSeconds: 20 } });
    const living = w.clients.filter((c) => c.match!.view.selfIsAlive);
    const [first, second] = living;
    for (const c of living) c.cmd({ cmd: 'vote', target: c === first ? second.id : first.id });
    w.until(() => w.host.match!.view.phase === 'DAY_DISCUSSION', 30_000);
    for (const c of w.clients) expect(c.match!.view.players.find((p) => p.isVillageChief)?.playerId).toBe(first.id);
  });
});
