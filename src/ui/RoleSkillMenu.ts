import { LittleGirlPeekOverlay } from '@/effects/LittleGirlPeekOverlay';
import { dtlAudio } from '@/audio/DtlAudioEngine';
import { CharacterPlayground } from '@/scenes/CharacterPlayground';
import { exposeForDev, isDevToolsEnabled } from '@/dev/devMode';
import type { ClientMatchEngine } from '@/online/ClientMatchEngine';
import type { MatchCommand } from '@/online/protocol';
import { buildPrivateJournal, currentSkill, deriveSkillHudStatus, isLastActWindow, renderSkillHudV2 } from './SkillHudV2';
import { ClientAnimationDeduplicator } from '@/werewolf/RoleAbilitySync';
import { ROLE_DEFINITIONS, RoleActionType, RoleId } from '@/werewolf/RoleDefinitions';
import {
  ROLE_EFFECTS_MANIFEST,
  RoleEffectItemId,
  RoleSkillEffectId,
  SERVER_RESULT_ONLY_EFFECTS,
  getRoleEffectItemPublicPath,
} from '@/werewolf/RoleEffectsManifest';
import {
  ActionValidationResult,
  ClientMatchStateView,
  MatchPhase,
  NIGHT_STEP_LABELS_VI,
  NightStepId,
  WerewolfServerEngine,
} from '@/werewolf/WerewolfServerEngine';

export type RoleMenuSkillId =
  | RoleSkillEffectId
  | 'little_girl_peek'
  | 'white_wolf_kill'
  | 'pied_piper_charm'
  | 'chief_appoint';

export interface RoleSkillMenuItem {
  skillId: RoleMenuSkillId;
  serverAction: RoleActionType;
  labelVi: string;
  descriptionVi: string;
  itemIconId?: RoleEffectItemId;
  iconUrl: string;
  /** Maximum / standard targets to select (0 = confirm-only skill such as Little Girl Peek) */
  requiredTargets: 0 | 1 | 2;
  /** Minimum targets required to enable Confirm (e.g. 1 for Pied Piper 1-2 charm, 0 for Little Girl) */
  minTargets: 0 | 1 | 2;
  enabled: boolean;
  consumed: boolean;
  skipped: boolean;
  canSkip: boolean;
  stockLabel: string;
  badgeTone?: 'normal' | 'frost' | 'peek' | 'charm' | 'passive';
  disabledReason?: string;
}

export interface RoleSkillTargetCandidate {
  playerId: string;
  displayName: string;
  valid: boolean;
  recommended?: boolean;
  disabledReason?: string;
}

function getTurnOrderBlockReason(
  view: ClientMatchStateView,
  requiredStep: NightStepId
): string | undefined {
  if (!view.strictNightTurnOrder && view.nightStep === null) return undefined;
  if (view.nightStep === requiredStep) return undefined;
  return `Chờ đến lượt: ${NIGHT_STEP_LABELS_VI[requiredStep]}.`;
}

/**
 * Pure server-state projection producing the interactive skill menu buttons for a viewer
 * across ALL 14 AGROU Werewolf roles.
 *
 * Security & gameplay guarantees:
 * - Never returns anything before role assignment/confirmation or in LOBBY/GAME_OVER.
 * - Never exposes `guard_block` or `public_spirit` (server-result-only effects).
 * - Villagers NEVER receive special night skill menus (only day voting in DAY_VOTE).
 * - Little Girl's "Nhìn trộm" is strictly gated to Werewolf wake window.
 * - White Wolf exposes TWO separate skills: nightly pack bite + even-night wolf betrayal.
 * - Disabled / consumed / skipped / wrong-phase skills include clear Vietnamese reasons.
 */
