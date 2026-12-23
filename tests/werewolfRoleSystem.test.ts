import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { ALL_ROLE_IDS, ROLE_DEFINITIONS } from '@/werewolf/RoleDefinitions';
import { WerewolfServerEngine } from '@/werewolf/WerewolfServerEngine';

const CARDS_DIR = path.resolve('public/assets/cards');

describe('Werewolf 14-Card Assets & Metadata', () => {
  it('verifies all 14 role cards + card_back.png exist and are standardized to 512x768', async () => {
    expect(ALL_ROLE_IDS.length).toBe(14);

    for (const id of ALL_ROLE_IDS) {
      const def = ROLE_DEFINITIONS[id];
      expect(def.nameVi.length).toBeGreaterThan(2);
      expect(def.abilitiesVi.length).toBeGreaterThan(0);
      expect(def.limitationsVi.length).toBeGreaterThan(0);
      expect(def.winConditionVi.length).toBeGreaterThan(5);

      const filePath = path.join(CARDS_DIR, `${id}.png`);
      expect(fs.existsSync(filePath), `Missing card asset ${id}.png`).toBe(true);
      const meta = await sharp(filePath).metadata();
      expect(meta.width).toBe(512);
      expect(meta.height).toBe(768);
      expect(meta.hasAlpha).toBe(true);
    }

    const backPath = path.join(CARDS_DIR, 'card_back.png');
    expect(fs.existsSync(backPath)).toBe(true);
    const backMeta = await sharp(backPath).metadata();
    expect(backMeta.width).toBe(512);
    expect(backMeta.height).toBe(768);
  });
});

describe('Authoritative Server Security & Role Projection', () => {
  it('never leaks hidden roles to unauthorized clients and rejects unauthorized actions', () => {
    const engine = new WerewolfServerEngine('sec_test', { strictNightTurnOrder: false }, () => 0.1);
    engine.startMatch([
      { playerId: 'p1', displayName: 'Villager', roleId: 'villager' },
      { playerId: 'p2', displayName: 'Seer', roleId: 'seer' },
      { playerId: 'p3', displayName: 'Wolf', roleId: 'werewolf' },
      { playerId: 'p4', displayName: 'WhiteWolf', roleId: 'white_wolf' },
      { playerId: 'p5', displayName: 'Guard', roleId: 'guard' },
    ]);
    engine.beginNight();

    // Villager view: can only see self; all other alive roles MUST be null
    const p1View = engine.getClientView('p1');
    expect(p1View.selfRole).toBe('villager');
    expect(p1View.players.find((p) => p.playerId === 'p2')?.visibleRoleId).toBeNull();
    expect(p1View.players.find((p) => p.playerId === 'p3')?.visibleRoleId).toBeNull();
    expect(p1View.players.find((p) => p.playerId === 'p4')?.visibleRoleId).toBeNull();

    // Wolf view: sees own role & wolf teammate, but NOT Seer or Guard
    const p3View = engine.getClientView('p3');
    expect(p3View.players.find((p) => p.playerId === 'p4')?.visibleRoleId).toBe('white_wolf');
    expect(p3View.players.find((p) => p.playerId === 'p2')?.visibleRoleId).toBeNull();

    // Unauthorized role action attempts MUST be rejected server-side
    expect(engine.submitNightAction('p1', 'seer_inspect', ['p3']).ok).toBe(false);
    expect(engine.submitNightAction('p1', 'werewolf_kill', ['p2']).ok).toBe(false);
    expect(engine.submitNightAction('p2', 'guard_protect', ['p1']).ok).toBe(false);
    // White Wolf cannot kill a wolf on odd Night 1
    expect(engine.submitNightAction('p4', 'white_wolf_kill', ['p3']).ok).toBe(false);
  });
});

