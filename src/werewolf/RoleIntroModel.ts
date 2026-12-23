import { ALL_ROLE_IDS, RoleId, getRoleDefinition } from './RoleDefinitions';
import { DEFAULT_WEREWOLF_RULES, WerewolfRulesConfig } from './WerewolfRules';
import type { ClientMatchStateView } from './WerewolfServerEngine';

export const ROLE_INTRO_ASSET_BASE = '/assets/role-intro-v1';

export type RoleIntroFactionKey = 'village' | 'wolf' | 'neutral';

export interface RoleIntroAssetSpec {
  roleId: RoleId;
  vendorId: string;
  cardFile: string;
  iconFile: string;
}

/**
 * Authoritative mapping between live backend `RoleId` values and the supplied
 * `DTL_Role_Intro_V1` artwork assets in `public/assets/role-intro-v1/`.
 */
export const ROLE_INTRO_ASSET_MAP: Readonly<Record<RoleId, RoleIntroAssetSpec>> = Object.freeze({
  villager: { roleId: 'villager', vendorId: 'villager', cardFile: 'villager.png', iconFile: 'vote_token.png' },
  seer: { roleId: 'seer', vendorId: 'seer', cardFile: 'seer.png', iconFile: 'seer_orb.png' },
  guard: { roleId: 'guard', vendorId: 'guard', cardFile: 'guard.png', iconFile: 'guardian_shield.png' },
  witch: { roleId: 'witch', vendorId: 'witch', cardFile: 'witch.png', iconFile: 'heal_potion.png' },
  hunter: { roleId: 'hunter', vendorId: 'hunter', cardFile: 'hunter.png', iconFile: 'hunter_bow.png' },
  cupid: { roleId: 'cupid', vendorId: 'cupid', cardFile: 'cupid.png', iconFile: 'cupid_charm.png' },
  little_girl: { roleId: 'little_girl', vendorId: 'girl', cardFile: 'girl.png', iconFile: 'peek_eye.png' },
  elder: { roleId: 'elder', vendorId: 'elder', cardFile: 'elder.png', iconFile: 'elder_staff.png' },
  village_chief: { roleId: 'village_chief', vendorId: 'mayor', cardFile: 'mayor.png', iconFile: 'vote_token.png' },
  werewolf: { roleId: 'werewolf', vendorId: 'wolf', cardFile: 'wolf.png', iconFile: 'wolf_token.png' },
  white_wolf: { roleId: 'white_wolf', vendorId: 'whitewolf', cardFile: 'whitewolf.png', iconFile: 'white_wolf.png' },
  lovers: { roleId: 'lovers', vendorId: 'couple', cardFile: 'couple.png', iconFile: 'cupid_charm.png' },
  tanner: { roleId: 'tanner', vendorId: 'jester', cardFile: 'jester.png', iconFile: 'spirit_charm.png' },
  pied_piper: { roleId: 'pied_piper', vendorId: 'piper', cardFile: 'piper.png', iconFile: 'magic_flute.png' },
});

const VENDOR_ID_TO_ROLE_ID: Readonly<Record<string, RoleId>> = Object.freeze(
  Object.fromEntries(
    ALL_ROLE_IDS.map((roleId) => [ROLE_INTRO_ASSET_MAP[roleId].vendorId, roleId])
  ) as Record<string, RoleId>
);

export const ROLE_INTRO_UI_ICONS = Object.freeze({
  close: `${ROLE_INTRO_ASSET_BASE}/icons/close.png`,
  check: `${ROLE_INTRO_ASSET_BASE}/icons/check.png`,
  info: `${ROLE_INTRO_ASSET_BASE}/icons/info.png`,
  buttonGold: `${ROLE_INTRO_ASSET_BASE}/button-gold.png`,
  buttonWood: `${ROLE_INTRO_ASSET_BASE}/button-wood.png`,
});

export const ROLE_INTRO_FACTION_THEME: Readonly<
  Record<RoleIntroFactionKey, { nameVi: string; iconUrl: string; color: string }>
> = Object.freeze({
  village: {
    nameVi: 'Phe Dân Làng',
    iconUrl: `${ROLE_INTRO_ASSET_BASE}/icons/village.png`,
    color: '#8fd5a6',
  },
  wolf: {
    nameVi: 'Phe Ma Sói',
    iconUrl: `${ROLE_INTRO_ASSET_BASE}/icons/wolf.png`,
    color: '#ff9e91',
  },
  neutral: {
    nameVi: 'Mục tiêu riêng',
    iconUrl: `${ROLE_INTRO_ASSET_BASE}/icons/neutral.png`,
    color: '#d6aedf',
  },
});

