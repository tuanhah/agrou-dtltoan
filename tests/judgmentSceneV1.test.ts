import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { RoleEffectsAudio } from '@/audio/RoleEffectsAudio';
import { getAllPointTargetFrames } from '@/characters/PointTargetRuntime';
import { V3_DIRECTIONAL_CHAIR_FRAMES, getAllRegisteredSpriteFrames } from '@/characters/SpriteV3Runtime';
import { LocalLoopbackNetworkAdapter } from '@/multiplayer/NetworkAdapter';
import {
  ALL_JUDGMENT_SFX_IDS,
  JUDGMENT_GUARD_DIMENSIONS,
  JUDGMENT_GUARD_NPC_IDS,
  JUDGMENT_MANIFEST,
  JUDGMENT_SFX_PATHS,
  JUDGMENT_STAGE_DIMENSIONS,
  JUDGMENT_V3_MANIFEST,
  JudgmentEventGuard,
  PublicJudgmentEvent,
  canViewerSeePersistentGhost,
  getAllJudgmentAssetSpecs,
  getJudgmentSoundsBetween,
  isJudgmentStageCutawayPhase,
  resolveJudgmentGender,
  sampleJudgmentMemorialBlend,
  sampleJudgmentTimeline,
  sanitizePublicJudgmentEvent,
} from '@/werewolf/JudgmentRuntime';
import { WerewolfServerEngine } from '@/werewolf/WerewolfServerEngine';

const VENDOR_DIR = path.resolve('vendor/dtl-judgment-instant-v3/dtl_judgment_instant_v3');
const PUBLIC_DIR = path.resolve('public/assets/judgment-v3');

