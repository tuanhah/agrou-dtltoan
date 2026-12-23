import { describe, expect, it } from 'vitest';
import { ArticulatedMotion } from '@/characters/ArticulatedMotion';
import { createNeutralPose } from '@/characters/CharacterAnimator';
import { REST, length } from '@/characters/Skeleton';
import { RoleAbilityAnimationName } from '@/multiplayer/PlayerState';
import {
  ClientAnimationDeduplicator,
  ROLE_ABILITY_CATALOG,
  getAbilitiesForRole,
  projectAnimationEventsForClient,
} from '@/werewolf/RoleAbilitySync';
import { ALL_ROLE_IDS } from '@/werewolf/RoleDefinitions';
import { WerewolfServerEngine } from '@/werewolf/WerewolfServerEngine';

const ALL_ROLE_BODY_ANIMS: RoleAbilityAnimationName[] = [
  'role_villager_vote',
  'role_seer_cast',
  'role_guard_shield',
  'role_witch_heal',
  'role_witch_poison',
  'role_hunter_aim',
  'role_cupid_bow',
  'role_little_girl_peek',
  'role_elder_staff',
  'role_werewolf_transform',
  'role_white_wolf_transform',
  'role_chief_vote',
  'role_lovers_bond',
  'role_tanner_surprised',
  'role_tanner_celebrate',
  'role_pied_piper_flute',
  'role_target_healed',
  'role_target_hit',
  'role_target_blocked',
  'role_target_eliminated',
];

describe('Werewolf Role Ability Animation & 8-Stage Catalog', () => {
  it('covers all 14 roles with valid ordered 8-stage sequences', () => {
    for (const roleId of ALL_ROLE_IDS) {
      const abilities = getAbilitiesForRole(roleId);
      expect(abilities.length, `Role ${roleId} missing ability definitions`).toBeGreaterThan(0);
      for (const ab of abilities) {
        expect(ab.stages.length).toBe(8);
        expect(ab.stages[0].stage).toBe('preparation');
        expect(ab.stages[7].stage).toBe('return_to_idle');
        for (let i = 1; i < ab.stages.length; i++) {
          expect(ab.stages[i].startMs).toBeGreaterThanOrEqual(ab.stages[i - 1].startMs);
        }
      }
    }
    expect(Object.keys(ROLE_ABILITY_CATALOG).length).toBeGreaterThanOrEqual(19);
  });

  it('animates real articulated joints for every role ability while preserving exact 2-bone IK lengths', () => {
    const restUpperL = length(REST.leftArm.root, REST.leftArm.joint);
    const restLowerL = length(REST.leftArm.joint, REST.leftArm.end);
    const restUpperR = length(REST.rightArm.root, REST.rightArm.joint);
    const restLowerR = length(REST.rightArm.joint, REST.rightArm.end);
    const neutral = createNeutralPose();

    for (const anim of ALL_ROLE_BODY_ANIMS) {
      const motion = new ArticulatedMotion();
      const startPose = motion.update('idle', 0, 0, 0.016, 0, neutral);
      let maxHandDelta = 0;

      for (let i = 1; i <= 55; i++) {
        const t = i * 0.04;
        const p = motion.update(anim, t, t, 0.04, 0, neutral, { x: 0, y: 0, scale: 1, lookX: 0.8, lookY: 0 });
        const dL = Math.hypot(p.leftArm.end.x - startPose.leftArm.end.x, p.leftArm.end.y - startPose.leftArm.end.y);
        const dR = Math.hypot(p.rightArm.end.x - startPose.rightArm.end.x, p.rightArm.end.y - startPose.rightArm.end.y);
        maxHandDelta = Math.max(maxHandDelta, dL, dR);

        // Strict bone length preservation check (zero stretched/detached limbs!)
        expect(Math.abs(length(p.leftArm.root, p.leftArm.joint) - restUpperL)).toBeLessThan(0.2);
        expect(Math.abs(length(p.leftArm.joint, p.leftArm.end) - restLowerL)).toBeLessThan(0.2);
        expect(Math.abs(length(p.rightArm.root, p.rightArm.joint) - restUpperR)).toBeLessThan(0.2);
        expect(Math.abs(length(p.rightArm.joint, p.rightArm.end) - restLowerR)).toBeLessThan(0.2);
      }

      expect(maxHandDelta, `Role animation ${anim} had static arms`).toBeGreaterThan(6.0);
    }
  });
});