export function buildRoleSkillMenuItems(
  view: ClientMatchStateView,
  ruleHints?: { cupidMandatoryNight1?: boolean; hunterCanSkipShot?: boolean }
): RoleSkillMenuItem[] {
  if (!view.selfRole) return [];
  if (view.phase === 'LOBBY' || view.phase === 'ROLE_REVEAL' || view.phase === 'GAME_OVER') {
    return [];
  }

  const cupidMandatory = ruleHints?.cupidMandatoryNight1 ?? true;
  const hunterCanSkip = ruleHints?.hunterCanSkipShot ?? true;

  const items: RoleSkillMenuItem[] = [];
  const pushSkill = (entry: RoleSkillMenuItem) => {
    if (SERVER_RESULT_ONLY_EFFECTS.has(entry.skillId as RoleSkillEffectId)) return;
    items.push(entry);
  };

  // DAY_VOTE: every alive player gets voting (vote_commit) ONLY
  if (view.phase === 'DAY_VOTE') {
    if (!view.selfIsAlive) return [];
    const spec = ROLE_EFFECTS_MANIFEST.skills.vote_commit;
    pushSkill({
      skillId: 'vote_commit',
      serverAction: 'vote',
      labelVi: spec.name,
      descriptionVi: spec.description,
      itemIconId: spec.item,
      iconUrl: getRoleEffectItemPublicPath(spec.item),
      requiredTargets: 1,
      minTargets: 1,
      enabled: view.availableActions.includes('vote'),
      consumed: false,
      skipped: false,
      canSkip: false,
      stockLabel: view.selfIsVillageChief ? 'Phiếu ×2' : '1 phiếu',
    });
    return items;
  }

  // HUNTER_REVENGE: strictly gated to the server's pendingHunterId
  if (view.phase === 'HUNTER_REVENGE') {
    if (view.selfRole === 'hunter' && view.pendingHunterId === view.viewerId) {
      const spec = ROLE_EFFECTS_MANIFEST.skills.hunter_release;
      pushSkill({
        skillId: 'hunter_release',
        serverAction: 'hunter_shoot',
        labelVi: spec.name,
        descriptionVi: spec.description,
        itemIconId: spec.item,
        iconUrl: getRoleEffectItemPublicPath(spec.item),
        requiredTargets: 1,
        minTargets: 1,
        enabled: true,
        consumed: false,
        skipped: false,
        canSkip: hunterCanSkip,
        stockLabel: 'Bắn trả',
      });
    }
    return items;
  }

  // CHIEF_SUCCESSION: the dead Village Chief names a living successor
  if (view.phase === 'CHIEF_SUCCESSION') {
    if (view.pendingChiefId === view.viewerId) {
      pushSkill({
        skillId: 'chief_appoint',
        serverAction: 'chief_appoint',
        labelVi: 'Chọn người kế nhiệm',
        descriptionVi: 'Trao chức Trưởng Làng cho một người còn sống. Bỏ qua thì làng không có Trưởng Làng.',
        iconUrl: ROLE_DEFINITIONS.village_chief.cardImage,
        requiredTargets: 1,
        minTargets: 1,
        enabled: true,
        consumed: false,
        skipped: false,
        canSkip: true,
        stockLabel: 'Lượt cuối',
      });
    }
    return items;
  }

  // Only NIGHT exposes role-specific night skills (and never for Villager or dead players)
  if (view.phase !== 'NIGHT' || !view.selfIsAlive) return [];

  const powersDisabled =
    view.villagerPowersDisabled && ROLE_DEFINITIONS[view.selfRole].faction === 'villager';

  switch (view.selfRole) {
    case 'witch': {
      const turnReason = getTurnOrderBlockReason(view, 'witch');

      const healSpec = ROLE_EFFECTS_MANIFEST.skills.witch_heal;
      const healUsed = !view.witchHealAvailable;
      const healSkipped = view.nightSkippedActions.includes('witch_heal');
      const healEnabled =
        !healUsed &&
        !healSkipped &&
        !powersDisabled &&
        !turnReason &&
        view.availableActions.includes('witch_heal');
      pushSkill({
        skillId: 'witch_heal',
        serverAction: 'witch_heal',
        labelVi: healSpec.name,
        descriptionVi: healSpec.description,
        itemIconId: healSpec.item,
        iconUrl: getRoleEffectItemPublicPath(healSpec.item),
        requiredTargets: 1,
        minTargets: 1,
        enabled: healEnabled,
        consumed: healUsed,
        skipped: healSkipped,
        canSkip: healEnabled,
        stockLabel: healUsed
          ? '0/1 · Đã dùng'
          : healSkipped
            ? 'Đã bỏ qua'
            : '1/1 bình',
        disabledReason: healUsed
          ? 'Bình cứu đã hết (chỉ dùng 1 lần mỗi trận).'
          : healSkipped
            ? 'Bạn đã bỏ qua Bình Cứu trong đêm nay.'
            : powersDisabled
              ? 'Kỹ năng Dân Làng đã bị vô hiệu hóa.'
              : (turnReason ??
                (view.witchWolfVictimId ? undefined : 'Chưa có nạn nhân của Ma Sói để cứu.')),
      });

      const poisonSpec = ROLE_EFFECTS_MANIFEST.skills.witch_poison;
      const poisonUsed = !view.witchPoisonAvailable;
      const poisonSkipped = view.nightSkippedActions.includes('witch_poison');
      const poisonEnabled =
        !poisonUsed &&
        !poisonSkipped &&
        !powersDisabled &&
        !turnReason &&
        view.availableActions.includes('witch_poison');
      pushSkill({
        skillId: 'witch_poison',
        serverAction: 'witch_poison',
        labelVi: poisonSpec.name,
        descriptionVi: poisonSpec.description,
        itemIconId: poisonSpec.item,
        iconUrl: getRoleEffectItemPublicPath(poisonSpec.item),
        requiredTargets: 1,
        minTargets: 1,
        enabled: poisonEnabled,
        consumed: poisonUsed,
        skipped: poisonSkipped,
        canSkip: poisonEnabled,
        stockLabel: poisonUsed
          ? '0/1 · Đã dùng'
          : poisonSkipped
            ? 'Đã bỏ qua'
            : '1/1 bình',
        disabledReason: poisonUsed
          ? 'Bình độc đã hết (chỉ dùng 1 lần mỗi trận).'
          : poisonSkipped
            ? 'Bạn đã bỏ qua Bình Độc trong đêm nay.'
            : powersDisabled
              ? 'Kỹ năng Dân Làng đã bị vô hiệu hóa.'
              : turnReason,
      });
      break;
    }

    case 'guard': {
      const spec = ROLE_EFFECTS_MANIFEST.skills.guard_cast;
      const turnReason = getTurnOrderBlockReason(view, 'guard');
      const usedTonight = view.nightUsedActions.includes('guard_protect');
      const skipped = view.nightSkippedActions.includes('guard_protect');
      const enabled =
        !usedTonight &&
        !skipped &&
        !powersDisabled &&
        !turnReason &&
        view.availableActions.includes('guard_protect');
      pushSkill({
        skillId: 'guard_cast',
        serverAction: 'guard_protect',
        labelVi: spec.name,
        descriptionVi: spec.description,
        itemIconId: spec.item,
        iconUrl: getRoleEffectItemPublicPath(spec.item),
        requiredTargets: 1,
        minTargets: 1,
        enabled,
        consumed: usedTonight,
        skipped,
        canSkip: enabled,
        stockLabel: usedTonight ? 'Đã dựng khiên' : skipped ? 'Đã bỏ qua' : '1/đêm',
        disabledReason: usedTonight
          ? 'Bạn đã dựng khiên bảo hộ trong đêm nay.'
          : skipped
            ? 'Bạn đã bỏ qua lượt bảo vệ đêm nay.'
            : powersDisabled
              ? 'Kỹ năng Dân Làng đã bị vô hiệu hóa.'
              : turnReason,
      });
      break;
    }

    case 'werewolf': {
      const spec = ROLE_EFFECTS_MANIFEST.skills.wolf_attack;
      const turnReason = getTurnOrderBlockReason(view, 'werewolves');
      const votedTonight = view.nightUsedActions.includes('werewolf_kill');
      const skipped = view.nightSkippedActions.includes('werewolf_kill');
      const enabled = !skipped && !turnReason && view.availableActions.includes('werewolf_kill');
      pushSkill({
        skillId: 'wolf_attack',
        serverAction: 'werewolf_kill',
        labelVi: 'Cắn cùng đàn Sói',
        descriptionVi: spec.description,
        itemIconId: spec.item,
        iconUrl: getRoleEffectItemPublicPath(spec.item),
        requiredTargets: 1,
        minTargets: 1,
        enabled,
        consumed: false,
        skipped,
        canSkip: enabled && !votedTonight,
        stockLabel: skipped ? 'Đã bỏ qua' : votedTonight ? 'Đã chọn · Đổi' : 'Mỗi đêm',
        disabledReason: skipped ? 'Bạn đã bỏ qua lượt cắn đêm nay.' : turnReason,
      });
      break;
    }

    case 'white_wolf': {
      // Skill 1: Nightly pack bite together with Werewolves
      const packSpec = ROLE_EFFECTS_MANIFEST.skills.wolf_attack;
      const packTurnReason = getTurnOrderBlockReason(view, 'werewolves');
      const packVoted = view.nightUsedActions.includes('werewolf_kill');
      const packSkipped = view.nightSkippedActions.includes('werewolf_kill');
      const packEnabled =
        !packSkipped && !packTurnReason && view.availableActions.includes('werewolf_kill');
      pushSkill({
        skillId: 'wolf_attack',
        serverAction: 'werewolf_kill',
        labelVi: 'Cắn cùng đàn Sói',
        descriptionVi: 'Mỗi đêm cùng đàn Ma Sói chọn 1 nạn nhân không phải Sói để cắn.',
        itemIconId: packSpec.item,
        iconUrl: getRoleEffectItemPublicPath(packSpec.item),
        requiredTargets: 1,
        minTargets: 1,
        enabled: packEnabled,
        consumed: false,
        skipped: packSkipped,
        canSkip: packEnabled && !packVoted,
        stockLabel: packSkipped ? 'Đã bỏ qua' : packVoted ? 'Đã chọn · Đổi' : 'Mỗi đêm',
        disabledReason: packSkipped ? 'Bạn đã bỏ qua lượt cắn cùng đàn đêm nay.' : packTurnReason,
      });

      // Skill 2: Even-night solo betrayal bite against another alive regular Werewolf
      const soloTurnReason = getTurnOrderBlockReason(view, 'white_wolf');
      const soloUsed = view.nightUsedActions.includes('white_wolf_kill');
      const soloSkipped = view.nightSkippedActions.includes('white_wolf_kill');
      const isEvenNight = view.whiteWolfEvenNightActive;
      const hasOtherAliveWolf = view.players.some(
        (p) => p.isAlive && p.playerId !== view.viewerId && p.visibleRoleId === 'werewolf'
      );
      const soloEnabled =
        isEvenNight &&
        hasOtherAliveWolf &&
        !soloUsed &&
        !soloSkipped &&
        !soloTurnReason &&
        view.availableActions.includes('white_wolf_kill');

      let soloDisabledReason: string | undefined;
      if (soloUsed) {
        soloDisabledReason = 'Bạn đã chọn cắn một Ma Sói trong đêm chẵn này rồi.';
      } else if (soloSkipped) {
        soloDisabledReason = 'Bạn đã chọn bỏ qua kỹ năng cắn Ma Sói đêm chẵn này.';
      } else if (!isEvenNight) {
        soloDisabledReason = `Đêm ${view.nightNumber} là đêm lẻ — chỉ mở vào Đêm chẵn (Đêm 2, 4, 6...).`;
      } else if (!hasOtherAliveWolf) {
        soloDisabledReason = 'Không còn Ma Sói đồng đội nào còn sống để cắn.';
      } else if (soloTurnReason) {
        soloDisabledReason = soloTurnReason;
      }

      pushSkill({
        skillId: 'white_wolf_kill',
        serverAction: 'white_wolf_kill',
        labelVi: 'Cắn một Ma Sói (Đêm chẵn)',
        descriptionVi: 'Kỹ năng riêng bí mật của Sói Trắng vào đêm chẵn để loại 1 đồng đội Ma Sói.',
        iconUrl: ROLE_DEFINITIONS.white_wolf.cardImage,
        requiredTargets: 1,
        minTargets: 1,
        enabled: soloEnabled,
        consumed: soloUsed,
        skipped: soloSkipped,
        canSkip: soloEnabled,
        badgeTone: 'frost',
        stockLabel: soloUsed
          ? 'Đã cắn Sói'
          : soloSkipped
            ? 'Đã bỏ qua'
            : !isEvenNight
              ? `Đêm lẻ (${view.nightNumber}) · Khóa`
              : !hasOtherAliveWolf
                ? 'Hết Sói khác'
                : `Đêm chẵn (${view.nightNumber}) · Mở`,
        disabledReason: soloDisabledReason,
      });
      break;
    }

    case 'little_girl': {
      const usedTonight = view.nightUsedActions.includes('little_girl_peek');
      const skipped = view.nightSkippedActions.includes('little_girl_peek');
      const wolvesAwake = view.isWerewolfAwakeNow;
      const enabled =
        !usedTonight &&
        !skipped &&
        !powersDisabled &&
        wolvesAwake &&
        view.availableActions.includes('little_girl_peek');
      pushSkill({
        skillId: 'little_girl_peek',
        serverAction: 'little_girl_peek',
        labelVi: 'Nhìn trộm đàn Sói',
        descriptionVi:
          'Hé mắt mở dần tầm nhìn khi Ma Sói đang thức để nhận 2 cái tên, đúng 1 người là Sói. Nếu bị bắt gặp, bạn chết thay nạn nhân.',
        iconUrl: ROLE_DEFINITIONS.little_girl.cardImage,
        requiredTargets: 0,
        minTargets: 0,
        enabled,
        consumed: usedTonight,
        skipped,
        canSkip: enabled,
        badgeTone: 'peek',
        stockLabel: usedTonight
          ? 'Đã nhìn trộm'
          : skipped
            ? 'Ngủ yên (Bỏ qua)'
            : wolvesAwake
              ? 'Sói đang thức · Mở'
              : 'Chờ Sói thức',
        disabledReason: usedTonight
          ? 'Bạn đã nhìn trộm trong đêm nay rồi.'
          : skipped
            ? 'Bạn đã chọn nhắm mắt ngủ yên đêm nay.'
            : powersDisabled
              ? 'Kỹ năng Dân Làng đã bị vô hiệu hóa.'
              : !wolvesAwake
                ? 'Chỉ có thể Nhìn trộm trong thời điểm Ma Sói đang thức!'
                : undefined,
      });
      break;
    }

    case 'seer': {
      const spec = ROLE_EFFECTS_MANIFEST.skills.seer_inspect;
      const turnReason = getTurnOrderBlockReason(view, 'seer');
      const usedTonight = view.nightUsedActions.includes('seer_inspect');
      const skipped = view.nightSkippedActions.includes('seer_inspect');
      const enabled =
        !usedTonight &&
        !skipped &&
        !powersDisabled &&
        !turnReason &&
        view.availableActions.includes('seer_inspect');
      pushSkill({
        skillId: 'seer_inspect',
        serverAction: 'seer_inspect',
        labelVi: spec.name,
        descriptionVi: spec.description,
        itemIconId: spec.item,
        iconUrl: getRoleEffectItemPublicPath(spec.item),
        requiredTargets: 1,
        minTargets: 1,
        enabled,
        consumed: usedTonight,
        skipped,
        canSkip: enabled,
        stockLabel: usedTonight ? 'Đã soi đêm nay' : skipped ? 'Đã bỏ qua' : '1/đêm',
        disabledReason: usedTonight
          ? 'Bạn đã dùng quyền Tiên Tri trong đêm nay.'
          : skipped
            ? 'Bạn đã bỏ qua lượt soi đêm nay.'
            : powersDisabled
              ? 'Kỹ năng Dân Làng đã bị vô hiệu hóa.'
              : turnReason,
      });
      break;
    }

    case 'cupid': {
      const spec = ROLE_EFFECTS_MANIFEST.skills.cupid_link;
      const turnReason = getTurnOrderBlockReason(view, 'cupid');
      const used = view.nightUsedActions.includes('cupid_link') || Boolean(view.cupidLinkedPairIds);
      const skipped = view.nightSkippedActions.includes('cupid_link');
      const notNight1 = view.nightNumber !== 1;
      const enabled =
        !used &&
        !skipped &&
        !notNight1 &&
        !powersDisabled &&
        !turnReason &&
        view.availableActions.includes('cupid_link');
      pushSkill({
        skillId: 'cupid_link',
        serverAction: 'cupid_link',
        labelVi: spec.name,
        descriptionVi: spec.description,
        itemIconId: spec.item,
        iconUrl: getRoleEffectItemPublicPath(spec.item),
        requiredTargets: 2,
        minTargets: 2,
        enabled,
        consumed: used || notNight1,
        skipped,
        canSkip: enabled && !cupidMandatory,
        stockLabel: used
          ? 'Đã ghép đôi'
          : skipped
            ? 'Đã bỏ qua'
            : notNight1
              ? 'Chỉ Đêm 1'
              : cupidMandatory
                ? 'Bắt buộc · 2 người'
                : 'Chọn 2 người',
        disabledReason: used
          ? 'Thần Tình Yêu đã ghép đôi xong.'
          : skipped
            ? 'Bạn đã bỏ qua lượt ghép đôi.'
            : notNight1
              ? 'Ghép đôi chỉ khả dụng vào Đêm 1.'
              : powersDisabled
                ? 'Kỹ năng Dân Làng đã bị vô hiệu hóa.'
                : turnReason,
      });
      break;
    }

    case 'pied_piper': {
      const turnReason = getTurnOrderBlockReason(view, 'pied_piper');
      const usedTonight = view.nightUsedActions.includes('pied_piper_charm');
      const skipped = view.nightSkippedActions.includes('pied_piper_charm');
      const remainingUncharmed = view.players.filter(
        (p) => p.isAlive && p.playerId !== view.viewerId && !p.isCharmedVisible
      ).length;
      const maxPick: 1 | 2 = remainingUncharmed <= 1 ? 1 : 2;
      const enabled =
        !usedTonight &&
        !skipped &&
        remainingUncharmed > 0 &&
        !turnReason &&
        view.availableActions.includes('pied_piper_charm');
      pushSkill({
        skillId: 'pied_piper_charm',
        serverAction: 'pied_piper_charm',
        labelVi: 'Thổi Sáo Thôi Miên',
        descriptionVi: 'Chọn 1–2 người chơi còn sống chưa bị thôi miên để đánh dấu tiếng sáo.',
        iconUrl: ROLE_DEFINITIONS.pied_piper.cardImage,
        requiredTargets: maxPick,
        minTargets: 1,
        enabled,
        consumed: usedTonight,
        skipped,
        canSkip: enabled,
        badgeTone: 'charm',
        stockLabel: usedTonight
          ? 'Đã thôi miên'
          : skipped
            ? 'Đã bỏ qua'
            : remainingUncharmed === 0
              ? 'Đã thôi miên hết'
              : `Chọn 1–${maxPick} người`,
        disabledReason: usedTonight
          ? 'Bạn đã thổi sáo thôi miên trong đêm nay rồi.'
          : skipped
            ? 'Bạn đã bỏ qua lượt thôi miên đêm nay.'
            : remainingUncharmed === 0
              ? 'Tất cả người chơi sống khác đều đã bị thôi miên.'
              : turnReason,
      });
      break;
    }

    case 'hunter': {
      const spec = ROLE_EFFECTS_MANIFEST.skills.hunter_release;
      pushSkill({
        skillId: 'hunter_release',
        serverAction: 'hunter_shoot',
        labelVi: spec.name,
        descriptionVi: spec.description,
        itemIconId: spec.item,
        iconUrl: getRoleEffectItemPublicPath(spec.item),
        requiredTargets: 1,
        minTargets: 1,
        enabled: false,
        consumed: false,
        skipped: false,
        canSkip: false,
        badgeTone: 'passive',
        stockLabel: 'Bị động',
        disabledReason: 'Chỉ kích hoạt khi Thợ Săn bị loại và máy chủ mở lượt bắn trả.',
      });
      break;
    }

    case 'villager':
    case 'elder':
    case 'tanner':
    case 'lovers':
    case 'village_chief':
    default:
      // Passive roles receive dedicated informational status cards instead of active night skill buttons
      break;
  }

  return items;
}

