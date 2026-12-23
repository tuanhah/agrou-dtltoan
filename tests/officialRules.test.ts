import { describe, expect, it } from 'vitest';
import { buildRoleSkillMenuItems, getValidTargetsForSkill } from '@/ui/RoleSkillMenu';
import type { RoleId } from '@/werewolf/RoleDefinitions';
import type { WerewolfRulesConfig } from '@/werewolf/WerewolfRules';
import { WerewolfServerEngine } from '@/werewolf/WerewolfServerEngine';

/** Rules from docs/LUAT_CHOI_MA_SOI.md. Player ids are the keys of `cast`. */
function start(
  cast: Record<string, RoleId>,
  opts: { chief?: string; rules?: Partial<WerewolfRulesConfig>; rng?: () => number } = {}
) {
  const engine = new WerewolfServerEngine(
    'official',
    { strictNightTurnOrder: false, ...opts.rules },
    opts.rng
  );
  engine.startMatch(
    Object.entries(cast).map(([playerId, roleId]) => ({
      playerId,
      displayName: playerId.toUpperCase(),
      roleId,
      isVillageChief: playerId === opts.chief,
    }))
  );
  engine.beginNight();
  return engine;
}

const act = (e: WerewolfServerEngine, id: string, action: Parameters<WerewolfServerEngine['submitNightAction']>[1], ...targets: string[]) =>
  e.submitNightAction(id, action, targets).ok;
const winner = (e: WerewolfServerEngine) => e.getClientView('any').victory?.winner ?? null;
const isAlive = (e: WerewolfServerEngine, id: string) => e.getClientView(id).selfIsAlive;
function hang(e: WerewolfServerEngine, target: string, voters: string[]) {
  e.beginDayVote();
  for (const v of voters) expect(e.submitDayVote(v, target).ok).toBe(true);
  return e.resolveDayVote();
}

describe('Little Girl', () => {
  const cast = { lg: 'little_girl', w: 'werewolf', g: 'guard', witch: 'witch', v1: 'villager', v2: 'villager' } as const;

  it('sees two names with exactly one wolf, in both orders, without the server naming the wolf', () => {
    const wolfPositions = new Set<number>();
    for (let i = 0; i < 60; i++) {
      const e = start(cast, { rules: { littleGirlPeekRiskChance: 0 } });
      const res = e.submitNightAction('lg', 'little_girl_peek', []);
      const peek = e.getClientView('lg').littleGirlPeekResults[0];
      expect(peek.suspectIds).toHaveLength(2);
      expect(peek.suspectIds).not.toContain('lg');
      expect(peek.suspectIds.filter((id) => id === 'w')).toHaveLength(1);
      expect(Object.keys(peek).sort()).toEqual(['detectedByWolves', 'night', 'suspectIds']);
      expect(res.event?.targetIds).toEqual(peek.suspectIds);
      wolfPositions.add(peek.suspectIds.indexOf('w'));
    }
    expect(wolfPositions.size).toBe(2);
  });

  it('caught: dies instead of the victim, and neither Guard nor Witch can save her', () => {
    const e = start(cast, { rules: { littleGirlPeekRiskChance: 1 } });
    expect(act(e, 'g', 'guard_protect', 'lg')).toBe(true);
    expect(act(e, 'w', 'werewolf_kill', 'v1')).toBe(true);
    expect(act(e, 'lg', 'little_girl_peek')).toBe(true);
    expect(e.getClientView('witch').witchWolfVictimId).toBeNull();
    expect(act(e, 'witch', 'witch_heal', 'lg')).toBe(false);
    expect(e.getClientView('witch').witchHealAvailable).toBe(true);
    expect(e.resolveNight().eliminatedIds).toEqual(['lg']);
    expect(isAlive(e, 'v1')).toBe(true);
  });
});

