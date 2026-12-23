import { RoleId } from './RoleDefinitions';
import type { RoleSkillEffectId } from './RoleEffectsManifest';

export type RoleAbilityId =
  | 'villager_vote'
  | 'seer_inspect'
  | 'guard_protect'
  | 'guard_block'
  | 'witch_heal'
  | 'witch_poison'
  | 'hunter_shoot'
  | 'cupid_link'
  | 'little_girl_peek'
  | 'elder_aura'
  | 'werewolf_attack'
  | 'werewolf_howl'
  | 'white_wolf_attack'
  | 'chief_vote'
  | 'lovers_bond'
  | 'lovers_heartbreak'
  | 'tanner_surprised'
  | 'tanner_win'
  | 'pied_piper_charm'
  | 'public_spirit';

export type AbilityOutcome =
  | 'success'
  | 'protected'
  | 'failed'
  | 'eliminated'
  | 'elder_survived'
  | 'tanner_win';

export type AbilityVisibility =
  | 'public'
  | 'private_actor'
  | 'private_faction'
  | 'private_lovers';

export type AbilityStageName =
  | 'preparation'
  | 'anticipation'
  | 'character_action'
  | 'projectile_or_magic'
  | 'target_impact'
  | 'gameplay_result'
  | 'recovery'
  | 'return_to_idle';

export interface AbilityStageTiming {
  stage: AbilityStageName;
  startMs: number;
  endMs: number;
}

/**
 * Server-issued authoritative role animation event.
 * Gameplay state is resolved synchronously on the server; animation events are purely
 * synchronized visual instructions filtered strictly per viewer's authorization.
 */
export interface RoleAnimationEvent {
  eventId: string;
  sequenceNo: number;
  roleId: RoleId;
  abilityId: RoleAbilityId;
  /** Mapped supplied agrou-role-effects-v1 skill effect ID when applicable */
  skillEffectId?: RoleSkillEffectId;
  /** Distinguishes action submission confirmation vs authoritative server resolution outcome */
  eventKind?: 'action_confirmed' | 'outcome_confirmed';
  /** Match phase and round metadata for stale-phase cleanup */
  phase?: string;
  roundId?: number;
  actorId: string;
  targetIds: string[];
  outcome: AbilityOutcome;
  visibility: AbilityVisibility;
  /** 'ALL' for public day/result animations, or explicit authorized viewer playerIds */
  authorizedViewerIds: 'ALL' | string[];
  /** Optional private result banner text shown ONLY to authorized viewers */
  resultTextVi?: string;
  /** Voting weight (e.g. 2 for Village Chief) */
  voteWeight?: number;
  issuedAtMs: number;
  ttlMs: number;
}

export interface RoleAbilityMetadata {
  abilityId: RoleAbilityId;
  roleId: RoleId;
  labelVi: string;
  defaultVisibility: AbilityVisibility;
  requiresTargetCount: 0 | 1 | 2;
  totalDurationMs: number;
  stages: AbilityStageTiming[];
}

function build8Stages(totalMs: number): AbilityStageTiming[] {
  const weights: Array<[AbilityStageName, number]> = [
    ['preparation', 0.11],
    ['anticipation', 0.14],
    ['character_action', 0.15],
    ['projectile_or_magic', 0.17],
    ['target_impact', 0.12],
    ['gameplay_result', 0.13],
    ['recovery', 0.1],
    ['return_to_idle', 0.08],
  ];
  let cursor = 0;
  return weights.map(([stage, w], idx) => {
    const startMs = Math.round(cursor);
    cursor += totalMs * w;
    const endMs = idx === weights.length - 1 ? totalMs : Math.round(cursor);
    return { stage, startMs, endMs };
  });
}

