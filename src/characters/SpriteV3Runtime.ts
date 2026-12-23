import rawMaleManifest from '../../vendor/agrou-male-v3/animation-manifest.json';
import rawFemaleManifest from '../../vendor/agrou-female-v1/animation-manifest.json';
import {
  AnimationName,
  CharacterId,
  CharacterStateName,
  Direction8,
  SpriteAppearanceId,
  characterIdToAppearanceId,
} from '@/multiplayer/PlayerState';

export type { SpriteAppearanceId };
export type V3Direction4 = 'north' | 'south' | 'east' | 'west';
export type V3HorizontalDirection = 'east' | 'west';

export type V3ActionName =
  | 'idle'
  | 'walk'
  | 'run'
  | 'chair'
  | 'floor'
  | 'standFromChair'
  | 'standFromFloor'
  | 'jump'
  | 'heart'
  | 'like'
  | 'dislike'
  | 'think'
  | 'point'
  | 'vote'
  | 'surprised';

export type V3UiActionName =
  | 'idle'
  | 'walk'
  | 'run'
  | 'chair'
  | 'floor'
  | 'stand'
  | 'jump'
  | 'heart'
  | 'like'
  | 'dislike'
  | 'think'
  | 'point'
  | 'vote'
  | 'surprised';

export interface V3FrameMeta {
  file: string;
  width: number;
  height: number;
  anchor: { x: number; y: number };
  sourceAtlas: string;
  mirrored: boolean;
  mirrorOf?: string;
}

export interface V3ClipEvent {
  name: string;
  atMs: number;
  targetRequired?: boolean;
}

export interface V3ClipDef {
  frames: string[];
  durationsMs: number[];
  loop: boolean;
  holdLast?: boolean;
  next?: string;
  visualLiftPx?: number[];
  visualLift?: {
    frameIndex: number;
    curve: 'parabola';
    maxPx: number;
  };
  event?: V3ClipEvent;
  targetRequired?: boolean;
}

export interface V3Manifest {
  version: string;
  character: string;
  frameSize: { width: number; height: number };
  anchorPx: { x: number; y: number };
  directions: V3Direction4[];
  frames: Record<string, V3FrameMeta>;
  animations: Record<V3ActionName, Partial<Record<V3Direction4, V3ClipDef>>>;
}

export interface V3SampleResult {
  frame: string;
  frameIndex: number;
  frameCount: number;
  totalMs: number;
  elapsedInClipMs: number;
  progress: number;
  visualLiftPx: number;
  finished: boolean;
  next: string | null;
}

/**
 * Canonical manifests imported directly from vendor packages:
 * - Default Male Animation V3: vendor/agrou-male-v3/animation-manifest.json
 * - Default Female Animation V1: vendor/agrou-female-v1/animation-manifest.json
 * Never crop atlas cells at runtime; every frame resolves to its pre-cut 384x384 transparent PNG.
 */
export const MALE_V3_MANIFEST: V3Manifest = rawMaleManifest as unknown as V3Manifest;
export const FEMALE_V1_MANIFEST: V3Manifest = rawFemaleManifest as unknown as V3Manifest;

export interface SpriteAppearancePack {
  appearanceId: SpriteAppearanceId;
  characterId: CharacterId;
  label: string;
  manifest: V3Manifest;
  framesPublicBasePath: string;
  assetVersion: string;
}

export const ALL_SPRITE_APPEARANCE_IDS: readonly SpriteAppearanceId[] = [
  'default-male',
  'default-female',
] as const;

export const SPRITE_APPEARANCE_PACKS: Record<SpriteAppearanceId, SpriteAppearancePack> = {
  'default-male': {
    appearanceId: 'default-male',
    characterId: 'male',
    label: 'Default Male V3',
    manifest: MALE_V3_MANIFEST,
    framesPublicBasePath: '/assets/characters/male_v3/frames',
    assetVersion: '3',
  },
  'default-female': {
    appearanceId: 'default-female',
    characterId: 'female',
    label: 'Default Female V1',
    manifest: FEMALE_V1_MANIFEST,
    framesPublicBasePath: '/assets/characters/female_v1/frames',
    assetVersion: '1',
  },
};