export function isValidRoleId(value: unknown): value is RoleId {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(ROLE_INTRO_ASSET_MAP, value);
}

/** Resolves either a live `RoleId` or a vendor catalog id (`girl`, `mayor`, `wolf`, etc.). */
export function resolveRoleId(id: string): RoleId | null {
  if (isValidRoleId(id)) return id;
  return VENDOR_ID_TO_ROLE_ID[id] ?? null;
}

export function getRoleIntroCardUrl(roleId: RoleId): string {
  return `${ROLE_INTRO_ASSET_BASE}/cards/${ROLE_INTRO_ASSET_MAP[roleId].cardFile}`;
}

export function getRoleIntroSkillIconUrl(roleId: RoleId): string {
  return `${ROLE_INTRO_ASSET_BASE}/icons/${ROLE_INTRO_ASSET_MAP[roleId].iconFile}`;
}

export interface SupplementalStatusNote {
  kind: 'lovers' | 'village_chief';
  titleVi: string;
  iconUrl: string;
  bodyVi: string;
}

export interface RoleIntroContent {
  roleId: RoleId;
  nameVi: string;
  factionKey: RoleIntroFactionKey;
  factionLabelVi: string;
  factionIconUrl: string;
  factionColor: string;
  cardUrl: string;
  skillIconUrl: string;
  skillNameVi: string;
  timingVi: string;
  summaryVi: string;
  stepsVi: [string, string, string];
  winVi: string;
  tipVi: string;
  supplements: SupplementalStatusNote[];
  eliminatedNoticeVi: string | null;
}

export interface RoleIntroContext {
  isAlive?: boolean;
  isVillageChief?: boolean;
  loverPartnerName?: string | null;
  loverIsMixedFaction?: boolean;
  villagerPowersDisabled?: boolean;
}

/**
 * Builds rule-reconciled Vietnamese Role Intro copy for all 14 DTL roles directly from
 * authoritative `WerewolfRulesConfig` and optional per-viewer live status context.
 *
 * Pure presentation helper — never mutates match state or decides win outcomes.
 */
