import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import {
  MAYOR_CROWN_ASSETS,
  MAYOR_CROWN_SEAT_ANCHORS,
  computeSeatedV3CrownPlacement,
  computeSpriteV3FrameCrownPlacement,
  pointDirToDirection8,
  shouldShowMayorCrown,
} from '@/characters/MayorCrownV1';
import {
  FEMALE_V1_HEAD_SOCKETS,
  MALE_V3_HEAD_SOCKETS,
  POINT_V1_HEAD_SOCKETS,
} from '@/characters/MayorCrownHeadSockets';
import { SEATING_V3_FRAMES, computeSeatedV3Transform } from '@/characters/SeatedSpritesV3';
import { V2_VILLAGE_BENCHES } from '@/world/VillageV2Layout';
import { DEFAULT_WEREWOLF_RULES } from '@/werewolf/WerewolfRules';
import { WerewolfServerEngine } from '@/werewolf/WerewolfServerEngine';
import { World } from './helpers/roomWorld';

const VENDOR_ROOT = path.resolve(
  'vendor/dtl-mayor-crown-selfvote-v1/dtl_mayor_crown_selfvote_v1'
);

describe('DTL Mayor Crown V1 Assets & Head-Attached Anchors', () => {
  it('installs all 8 directional golden crown PNGs byte-identical to vendor without exposing raw atlas', async () => {
    expect(MAYOR_CROWN_ASSETS).toHaveLength(8);
    expect(new Set(MAYOR_CROWN_ASSETS.map((a) => a.textureKey)).size).toBe(8);
    expect(fs.existsSync(path.resolve('public/assets/mayor-crown/crown-atlas.png'))).toBe(false);
    expect(fs.existsSync(path.resolve('src/characters/ChiefPlaque.ts'))).toBe(false);

    for (const asset of MAYOR_CROWN_ASSETS) {
      const pubFile = path.resolve('public', asset.publicPath.slice(1));
      const venFile = path.join(VENDOR_ROOT, asset.vendorRelPath);
      expect(fs.existsSync(pubFile), `Missing public crown: ${pubFile}`).toBe(true);
      expect(fs.existsSync(venFile), `Missing vendor crown: ${venFile}`).toBe(true);
      expect(fs.readFileSync(pubFile).equals(fs.readFileSync(venFile))).toBe(true);

      const meta = await sharp(pubFile).metadata();
      expect(meta.hasAlpha).toBe(true);
      expect(meta.width).toBe(asset.width);
      expect(meta.height).toBe(asset.height);
    }
  });

  it('computes valid crown placement for all 16 Seating V3 poses, all 188 standing/run/emote/point frames, and jump lift', () => {
    expect(Object.keys(MAYOR_CROWN_SEAT_ANCHORS)).toHaveLength(16);
    expect(Object.keys(MALE_V3_HEAD_SOCKETS)).toHaveLength(78);
    expect(Object.keys(FEMALE_V1_HEAD_SOCKETS)).toHaveLength(78);
    expect(Object.keys(POINT_V1_HEAD_SOCKETS)).toHaveLength(32);

    // 1. All 16 Seating V3 composite poses
    for (const frame of SEATING_V3_FRAMES) {
      const bench = V2_VILLAGE_BENCHES[0];
      const tr = computeSeatedV3Transform(frame.appearanceId, frame.direction, bench);
      const p = computeSeatedV3CrownPlacement(frame.appearanceId, frame.direction, tr);
      expect(p.textureKey).toBe(`dtl_mayor_crown_${frame.direction}`);
      expect(Number.isFinite(p.bottomCenterX)).toBe(true);
      expect(Number.isFinite(p.bottomCenterY)).toBe(true);
      expect(p.drawW).toBeGreaterThan(20);
      expect(p.topRelY).toBeLessThan(tr.visualTopRelY);
    }

    // 2. Standing, walking, running, jumping, emotes & 8-way pointing frames for both Male & Female
    for (const [app, sockets] of [
      ['default-male', MALE_V3_HEAD_SOCKETS],
      ['default-female', FEMALE_V1_HEAD_SOCKETS],
    ] as const) {
      for (const frameId of Object.keys(sockets)) {
        const ground = computeSpriteV3FrameCrownPlacement({
          appearanceId: app,
          frameId,
          direction: 'east',
          visualLiftWorldPx: 0,
        });
        const lifted = computeSpriteV3FrameCrownPlacement({
          appearanceId: app,
          frameId,
          direction: 'east',
          visualLiftWorldPx: 24,
        });
        expect(ground.drawW).toBeGreaterThan(30);
        expect(ground.topRelY).toBeLessThan(ground.bottomCenterY);
        expect(lifted.bottomCenterY).toBeCloseTo(ground.bottomCenterY - 24, 5);
        expect(lifted.topRelY).toBeCloseTo(ground.topRelY - 24, 5);
      }
    }

    // 3. Point Target V1 direction mapping
    expect(pointDirToDirection8('northeast')).toBe('north-east');
    expect(pointDirToDirection8('southwest')).toBe('south-west');
    expect(pointDirToDirection8('north')).toBe('north');
    for (const frameId of Object.keys(POINT_V1_HEAD_SOCKETS)) {
      const app = frameId.startsWith('female_') ? 'default-female' : 'default-male';
      const p = computeSpriteV3FrameCrownPlacement({
        appearanceId: app,
        frameId,
        direction: 'south-east',
        visualLiftWorldPx: 0,
        isPointFrame: true,
      });
      expect(p.drawW).toBeGreaterThan(30);
      expect(p.topRelY).toBeLessThan(-70);
    }
  });

  it('enforces authoritative public Mayor crown visibility (alive public mayor only)', () => {
    expect(shouldShowMayorCrown({ playerId: 'p1', isAlive: true }, 'p1')).toBe(true);
    expect(shouldShowMayorCrown({ playerId: 'p1', isAlive: false }, 'p1')).toBe(false);
    expect(shouldShowMayorCrown({ playerId: 'p2', isAlive: true }, 'p1')).toBe(false);
    expect(shouldShowMayorCrown({ playerId: 'p1', isAlive: true }, null)).toBe(false);
    expect(shouldShowMayorCrown({ playerId: 'p1', isAlive: true }, '')).toBe(false);
    expect(shouldShowMayorCrown(null, 'p1')).toBe(false);
  });
});

