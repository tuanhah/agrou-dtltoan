import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { RoomHub, RoomStore } from '@/online/RoomHub';
import type { MatchCommand, MatchSnapshot, ServerMessage } from '@/online/protocol';
import { MATCH_MVP_COINS, MATCH_WIN_COINS } from '@/werewolf/MatchScoring';
import { WerewolfServerEngine } from '@/werewolf/WerewolfServerEngine';
import { DtlAuthStore, MATCH_REWARD_COINS } from '../server/dtlAuthCore.mjs';
import { act, seeded } from './helpers/roomWorld';

function createBasicSixPlayerMatch(rng: () => number = () => 0.1) {
  const engine = new WerewolfServerEngine('score_test_match', {
    strictNightTurnOrder: false,
    voteAllowSelf: true,
    dayVoteDurationSeconds: 60,
  }, rng);
  engine.startMatch([
    { playerId: 'p1', displayName: 'Bảo Vệ', roleId: 'guard' },
    { playerId: 'p2', displayName: 'Tiên Tri', roleId: 'seer' },
    { playerId: 'p3', displayName: 'Dân A', roleId: 'villager' },
    { playerId: 'p4', displayName: 'Dân B', roleId: 'villager' },
    { playerId: 'p5', displayName: 'Thợ Săn', roleId: 'hunter' },
    { playerId: 'p6', displayName: 'Ma Sói', roleId: 'werewolf' },
  ]);
  return engine;
}