/**
 * Computes legal and blocked target candidates for a selected skill from server-projected view.
 */
export function getValidTargetsForSkill(
  view: ClientMatchStateView,
  skillId: RoleMenuSkillId
): RoleSkillTargetCandidate[] {
  if (skillId === 'little_girl_peek') return [];

  const candidates: RoleSkillTargetCandidate[] = [];

  for (const p of view.players) {
    if (!p.isAlive) continue;

    switch (skillId) {
      case 'witch_heal': {
        const isWolfVictim = p.playerId === view.witchWolfVictimId;
        candidates.push({
          playerId: p.playerId,
          displayName: p.displayName,
          valid: isWolfVictim,
          recommended: isWolfVictim,
          disabledReason: isWolfVictim
            ? undefined
            : 'Chỉ dùng được cho nạn nhân bị Sói chọn đêm nay.',
        });
        break;
      }

      case 'guard_cast': {
        const blockedByConsecutive = view.guardBlockedTargetId === p.playerId;
        candidates.push({
          playerId: p.playerId,
          displayName: p.displayName,
          valid: !blockedByConsecutive,
          disabledReason: blockedByConsecutive
            ? 'Không thể bảo vệ cùng 1 người 2 đêm liên tiếp.'
            : undefined,
        });
        break;
      }

      case 'wolf_attack': {
        const isWolfMate = p.visibleRoleId === 'werewolf' || p.visibleRoleId === 'white_wolf';
        candidates.push({
          playerId: p.playerId,
          displayName: p.displayName,
          valid: !isWolfMate,
          disabledReason: isWolfMate ? 'Không thể cắn đồng đội Ma Sói.' : undefined,
        });
        break;
      }

      case 'white_wolf_kill': {
        const isSelf = p.playerId === view.viewerId;
        const isRegularWolf = p.visibleRoleId === 'werewolf';
        candidates.push({
          playerId: p.playerId,
          displayName: p.displayName,
          valid: !isSelf && isRegularWolf,
          recommended: !isSelf && isRegularWolf,
          disabledReason: isSelf
            ? 'Không thể tự cắn bản thân.'
            : !isRegularWolf
              ? 'Chỉ được chọn một đồng đội Ma Sói khác.'
              : undefined,
        });
        break;
      }

      case 'pied_piper_charm': {
        const isSelf = p.playerId === view.viewerId;
        const alreadyCharmed = p.isCharmedVisible;
        candidates.push({
          playerId: p.playerId,
          displayName: p.displayName,
          valid: !isSelf && !alreadyCharmed,
          disabledReason: isSelf
            ? 'Không thể tự thôi miên bản thân.'
            : alreadyCharmed
              ? 'Người chơi này đã bị thôi miên rồi.'
              : undefined,
        });
        break;
      }

      case 'seer_inspect':
      case 'hunter_release': {
        const isSelf = p.playerId === view.viewerId;
        candidates.push({
          playerId: p.playerId,
          displayName: p.displayName,
          valid: !isSelf,
          disabledReason: isSelf ? 'Hãy chọn người chơi khác.' : undefined,
        });
        break;
      }

      case 'vote_commit': {
        const isPartner = p.playerId === view.selfLoverPartnerId;
        candidates.push({
          playerId: p.playerId,
          displayName: p.displayName,
          valid: !isPartner,
          disabledReason: isPartner ? 'Cặp Đôi không được bỏ phiếu cho nhau.' : undefined,
        });
        break;
      }

      case 'witch_poison':
      case 'cupid_link':
      case 'chief_appoint':
      default: {
        candidates.push({
          playerId: p.playerId,
          displayName: p.displayName,
          valid: true,
        });
        break;
      }
    }
  }

  return candidates;
}