describe('Default deck', () => {
  it.each([
    [6, 1, 0], [7, 2, 0], [8, 2, 0], [9, 2, 0], [10, 2, 0], [11, 2, 0], [12, 2, 1],
  ])('%i players: %i werewolves + %i white wolf, no solo neutral', (n, wolves, white) => {
    const e = new WerewolfServerEngine('deck');
    e.startMatch(Array.from({ length: n }, (_, i) => ({ playerId: `p${i}`, displayName: `P${i}` })));
    const roles = Array.from({ length: n }, (_, i) => e.getClientView(`p${i}`).selfRole);
    const count = (r: RoleId) => roles.filter((x) => x === r).length;
    expect(count('werewolf')).toBe(wolves);
    expect(count('white_wolf')).toBe(white);
    expect(count('seer')).toBe(1);
    expect(count('tanner') + count('pied_piper') + count('little_girl')).toBe(0);
  });
});

describe('Victory', () => {
  it('plain pack still wins at parity', () => {
    const e = start({ w1: 'werewolf', w2: 'werewolf', v1: 'villager', v2: 'villager', v3: 'villager' });
    act(e, 'w1', 'werewolf_kill', 'v1');
    e.resolveNight();
    expect(winner(e)).toBe('werewolf');
  });

  it('parity is suspended while the White Wolf lives, but the pack wins once everyone else is dead', () => {
    const e = start({ w: 'werewolf', ww: 'white_wolf', v1: 'villager', v2: 'villager' });
    act(e, 'w', 'werewolf_kill', 'v1');
    e.resolveNight();
    expect(winner(e)).toBeNull();
    e.beginNight();
    act(e, 'w', 'werewolf_kill', 'v2');
    e.resolveNight();
    expect(winner(e)).toBe('werewolf');
  });

  it('parity is suspended for a mixed couple, who can then win as the last two', () => {
    const e = start({ c: 'cupid', w1: 'werewolf', w2: 'werewolf', v1: 'villager', v2: 'villager' });
    act(e, 'c', 'cupid_link', 'w1', 'v1');
    act(e, 'w1', 'werewolf_kill', 'v2');
    e.resolveNight();
    expect(winner(e)).toBeNull();
    hang(e, 'w2', ['c', 'v1', 'w1']);
    expect(winner(e)).toBeNull();
    act(e, 'w1', 'werewolf_kill', 'c');
    e.resolveNight();
    expect(winner(e)).toBe('lovers');
  });

  it('nobody wins when everyone is dead', () => {
    const e = start({ h: 'hunter', w: 'werewolf', v: 'villager' });
    e.setLoversForLab('h', 'v');
    act(e, 'w', 'werewolf_kill', 'v');
    e.resolveNight();
    expect(e.getPhase()).toBe('HUNTER_REVENGE');
    expect(e.submitHunterShot('h', 'w').ok).toBe(true);
    expect(winner(e)).toBe('none');
  });
});

describe('Pack vote', () => {
  it('a tied pack bites nobody; a majority bites', () => {
    const cast = { w1: 'werewolf', w2: 'werewolf', w3: 'werewolf', a: 'villager', b: 'villager', c: 'villager', d: 'villager', f: 'villager' } as const;
    const tied = start(cast);
    act(tied, 'w1', 'werewolf_kill', 'a');
    act(tied, 'w2', 'werewolf_kill', 'b');
    expect(tied.getClientView('w1').wolfPackTargetId).toBeNull();
    expect(tied.resolveNight().eliminatedIds).toEqual([]);

    const majority = start(cast);
    act(majority, 'w1', 'werewolf_kill', 'a');
    act(majority, 'w2', 'werewolf_kill', 'b');
    act(majority, 'w3', 'werewolf_kill', 'b');
    expect(majority.resolveNight().eliminatedIds).toEqual(['b']);
  });
});

