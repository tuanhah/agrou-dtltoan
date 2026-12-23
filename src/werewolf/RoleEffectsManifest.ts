import rawManifest from '../../vendor/agrou-role-effects-v1/skill-effects-manifest.json';
import type { RoleAbilityId } from './RoleAbilitySync';

export type RoleEffectItemId =
  | 'heal_potion'
  | 'poison_potion'
  | 'guardian_shield'
  | 'wolf_token'
  | 'seer_orb'
  | 'cupid_charm'
  | 'hunter_bow'
  | 'vote_token'
  | 'spirit_charm';

export type RoleEffectVfxId =
  | 'heal_aura'
  | 'poison_splash'
  | 'shield_dome'
  | 'shield_block'
  | 'wolf_slash'
  | 'seer_insight'
  | 'cupid_link'
  | 'hunter_trail'
  | 'spirit_fade';

export type RoleEffectSfxId =
  | 'role_unlock'
  | 'target_select'
  | 'potion_ready'
  | 'potion_throw'
  | 'heal_impact'
  | 'poison_splash'
  | 'shield_cast'
  | 'shield_block'
  | 'wolf_attack'
  | 'seer_reveal'
  | 'cupid_link'
  | 'hunter_release'
  | 'vote_commit'
  | 'spirit_depart'
  | 'unavailable';

export type RoleSkillEffectId =
  | 'witch_heal'
  | 'witch_poison'
  | 'guard_cast'
  | 'guard_block'
  | 'wolf_attack'
  | 'seer_inspect'
  | 'cupid_link'
  | 'hunter_release'
  | 'vote_commit'
  | 'public_spirit';

export type RoleSkillEffectKind =
  | 'arc_projectile'
  | 'shield_cast'
  | 'shield_block'
  | 'wolf_attack'
  | 'seer'
  | 'link'
  | 'projectile'
  | 'vote'
  | 'spirit';

export interface RoleEffectTimelineStep {
  atMs: number;
  vfx?: RoleEffectVfxId;
  sound?: RoleEffectSfxId;
}

export interface RoleEffectArtEntry {
  file: string;
  width: number;
  height: number;
  anchor: { x: number; y: number };
  transparent: boolean;
}

export interface RoleEffectSfxEntry {
  file: string;
  durationMs: number;
  sampleRate: number;
  channels: number;
  pcmBits: number;
  description: string;
}

export interface RoleSkillEffectSpec {
  name: string;
  role: string;
  item: RoleEffectItemId;
  kind: RoleSkillEffectKind;
  durationMs: number;
  phaseHint: string;
  audience: string;
  description: string;
  timeline: RoleEffectTimelineStep[];
  rulesHint: string;
}

export interface RoleEffectsManifestSchema {
  version: string;
  game: string;
  art: {
    items: Record<RoleEffectItemId, RoleEffectArtEntry>;
    vfx: Record<RoleEffectVfxId, RoleEffectArtEntry>;
  };
  sfx: Record<RoleEffectSfxId, RoleEffectSfxEntry>;
  skills: Record<RoleSkillEffectId, RoleSkillEffectSpec>;
  roleMenu: Record<string, RoleSkillEffectId[]>;
  uiSounds: {
    unlock: RoleEffectSfxId;
    select: RoleEffectSfxId;
    unavailable: RoleEffectSfxId;
  };
  policy: {
    authorization: string;
    previewOnly: RoleSkillEffectId[];
    roleRules: string;
  };
}

export const ROLE_EFFECTS_MANIFEST = rawManifest as unknown as RoleEffectsManifestSchema;

export const ALL_ROLE_EFFECT_ITEM_IDS = Object.keys(
  ROLE_EFFECTS_MANIFEST.art.items
) as RoleEffectItemId[];

export const ALL_ROLE_EFFECT_VFX_IDS = Object.keys(
  ROLE_EFFECTS_MANIFEST.art.vfx
) as RoleEffectVfxId[];

export const ALL_ROLE_EFFECT_SFX_IDS = Object.keys(
  ROLE_EFFECTS_MANIFEST.sfx
) as RoleEffectSfxId[];

export const ALL_ROLE_SKILL_EFFECT_IDS = Object.keys(
  ROLE_EFFECTS_MANIFEST.skills
) as RoleSkillEffectId[];

/**
 * Effects driven exclusively by authoritative server resolution outcomes
 * (`guard_block`, `public_spirit`). They MUST NEVER appear as selectable
 * castable skill buttons in the player's live Role Skill Menu.
 */
export const SERVER_RESULT_ONLY_EFFECTS: ReadonlySet<RoleSkillEffectId> = new Set(
  ROLE_EFFECTS_MANIFEST.policy.previewOnly
);

export function getRoleEffectItemTextureKey(id: RoleEffectItemId): string {
  return `rfx_item_${id}`;
}

export function getRoleEffectVfxTextureKey(id: RoleEffectVfxId): string {
  return `rfx_vfx_${id}`;
}

export function getRoleEffectItemPublicPath(id: RoleEffectItemId): string {
  return `/assets/role-effects/items/${id}.png`;
}

export function getRoleEffectVfxPublicPath(id: RoleEffectVfxId): string {
  return `/assets/role-effects/vfx/${id}.png`;
}

export function getRoleEffectSfxPublicPath(id: RoleEffectSfxId): string {
  return `/assets/role-effects/sfx/${id}.wav`;
}

/**
 * Maps authoritative server RoleAbilityId values to their corresponding
 * supplied agrou-role-effects-v1 skill effect specification.
 */
export function mapAbilityIdToSkillEffectId(
  abilityId: RoleAbilityId
): RoleSkillEffectId | null {
  switch (abilityId) {
    case 'witch_heal':
      return 'witch_heal';
    case 'witch_poison':
      return 'witch_poison';
    case 'guard_protect':
      return 'guard_cast';
    case 'guard_block':
      return 'guard_block';
    case 'werewolf_attack':
      return 'wolf_attack';
    case 'white_wolf_attack':
      return null;
    case 'seer_inspect':
      return 'seer_inspect';
    case 'cupid_link':
      return 'cupid_link';
    case 'hunter_shoot':
      return 'hunter_release';
    case 'villager_vote':
    case 'chief_vote':
      return 'vote_commit';
    case 'public_spirit':
      return 'public_spirit';
    default:
      return null;
  }
}
