import { CharacterId, EmoteName } from '@/multiplayer/PlayerState';

export type CharacterCategory = 'Defaults' | 'Originals' | 'Football Legends';

export type SpawnEffectType =
  | 'default'
  | 'golden_flash'
  | 'pixel_pop'
  | 'idea_spark'
  | 'frost_burst'
  | 'petal_bloom'
  | 'idol_stage'
  | 'pixel_dissolve'
  | 'cr7_gold_red'
  | 'm10_sky_ribbons'
  | 'neymar_samba';

export type IdleEffectType =
  | 'none'
  | 'blaze_aura'
  | 'streamer_glow'
  | 'nerdy_marks'
  | 'frost_runes'
  | 'yuna_petals'
  | 'wony_hearts'
  | 'nova_holo'
  | 'cr7_gold'
  | 'm10_stars'
  | 'neymar_notes';

export type MovementEffectType =
  | 'default_dust'
  | 'orange_trail'
  | 'pixel_trail'
  | 'star_trail'
  | 'frost_trail'
  | 'petal_trail'
  | 'idol_trail'
  | 'cyber_trail'
  | 'cr7_trail'
  | 'm10_trail'
  | 'neymar_trail';

export interface CharacterDefinition {
  id: CharacterId;
  displayName: string;
  category: CharacterCategory;
  isFootballLegend?: boolean;
  jerseyNumber?: string;
  tagline: string;
  portraitPath: string;
  rigBasePath: string;
  viewsBasePath: string;
  /** True when dedicated front, side, back_side, back rig textures exist */
  hasFourViews: boolean;
  scale: number;
  anchor: { x: number; y: number };
  collisionRadius: number;
  primaryVfxColor: number;
  secondaryVfxColor: number;
  signatureEmote: EmoteName;
  signatureEmoteLabel: string;
  signatureEmoteDurationMs: number;
  /** Secondary signature action bound to R key */
  secondaryAction: EmoteName;
  secondaryActionLabel: string;
  /** Third signature action bound to T key */
  tertiaryAction: EmoteName;
  tertiaryActionLabel: string;
  spawnEffect: SpawnEffectType;
  idleEffect: IdleEffectType;
  movementEffect: MovementEffectType;
}

/**
 * Restricts active UI selection and in-world character spawns to the approved full-body
 * sprite pair (Default Male V3 & Default Female V1) while preserving all other 10 skins,
 * definitions, and assets intact for later re-enabling.
 */
export const DEFAULT_SPRITE_PAIR_ONLY_MODE = true;
/** Kept exported for backwards compatibility; both Default Male & Default Female are now active. */
export const DEFAULT_MALE_ONLY_MODE = false;

export const ALL_CHARACTER_IDS: readonly CharacterId[] = [
  'male',
  'female',
  'blaze',
  'streamer',
  'nerdy',
  'frost',
  'yuna',
  'wony',
  'nova',
  'cr7',
  'm10',
  'neymar',
] as const;

export const ACTIVE_CHARACTER_IDS: readonly CharacterId[] = DEFAULT_SPRITE_PAIR_ONLY_MODE
  ? (['male', 'female'] as const)
  : ALL_CHARACTER_IDS;

