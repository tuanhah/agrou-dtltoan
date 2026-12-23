import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { RoleEffectsAudio } from '@/audio/RoleEffectsAudio';
import { buildRoleSkillMenuItems, getValidTargetsForSkill } from '@/ui/RoleSkillMenu';
import { ClientAnimationDeduplicator } from '@/werewolf/RoleAbilitySync';
import {
  ALL_ROLE_EFFECT_ITEM_IDS,
  ALL_ROLE_EFFECT_SFX_IDS,
  ALL_ROLE_EFFECT_VFX_IDS,
  ALL_ROLE_SKILL_EFFECT_IDS,
  ROLE_EFFECTS_MANIFEST,
  SERVER_RESULT_ONLY_EFFECTS,
  mapAbilityIdToSkillEffectId,
} from '@/werewolf/RoleEffectsManifest';
import { WerewolfServerEngine } from '@/werewolf/WerewolfServerEngine';

const ROLE_EFFECTS_PUBLIC = path.resolve('public/assets/role-effects');

describe('Role Effects V1 Asset Pack & Manifest Integrity', () => {
  it('verifies all 9 item PNGs, 9 VFX PNGs, 15 WAV SFX files, and manifest exist and are valid', async () => {
    expect(ALL_ROLE_EFFECT_ITEM_IDS.length).toBe(9);
    expect(ALL_ROLE_EFFECT_VFX_IDS.length).toBe(9);
    expect(ALL_ROLE_EFFECT_SFX_IDS.length).toBe(15);
    expect(ALL_ROLE_SKILL_EFFECT_IDS.length).toBe(10);
    expect(fs.existsSync(path.join(ROLE_EFFECTS_PUBLIC, 'skill-effects-manifest.json'))).toBe(true);

    for (const itemId of ALL_ROLE_EFFECT_ITEM_IDS) {
      const p = path.join(ROLE_EFFECTS_PUBLIC, 'items', `${itemId}.png`);
      expect(fs.existsSync(p), `Missing item PNG: ${itemId}`).toBe(true);
      const meta = await sharp(p).metadata();
      expect(meta.hasAlpha).toBe(true);
      expect((meta.width ?? 0) > 100).toBe(true);
    }

    for (const vfxId of ALL_ROLE_EFFECT_VFX_IDS) {
      const p = path.join(ROLE_EFFECTS_PUBLIC, 'vfx', `${vfxId}.png`);
      expect(fs.existsSync(p), `Missing VFX PNG: ${vfxId}`).toBe(true);
      const meta = await sharp(p).metadata();
      expect(meta.hasAlpha).toBe(true);
      expect((meta.width ?? 0) > 100).toBe(true);
    }

    for (const sfxId of ALL_ROLE_EFFECT_SFX_IDS) {
      const p = path.join(ROLE_EFFECTS_PUBLIC, 'sfx', `${sfxId}.wav`);
      expect(fs.existsSync(p), `Missing SFX WAV: ${sfxId}`).toBe(true);
      const header = fs.readFileSync(p).subarray(0, 12).toString('ascii');
      expect(header.slice(0, 4)).toBe('RIFF');
      expect(header.slice(8, 12)).toBe('WAVE');
    }

    // Verify canonical ability -> V1 skill effect mapping covers all 10 manifest skills
    expect(mapAbilityIdToSkillEffectId('witch_heal')).toBe('witch_heal');
    expect(mapAbilityIdToSkillEffectId('witch_poison')).toBe('witch_poison');
    expect(mapAbilityIdToSkillEffectId('guard_protect')).toBe('guard_cast');
    expect(mapAbilityIdToSkillEffectId('guard_block')).toBe('guard_block');
    expect(mapAbilityIdToSkillEffectId('werewolf_attack')).toBe('wolf_attack');
    expect(mapAbilityIdToSkillEffectId('seer_inspect')).toBe('seer_inspect');
    expect(mapAbilityIdToSkillEffectId('cupid_link')).toBe('cupid_link');
    expect(mapAbilityIdToSkillEffectId('hunter_shoot')).toBe('hunter_release');
    expect(mapAbilityIdToSkillEffectId('villager_vote')).toBe('vote_commit');
    expect(mapAbilityIdToSkillEffectId('public_spirit')).toBe('public_spirit');
    expect(SERVER_RESULT_ONLY_EFFECTS.has('guard_block')).toBe(true);
    expect(SERVER_RESULT_ONLY_EFFECTS.has('public_spirit')).toBe(true);
  });
});

