import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { VOTING_HUD_MANIFEST } from '@/werewolf/VotingHudManifest';
import {
  computePersonalWarning,
  computeSpotlightOpacity,
  formatVoteCountdown,
  normalizeWarningThresholds,
  shouldAcceptVoteSnapshot,
} from '@/werewolf/VotingHudModel';
import { WerewolfServerEngine } from '@/werewolf/WerewolfServerEngine';

const VOTING_PUBLIC_DIR = path.resolve('public/assets/voting-hud');

describe('Voting HUD V2 Assets & Manifest', () => {
  it('verifies all supplied wooden HUD PNGs, spotlight/halo VFX PNGs, WAV SFX, and manifest exist on disk', async () => {
    expect(VOTING_HUD_MANIFEST.version).toBe('2.0.0');
    expect(fs.existsSync(path.join(VOTING_PUBLIC_DIR, 'hud-manifest.json'))).toBe(true);

    const pngPaths = [
      'hud/timer_wood.png',
      'hud/vote_board_wood.png',
      'hud/vote_badge_wood.png',
      'vfx/vote_spotlight.png',
      'vfx/vote_ground_halo.png',
    ];
    for (const rel of pngPaths) {
      const full = path.join(VOTING_PUBLIC_DIR, rel);
      expect(fs.existsSync(full), `Missing Voting HUD V2 asset: ${rel}`).toBe(true);
      const meta = await sharp(full).metadata();
      expect(meta.hasAlpha).toBe(true);
      expect((meta.width ?? 0) > 100).toBe(true);
    }

    for (const wav of ['sfx/vote_commit.wav', 'sfx/target_select.wav']) {
      const full = path.join(VOTING_PUBLIC_DIR, wav);
      expect(fs.existsSync(full), `Missing Voting HUD V2 SFX: ${wav}`).toBe(true);
      const header = fs.readFileSync(full).subarray(0, 12).toString('ascii');
      expect(header.slice(0, 4)).toBe('RIFF');
      expect(header.slice(8, 12)).toBe('WAVE');
    }

    expect(formatVoteCountdown(60)).toBe('01:00');
    expect(formatVoteCountdown(37.2)).toBe('00:38');
    expect(formatVoteCountdown(0)).toBe('00:00');
    expect(computeSpotlightOpacity(0)).toBe(0);
    expect(computeSpotlightOpacity(1)).toBeCloseTo(0.61, 2);
    expect(computeSpotlightOpacity(5)).toBe(1);
  });
});