describe('Role Animation Multiplayer Secrecy & Reconnect Deduplication', () => {
  it('hides private nighttime ability animations from unauthorized clients while broadcasting public actions', () => {
    const engine = new WerewolfServerEngine('sync_sec', { strictNightTurnOrder: false }, () => 0.1);
    engine.startMatch([
      { playerId: 'villager', displayName: 'V1', roleId: 'villager' },
      { playerId: 'seer', displayName: 'Seer', roleId: 'seer' },
      { playerId: 'guard', displayName: 'Guard', roleId: 'guard' },
      { playerId: 'witch', displayName: 'Witch', roleId: 'witch' },
      { playerId: 'wolf', displayName: 'Wolf', roleId: 'werewolf' },
      { playerId: 'ww', displayName: 'WhiteWolf', roleId: 'white_wolf' },
      { playerId: 'cupid', displayName: 'Cupid', roleId: 'cupid' },
      { playerId: 'lg', displayName: 'LittleGirl', roleId: 'little_girl' },
      { playerId: 'piper', displayName: 'Piper', roleId: 'pied_piper' },
    ]);

    engine.beginNight();
    expect(engine.submitNightAction('seer', 'seer_inspect', ['wolf']).ok).toBe(true);
    expect(engine.submitNightAction('guard', 'guard_protect', ['villager']).ok).toBe(true);
    expect(engine.submitNightAction('wolf', 'werewolf_kill', ['villager']).ok).toBe(true);
    expect(engine.submitNightAction('witch', 'witch_heal', ['villager']).ok).toBe(true);
    expect(engine.submitNightAction('cupid', 'cupid_link', ['seer', 'guard']).ok).toBe(true);
    expect(engine.submitNightAction('lg', 'little_girl_peek', []).ok).toBe(true);
    expect(engine.submitNightAction('piper', 'pied_piper_charm', ['seer', 'guard']).ok).toBe(true);

    // Villager MUST receive ZERO private nighttime role animations!
    const villagerEvents = engine.getAuthorizedAnimationEvents('villager');
    expect(villagerEvents.length).toBe(0);

    // Seer sees own inspect, cupid_link (as lover), and pied_piper_charm (as charmed), NEVER wolf/guard/witch/lg
    const seerAbilities = engine.getAuthorizedAnimationEvents('seer').map((e) => e.abilityId);
    expect(seerAbilities).toContain('seer_inspect');
    expect(seerAbilities).toContain('cupid_link');
    expect(seerAbilities).not.toContain('werewolf_attack');
    expect(seerAbilities).not.toContain('guard_protect');
    expect(seerAbilities).not.toContain('witch_heal');
    expect(seerAbilities).not.toContain('little_girl_peek');

    // White Wolf (wolf pack teammate) sees wolf's werewolf_attack, NEVER seer/guard/witch
    const wwAbilities = engine.getAuthorizedAnimationEvents('ww').map((e) => e.abilityId);
    expect(wwAbilities).toContain('werewolf_attack');
    expect(wwAbilities).not.toContain('seer_inspect');

    // Anonymous Day Vote: voter sees own local ACK, other clients see ONLY anonymous aggregate counts (zero voter identity leak!)
    engine.resolveNight();
    engine.beginDayVote();
    engine.assignVillageChief('villager');
    expect(engine.submitDayVote('villager', 'wolf').ok).toBe(true);
    const seerEvents = projectAnimationEventsForClient('seer', engine.getAuthorizedAnimationEvents('seer'));
    expect(seerEvents.some((e) => e.abilityId === 'chief_vote')).toBe(false);
    const villagerVoteAck = projectAnimationEventsForClient('villager', engine.getAuthorizedAnimationEvents('villager'));
    expect(villagerVoteAck.some((e) => e.abilityId === 'chief_vote')).toBe(true);
    const seerView = engine.getClientView('seer');
    expect(seerView.voteSnapshot?.counts.find((c) => c.targetId === 'wolf')?.count).toBe(2);
    expect(seerView.voteSnapshot?.totalVoted).toBe(1);
  });

  it('prevents duplicated and stale animations after client reconnect', () => {
    const engine = new WerewolfServerEngine('dedup_test', { strictNightTurnOrder: false });
    engine.startMatch([
      { playerId: 'p1', displayName: 'P1', roleId: 'villager' },
      { playerId: 'p2', displayName: 'P2', roleId: 'werewolf' },
    ]);
    engine.beginDayVote();
    engine.submitDayVote('p1', 'p2');

    const dedup = new ClientAnimationDeduplicator();
    const events = engine.getAuthorizedAnimationEvents('p1');
    expect(events.length).toBe(1);

    // First sync plays the event
    const first = dedup.filterNewEvents(events, events[0].issuedAtMs + 50);
    expect(first.length).toBe(1);

    // Reconnect resync sending the same event MUST NOT replay it
    const replay = dedup.filterNewEvents(events, events[0].issuedAtMs + 200);
    expect(replay.length).toBe(0);

    // A fresh client reconnecting long after TTL expired ignores stale animation events
    const lateReconnect = new ClientAnimationDeduplicator();
    const stale = lateReconnect.filterNewEvents(events, events[0].issuedAtMs + events[0].ttlMs + 5000);
    expect(stale.length).toBe(0);
  });
});