const namesOf = (view: ClientMatchStateView, ids: string[]): string[] =>
  ids.map((id) => view.players.find((p) => p.playerId === id)?.displayName ?? id);

export interface RoleSkillMenuController {
  refresh: (opts?: { playUnlockCue?: boolean }) => void;
  setActiveViewer: (viewerId: string, playUnlockCue?: boolean) => void;
  getActiveViewerId: () => string;
  cancelTargeting: () => void;
  isSkillTargetingActive: () => boolean;
  /** Players the armed skill may be used on, for the player list; null when nothing is armed. */
  getTargeting: () => { valid: string[]; selected: string[] } | null;
  startInteractiveDemoMatch: (localRole?: RoleId) => void;
  selectSkillById: (skillId: RoleMenuSkillId) => boolean;
  pickTargetById: (targetId: string) => boolean;
  confirmSelectedSkill: () => boolean;
  skipSkillById: (skillId: RoleMenuSkillId) => boolean;
  resolveNightPhase: () => { eliminatedIds: string[] };
  startDayVotePhase: () => void;
  startNextNightPhase: () => void;
  getLittleGirlPeekOverlay: () => LittleGirlPeekOverlay;
  isOpen: () => boolean;
  /** The server lets this player act now. */
  canAct: () => boolean;
  /** Everything that happened so far counts as played. */
  markEventsSeen: () => void;
  /** Plays authorized events that other players' actions just produced. */
  playNewEvents: () => void;
  /** Replaces the manual host controls while something else runs the match (null restores them). */
  setHostBarContent: (paint: ((bar: HTMLElement) => void) | null) => void;
}

/**
 * Interactive Role-Based Skill Menu HUD connected to the authoritative WerewolfServerEngine.
 *
 * - Supports ALL 14 AGROU Werewolf roles with role-filtered skill controls, Confirm, Cancel, & Skip.
 * - Clearly separates casual local map pointing from armed Skill Targeting Mode.
 * - Powers Little Girl's private gradual vision-opening Peek overlay strictly on her screen.
 * - Exposes White Wolf's two distinct skills (pack bite every night + wolf betrayal on even nights).
 * - Preserves Male V3 / Female V1 characters, animations, maps, and zero secret leaks.
 */