export function buildRoleIntroContent(
  roleId: RoleId,
  rules: WerewolfRulesConfig = DEFAULT_WEREWOLF_RULES,
  context: RoleIntroContext = {}
): RoleIntroContent {
  const cardUrl = getRoleIntroCardUrl(roleId);
  const skillIconUrl = getRoleIntroSkillIconUrl(roleId);

  let nameVi = getRoleDefinition(roleId).nameVi;
  let factionKey: RoleIntroFactionKey = 'village';
  let factionLabelOverride: string | null = null;
  let skillNameVi = '';
  let timingVi = '';
  let summaryVi = '';
  let stepsVi: [string, string, string] = ['', '', ''];
  let winVi = '';
  let tipVi = '';

  switch (roleId) {
    case 'villager':
      nameVi = 'Dân Làng';
      factionKey = 'village';
      skillNameVi = 'Suy luận và biểu quyết';
      timingVi = 'Ban ngày · Thảo luận & bỏ phiếu';
      summaryVi = 'Lắng nghe lời khai, tìm dấu hiệu đáng ngờ và cùng dân làng bỏ phiếu loại bỏ Ma Sói.';
      stepsVi = [
        'Thảo luận và trao đổi thông tin với những người còn sống vào ban ngày.',
        'Khi mở pha bỏ phiếu ẩn danh, chọn người bạn nghi ngờ là Ma Sói.',
        'Bạn không có kỹ năng chủ động vào ban đêm; hãy quan sát hành vi của mọi người.',
      ];
      winVi = 'Cùng Phe Dân Làng tiêu diệt toàn bộ Ma Sói và vượt qua các mối đe dọa trung lập.';
      tipVi = 'Đừng vội tin một lời tự nhận vai — hãy đối chiếu lập luận và nhịp bỏ phiếu.';
      break;

    case 'seer':
      nameVi = 'Tiên Tri';
      factionKey = 'village';
      skillNameVi = 'Quả cầu tiên tri';
      timingVi = 'Ban đêm · Lượt Tiên Tri';
      summaryVi = 'Mỗi đêm, bạn chọn một người còn sống để soi xem họ thuộc Phe Ma Sói hay không.';
      stepsVi = [
        'Chờ đến lượt Tiên Tri trong ban đêm.',
        'Chọn một người chơi khác còn sống rồi bấm xác nhận để soi.',
        'Đọc kết quả riêng máy chủ trả về (Sói Trắng cũng hiện là Phe Ma Sói).',
      ];
      winVi = 'Cùng Phe Dân Làng tìm và loại bỏ toàn bộ Ma Sói cùng các mối đe dọa khác.';
      tipVi =
        rules.elderVillageKillPenalty === 'lose_powers'
          ? 'Thông tin soi chỉ mình bạn thấy. Lưu ý: nếu Già Làng chết bởi phe Dân, kỹ năng Tiên Tri sẽ bị vô hiệu hóa.'
          : 'Thông tin soi chỉ mình bạn được thấy. Hãy chọn thời điểm chia sẻ thật khéo.';
      break;

    case 'guard': {
      nameVi = 'Bảo Vệ';
      factionKey = 'village';
      skillNameVi = 'Lá chắn hộ mệnh';
      timingVi = 'Ban đêm · Lượt Bảo Vệ';
      const selfRule = rules.guardCanProtectSelf
        ? 'Có thể tự bảo vệ bản thân.'
        : 'Không thể tự bảo vệ bản thân.';
      const consecRule = rules.guardNoConsecutiveSameTarget
        ? 'Không được bảo vệ cùng một người trong 2 đêm liên tiếp.'
        : 'Có thể bảo vệ lại cùng một mục tiêu ở đêm kế tiếp.';
      summaryVi = `Mỗi đêm, bạn dựng khiên bảo vệ một người khỏi đòn cắn của đàn Ma Sói. ${selfRule}`;
      stepsVi = [
        'Chờ đến lượt Bảo Vệ vào ban đêm.',
        `Chọn một người chơi còn sống hợp lệ và xác nhận (${consecRule})`,
        'Có thể bỏ qua nếu cần; khiên chỉ chặn đòn cắn của Sói, không chặn Bình Độc Phù Thủy.',
      ];
      winVi = 'Cùng Phe Dân Làng tiêu diệt toàn bộ Ma Sói bằng cách bảo vệ các vai trò chủ chốt.';
      tipVi = 'Dự đoán mục tiêu đàn Sói nhắm tới thay vì bảo vệ ngẫu nhiên; cẩn thận luật cấm bảo vệ 2 đêm liền.';
      break;
    }

    case 'witch':
      nameVi = 'Phù Thủy';
      factionKey = 'village';
      skillNameVi = 'Bình cứu & bình độc';
      timingVi = 'Ban đêm · Lượt Phù Thủy';
      summaryVi =
        'Bạn sở hữu 1 Bình Cứu (chỉ cứu nạn nhân bị đàn Sói cắn đêm đó) và 1 Bình Độc (loại bỏ 1 người bất kỳ), mỗi bình dùng 1 lần cả trận.';
      stepsVi = [
        'Chờ đến lượt Phù Thủy để xem nạn nhân đang bị đàn Sói nhắm tới (nếu có và còn Bình Cứu).',
        'Chọn dùng Bình Cứu cho nạn nhân đó, hoặc chọn 1 người còn sống để dùng Bình Độc.',
        'Bấm xác nhận hành động hoặc chọn Bỏ qua để giữ bình cho đêm sau.',
      ];
      winVi = 'Cùng Phe Dân Làng loại bỏ toàn bộ Ma Sói và các mối đe dọa độc lập.';
      tipVi =
        'Bình đã dùng không tự hồi. Bình Độc xuyên qua khiên Bảo Vệ và mạng phụ Già Làng, đồng thời ngăn Thợ Săn bắn trả.';
      break;

    case 'hunter': {
      nameVi = 'Thợ Săn';
      factionKey = 'village';
      skillNameVi = 'Phát bắn cuối cùng';
      timingVi = 'Khi bị loại · Lượt bắn trả';
      const skipNote = rules.hunterCanSkipShot
        ? 'Xác nhận phát bắn hoặc chọn Bỏ qua hạ cung; sau đó ván đấu tiếp tục.'
        : 'Bắt buộc chọn 1 mục tiêu và xác nhận phát bắn trước khi rời làng.';
      summaryVi =
        'Khi bị loại bởi Sói cắn, bỏ phiếu ban ngày hoặc chết theo người yêu, bạn được bắn kéo theo 1 người còn sống.';
      stepsVi = [
        'Khi còn sống, bạn tham gia thảo luận và bỏ phiếu ban ngày như bình thường.',
        'Nếu bị loại đúng điều kiện, máy chủ sẽ mở riêng lượt bắn cuối của Thợ Săn.',
        skipNote,
      ];
      winVi = 'Cùng Phe Dân Làng tiêu diệt toàn bộ Ma Sói.';
      tipVi =
        'Không thể bắn nếu bị hạ bằng Bình Độc của Phù Thủy hoặc khi năng lực Phe Dân đã bị vô hiệu hóa vì Già Làng.';
      break;
    }

    case 'cupid': {
      nameVi = 'Thần Tình Yêu';
      factionKey = 'village';
      skillNameVi = 'Mũi tên tình yêu';
      timingVi = 'Đêm đầu tiên · Chọn 2 người';
      const mandatoryText = rules.cupidMandatoryNight1
        ? 'Bắt buộc ghép đôi 2 người vào Đêm 1.'
        : 'Có thể ghép đôi 2 người hoặc bỏ qua vào Đêm 1.';
      summaryVi = `Chỉ hoạt động ở Đêm 1: ghép 2 người còn sống thành Cặp Đôi sống chết có nhau. ${mandatoryText}`;
      stepsVi = [
        'Chờ đến lượt Thần Tình Yêu ngay trong Đêm 1.',
        'Chọn 2 người chơi còn sống khác nhau để kết nối sợi dây tình yêu.',
        'Xác nhận ghép đôi. Từ Đêm 2 trở đi, bạn tham gia suy luận và bỏ phiếu cùng làng.',
      ];
      winVi =
        rules.loversMixedFactionSoloWin
          ? 'Cùng Phe Dân Làng tiêu diệt Ma Sói — trừ khi chính bạn được ghép thành Cặp Đôi khác phe thì phải sống sót cùng nửa kia đến cuối cùng.'
          : 'Cùng Phe Dân Làng tiêu diệt toàn bộ Ma Sói.';
      tipVi = 'Cặp Đôi biết nhau, không được bỏ phiếu cho nhau và nếu một người bị loại thì người kia lập tức chết theo.';
      break;
    }

    case 'little_girl': {
      nameVi = 'Cô Bé';
      factionKey = 'village';
      skillNameVi = 'Nhìn trộm';
      timingVi = 'Ban đêm · Khi Ma Sói thức';
      const riskPct = Math.round(rules.littleGirlPeekRiskChance * 100);
      summaryVi = `Khi đàn Ma Sói đang thức, bạn có thể nhìn trộm 1 lần mỗi đêm để nhận 2 cái tên (trong đó đúng 1 người là Sói), kèm rủi ro ${riskPct}% bị bắt gặp.`;
      stepsVi = [
        'Chờ đến đúng khung giờ Ma Sói thức để mở nút Nhìn trộm.',
        'Nhấn giữ nút Nhìn trộm trên bảng kỹ năng để mở dần tầm nhìn riêng của bạn.',
        'Thả nút để đóng tầm nhìn và xem lại 2 cái tên nghi vấn trong nhật ký riêng.',
      ];
      winVi = 'Cùng Phe Dân Làng suy luận và loại bỏ toàn bộ Ma Sói.';
      tipVi = `Cảnh báo: nếu bị đàn Sói bắt gặp (${riskPct}%), bạn sẽ chết thay nạn nhân đêm đó và không Bảo Vệ hay Phù Thủy nào cứu được.`;
      break;
    }

    case 'elder': {
      nameVi = 'Già Làng';
      factionKey = 'village';
      skillNameVi = 'Sức sống bền bỉ';
      timingVi = 'Nội tại · Không cần bấm kỹ năng';
      const totalBites = rules.elderExtraLives + 1;
      const penaltyText =
        rules.elderVillageKillPenalty === 'lose_powers'
          ? 'Nếu chết bởi treo cổ ban ngày, Bình Độc Phù Thủy hoặc đạn Thợ Săn, toàn bộ Phe Dân Làng sẽ mất kỹ năng đặc biệt!'
          : 'Các hình thức loại bỏ khác tuân theo luật phòng.';
      summaryVi = `Nội tại chống chịu: bạn sống sót qua ${rules.elderExtraLives} lần bị đàn Sói cắn đầu tiên và chỉ gục ở lần cắn thứ ${totalBites}.`;
      stepsVi = [
        'Tham gia thảo luận và bỏ phiếu ban ngày như mọi người chơi còn sống.',
        'Máy chủ tự trừ mạng phụ khi đàn Ma Sói tấn công bạn vào ban đêm.',
        'Tránh để bị dân làng treo cổ nhầm hoặc trúng Bình Độc / đạn Thợ Săn.',
      ];
      winVi = 'Cùng Phe Dân Làng tiêu diệt toàn bộ Ma Sói.';
      tipVi = `Mạng phụ không chống được Bình Độc hay đạn Thợ Săn. ${penaltyText}`;
      break;
    }

    case 'village_chief': {
      nameVi = 'Trưởng Làng';
      factionKey = 'village';
      factionLabelOverride = 'Danh Hiệu Đặc Biệt';
      skillNameVi = 'Quyền biểu quyết & kế nhiệm';
      timingVi = 'Ban ngày · Bỏ phiếu & khi bị loại';
      const tieNote = rules.villageChiefTieBreaker
        ? 'và có quyền quyết định phá hòa khi phiếu dẫn đầu bằng nhau.'
        : 'theo cấu hình phiếu bầu của phòng.';
      summaryVi = `Danh hiệu đi kèm vai trò gốc: phiếu bầu ban ngày của bạn được tính ×${rules.villageChiefVoteWeight} ${tieNote}`;
      stepsVi = [
        'Giữ nguyên mọi kỹ năng của vai trò gốc và thảo luận ban ngày cùng làng.',
        `Khi bỏ phiếu ẩn danh, lá phiếu của bạn tự động có trọng số ×${rules.villageChiefVoteWeight}.`,
        'Nếu bị loại, máy chủ mở lượt cuối để bạn chọn 1 người còn sống kế nhiệm (hoặc bỏ trống).',
      ];
      winVi = 'Thắng theo điều kiện chiến thắng của vai trò gốc mà bạn đang nắm giữ.';
      tipVi = 'Danh hiệu Trưởng Làng hiển thị công khai, nhưng người bạn bỏ phiếu cho vẫn được giữ kín hoàn toàn.';
      break;
    }

    case 'werewolf':
      nameVi = 'Ma Sói';
      factionKey = 'wolf';
      skillNameVi = 'Cùng đàn săn mồi';
      timingVi = 'Ban đêm · Lượt Ma Sói';
      summaryVi =
        'Bạn biết danh tính các đồng đội Sói. Mỗi đêm, cả đàn cùng bỏ phiếu chọn 1 nạn nhân không phải Sói để cắn.';
      stepsVi = [
        'Chờ đến lượt Ma Sói vào ban đêm và quan sát lựa chọn của đồng đội Sói.',
        'Chọn 1 người chơi còn sống không thuộc Phe Sói rồi xác nhận mục tiêu.',
        'Đàn Sói cần thống nhất đa số — nếu phiếu trong đàn bị hòa, đêm đó không ai bị cắn.',
      ];
      winVi =
        'Chiếm thế áp đảo khi số Sói sống lớn hơn hoặc bằng số người không phải Sói (nếu còn Sói Trắng độc lập hoặc Cặp Đôi khác phe thì phải loại hết họ).';
      tipVi = 'Ban ngày hãy hòa nhập như Dân Làng thật và thận trọng trước Tiên Tri, Bảo Vệ, Phù Thủy và Cô Bé.';
      break;

    case 'white_wolf': {
      nameVi = 'Sói Trắng';
      factionKey = 'wolf';
      factionLabelOverride = rules.whiteWolfSoloWin
        ? 'Phe Ma Sói · Thắng độc lập'
        : 'Phe Ma Sói';
      skillNameVi = 'Săn cùng đàn & Săn Sói riêng';
      timingVi = rules.whiteWolfEvenNightsOnly
        ? 'Ban đêm · Lượt Sói mỗi đêm & Đêm chẵn (2, 4, 6...)'
        : 'Ban đêm · Lượt Sói & Lượt săn riêng';
      const evenNote = rules.whiteWolfEvenNightsOnly
        ? 'vào các đêm chẵn (Đêm 2, 4, 6...)'
        : 'mỗi đêm';
      summaryVi = `Bạn có 2 kỹ năng riêng biệt: cắn nạn nhân cùng đàn Ma Sói mỗi đêm, và ${evenNote} có thể bí mật cắn thêm 1 Ma Sói khác.`;
      stepsVi = [
        'Mỗi đêm ở lượt Ma Sói, bỏ phiếu cắn 1 nạn nhân cùng đàn như Sói thường.',
        `Đến lượt riêng của Sói Trắng ${evenNote}, chọn 1 Ma Sói khác còn sống để cắn — hoặc bấm Bỏ qua.`,
        'Lượt săn riêng hoàn toàn bí mật với đàn Sói và máy chủ tự xác thực.',
      ];
      winVi = rules.whiteWolfSoloWin
        ? 'Thắng độc lập bằng cách trở thành người sống sót duy nhất cuối cùng trong ngôi làng!'
        : 'Cùng Phe Ma Sói chiếm áp đảo ngôi làng.';
      tipVi =
        'Trong khi bạn còn sống với luật thắng độc lập, đàn Sói chưa thể thắng áp đảo sớm — nhưng đàn Sói không biết ý định phản bội của bạn.';
      break;
    }

    case 'lovers':
      nameVi = 'Cặp Đôi';
      factionKey = 'neutral';
      factionLabelOverride = 'Trạng Thái Liên Kết';
      skillNameVi = 'Cùng chung số phận';
      timingVi = 'Nội tại · Liên kết từ Đêm 1';
      summaryVi =
        'Trạng thái bổ sung do Thần Tình Yêu tạo ra: hai người biết nhau là nửa kia, không thể bỏ phiếu cho nhau và sống chết có nhau.';
      stepsVi = [
        'Giữ nguyên toàn bộ kỹ năng của vai trò gốc của bạn trong suốt trận đấu.',
        'Bảo vệ nửa kia trong thảo luận và lưu ý hệ thống không cho phép 2 người bỏ phiếu cho nhau.',
        'Nếu một người bị loại vì bất kỳ nguyên nhân nào, người còn lại sẽ lập tức chết theo.',
      ];
      winVi = rules.loversMixedFactionSoloWin
        ? 'Nếu cùng phe, thắng theo phe gốc. Nếu khác phe (ví dụ Dân & Sói), hai bạn lập phe riêng và thắng khi là 2 người cuối cùng còn sống!'
        : 'Cùng nhau sống sót và giành chiến thắng theo phe gốc của hai bạn.';
      tipVi = 'Cặp Đôi là trạng thái đi kèm vai trò gốc, không thay thế kỹ năng ban đêm của bạn.';
      break;

    case 'tanner':
      nameVi = 'Thằng Ngố';
      factionKey = 'neutral';
      skillNameVi = 'Đánh lạc hướng';
      timingVi = 'Ban ngày · Pha biểu quyết';
      summaryVi =
        'Mục tiêu duy nhất của bạn là khiến dân làng nghi ngờ và bỏ phiếu treo cổ chính bạn vào ban ngày.';
      stepsVi = [
        'Tham gia thảo luận ban ngày như mọi người chơi còn sống.',
        'Tạo sự nghi ngờ khéo léo để làng dồn phiếu loại bạn trong pha Bỏ phiếu ban ngày.',
        'Nếu bị làng treo cổ thành công, máy chủ lập tức xác nhận chiến thắng riêng cho bạn.',
      ];
      winVi = 'Thắng ngay lập tức và độc lập nếu bị loại bởi cuộc bỏ phiếu treo cổ ban ngày.';
      tipVi = 'Bị Ma Sói cắn, trúng Bình Độc Phù Thủy hoặc bị Thợ Săn bắn vào ban đêm KHÔNG giúp bạn thắng.';
      break;

    case 'pied_piper': {
      nameVi = 'Kẻ Thổi Sáo';
      factionKey = 'neutral';
      skillNameVi = 'Giai điệu thôi miên';
      timingVi = 'Ban đêm · Lượt Thổi Sáo';
      const maxCharm = rules.piedPiperCharmPerNight;
      summaryVi = `Mỗi đêm, bạn chọn từ 1 đến ${maxCharm} người còn sống chưa bị thôi miên để đánh dấu chịu ảnh hưởng của tiếng sáo.`;
      stepsVi = [
        'Chờ đến lượt Kẻ Thổi Sáo vào ban đêm.',
        `Chọn từ 1 đến ${maxCharm} người chơi khác còn sống chưa bị thôi miên.`,
        'Xác nhận để máy chủ ghi nhận; người bị thôi miên vẫn giữ vai cũ và không biết bạn là ai.',
      ];
      winVi = 'Thắng ngay lập tức và độc lập khi toàn bộ người chơi còn sống khác trong làng đều đã bị thôi miên.';
      tipVi = 'Ưu tiên thôi miên những người có khả năng sống sót lâu; số người bị thôi miên hiện riêng trên bảng kỹ năng của bạn.';
      break;
    }
  }

  const factionTheme = ROLE_INTRO_FACTION_THEME[factionKey];
  const supplements: SupplementalStatusNote[] = [];

  if (context.loverPartnerName && roleId !== 'lovers') {
    supplements.push({
      kind: 'lovers',
      titleVi: `Trạng thái Cặp Đôi · Liên kết với ${context.loverPartnerName}`,
      iconUrl: `${ROLE_INTRO_ASSET_BASE}/icons/cupid_charm.png`,
      bodyVi: context.loverIsMixedFaction && rules.loversMixedFactionSoloWin
        ? `Bạn và ${context.loverPartnerName} thuộc hai phe khác nhau — hai bạn lập phe riêng và thắng khi là 2 người cuối cùng còn sống. Không thể bỏ phiếu cho nhau; một người chết, người kia chết theo.`
        : `Bạn và ${context.loverPartnerName} sống chết có nhau và không thể bỏ phiếu cho nhau. Kỹ năng vai gốc vẫn được giữ nguyên.`,
    });
  }

  if (context.isVillageChief && roleId !== 'village_chief') {
    supplements.push({
      kind: 'village_chief',
      titleVi: `Danh hiệu Trưởng Làng · Phiếu ×${rules.villageChiefVoteWeight}`,
      iconUrl: `${ROLE_INTRO_ASSET_BASE}/icons/vote_token.png`,
      bodyVi: rules.villageChiefTieBreaker
        ? `Phiếu bầu ban ngày của bạn tính ×${rules.villageChiefVoteWeight} và có quyền phá hòa. Khi bị loại, bạn được chọn người kế nhiệm.`
        : `Phiếu bầu ban ngày của bạn tính ×${rules.villageChiefVoteWeight}. Khi bị loại, bạn được chọn người kế nhiệm.`,
    });
  }

  const eliminatedNoticeVi =
    context.isAlive === false
      ? 'Bạn đã bị loại khỏi ván đấu · Chỉ xem lại thẻ vai của chính mình (kỹ năng đã khóa theo luật).'
      : context.villagerPowersDisabled && factionKey === 'village' && roleId !== 'villager'
        ? 'Lưu ý: Già Làng đã bị loại bởi phe Dân nên kỹ năng đặc biệt Phe Dân Làng đang bị vô hiệu hóa.'
        : null;

  return {
    roleId,
    nameVi,
    factionKey,
    factionLabelVi: factionLabelOverride ?? factionTheme.nameVi,
    factionIconUrl: factionTheme.iconUrl,
    factionColor: factionTheme.color,
    cardUrl,
    skillIconUrl,
    skillNameVi,
    timingVi,
    summaryVi,
    stepsVi,
    winVi,
    tipVi,
    supplements,
    eliminatedNoticeVi,
  };
}