export const ROLE_ABILITY_CATALOG: Record<RoleAbilityId, RoleAbilityMetadata> = {
  villager_vote: {
    abilityId: 'villager_vote',
    roleId: 'villager',
    labelVi: 'Bỏ phiếu & Chỉ điểm',
    defaultVisibility: 'public',
    requiresTargetCount: 1,
    totalDurationMs: 2100,
    stages: build8Stages(2100),
  },
  seer_inspect: {
    abilityId: 'seer_inspect',
    roleId: 'seer',
    labelVi: 'Quả Cầu Tiên Tri (Soi)',
    defaultVisibility: 'private_actor',
    requiresTargetCount: 1,
    totalDurationMs: 2600,
    stages: build8Stages(2600),
  },
  guard_protect: {
    abilityId: 'guard_protect',
    roleId: 'guard',
    labelVi: 'Dựng Khiên Bảo Vệ',
    defaultVisibility: 'private_actor',
    requiresTargetCount: 1,
    totalDurationMs: 2400,
    stages: build8Stages(2400),
  },
  guard_block: {
    abilityId: 'guard_block',
    roleId: 'guard',
    labelVi: 'Khiên Chặn Đòn Cắn',
    defaultVisibility: 'public',
    requiresTargetCount: 1,
    totalDurationMs: 2300,
    stages: build8Stages(2300),
  },
  witch_heal: {
    abilityId: 'witch_heal',
    roleId: 'witch',
    labelVi: 'Ném Bình Thuốc Cứu (Xanh)',
    defaultVisibility: 'private_actor',
    requiresTargetCount: 1,
    totalDurationMs: 2500,
    stages: build8Stages(2500),
  },
  witch_poison: {
    abilityId: 'witch_poison',
    roleId: 'witch',
    labelVi: 'Ném Bình Thuốc Độc (Tím)',
    defaultVisibility: 'private_actor',
    requiresTargetCount: 1,
    totalDurationMs: 2500,
    stages: build8Stages(2500),
  },
  hunter_shoot: {
    abilityId: 'hunter_shoot',
    roleId: 'hunter',
    labelVi: 'Giương Cung Bắn Trả',
    defaultVisibility: 'public',
    requiresTargetCount: 1,
    totalDurationMs: 2500,
    stages: build8Stages(2500),
  },
  cupid_link: {
    abilityId: 'cupid_link',
    roleId: 'cupid',
    labelVi: 'Bắn 2 Mũi Tên Ghép Đôi',
    defaultVisibility: 'private_lovers',
    requiresTargetCount: 2,
    totalDurationMs: 2700,
    stages: build8Stages(2700),
  },
  little_girl_peek: {
    abilityId: 'little_girl_peek',
    roleId: 'little_girl',
    labelVi: 'Hé Mắt Nhìn Trộm',
    defaultVisibility: 'private_actor',
    requiresTargetCount: 0,
    totalDurationMs: 2600,
    stages: build8Stages(2600),
  },
  elder_aura: {
    abilityId: 'elder_aura',
    roleId: 'elder',
    labelVi: 'Đập Gậy Hào Quang Bảo Hộ',
    defaultVisibility: 'public',
    requiresTargetCount: 0,
    totalDurationMs: 2500,
    stages: build8Stages(2500),
  },
  werewolf_attack: {
    abilityId: 'werewolf_attack',
    roleId: 'werewolf',
    labelVi: 'Biến Hình & Vồ Mục Tiêu',
    defaultVisibility: 'private_faction',
    requiresTargetCount: 1,
    totalDurationMs: 2800,
    stages: build8Stages(2800),
  },
  werewolf_howl: {
    abilityId: 'werewolf_howl',
    roleId: 'werewolf',
    labelVi: 'Biến Hình & Hú Trăng',
    defaultVisibility: 'private_faction',
    requiresTargetCount: 0,
    totalDurationMs: 2600,
    stages: build8Stages(2600),
  },
  white_wolf_attack: {
    abilityId: 'white_wolf_attack',
    roleId: 'white_wolf',
    labelVi: 'Sói Trắng Ánh Trăng Cắn Sói',
    defaultVisibility: 'private_actor',
    requiresTargetCount: 1,
    totalDurationMs: 2800,
    stages: build8Stages(2800),
  },
  chief_vote: {
    abilityId: 'chief_vote',
    roleId: 'village_chief',
    labelVi: 'Trượng Trưởng Làng (x2 Phiếu)',
    defaultVisibility: 'public',
    requiresTargetCount: 1,
    totalDurationMs: 2300,
    stages: build8Stages(2300),
  },
  lovers_bond: {
    abilityId: 'lovers_bond',
    roleId: 'lovers',
    labelVi: 'Dải Lụa Kết Nối Cặp Đôi',
    defaultVisibility: 'private_lovers',
    requiresTargetCount: 1,
    totalDurationMs: 2400,
    stages: build8Stages(2400),
  },
  lovers_heartbreak: {
    abilityId: 'lovers_heartbreak',
    roleId: 'lovers',
    labelVi: 'Trái Tim Tan Vỡ (Chết Theo)',
    defaultVisibility: 'public',
    requiresTargetCount: 1,
    totalDurationMs: 2500,
    stages: build8Stages(2500),
  },
  tanner_surprised: {
    abilityId: 'tanner_surprised',
    roleId: 'tanner',
    labelVi: 'Bất Ngờ Khi Bị Treo Cổ',
    defaultVisibility: 'public',
    requiresTargetCount: 0,
    totalDurationMs: 1800,
    stages: build8Stages(1800),
  },
  tanner_win: {
    abilityId: 'tanner_win',
    roleId: 'tanner',
    labelVi: 'Điệu Nhảy Chiến Thắng Thằng Ngố',
    defaultVisibility: 'public',
    requiresTargetCount: 0,
    totalDurationMs: 3200,
    stages: build8Stages(3200),
  },
  pied_piper_charm: {
    abilityId: 'pied_piper_charm',
    roleId: 'pied_piper',
    labelVi: 'Thổi Sáo Thôi Miên 2 Người',
    defaultVisibility: 'private_actor',
    requiresTargetCount: 2,
    totalDurationMs: 2800,
    stages: build8Stages(2800),
  },
  public_spirit: {
    abilityId: 'public_spirit',
    roleId: 'villager',
    labelVi: 'Linh Hồn Rời Làng (Công Khai)',
    defaultVisibility: 'public',
    requiresTargetCount: 1,
    totalDurationMs: 2450,
    stages: build8Stages(2450),
  },
};