describe('DTL Judgment Instant V3 — Assets, Guard Uniforms, Manifest & Timeline', () => {
  it('verifies all 9 transparent V3 PNGs (including 700x860 guard_idle & guard_gesture), 3 WAV SFX, byte-parity, and collision-free texture keys', async () => {
    expect(JUDGMENT_MANIFEST).toBe(JUDGMENT_V3_MANIFEST);
    expect(JUDGMENT_V3_MANIFEST.version).toBe('3.0.0');
    expect(JUDGMENT_V3_MANIFEST.game).toBe('DTL');
    expect(JUDGMENT_V3_MANIFEST.scene).toBe('dtl_judgment_instant_v3');
    expect(JUDGMENT_V3_MANIFEST.durationMs).toBe(9000);
    expect(JUDGMENT_V3_MANIFEST.timeline.length).toBe(5);
    expect(JUDGMENT_GUARD_NPC_IDS).toEqual(['cinematic_guard_left', 'cinematic_guard_right']);

    // Zero escort or walk-up-stairs phase in V3!
    const phaseIds = JUDGMENT_V3_MANIFEST.timeline.map((p) => p.id);
    expect(phaseIds).toEqual([
      'instant_cut',
      'ceremonial_lift',
      'spirit_transform',
      'memorial',
      'result',
    ]);
    expect(phaseIds).not.toContain('approach');
    expect(phaseIds).not.toContain('escort');

    // Timeline is strictly contiguous 0..9000
    expect(JUDGMENT_V3_MANIFEST.timeline[0].startMs).toBe(0);
    for (let i = 1; i < JUDGMENT_V3_MANIFEST.timeline.length; i++) {
      expect(JUDGMENT_V3_MANIFEST.timeline[i].startMs).toBe(JUDGMENT_V3_MANIFEST.timeline[i - 1].endMs);
    }
    expect(JUDGMENT_V3_MANIFEST.timeline.at(-1)?.endMs).toBe(9000);

    const specs = getAllJudgmentAssetSpecs();
    expect(specs.length).toBe(9);

    const seenKeys = new Set<string>();
    for (const f of getAllRegisteredSpriteFrames()) seenKeys.add(f.textureKey);
    for (const f of V3_DIRECTIONAL_CHAIR_FRAMES) seenKeys.add(f.textureKey);
    for (const f of getAllPointTargetFrames()) seenKeys.add(f.textureKey);

    for (const spec of specs) {
      expect(seenKeys.has(spec.textureKey), `Texture key collision: ${spec.textureKey}`).toBe(false);
      seenKeys.add(spec.textureKey);
      expect(spec.vendorRelPath).not.toContain('walk');

      const pubFile = path.resolve('public', spec.publicPath.replace(/^\//, ''));
      const vendorFile = path.join(VENDOR_DIR, spec.vendorRelPath);
      expect(fs.existsSync(pubFile), `Missing public PNG: ${pubFile}`).toBe(true);
      expect(fs.existsSync(vendorFile), `Missing vendor PNG: ${vendorFile}`).toBe(true);
      expect(fs.readFileSync(pubFile).equals(fs.readFileSync(vendorFile))).toBe(true);

      const meta = await sharp(pubFile).metadata();
      expect(meta.hasAlpha).toBe(true);
      if (spec.vendorRelPath.includes('stage.png')) {
        expect(meta.width).toBe(JUDGMENT_STAGE_DIMENSIONS.width);
        expect(meta.height).toBe(JUDGMENT_STAGE_DIMENSIONS.height);
      } else if (spec.vendorRelPath.includes('guard_')) {
        expect(meta.width).toBe(JUDGMENT_GUARD_DIMENSIONS.width);
        expect(meta.height).toBe(JUDGMENT_GUARD_DIMENSIONS.height);
      }
    }

    // Verify all 3 V3 WAV SFX files exist with valid RIFF/WAVE headers & vendor byte-parity
    expect(ALL_JUDGMENT_SFX_IDS).toEqual(['judgment_bell', 'judgment_hush', 'judgment_spirit_depart']);
    for (const sfxId of ALL_JUDGMENT_SFX_IDS) {
      const pubWav = path.resolve('public', JUDGMENT_SFX_PATHS[sfxId].replace(/^\//, ''));
      const baseName = path.basename(pubWav);
      const vendorWav = path.join(VENDOR_DIR, 'assets/sfx', baseName);
      expect(fs.existsSync(pubWav), `Missing public WAV: ${pubWav}`).toBe(true);
      expect(fs.existsSync(vendorWav), `Missing vendor WAV: ${vendorWav}`).toBe(true);
      expect(fs.readFileSync(pubWav).equals(fs.readFileSync(vendorWav))).toBe(true);
      const hdr = fs.readFileSync(pubWav).subarray(0, 12).toString('ascii');
      expect(hdr.slice(0, 4)).toBe('RIFF');
      expect(hdr.slice(8, 12)).toBe('WAVE');
    }

    expect(fs.existsSync(path.join(PUBLIC_DIR, 'guards', 'guard_idle.png'))).toBe(true);
    expect(fs.existsSync(path.join(PUBLIC_DIR, 'guards', 'guard_gesture.png'))).toBe(true);
  });

  it('samples all 5 V3 phases, stage cutaway vs live-map memorial blend, ghost privacy, and 3 SFX cues without duplicates', () => {
    expect(sampleJudgmentTimeline(0).phase).toBe('instant_cut');
    expect(sampleJudgmentTimeline(1099).phase).toBe('instant_cut');
    expect(sampleJudgmentTimeline(1100).phase).toBe('ceremonial_lift');
    expect(sampleJudgmentTimeline(2999).phase).toBe('ceremonial_lift');
    expect(sampleJudgmentTimeline(3000).phase).toBe('spirit_transform');
    expect(sampleJudgmentTimeline(4799).phase).toBe('spirit_transform');
    expect(sampleJudgmentTimeline(4800).phase).toBe('memorial');
    expect(sampleJudgmentTimeline(7099).phase).toBe('memorial');
    expect(sampleJudgmentTimeline(7100).phase).toBe('result');
    expect(sampleJudgmentTimeline(9000).finished).toBe(true);
    expect(sampleJudgmentTimeline(25000).finished).toBe(true);

    expect(isJudgmentStageCutawayPhase('instant_cut')).toBe(true);
    expect(isJudgmentStageCutawayPhase('ceremonial_lift')).toBe(true);
    expect(isJudgmentStageCutawayPhase('spirit_transform')).toBe(true);
    expect(isJudgmentStageCutawayPhase('memorial')).toBe(false);
    expect(isJudgmentStageCutawayPhase('result')).toBe(false);

    // Memorial crossfade blend parity with timeline.js
    expect(sampleJudgmentMemorialBlend(0)).toEqual({ chair: 1, grave: 0, ghost: 0 });
    expect(sampleJudgmentMemorialBlend(4799)).toEqual({ chair: 1, grave: 0, ghost: 0 });
    const midMemo = sampleJudgmentMemorialBlend(5950);
    expect(midMemo.chair).toBeGreaterThan(0);
    expect(midMemo.grave).toBeGreaterThan(0);
    expect(sampleJudgmentMemorialBlend(9000)).toEqual({ chair: 0, grave: 1, ghost: 1 });

    // Strict ghost permission helper
    expect(canViewerSeePersistentGhost(true)).toBe(true);
    expect(canViewerSeePersistentGhost(false)).toBe(false);
    expect(canViewerSeePersistentGhost(undefined)).toBe(false);

    // Exact 3 V3 SFX cues (no footsteps!)
    const allCues = getJudgmentSoundsBetween(-1, 9000);
    expect(allCues.map((c) => [c.phaseId, c.sfxId, c.startMs])).toEqual([
      ['instant_cut', 'judgment_bell', 0],
      ['ceremonial_lift', 'judgment_hush', 1100],
      ['spirit_transform', 'judgment_spirit_depart', 3000],
    ]);
    expect(getJudgmentSoundsBetween(5000, 1000)).toEqual([]);

    const stepped: string[] = [];
    for (let t = 0; t <= 9000; t += 100) {
      const prior = t === 0 ? -1 : t - 100;
      for (const c of getJudgmentSoundsBetween(prior, t)) stepped.push(c.sfxId);
    }
    expect(stepped).toEqual(['judgment_bell', 'judgment_hush', 'judgment_spirit_depart']);

    // Shared SFX bus honors mute & tag cleanup
    const audio = new RoleEffectsAudio();
    expect(audio.play('judgment_bell', 0.7, 'p1', 'judgment')).toBe(true);
    audio.setMuted(true);
    expect(audio.play('judgment_hush', 0.7, 'p1', 'judgment')).toBe(false);
    expect(audio.getPlaybackHistory().at(-1)?.reason).toBe('muted');
    audio.stopTag('judgment');

    expect(resolveJudgmentGender('female', null)).toBe('female');
    expect(resolveJudgmentGender('male', 'default-female')).toBe('female');
    expect(resolveJudgmentGender('male', 'default-male')).toBe('male');
  });
});

describe('Authoritative Server Judgment V3 Events, 12-Player Privacy, Seat Graves & Edge Cases', () => {
  it('emits sanitized PublicJudgmentEvent with real seatId in a 12-player match, hides ghosts from living players and authorizes ghosts for eliminated players', () => {
    const t0 = 1_700_000_000_000;
    const engine = new WerewolfServerEngine('judge_12p', { revealRoleOnDeath: false });
    const roster = [
      { playerId: 'p1', displayName: 'Chi', roleId: 'witch' as const, gender: 'female' as const },
      { playerId: 'p2', displayName: 'Hà', roleId: 'werewolf' as const, gender: 'male' as const },
      { playerId: 'p3', displayName: 'Bình', roleId: 'guard' as const, gender: 'male' as const },
      { playerId: 'p4', displayName: 'Linh', roleId: 'seer' as const, gender: 'female' as const },
      { playerId: 'p5', displayName: 'An', roleId: 'hunter' as const, gender: 'female' as const },
      { playerId: 'p6', displayName: 'Dũng', roleId: 'cupid' as const, gender: 'male' as const },
      { playerId: 'p7', displayName: 'Vy', roleId: 'little_girl' as const, gender: 'female' as const },
      { playerId: 'p8', displayName: 'Minh', roleId: 'elder' as const, gender: 'male' as const },
      { playerId: 'p9', displayName: 'Phong', roleId: 'white_wolf' as const, gender: 'male' as const },
      { playerId: 'p10', displayName: 'Tèo', roleId: 'tanner' as const, gender: 'male' as const },
      { playerId: 'p11', displayName: 'Khoa', roleId: 'pied_piper' as const, gender: 'male' as const },
      { playerId: 'p12', displayName: 'Toàn', roleId: 'villager' as const, gender: 'male' as const },
    ];
    engine.startMatch(roster);
    engine.beginDayDiscussion();
    engine.beginDayVote(t0);

    // 4 players vote for Chi (female)
    engine.submitDayVote('p2', 'p1', 'v1', t0 + 10);
    engine.submitDayVote('p3', 'p1', 'v2', t0 + 20);
    engine.submitDayVote('p4', 'p1', 'v3', t0 + 30);
    engine.submitDayVote('p5', 'p1', 'v4', t0 + 40);

    const res = engine.resolveDayVote(t0 + 1000);
    expect(res.executedId).toBe('p1');
    expect(res.eliminatedIds).toEqual(['p1']);
    expect(engine.getPhase()).toBe('NIGHT');

    const ev = res.judgmentEvent!;
    expect(ev.outcome).toBe('eliminated');
    expect(ev.durationMs).toBe(9000);
    expect(ev.eliminated.length).toBe(1);
    expect(ev.eliminated[0]).toMatchObject({
      playerId: 'p1',
      displayName: 'Chi',
      gender: 'female',
      finalVoteCount: 4,
      revealedRoleId: null,
      order: 0,
    });
    expect(typeof ev.eliminated[0].seatId).toBe('string');

    // Never leaks voters, hidden roles, or spawns 13th/14th guard player slots
    const raw = JSON.stringify(ev);
    expect(raw).not.toContain('witch');
    expect(raw).not.toContain('voters');
    expect(raw).not.toContain('p2');
    expect(raw).not.toContain('guard_left');
    expect(engine.getClientView('p2').players.length).toBe(12);

    // Living viewer sees memorial grave ONLY — ZERO persistent ghost data!
    const livingSg = engine.getSeatGhostView('p2', t0 + 1500);
    expect(livingSg.viewerStatus).toBe('alive');
    expect(livingSg.memorials.map((m) => m.playerId)).toEqual(['p1']);
    expect(livingSg.ghosts).toEqual([]);

    // Eliminated viewer sees BOTH memorial grave AND authorized persistent ghost!
    const deadSg = engine.getSeatGhostView('p1', t0 + 1500);
    expect(deadSg.viewerStatus).toBe('dead');
    expect(deadSg.memorials.map((m) => m.playerId)).toEqual(['p1']);
    expect(deadSg.ghosts.map((g) => g.playerId)).toEqual(['p1']);

    // Public broadcast delivered cleanly via network adapter
    const net = new LocalLoopbackNetworkAdapter();
    const received: PublicJudgmentEvent[] = [];
    net.onPublicJudgment((j) => received.push(j));
    net.sendPublicJudgment(ev);
    expect(received.length).toBe(1);
    expect(received[0].eventId).toBe(ev.eventId);
  });

  it('blocks judgment cinematic on zero votes, unresolved ties, and revote transitions', () => {
    const t0 = 1_700_000_000_000;
    const guard = new JudgmentEventGuard();

    const zeroEngine = new WerewolfServerEngine('judge_zero');
    zeroEngine.startMatch([
      { playerId: 'p1', displayName: 'An', roleId: 'villager', gender: 'female' },
      { playerId: 'p2', displayName: 'Bình', roleId: 'werewolf', gender: 'male' },
      { playerId: 'p3', displayName: 'Chi', roleId: 'seer', gender: 'female' },
    ]);
    zeroEngine.beginDayVote(t0);
    const zeroRes = zeroEngine.resolveDayVote(t0 + 500);
    expect(zeroRes.executedId).toBeNull();
    expect(zeroRes.judgmentEvent?.outcome).toBe('no_elimination_zero');
    expect(guard.evaluate(zeroRes.judgmentEvent, t0 + 500).shouldPlay).toBe(false);

    const tieEngine = new WerewolfServerEngine('judge_tie', { voteTiePolicy: 'no_elimination' });
    tieEngine.startMatch([
      { playerId: 'p1', displayName: 'An', roleId: 'villager', gender: 'female' },
      { playerId: 'p2', displayName: 'Bình', roleId: 'werewolf', gender: 'male' },
      { playerId: 'p3', displayName: 'Chi', roleId: 'seer', gender: 'female' },
      { playerId: 'p4', displayName: 'Hà', roleId: 'guard', gender: 'male' },
    ]);
    tieEngine.beginDayVote(t0);
    tieEngine.submitDayVote('p1', 'p2', undefined, t0 + 10);
    tieEngine.submitDayVote('p3', 'p2', undefined, t0 + 20);
    tieEngine.submitDayVote('p2', 'p1', undefined, t0 + 30);
    tieEngine.submitDayVote('p4', 'p1', undefined, t0 + 40);
    const tieRes = tieEngine.resolveDayVote(t0 + 500);
    expect(tieRes.executedId).toBeNull();
    expect(tieRes.judgmentEvent?.outcome).toBe('no_elimination_tie');
    expect(guard.evaluate(tieRes.judgmentEvent, t0 + 500).shouldPlay).toBe(false);

    const revoteEngine = new WerewolfServerEngine('judge_revote', { voteTiePolicy: 'revote' });
    revoteEngine.startMatch([
      { playerId: 'p1', displayName: 'An', roleId: 'villager', gender: 'female' },
      { playerId: 'p2', displayName: 'Bình', roleId: 'werewolf', gender: 'male' },
      { playerId: 'p3', displayName: 'Chi', roleId: 'seer', gender: 'female' },
      { playerId: 'p4', displayName: 'Hà', roleId: 'guard', gender: 'male' },
    ]);
    revoteEngine.beginDayVote(t0);
    revoteEngine.submitDayVote('p1', 'p2', undefined, t0 + 10);
    revoteEngine.submitDayVote('p2', 'p1', undefined, t0 + 20);
    const revoteRes = revoteEngine.resolveDayVote(t0 + 500);
    expect(revoteEngine.getPhase()).toBe('DAY_VOTE');
    expect(revoteRes.judgmentEvent?.outcome).toBe('revote_required');
    expect(guard.evaluate(revoteRes.judgmentEvent, t0 + 500).shouldPlay).toBe(false);
    expect(revoteEngine.getPublicVoteBroadcast(t0 + 600)?.totalVoted).toBe(0);
  });

  it('orders multi-elimination (Lovers heartbreak), scopes dedup by (matchId, eventId), handles late join & reconnect, and sanitizes custom skins', () => {
    const t0 = 1_700_000_000_000;
    const engine = new WerewolfServerEngine('judge_multi', { revealRoleOnDeath: true });
    engine.startMatch([
      { playerId: 'cupid', displayName: 'An', roleId: 'cupid', gender: 'female' },
      { playerId: 'p1', displayName: 'Hà', roleId: 'villager', gender: 'male' },
      { playerId: 'p2', displayName: 'Chi', roleId: 'seer', gender: 'female' },
      { playerId: 'wolf', displayName: 'Minh', roleId: 'werewolf', gender: 'male' },
      { playerId: 'guard', displayName: 'Bình', roleId: 'guard', gender: 'male' },
      { playerId: 'v3', displayName: 'Linh', roleId: 'villager', gender: 'female' },
    ]);
    engine.beginNight();
    expect(engine.submitNightAction('cupid', 'cupid_link', ['p1', 'p2']).ok).toBe(true);
    engine.resolveNight();
    engine.beginDayVote(t0);
    engine.submitDayVote('wolf', 'p1', undefined, t0 + 10);
    engine.submitDayVote('guard', 'p1', undefined, t0 + 20);
    engine.submitDayVote('v3', 'p1', undefined, t0 + 30);

    const res = engine.resolveDayVote(t0 + 100);
    const ev = res.judgmentEvent!;
    expect(ev.outcome).toBe('eliminated');
    expect(ev.eliminated.length).toBe(2);
    expect(ev.eliminated[0]).toMatchObject({
      playerId: 'p1',
      gender: 'male',
      finalVoteCount: 3,
      revealedRoleId: 'villager',
      order: 0,
    });
    expect(ev.eliminated[1]).toMatchObject({
      playerId: 'p2',
      gender: 'female',
      finalVoteCount: null,
      revealedRoleId: 'seer',
      order: 1,
    });

    const guard1 = new JudgmentEventGuard();
    expect(guard1.evaluate(null, t0).reason).toBe('invalid_event');
    expect(guard1.evaluate(ev, t0 + 150)).toMatchObject({
      shouldPlay: true,
      startEntryIndex: 0,
      startElapsedMs: 50,
    });
    expect(guard1.evaluate(ev, t0 + 200)).toMatchObject({
      shouldPlay: false,
      reason: 'duplicate_event',
    });

    // Different matchId with same eventId is accepted independently!
    const otherMatchEv = { ...ev, matchId: 'judge_other_match' };
    expect(guard1.evaluate(otherMatchEv, t0 + 200).shouldPlay).toBe(true);

    // Late joiner arriving mid-second entry (e.g., 10.2 seconds after issue) jumps cleanly to entry 1 @ 1200ms!
    const guardLate = new JudgmentEventGuard();
    const dLate = guardLate.evaluate(ev, t0 + 100 + 10_200);
    expect(dLate).toMatchObject({
      shouldPlay: true,
      startEntryIndex: 1,
      startElapsedMs: 1200,
    });

    // Reconnecting client past expiresAtMs MUST NOT start stale cinematic
    const guardStale = new JudgmentEventGuard();
    expect(guardStale.evaluate(ev, ev.expiresAtMs + 50)).toMatchObject({
      shouldPlay: false,
      reason: 'stale_or_expired',
    });

    // Sanitizer preserves characterId/seatId while stripping unauthorized voter/secret fields
    const dirty = {
      ...ev,
      eliminated: [{ ...ev.eliminated[0], characterId: 'blaze' as const }],
      voters: ['wolf', 'guard'],
      secretMap: { wolf: 'p1' },
    } as PublicJudgmentEvent;
    const clean = sanitizePublicJudgmentEvent(dirty);
    expect(clean.eliminated[0].characterId).toBe('blaze');
    expect('voters' in clean).toBe(false);
    expect('secretMap' in clean).toBe(false);

    // Rematch on the SAME engine instance MUST emit a new matchInstanceId so Day 1 judgment is NOT blocked as duplicate
    const engine2 = new WerewolfServerEngine('rematch_room');
    const guardRematch = new JudgmentEventGuard();
    const cast = [
      { playerId: 'a', displayName: 'An', roleId: 'villager' as const, gender: 'male' as const },
      { playerId: 'b', displayName: 'Bình', roleId: 'werewolf' as const, gender: 'female' as const },
      { playerId: 'c', displayName: 'Chi', roleId: 'seer' as const, gender: 'female' as const },
      { playerId: 'd', displayName: 'Dũng', roleId: 'guard' as const, gender: 'male' as const },
    ];
    engine2.startMatch(cast);
    engine2.beginDayDiscussion();
    engine2.beginDayVote(t0);
    engine2.submitDayVote('a', 'b', undefined, t0 + 10);
    engine2.submitDayVote('c', 'b', undefined, t0 + 20);
    const r1 = engine2.resolveDayVote(t0 + 50);
    expect(r1.judgmentEvent).not.toBeNull();
    expect(guardRematch.evaluate(r1.judgmentEvent!, t0 + 80).shouldPlay).toBe(true);
    expect(guardRematch.evaluate(r1.judgmentEvent!, t0 + 120).reason).toBe('duplicate_event');

    // Start Match 2 on same room/engine -> Day 1 judgment must be accepted cleanly!
    engine2.startMatch(cast);
    engine2.beginDayDiscussion();
    engine2.beginDayVote(t0 + 20_000);
    engine2.submitDayVote('a', 'd', undefined, t0 + 20_010);
    engine2.submitDayVote('c', 'd', undefined, t0 + 20_020);
    const r2 = engine2.resolveDayVote(t0 + 20_050);
    expect(r2.judgmentEvent).not.toBeNull();
    expect(r2.judgmentEvent!.matchId).not.toBe(r1.judgmentEvent!.matchId);
    expect(guardRematch.evaluate(r2.judgmentEvent!, t0 + 20_080).shouldPlay).toBe(true);
  });
});