/**
 * Builds Role Intro content strictly from the server-filtered `ClientMatchStateView` of the viewer.
 * Returns `null` if the viewer has no assigned role (e.g. unassigned spectator or lobby).
 */
export function buildRoleIntroContentFromView(
  view: ClientMatchStateView,
  rules: WerewolfRulesConfig = DEFAULT_WEREWOLF_RULES
): RoleIntroContent | null {
  if (!view.selfRole || !isValidRoleId(view.selfRole)) {
    return null;
  }

  let loverPartnerName: string | null = null;
  let loverIsMixedFaction = false;
  if (view.selfLoverPartnerId) {
    const partner = view.players.find((p) => p.playerId === view.selfLoverPartnerId);
    loverPartnerName = partner?.displayName ?? 'nửa kia';
    if (partner?.visibleRoleId) {
      loverIsMixedFaction =
        getRoleDefinition(partner.visibleRoleId).faction !== getRoleDefinition(view.selfRole).faction;
    }
  }

  return buildRoleIntroContent(view.selfRole, rules, {
    isAlive: view.selfIsAlive,
    isVillageChief: view.selfIsVillageChief,
    loverPartnerName,
    loverIsMixedFaction,
    villagerPowersDisabled: view.villagerPowersDisabled,
  });
}

// ============================================================================
// CLIENT PRESENTATION STATE MACHINE (keyed strictly by [playerId, matchId])
// ============================================================================

