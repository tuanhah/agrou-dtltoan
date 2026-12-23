import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ALL_ROLE_IDS, RoleId } from '@/werewolf/RoleDefinitions';
import {
  ROLE_INTRO_ASSET_MAP,
  ROLE_INTRO_FACTION_THEME,
  ROLE_INTRO_UI_ICONS,
  RoleIntroStorageLike,
  buildRoleIntroContent,
  buildRoleIntroContentFromView,
  buildRoleIntroSeenStorageKey,
  createRoleIntroState,
  extractPrivateRoleAssignment,
  getRoleIntroCardUrl,
  getRoleIntroSkillIconUrl,
  resolveRoleId,
} from '@/werewolf/RoleIntroModel';
import { DEFAULT_WEREWOLF_RULES } from '@/werewolf/WerewolfRules';
import { WerewolfServerEngine } from '@/werewolf/WerewolfServerEngine';

const ROOT = process.cwd();
const PUBLIC_ROLE_INTRO_DIR = path.join(ROOT, 'public', 'assets', 'role-intro-v1');
const VENDOR_ROLE_INTRO_DIR = path.join(
  ROOT,
  'vendor',
  'dtl-role-intro-v1',
  'dtl_role_intro_v1',
  'assets'
);

function createMemoryStorage(): {
  storage: RoleIntroStorageLike;
  entries: Map<string, string>;
} {
  const entries = new Map<string, string>();
  return {
    entries,
    storage: {
      getItem: (k) => entries.get(k) ?? null,
      setItem: (k, v) => {
        entries.set(k, v);
      },
    },
  };
}

function readPngDimensions(filePath: string): { width: number; height: number } {
  const buf = fs.readFileSync(filePath);
  expect(buf.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20),
  };
}

