import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { ALL_ROLE_IDS, RoleId } from '@/werewolf/RoleDefinitions';
import { WerewolfServerEngine } from '@/werewolf/WerewolfServerEngine';
import { buildRoleSkillMenuItems, getValidTargetsForSkill } from '@/ui/RoleSkillMenu';
import {
  SkillHudLocalState,
  buildPrivateJournal,
  currentSkill,
  deriveSkillHudStatus,
  hudIconUrl,
  lockedReason,
  renderSkillHudV2,
  skillIconUrl,
} from '@/ui/SkillHudV2';

const LOCAL: SkillHudLocalState = {
  activeSkillId: null,
  selectedTargetIds: [],
  pending: false,
  holding: false,
  journalOpen: true,
  journalSeen: 0,
  notice: null,
};

/** 12-player match where `me` holds `role`; the rest keep a stable cast. */
function match(role: RoleId) {
  const base: Array<[string, RoleId, 'male' | 'female']> = [
    ['wolf', 'werewolf', 'male'],
    ['ww', 'white_wolf', 'male'],
    ['seer', 'seer', 'female'],
    ['guard', 'guard', 'female'],
    ['witch', 'witch', 'male'],
    ['hunter', 'hunter', 'female'],
    ['cupid', 'cupid', 'male'],
    ['lg', 'little_girl', 'female'],
    ['piper', 'pied_piper', 'male'],
    ['elder', 'elder', 'male'],
    ['v1', 'villager', 'female'],
  ];
  const cast = base.map(([playerId, r, gender]) => ({
    playerId,
    displayName: playerId.toUpperCase(),
    roleId: r === role ? ('villager' as RoleId) : r,
    gender,
  }));
  const engine = new WerewolfServerEngine('hud_' + role, { strictNightTurnOrder: false });
  engine.startMatch([{ playerId: 'me', displayName: 'Bạn', roleId: role, gender: 'female' }, ...cast]);
  for (const p of ['me', ...cast.map((c) => c.playerId)]) engine.confirmRoleReveal(p);
  engine.beginNight();
  return engine;
}

const render = (engine: WerewolfServerEngine, viewer = 'me', local: Partial<SkillHudLocalState> = {}) => {
  const view = engine.getClientView(viewer);
  const items = buildRoleSkillMenuItems(view);
  const cur = currentSkill(items, local.activeSkillId ?? null);
  const candidates = cur ? getValidTargetsForSkill(view, cur.skillId) : [];
  return { view, items, html: renderSkillHudV2(view, items, candidates, { ...LOCAL, ...local }) };
};