export function getAbilitiesForRole(roleId: RoleId): RoleAbilityMetadata[] {
  return Object.values(ROLE_ABILITY_CATALOG).filter((m) => m.roleId === roleId);
}

/**
 * Checks whether a specific client viewer is authorized to see or hear an animation event.
 */
export function canClientViewAnimationEvent(
  viewerId: string,
  event: RoleAnimationEvent
): boolean {
  if (event.visibility === 'public' || event.authorizedViewerIds === 'ALL') return true;
  return event.authorizedViewerIds.includes(viewerId);
}

/**
 * Strictly filters server-issued animation events for a specific client viewer.
 * Private nighttime animations are NEVER transmitted to unauthorized clients.
 */
export function projectAnimationEventsForClient(
  viewerId: string,
  events: readonly RoleAnimationEvent[]
): RoleAnimationEvent[] {
  return events
    .filter((ev) => canClientViewAnimationEvent(viewerId, ev))
    .map((ev) => ({ ...ev, targetIds: [...ev.targetIds] }));
}

/**
 * Client-side reconnect & duplicate animation guard.
 * Prevents replaying already-seen or expired animation events after reconnect/resync.
 */
export class ClientAnimationDeduplicator {
  private seenIds = new Set<string>();
  private lastSequenceNo = 0;

  public filterNewEvents(
    events: readonly RoleAnimationEvent[],
    nowMs = Date.now()
  ): RoleAnimationEvent[] {
    const fresh: RoleAnimationEvent[] = [];
    for (const ev of events) {
      if (this.seenIds.has(ev.eventId)) continue;
      if (ev.sequenceNo <= this.lastSequenceNo) {
        this.seenIds.add(ev.eventId);
        continue;
      }
      if (nowMs - ev.issuedAtMs > ev.ttlMs) {
        // Stale event from before disconnect — mark seen, do not replay
        this.seenIds.add(ev.eventId);
        this.lastSequenceNo = Math.max(this.lastSequenceNo, ev.sequenceNo);
        continue;
      }
      this.seenIds.add(ev.eventId);
      this.lastSequenceNo = Math.max(this.lastSequenceNo, ev.sequenceNo);
      fresh.push(ev);
    }
    return fresh;
  }

  public markExistingSeen(events: readonly RoleAnimationEvent[]): void {
    for (const ev of events) {
      this.seenIds.add(ev.eventId);
      this.lastSequenceNo = Math.max(this.lastSequenceNo, ev.sequenceNo);
    }
  }

  public reset(): void {
    this.seenIds.clear();
    this.lastSequenceNo = 0;
  }
}