describe('Elder', () => {
  const cast = { e: 'elder', w: 'werewolf', s: 'seer', witch: 'witch', h: 'hunter', v1: 'villager', v2: 'villager' } as const;
  const lost = (e: WerewolfServerEngine) => e.getClientView('s').villagerPowersDisabled;

  it('survives the first bite silently, dies to the second without a penalty', () => {
    const e = start(cast);
    act(e, 'w', 'werewolf_kill', 'e');
    expect(e.resolveNight().eliminatedIds).toEqual([]);
    expect(e.getClientView('v1').publicLog.join(' ')).not.toContain('sói tru');
    e.beginNight();
    act(e, 'w', 'werewolf_kill', 'e');
    expect(e.resolveNight().eliminatedIds).toEqual(['e']);
    expect(lost(e)).toBe(false);
  });

  it('costs the village its powers when killed by vote, poison or the Hunter', () => {
    const vote = start(cast);
    vote.resolveNight();
    hang(vote, 'e', ['w', 'v1', 'v2']);
    expect(lost(vote)).toBe(true);
    expect(act(vote, 's', 'seer_inspect', 'w')).toBe(false);

    const poison = start(cast);
    act(poison, 'witch', 'witch_poison', 'e');
    poison.resolveNight();
    expect(lost(poison)).toBe(true);
    expect(poison.getClientView('v1').publicLog.join(' ')).toContain('Phe Dân Làng mất');

    const shot = start(cast);
    act(shot, 'w', 'werewolf_kill', 'h');
    shot.resolveNight();
    shot.submitHunterShot('h', 'e');
    expect(lost(shot)).toBe(true);
  });
});

describe('Village Chief succession', () => {
  const cast = { chief: 'villager', w: 'werewolf', v1: 'villager', v2: 'villager', v3: 'villager' } as const;

  it('night death: the dead chief names a living successor, then day begins', () => {
    const e = start(cast, { chief: 'chief' });
    act(e, 'w', 'werewolf_kill', 'chief');
    e.resolveNight();
    expect(e.getPhase()).toBe('CHIEF_SUCCESSION');
    const view = e.getClientView('chief');
    expect(buildRoleSkillMenuItems(view).map((i) => [i.skillId, i.enabled])).toEqual([['chief_appoint', true]]);
    expect(getValidTargetsForSkill(view, 'chief_appoint').map((c) => c.playerId)).toEqual(['w', 'v1', 'v2', 'v3']);
    expect(buildRoleSkillMenuItems(e.getClientView('v1'))).toEqual([]);
    expect(e.appointChiefSuccessor('v1', 'v1').ok).toBe(false);
    expect(e.appointChiefSuccessor('chief', 'chief').ok).toBe(false);
    expect(e.appointChiefSuccessor('chief', 'v2').ok).toBe(true);
    expect(e.getPhase()).toBe('DAY_DISCUSSION');
    expect(e.getClientView('v2').selfIsVillageChief).toBe(true);
    expect(e.getClientView('chief').selfIsVillageChief).toBe(false);
    hang(e, 'w', ['v2']);
    expect(winner(e)).toBe('villager');
  });

  it('vote death continues into night; declining leaves the title vacant', () => {
    const e = start(cast, { chief: 'chief' });
    e.resolveNight();
    hang(e, 'chief', ['v1', 'v2', 'v3']);
    expect(e.getPhase()).toBe('CHIEF_SUCCESSION');
    expect(e.skipChiefSuccession('chief').ok).toBe(true);
    expect(e.getPhase()).toBe('NIGHT');
    expect(e.getClientView('v1').players.some((p) => p.isVillageChief)).toBe(false);
  });

  it('a Hunter who is chief shoots first, then names a successor', () => {
    const e = start({ h: 'hunter', w: 'werewolf', v1: 'villager', v2: 'villager', v3: 'villager' }, { chief: 'h' });
    act(e, 'w', 'werewolf_kill', 'h');
    e.resolveNight();
    expect(e.getPhase()).toBe('HUNTER_REVENGE');
    e.submitHunterShot('h', 'v1');
    expect(e.getPhase()).toBe('CHIEF_SUCCESSION');
    e.appointChiefSuccessor('h', 'v2');
    expect(e.getPhase()).toBe('DAY_DISCUSSION');
  });

  it('is skipped when the death ends the match', () => {
    const e = start({ chief: 'villager', w: 'werewolf', v1: 'villager' }, { chief: 'chief' });
    act(e, 'w', 'werewolf_kill', 'chief');
    e.resolveNight();
    expect(winner(e)).toBe('werewolf');
    expect(e.getPhase()).toBe('GAME_OVER');
  });
});