describe('Skill HUD V2 — all 14 roles', () => {
  it('renders the server-driven state for each role at night', () => {
    const expectedActive: Partial<Record<RoleId, string[]>> = {
      seer: ['seer_inspect'],
      guard: ['guard_cast'],
      witch: ['witch_heal', 'witch_poison'],
      cupid: ['cupid_link'],
      little_girl: ['little_girl_peek'],
      werewolf: ['wolf_attack'],
      white_wolf: ['wolf_attack', 'white_wolf_kill'],
      pied_piper: ['pied_piper_charm'],
    };
    for (const role of ALL_ROLE_IDS) {
      const engine = match(role);
      const { view, items, html } = render(engine);
      const ids = items.map((i) => i.skillId);
      const exp = expectedActive[role];
      if (exp) {
        expect(ids, role).toEqual(exp);
        for (const it of items) expect(html).toContain(skillIconUrl(it));
      } else {
        // Villager / Elder / Hunter / Tanner / Lovers / Chief: no fake night skill.
        expect(items.filter((i) => i.enabled), role).toHaveLength(0);
        expect(html, role).not.toContain('data-shv2-primary');
        expect(html, role).toContain('shv2-status');
        expect(lockedReason(view, items).hint.length, role).toBeGreaterThan(5);
      }
    }
  });

  it('witch: two stock tiles stay visible after use and show 0/1', () => {
    const engine = match('witch');
    engine.submitNightAction('wolf', 'werewolf_kill', ['v1']);
    let r = render(engine);
    expect(r.html).toContain('1/1 bình');
    expect(r.html).toContain('Chạm vào V1 để cứu');
    expect(r.html).toContain('Sói đang nhắm: V1');
    // Heal only accepts the server-provided victim.
    const healTargets = getValidTargetsForSkill(r.view, 'witch_heal');
    expect(healTargets.filter((c) => c.valid).map((c) => c.playerId)).toEqual(['v1']);
    expect(engine.submitNightAction('me', 'witch_heal', ['v1']).ok).toBe(true);
    r = render(engine);
    expect(r.items.map((i) => i.skillId)).toEqual(['witch_heal', 'witch_poison']);
    expect(r.html).toContain('0/1 · Đã dùng');
    expect(currentSkill(r.items, null)?.skillId).toBe('witch_poison');
    expect(r.html).toContain('Chạm vào người bạn muốn đầu độc');
  });

  it('confirm stays disabled until the required number of distinct targets is chosen', () => {
    const engine = match('cupid');
    let r = render(engine, 'me', { activeSkillId: 'cupid_link', selectedTargetIds: ['v1'] });
    expect(r.html).toContain('Mục tiêu 1/2');
    expect(r.html).toMatch(/data-shv2-primary="target"\s+disabled/);
    r = render(engine, 'me', { activeSkillId: 'cupid_link', selectedTargetIds: ['v1', 'seer'] });
    expect(r.html).not.toContain('Mục tiêu');
    expect(r.html).toMatch(/data-shv2-primary[^>]*>Ghép đôi [^<]+ và [^<]+</);
    expect(r.html).not.toMatch(/data-shv2-primary="target"\s+disabled/);
  });

  it('asks for a touch on the map, then one button names the person', () => {
    const engine = match('seer');
    let r = render(engine);
    expect(r.html).toContain('Chạm vào người bạn muốn soi');
    expect(r.html).toMatch(/data-shv2-primary="target"\s+disabled hidden/);
    r = render(engine, 'me', { activeSkillId: 'seer_inspect', selectedTargetIds: ['v1'] });
    expect(r.html).toContain('>Soi V1</button>');
    expect(r.html).toContain('data-shv2-clear');
    expect(r.html).not.toContain('shv2-ask');
  });

  it('little girl uses a hold action only while the wolf window is open', () => {
    const engine = match('little_girl');
    let r = render(engine);
    expect(r.html).toContain('data-shv2-primary="hold"');
    expect(r.html).toContain('Giữ để nhìn trộm');
    expect(r.html).not.toContain('shv2-ask');
    engine.resolveNight();
    r = render(engine);
    expect(r.html).not.toContain('data-shv2-primary');
    expect(r.html).toContain('Đã sang bình minh');
  });

  it('white wolf private kill opens only on even nights and is hidden from the pack', () => {
    const engine = match('white_wolf');
    let r = render(engine);
    expect(r.items.find((i) => i.skillId === 'white_wolf_kill')?.enabled).toBe(false);
    engine.resolveNight();
    engine.beginDayVote();
    engine.resolveDayVote();
    if (engine.getPhase() !== 'NIGHT') engine.beginNight();
    r = render(engine);
    expect(r.view.nightNumber).toBe(2);
    expect(r.items.find((i) => i.skillId === 'white_wolf_kill')?.enabled).toBe(true);
    const packHtml = render(engine, 'wolf').html;
    expect(packHtml).not.toContain('Sói Trắng');
    expect(packHtml).not.toContain('white_wolf_kill');
  });

  it('hunter only gets the final-shot action in the server-granted window', () => {
    const engine = match('hunter');
    expect(render(engine).items.filter((i) => i.enabled)).toHaveLength(0);
    engine.submitNightAction('wolf', 'werewolf_kill', ['me']);
    engine.resolveNight();
    const r = render(engine);
    expect(r.view.selfIsAlive).toBe(false);
    expect(r.items.map((i) => i.skillId)).toEqual(['hunter_release']);
    expect(deriveSkillHudStatus(r.view, r.items, LOCAL)).toBe('ready');
    // Everybody else sees no action.
    expect(render(engine, 'v1').html).not.toContain('data-shv2-primary');
  });

  it('eliminated players are observers with no skill action', () => {
    const engine = match('seer');
    engine.submitNightAction('wolf', 'werewolf_kill', ['me']);
    engine.resolveNight();
    engine.beginNight();
    const r = render(engine);
    expect(deriveSkillHudStatus(r.view, r.items, LOCAL)).toBe('observer');
    expect(r.html).toContain('Bạn đã bị loại');
    expect(r.html).not.toContain('data-shv2-primary');
  });

  it('pending and done states', () => {
    const engine = match('seer');
    let r = render(engine);
    expect(deriveSkillHudStatus(r.view, r.items, { pending: true, holding: false })).toBe('pending');
    expect(renderSkillHudV2(r.view, r.items, [], { ...LOCAL, pending: true })).toContain('Đang xác nhận…');
    engine.submitNightAction('me', 'seer_inspect', ['wolf']);
    r = render(engine);
    expect(deriveSkillHudStatus(r.view, r.items, LOCAL)).toBe('done');
    expect(r.html).toContain('Đã hoàn tất lượt');
  });
});