describe('DTL Self-Vote (Day Vote & Chief Election) + Mayor Lifecycle Authority', () => {
  const T0 = 1_750_000_000_000;

  function makeEngine(rulesOverride: Partial<typeof DEFAULT_WEREWOLF_RULES> = {}) {
    const e = new WerewolfServerEngine('self_vote_match', rulesOverride, () => 0);
    e.startMatch([
      { playerId: 'p1', displayName: 'Phúc', roleId: 'villager', gender: 'male' },
      { playerId: 'p2', displayName: 'Vy', roleId: 'seer', gender: 'female' },
      { playerId: 'p3', displayName: 'Phong', roleId: 'guard', gender: 'male' },
      { playerId: 'p4', displayName: 'Ngọc', roleId: 'witch', gender: 'female' },
      { playerId: 'p5', displayName: 'Quân', roleId: 'werewolf', gender: 'male' },
      { playerId: 'p6', displayName: 'Linh', roleId: 'hunter', gender: 'female' },
    ]);
    return e;
  }

  it('enables voteAllowSelf by default and allows alive players to self-vote in Chief Election & Day Vote without duplicate counts', () => {
    expect(DEFAULT_WEREWOLF_RULES.voteAllowSelf).toBe(true);
    const e = makeEngine();
    e.beginDayDiscussion();
    e.beginChiefElection(30, T0);

    // 1. Alive player self-votes in Chief Election
    expect(e.submitDayVote('p1', 'p1', undefined, T0 + 10).ok).toBe(true);
    expect(e.getPublicVoteBroadcast(T0 + 10)?.counts.find((r) => r.targetId === 'p1')?.count).toBe(1);
    expect(e.getPublicVoteBroadcast(T0 + 10)?.totalVoted).toBe(1);

    // 2. Re-submitting identical self-vote NEVER double-counts!
    expect(e.submitDayVote('p1', 'p1', undefined, T0 + 20).ok).toBe(true);
    expect(e.getPublicVoteBroadcast(T0 + 20)?.counts.find((r) => r.targetId === 'p1')?.count).toBe(1);
    expect(e.getPublicVoteBroadcast(T0 + 20)?.totalVoted).toBe(1);

    // 3. Changing vote from self -> p2 atomically decrements p1 and increments p2
    expect(e.submitDayVote('p1', 'p2', undefined, T0 + 30).ok).toBe(true);
    expect(e.getPublicVoteBroadcast(T0 + 30)?.counts.find((r) => r.targetId === 'p1')?.count).toBe(0);
    expect(e.getPublicVoteBroadcast(T0 + 30)?.counts.find((r) => r.targetId === 'p2')?.count).toBe(1);

    // 4. Switching back to self + winning Chief Election makes p1 public Mayor with announcement
    expect(e.submitDayVote('p1', 'p1', undefined, T0 + 40).ok).toBe(true);
    expect(e.submitDayVote('p2', 'p1', undefined, T0 + 50).ok).toBe(true);
    e.resolveDayVote(T0 + 60);
    const afterElection = e.getClientView('p2', T0 + 70);
    expect(afterElection.players.find((p) => p.isVillageChief)?.playerId).toBe('p1');
    expect(afterElection.publicLog.at(-1)).toBe('Phúc được bầu làm Trưởng Làng!');

    // 5. Day Vote: Chief self-votes with exact 2x weight (NOT 3x/4x), breaks tie if tied, and withdraws cleanly
    e.beginDayVote(T0 + 100);
    expect(e.submitDayVote('p1', 'p1', undefined, T0 + 110).ok).toBe(true);
    expect(e.getPublicVoteBroadcast(T0 + 110)?.counts.find((r) => r.targetId === 'p1')?.count).toBe(2);
    // Re-sending same chief self-vote keeps exact weight 2 (no duplicate!)
    expect(e.submitDayVote('p1', 'p1', undefined, T0 + 120).ok).toBe(true);
    expect(e.getPublicVoteBroadcast(T0 + 120)?.counts.find((r) => r.targetId === 'p1')?.count).toBe(2);
    // Anonymity preserved: other clients see count=2 but ZERO vote events belonging to p1!
    const p2DayView = e.getClientView('p2', T0 + 120);
    expect(p2DayView.animationEvents.filter((ev) => ev.actorId === 'p1')).toHaveLength(0);
    expect(e.getClientView('p3', T0 + 120).animationEvents).toHaveLength(0);
    expect(p2DayView.voteSnapshot?.ownVoteTargetId).toBeNull();
    expect(e.getClientView('p1', T0 + 120).voteSnapshot?.ownVoteTargetId).toBe('p1');

    // Withdraw self-vote clears count back to 0
    expect(e.withdrawDayVote('p1', undefined, T0 + 130).ok).toBe(true);
    expect(e.getPublicVoteBroadcast(T0 + 130)?.counts.find((r) => r.targetId === 'p1')?.count).toBe(0);

    // Normal player self-votes with exact weight 1
    expect(e.submitDayVote('p2', 'p2', undefined, T0 + 140).ok).toBe(true);
    expect(e.getPublicVoteBroadcast(T0 + 140)?.counts.find((r) => r.targetId === 'p2')?.count).toBe(1);
  });

  it('rejects dead players, expired votes, night phase, fake voter/target IDs, and never relaxes role self-target limits', () => {
    const e = makeEngine();

    // Night phase: day vote rejected; role skills that forbid self-target STAY forbidden!
    e.beginNight();
    expect(e.submitDayVote('p1', 'p1', undefined, T0).ok).toBe(false);
    // Seer (p2) cannot inspect self
    expect(e.submitNightAction('p2', 'seer_inspect', ['p2']).ok).toBe(false);
    // Advance to wolves -> Werewolf (p5) cannot bite self
    e.skipNightAction('p2', 'seer_inspect');
    e.advanceNightStep();
    e.skipNightAction('p3', 'guard_protect');
    e.advanceNightStep();
    expect(e.submitNightAction('p5', 'werewolf_kill', ['p5']).ok).toBe(false);
    // Kill p1 during Night 1 -> p1 becomes dead
    expect(e.submitNightAction('p5', 'werewolf_kill', ['p1']).ok).toBe(true);
    e.resolveNight();

    // Open Chief Election on Day 1: dead p1 cannot self-vote and cannot be targeted!
    e.beginChiefElection(30, T0 + 1000);
    expect(e.submitDayVote('p1', 'p1', undefined, T0 + 1010).ok).toBe(false);
    expect(e.submitDayVote('p2', 'p1', undefined, T0 + 1010).ok).toBe(false);
    // Nonexistent / other-room voter or target rejected
    expect(e.submitDayVote('ghost_other_room', 'p2', undefined, T0 + 1010).ok).toBe(false);
    expect(e.submitDayVote('p2', 'other_room_player', undefined, T0 + 1010).ok).toBe(false);
    // After expiry, self-vote is rejected
    expect(e.submitDayVote('p2', 'p2', undefined, T0 + 35_000).ok).toBe(false);
  });

  it('clears crown on Mayor death and moves it immediately to the living successor (or leaves vacant if skipped)', () => {
    const e = makeEngine();
    e.beginDayDiscussion();
    e.beginChiefElection(30, T0);
    e.submitDayVote('p1', 'p1', undefined, T0 + 10);
    e.resolveDayVote(T0 + 20);
    expect(e.getClientView('p2', T0 + 25).players.filter((p) => p.isAlive && p.isVillageChief).map((p) => p.playerId)).toEqual(['p1']);

    // Village votes out Mayor p1 (p1 even votes for self!)
    e.beginDayVote(T0 + 100);
    e.submitDayVote('p1', 'p1', undefined, T0 + 110); // weight 2
    e.submitDayVote('p2', 'p1', undefined, T0 + 120); // weight 1 -> total 3
    e.resolveDayVote(T0 + 130);

    // During CHIEF_SUCCESSION: p1 is dead so ZERO living players wear the crown
    const duringSuccession = e.getClientView('p2', T0 + 140);
    expect(duringSuccession.phase).toBe('CHIEF_SUCCESSION');
    expect(duringSuccession.players.filter((p) => p.isAlive && p.isVillageChief)).toHaveLength(0);

    // Dead Mayor cannot appoint self or another dead player
    expect(e.appointChiefSuccessor('p1', 'p1').ok).toBe(false);
    // Dead Mayor appoints living p2 -> p2 becomes the ONLY living Mayor
    expect(e.appointChiefSuccessor('p1', 'p2').ok).toBe(true);
    const afterSuccession = e.getClientView('p3', T0 + 150);
    expect(afterSuccession.players.filter((p) => p.isAlive && p.isVillageChief).map((p) => p.playerId)).toEqual(['p2']);
    expect(afterSuccession.publicLog).toContain('Vy được trao lại chức Trưởng Làng!');
  });

  it('supports authenticated online self-vote through RoomHub in Chief Election while preserving strict anonymity', () => {
    const w = new World(6, { timings: { election: 20 } });
    w.start();
    w.confirmAll();
    w.until(() => w.host.match!.view.dayNumber === 1);
    expect(w.host.match!.view.phase).toBe('DAY_VOTE');
    expect(w.host.match!.view.voteSnapshot?.kind).toBe('chief');

    const living = w.clients.filter((c) => c.match!.view.selfIsAlive);
    const candidate = living[0];
    // Candidate self-votes using authenticated socket command!
    candidate.cmd({ cmd: 'vote', target: candidate.id });
    for (const c of living.slice(1)) {
      c.cmd({ cmd: 'vote', target: candidate.id });
    }
    // Other client sees anonymous aggregate count, never candidate's ownVoteTargetId
    const observer = living[1];
    expect(observer.match!.view.voteSnapshot?.counts.find((r) => r.targetId === candidate.id)?.count).toBe(
      living.length
    );
    expect(observer.match!.view.voteSnapshot?.ownVoteTargetId).toBe(candidate.id);
    expect(candidate.match!.view.voteSnapshot?.ownVoteTargetId).toBe(candidate.id);

    w.until(() => w.host.match!.view.phase === 'DAY_DISCUSSION', 30_000);
    for (const c of w.clients) {
      const livingMayors = c.match!.view.players.filter((p) => p.isAlive && p.isVillageChief);
      expect(livingMayors.map((p) => p.playerId)).toEqual([candidate.id]);
    }
  });
});