describe('Anonymous Live Aggregate Voting & Zero Voter-Identity Leakage', () => {
  it('exposes ONLY target names and aggregate totals in public payloads and never broadcasts voter->target mappings', () => {
    const engine = new WerewolfServerEngine('anon_8p');
    const now = 1_700_000_000_000;
    engine.startMatch([
      { playerId: 'p1', displayName: 'An', roleId: 'villager' },
      { playerId: 'p2', displayName: 'Bình', roleId: 'seer' },
      { playerId: 'p3', displayName: 'Chi', roleId: 'guard' },
      { playerId: 'p4', displayName: 'Dũng', roleId: 'witch' },
      { playerId: 'p5', displayName: 'Hà', roleId: 'werewolf' },
      { playerId: 'p6', displayName: 'Linh', roleId: 'hunter' },
      { playerId: 'p7', displayName: 'Minh', roleId: 'cupid' },
      { playerId: 'p8', displayName: 'Toàn', roleId: 'villager' },
    ]);
    engine.beginDayVote(now);

    expect(engine.submitDayVote('p1', 'p4', 'r1', now + 100).ok).toBe(true);
    expect(engine.submitDayVote('p2', 'p4', 'r2', now + 200).ok).toBe(true);
    expect(engine.submitDayVote('p5', 'p4', 'r3', now + 300).ok).toBe(true);
    expect(engine.submitDayVote('p7', 'p4', 'r4', now + 400).ok).toBe(true);
    expect(engine.submitDayVote('p3', 'p7', 'r5', now + 500).ok).toBe(true);
    expect(engine.submitDayVote('p6', 'p7', 'r6', now + 600).ok).toBe(true);
    expect(engine.submitDayVote('p4', 'p8', 'r7', now + 700).ok).toBe(true);

    // Public aggregate payload MUST have ZERO voter identity fields or ballot mappings
    const pub = engine.getPublicVoteBroadcast(now + 1000)!;
    expect(pub.totalVoted).toBe(7);
    expect(pub.eligibleVoters).toBe(8);
    expect(pub.counts.map((r) => [r.targetId, r.count, r.leading])).toEqual([
      ['p4', 4, true],
      ['p7', 2, false],
      ['p8', 1, false],
      ['p1', 0, false],
      ['p2', 0, false],
      ['p3', 0, false],
      ['p5', 0, false],
      ['p6', 0, false],
    ]);
    for (const row of pub.counts) {
      expect(Object.keys(row).sort()).toEqual(['count', 'displayName', 'leading', 'targetId']);
    }
    const serialized = JSON.stringify(pub);
    expect(serialized).not.toContain('voters');
    expect(serialized).not.toContain('ballots');
    expect(serialized).not.toContain('ownVoteTargetId');

    // No other client receives any voter->target animation event!
    const p8View = engine.getClientView('p8', now + 1000);
    expect(p8View.animationEvents.length).toBe(0);
    expect(p8View.voteSnapshot?.ownVoteTargetId).toBeNull();
    // Only p4 receives p4's own private confirmation ACK
    const p4View = engine.getClientView('p4', now + 1000);
    expect(p4View.animationEvents.length).toBe(1);
    expect(p4View.animationEvents[0].actorId).toBe('p4');
    expect(p4View.voteSnapshot?.ownVoteTargetId).toBe('p8');
  });

  it('tracks personal screen warning transitions 0->1->2->3->2->1->0 and isolates alerts per authenticated client', () => {
    const engine = new WerewolfServerEngine('warn_seq');
    const t0 = 1_700_000_000_000;
    engine.startMatch([
      { playerId: 'target', displayName: 'Dũng', roleId: 'villager' },
      { playerId: 'other', displayName: 'Minh', roleId: 'villager' },
      { playerId: 'v1', displayName: 'An', roleId: 'seer' },
      { playerId: 'v2', displayName: 'Bình', roleId: 'guard' },
      { playerId: 'v3', displayName: 'Chi', roleId: 'werewolf' },
      { playerId: 'v4', displayName: 'Hà', roleId: 'witch' },
    ]);
    engine.beginDayVote(t0);

    const warnOf = (pid: string, now = t0 + 100) => {
      const view = engine.getClientView(pid, now);
      return computePersonalWarning(view.voteSnapshot, { isAlive: view.selfIsAlive, nowMs: now });
    };

    // 0 votes -> none
    expect(warnOf('target')).toEqual({ level: 'none', count: 0, messageVi: '' });

    // 1 vote -> none
    expect(engine.submitDayVote('v1', 'target', 'seq_1', t0 + 10).ok).toBe(true);
    expect(warnOf('target')).toEqual({ level: 'none', count: 1, messageVi: '' });

    // Duplicate request must NOT double-increment!
    expect(engine.submitDayVote('v1', 'target', 'seq_1', t0 + 15).duplicate).toBe(true);
    expect(warnOf('target').count).toBe(1);

    // 2 votes -> amber ONLY on target's screen
    expect(engine.submitDayVote('v2', 'target', 'seq_2', t0 + 20).ok).toBe(true);
    expect(warnOf('target')).toEqual({
      level: 'amber',
      count: 2,
      messageVi: 'Bạn đang có 2 phiếu',
    });
    // Viewing client (`other`) has 0 received votes -> NO warning!
    expect(warnOf('other')).toEqual({ level: 'none', count: 0, messageVi: '' });

    // 3 votes -> red ONLY on target's screen
    expect(engine.submitDayVote('v3', 'target', 'seq_3', t0 + 30).ok).toBe(true);
    expect(warnOf('target')).toEqual({
      level: 'red',
      count: 3,
      messageVi: 'CẢNH BÁO · Bạn đang có 3 phiếu',
    });
    expect(warnOf('other').level).toBe('none');
    expect(warnOf('v1').level).toBe('none');

    // Change ballot away (3 -> 2): target drops smoothly back to amber!
    expect(engine.submitDayVote('v3', 'other', 'seq_4', t0 + 40).ok).toBe(true);
    expect(warnOf('target')).toEqual({
      level: 'amber',
      count: 2,
      messageVi: 'Bạn đang có 2 phiếu',
    });
    expect(warnOf('other')).toEqual({ level: 'none', count: 1, messageVi: '' });

    // Withdraw ballot (2 -> 1): warning clears immediately!
    expect(engine.withdrawDayVote('v2', 'seq_5', t0 + 50).ok).toBe(true);
    expect(warnOf('target')).toEqual({ level: 'none', count: 1, messageVi: '' });

    // Withdraw last ballot (1 -> 0): remains cleared!
    expect(engine.withdrawDayVote('v1', 'seq_6', t0 + 60).ok).toBe(true);
    expect(warnOf('target')).toEqual({ level: 'none', count: 0, messageVi: '' });
  });

  it('handles configurable thresholds, ties, self-vote rules, expiry, spectator/disconnect reset, secret-until-reveal, and stale revisions', () => {
    // 1. 12-player room with custom thresholds (amber: 3, red: 5) and secret_until_reveal
    const secretEngine = new WerewolfServerEngine('secret_12p', {
      voteDisclosureMode: 'secret_until_reveal',
      voteWarningAmberMin: 3,
      voteWarningRedMin: 5,
      voteAllowSelf: false,
      dayVoteDurationSeconds: 30,
    });
    const t0 = 1_700_000_000_000;
    const players12 = Array.from({ length: 12 }, (_, i) => ({
      playerId: `p${i + 1}`,
      displayName: i === 0 ? 'Nguyễn Văn Siêu Dài Để Kiểm Tra Ellipsis' : `Người chơi ${i + 1}`,
      roleId: (i === 0 ? 'werewolf' : 'villager') as 'werewolf' | 'villager',
    }));
    secretEngine.startMatch(players12);
    secretEngine.beginDayVote(t0);

    // Self-vote blocked by room rule
    expect(secretEngine.submitDayVote('p1', 'p1', undefined, t0 + 10).ok).toBe(false);

    // 3 voters pick p1, 3 voters pick p2 (tie!)
    secretEngine.submitDayVote('p2', 'p1', undefined, t0 + 20);
    secretEngine.submitDayVote('p3', 'p1', undefined, t0 + 30);
    secretEngine.submitDayVote('p4', 'p1', undefined, t0 + 40);
    secretEngine.submitDayVote('p5', 'p2', undefined, t0 + 50);
    secretEngine.submitDayVote('p6', 'p2', undefined, t0 + 60);
    secretEngine.submitDayVote('p7', 'p2', undefined, t0 + 70);

    // Secret-until-reveal: while voting open, counts are NOT authorized and NO personal warning triggers!
    const secretViewOpen = secretEngine.getClientView('p1', t0 + 100);
    expect(secretViewOpen.voteSnapshot?.countsAuthorized).toBe(false);
    expect(secretViewOpen.voteSnapshot?.counts).toEqual([]);
    expect(computePersonalWarning(secretViewOpen.voteSnapshot, { nowMs: t0 + 100 }).level).toBe('none');

    // Authorized reveal discloses counts + equal tied leaders + custom threshold (3 -> amber, not red!)
    secretEngine.revealSecretVotes();
    const revealedView = secretEngine.getClientView('p1', t0 + 200);
    expect(revealedView.voteSnapshot?.countsAuthorized).toBe(true);
    const leaders = revealedView.voteSnapshot!.counts.filter((c) => c.leading).map((c) => c.targetId);
    expect(leaders.sort()).toEqual(['p1', 'p2']);
    expect(computePersonalWarning(revealedView.voteSnapshot, { nowMs: t0 + 200 })).toEqual({
      level: 'amber',
      count: 3,
      messageVi: 'Bạn đang có 3 phiếu',
    });

    // Spectator or disconnected client NEVER sees personal warning
    expect(
      computePersonalWarning(revealedView.voteSnapshot, { isSpectator: true, nowMs: t0 + 200 }).level
    ).toBe('none');
    expect(
      computePersonalWarning(revealedView.voteSnapshot, { isConnected: false, nowMs: t0 + 200 }).level
    ).toBe('none');

    // Stale revision guard rejects older revision in same phase, accepts newer or new phaseId
    const snapRev = revealedView.voteSnapshot!;
    expect(shouldAcceptVoteSnapshot(snapRev.phaseId, snapRev.revision, snapRev)).toBe(false);
    expect(
      shouldAcceptVoteSnapshot(snapRev.phaseId, snapRev.revision, {
        phaseId: snapRev.phaseId,
        revision: snapRev.revision + 1,
      })
    ).toBe(true);
    expect(
      shouldAcceptVoteSnapshot(snapRev.phaseId, snapRev.revision, {
        phaseId: 'new_phase_id',
        revision: 1,
      })
    ).toBe(true);

    // Expiry locks further votes and immediately clears personal warning
    secretEngine.expireDayVote(t0 + 30_000);
    expect(secretEngine.submitDayVote('p8', 'p1', undefined, t0 + 30_001).ok).toBe(false);
    expect(secretEngine.withdrawDayVote('p2', undefined, t0 + 30_002).ok).toBe(false);
    const expiredView = secretEngine.getClientView('p1', t0 + 30_005);
    expect(expiredView.voteSnapshot?.closed).toBe(true);
    expect(computePersonalWarning(expiredView.voteSnapshot, { nowMs: t0 + 30_005 }).level).toBe('none');

    // Threshold normalization always enforces ordered thresholds
    expect(normalizeWarningThresholds(4, 2)).toEqual({ amber: 4, red: 5 });
  });
});
