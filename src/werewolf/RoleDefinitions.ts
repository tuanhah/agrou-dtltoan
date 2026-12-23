export type RoleId =
  | 'villager'
  | 'seer'
  | 'guard'
  | 'witch'
  | 'hunter'
  | 'cupid'
  | 'little_girl'
  | 'elder'
  | 'werewolf'
  | 'white_wolf'
  | 'lovers'
  | 'tanner'
  | 'pied_piper'
  | 'village_chief';

export type FactionId = 'villager' | 'werewolf' | 'neutral';

export type RoleActionType =
  | 'vote'
  | 'seer_inspect'
  | 'guard_protect'
  | 'witch_heal'
  | 'witch_poison'
  | 'hunter_shoot'
  | 'cupid_link'
  | 'little_girl_peek'
  | 'werewolf_kill'
  | 'white_wolf_kill'
  | 'pied_piper_charm'
  | 'chief_appoint';

export interface RoleDefinition {
  id: RoleId;
  nameVi: string;
  nameEn: string;
  faction: FactionId;
  factionLabelVi: string;
  borderColor: string;
  accentGlow: string;
  cardImage: string;
  /** True for titles or linked statuses that can coexist with a base role */
  isSpecialTitleOrStatus?: boolean;
  shortSummaryVi: string;
  abilitiesVi: string[];
  limitationsVi: string[];
  winConditionVi: string;
  availableActions: RoleActionType[];
}

export const CARD_BACK_IMAGE = '/assets/cards/card_back.png';

export const ALL_ROLE_IDS: readonly RoleId[] = [
  'villager',
  'seer',
  'guard',
  'witch',
  'hunter',
  'cupid',
  'little_girl',
  'elder',
  'werewolf',
  'white_wolf',
  'lovers',
  'tanner',
  'pied_piper',
  'village_chief',
] as const;

export const PLAYABLE_BASE_ROLES: readonly RoleId[] = [
  'villager',
  'seer',
  'guard',
  'witch',
  'hunter',
  'cupid',
  'little_girl',
  'elder',
  'werewolf',
  'white_wolf',
  'tanner',
  'pied_piper',
] as const;

/**
 * Authoritative metadata for all 14 Werewolf role cards.
 * Kept strictly separate from card PNG assets so game rules & text can evolve
 * without regenerating artwork.
 */