describe('Match Scoring, MVP & Coin Rewards (+5 xu Win, +10 xu MVP)', () => {
  it('strictly keeps scoreboard null before GAME_OVER (zero mid-match leak)', () => {
    const engine = createBasicSixPlayerMatch();
    expect(engine.getClientView('p1').scoreboard).toBeNull();
    expect(engine.getScoreboard()).toBeNull();

    engine.beginNight();
    engine.submitNightAction('p1', 'guard_protect', ['p2']);
    engine.submitNightAction('p2', 'seer_inspect', ['p6']);
    engine.submitNightAction('p6', 'werewolf_kill', ['p2']);
    expect(engine.getClientView('p1').scoreboard).toBeNull();
    expect(engine.getClientView('p6').scoreboard).toBeNull();

    engine.resolveNight();
    expect(engine.getPhase()).toBe('DAY_DISCUSSION');
    expect(engine.getClientView('p3').scoreboard).toBeNull();

    engine.beginDayVote(1000);
    engine.submitDayVote('p1', 'p6', undefined, 1100);
    expect(engine.getClientView('p1').scoreboard).toBeNull();
  });

  it('awards +10 xu to highest-scoring winning MVP, +5 xu to winning teammates, and 0 xu to losers', () => {
    const engine = createBasicSixPlayerMatch();
    engine.beginNight();

    // Guard blocks real wolf attack on Seer (+25), Seer finds wolf (+18)
    expect(engine.submitNightAction('p1', 'guard_protect', ['p2']).ok).toBe(true);
    expect(engine.submitNightAction('p2', 'seer_inspect', ['p6']).ok).toBe(true);
    expect(engine.submitNightAction('p6', 'werewolf_kill', ['p2']).ok).toBe(true);
    engine.resolveNight();

    // Everyone alive votes out the sole werewolf p6
    engine.beginDayVote(2000);
    for (const voter of ['p1', 'p2', 'p3', 'p4', 'p5']) {
      expect(engine.submitDayVote(voter, 'p6', undefined, 2100).ok).toBe(true);
    }
    expect(engine.submitDayVote('p6', 'p3', undefined, 2100).ok).toBe(true);
    engine.resolveDayVote(2200);

    expect(engine.getPhase()).toBe('GAME_OVER');
    const view = engine.getClientView('p1');
    expect(view.victory?.winner).toBe('villager');
    expect(view.scoreboard).not.toBeNull();

    const board = view.scoreboard!;
    expect(board.winRewardCoins).toBe(MATCH_WIN_COINS);
    expect(board.mvpRewardCoins).toBe(MATCH_MVP_COINS);
    expect(MATCH_WIN_COINS).toBe(5);
    expect(MATCH_MVP_COINS).toBe(10);
    expect(MATCH_REWARD_COINS).toEqual({ win: 5, mvp: 10 });

    // Guard blocked attack (+25) + win (+40) + alive (+20) + correct vote (+15) + vote participation (+4) = 104
    const guardEntry = board.entries.find((e) => e.playerId === 'p1')!;
    expect(guardEntry.isMvp).toBe(true);
    expect(board.mvpPlayerId).toBe('p1');
    expect(guardEntry.rewardCoins).toBe(10);
    expect(guardEntry.highlights).toContain('Chặn đòn Sói');
    expect(board.entries[0].playerId).toBe('p1');

    // Seer won and found wolf, second highest -> +5 xu
    const seerEntry = board.entries.find((e) => e.playerId === 'p2')!;
    expect(seerEntry.won).toBe(true);
    expect(seerEntry.isMvp).toBe(false);
    expect(seerEntry.rewardCoins).toBe(5);
    expect(seerEntry.highlights).toContain('Soi trúng Sói');

    // Every other winning villager gets +5 xu
    for (const id of ['p3', 'p4', 'p5']) {
      const entry = board.entries.find((e) => e.playerId === id)!;
      expect(entry.won).toBe(true);
      expect(entry.isMvp).toBe(false);
      expect(entry.rewardCoins).toBe(5);
    }

    // Losing werewolf gets 0 xu
    const wolfEntry = board.entries.find((e) => e.playerId === 'p6')!;
    expect(wolfEntry.won).toBe(false);
    expect(wolfEntry.isMvp).toBe(false);
    expect(wolfEntry.rewardCoins).toBe(0);
  });

  it('awards MVP (+10 xu) solely to Tanner on Tanner village execution victory', () => {
    const engine = new WerewolfServerEngine('tanner_score_match', {
      strictNightTurnOrder: false,
      dayVoteDurationSeconds: 60,
    });
    engine.startMatch([
      { playerId: 't1', displayName: 'Thằng Ngố', roleId: 'tanner' },
      { playerId: 'v1', displayName: 'Dân 1', roleId: 'villager' },
      { playerId: 'v2', displayName: 'Dân 2', roleId: 'villager' },
      { playerId: 'v3', displayName: 'Dân 3', roleId: 'villager' },
      { playerId: 'v4', displayName: 'Dân 4', roleId: 'villager' },
      { playerId: 'w1', displayName: 'Ma Sói', roleId: 'werewolf' },
    ]);
    engine.beginDayDiscussion();
    engine.beginDayVote(3000);
    engine.submitDayVote('v1', 't1', undefined, 3100);
    engine.submitDayVote('v2', 't1', undefined, 3100);
    engine.submitDayVote('v3', 't1', undefined, 3100);
    engine.resolveDayVote(3200);

    expect(engine.getPhase()).toBe('GAME_OVER');
    const board = engine.getScoreboard()!;
    expect(board.winner).toBe('tanner');
    expect(board.mvpPlayerId).toBe('t1');

    const tanner = board.entries.find((e) => e.playerId === 't1')!;
    expect(tanner.won).toBe(true);
    expect(tanner.isMvp).toBe(true);
    expect(tanner.rewardCoins).toBe(10);
    expect(tanner.highlights).toContain('Đánh lừa cả làng');

    for (const other of board.entries.filter((e) => e.playerId !== 't1')) {
      expect(other.won).toBe(false);
      expect(other.rewardCoins).toBe(0);
    }
  });

  it('awards 0 coins and null MVP on a draw (winner === none)', () => {
    const engine = new WerewolfServerEngine('draw_score_match', { strictNightTurnOrder: false });
    engine.startMatch([
      { playerId: 'a', displayName: 'A', roleId: 'villager' },
      { playerId: 'b', displayName: 'B', roleId: 'werewolf' },
    ]);
    engine.setPlayerAliveForLab('a', false);
    engine.setPlayerAliveForLab('b', false, { evaluateVictory: true });
    expect(engine.getPhase()).toBe('GAME_OVER');
    const board = engine.getScoreboard()!;
    expect(board.winner).toBe('none');
    expect(board.mvpPlayerId).toBeNull();
    expect(board.entries.every((e) => !e.isMvp && !e.won && e.rewardCoins === 0)).toBe(true);
  });

  it('server DtlAuthStore credits +10 xu MVP / +5 xu win idempotently, ignores client tampering, and persists', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dtl-scoring-'));
    const persistPath = path.join(tmpDir, 'store.json');

    try {
      const store = new DtlAuthStore({ persistPath, rateLimitEnabled: false });
      const u1 = store.register({ displayName: 'Người Một', email: 'u1@dtl.test', password: 'Password123!' }).user!;
      const u2 = store.register({ displayName: 'Người Hai', email: 'u2@dtl.test', password: 'Password123!' }).user!;
      const u3 = store.register({ displayName: 'Người Ba', email: 'u3@dtl.test', password: 'Password123!' }).user!;

      expect(u1.coins).toBe(1500);
      expect(u1.stats).toEqual({ matchesPlayed: 0, wins: 0, mvpCount: 0, totalScore: 0 });

      // 1. Online match reward settlement (also verifies at most 1 MVP enforced server-side!)
      const res1 = store.awardMatchRewards('match_online_01', [
        { publicId: u1.publicId, won: true, isMvp: true, score: 108 },
        { publicId: u2.publicId, won: true, isMvp: true, score: 85 }, // duplicate isMvp must be clamped to normal win (+5)
        { publicId: u3.publicId, won: false, isMvp: false, score: 16 },
      ]);
      expect(res1.ok).toBe(true);
      expect(res1.duplicate).toBe(false);

      expect(store.usersById.get(u1.userId).coins).toBe(1510);
      expect(store.usersById.get(u2.userId).coins).toBe(1505);
      expect(store.usersById.get(u3.userId).coins).toBe(1500);
      expect(store.usersById.get(u1.userId).stats).toEqual({
        matchesPlayed: 1,
        wins: 1,
        mvpCount: 1,
        totalScore: 108,
      });
      expect(store.usersById.get(u2.userId).stats).toEqual({
        matchesPlayed: 1,
        wins: 1,
        mvpCount: 0,
        totalScore: 85,
      });

      // Duplicate settlement with same matchId MUST credit 0 extra coins
      const dup1 = store.awardMatchRewards('match_online_01', [
        { publicId: u1.publicId, won: true, isMvp: true, score: 108 },
      ]);
      expect(dup1.duplicate).toBe(true);
      expect(store.usersById.get(u1.userId).coins).toBe(1510);

      // Wallet ledger contains match_reward entry
      const wallet1 = store.getWalletSummary(u1.userId).wallet!;
      expect(wallet1.balance).toBe(1510);
      expect(wallet1.transactions[0].type).toBe('match_reward');
      expect(wallet1.transactions[0].rewardKind).toBe('mvp');
      expect(wallet1.transactions[0].coins).toBe(10);

      // Replay protection after reload from disk
      const reloaded = new DtlAuthStore({ persistPath, rateLimitEnabled: false });
      expect(reloaded.awardMatchRewards('match_online_01', [{ publicId: u1.publicId, won: true, isMvp: true, score: 108 }]).duplicate).toBe(true);
      expect(reloaded.usersById.get(u1.userId).coins).toBe(1510);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('RoomHub automatically credits +10 xu to MVP and +5 xu to winning teammates when an online match ends', () => {
    let now = 2_000_000;
    const rng = seeded(42);
    const store = new DtlAuthStore({ rateLimitEnabled: false });
    const hub = new RoomHub(store as unknown as RoomStore, { now: () => now, rng });

    const users = Array.from({ length: 6 }, (_, i) =>
      store.register({
        displayName: `Chiến Binh ${i + 1}`,
        email: `p${i + 1}@dtl.test`,
        password: 'Password123!',
      }).user!
    );

    const code = store.createRoom(users[0].userId, { name: 'Phòng Tính Điểm', maxPlayers: 6 }).room.code;
    for (const u of users.slice(1)) {
      expect(store.joinRoom(u.userId, code).status).toBe(200);
    }

    const clients = users.map((u) => {
      const clientState = {
        id: u.publicId,
        userId: u.userId,
        match: null as MatchSnapshot | null,
        conn: null as ReturnType<RoomHub['connect']>,
        say(msg: unknown) {
          hub.receive(code, this.conn!, JSON.stringify(msg));
        },
        cmd(c: MatchCommand) {
          this.say({ t: 'cmd', rid: 'r', match: this.match?.view.matchId ?? '', c });
        },
      };
      clientState.conn = hub.connect({ userId: u.userId, publicId: u.publicId }, code, {
        send: (text) => {
          const m = JSON.parse(text) as ServerMessage;
          if (m.t === 'match') clientState.match = m.m;
        },
        close: () => {},
      });
      return clientState;
    });

    for (const c of clients.slice(1)) c.say({ t: 'ready', ready: true });
    clients[0].say({ t: 'start' });
    for (const c of clients) c.cmd({ cmd: 'confirmRole' });

    const pass = (ms: number) => {
      for (const end = now + ms; now < end; ) {
        now += 250;
        hub.tick();
      }
    };

    // Drive match to GAME_OVER
    const botRng = seeded(99);
    const maxEnd = now + 30 * 60_000;
    while (clients[0].match?.view.phase !== 'GAME_OVER' && now < maxEnd) {
      for (const c of clients) {
        act(c as unknown as Parameters<typeof act>[0], botRng);
      }
      pass(1000);
    }

    const finalView = clients[0].match?.view;
    expect(finalView?.phase).toBe('GAME_OVER');
    const scoreboard = finalView?.scoreboard;
    expect(scoreboard).not.toBeNull();
    expect(scoreboard!.winner).not.toBe('none');
    expect(scoreboard!.mvpPlayerId).not.toBeNull();

    // Verify exact server balances immediately after GAME_OVER
    for (const entry of scoreboard!.entries) {
      const userRecord = store.usersByPublicId.get(entry.playerId);
      const expectedCoins = 1500 + (entry.isMvp ? 10 : entry.won ? 5 : 0);
      expect(userRecord.coins).toBe(expectedCoins);
      expect(userRecord.stats.matchesPlayed).toBe(1);
      expect(userRecord.stats.wins).toBe(entry.won ? 1 : 0);
      expect(userRecord.stats.mvpCount).toBe(entry.isMvp ? 1 : 0);
    }

    // Extra ticks during result screen MUST NOT double-credit any player
    pass(5000);
    for (const entry of scoreboard!.entries) {
      const userRecord = store.usersByPublicId.get(entry.playerId);
      const expectedCoins = 1500 + (entry.isMvp ? 10 : entry.won ? 5 : 0);
      expect(userRecord.coins).toBe(expectedCoins);
    }
  });
});