describe('Skill HUD V2 — privacy', () => {
  it('private journal is owner-only and never says "An toàn" for a peek', () => {
    const seer = match('seer');
    seer.submitNightAction('me', 'seer_inspect', ['wolf']);
    expect(buildPrivateJournal(seer.getClientView('me')).join(' ')).toContain('PHE MA SÓI');
    expect(buildPrivateJournal(seer.getClientView('v1'))).toEqual([]);
    expect(render(seer, 'v1').html).not.toContain('PHE MA SÓI');

    const lg = match('little_girl');
    lg.submitNightAction('me', 'little_girl_peek', []);
    const j = buildPrivateJournal(lg.getClientView('me')).join(' ');
    expect(j).toContain('Nhìn trộm');
    expect(j).not.toContain('An toàn');
  });

  it('villager HUD never exposes wolves, witch intel or other roles', () => {
    const engine = match('villager');
    engine.submitNightAction('wolf', 'werewolf_kill', ['v1']);
    const { html } = render(engine);
    for (const leak of ['Đồng đội Sói', 'Sói đang nhắm', 'Đàn đang nhắm', 'WOLF', 'Phù Thủy', 'Ma Sói']) {
      expect(html).not.toContain(leak);
    }
  });

  it('escapes player names', () => {
    const engine = new WerewolfServerEngine('xss', { strictNightTurnOrder: false });
    engine.startMatch([
      { playerId: 'me', displayName: 'Me', roleId: 'seer' },
      { playerId: 'x', displayName: '<img src=x onerror=alert(1)>', roleId: 'werewolf' },
      { playerId: 'v', displayName: 'V', roleId: 'villager' },
    ]);
    engine.beginNight();
    const view = engine.getClientView('me');
    const items = buildRoleSkillMenuItems(view);
    const html = renderSkillHudV2(view, items, getValidTargetsForSkill(view, 'seer_inspect'), {
      ...LOCAL,
      activeSkillId: 'seer_inspect',
      selectedTargetIds: ['x'],
    });
    expect(html).not.toContain('<img src=x');
    expect(html).toContain('&lt;img src=x');
  });
});

describe('Skill HUD V2 — assets', () => {
  it('ships the four new 384×384 alpha icons and the wood frame', async () => {
    for (const icon of ['peek_eye', 'white_wolf', 'magic_flute', 'elder_staff']) {
      const m = await sharp(`public/assets/skill-hud-v2/icons/${icon}.png`).metadata();
      expect([m.width, m.height, m.hasAlpha]).toEqual([384, 384, true]);
    }
    const frame = await sharp('public/assets/skill-hud-v2/ui/vote_board_wood.png').metadata();
    expect([frame.width, frame.height]).toEqual([780, 919]);
  });
});