export interface RoleIntroStorageLike {
  getItem(key: string): string | null | undefined;
  setItem(key: string, value: string): void;
}

export interface PrivateRoleAssignment {
  playerId: string;
  matchId: string;
  roleId: RoleId;
  revision: number;
}

export interface RoleIntroStateSnapshot {
  playerId: string;
  matchId: string;
  role: RoleId | null;
  revision: number;
  open: boolean;
  seen: boolean;
  /** True when a valid higher revision updated an existing role to a different roleId */
  roleChanged: boolean;
}

export interface RoleIntroStateController {
  receive(message: Partial<PrivateRoleAssignment> | null | undefined): RoleIntroStateSnapshot;
  close(): RoleIntroStateSnapshot;
  reopen(): RoleIntroStateSnapshot;
  reset(): RoleIntroStateSnapshot;
  snapshot(): RoleIntroStateSnapshot;
}

export function buildRoleIntroSeenStorageKey(playerId: string, matchId: string): string {
  return `dtl:role-intro:seen:${JSON.stringify([playerId, matchId])}`;
}

/**
 * Presentation-only state machine for the personal Role Intro modal.
 *
 * Security & lifecycle invariants:
 * - Scopes seen state strictly to `[playerId, matchId]` in session storage.
 * - NEVER stores `roleId` in storage (stores only `"1"`).
 * - Rejects wrong playerId, wrong matchId, invalid roleId, and duplicate/stale revisions.
 * - Auto-opens once per `(playerId, matchId)` on first valid assignment or first unseen reconnect.
 * - Closing immediately marks seen and never reopens on phase/day/night/vote/chat/timer/reconnect.
 * - Reopen only works when a private role assignment is currently held (never for unassigned spectators).
 * - Reset clears all in-memory private state on leave/logout/match change.
 */