describe('Interactive Role Skill Menu Gating & Targeting Rules', () => {
  it('hides skill menu before role confirmation, denies Villager night skills, and excludes guard_block/public_spirit', () => {
    const engine = new WerewolfServerEngine('menu_gate_test', { strictNightTurnOrder: false });
    engine.startMatch([
      { playerId: 'villager', displayName: 'Dân Làng', roleId: 'villager' },
      { playerId: 'witch', displayName: 'Phù Thủy', roleId: 'witch' },
      { playerId: 'guard', displayName: 'Bảo Vệ', roleId: 'guard' },
      { playerId: 'wolf', displayName: 'Ma Sói', roleId: 'werewolf' },
      { playerId: 'seer', displayName: 'Tiên Tri', roleId: 'seer' },
      { playerId: 'cupid', displayName: 'Thần Tình Yêu', roleId: 'cupid' },
      { playerId: 'hunter', displayName: 'Thợ Săn', roleId: 'hunter' },
    ]);

    // ROLE_REVEAL phase: nobody gets active skill buttons yet
    expect(buildRoleSkillMenuItems(engine.getClientView('witch'))).toEqual([]);
    expect(buildRoleSkillMenuItems(engine.getClientView('villager'))).toEqual([]);

    engine.beginNight();

    // Villager MUST receive ZERO night skills
    expect(buildRoleSkillMenuItems(engine.getClientView('villager'))).toEqual([]);

    // Guard MUST see ONLY guard_cast — NEVER guard_block or public_spirit
    const guardMenu = buildRoleSkillMenuItems(engine.getClientView('guard'));
    expect(guardMenu.map((m) => m.skillId)).toEqual(['guard_cast']);

    // Witch sees heal + poison with 1/1 stock; heal opens only once the pack has a victim
    expect(
      buildRoleSkillMenuItems(engine.getClientView('witch')).map((m) => m.enabled)
    ).toEqual([false, true]);
    expect(engine.submitNightAction('wolf', 'werewolf_kill', ['villager']).ok).toBe(true);
    const witchMenu = buildRoleSkillMenuItems(engine.getClientView('witch'));
    expect(witchMenu.map((m) => m.skillId)).toEqual(['witch_heal', 'witch_poison']);
    expect(witchMenu.every((m) => m.enabled)).toBe(true);

    // Cupid requires 2 distinct targets on Night 1
    const cupidMenu = buildRoleSkillMenuItems(engine.getClientView('cupid'));
    expect(cupidMenu[0].skillId).toBe('cupid_link');
    expect(cupidMenu[0].requiredTargets).toBe(2);
    expect(cupidMenu[0].enabled).toBe(true);

    // Hunter skill is disabled passive during NIGHT (only unlocks on server HUNTER_REVENGE)
    const hunterMenu = buildRoleSkillMenuItems(engine.getClientView('hunter'));
    expect(hunterMenu[0].skillId).toBe('hunter_release');
    expect(hunterMenu[0].enabled).toBe(false);

    // DAY_VOTE: Villager gets ONLY vote_commit
    engine.beginDayVote();
    const villagerVoteMenu = buildRoleSkillMenuItems(engine.getClientView('villager'));
    expect(villagerVoteMenu.map((m) => m.skillId)).toEqual(['vote_commit']);
    expect(villagerVoteMenu[0].enabled).toBe(true);
  });
});