describe('DTL Role Intro V1 — Assets, 14-Role Rules, State Machine & 12-Player Privacy', () => {
  it('copies all 14 role cards, 19 icons, wooden buttons, and title font byte-identically with 2:3 card ratio', () => {
    const requiredRootFiles = ['button-gold.png', 'button-wood.png', 'title-font.ttf', 'title-font-license.txt'];
    for (const file of requiredRootFiles) {
      const pubFile = path.join(PUBLIC_ROLE_INTRO_DIR, file);
      const venFile = path.join(VENDOR_ROLE_INTRO_DIR, file);
      expect(fs.existsSync(pubFile), `missing ${pubFile}`).toBe(true);
      expect(fs.readFileSync(pubFile).equals(fs.readFileSync(venFile))).toBe(true);
    }

    const vendorCards = fs.readdirSync(path.join(VENDOR_ROLE_INTRO_DIR, 'cards')).filter((f) => f.endsWith('.png'));
    const vendorIcons = fs.readdirSync(path.join(VENDOR_ROLE_INTRO_DIR, 'icons')).filter((f) => f.endsWith('.png'));
    expect(vendorCards.length).toBe(14);
    expect(vendorIcons.length).toBe(19);

    for (const card of vendorCards) {
      const pubPath = path.join(PUBLIC_ROLE_INTRO_DIR, 'cards', card);
      const venPath = path.join(VENDOR_ROLE_INTRO_DIR, 'cards', card);
      expect(fs.existsSync(pubPath)).toBe(true);
      expect(fs.readFileSync(pubPath).equals(fs.readFileSync(venPath))).toBe(true);

      const { width, height } = readPngDimensions(pubPath);
      expect(Math.abs(width / height - 2 / 3)).toBeLessThan(0.01);
    }

    for (const icon of vendorIcons) {
      const pubPath = path.join(PUBLIC_ROLE_INTRO_DIR, 'icons', icon);
      const venPath = path.join(VENDOR_ROLE_INTRO_DIR, 'icons', icon);
      expect(fs.existsSync(pubPath)).toBe(true);
      expect(fs.readFileSync(pubPath).equals(fs.readFileSync(venPath))).toBe(true);
    }

    expect(ROLE_INTRO_UI_ICONS.close).toBe('/assets/role-intro-v1/icons/close.png');
    expect(ROLE_INTRO_UI_ICONS.check).toBe('/assets/role-intro-v1/icons/check.png');
    expect(ROLE_INTRO_UI_ICONS.info).toBe('/assets/role-intro-v1/icons/info.png');
    expect(ROLE_INTRO_FACTION_THEME.village.iconUrl).toBe('/assets/role-intro-v1/icons/village.png');
  });

  it('maps and reconciles all 14 DTL roles with authoritative WerewolfRulesConfig', () => {
    expect(ALL_ROLE_IDS.length).toBe(14);

    for (const roleId of ALL_ROLE_IDS) {
      const spec = ROLE_INTRO_ASSET_MAP[roleId];
      expect(spec).toBeDefined();
      expect(resolveRoleId(roleId)).toBe(roleId);
      expect(resolveRoleId(spec.vendorId)).toBe(roleId);

      const cardRel = getRoleIntroCardUrl(roleId).replace(/^\/assets\/role-intro-v1\//, '');
      const iconRel = getRoleIntroSkillIconUrl(roleId).replace(/^\/assets\/role-intro-v1\//, '');
      expect(fs.existsSync(path.join(PUBLIC_ROLE_INTRO_DIR, cardRel))).toBe(true);
      expect(fs.existsSync(path.join(PUBLIC_ROLE_INTRO_DIR, iconRel))).toBe(true);

      const content = buildRoleIntroContent(roleId, DEFAULT_WEREWOLF_RULES);
      expect(content.nameVi.length).toBeGreaterThan(2);
      expect(content.skillNameVi.length).toBeGreaterThan(2);
      expect(content.timingVi.length).toBeGreaterThan(3);
      expect(content.summaryVi.length).toBeGreaterThan(15);
      expect(content.stepsVi).toHaveLength(3);
      for (const step of content.stepsVi) {
        expect(step.length).toBeGreaterThan(10);
      }
      expect(content.winVi.length).toBeGreaterThan(12);
      expect(content.tipVi.length).toBeGreaterThan(12);
    }

    // Dynamic rule reconciliation spot checks
    const wwSolo = buildRoleIntroContent('white_wolf', { ...DEFAULT_WEREWOLF_RULES, whiteWolfSoloWin: true, whiteWolfEvenNightsOnly: true });
    expect(wwSolo.factionLabelVi).toContain('Thắng độc lập');
    expect(wwSolo.summaryVi).toContain('2 kỹ năng');
    expect(wwSolo.summaryVi).toContain('đêm chẵn');
    expect(wwSolo.winVi).toContain('duy nhất');

    const wwPack = buildRoleIntroContent('white_wolf', { ...DEFAULT_WEREWOLF_RULES, whiteWolfSoloWin: false });
    expect(wwPack.factionLabelVi).toBe('Phe Ma Sói');
    expect(wwPack.winVi).toContain('Phe Ma Sói');

    const lgDefault = buildRoleIntroContent('little_girl', { ...DEFAULT_WEREWOLF_RULES, littleGirlPeekRiskChance: 0.25 });
    expect(lgDefault.summaryVi).toContain('25%');
    expect(lgDefault.stepsVi.join(' ')).toContain('Nhấn giữ');

    const guardStrict = buildRoleIntroContent('guard', {
      ...DEFAULT_WEREWOLF_RULES,
      guardCanProtectSelf: false,
      guardNoConsecutiveSameTarget: true,
    });
    expect(guardStrict.summaryVi).toContain('Không thể tự bảo vệ');
    expect(guardStrict.stepsVi[1]).toContain('2 đêm liên tiếp');

    const elder2 = buildRoleIntroContent('elder', { ...DEFAULT_WEREWOLF_RULES, elderExtraLives: 2 });
    expect(elder2.summaryVi).toContain('lần cắn thứ 3');

    const chief3 = buildRoleIntroContent('village_chief', { ...DEFAULT_WEREWOLF_RULES, villageChiefVoteWeight: 3 });
    expect(chief3.summaryVi).toContain('×3');

    const tanner = buildRoleIntroContent('tanner', DEFAULT_WEREWOLF_RULES);
    expect(tanner.winVi).toContain('bỏ phiếu treo cổ ban ngày');
    expect(tanner.tipVi).toContain('KHÔNG');

    const piper3 = buildRoleIntroContent('pied_piper', { ...DEFAULT_WEREWOLF_RULES, piedPiperCharmPerNight: 3 });
    expect(piper3.summaryVi).toContain('1 đến 3');
  });

  it('enforces all presentation state invariants, storage privacy, reconnect, rematch, and reset', () => {
    const { storage, entries } = createMemoryStorage();
    const make = (matchId = 'match_a', playerId = 'user_1') =>
      createRoleIntroState({ playerId, matchId, storage });

    const validMsg = { playerId: 'user_1', matchId: 'match_a', roleId: 'seer' as RoleId, revision: 1 };

    const s = make();
    expect(s.snapshot().open).toBe(false);
    expect(s.snapshot().role).toBeNull();

    // Rejects wrong player, wrong match, invalid role, non-integer revision
    expect(s.receive({ ...validMsg, playerId: 'other_user' }).role).toBeNull();
    expect(s.receive({ ...validMsg, matchId: 'match_b' }).role).toBeNull();
    expect(s.receive({ ...validMsg, roleId: 'unknown' as RoleId }).role).toBeNull();
    expect(s.receive({ ...validMsg, revision: 1.5 }).role).toBeNull();

    // Valid first assignment auto-opens once
    expect(s.receive(validMsg).open).toBe(true);
    expect(s.snapshot().role).toBe('seer');

    // Reconnect BEFORE dismissal auto-opens
    expect(make().receive(validMsg).open).toBe(true);

    // Dismissing closes immediately and stores ONLY "1" (NEVER stores roleId!)
    expect(s.close().open).toBe(false);
    expect(s.snapshot().seen).toBe(true);
    const key = buildRoleIntroSeenStorageKey('user_1', 'match_a');
    expect(entries.get(key)).toBe('1');
    for (const [k, v] of entries.entries()) {
      expect(k).not.toContain('seer');
      expect(v).toBe('1');
      expect(v).not.toContain('seer');
    }

    // Duplicate, higher revision, stale revision, and reconnect AFTER dismissal stay CLOSED
    expect(s.receive(validMsg).open).toBe(false);
    expect(s.receive({ ...validMsg, revision: 2 }).open).toBe(false);
    expect(s.receive({ ...validMsg, revision: 0, roleId: 'werewolf' }).role).toBe('seer');
    expect(make().receive(validMsg).open).toBe(false);

    // Legitimate role change updates content silently without forcing open when already seen
    const changed = s.receive({ ...validMsg, revision: 3, roleId: 'guard' });
    expect(changed.role).toBe('guard');
    expect(changed.roleChanged).toBe(true);
    expect(changed.open).toBe(false);

    // Manual reopen from HUD opens, close closes again
    expect(s.reopen().open).toBe(true);
    expect(s.close().open).toBe(false);

    // Brand-new match & different authenticated player auto-open cleanly
    expect(make('match_b', 'user_1').receive({ ...validMsg, matchId: 'match_b' }).open).toBe(true);
    expect(make('match_a', 'user_2').receive({ ...validMsg, playerId: 'user_2' }).open).toBe(true);

    // Leave / logout reset clears in-memory private state and blocks reopen
    expect(s.reset().role).toBeNull();
    expect(s.reopen().open).toBe(false);

    // Spectator with no role cannot reopen
    const spectator = make('match_a', 'spectator_99');
    expect(spectator.reopen().open).toBe(false);
  });

  it('isolates all 12 players in a 12-player match, protects spectator privacy, and handles supplemental statuses & dead review', () => {
    const engine = new WerewolfServerEngine('room_12', { strictNightTurnOrder: false }, () => 0.4);
    const cast: Array<{ playerId: string; displayName: string; roleId: RoleId; gender: 'male' | 'female' }> = [
      { playerId: 'p1', displayName: 'An', roleId: 'seer', gender: 'female' },
      { playerId: 'p2', displayName: 'Bình', roleId: 'guard', gender: 'male' },
      { playerId: 'p3', displayName: 'Chi', roleId: 'witch', gender: 'female' },
      { playerId: 'p4', displayName: 'Dũng', roleId: 'hunter', gender: 'male' },
      { playerId: 'p5', displayName: 'Hà', roleId: 'cupid', gender: 'female' },
      { playerId: 'p6', displayName: 'Linh', roleId: 'little_girl', gender: 'female' },
      { playerId: 'p7', displayName: 'Ông Ba', roleId: 'elder', gender: 'male' },
      { playerId: 'p8', displayName: 'Minh', roleId: 'werewolf', gender: 'male' },
      { playerId: 'p9', displayName: 'Phong', roleId: 'white_wolf', gender: 'male' },
      { playerId: 'p10', displayName: 'Tèo', roleId: 'tanner', gender: 'male' },
      { playerId: 'p11', displayName: 'Khoa', roleId: 'pied_piper', gender: 'male' },
      { playerId: 'p12', displayName: 'Vy', roleId: 'villager', gender: 'female' },
    ];

    engine.startMatch(cast);

    const { storage } = createMemoryStorage();
    const states = new Map<string, ReturnType<typeof createRoleIntroState>>();

    // Every single one of the 12 clients receives ONLY their own role (plus wolf teammates for wolves)
    for (const member of cast) {
      const view = engine.getClientView(member.playerId);
      const assignment = extractPrivateRoleAssignment(view);
      expect(assignment).toEqual({
        playerId: member.playerId,
        matchId: 'room_12_r1',
        roleId: member.roleId,
        revision: 1,
      });

      const isWolf = member.roleId === 'werewolf' || member.roleId === 'white_wolf';
      for (const other of view.players) {
        if (other.playerId === member.playerId) {
          expect(other.visibleRoleId).toBe(member.roleId);
        } else {
          const otherDef = cast.find((c) => c.playerId === other.playerId)!;
          const otherIsWolf = otherDef.roleId === 'werewolf' || otherDef.roleId === 'white_wolf';
          if (isWolf && otherIsWolf) {
            expect(other.visibleRoleId).toBe(otherDef.roleId);
          } else {
            expect(other.visibleRoleId).toBeNull();
          }
        }
      }

      const st = createRoleIntroState({ playerId: member.playerId, matchId: view.matchInstanceId, storage });
      states.set(member.playerId, st);
      expect(st.receive(assignment).open).toBe(true);
      expect(st.close().open).toBe(false);
    }

    // 13th unassigned spectator sees ZERO hidden roles and cannot open Role Intro
    const spectatorView = engine.getClientView('spectator_13');
    expect(spectatorView.selfRole).toBeNull();
    expect(extractPrivateRoleAssignment(spectatorView)).toBeNull();
    expect(buildRoleIntroContentFromView(spectatorView, engine.rules)).toBeNull();
    expect(spectatorView.players.every((p) => p.visibleRoleId === null)).toBe(true);

    // Supplemental statuses (Lovers + Village Chief) on base role Seer + day/night transitions NEVER auto-reopen
    engine.beginNight();
    expect(engine.submitNightAction('p5', 'cupid_link', ['p1', 'p8']).ok).toBe(true);
    expect(engine.assignVillageChief('p1').ok).toBe(true);

    const p1NightView = engine.getClientView('p1');
    expect(p1NightView.roleAssignmentRevision).toBeGreaterThan(1);
    const p1State = states.get('p1')!;
    expect(p1State.receive(extractPrivateRoleAssignment(p1NightView)).open).toBe(false);

    const p1Content = buildRoleIntroContentFromView(p1NightView, engine.rules)!;
    expect(p1Content.roleId).toBe('seer');
    expect(p1Content.supplements.map((s) => s.kind)).toEqual(['lovers', 'village_chief']);
    expect(p1Content.supplements[0].titleVi).toContain('Minh');

    // Day discussion, Day vote, Night 2 never auto-reopen and never disturb votes/actions
    engine.beginDayDiscussion();
    engine.beginDayVote(Date.now());
    expect(engine.submitDayVote('p1', 'p12').ok).toBe(true);
    expect(p1State.receive(extractPrivateRoleAssignment(engine.getClientView('p1'))).open).toBe(false);
    expect(engine.getClientView('p1').voteSnapshot?.ownVoteTargetId).toBe('p12');

    // Eliminated player can still review own role, with eliminated notice and zero night skills unlocked
    expect(engine.setPlayerAliveForLab('p1', false).ok).toBe(true);
    engine.beginNight();
    const deadView = engine.getClientView('p1');
    expect(deadView.selfIsAlive).toBe(false);
    expect(deadView.availableActions).toEqual([]);
    const deadContent = buildRoleIntroContentFromView(deadView, engine.rules)!;
    expect(deadContent.eliminatedNoticeVi).toContain('đã bị loại');
    expect(p1State.reopen().open).toBe(true);
    expect(p1State.close().open).toBe(false);

    // Brand-new match on the same engine increments matchInstanceId -> auto-opens once!
    engine.startMatch(cast);
    const match2View = engine.getClientView('p1');
    expect(match2View.matchInstanceId).toBe('room_12_r2');
    const st2 = createRoleIntroState({ playerId: 'p1', matchId: match2View.matchInstanceId, storage });
    expect(st2.receive(extractPrivateRoleAssignment(match2View)).open).toBe(true);
  });

  it('contains zero demo role-picker or demo new-match controls in production UI source', () => {
    const modalSrc = fs.readFileSync(path.join(ROOT, 'src', 'ui', 'DtlRoleIntroModal.ts'), 'utf8');
    expect(modalSrc).not.toContain('id="role-picker"');
    expect(modalSrc).not.toContain('id="new-match"');
    expect(modalSrc).not.toContain('Bản xem thử');
  });
});
