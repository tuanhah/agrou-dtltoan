import { AnimationName, CharacterStateName, Direction8, SpriteAppearanceId } from '@/multiplayer/PlayerState';
import { vectorToDirection8 } from './MovementMath';
import {
  SEATING_V4_ANCHORS,
  SeatedV4CrownAnchor,
  SeatedV4FrameAnchor,
} from './SeatedV4FramesData';
import { getAppearanceTextureKey } from './SpriteV3Runtime';

/**
 * DTL Seated Emotes V4 — Compact Unified Seated Scale & One-Piece Composite Actions.
 *
 * Enforces ONE single universal seated visual height (`SEATED_VISUAL_HEIGHT`) across:
 * - ALL seated states & actions (idle, pointing, like, dislike, heart, think, wave, clap, laugh, cry, shocked, jump, etc.)
 * - BOTH Male & Female characters and every seat around the campfire.
 * - Strictly height-derived uniform scaling (`scale = SEATED_VISUAL_HEIGHT * depthScale / imgHeight`),
 *   so extending an arm in `point` widens the artwork WITHOUT ever shrinking the character or stool.
 * - All 48 one-piece character+stool PNGs (`idle` 16 + `point` 16 + `like` 16) share exact ground origins
 *   and per-frame Mayor Crown head anchors, keeping the separate empty wooden stool completely hidden
 *   throughout EVERY seated action (zero duplicate stools, zero leg clipping, zero size jumps).
 */
export const SEAT_DIRECTIONS: readonly Direction8[] = [
  'south',
  'south-east',
  'east',
  'north-east',
  'north',
  'north-west',
  'west',
  'south-west',
] as const;

export type SeatedV4Action = 'idle' | 'point' | 'like';
export const SEATED_V4_ACTIONS: readonly SeatedV4Action[] = ['idle', 'point', 'like'] as const;

/** Kept for sitY layout anchor compatibility with stand-up transitions and collision footprints. */
export const SEAT_HIP_HEIGHT = 23;

/**
 * Single universal seated visual height standard:
 * - 144 design px on the 1672x941 village canvas (~18–20% smaller than V3's 176 design px).
 * - Scaled cleanly into the 1280x720 Phaser world (`144 * 720 / 941 ≈ 110.18` world px).
 */
export const SEATED_DESIGN_HEIGHT_PX = 144;
export const SEATED_VISUAL_HEIGHT = (SEATED_DESIGN_HEIGHT_PX * 720) / 941;

/** Gentle top-to-bottom ring perspective depth scale (identical for every avatar in the same seat). */
export const SEATED_DEPTH_SCALE_MIN = 0.96;
export const SEATED_DEPTH_SCALE_MAX = 1.04;

/** Empty wooden stool design width matched to SEATED_DESIGN_HEIGHT_PX (prevents stool popping on sit/stand). */
export const SEATED_V4_STOOL_DESIGN_WIDTH = 68;

/** Crisp wooden reaction bubble icons shown beside the idle composite for seated emotes without dedicated composite poses. */
export const SEATED_EMOTE_BUBBLE_ICONS: Readonly<Record<string, string>> = {
  hand_heart: '❤️',
  thumbs_down: '👎',
  thinking: '💭',
  waving: '✋',
  voting: '✋',
  clapping: '👏',
  laughing: '😂',
  crying: '😢',
  shocked: '😮',
  surprised: '😮',
  angry: '😠',
  celebrating: '🎉',
  happy: '😊',
  dancing: '🎵',
  jumping: '↑',
  playing_cards: '🃏',
  holding_cards: '🃏',
  examining_cards: '🃏',
  rolling_dice: '🎲',
};

export type SeatedV3Gender = 'male' | 'female';
export type { SeatedV4CrownAnchor, SeatedV4FrameAnchor };

/** Backwards-compatible alias for idle composite anchor metadata. */
export interface SeatedV3AnchorSpec {
  groundX: number;
  groundY: number;
  width: number;
  height: number;
  crown: SeatedV4CrownAnchor;
}

export interface SeatGroundSpec {
  spriteX: number;
  spriteBottomY: number;
  spriteW: number;
  sitX: number;
  sitY: number;
  /** Gentle ring depth factor (`0.96..1.04`), shared across idle, pointing, like, and all seated emotes. */
  depthScale?: number;
}

export interface SeatedV3Transform {
  originX: number;
  originY: number;
  scale: number;
  drawW: number;
  drawH: number;
  /** Offset from Character container `(sitX, sitY)` to the seat's exact ground anchor `(spriteX, spriteBottomY)`. */
  offsetX: number;
  offsetY: number;
  /** Visual top Y relative to Character container `(sitX, sitY)` for overhead UI (name, mic, crown). */
  visualTopRelY: number;
}

export interface SeatedV4ResolvedPose {
  action: SeatedV4Action;
  direction: Direction8;
  bubbleIcon: string | null;
}

export function appearanceToSeatingGender(appearanceId: SpriteAppearanceId): SeatedV3Gender {
  return appearanceId === 'default-female' ? 'female' : 'male';
}