describe('Authoritative Multi-Client Skill Validation, Security & Outcomes', () => {
  it('validates Witch heal target, enforces 1-time stock, rejects invalid/sold-out/wrong-phase actions, and sanitizes public_spirit', () => {
    const engine = new WerewolfServerEngine('witch_flow', { strictNightTurnOrder: false });
    engine.startMatch([
      { playerId: 'witch', displayName: 'Phù Thủy', roleId: 'witch' },
      { playerId: 'wolf', displayName: 'Ma Sói', roleId: 'werewolf' },
      { playerId: 'v1', displayName: 'Minh', roleId: 'villager' },
      { playerId: 'v2', displayName: 'Lan', roleId: 'villager' },
      { playerId: 'seer', displayName: 'Tiên Tri', roleId: 'seer' },
    ]);
    engine.beginNight();

    // Wolf chooses v1
    const wolfRes = engine.submitNightAction('wolf', 'werewolf_kill', ['v1'], 'req_wolf_1');
    expect(wolfRes.ok).toBe(true);
    expect(wolfRes.event?.skillEffectId).toBe('wolf_attack');

    // Duplicate request ID MUST be rejected cleanly
    expect(engine.submitNightAction('wolf', 'werewolf_kill', ['v2'], 'req_wolf_1').duplicate).toBe(true);

    // ONLY Witch can see witchWolfVictimId — Villager and Seer MUST see null!
    expect(engine.getClientView('witch').witchWolfVictimId).toBe('v1');
    expect(engine.getClientView('v1').witchWolfVictimId).toBeNull();
    expect(engine.getClientView('seer').witchWolfVictimId).toBeNull();

    // Witch trying to heal wrong target v2 is rejected WITHOUT consuming stock!
    const badHeal = engine.submitNightAction('witch', 'witch_heal', ['v2']);
    expect(badHeal.ok).toBe(false);
    expect(engine.getClientView('witch').witchHealAvailable).toBe(true);

    // Witch heals actual wolf victim v1 -> succeeds and consumes stock
    const goodHeal = engine.submitNightAction('witch', 'witch_heal', ['v1']);
    expect(goodHeal.ok).toBe(true);
    expect(goodHeal.event?.skillEffectId).toBe('witch_heal');
    expect(engine.getClientView('witch').witchHealAvailable).toBe(false);

    // Sold-out heal rejected
    expect(engine.submitNightAction('witch', 'witch_heal', ['v1']).ok).toBe(false);

    // Witch poisons v2 -> succeeds and consumes poison stock
    const poisonRes = engine.submitNightAction('witch', 'witch_poison', ['v2']);
    expect(poisonRes.ok).toBe(true);
    expect(poisonRes.event?.skillEffectId).toBe('witch_poison');
    expect(engine.getClientView('witch').witchPoisonAvailable).toBe(false);
    expect(engine.submitNightAction('witch', 'witch_poison', ['wolf']).ok).toBe(false);

    // Resolve night -> v1 saved, v2 dies -> sanitized public_spirit emitted with ZERO leak of cause/attacker/role!
    const dawn = engine.resolveNight();
    expect(dawn.eliminatedIds).toEqual(['v2']);

    const villagerView = engine.getClientView('v1');
    // Villager NEVER received private wolf_attack, witch_heal, or witch_poison
    expect(villagerView.animationEvents.some((e) => e.skillEffectId === 'wolf_attack')).toBe(false);
    expect(villagerView.animationEvents.some((e) => e.skillEffectId === 'witch_heal')).toBe(false);
    expect(villagerView.animationEvents.some((e) => e.skillEffectId === 'witch_poison')).toBe(false);

    // Villager DOES receive public_spirit, and it MUST NOT leak cause, attacker, or hidden role
    const spiritEv = villagerView.animationEvents.find((e) => e.skillEffectId === 'public_spirit');
    expect(spiritEv).toBeDefined();
    expect(spiritEv?.actorId).toBe('v2');
    expect(spiritEv?.targetIds).toEqual(['v2']);
    expect(spiritEv?.resultTextVi).not.toContain('Phù Thủy');
    expect(spiritEv?.resultTextVi).not.toContain('độc');
    expect(spiritEv?.resultTextVi).not.toContain('Ma Sói');
    expect(villagerView.players.find((p) => p.playerId === 'v2')?.eliminationCause).toBeNull();
    expect(villagerView.players.find((p) => p.playerId === 'v2')?.visibleRoleId).toBeNull();

    // Wrong phase: night action during DAY_DISCUSSION rejected
    expect(engine.submitNightAction('seer', 'seer_inspect', ['wolf']).ok).toBe(false);
  });

  it('triggers guard_block ONLY when Guard actually protected the attacked target, and NEVER auto-protects an unprotected Guard', () => {
    const engine = new WerewolfServerEngine('guard_truth_test', { strictNightTurnOrder: false });
    engine.startMatch([
      { playerId: 'guard', displayName: 'Bảo Vệ', roleId: 'guard' },
      { playerId: 'wolf', displayName: 'Ma Sói', roleId: 'werewolf' },
      { playerId: 'v1', displayName: 'Dân 1', roleId: 'villager' },
      { playerId: 'v2', displayName: 'Dân 2', roleId: 'villager' },
      { playerId: 'v3', displayName: 'Dân 3', roleId: 'villager' },
    ]);

    // Night 1: Guard protects v1, Wolf attacks v1 -> confirmed guard_block!
    engine.beginNight();
    expect(engine.submitNightAction('guard', 'guard_protect', ['v1']).ok).toBe(true);
    expect(engine.getClientView('guard').guardActiveProtectedId).toBe('v1');
    expect(engine.getClientView('v1').guardActiveProtectedId).toBeNull();
    expect(engine.submitNightAction('wolf', 'werewolf_kill', ['v1']).ok).toBe(true);

    const n1 = engine.resolveNight();
    expect(n1.eliminatedIds).toEqual([]);
    const guardN1Blocks = engine
      .getClientView('guard')
      .animationEvents.filter((e) => e.skillEffectId === 'guard_block');
    expect(guardN1Blocks.length).toBe(1);
    expect(guardN1Blocks[0].eventKind).toBe('outcome_confirmed');
    // Villager & Wolf MUST NOT see Guard's private guard_block event
    expect(
      engine.getClientView('v1').animationEvents.some((e) => e.skillEffectId === 'guard_block')
    ).toBe(false);
    expect(
      engine.getClientView('wolf').animationEvents.some((e) => e.skillEffectId === 'guard_block')
    ).toBe(false);

    // Night 2: Guard protects v2 (NOT self!), Wolf attacks Guard -> Guard MUST die with NO guard_block!
    engine.beginNight();
    // Consecutive-night restriction hides v1 as invalid target in Guard's targeting helper
    const targetsN2 = getValidTargetsForSkill(engine.getClientView('guard'), 'guard_cast');
    expect(targetsN2.find((t) => t.playerId === 'v1')?.valid).toBe(false);
    expect(engine.submitNightAction('guard', 'guard_protect', ['v2']).ok).toBe(true);
    expect(engine.submitNightAction('wolf', 'werewolf_kill', ['guard']).ok).toBe(true);

    const n2 = engine.resolveNight();
    expect(n2.eliminatedIds).toEqual(['guard']);
    expect(engine.getClientView('guard').selfIsAlive).toBe(false);
    // Still only the 1 block from Night 1 — ZERO guard_block on Night 2!
    const guardBlocksAfterN2 = engine
      .getClientView('guard')
      .animationEvents.filter((e) => e.skillEffectId === 'guard_block');
    expect(guardBlocksAfterN2.length).toBe(1);
    // Sanitized public_spirit emitted for Guard
    expect(
      engine
        .getClientView('v2')
        .animationEvents.some((e) => e.skillEffectId === 'public_spirit' && e.actorId === 'guard')
    ).toBe(true);
  });

  it('enforces Seer private results, audio authorization & mute isolation, and reconnect deduplication', () => {
    const engine = new WerewolfServerEngine('seer_audio_test', { strictNightTurnOrder: false });
    engine.startMatch([
      { playerId: 'seer', displayName: 'Tiên Tri', roleId: 'seer' },
      { playerId: 'wolf', displayName: 'Ma Sói', roleId: 'werewolf' },
      { playerId: 'v1', displayName: 'Dân 1', roleId: 'villager' },
      { playerId: 'v2', displayName: 'Dân 2', roleId: 'villager' },
    ]);
    engine.beginNight();

    const inspectRes = engine.submitNightAction('seer', 'seer_inspect', ['wolf']);
    expect(inspectRes.ok).toBe(true);
    const seerEv = inspectRes.event!;
    expect(seerEv.skillEffectId).toBe('seer_inspect');

    // Seer sees private result; Villager & Wolf see NOTHING
    expect(engine.getClientView('seer').seerResults[0].isWerewolfFaction).toBe(true);
    expect(engine.getClientView('v1').seerResults).toEqual([]);
    expect(engine.getClientView('wolf').seerResults).toEqual([]);

    // Audio authorization gate: Seer hears seer_reveal, Villager is strictly blocked!
    const audio = new RoleEffectsAudio();
    expect(audio.playForAuthorizedEvent('seer_reveal', seerEv, 'v1')).toBe(false);
    expect(audio.getPlaybackHistory().at(-1)?.reason).toBe('unauthorized');

    expect(audio.playForAuthorizedEvent('seer_reveal', seerEv, 'seer')).toBe(true);
    expect(audio.getPlaybackHistory().at(-1)?.played).toBe(true);

    // Mute blocks even authorized audio
    audio.setMuted(true);
    expect(audio.playForAuthorizedEvent('vote_commit', seerEv, 'seer')).toBe(false);
    expect(audio.getPlaybackHistory().at(-1)?.reason).toBe('muted');

    // Reconnect deduplicator suppresses already-seen & expired events
    const dedup = new ClientAnimationDeduplicator();
    const firstBatch = dedup.filterNewEvents([seerEv], seerEv.issuedAtMs + 20);
    expect(firstBatch.length).toBe(1);
    expect(dedup.filterNewEvents([seerEv], seerEv.issuedAtMs + 80).length).toBe(0);
    expect(ROLE_EFFECTS_MANIFEST.skills.seer_inspect.durationMs).toBe(2100);
  });
});