export const V3_FRAME_WIDTH = MALE_V3_MANIFEST.frameSize.width; // 384
export const V3_FRAME_HEIGHT = MALE_V3_MANIFEST.frameSize.height; // 384
export const V3_ANCHOR_X = MALE_V3_MANIFEST.anchorPx.x; // 192
export const V3_ANCHOR_Y = MALE_V3_MANIFEST.anchorPx.y; // 352
export const V3_ORIGIN_X = V3_ANCHOR_X / V3_FRAME_WIDTH; // 0.5
export const V3_ORIGIN_Y = V3_ANCHOR_Y / V3_FRAME_HEIGHT; // ~0.9166667

/** Nominal character pixel height inside 384x384 frame (matches preview.js: h*0.70/290) */
export const V3_NOMINAL_CHAR_HEIGHT = 290;

/**
 * Single constant uniform world scale across ALL clips, ALL directions, and BOTH Male V3 & Female V1.
 * Produces ~104px tall standing avatar matching village stools, hitboxes, role VFX, and vote badges.
 */
export const V3_UNIFORM_SPRITE_SCALE = 104 / V3_NOMINAL_CHAR_HEIGHT;

export const V3_LOCOMOTION_ACTIONS: ReadonlySet<V3ActionName> = new Set(['idle', 'walk', 'run']);
export const V3_TARGET_ACTIONS: ReadonlySet<V3ActionName> = new Set(['heart', 'point']);

export function getSpriteAppearanceForCharacter(characterId: CharacterId): SpriteAppearanceId | null {
  return characterIdToAppearanceId(characterId) ?? null;
}

export function getManifestForAppearance(appearanceId: SpriteAppearanceId = 'default-male'): V3Manifest {
  return SPRITE_APPEARANCE_PACKS[appearanceId].manifest;
}

/**
 * Namespaced Phaser texture cache key strictly including the appearance ID
 * so default-male and default-female frames can never overwrite each other.
 */
export function getAppearanceTextureKey(appearanceId: SpriteAppearanceId, frameId: string): string {
  return `sprite_${appearanceId}_${frameId}`;
}

export function getV3TextureKey(frameId: string, appearanceId: SpriteAppearanceId = 'default-male'): string {
  return getAppearanceTextureKey(appearanceId, frameId);
}

/**
 * Supplementary directional seated-on-stool frames for Default Male V3 (384x384, anchor 192,352)
 * shown by the lobby character stage.
 * In the match everybody sits with the 16 one-piece composite PNGs of DTL Seating V3 (`SeatedSpritesV3`).
 */
export const V3_DIRECTIONAL_CHAIR_FRAMES: ReadonlyArray<{
  appearanceId: SpriteAppearanceId;
  id: 'chair_south' | 'chair_north' | 'chair_north_east' | 'chair_north_west';
  textureKey: string;
  publicPath: string;
}> = [
  {
    appearanceId: 'default-male',
    id: 'chair_south',
    textureKey: getAppearanceTextureKey('default-male', 'chair_south'),
    publicPath: '/assets/characters/male_v3/directional/chair_south.png',
  },
  {
    appearanceId: 'default-male',
    id: 'chair_north',
    textureKey: getAppearanceTextureKey('default-male', 'chair_north'),
    publicPath: '/assets/characters/male_v3/directional/chair_north.png',
  },
  {
    appearanceId: 'default-male',
    id: 'chair_north_east',
    textureKey: getAppearanceTextureKey('default-male', 'chair_north_east'),
    publicPath: '/assets/characters/male_v3/directional/chair_north_east.png',
  },
  {
    appearanceId: 'default-male',
    id: 'chair_north_west',
    textureKey: getAppearanceTextureKey('default-male', 'chair_north_west'),
    publicPath: '/assets/characters/male_v3/directional/chair_north_west.png',
  },
];

export interface RegisteredSpriteFrame {
  appearanceId: SpriteAppearanceId;
  id: string;
  textureKey: string;
  publicPath: string;
  assetVersion: string;
  meta: V3FrameMeta;
}

export function getAllFramesForAppearance(appearanceId: SpriteAppearanceId): RegisteredSpriteFrame[] {
  const pack = SPRITE_APPEARANCE_PACKS[appearanceId];
  return Object.entries(pack.manifest.frames).map(([id, meta]) => {
    const fileName = meta.file.split('/').pop() ?? `${id}.png`;
    return {
      appearanceId,
      id,
      textureKey: getAppearanceTextureKey(appearanceId, id),
      publicPath: `${pack.framesPublicBasePath}/${fileName}`,
      assetVersion: pack.assetVersion,
      meta,
    };
  });
}

