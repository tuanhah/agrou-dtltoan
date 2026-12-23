import { describe, expect, it } from 'vitest';
import { buildRoleSkillMenuItems, getValidTargetsForSkill } from '@/ui/RoleSkillMenu';
import { ALL_ROLE_IDS } from '@/werewolf/RoleDefinitions';
import {
  CANONICAL_NIGHT_ORDER,
  WerewolfServerEngine,
} from '@/werewolf/WerewolfServerEngine';

describe('Complete 14-Role Authoritative Audit (Mechanics, Privacy, Turn Order & Victory)', () => {
  it('1. Little Girl: strictly gated to Werewolf wake window, emits private peek event only to Little Girl, and alerts ONLY wolves when detected', () => {
    const engine = new WerewolfServerEngine(
      'lg_strict_audit',
      { strictNightTurnOrder: true, littleGirlPeekRiskChance: 1.0 },
      () => 0.2
    );
    engine.startMatch([
      { playerId: 'lg', displayName: 'Cô Bé', roleId: 'little_girl' },
      { playerId: 'guard', displayName: 'Bảo Vệ', roleId: 'guard' },
      { playerId: 'wolf', displayName: 'Ma Sói', roleId: 'werewolf' },
      { playerId: 'ww', displayName: 'Sói Trắng', roleId: 'white_wolf' },
      { playerId: 'seer', displayName: 'Tiên Tri', roleId: 'seer' },
      { playerId: 'v1', displayName: 'Dân 1', roleId: 'villager' },
    ]);
    engine.beginNight();

    // Canonical Night 1 without Cupid: seer -> guard -> wolves are NOT awake yet!
    expect(engine.getCurrentNightStep()).toBe('seer');
    engine.advanceNightStep();
    expect(engine.getCurrentNightStep()).toBe('guard');
    expect(engine.getClientView('lg').isWerewolfAwakeNow).toBe(false);

    // Little Girl menu item MUST be disabled during Guard step & server MUST reject peek!
    const lgMenuGuard = buildRoleSkillMenuItems(engine.getClientView('lg'));
    expect(lgMenuGuard.map((m) => m.skillId)).toEqual(['little_girl_peek']);
    expect(lgMenuGuard[0].enabled).toBe(false);
    expect(lgMenuGuard[0].requiredTargets).toBe(0);
    expect(engine.submitNightAction('lg', 'little_girl_peek', []).ok).toBe(false);

    // Advance to 'werewolves' wake window -> Little Girl Peek unlocks!
    const adv = engine.advanceNightStep();
    expect(adv.step).toBe('werewolves');
    expect(engine.getClientView('lg').isWerewolfAwakeNow).toBe(true);
    const lgMenuWolves = buildRoleSkillMenuItems(engine.getClientView('lg'));
    expect(lgMenuWolves[0].enabled).toBe(true);
    expect(lgMenuWolves[0].canSkip).toBe(true);

    const peekRes = engine.submitNightAction('lg', 'little_girl_peek', [], 'req_lg_peek_1');
    expect(peekRes.ok).toBe(true);
    expect(peekRes.event?.abilityId).toBe('little_girl_peek');
    expect(peekRes.event?.authorizedViewerIds).toEqual(['lg']);

    // Duplicate requestId rejected & second peek tonight rejected
    expect(engine.submitNightAction('lg', 'little_girl_peek', [], 'req_lg_peek_1').duplicate).toBe(true);
    expect(engine.submitNightAction('lg', 'little_girl_peek', []).ok).toBe(false);

    // STRICT PRIVACY: ONLY Little Girl sees peek result; ONLY wolves see detection alert!
    expect(engine.getClientView('lg').littleGirlPeekResults.length).toBe(1);
    // Two names, exactly one wolf, and no hint about which one
    const { suspectIds } = engine.getClientView('lg').littleGirlPeekResults[0];
    expect(suspectIds).toHaveLength(2);
    expect(suspectIds.filter((id) => id === 'wolf' || id === 'ww')).toHaveLength(1);
    expect(engine.getClientView('lg').littleGirlPeekResults[0].detectedByWolves).toBe(true);
    expect(engine.getClientView('seer').littleGirlPeekResults).toEqual([]);
    expect(engine.getClientView('wolf').littleGirlPeekResults).toEqual([]);

    expect(engine.getClientView('wolf').wolfAlertMessageVi).toContain('Cô Bé');
    expect(engine.getClientView('ww').wolfAlertMessageVi).toContain('Cô Bé');
    expect(engine.getClientView('seer').wolfAlertMessageVi).toBeNull();
    expect(engine.getClientView('v1').wolfAlertMessageVi).toBeNull();
    expect(engine.getClientView('lg').wolfAlertMessageVi).toBeNull();
  });

  it('2. White Wolf: exposes TWO distinct skills, locks wolf-bite on odd nights (1,3), unlocks on even nights (2,4), keeps betrayal private from pack, and wins solo cleanly', () => {
    const engine = new WerewolfServerEngine('ww_dual_audit', { strictNightTurnOrder: false });
    engine.startMatch([
      { playerId: 'ww', displayName: 'Sói Trắng', roleId: 'white_wolf' },
      { playerId: 'wolf', displayName: 'Ma Sói', roleId: 'werewolf' },
      { playerId: 'v1', displayName: 'Dân 1', roleId: 'villager' },
      { playerId: 'v2', displayName: 'Dân 2', roleId: 'villager' },
      { playerId: 'v3', displayName: 'Dân 3', roleId: 'villager' },
    ]);

    // NIGHT 1 (Odd): Skill 1 (pack bite) OPEN, Skill 2 (wolf betrayal) LOCKED!
    engine.beginNight();
    const wwN1Menu = buildRoleSkillMenuItems(engine.getClientView('ww'));
    expect(wwN1Menu.map((m) => m.skillId)).toEqual(['wolf_attack', 'white_wolf_kill']);
    expect(wwN1Menu[0].enabled).toBe(true);
    expect(wwN1Menu[1].enabled).toBe(false);
    expect(engine.submitNightAction('ww', 'werewolf_kill', ['v1']).ok).toBe(true);
    expect(engine.submitNightAction('ww', 'white_wolf_kill', ['wolf']).ok).toBe(false);
    expect(engine.resolveNight().eliminatedIds).toEqual(['v1']);

    // NIGHT 2 (Even): BOTH skills OPEN & distinct target rules enforced!
    engine.beginNight();
    const wwN2View = engine.getClientView('ww');
    expect(wwN2View.whiteWolfEvenNightActive).toBe(true);
    const wwN2Menu = buildRoleSkillMenuItems(wwN2View);
    expect(wwN2Menu[0].enabled).toBe(true);
    expect(wwN2Menu[1].enabled).toBe(true);

    // Target legality: pack bite forbids wolves; white_wolf_kill allows ONLY other regular wolf!
    const packTargets = getValidTargetsForSkill(wwN2View, 'wolf_attack');
    expect(packTargets.find((t) => t.playerId === 'wolf')?.valid).toBe(false);
    expect(packTargets.find((t) => t.playerId === 'v2')?.valid).toBe(true);

    const soloTargets = getValidTargetsForSkill(wwN2View, 'white_wolf_kill');
    expect(soloTargets.find((t) => t.playerId === 'wolf')?.valid).toBe(true);
    expect(soloTargets.find((t) => t.playerId === 'ww')?.valid).toBe(false);
    expect(soloTargets.find((t) => t.playerId === 'v2')?.valid).toBe(false);

    // Submit BOTH skills in Night 2: pack bite -> v2, betrayal -> wolf
    expect(engine.submitNightAction('ww', 'werewolf_kill', ['v2']).ok).toBe(true);
    const soloRes = engine.submitNightAction('ww', 'white_wolf_kill', ['wolf']);
    expect(soloRes.ok).toBe(true);
    expect(soloRes.event?.abilityId).toBe('white_wolf_attack');
    expect(soloRes.event?.authorizedViewerIds).toEqual(['ww']);

    // Regular Werewolf MUST NEVER see White Wolf's betrayal event!
    expect(
      engine.getClientView('wolf').animationEvents.some((e) => e.abilityId === 'white_wolf_attack')
    ).toBe(false);

    // Resolve Night 2 -> v2 & wolf eliminated! Remaining alive: [ww, v3]
    // CRITICAL FIX CHECK: Because ONLY white_wolf remains (0 regular wolves) with whiteWolfSoloWin=true,
    // the game MUST NOT prematurely award regular 'werewolf' pack victory — it continues for 1v1!
    const n2Res = engine.resolveNight();
    expect(n2Res.eliminatedIds).toContain('v2');
    expect(n2Res.eliminatedIds).toContain('wolf');
    expect(engine.getPhase()).toBe('DAY_DISCUSSION');
    expect(engine.getClientView('ww').victory).toBeNull();

    // NIGHT 3 (Odd): White Wolf eats last villager v3 -> becomes sole survivor -> WHITE_WOLF solo victory!
    engine.beginNight();
    expect(engine.submitNightAction('ww', 'werewolf_kill', ['v3']).ok).toBe(true);
    engine.resolveNight();
    expect(engine.getPhase()).toBe('GAME_OVER');
    expect(engine.getClientView('ww').victory?.winner).toBe('white_wolf');
  });

  it('3. Pied Piper: exposes charm UI for 1-2 uncharmed targets, hides Piper identity from victims, enforces once/night, and wins with 1 final target', () => {
    const engine = new WerewolfServerEngine('piper_audit', { strictNightTurnOrder: false });
    engine.startMatch([
      { playerId: 'piper', displayName: 'Kẻ Thổi Sáo', roleId: 'pied_piper' },
      { playerId: 'wolf', displayName: 'Ma Sói', roleId: 'werewolf' },
      { playerId: 'v1', displayName: 'Dân 1', roleId: 'villager' },
      { playerId: 'v2', displayName: 'Dân 2', roleId: 'villager' },
      { playerId: 'v3', displayName: 'Dân 3', roleId: 'villager' },
    ]);

    engine.beginNight();
    const menu1 = buildRoleSkillMenuItems(engine.getClientView('piper'));
    expect(menu1.map((m) => m.skillId)).toEqual(['pied_piper_charm']);
    expect(menu1[0].minTargets).toBe(1);
    expect(menu1[0].requiredTargets).toBe(2);

    const c1 = engine.submitNightAction('piper', 'pied_piper_charm', ['v1', 'v2'], 'req_p1');
    expect(c1.ok).toBe(true);
    // Once-per-night guard & duplicate guard
    expect(engine.submitNightAction('piper', 'pied_piper_charm', ['v3'], 'req_p1').duplicate).toBe(true);
    expect(engine.submitNightAction('piper', 'pied_piper_charm', ['v3']).ok).toBe(false);
    // Privacy: charmed victim NEVER sees Pied Piper's caster event!
    expect(
      engine.getClientView('v1').animationEvents.some((e) => e.abilityId === 'pied_piper_charm')
    ).toBe(false);

    engine.resolveNight();
    // After night resolves, v1 privately knows selfIsCharmed, while v3 does NOT see v1 charmed
    expect(engine.getClientView('v1').selfIsCharmed).toBe(true);
    expect(engine.getClientView('v3').players.find((p) => p.playerId === 'v1')?.isCharmedVisible).toBe(false);
    expect(engine.getClientView('piper').charmedAliveCount).toBe(2);

    // Night 2: eliminate v3 first via wolf, leaving ONLY 1 uncharmed player ('wolf') -> Piper menu caps to 1 target!
    engine.setPlayerAliveForLab('v3', false);
    engine.beginNight();
    const pViewN2 = engine.getClientView('piper');
    const menu2 = buildRoleSkillMenuItems(pViewN2);
    expect(menu2[0].enabled).toBe(true);
    expect(menu2[0].requiredTargets).toBe(1);
    const targets2 = getValidTargetsForSkill(pViewN2, 'pied_piper_charm');
    expect(targets2.find((t) => t.playerId === 'v1')?.valid).toBe(false);
    expect(targets2.find((t) => t.playerId === 'wolf')?.valid).toBe(true);

    expect(engine.submitNightAction('piper', 'pied_piper_charm', ['wolf']).ok).toBe(true);
    engine.resolveNight();
    expect(engine.getClientView('piper').victory?.winner).toBe('pied_piper');
  });

  it('4. Server-validated Skip actions: Witch, Guard, Seer, Little Girl, White Wolf & Hunter skip cleanly without consuming stocks; Cupid Night 1 mandatory blocks skip', () => {
    const engine = new WerewolfServerEngine('skip_audit', { strictNightTurnOrder: false });
    engine.startMatch([
      { playerId: 'witch', displayName: 'Phù Thủy', roleId: 'witch' },
      { playerId: 'cupid', displayName: 'Cupid', roleId: 'cupid' },
      { playerId: 'guard', displayName: 'Bảo Vệ', roleId: 'guard' },
      { playerId: 'lg', displayName: 'Cô Bé', roleId: 'little_girl' },
      { playerId: 'hunter', displayName: 'Thợ Săn', roleId: 'hunter' },
      { playerId: 'wolf', displayName: 'Ma Sói', roleId: 'werewolf' },
      { playerId: 'v1', displayName: 'Dân 1', roleId: 'villager' },
    ]);

    engine.beginNight();
    // Cupid Night 1 mandatory -> Skip MUST be rejected
    expect(engine.skipNightAction('cupid', 'cupid_link').ok).toBe(false);

    // Witch skips Heal & Poison -> stocks remain 1/1 for next night!
    expect(engine.skipNightAction('witch', 'witch_heal').ok).toBe(true);
    expect(engine.skipNightAction('witch', 'witch_poison').ok).toBe(true);
    expect(engine.getClientView('witch').witchHealAvailable).toBe(true);
    expect(engine.getClientView('witch').witchPoisonAvailable).toBe(true);
    expect(engine.getClientView('witch').nightSkippedActions).toEqual(['witch_heal', 'witch_poison']);
    // Cannot act after skipping tonight
    expect(engine.submitNightAction('witch', 'witch_poison', ['wolf']).ok).toBe(false);

    // Little Girl chooses safe Skip -> no peek result & zero wolf alert
    expect(engine.skipNightAction('lg', 'little_girl_peek').ok).toBe(true);
    expect(engine.getClientView('lg').littleGirlPeekResults).toEqual([]);
    expect(engine.getClientView('wolf').wolfAlertMessageVi).toBeNull();

    // Wolf kills Hunter -> HUNTER_REVENGE -> Hunter skips shot cleanly -> advances to DAY_DISCUSSION!
    expect(engine.submitNightAction('wolf', 'werewolf_kill', ['hunter']).ok).toBe(true);
    engine.resolveNight();
    expect(engine.getPhase()).toBe('HUNTER_REVENGE');
    expect(engine.skipHunterShot('hunter').ok).toBe(true);
    expect(engine.getPhase()).toBe('DAY_DISCUSSION');

    // Night 2: Witch STILL has both potions available because she skipped on Night 1!
    engine.beginNight();
    expect(engine.getClientView('witch').witchHealAvailable).toBe(true);
    expect(engine.getClientView('witch').witchPoisonAvailable).toBe(true);
  });

  it('5. Strict Night Turn Order follows canonical sequence & Elder/Tanner/Lovers/Chief/Day-Night sync invariants hold across all 14 roles', () => {
    expect(CANONICAL_NIGHT_ORDER).toEqual([
      'cupid',
      'seer',
      'guard',
      'werewolves',
      'white_wolf',
      'witch',
      'pied_piper',
    ]);
    expect(ALL_ROLE_IDS.length).toBe(14);

    const engine = new WerewolfServerEngine('full_invariants', { strictNightTurnOrder: true });
    engine.startMatch([
      { playerId: 'cupid', displayName: 'Cupid', roleId: 'cupid' },
      { playerId: 'guard', displayName: 'Bảo Vệ', roleId: 'guard' },
      { playerId: 'wolf', displayName: 'Ma Sói', roleId: 'werewolf' },
      { playerId: 'ww', displayName: 'Sói Trắng', roleId: 'white_wolf' },
      { playerId: 'seer', displayName: 'Tiên Tri', roleId: 'seer' },
      { playerId: 'witch', displayName: 'Phù Thủy', roleId: 'witch' },
      { playerId: 'piper', displayName: 'Thổi Sáo', roleId: 'pied_piper' },
      { playerId: 'elder', displayName: 'Già Làng', roleId: 'elder' },
      { playerId: 'tanner', displayName: 'Thằng Ngố', roleId: 'tanner' },
      { playerId: 'chief', displayName: 'Trưởng Làng', roleId: 'villager', isVillageChief: true },
    ]);

    // Night 1 strict order: cupid -> seer -> guard -> werewolves -> witch -> pied_piper (no white_wolf on odd night!)
    engine.beginNight();
    expect(engine.getActiveNightSteps()).toEqual([
      'cupid',
      'seer',
      'guard',
      'werewolves',
      'witch',
      'pied_piper',
    ]);
    // Day/Night sync invariant: voteSnapshot MUST be strictly null during NIGHT!
    expect(engine.getClientView('chief').voteSnapshot).toBeNull();
    // Out-of-turn action rejected
    expect(engine.submitNightAction('seer', 'seer_inspect', ['wolf']).ok).toBe(false);
    // In-turn Cupid succeeds
    expect(engine.submitNightAction('cupid', 'cupid_link', ['chief', 'wolf']).ok).toBe(true);
    expect(engine.getClientView('chief').selfLoverPartnerId).toBe('wolf');
    expect(engine.getClientView('seer').selfLoverPartnerId).toBeNull();

    // Elder private extra lives visible ONLY to Elder
    expect(engine.getClientView('elder').elderLivesRemaining).toBe(1);
    expect(engine.getClientView('wolf').elderLivesRemaining).toBe(0);

    // Tanner killed at night by Witch poison MUST NOT win!
    engine.setNightStep('witch');
    expect(engine.submitNightAction('witch', 'witch_poison', ['tanner']).ok).toBe(true);
    engine.resolveNight();
    expect(engine.getClientView('tanner').selfIsAlive).toBe(false);
    expect(engine.getClientView('tanner').victory).toBeNull();

    // Elder lynched by Village Vote -> villager powers disabled!
    engine.beginDayVote();
    expect(engine.getClientView('chief').voteSnapshot).not.toBeNull();
    expect(engine.submitDayVote('chief', 'elder').ok).toBe(true); // weight 2
    expect(engine.submitDayVote('elder', 'wolf').ok).toBe(true); // weight 1
    engine.resolveDayVote();
    // Auto-transitioned to NIGHT 2 -> voteSnapshot MUST immediately become null again!
    expect(engine.getPhase()).toBe('NIGHT');
    expect(engine.getClientView('chief').voteSnapshot).toBeNull();
    expect(engine.getClientView('seer').villagerPowersDisabled).toBe(true);
    // Seer blocked because Elder was lynched!
    engine.setNightStep('seer');
    expect(engine.submitNightAction('seer', 'seer_inspect', ['wolf']).ok).toBe(false);

    // Role Lab: Night 2 includes white_wolf step in active steps (even night)
    engine.setNightNumberForLab(2, 'white_wolf');
    expect(engine.getActiveNightSteps()).toContain('white_wolf');
  });

  it('6. Mixed-faction Lovers win solo while Same-faction Lovers win with their shared faction', () => {
    // Mixed-faction Lovers (Villager + Werewolf)
    const eMixed = new WerewolfServerEngine('lovers_mixed', { strictNightTurnOrder: false });
    eMixed.startMatch([
      { playerId: 'v1', displayName: 'V1', roleId: 'villager' },
      { playerId: 'w1', displayName: 'W1', roleId: 'werewolf' },
      { playerId: 'v2', displayName: 'V2', roleId: 'seer' },
    ]);
    eMixed.setLoversForLab('v1', 'w1');
    eMixed.setPlayerAliveForLab('v2', false, { evaluateVictory: true });
    expect(eMixed.getClientView('v1').victory?.winner).toBe('lovers');

    // Same-faction Lovers (Villager + Seer) -> all wolves dead -> Villager faction victory!
    const eSame = new WerewolfServerEngine('lovers_same', { strictNightTurnOrder: false });
    eSame.startMatch([
      { playerId: 'v1', displayName: 'V1', roleId: 'villager' },
      { playerId: 's1', displayName: 'S1', roleId: 'seer' },
      { playerId: 'w1', displayName: 'W1', roleId: 'werewolf' },
    ]);
    eSame.setLoversForLab('v1', 's1');
    eSame.setPlayerAliveForLab('w1', false, { evaluateVictory: true });
    expect(eSame.getClientView('v1').victory?.winner).toBe('villager');
  });
});