describe('Hunter, Witch and Lovers', () => {
  it('a poisoned Hunter cannot shoot, a grieving one can', () => {
    const cast = { h: 'hunter', witch: 'witch', w: 'werewolf', v1: 'villager', v2: 'villager' } as const;
    const poisoned = start(cast);
    act(poisoned, 'witch', 'witch_poison', 'h');
    poisoned.resolveNight();
    expect(poisoned.getPhase()).toBe('DAY_DISCUSSION');

    const grieving = start(cast);
    grieving.setLoversForLab('h', 'v1');
    act(grieving, 'w', 'werewolf_kill', 'v1');
    grieving.resolveNight();
    expect(grieving.getPhase()).toBe('HUNTER_REVENGE');
  });

  it('heal needs a real wolf victim and never burns the potion otherwise', () => {
    const e = start({ witch: 'witch', w: 'werewolf', v1: 'villager', v2: 'villager' });
    expect(e.submitNightAction('witch', 'witch_heal', []).ok).toBe(false);
    expect(act(e, 'witch', 'witch_heal', 'witch')).toBe(false);
    expect(e.getClientView('witch').witchHealAvailable).toBe(true);
    act(e, 'w', 'werewolf_kill', 'witch');
    expect(act(e, 'witch', 'witch_heal', 'witch')).toBe(true);
    expect(e.resolveNight().eliminatedIds).toEqual([]);
  });

  it('lovers cannot vote for each other', () => {
    const e = start({ a: 'villager', b: 'seer', w: 'werewolf', v: 'villager' });
    e.setLoversForLab('a', 'b');
    e.resolveNight();
    e.beginDayVote();
    expect(e.submitDayVote('a', 'b').ok).toBe(false);
    expect(e.submitDayVote('v', 'b').ok).toBe(true);
    const targets = getValidTargetsForSkill(e.getClientView('a'), 'vote_commit');
    expect(targets.find((t) => t.playerId === 'b')?.valid).toBe(false);
  });
});

describe('Night order', () => {
  it('is strict by default, so the Witch always acts after the wolves', () => {
    const e = new WerewolfServerEngine('strict');
    e.startMatch(
      (['seer', 'guard', 'werewolf', 'witch', 'villager', 'villager'] as RoleId[]).map((roleId, i) => ({
        playerId: `${roleId}${i}`, displayName: roleId, roleId,
      }))
    );
    e.beginNight();
    const order = [e.getCurrentNightStep()];
    expect(act(e, 'witch3', 'witch_poison', 'villager4')).toBe(false);
    for (let r = e.advanceNightStep(); !r.readyToResolve; r = e.advanceNightStep()) order.push(r.step);
    expect(order).toEqual(['seer', 'guard', 'werewolves', 'witch']);
  });
});

describe('Night order after a used-up role', () => {
  it('still wakes the Pied Piper when the Witch spends her last potion', () => {
    const e = start(
      { witch: 'witch', piper: 'pied_piper', w: 'werewolf', a: 'villager', b: 'villager', c: 'villager' },
      { rules: { strictNightTurnOrder: true } }
    );
    expect(e.getCurrentNightStep()).toBe('werewolves');
    act(e, 'w', 'werewolf_kill', 'a');
    e.advanceNightStep();
    expect(act(e, 'witch', 'witch_heal', 'a')).toBe(true);
    expect(act(e, 'witch', 'witch_poison', 'b')).toBe(true);
    expect(e.advanceNightStep()).toEqual({ step: 'pied_piper', readyToResolve: false });
  });
});