export function getAllRegisteredSpriteFrames(): RegisteredSpriteFrame[] {
  return ALL_SPRITE_APPEARANCE_IDS.flatMap((id) => getAllFramesForAppearance(id));
}

export function getAllV3ManifestFrames(
  appearanceId: SpriteAppearanceId = 'default-male'
): RegisteredSpriteFrame[] {
  return getAllFramesForAppearance(appearanceId);
}

/**
 * Exact TypeScript implementation of vendor/agrou-male-v3/runtime/animation-player.js `sampleClip`.
 * Framework-agnostic pure time sampler for any V3 clip.
 */
export function sampleV3Clip(
  clip: V3ClipDef,
  elapsedMs: number,
  previewLoop = false
): V3SampleResult {
  const durations = clip.durationsMs;
  const total = durations.reduce((a, b) => a + b, 0);
  if (!clip.frames.length || durations.length !== clip.frames.length || total <= 0) {
    throw new Error('Invalid animation clip.');
  }

  const loops = clip.loop || previewLoop;
  const finished = !loops && elapsedMs >= total;
  const t = loops
    ? ((elapsedMs % total) + total) % total
    : Math.min(Math.max(0, elapsedMs), total - 0.001);

  let index = 0;
  let start = 0;
  while (index < durations.length - 1 && t >= start + durations[index]) {
    start += durations[index];
    index++;
  }

  const progress = (t - start) / durations[index];
  let visualLiftPx = clip.visualLiftPx?.[index] ?? 0;
  if (clip.visualLift?.frameIndex === index) {
    visualLiftPx = clip.visualLift.maxPx * 4 * progress * (1 - progress);
  }

  return {
    frame: clip.frames[index],
    frameIndex: index,
    frameCount: clip.frames.length,
    totalMs: total,
    elapsedInClipMs: t,
    progress,
    visualLiftPx,
    finished,
    next: finished ? (clip.next ?? null) : null,
  };
}

/**
 * Maps any 8-way gameplay direction to a 4-way cardinal locomotion direction
 * based on strongest component, preserving natural horizontal preference on diagonals.
 */
export function direction8ToCardinal4(
  dir8: Direction8,
  lastHorizontal: V3HorizontalDirection = 'east'
): V3Direction4 {
  switch (dir8) {
    case 'north':
      return 'north';
    case 'south':
      return 'south';
    case 'east':
    case 'north-east':
    case 'south-east':
      return 'east';
    case 'west':
    case 'north-west':
    case 'south-west':
      return 'west';
    default:
      return lastHorizontal;
  }
}

/**
 * Resolves the authoritative V3 direction for any action:
 * - Locomotion (idle/walk/run): full 4 directions (north/south/east/west)
 * - Target actions (heart/point): east/west directly from target's world X delta when provided
 * - 3/4 east/west-only poses (chair/floor/stand/jump/emotes): strictly east/west without rotating bitmaps
 */
export function resolveV3Direction(
  action: V3ActionName,
  dir8: Direction8,
  lastHorizontal: V3HorizontalDirection = 'east',
  targetDx?: number | null
): V3Direction4 {
  if (V3_TARGET_ACTIONS.has(action) && typeof targetDx === 'number' && Number.isFinite(targetDx) && Math.abs(targetDx) > 2) {
    return targetDx >= 0 ? 'east' : 'west';
  }

  if (V3_LOCOMOTION_ACTIONS.has(action)) {
    return direction8ToCardinal4(dir8, lastHorizontal);
  }

  if (dir8 === 'west' || dir8 === 'north-west' || dir8 === 'south-west') {
    return 'west';
  }
  if (dir8 === 'east' || dir8 === 'north-east' || dir8 === 'south-east') {
    return 'east';
  }
  return lastHorizontal;
}