export function seatedV3AnchorKey(appearanceId: SpriteAppearanceId, direction: Direction8): string {
  return `${appearanceToSeatingGender(appearanceId)}_${direction.replace('-', '')}`;
}

export function seatedV4AnchorKey(
  action: SeatedV4Action,
  appearanceId: SpriteAppearanceId,
  direction: Direction8
): string {
  return `${action}_${seatedV3AnchorKey(appearanceId, direction)}`;
}

export function seatedV3FrameId(direction: Direction8): string {
  return `seat_v4_idle_${direction}`;
}

export function seatedV4FrameId(action: SeatedV4Action, direction: Direction8): string {
  return `seat_v4_${action}_${direction}`;
}

export function getSeatedV4Anchor(
  appearanceId: SpriteAppearanceId,
  action: SeatedV4Action,
  direction: Direction8
): SeatedV4FrameAnchor {
  const key = seatedV4AnchorKey(action, appearanceId, direction);
  const exact = SEATING_V4_ANCHORS[key];
  if (exact) return exact;
  const idleFallback = SEATING_V4_ANCHORS[seatedV4AnchorKey('idle', appearanceId, direction)];
  if (idleFallback) return idleFallback;
  return {
    groundX: 0.5,
    groundY: 0.98,
    width: 165,
    height: 290,
    crown: { x: 0.5, bandY: 0.125, width: 0.65 },
  };
}

export function getSeatedV3Anchor(
  appearanceId: SpriteAppearanceId,
  direction: Direction8
): SeatedV3AnchorSpec {
  return getSeatedV4Anchor(appearanceId, 'idle', direction);
}

/** Backwards-compatible 16-entry idle anchor map. */
export const SEATING_V3_ANCHORS: Readonly<Record<string, SeatedV3AnchorSpec>> = Object.fromEntries(
  Object.entries(SEATING_V4_ANCHORS)
    .filter(([k]) => k.startsWith('idle_'))
    .map(([k, v]) => [k.slice('idle_'.length), v])
);

export interface SeatedV4FrameEntry {
  action: SeatedV4Action;
  appearanceId: SpriteAppearanceId;
  gender: SeatedV3Gender;
  direction: Direction8;
  id: string;
  anchorKey: string;
  textureKey: string;
  publicPath: string;
  vendorRelPath: string;
  anchor: SeatedV4FrameAnchor;
}

export type SeatedV3FrameEntry = SeatedV4FrameEntry;

/** All 48 one-piece V4 composite sprites (idle 16 + point 16 + like 16). */
export const SEATING_V4_FRAMES: readonly SeatedV4FrameEntry[] = SEATED_V4_ACTIONS.flatMap((action) =>
  (['default-male', 'default-female'] as SpriteAppearanceId[]).flatMap((appearanceId) => {
    const gender = appearanceToSeatingGender(appearanceId);
    return SEAT_DIRECTIONS.map((direction) => {
      const id = seatedV4FrameId(action, direction);
      const genderDir = seatedV3AnchorKey(appearanceId, direction);
      const anchorKey = `${action}_${genderDir}`;
      return {
        action,
        appearanceId,
        gender,
        direction,
        id,
        anchorKey,
        textureKey: getAppearanceTextureKey(appearanceId, id),
        publicPath: `/assets/seating-v4/sprites/${action}/${genderDir}.png`,
        vendorRelPath: `assets/sprites/${action}/${genderDir}.png`,
        anchor: getSeatedV4Anchor(appearanceId, action, direction),
      };
    });
  })
);

/** The 16 seated idle V4 frames (backwards-compatible export). */
export const SEATING_V3_FRAMES: readonly SeatedV4FrameEntry[] = SEATING_V4_FRAMES.filter(
  (f) => f.action === 'idle'
);

/**
 * Computes exact draw origin, strictly height-derived uniform scale, container-relative offset,
 * and overhead visual top using the single `SEATED_VISUAL_HEIGHT` standard.
 *
 * Independent of cropped artwork width: pointing or gesturing never shrinks the body or stool,
 * and ground origin `(spriteX, spriteBottomY)` stays 0.00px locked across every seated action.
 */
export function computeSeatedV4Transform(
  appearanceId: SpriteAppearanceId,
  action: SeatedV4Action,
  direction: Direction8,
  seatSpec: SeatGroundSpec,
  textureWidth?: number,
  textureHeight?: number
): SeatedV3Transform {
  const anchor = getSeatedV4Anchor(appearanceId, action, direction);
  const imgW = textureWidth && textureWidth > 0 ? textureWidth : anchor.width;
  const imgH = textureHeight && textureHeight > 0 ? textureHeight : anchor.height;

  const depthScale =
    Number.isFinite(seatSpec.depthScale) && (seatSpec.depthScale ?? 0) > 0
      ? (seatSpec.depthScale as number)
      : 1;
  const visualHeight = SEATED_VISUAL_HEIGHT * depthScale;
  const scale = visualHeight / imgH;

  const drawW = imgW * scale;
  const drawH = visualHeight;
  const offsetX = seatSpec.spriteX - seatSpec.sitX;
  const offsetY = seatSpec.spriteBottomY - seatSpec.sitY;
  const visualTopRelY = offsetY - drawH * anchor.groundY;

  return {
    originX: anchor.groundX,
    originY: anchor.groundY,
    scale,
    drawW,
    drawH,
    offsetX,
    offsetY,
    visualTopRelY,
  };
}