export function createRoleIntroState(opts: {
  playerId: string;
  matchId: string;
  storage?: RoleIntroStorageLike | null;
}): RoleIntroStateController {
  const { playerId, matchId, storage } = opts;
  const key = buildRoleIntroSeenStorageKey(playerId, matchId);
  let role: RoleId | null = null;
  let revision = -1;
  let open = false;
  let seen = false;
  let roleChanged = false;

  try {
    seen = storage?.getItem(key) === '1';
  } catch {
    seen = false;
  }

  const snapshot = (): RoleIntroStateSnapshot => ({
    playerId,
    matchId,
    role,
    revision,
    open,
    seen,
    roleChanged,
  });

  const remember = (): void => {
    seen = true;
    try {
      storage?.setItem(key, '1');
    } catch {
      // Ignore private/disabled storage errors gracefully
    }
  };

  return {
    receive(message) {
      if (
        !message ||
        message.playerId !== playerId ||
        message.matchId !== matchId ||
        !isValidRoleId(message.roleId) ||
        typeof message.revision !== 'number' ||
        !Number.isSafeInteger(message.revision) ||
        message.revision <= revision
      ) {
        return snapshot();
      }
      const prevRole = role;
      revision = message.revision;
      role = message.roleId;
      roleChanged = prevRole !== null && prevRole !== message.roleId;
      if (!seen) {
        open = true;
      }
      return snapshot();
    },
    close() {
      if (role && open) {
        remember();
      }
      open = false;
      roleChanged = false;
      return snapshot();
    },
    reopen() {
      if (role) {
        open = true;
      }
      return snapshot();
    },
    reset() {
      role = null;
      revision = -1;
      open = false;
      roleChanged = false;
      return snapshot();
    },
    snapshot,
  };
}

/**
 * Extracts a strictly private assignment snapshot from a server-projected `ClientMatchStateView`.
 * Returns `null` for LOBBY or unassigned spectators.
 */
export function extractPrivateRoleAssignment(
  view: ClientMatchStateView | null | undefined
): PrivateRoleAssignment | null {
  if (!view || view.phase === 'LOBBY') return null;
  if (!view.viewerId || !view.matchInstanceId) return null;
  if (!isValidRoleId(view.selfRole)) return null;
  if (!Number.isSafeInteger(view.roleAssignmentRevision) || view.roleAssignmentRevision <= 0) {
    return null;
  }
  return {
    playerId: view.viewerId,
    matchId: view.matchInstanceId,
    roleId: view.selfRole,
    revision: view.roleAssignmentRevision,
  };
}