export function getV3Clip(
  action: V3ActionName,
  direction: V3Direction4,
  appearanceId: SpriteAppearanceId = 'default-male'
): { clip: V3ClipDef; resolvedDirection: V3Direction4 } {
  const manifest = getManifestForAppearance(appearanceId);
  const dirMap = manifest.animations[action];
  const direct = dirMap[direction];
  if (direct) {
    return { clip: direct, resolvedDirection: direction };
  }
  const fallbackDir: V3Direction4 = direction === 'west' ? 'west' : 'east';
  const fallback = dirMap[fallbackDir] ?? dirMap.east ?? Object.values(dirMap)[0];
  if (!fallback) {
    throw new Error(`Missing sprite clip for appearance "${appearanceId}", action "${action}"`);
  }
  return { clip: fallback, resolvedDirection: fallbackDir };
}

/** Slight crisp in-game playback multiplier (~18% snappier than raw prototype timing). */
export const V3_INGAME_PLAYBACK_RATE = 1.18;

export function getV3ClipDurationMs(
  action: V3ActionName,
  direction: V3Direction4 = 'east',
  appearanceId: SpriteAppearanceId = 'default-male'
): number {
  const { clip } = getV3Clip(action, direction, appearanceId);
  return clip.durationsMs.reduce((a, b) => a + b, 0);
}

export function getV3InGameDurationMs(
  action: V3ActionName,
  direction: V3Direction4 = 'east',
  appearanceId: SpriteAppearanceId = 'default-male'
): number {
  return Math.round(getV3ClipDurationMs(action, direction, appearanceId) / V3_INGAME_PLAYBACK_RATE);
}

/**
 * Maps game state machine states & animation names cleanly onto canonical V3 actions.
 */
export function mapGameToV3Action(
  state: CharacterStateName,
  animation: AnimationName,
  lastSitMode: 'chair' | 'floor' = 'chair'
): V3ActionName {
  // Explicit action-level overrides first
  switch (animation as string) {
    case 'sit_cross_legged':
    case 'sit_legs_extended':
    case 'sit_knees_raised':
    case 'kneeling':
    case 'squatting':
    case 'sleeping':
    case 'night_sleep':
      return 'floor';
    case 'sitting_down':
    case 'seated_idle':
    case 'campfire_sitting':
      return 'chair';
    case 'standing_up':
    case 'waking_up':
      return lastSitMode === 'floor' ? 'standFromFloor' : 'standFromChair';
    case 'jumping':
    case 'happy_jump':
    case 'high_jumping':
    case 'jumping_forward':
    case 'landing':
      return 'jump';
    case 'hand_heart':
    case 'finger_heart':
    case 'blowing_kiss':
      return 'heart';
    case 'thumbs_up':
    case 'happy':
    case 'smiling':
    case 'laughing':
    case 'hard_laugh':
    case 'celebrating':
    case 'clapping':
      return 'like';
    case 'thumbs_down':
    case 'angry':
    case 'crying':
    case 'soft_cry':
    case 'strong_cry':
    case 'sad':
    case 'disappointed':
      return 'dislike';
    case 'thinking':
    case 'confused':
    case 'scratching_head':
      return 'think';
    case 'pointing':
    case 'pointing_forward':
    case 'pointing_upward':
    case 'suspect_point':
      return 'point';
    case 'voting':
    case 'raising_one_hand':
    case 'raising_both_hands':
    case 'waving':
    case 'small_wave':
    case 'large_wave':
    case 'saluting':
      return 'vote';
    case 'shocked':
    case 'embarrassed':
    case 'facepalm':
      return 'surprised';
    case 'running':
    case 'sprinting':
    case 'jogging':
    case 'werewolf_prowl':
      return 'run';
    case 'walking':
    case 'slow_walking':
    case 'walking_backward':
    case 'side_stepping':
    case 'tiptoe_walking':
    case 'crouch_walking':
      return 'walk';
    case 'idle':
    case 'breathing':
    case 'blinking':
    case 'looking_around':
    case 'listening':
    case 'turning':
      return 'idle';
    default:
      break;
  }

  // Fallback by high-level state machine state
  switch (state) {
    case 'RUN':
      return 'run';
    case 'WALK':
    case 'CRAWL':
      return 'walk';
    case 'JUMP':
    case 'LAND':
      return 'jump';
    case 'SIT_DOWN':
    case 'SITTING':
    case 'SIT_CHAIR':
      return 'chair';
    case 'SIT_FLOOR':
    case 'SQUAT':
    case 'KNEEL':
    case 'LIE_DOWN':
      return 'floor';
    case 'STAND_UP':
      return lastSitMode === 'floor' ? 'standFromFloor' : 'standFromChair';
    default:
      return 'idle';
  }
}