describe('All 14 Role Mechanics & Rules', () => {
  it('enforces Guard protection + consecutive restriction, Seer inspect, Witch heal/poison, and Elder survival', () => {
    const engine = new WerewolfServerEngine('rules_1', { strictNightTurnOrder: false }, () => 0.5);
    engine.startMatch([
      { playerId: 'wolf', displayName: 'Wolf', roleId: 'werewolf' },
      { playerId: 'guard', displayName: 'Guard', roleId: 'guard' },
      { playerId: 'seer', displayName: 'Seer', roleId: 'seer' },
      { playerId: 'witch', displayName: 'Witch', roleId: 'witch' },
      { playerId: 'elder', displayName: 'Elder', roleId: 'elder' },
      { playerId: 'v1', displayName: 'V1', roleId: 'villager' },
    ]);

    // Night 1: Wolf attacks v1, Guard protects v1, Seer inspects wolf
    engine.beginNight();
    expect(engine.submitNightAction('wolf', 'werewolf_kill', ['v1']).ok).toBe(true);
    expect(engine.submitNightAction('guard', 'guard_protect', ['v1']).ok).toBe(true);
    expect(engine.submitNightAction('seer', 'seer_inspect', ['wolf']).ok).toBe(true);
    const n1 = engine.resolveNight();
    expect(n1.eliminatedIds).toEqual([]);
    expect(engine.getClientView('seer').seerResults[0].isWerewolfFaction).toBe(true);

    // Night 2: Guard CANNOT protect v1 two nights in a row; Wolf bites Elder -> Elder survives 1st bite!
    engine.beginNight();
    expect(engine.submitNightAction('guard', 'guard_protect', ['v1']).ok).toBe(false);
    expect(engine.submitNightAction('wolf', 'werewolf_kill', ['elder']).ok).toBe(true);
    expect(engine.submitNightAction('witch', 'witch_poison', ['v1']).ok).toBe(true);
    // Witch cannot use poison twice
    expect(engine.submitNightAction('witch', 'witch_poison', ['wolf']).ok).toBe(false);
    const n2 = engine.resolveNight();
    expect(n2.eliminatedIds).toEqual(['v1']);
    expect(engine.getClientView('elder').selfIsAlive).toBe(true);
  });

  it('handles Cupid Lovers heartbreak, Hunter revenge shot, Tanner vote win, and Village Chief double vote', () => {
    // 1. Tanner + Village Chief tie-breaker / double vote
    const e1 = new WerewolfServerEngine('tanner_chief', { strictNightTurnOrder: false });
    e1.startMatch([
      { playerId: 'chief', displayName: 'Chief', roleId: 'villager', isVillageChief: true },
      { playerId: 'tanner', displayName: 'Tanner', roleId: 'tanner' },
      { playerId: 'wolf', displayName: 'Wolf', roleId: 'werewolf' },
      { playerId: 'v2', displayName: 'V2', roleId: 'villager' },
    ]);
    e1.beginDayVote();
    // Chief votes Tanner (weight 2) vs Wolf votes Chief (weight 1) -> Tanner executed & wins!
    expect(e1.submitDayVote('chief', 'tanner').ok).toBe(true);
    expect(e1.submitDayVote('wolf', 'chief').ok).toBe(true);
    e1.resolveDayVote();
    expect(e1.getClientView('tanner').victory?.winner).toBe('tanner');

    // 2. Cupid Lovers heartbreak + Hunter revenge
    const e2 = new WerewolfServerEngine('lovers_hunter', { strictNightTurnOrder: false });
    e2.startMatch([
      { playerId: 'cupid', displayName: 'Cupid', roleId: 'cupid' },
      { playerId: 'hunter', displayName: 'Hunter', roleId: 'hunter' },
      { playerId: 'v1', displayName: 'V1', roleId: 'villager' },
      { playerId: 'wolf', displayName: 'Wolf', roleId: 'werewolf' },
      { playerId: 'v2', displayName: 'V2', roleId: 'villager' },
    ]);
    e2.beginNight();
    expect(e2.submitNightAction('cupid', 'cupid_link', ['hunter', 'v1']).ok).toBe(true);
    expect(e2.submitNightAction('wolf', 'werewolf_kill', ['hunter']).ok).toBe(true);
    const nightRes = e2.resolveNight();
    // Hunter died -> v1 lover dies of heartbreak -> Hunter revenge phase triggers!
    expect(nightRes.eliminatedIds).toContain('hunter');
    expect(nightRes.eliminatedIds).toContain('v1');
    expect(e2.getPhase()).toBe('HUNTER_REVENGE');
    expect(e2.submitHunterShot('hunter', 'wolf').ok).toBe(true);
    // Wolf shot -> Villagers win!
    expect(e2.getClientView('cupid').victory?.winner).toBe('villager');
  });

  it('handles Little Girl peek, White Wolf even-night kill, and Pied Piper charm victory', () => {
    const engine = new WerewolfServerEngine('special_roles', { strictNightTurnOrder: false, littleGirlPeekRiskChance: 1.0 }, () => 0.1);
    engine.startMatch([
      { playerId: 'lg', displayName: 'LittleGirl', roleId: 'little_girl' },
      { playerId: 'piper', displayName: 'Piper', roleId: 'pied_piper' },
      { playerId: 'wolf', displayName: 'Wolf', roleId: 'werewolf' },
      { playerId: 'ww', displayName: 'WhiteWolf', roleId: 'white_wolf' },
      { playerId: 'v1', displayName: 'V1', roleId: 'villager' },
    ]);

    // Night 1: Little Girl peeks & is detected; Piper charms lg + v1
    engine.beginNight();
    expect(engine.submitNightAction('lg', 'little_girl_peek', []).ok).toBe(true);
    expect(engine.submitNightAction('piper', 'pied_piper_charm', ['lg', 'v1']).ok).toBe(true);
    expect(engine.getClientView('lg').littleGirlPeekResults[0].detectedByWolves).toBe(true);
    expect(engine.getClientView('wolf').wolfAlertMessageVi).toContain('LittleGirl');
    engine.resolveNight();

    // Night 2 (even): White Wolf kills regular Wolf; Piper charms ww -> all alive charmed -> Piper wins!
    engine.beginNight();
    expect(engine.submitNightAction('ww', 'white_wolf_kill', ['wolf']).ok).toBe(true);
    expect(engine.submitNightAction('piper', 'pied_piper_charm', ['ww']).ok).toBe(true);
    engine.resolveNight();
    expect(engine.getClientView('piper').victory?.winner).toBe('pied_piper');
  });
});