export const ROLE_DEFINITIONS: Record<RoleId, RoleDefinition> = {
  villager: {
    id: 'villager',
    nameVi: 'Dân Làng',
    nameEn: 'Villager',
    faction: 'villager',
    factionLabelVi: 'Phe Dân Làng',
    borderColor: '#22c55e',
    accentGlow: 'rgba(34, 197, 94, 0.35)',
    cardImage: '/assets/cards/villager.png',
    shortSummaryVi: 'Suy luận và bỏ phiếu tìm Sói.',
    abilitiesVi: [
      'Tham gia thảo luận ban ngày cùng cả làng.',
      'Bỏ phiếu treo cổ kẻ bị tình nghi là Ma Sói.',
    ],
    limitationsVi: [
      'Không có kỹ năng đặc biệt vào ban đêm.',
    ],
    winConditionVi: 'Tiêu diệt toàn bộ Ma Sói và các mối đe dọa trung lập nguy hiểm.',
    availableActions: ['vote'],
  },
  seer: {
    id: 'seer',
    nameVi: 'Tiên Tri',
    nameEn: 'Seer',
    faction: 'villager',
    factionLabelVi: 'Phe Dân Làng',
    borderColor: '#22c55e',
    accentGlow: 'rgba(34, 197, 94, 0.35)',
    cardImage: '/assets/cards/seer.png',
    shortSummaryVi: 'Mỗi đêm soi một người.',
    abilitiesVi: [
      'Mỗi đêm chọn 1 người chơi còn sống để soi phe của họ (Phe Sói hay Không phải Sói).',
      'Dùng thông tin thu thập được để dẫn dắt dân làng ban ngày.',
    ],
    limitationsVi: [
      'Chỉ soi được tối đa 1 người mỗi đêm.',
      'Mất năng lực nếu Già Làng chết vì phe Dân (khi bật luật phạt).',
    ],
    winConditionVi: 'Cùng Phe Dân Làng tiêu diệt toàn bộ Ma Sói.',
    availableActions: ['seer_inspect', 'vote'],
  },
  guard: {
    id: 'guard',
    nameVi: 'Bảo Vệ',
    nameEn: 'Guard',
    faction: 'villager',
    factionLabelVi: 'Phe Dân Làng',
    borderColor: '#22c55e',
    accentGlow: 'rgba(34, 197, 94, 0.35)',
    cardImage: '/assets/cards/guard.png',
    shortSummaryVi: 'Mỗi đêm bảo vệ một người.',
    abilitiesVi: [
      'Mỗi đêm chọn 1 người chơi để bảo vệ khỏi đòn cắn của Ma Sói.',
      'Có thể tự bảo vệ bản thân (tùy cấu hình phòng).',
    ],
    limitationsVi: [
      'Không được bảo vệ cùng một người trong 2 đêm liên tiếp.',
      'Không chống lại được bình độc của Phù Thủy.',
    ],
    winConditionVi: 'Cùng Phe Dân Làng tiêu diệt toàn bộ Ma Sói.',
    availableActions: ['guard_protect', 'vote'],
  },
  witch: {
    id: 'witch',
    nameVi: 'Phù Thủy',
    nameEn: 'Witch',
    faction: 'villager',
    factionLabelVi: 'Phe Dân Làng',
    borderColor: '#22c55e',
    accentGlow: 'rgba(34, 197, 94, 0.35)',
    cardImage: '/assets/cards/witch.png',
    shortSummaryVi: 'Có một bình cứu và một bình độc.',
    abilitiesVi: [
      'Bình Cứu: Cứu sống nạn nhân bị Ma Sói cắn trong đêm (1 lần/trận).',
      'Bình Độc: Hạ độc loại bỏ ngay 1 người chơi bất kỳ vào ban đêm (1 lần/trận).',
    ],
    limitationsVi: [
      'Mỗi bình chỉ dùng duy nhất 1 lần trong cả ván đấu.',
      'Mất quyền dùng thuốc nếu luật phạt Già Làng kích hoạt.',
    ],
    winConditionVi: 'Cùng Phe Dân Làng tiêu diệt toàn bộ Ma Sói.',
    availableActions: ['witch_heal', 'witch_poison', 'vote'],
  },
  hunter: {
    id: 'hunter',
    nameVi: 'Thợ Săn',
    nameEn: 'Hunter',
    faction: 'villager',
    factionLabelVi: 'Phe Dân Làng',
    borderColor: '#22c55e',
    accentGlow: 'rgba(34, 197, 94, 0.35)',
    cardImage: '/assets/cards/hunter.png',
    shortSummaryVi: 'Khi chết, chọn một người chết theo.',
    abilitiesVi: [
      'Khi bị Sói cắn, bị treo cổ hoặc chết theo người yêu, được quyền bắn kéo theo 1 người chơi còn sống.',
    ],
    limitationsVi: [
      'Chỉ kích hoạt 1 lần khi bản thân bị loại.',
      'Không được bắn nếu chết vì bình độc của Phù Thủy.',
      'Không có hành động chủ động khi còn sống vào ban đêm.',
    ],
    winConditionVi: 'Cùng Phe Dân Làng tiêu diệt toàn bộ Ma Sói.',
    availableActions: ['hunter_shoot', 'vote'],
  },
  cupid: {
    id: 'cupid',
    nameVi: 'Thần Tình Yêu',
    nameEn: 'Cupid',
    faction: 'villager',
    factionLabelVi: 'Phe Dân Làng',
    borderColor: '#22c55e',
    accentGlow: 'rgba(34, 197, 94, 0.35)',
    cardImage: '/assets/cards/cupid.png',
    shortSummaryVi: 'Đêm đầu ghép đôi hai người.',
    abilitiesVi: [
      'Trong Đêm 1, chọn 2 người chơi bất kỳ để ghép thành Cặp Đôi.',
      'Hai người được ghép sẽ biết nhau và sống chết có nhau.',
    ],
    limitationsVi: [
      'Chỉ sử dụng kỹ năng duy nhất vào Đêm đầu tiên.',
      'Sau Đêm 1, đóng vai trò như một Dân Làng.',
    ],
    winConditionVi: 'Cùng Phe Dân Làng tiêu diệt toàn bộ Ma Sói.',
    availableActions: ['cupid_link', 'vote'],
  },
  little_girl: {
    id: 'little_girl',
    nameVi: 'Cô Bé',
    nameEn: 'Little Girl',
    faction: 'villager',
    factionLabelVi: 'Phe Dân Làng',
    borderColor: '#22c55e',
    accentGlow: 'rgba(34, 197, 94, 0.35)',
    cardImage: '/assets/cards/little_girl.png',
    shortSummaryVi: 'Có thể nhìn trộm khi Sói thức.',
    abilitiesVi: [
      'Khi Sói thức, có thể "Nhìn trộm" để nhận 2 cái tên, trong đó đúng 1 người là Sói.',
    ],
    limitationsVi: [
      'Mỗi lần nhìn trộm có 25% bị bắt (mặc định): khi đó Cô Bé chết thay nạn nhân, không ai cứu được.',
      'Chỉ nhìn trộm tối đa 1 lần mỗi đêm.',
    ],
    winConditionVi: 'Cùng Phe Dân Làng tiêu diệt toàn bộ Ma Sói.',
    availableActions: ['little_girl_peek', 'vote'],
  },
  elder: {
    id: 'elder',
    nameVi: 'Già Làng',
    nameEn: 'Elder',
    faction: 'villager',
    factionLabelVi: 'Phe Dân Làng',
    borderColor: '#22c55e',
    accentGlow: 'rgba(34, 197, 94, 0.35)',
    cardImage: '/assets/cards/elder.png',
    shortSummaryVi: 'Chịu được hai lần Sói cắn.',
    abilitiesVi: [
      'Sống sót qua lần đầu tiên bị Ma Sói cắn trong trận.',
    ],
    limitationsVi: [
      'Nếu chết vì bị treo cổ, bình độc hoặc đạn Thợ Săn, toàn bộ Phe Dân Làng mất kỹ năng (tùy cấu hình).',
      'Không chống được bình độc Phù Thủy hay đạn Thợ Săn.',
    ],
    winConditionVi: 'Cùng Phe Dân Làng tiêu diệt toàn bộ Ma Sói.',
    availableActions: ['vote'],
  },
  werewolf: {
    id: 'werewolf',
    nameVi: 'Ma Sói',
    nameEn: 'Werewolf',
    faction: 'werewolf',
    factionLabelVi: 'Phe Ma Sói',
    borderColor: '#ef4444',
    accentGlow: 'rgba(239, 68, 68, 0.38)',
    cardImage: '/assets/cards/werewolf.png',
    shortSummaryVi: 'Mỗi đêm cùng đàn chọn một người để cắn.',
    abilitiesVi: [
      'Biết danh tính các đồng đội Ma Sói khác.',
      'Mỗi đêm cùng đàn bỏ phiếu chọn 1 nạn nhân để cắn.',
    ],
    limitationsVi: [
      'Nếu đàn không thống nhất (hòa phiếu), đêm đó không ai bị cắn.',
      'Không thể cắn đồng đội Ma Sói trong lượt cắn tập thể.',
      'Có thể bị Bảo Vệ chặn hoặc Phù Thủy cứu nạn nhân.',
    ],
    winConditionVi: 'Khi số Ma Sói còn sống lớn hơn hoặc bằng số người không phải Sói. Khi Sói Trắng hoặc Cặp Đôi khác phe còn sống thì phải loại hết những người còn lại.',
    availableActions: ['werewolf_kill', 'vote'],
  },
  white_wolf: {
    id: 'white_wolf',
    nameVi: 'Sói Trắng',
    nameEn: 'White Wolf',
    faction: 'werewolf',
    factionLabelVi: 'Phe Ma Sói (Độc Lập)',
    borderColor: '#ef4444',
    accentGlow: 'rgba(239, 68, 68, 0.38)',
    cardImage: '/assets/cards/white_wolf.png',
    shortSummaryVi: 'Đêm chẵn có thể cắn một Sói.',
    abilitiesVi: [
      'Tham gia cắn nạn nhân cùng đàn Ma Sói mỗi đêm.',
      'Vào các đêm chẵn (Đêm 2, 4, 6...), có thể chọn cắn thêm 1 Ma Sói khác.',
    ],
    limitationsVi: [
      'Kỹ năng cắn Sói chỉ kích hoạt vào đêm chẵn (theo cấu hình).',
      'Phải giấu ý đồ với cả Dân Làng lẫn đàn Sói.',
    ],
    winConditionVi: 'Trở thành người sống sót cuối cùng duy nhất trong làng.',
    availableActions: ['werewolf_kill', 'white_wolf_kill', 'vote'],
  },
  lovers: {
    id: 'lovers',
    nameVi: 'Cặp Đôi',
    nameEn: 'Lovers',
    faction: 'neutral',
    factionLabelVi: 'Phe Trung Lập / Trạng Thái',
    borderColor: '#a855f7',
    accentGlow: 'rgba(168, 85, 247, 0.38)',
    cardImage: '/assets/cards/lovers.png',
    isSpecialTitleOrStatus: true,
    shortSummaryVi: 'Một người chết, người kia chết theo.',
    abilitiesVi: [
      'Được Thần Tình Yêu ghép đôi từ Đêm 1; cả hai biết nhau là nửa kia.',
      'Nếu hai người thuộc hai phe đối lập (Dân & Sói), họ lập thành Phe Cặp Đôi riêng.',
    ],
    limitationsVi: [
      'Nếu một người bị loại vì bất kỳ lý do nào, người còn lại lập tức chết theo.',
      'Không được bỏ phiếu cho nhau.',
    ],
    winConditionVi: 'Cùng nhau sống sót đến cuối trận (đặc biệt khi khác phe, cả hai phải là 2 người cuối cùng còn sống).',
    availableActions: ['vote'],
  },
  tanner: {
    id: 'tanner',
    nameVi: 'Thằng Ngố',
    nameEn: 'Tanner',
    faction: 'neutral',
    factionLabelVi: 'Phe Trung Lập',
    borderColor: '#a855f7',
    accentGlow: 'rgba(168, 85, 247, 0.38)',
    cardImage: '/assets/cards/tanner.png',
    shortSummaryVi: 'Thắng nếu bị làng treo cổ.',
    abilitiesVi: [
      'Tạo sự nghi ngờ khéo léo để dân làng bỏ phiếu treo cổ mình vào ban ngày.',
    ],
    limitationsVi: [
      'Không thắng nếu bị Ma Sói cắn, bị Phù Thủy đầu độc hoặc Thợ Săn bắn.',
    ],
    winConditionVi: 'Thắng ngay lập tức khi bị loại bởi cuộc bỏ phiếu treo cổ ban ngày.',
    availableActions: ['vote'],
  },
  pied_piper: {
    id: 'pied_piper',
    nameVi: 'Kẻ Thổi Sáo',
    nameEn: 'Pied Piper',
    faction: 'neutral',
    factionLabelVi: 'Phe Trung Lập',
    borderColor: '#a855f7',
    accentGlow: 'rgba(168, 85, 247, 0.38)',
    cardImage: '/assets/cards/pied_piper.png',
    shortSummaryVi: 'Mỗi đêm thôi miên hai người.',
    abilitiesVi: [
      'Mỗi đêm chọn tối đa 2 người chơi còn sống để thôi miên.',
      'Người bị thôi miên vẫn giữ vai trò cũ nhưng bị đánh dấu chịu ảnh hưởng của tiếng sáo.',
    ],
    limitationsVi: [
      'Không thể tự thôi miên bản thân hoặc người đã bị thôi miên.',
    ],
    winConditionVi: 'Thắng ngay khi toàn bộ người chơi còn sống khác đều đã bị thôi miên.',
    availableActions: ['pied_piper_charm', 'vote'],
  },
  village_chief: {
    id: 'village_chief',
    nameVi: 'Trưởng Làng',
    nameEn: 'Village Chief',
    faction: 'villager',
    factionLabelVi: 'Danh Hiệu Đặc Biệt',
    borderColor: '#22c55e',
    accentGlow: 'rgba(34, 197, 94, 0.35)',
    cardImage: '/assets/cards/village_chief.png',
    isSpecialTitleOrStatus: true,
    shortSummaryVi: 'Có quyền biểu quyết mạnh hơn.',
    abilitiesVi: [
      'Danh hiệu đi kèm vai trò gốc (không thay thế vai trò bí mật).',
      'Phiếu bầu ban ngày có trọng số cao hơn (mặc định tính 2 phiếu) và có quyền quyết định khi hòa phiếu.',
      'Khi chết, được chọn một người còn sống kế nhiệm.',
    ],
    limitationsVi: [
      'Danh hiệu công khai với cả làng nên dễ trở thành mục tiêu chú ý.',
    ],
    winConditionVi: 'Thắng theo điều kiện của vai trò gốc mà người giữ danh hiệu đang sở hữu.',
    availableActions: ['vote'],
  },
};

export function getRoleDefinition(id: RoleId): RoleDefinition {
  return ROLE_DEFINITIONS[id];
}

export function getRolesByFaction(faction: FactionId): RoleDefinition[] {
  return ALL_ROLE_IDS.map((id) => ROLE_DEFINITIONS[id]).filter((r) => r.faction === faction);
}