/** Idle seated transform using the unified V4 `SEATED_VISUAL_HEIGHT`. */
export function computeSeatedV3Transform(
  appearanceId: SpriteAppearanceId,
  direction: Direction8,
  seatSpec: SeatGroundSpec,
  textureWidth?: number,
  textureHeight?: number
): SeatedV3Transform {
  return computeSeatedV4Transform(appearanceId, 'idle', direction, seatSpec, textureWidth, textureHeight);
}

/**
 * Pure seated action resolver (DTL V4):
 * - Private local target selection -> V4 `point` composite toward target direction.
 * - Public social `pointing` emote -> V4 `point` composite toward target direction.
 * - `thumbs_up` emote -> V4 `like` composite facing campfire.
 * - ALL other seated emotes (`hand_heart`, `thumbs_down`, `thinking`, `waving`, `clapping`,
 *   `laughing`, `crying`, `shocked`, `angry`, `celebrating`, `jumping`, etc.) -> V4 `idle` composite
 *   at exact same `SEATED_VISUAL_HEIGHT` & ground origin + crisp wooden emote reaction bubble.
 * - NEVER falls back to a standing sprite while seated.
 */
export function resolveSeatedV4Pose(params: {
  state: CharacterStateName;
  animation: AnimationName;
  seatFacing: Direction8;
  localPointDirection?: Direction8 | null;
  socialPointDirection?: Direction8 | null;
}): SeatedV4ResolvedPose {
  const { state, animation, seatFacing, localPointDirection, socialPointDirection } = params;

  if (localPointDirection) {
    return { action: 'point', direction: localPointDirection, bubbleIcon: null };
  }
  if (animation === 'pointing') {
    return { action: 'point', direction: socialPointDirection ?? seatFacing, bubbleIcon: null };
  }
  if (animation === 'thumbs_up') {
    return { action: 'like', direction: seatFacing, bubbleIcon: null };
  }

  const isSeatedIdleLike =
    animation === 'seated_idle' ||
    animation === 'campfire_sitting' ||
    animation === 'sitting_down' ||
    animation === 'idle' ||
    animation === 'talking' ||
    animation === 'waking_up' ||
    animation === 'sleeping' ||
    state === 'SITTING' ||
    state === 'SIT_CHAIR' ||
    state === 'SIT_DOWN' ||
    state === 'TALK';

  const mappedBubble = SEATED_EMOTE_BUBBLE_ICONS[animation];
  if (mappedBubble) {
    return { action: 'idle', direction: seatFacing, bubbleIcon: mappedBubble };
  }
  if (!isSeatedIdleLike) {
    return { action: 'idle', direction: seatFacing, bubbleIcon: '✦' };
  }
  return { action: 'idle', direction: seatFacing, bubbleIcon: null };
}

/**
 * Single-branch seat visual state contract (DTL Seated Actions V4):
 * At any seat ground anchor, renders EXACTLY ONE branch:
 * - `empty`: empty compact wooden stool (`map_stool`)
 * - `grave`: eliminated player's memorial (no stool, no composite)
 * - `composite_v3`: one-piece V4 composite (`idle`, `point`, `like`, or `idle` + emote VFX/bubble — NO separate stool!)
 * - `separate_stool`: non-default skin seated or active `STAND_UP` transition leaving the seat
 */
export type SeatVisualBranch = 'empty' | 'grave' | 'composite_v3' | 'separate_stool';

export function resolveSeatVisualBranch(params: {
  hasPlayer: boolean;
  isAlive: boolean;
  isSeatedOnStool?: boolean;
  isIdleSeated?: boolean;
  isStandingUp?: boolean;
  usesDefaultV3: boolean;
  hasLocalPointPose?: boolean;
}): SeatVisualBranch {
  if (!params.hasPlayer) return 'empty';
  if (!params.isAlive) return 'grave';
  const onStool = params.isSeatedOnStool ?? Boolean(params.isIdleSeated || params.hasLocalPointPose);
  if (onStool && !params.isStandingUp && params.usesDefaultV3) {
    return 'composite_v3';
  }
  return 'separate_stool';
}

/**
 * Computes which of 8 compass directions a seated character faces to look directly at a target
 * (campfire or another player seat). Undoes isometric vertical compression (`yScale`) before `atan2`.
 */
export function facingToFire(
  seat: { x: number; y: number },
  fire: { x: number; y: number },
  yScale: number
): Direction8 {
  if (
    !seat ||
    !fire ||
    ![seat.x, seat.y, fire.x, fire.y, yScale].every(Number.isFinite) ||
    yScale <= 0
  ) {
    return 'south';
  }
  const dx = fire.x - seat.x;
  const dy = (fire.y - seat.y) / yScale;
  if (Math.hypot(dx, dy) < 0.001) return 'south';
  return vectorToDirection8(dx, dy);
}

export { SEATING_V4_ANCHORS };