export function mountRoleSkillMenu(
  root: HTMLElement,
  scene: CharacterPlayground,
  engine: ClientMatchEngine,
  onStateChanged?: () => void
): RoleSkillMenuController {
  let activeViewerId = scene.player.playerId;
  let activeSkillId: RoleMenuSkillId | null = null;
  let selectedTargetIds: string[] = [];
  let pendingSubmit = false;
  let feedbackText = '';
  let feedbackKind: 'info' | 'ok' | 'err' = 'info';
  let lastPhase: MatchPhase = engine.getPhase();
  let lastRoleKey = '';
  let reducedMotionEnabled = scene.roleSkillVfx.reducedMotion;

  const peekOverlay = new LittleGirlPeekOverlay(root);

  const deduplicators = new Map<string, ClientAnimationDeduplicator>();
  const getDedup = (viewerId: string): ClientAnimationDeduplicator => {
    let d = deduplicators.get(viewerId);
    if (!d) {
      d = new ClientAnimationDeduplicator();
      deduplicators.set(viewerId, d);
    }
    return d;
  };

  const container = document.createElement('div');
  container.className = 'shv2-panel hidden';
  container.setAttribute('role', 'region');
  container.setAttribute('aria-label', 'Kỹ năng vai trò');
  container.id = 'rfx-skill-menu';
  root.appendChild(container);

  const setFeedback = (text: string, kind: 'info' | 'ok' | 'err' = 'info') => {
    feedbackText = text;
    feedbackKind = kind;
  };

  const cancelTargeting = () => {
    activeSkillId = null;
    selectedTargetIds = [];
    pendingSubmit = false;
    scene.roleSkillVfx.clearTargetSelectionHighlights();
    scene.clearLocalPointTarget('skill');
  };

  const getRuleHints = () => ({
    cupidMandatoryNight1: engine.rules.cupidMandatoryNight1,
    hunterCanSkipShot: engine.rules.hunterCanSkipShot,
  });

  const dispatchAuthorizedEvents = (viewerId: string) => {
    const view = engine.getClientView(viewerId);
    const dedup = getDedup(viewerId);
    const fresh = dedup.filterNewEvents(view.animationEvents);
    for (const ev of fresh) {
      scene.triggerRoleAbilityEvent(ev, undefined, viewerId);
    }
  };

  const syncWorldStage = (view: ClientMatchStateView) => {
    peekOverlay.syncViewerAndPhase(activeViewerId, view.phase);

    if (view.phase === 'LOBBY' || view.players.length === 0) {
      scene.roleSkillVfx.setAuthorizedGuardShield(null);
      scene.roleSkillVfx.clearTargetSelectionHighlights();
      return;
    }

    const ambience: 'day' | 'night' | 'dawn' =
      view.phase === 'NIGHT'
        ? 'night'
        : view.phase === 'DAY_DISCUSSION' && view.dayNumber > 0
          ? 'dawn'
          : 'day';

    const actors = scene.syncWerewolfMatchStage(
      view.players.map((p) => ({
        playerId: p.playerId,
        displayName: p.displayName,
        isAlive: p.isAlive,
        characterId: p.gender,
        seatId: p.seatId,
      })),
      ambience
    );

    // Subtle persistent shield marker ONLY for authorized Guard viewer during NIGHT
    if (view.guardActiveProtectedId) {
      const guardedChar = actors.find((a) => a.playerId === view.guardActiveProtectedId) ?? null;
      scene.roleSkillVfx.setAuthorizedGuardShield(guardedChar);
    } else {
      scene.roleSkillVfx.setAuthorizedGuardShield(null);
    }

    // Update in-world clickable character targeting rings ONLY when a targetable skill is armed
    if (activeSkillId && activeSkillId !== 'little_girl_peek') {
      const candidates = getValidTargetsForSkill(view, activeSkillId);
      const showBlockedSingle =
        activeSkillId === 'guard_cast' ||
        activeSkillId === 'white_wolf_kill' ||
        activeSkillId === 'pied_piper_charm';
      const entries = candidates
        .filter((c) => c.valid || showBlockedSingle)
        .map((c) => {
          const character = actors.find((a) => a.playerId === c.playerId);
          if (!character) return null;
          const isSelected = selectedTargetIds.includes(c.playerId);
          return {
            character,
            isSelected,
            isRecommended: c.recommended,
            isBlocked: !c.valid,
            label: isSelected
              ? '✓ Mục tiêu kỹ năng'
              : c.recommended
                ? activeSkillId === 'white_wolf_kill'
                  ? '❄️ Sói đồng đội'
                  : '⚠ Nạn nhân'
                : !c.valid
                  ? activeSkillId === 'guard_cast'
                    ? '✕ Không liên tiếp'
                    : activeSkillId === 'pied_piper_charm'
                      ? '🎵 Đã thôi miên'
                      : '✕ Không hợp lệ'
                  : undefined,
          };
        })
        .filter((x): x is NonNullable<typeof x> => Boolean(x));

      scene.roleSkillVfx.setTargetSelectionHighlights(entries, (playerId) => {
        pickTargetById(playerId);
      });
    } else {
      scene.roleSkillVfx.clearTargetSelectionHighlights();
    }
  };

  const selectSkillById = (skillId: RoleMenuSkillId): boolean => {
    const view = engine.getClientView(activeViewerId);
    const items = buildRoleSkillMenuItems(view, getRuleHints());
    const item = items.find((i) => i.skillId === skillId);
    if (!item || !item.enabled) {
      scene.vfx.sfx.roleEffectsAudio.play('unavailable', 0.9, activeViewerId);
      setFeedback(item?.disabledReason ?? 'Kỹ năng này hiện không khả dụng.', 'err');
      render();
      return false;
    }

    if (activeSkillId === skillId) {
      cancelTargeting();
      setFeedback('Đã hủy chế độ sử dụng kỹ năng.', 'info');
      render();
      return true;
    }

    // Clear casual map pointing before entering dedicated Skill Targeting Mode
    scene.clearLocalPointTarget('playground');
    activeSkillId = skillId;
    selectedTargetIds = [];
    scene.vfx.sfx.roleEffectsAudio.play('target_select', 0.85, activeViewerId);

    // The panel shows the target counter and primary action; no extra instructions needed.
    feedbackText = '';
    render();
    return true;
  };

  const pickTargetById = (targetId: string): boolean => {
    if (!activeSkillId) return false;
    const view = engine.getClientView(activeViewerId);
    const items = buildRoleSkillMenuItems(view, getRuleHints());
    const item = items.find((i) => i.skillId === activeSkillId);
    if (!item || !item.enabled || item.requiredTargets === 0) return false;

    const candidates = getValidTargetsForSkill(view, activeSkillId);
    const target = candidates.find((c) => c.playerId === targetId);
    if (!target || !target.valid) {
      scene.vfx.sfx.roleEffectsAudio.play('unavailable', 0.9, activeViewerId);
      setFeedback(target?.disabledReason ?? 'Mục tiêu không hợp lệ.', 'err');
      render();
      return false;
    }

    if (item.requiredTargets === 2) {
      if (selectedTargetIds.includes(targetId)) {
        selectedTargetIds = selectedTargetIds.filter((id) => id !== targetId);
      } else if (selectedTargetIds.length < 2) {
        selectedTargetIds = [...selectedTargetIds, targetId];
      } else {
        selectedTargetIds = [selectedTargetIds[1], targetId];
      }
    } else {
      selectedTargetIds = selectedTargetIds[0] === targetId ? [] : [targetId];
    }

    // Point privately locally toward the currently selected skill target (never casts or broadcasts!)
    const latestTargetId = selectedTargetIds[selectedTargetIds.length - 1] ?? null;
    if (latestTargetId && latestTargetId !== activeViewerId) {
      scene.selectLocalPointTarget(latestTargetId, {
        actorId: activeViewerId,
        source: 'skill',
        playSound: false,
        viewerId: activeViewerId,
      });
    } else {
      scene.clearLocalPointTarget('skill');
    }

    scene.vfx.sfx.roleEffectsAudio.play('target_select', 0.9, activeViewerId);
    feedbackText = '';
    render();
    return true;
  };

  const confirmSelectedSkill = (): boolean => {
    if (!activeSkillId || pendingSubmit) return false;
    const view = engine.getClientView(activeViewerId);
    const items = buildRoleSkillMenuItems(view, getRuleHints());
    const item = items.find((i) => i.skillId === activeSkillId);
    if (!item || !item.enabled) {
      scene.vfx.sfx.roleEffectsAudio.play('unavailable', 0.9, activeViewerId);
      setFeedback(item?.disabledReason ?? 'Kỹ năng không khả dụng.', 'err');
      render();
      return false;
    }

    const validCount =
      selectedTargetIds.length >= item.minTargets &&
      selectedTargetIds.length <= item.requiredTargets;
    if (!validCount) {
      scene.vfx.sfx.roleEffectsAudio.play('unavailable', 0.9, activeViewerId);
      setFeedback(
        item.minTargets === item.requiredTargets
          ? `Cần chọn đúng ${item.requiredTargets} mục tiêu hợp lệ.`
          : `Cần chọn từ ${item.minTargets} đến ${item.requiredTargets} mục tiêu hợp lệ.`,
        'err'
      );
      render();
      return false;
    }

    const [target] = selectedTargetIds;
    const command: MatchCommand =
      item.serverAction === 'vote'
        ? { cmd: 'vote', target }
        : item.serverAction === 'hunter_shoot'
          ? { cmd: 'hunter', target }
          : item.serverAction === 'chief_appoint'
            ? { cmd: 'chief', target }
            : { cmd: 'act', action: item.serverAction, targets: [...selectedTargetIds] };
    pendingSubmit = true;
    let ok = true;
    engine.run(activeViewerId, command, (res) => {
      ok = finishSkill(item, res);
    });
    // Waiting for the server: lock the buttons meanwhile
    if (pendingSubmit) render();
    return ok;
  };

  const finishSkill = (item: RoleSkillMenuItem, res: ActionValidationResult): boolean => {
    pendingSubmit = false;
    if (!res.ok) {
      scene.vfx.sfx.roleEffectsAudio.play('unavailable', 0.9, activeViewerId);
      setFeedback(res.error ?? 'Máy chủ từ chối hành động.', 'err');
      render();
      return false;
    }

    const submittedSkillId = item.skillId;
    cancelTargeting();

    // Strictly local gradual vision-opening effect ONLY for Little Girl!
    if (submittedSkillId === 'little_girl_peek') {
      const updatedView = engine.getClientView(activeViewerId);
      const latestPeek = updatedView.littleGirlPeekResults.at(-1);
      if (latestPeek) {
        const suspectNames = namesOf(updatedView, latestPeek.suspectIds);
        peekOverlay.showForAuthorizedViewer({
          viewerId: activeViewerId,
          ownerId: activeViewerId,
          nightNumber: latestPeek.night,
          suspectNames,
          detectedByWolves: latestPeek.detectedByWolves,
          reducedMotion: reducedMotionEnabled,
        });
        setFeedback(
          `👀 Ma Sói là ${suspectNames.join(' hoặc ')}.${latestPeek.detectedByWolves ? ' Bạn đã bị bắt gặp!' : ''}`,
          latestPeek.detectedByWolves ? 'err' : 'ok'
        );
      }
    } else {
      const seen = submittedSkillId === 'seer_inspect' ? engine.getClientView(activeViewerId).seerResults.at(-1) : null;
      if (seen) {
        const [name] = namesOf(engine.getClientView(activeViewerId), [seen.targetId]);
        setFeedback(`${name}: ${seen.isWerewolfFaction ? 'PHE MA SÓI' : 'không phải Ma Sói'}. Chỉ bạn thấy.`, seen.isWerewolfFaction ? 'err' : 'ok');
      } else {
        setFeedback(`✓ Đã ghi nhận "${item.labelVi}".`, 'ok');
      }
    }

    render();
    dispatchAuthorizedEvents(activeViewerId);
    onStateChanged?.();
    return true;
  };

  const skipSkillById = (skillId: RoleMenuSkillId): boolean => {
    const view = engine.getClientView(activeViewerId);
    const items = buildRoleSkillMenuItems(view, getRuleHints());
    const item = items.find((i) => i.skillId === skillId);
    if (!item || !item.canSkip) {
      scene.vfx.sfx.roleEffectsAudio.play('unavailable', 0.85, activeViewerId);
      setFeedback('Kỹ năng này không thể bỏ qua theo luật hiện tại.', 'err');
      render();
      return false;
    }

    if (pendingSubmit) return false;
    const command: MatchCommand =
      item.serverAction === 'hunter_shoot'
        ? { cmd: 'hunter', target: null }
        : item.serverAction === 'chief_appoint'
          ? { cmd: 'chief', target: null }
          : { cmd: 'skip', action: item.serverAction };
    pendingSubmit = true;
    let ok = true;
    engine.run(activeViewerId, command, (res) => {
      ok = finishSkip(item, res);
    });
    if (pendingSubmit) render();
    return ok;
  };

  const finishSkip = (item: RoleSkillMenuItem, res: ActionValidationResult): boolean => {
    pendingSubmit = false;
    if (!res.ok) {
      scene.vfx.sfx.roleEffectsAudio.play('unavailable', 0.85, activeViewerId);
      setFeedback(res.error ?? 'Không thể bỏ qua kỹ năng này.', 'err');
      render();
      return false;
    }

    cancelTargeting();
    scene.vfx.sfx.roleEffectsAudio.play('target_select', 0.65, activeViewerId);
    setFeedback(`⏭ Đã bỏ qua "${item.labelVi}" — không tiêu hao lượt/vật phẩm.`, 'info');
    render();
    onStateChanged?.();
    return true;
  };

  const resolveNightPhase = (): { eliminatedIds: string[] } => {
    cancelTargeting();
    peekOverlay.hideImmediate();
    scene.roleSkillVfx.clearAll();
    const res = engine.resolveNight();
    setFeedback(
      res.eliminatedIds.length > 0
        ? `🌅 Bình minh lên! ${res.eliminatedIds.length} người đã rời làng.`
        : '🌅 Bình minh lên! Đêm qua bình yên, không ai bị loại.',
      'info'
    );
    render();
    dispatchAuthorizedEvents(activeViewerId);
    onStateChanged?.();
    return res;
  };

  const startDayVotePhase = () => {
    cancelTargeting();
    peekOverlay.hideImmediate();
    scene.judgmentScene.cancel();
    engine.beginDayVote();
    setFeedback('🗳️ Pha bỏ phiếu ban ngày mở! Chọn người bạn nghi ngờ.', 'info');
    render();
    onStateChanged?.();
  };

  const startNextNightPhase = () => {
    cancelTargeting();
    peekOverlay.hideImmediate();
    scene.roleSkillVfx.clearAll();
    if (engine.getPhase() === 'DAY_VOTE') {
      const res = engine.resolveDayVote(Date.now());
      const ev = res.judgmentEvent;
      if (ev && ev.outcome === 'eliminated' && ev.eliminated.length > 0) {
        getDedup(activeViewerId).markExistingSeen(
          engine
            .getAuthorizedAnimationEvents(activeViewerId)
            .filter((ae) => ae.skillEffectId === 'public_spirit')
        );
        scene.judgmentScene.handleServerEvent(ev, {
          viewerId: activeViewerId,
          onComplete: () => {
            render();
            onStateChanged?.();
          },
        });
        scene.network.sendPublicJudgment(ev);
      }
      dispatchAuthorizedEvents(activeViewerId);
    } else {
      scene.judgmentScene.cancel();
      engine.beginNight();
    }
    setFeedback('🌙 Màn đêm buông xuống. Các vai trò bí mật thức dậy...', 'info');
    render();
    onStateChanged?.();
  };

  const setActiveViewer = (viewerId: string, playUnlockCue = false) => {
    if (activeViewerId !== viewerId) {
      cancelTargeting();
      peekOverlay.hideImmediate();
      scene.roleSkillVfx.clearAll();
      activeViewerId = viewerId;
      feedbackText = '';
      // Mark already-completed past events as seen so switching perspective never replays old round SFX/VFX
      getDedup(viewerId).markExistingSeen(engine.getAuthorizedAnimationEvents(viewerId));
      refresh({ playUnlockCue });
      // Perspective change also re-derives chat/voice channel (living village vs spirit channel).
      onStateChanged?.();
      return;
    }
    refresh({ playUnlockCue });
  };

  const startInteractiveDemoMatch = (localRole: RoleId = 'witch') => {
    cancelTargeting();
    peekOverlay.hideImmediate();
    scene.judgmentScene.cancel();
    scene.roleSkillVfx.clearAll();
    deduplicators.clear();
    activeViewerId = scene.player.playerId;

    const localGender = scene.player.characterId === 'female' ? ('female' as const) : ('male' as const);
    const assignChief = localRole === 'village_chief';
    const assignLovers = localRole === 'lovers';
    const effectiveBaseRole: RoleId =
      localRole === 'village_chief' || localRole === 'lovers' ? 'villager' : localRole;

    const fallback = (role: RoleId): RoleId => (effectiveBaseRole === role ? 'villager' : role);
    const participants: Array<{
      playerId: string;
      displayName: string;
      roleId: RoleId;
      gender: 'male' | 'female';
      isVillageChief?: boolean;
    }> = [
      {
        playerId: scene.player.playerId,
        displayName: 'Bạn (You)',
        roleId: effectiveBaseRole,
        gender: localGender,
        isVillageChief: assignChief,
      },
      { playerId: 'sim_wolf', displayName: 'Minh', roleId: fallback('werewolf'), gender: 'male' },
      { playerId: 'sim_ww', displayName: 'Phong', roleId: fallback('white_wolf'), gender: 'male' },
      { playerId: 'sim_guard', displayName: 'Lan', roleId: fallback('guard'), gender: 'female' },
      { playerId: 'sim_seer', displayName: 'An', roleId: fallback('seer'), gender: 'female' },
      { playerId: 'sim_cupid', displayName: 'Hùng', roleId: fallback('cupid'), gender: 'male' },
      { playerId: 'sim_hunter', displayName: 'Vy', roleId: fallback('hunter'), gender: 'female' },
      { playerId: 'sim_witch', displayName: 'Nam', roleId: fallback('witch'), gender: 'male' },
      { playerId: 'sim_lg', displayName: 'Linh', roleId: fallback('little_girl'), gender: 'female' },
      { playerId: 'sim_piper', displayName: 'Khoa', roleId: fallback('pied_piper'), gender: 'male' },
      { playerId: 'sim_elder', displayName: 'Dũng', roleId: fallback('elder'), gender: 'male' },
      { playerId: 'sim_villager', displayName: 'Hà', roleId: 'villager', gender: 'female' },
    ];
    engine.startMatch(participants);
    for (const p of participants) {
      engine.confirmRoleReveal(p.playerId);
    }
    if (assignLovers) {
      engine.setLoversForLab(scene.player.playerId, 'sim_wolf');
    }
    engine.beginNight();
    setFeedback(`🌙 Đêm 1 bắt đầu! Vai trò: ${ROLE_DEFINITIONS[localRole].nameVi}.`, 'info');
    refresh({ playUnlockCue: true });
    onStateChanged?.();
  };

  // ---------------------------------------------------------------------------
  // AGROU Skill HUD V2: wooden skill panel (private) · public toast · host bar
  // ---------------------------------------------------------------------------
  let journalOpen = false;
  let journalSeenKey = '';
  let journalSeen = 0;
  let holding = false;
  let holdTimer: number | null = null;
  let lastPublicKey = '';
  let toastTimer: number | null = null;

  const publicToast = document.createElement('div');
  publicToast.className = 'shv2-public-toast hidden';
  publicToast.id = 'shv2-public-toast';
  publicToast.setAttribute('role', 'status');
  publicToast.setAttribute('aria-live', 'polite');
  root.appendChild(publicToast);

  const hostBar = document.createElement('div');
  hostBar.className = 'shv2-host hidden';
  hostBar.id = 'shv2-host';
  root.appendChild(hostBar);

  // Never let clicks/touches on the HUD fall through to the game map.
  for (const el of [container, hostBar]) {
    el.addEventListener('pointerdown', (e) => e.stopPropagation());
  }

  /** Public announcements (dawn, night, hanging) live in their own toast, never in the journal. */
  const showPublicAnnouncement = (view: ClientMatchStateView) => {
    const key = `${view.matchId}:${view.publicLog.length}`;
    if (key === lastPublicKey) return;
    lastPublicKey = key;
    const text = view.publicLog.at(-1);
    if (!text) return;
    if (text.includes('được bầu làm Trưởng Làng') || text.includes('được trao lại chức Trưởng Làng')) {
      dtlAudio.playPhase('mayor_elected');
    }
    publicToast.textContent = text;
    publicToast.classList.remove('hidden');
    if (toastTimer !== null) window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => publicToast.classList.add('hidden'), 5200);
  };

  const endPeekHold = (reason?: string) => {
    if (!holding) return;
    holding = false;
    if (holdTimer !== null) {
      window.clearTimeout(holdTimer);
      holdTimer = null;
    }
    peekOverlay.hideImmediate();
    if (reason) setFeedback(reason, 'info');
    render();
    onStateChanged?.();
  };

  /** Press-and-hold: the server authorizes the peek on press; releasing stops the view at once. */
  const beginPeekHold = (): boolean => {
    if (holding || pendingSubmit) return false;
    const view = engine.getClientView(activeViewerId);
    const item = buildRoleSkillMenuItems(view, getRuleHints()).find(
      (i) => i.skillId === 'little_girl_peek' && i.enabled
    );
    if (!item) return false;
    holding = true;
    engine.run(activeViewerId, { cmd: 'act', action: 'little_girl_peek', targets: [] }, (res) => {
      if (!res.ok) {
        scene.vfx.sfx.roleEffectsAudio.play('unavailable', 0.9, activeViewerId);
        endPeekHold();
        setFeedback(res.error ?? 'Máy chủ chưa cho phép nhìn trộm.', 'err');
        render();
        return;
      }
      // Let go before the answer came: the result still waits in the private journal
      if (!holding) return;
      const now = engine.getClientView(activeViewerId);
      const latest = now.littleGirlPeekResults.at(-1);
      if (latest) {
        peekOverlay.showForAuthorizedViewer({
          viewerId: activeViewerId,
          ownerId: activeViewerId,
          nightNumber: latest.night,
          suspectNames: namesOf(now, latest.suspectIds),
          detectedByWolves: latest.detectedByWolves,
          reducedMotion: reducedMotionEnabled,
          persistUntilClosed: true,
        });
      }
      dispatchAuthorizedEvents(activeViewerId);
    });
    if (!holding) return false;
    // The peek window is capped: the view closes by itself after 6s even if still held.
    holdTimer = window.setTimeout(() => endPeekHold('Hết thời gian quan sát.'), 6000);
    const primary = container.querySelector<HTMLButtonElement>('[data-shv2-primary]');
    if (primary) {
      primary.classList.add('holding');
      primary.textContent = 'Đang nhìn trộm · Thả để dừng';
    }
    return true;
  };

  window.addEventListener('blur', () => endPeekHold());
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) endPeekHold();
  });

  let paintHostBar: ((bar: HTMLElement) => void) | null = null;

  /** Host / phase controls stay outside the player's skill panel. */
  const renderHostBar = (view: ClientMatchStateView) => {
    const inMatch = !engine.isOnline && (paintHostBar !== null || isDevToolsEnabled()) && Boolean(view.selfRole) && view.phase !== 'LOBBY' && view.phase !== 'DAY_VOTE';
    hostBar.classList.toggle('hidden', !inMatch);
    if (!inMatch) return;
    if (paintHostBar) {
      paintHostBar(hostBar);
      return;
    }
    const dev = isDevToolsEnabled();
    hostBar.innerHTML = `
      <span class="shv2-host-label">Quản trò</span>
      ${
        view.phase === 'NIGHT' && view.strictNightTurnOrder
          ? `<button type="button" class="shv2-host-btn" id="rfx-next-night-step">▶ ${view.nightStep ? NIGHT_STEP_LABELS_VI[view.nightStep] : 'Bước đêm'}</button>`
          : ''
      }
      ${
        view.phase === 'NIGHT'
          ? '<button type="button" class="shv2-host-btn" id="rfx-resolve-night">Kết thúc đêm</button>'
          : view.phase === 'DAY_DISCUSSION'
            ? '<button type="button" class="shv2-host-btn" id="rfx-start-vote">Mở biểu quyết</button>'
            : view.phase === 'CHIEF_SUCCESSION'
              ? '<button type="button" class="shv2-host-btn" id="rfx-vacate-chief">Để trống chức Trưởng Làng</button>'
              : ''
      }
      ${
        dev
          ? `<select id="rfx-viewer-select" class="shv2-host-select" aria-label="Góc nhìn người chơi (dev)">
              ${view.players
                .map(
                  (p) =>
                    `<option value="${p.playerId}" ${p.playerId === activeViewerId ? 'selected' : ''}>${p.displayName}${p.isAlive ? '' : ' (rời làng)'}</option>`
                )
                .join('')}
            </select>`
          : ''
      }
      <label class="shv2-host-rm"><input type="checkbox" id="rfx-reduced-motion" ${reducedMotionEnabled ? 'checked' : ''} /> Giảm chuyển động</label>`;

    hostBar.querySelector('#rfx-viewer-select')?.addEventListener('change', (e) => {
      setActiveViewer((e.target as HTMLSelectElement).value, true);
    });
    hostBar.querySelector('#rfx-next-night-step')?.addEventListener('click', () => {
      cancelTargeting();
      engine.advanceNightStep();
      feedbackText = '';
      render();
      onStateChanged?.();
    });
    hostBar.querySelector('#rfx-resolve-night')?.addEventListener('click', () => resolveNightPhase());
    hostBar.querySelector('#rfx-vacate-chief')?.addEventListener('click', () => {
      if (view.pendingChiefId) engine.skipChiefSuccession(view.pendingChiefId);
      render();
      onStateChanged?.();
    });
    hostBar.querySelector('#rfx-start-vote')?.addEventListener('click', () => startDayVotePhase());
    hostBar.querySelector('#rfx-reduced-motion')?.addEventListener('change', (e) => {
      reducedMotionEnabled = (e.target as HTMLInputElement).checked;
      scene.setReducedMotion(reducedMotionEnabled);
      onStateChanged?.();
    });
  };

  const render = () => {
    const view = engine.getClientView(activeViewerId);
    showPublicAnnouncement(view);
    // Every phase, votes included: the title is public once announced and gone with its holder
    scene.setPublicChief(
      view.phase === 'LOBBY' ? null : (view.players.find((p) => p.isAlive && p.isVillageChief)?.playerId ?? null)
    );

    // Phase change or death: drop stale selection, hold and pending state.
    if (view.phase !== lastPhase || !view.selfIsAlive) {
      const lastActWindow = isLastActWindow(view);
      if (view.phase !== lastPhase) feedbackText = '';
      lastPhase = view.phase;
      if (holding) {
        endPeekHold();
        return;
      }
      if (activeSkillId && !lastActWindow) cancelTargeting();
    }
    // While the Little Girl holds the button, keep the DOM (and pointer capture) intact.
    if (holding) return;

    renderHostBar(view);

    const shouldShow =
      Boolean(view.selfRole) &&
      view.phase !== 'LOBBY' &&
      view.phase !== 'ROLE_REVEAL' &&
      view.phase !== 'DAY_VOTE' &&
      view.phase !== 'GAME_OVER';

    if (!shouldShow) {
      container.classList.add('hidden');
      peekOverlay.syncViewerAndPhase(activeViewerId, view.phase);
      if (view.phase !== 'DAY_VOTE') {
        syncWorldStage(view);
      } else {
        scene.roleSkillVfx.clearTargetSelectionHighlights();
      }
      return;
    }

    const items = buildRoleSkillMenuItems(view, getRuleHints());
    // Focus the first server-enabled action so targets can be picked on the map right away.
    const focused = currentSkill(items, activeSkillId);
    if (focused && focused.skillId !== activeSkillId) {
      activeSkillId = focused.skillId;
      selectedTargetIds = [];
      scene.clearLocalPointTarget('skill');
    } else if (!focused && activeSkillId) {
      cancelTargeting();
    }

    container.classList.remove('hidden');
    syncWorldStage(view);

    const journalKey = `${view.matchId}:${activeViewerId}`;
    if (journalKey !== journalSeenKey) {
      journalSeenKey = journalKey;
      journalSeen = 0;
      journalOpen = false;
    }
    if (journalOpen) journalSeen = buildPrivateJournal(view).length;
    const status = deriveSkillHudStatus(view, items, { pending: pendingSubmit, holding });

    const candidates = activeSkillId ? getValidTargetsForSkill(view, activeSkillId) : [];
    container.dataset.status = status;
    container.innerHTML = renderSkillHudV2(view, items, candidates, {
      activeSkillId,
      selectedTargetIds,
      pending: pendingSubmit,
      holding,
      journalOpen,
      journalSeen,
      notice: feedbackText ? { text: feedbackText, kind: feedbackKind } : null,
    });

    container.querySelectorAll<HTMLButtonElement>('[data-shv2-skill]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const sid = btn.dataset.shv2Skill as RoleMenuSkillId;
        if (sid !== activeSkillId) selectSkillById(sid);
      });
    });
    container.querySelector('[data-shv2-clear]')?.addEventListener('click', () => {
      selectedTargetIds = [];
      scene.clearLocalPointTarget('skill');
      feedbackText = '';
      render();
    });
    container
      .querySelector<HTMLSelectElement>('[data-shv2-target-select]')
      ?.addEventListener('change', (e) => {
        const id = (e.target as HTMLSelectElement).value;
        if (id) pickTargetById(id);
      });
    container.querySelectorAll<HTMLButtonElement>('[data-shv2-skip]').forEach((btn) => {
      btn.addEventListener('click', () => skipSkillById(btn.dataset.shv2Skip as RoleMenuSkillId));
    });
    container.querySelector('[data-shv2-journal]')?.addEventListener('click', () => {
      journalOpen = !journalOpen;
      render();
    });

    const primary = container.querySelector<HTMLButtonElement>('[data-shv2-primary]');
    if (primary?.dataset.shv2Primary === 'hold') {
      const stopMsg = 'Đã dừng nhìn trộm. Kết quả lưu trong nhật ký riêng.';
      primary.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        if (beginPeekHold()) primary.setPointerCapture?.(e.pointerId);
      });
      for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
        primary.addEventListener(ev, () => endPeekHold(stopMsg));
      }
      primary.addEventListener('keydown', (e) => {
        if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) {
          e.preventDefault();
          beginPeekHold();
        }
      });
      primary.addEventListener('keyup', (e) => {
        if (e.key === ' ' || e.key === 'Enter') {
          e.preventDefault();
          endPeekHold(stopMsg);
        }
      });
    } else {
      primary?.addEventListener('click', () => confirmSelectedSkill());
    }
  };

  const refresh = (opts?: { playUnlockCue?: boolean }) => {
    const view = engine.getClientView(activeViewerId);
    const roleKey = `${view.matchId}:${activeViewerId}:${view.selfRole ?? 'none'}`;
    if (opts?.playUnlockCue && view.selfRole && roleKey !== lastRoleKey) {
      lastRoleKey = roleKey;
      scene.vfx.sfx.roleEffectsAudio.play('role_unlock', 0.82, activeViewerId);
    }
    render();
  };

  const controller: RoleSkillMenuController = {
    refresh,
    setActiveViewer,
    getActiveViewerId: () => activeViewerId,
    cancelTargeting,
    isSkillTargetingActive: () => activeSkillId !== null,
    getTargeting: () => {
      if (!activeSkillId || activeSkillId === 'little_girl_peek' || pendingSubmit) return null;
      const candidates = getValidTargetsForSkill(engine.getClientView(activeViewerId), activeSkillId);
      return { valid: candidates.filter((c) => c.valid).map((c) => c.playerId), selected: [...selectedTargetIds] };
    },
    startInteractiveDemoMatch,
    selectSkillById,
    pickTargetById,
    confirmSelectedSkill,
    skipSkillById,
    resolveNightPhase,
    startDayVotePhase,
    startNextNightPhase,
    getLittleGirlPeekOverlay: () => peekOverlay,
    playNewEvents: () => dispatchAuthorizedEvents(activeViewerId),
    setHostBarContent: (paint) => {
      paintHostBar = paint;
      hostBar.innerHTML = '';
      render();
    },
    isOpen: () => !container.classList.contains('hidden'),
    canAct: () => {
      const view = engine.getClientView(activeViewerId);
      return view.phase !== 'DAY_VOTE' && buildRoleSkillMenuItems(view, getRuleHints()).some((i) => i.enabled);
    },
    markEventsSeen: () => getDedup(activeViewerId).markExistingSeen(engine.getAuthorizedAnimationEvents(activeViewerId)),
  };

  exposeForDev('__ROLE_SKILL_MENU__', controller);
  exposeForDev('__WEREWOLF_ENGINE__', engine);

  return controller;
}