export const CHARACTER_REGISTRY: Record<CharacterId, CharacterDefinition> = {
  male: {
    id: 'male',
    displayName: 'Default Male',
    category: 'Defaults',
    tagline: 'Cozy Teal Hoodie',
    portraitPath: '/assets/characters/male/portrait.png',
    rigBasePath: '/assets/characters/male/rig',
    viewsBasePath: '/assets/characters/male/views',
    hasFourViews: true,
    scale: 0.56,
    anchor: { x: 128, y: 242 },
    collisionRadius: 20,
    primaryVfxColor: 0x38bdf8,
    secondaryVfxColor: 0xfef3c7,
    signatureEmote: 'waving',
    signatureEmoteLabel: 'Friendly Wave',
    signatureEmoteDurationMs: 1800,
    secondaryAction: 'stretching',
    secondaryActionLabel: 'Full Stretch',
    tertiaryAction: 'happy_jump',
    tertiaryActionLabel: 'Happy Jump',
    spawnEffect: 'default',
    idleEffect: 'none',
    movementEffect: 'default_dust',
  },
  female: {
    id: 'female',
    displayName: 'Default Female',
    category: 'Defaults',
    tagline: 'Cozy Rose Sweater',
    portraitPath: '/assets/characters/female/portrait.png',
    rigBasePath: '/assets/characters/female/rig',
    viewsBasePath: '/assets/characters/female/views',
    hasFourViews: true,
    scale: 0.56,
    anchor: { x: 128, y: 242 },
    collisionRadius: 20,
    primaryVfxColor: 0xfb7185,
    secondaryVfxColor: 0xfef3c7,
    signatureEmote: 'happy',
    signatureEmoteLabel: 'Heart Gesture',
    signatureEmoteDurationMs: 2000,
    secondaryAction: 'waving',
    secondaryActionLabel: 'Cheerful Wave',
    tertiaryAction: 'spin',
    tertiaryActionLabel: 'Gentle Spin',
    spawnEffect: 'default',
    idleEffect: 'none',
    movementEffect: 'default_dust',
  },
  blaze: {
    id: 'blaze',
    displayName: 'Blaze',
    category: 'Originals',
    tagline: 'Energetic Martial Artist',
    portraitPath: '/assets/characters/blaze/portrait.png',
    rigBasePath: '/assets/characters/blaze/rig',
    viewsBasePath: '/assets/characters/blaze/views',
    hasFourViews: false,
    scale: 0.56,
    anchor: { x: 128, y: 242 },
    collisionRadius: 20,
    primaryVfxColor: 0xf97316,
    secondaryVfxColor: 0xfacc15,
    signatureEmote: 'energy_charge',
    signatureEmoteLabel: 'Energy Awakening',
    signatureEmoteDurationMs: 3000,
    secondaryAction: 'blaze_shadowbox',
    secondaryActionLabel: 'Shadowboxing Combo',
    tertiaryAction: 'sit_cross_legged',
    tertiaryActionLabel: 'Cross-Leg Meditation',
    spawnEffect: 'golden_flash',
    idleEffect: 'blaze_aura',
    movementEffect: 'orange_trail',
  },
  streamer: {
    id: 'streamer',
    displayName: 'Streamer',
    category: 'Originals',
    tagline: 'Friendly Gaming Streamer',
    portraitPath: '/assets/characters/streamer/portrait.png',
    rigBasePath: '/assets/characters/streamer/rig',
    viewsBasePath: '/assets/characters/streamer/views',
    hasFourViews: false,
    scale: 0.56,
    anchor: { x: 128, y: 242 },
    collisionRadius: 20,
    primaryVfxColor: 0x06b6d4,
    secondaryVfxColor: 0xa855f7,
    signatureEmote: 'streamer_hype',
    signatureEmoteLabel: 'Streamer Hype',
    signatureEmoteDurationMs: 3000,
    secondaryAction: 'streamer_adjust_mic',
    secondaryActionLabel: 'Adjust Microphone',
    tertiaryAction: 'laugh_stomach',
    tertiaryActionLabel: 'Hard Laugh',
    spawnEffect: 'pixel_pop',
    idleEffect: 'streamer_glow',
    movementEffect: 'pixel_trail',
  },
  nerdy: {
    id: 'nerdy',
    displayName: 'Nerdy',
    category: 'Originals',
    tagline: 'Clever Bookworm',
    portraitPath: '/assets/characters/nerdy/portrait.png',
    rigBasePath: '/assets/characters/nerdy/rig',
    viewsBasePath: '/assets/characters/nerdy/views',
    hasFourViews: false,
    scale: 0.56,
    anchor: { x: 128, y: 242 },
    collisionRadius: 20,
    primaryVfxColor: 0xfbbf24,
    secondaryVfxColor: 0x38bdf8,
    signatureEmote: 'brilliant_idea',
    signatureEmoteLabel: 'Brilliant Idea',
    signatureEmoteDurationMs: 2500,
    secondaryAction: 'nerdy_read_book',
    secondaryActionLabel: 'Read Book',
    tertiaryAction: 'scratch_head',
    tertiaryActionLabel: 'Confused Scratch',
    spawnEffect: 'idea_spark',
    idleEffect: 'nerdy_marks',
    movementEffect: 'star_trail',
  },
  frost: {
    id: 'frost',
    displayName: 'Frost',
    category: 'Originals',
    tagline: 'Mysterious Fantasy Mage',
    portraitPath: '/assets/characters/frost/portrait.png',
    rigBasePath: '/assets/characters/frost/rig',
    viewsBasePath: '/assets/characters/frost/views',
    hasFourViews: false,
    scale: 0.56,
    anchor: { x: 128, y: 242 },
    collisionRadius: 20,
    primaryVfxColor: 0x60a5fa,
    secondaryVfxColor: 0xa78bfa,
    signatureEmote: 'arcane_orb',
    signatureEmoteLabel: 'Arcane Orbit',
    signatureEmoteDurationMs: 4000,
    secondaryAction: 'frost_floating_meditation',
    secondaryActionLabel: 'Floating Meditation',
    tertiaryAction: 'cross_arms',
    tertiaryActionLabel: 'Confident Fold',
    spawnEffect: 'frost_burst',
    idleEffect: 'frost_runes',
    movementEffect: 'frost_trail',
  },
  yuna: {
    id: 'yuna',
    displayName: 'Yuna',
    category: 'Originals',
    tagline: 'Elegant & Graceful',
    portraitPath: '/assets/characters/yuna/portrait.png',
    rigBasePath: '/assets/characters/yuna/rig',
    viewsBasePath: '/assets/characters/yuna/views',
    hasFourViews: false,
    scale: 0.56,
    anchor: { x: 128, y: 242 },
    collisionRadius: 20,
    primaryVfxColor: 0xf9a8d4,
    secondaryVfxColor: 0xfde68a,
    signatureEmote: 'flower_dance',
    signatureEmoteLabel: 'Petal Waltz',
    signatureEmoteDurationMs: 4000,
    secondaryAction: 'yuna_hair_brush',
    secondaryActionLabel: 'Hair Brush & Smile',
    tertiaryAction: 'friendly_bow',
    tertiaryActionLabel: 'Graceful Greeting',
    spawnEffect: 'petal_bloom',
    idleEffect: 'yuna_petals',
    movementEffect: 'petal_trail',
  },
  wony: {
    id: 'wony',
    displayName: 'Wony',
    category: 'Originals',
    tagline: 'Cheerful Pop Idol',
    portraitPath: '/assets/characters/wony/portrait.png',
    rigBasePath: '/assets/characters/wony/rig',
    viewsBasePath: '/assets/characters/wony/views',
    hasFourViews: false,
    scale: 0.56,
    anchor: { x: 128, y: 242 },
    collisionRadius: 20,
    primaryVfxColor: 0xe879f9,
    secondaryVfxColor: 0xf472b6,
    signatureEmote: 'idol_performance',
    signatureEmoteLabel: 'Idol Showtime',
    signatureEmoteDurationMs: 4000,
    secondaryAction: 'wony_fashion_pose',
    secondaryActionLabel: 'Fashion Photo Pose',
    tertiaryAction: 'hand_heart',
    tertiaryActionLabel: 'Heart Pose',
    spawnEffect: 'idol_stage',
    idleEffect: 'wony_hearts',
    movementEffect: 'idol_trail',
  },
  nova: {
    id: 'nova',
    displayName: 'Nova',
    category: 'Originals',
    tagline: 'Futuristic Cyber Explorer',
    portraitPath: '/assets/characters/nova/portrait.png',
    rigBasePath: '/assets/characters/nova/rig',
    viewsBasePath: '/assets/characters/nova/views',
    hasFourViews: false,
    scale: 0.56,
    anchor: { x: 128, y: 242 },
    collisionRadius: 20,
    primaryVfxColor: 0x22d3ee,
    secondaryVfxColor: 0xc084fc,
    signatureEmote: 'cyber_scan',
    signatureEmoteLabel: 'Cyber Hologram',
    signatureEmoteDurationMs: 3500,
    secondaryAction: 'nova_panel_tap',
    secondaryActionLabel: 'Hologram Panel Tap',
    tertiaryAction: 'spin',
    tertiaryActionLabel: 'Futuristic Spin',
    spawnEffect: 'pixel_dissolve',
    idleEffect: 'nova_holo',
    movementEffect: 'cyber_trail',
  },
  cr7: {
    id: 'cr7',
    displayName: 'CR7',
    category: 'Football Legends',
    isFootballLegend: true,
    jerseyNumber: '7',
    tagline: 'Iconic #7 Striker',
    portraitPath: '/assets/characters/cr7/portrait.png',
    rigBasePath: '/assets/characters/cr7/rig',
    viewsBasePath: '/assets/characters/cr7/views',
    hasFourViews: false,
    scale: 0.56,
    anchor: { x: 128, y: 242 },
    collisionRadius: 20,
    primaryVfxColor: 0xdc2626,
    secondaryVfxColor: 0xfacc15,
    signatureEmote: 'siuuu_celebration',
    signatureEmoteLabel: 'Header into SIUUU',
    signatureEmoteDurationMs: 5000,
    secondaryAction: 'football_shot',
    secondaryActionLabel: 'Power Shot',
    tertiaryAction: 'cr7_calm_down',
    tertiaryActionLabel: 'Calm Down',
    spawnEffect: 'cr7_gold_red',
    idleEffect: 'cr7_gold',
    movementEffect: 'cr7_trail',
  },
  m10: {
    id: 'm10',
    displayName: 'M10',
    category: 'Football Legends',
    isFootballLegend: true,
    jerseyNumber: '10',
    tagline: 'Maestro #10 Playmaker',
    portraitPath: '/assets/characters/m10/portrait.png',
    rigBasePath: '/assets/characters/m10/rig',
    viewsBasePath: '/assets/characters/m10/views',
    hasFourViews: false,
    scale: 0.56,
    anchor: { x: 128, y: 242 },
    collisionRadius: 20,
    primaryVfxColor: 0x38bdf8,
    secondaryVfxColor: 0xffffff,
    signatureEmote: 'skyward_tribute',
    signatureEmoteLabel: 'Skyward Tribute',
    signatureEmoteDurationMs: 4000,
    secondaryAction: 'm10_trophy_celebration',
    secondaryActionLabel: 'Trophy Celebration',
    tertiaryAction: 'm10_soft_cry',
    tertiaryActionLabel: 'Soft Emotional Cry',
    spawnEffect: 'm10_sky_ribbons',
    idleEffect: 'm10_stars',
    movementEffect: 'm10_trail',
  },
  neymar: {
    id: 'neymar',
    displayName: 'Neymar',
    category: 'Football Legends',
    isFootballLegend: true,
    jerseyNumber: '11',
    tagline: 'Samba #11 Trickster',
    portraitPath: '/assets/characters/neymar/portrait.png',
    rigBasePath: '/assets/characters/neymar/rig',
    viewsBasePath: '/assets/characters/neymar/views',
    hasFourViews: false,
    scale: 0.56,
    anchor: { x: 128, y: 242 },
    collisionRadius: 20,
    primaryVfxColor: 0xfacc15,
    secondaryVfxColor: 0x16a34a,
    signatureEmote: 'samba_showtime',
    signatureEmoteLabel: 'Samba Showtime',
    signatureEmoteDurationMs: 5000,
    secondaryAction: 'neymar_rainbow_flick',
    secondaryActionLabel: 'Rainbow Flick',
    tertiaryAction: 'neymar_stepover_combo',
    tertiaryActionLabel: 'Stepover Combo',
    spawnEffect: 'neymar_samba',
    idleEffect: 'neymar_notes',
    movementEffect: 'neymar_trail',
  },
};

export function getCharacterDefinition(id: CharacterId): CharacterDefinition {
  return CHARACTER_REGISTRY[id] ?? CHARACTER_REGISTRY.male;
}

export function getAllCharacterDefinitions(): CharacterDefinition[] {
  return ALL_CHARACTER_IDS.map((id) => CHARACTER_REGISTRY[id]);
}

export function getActiveCharacterDefinitions(): CharacterDefinition[] {
  return ACTIVE_CHARACTER_IDS.map((id) => CHARACTER_REGISTRY[id]);
}

export function resolveActiveCharacterId(requested: CharacterId): CharacterId {
  if (!DEFAULT_SPRITE_PAIR_ONLY_MODE) return requested;
  return requested === 'female' ? 'female' : 'male';
}
