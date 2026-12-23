import { Direction8, SpriteAppearanceId } from '@/multiplayer/PlayerState';
import {
  FEMALE_V1_HEAD_SOCKETS,
  FrameHeadSocket,
  MALE_V3_HEAD_SOCKETS,
  POINT_V1_HEAD_SOCKETS,
} from './MayorCrownHeadSockets';
import { PointDirection8 } from './PointTargetRuntime';
import {
  SEAT_DIRECTIONS,
  SeatedV3Transform,
  SeatedV4Action,
  appearanceToSeatingGender,
  getSeatedV4Anchor,
  seatedV3AnchorKey,
} from './SeatedSpritesV3';
import {
  V3_ANCHOR_X,
  V3_ANCHOR_Y,
  V3_UNIFORM_SPRITE_SCALE,
} from './SpriteV3Runtime';

export interface MayorCrownAssetSpec {
  direction: Direction8;
  fileStem: string;
  textureKey: string;
  publicPath: string;
  vendorRelPath: string;
  width: number;
  height: number;
}

export interface SeatedCrownAnchor {
  /** Normalized horizontal head center inside trimmed Seating V3 composite PNG. */
  x: number;
  /** Normalized vertical coordinate where the crown's lower rim seats onto the hair. */
  bandY: number;
  /** Crown display width relative to the composite PNG's drawn width. */
  width: number;
}

export interface CrownPlacement {
  direction: Direction8;
  textureKey: string;
  /** Bottom-center X in SpriteV3Body local coordinates (origin 0.5, 1). */
  bottomCenterX: number;
  /** Bottom-center Y in SpriteV3Body local coordinates (origin 0.5, 1). */
  bottomCenterY: number;
  drawW: number;
  drawH: number;
  /** Visual top Y of the crown in SpriteV3Body local coordinates (for overhead nameplate clearance). */
  topRelY: number;
}

const CROWN_DIMENSIONS: Readonly<Record<Direction8, readonly [width: number, height: number]>> = {
  south: [332, 201],
  'south-east': [330, 202],
  east: [311, 202],
  'north-east': [326, 203],
  north: [333, 195],
  'north-west': [327, 202],
  west: [317, 204],
  'south-west': [326, 203],
};

export function direction8ToCrownStem(dir: Direction8): string {
  return dir.replace('-', '');
}

export function getMayorCrownTextureKey(dir: Direction8): string {
  return `dtl_mayor_crown_${dir}`;
}

export function pointDirToDirection8(dir: PointDirection8): Direction8 {
  switch (dir) {
    case 'southeast':
      return 'south-east';
    case 'northeast':
      return 'north-east';
    case 'northwest':
      return 'north-west';
    case 'southwest':
      return 'south-west';
    default:
      return dir;
  }
}

export const MAYOR_CROWN_ASSETS: readonly MayorCrownAssetSpec[] = SEAT_DIRECTIONS.map((direction) => {
  const fileStem = direction8ToCrownStem(direction);
  const [width, height] = CROWN_DIMENSIONS[direction];
  return {
    direction,
    fileStem,
    textureKey: getMayorCrownTextureKey(direction),
    publicPath: `/assets/mayor-crown/${fileStem}.png`,
    vendorRelPath: `assets/crowns/${fileStem}.png`,
    width,
    height,
  };
});

const CROWN_ASSET_BY_DIR: Readonly<Record<Direction8, MayorCrownAssetSpec>> = Object.fromEntries(
  MAYOR_CROWN_ASSETS.map((a) => [a.direction, a])
) as Record<Direction8, MayorCrownAssetSpec>;

export function getMayorCrownAsset(dir: Direction8): MayorCrownAssetSpec {
  return CROWN_ASSET_BY_DIR[dir] ?? CROWN_ASSET_BY_DIR.south;
}

/**
 * Exact calibrated head-socket anchors from `DTL_Mayor_Crown_SelfVote_V1/crown-anchors.js`
 * (including the +0.025 band seating drop and 1.06 width tuning that seats the golden band
 * cleanly on the top of the hair across all 8 directions for both male and female characters).
 */
const RAW_SEAT_CROWN_ANCHORS: Readonly<Record<string, SeatedCrownAnchor>> = {
  male_south: { x: 0.5, bandY: 0.105, width: 0.67 },
  male_southeast: { x: 0.42, bandY: 0.1, width: 0.57 },
  male_east: { x: 0.38, bandY: 0.105, width: 0.55 },
  male_northeast: { x: 0.39, bandY: 0.1, width: 0.56 },
  male_north: { x: 0.5, bandY: 0.105, width: 0.72 },
  male_northwest: { x: 0.58, bandY: 0.1, width: 0.57 },
  male_west: { x: 0.62, bandY: 0.1, width: 0.55 },
  male_southwest: { x: 0.59, bandY: 0.1, width: 0.6 },
  female_south: { x: 0.51, bandY: 0.09, width: 0.65 },
  female_southeast: { x: 0.41, bandY: 0.085, width: 0.56 },
  female_east: { x: 0.38, bandY: 0.085, width: 0.55 },
  female_northeast: { x: 0.39, bandY: 0.085, width: 0.56 },
  female_north: { x: 0.5, bandY: 0.09, width: 0.69 },
  female_northwest: { x: 0.59, bandY: 0.085, width: 0.56 },
  female_west: { x: 0.62, bandY: 0.085, width: 0.55 },
  female_southwest: { x: 0.59, bandY: 0.085, width: 0.57 },
};

export const MAYOR_CROWN_SEAT_ANCHORS: Readonly<Record<string, SeatedCrownAnchor>> = Object.fromEntries(
  Object.entries(RAW_SEAT_CROWN_ANCHORS).map(([key, v]) => [
    key,
    { x: v.x, bandY: v.bandY + 0.025, width: v.width * 1.06 },
  ])
);

export function getSeatedCrownAnchor(
  appearanceId: SpriteAppearanceId,
  direction: Direction8,
  action: SeatedV4Action = 'idle'
): SeatedCrownAnchor {
  if (action !== 'idle') {
    return getSeatedV4Anchor(appearanceId, action, direction).crown;
  }
  const key = seatedV3AnchorKey(appearanceId, direction);
  return MAYOR_CROWN_SEAT_ANCHORS[key] ?? getSeatedV4Anchor(appearanceId, 'idle', direction).crown;
}

/**
 * Computes exact SpriteV3Body-local crown placement for DTL Seated Actions V4 composites
 * (idle, point, and like across all 8 directions for both male and female characters).
 */
export function computeSeatedV4CrownPlacement(
  appearanceId: SpriteAppearanceId,
  action: SeatedV4Action,
  direction: Direction8,
  seatTransform: SeatedV3Transform
): CrownPlacement {
  const asset = getMayorCrownAsset(direction);
  const anchor = getSeatedCrownAnchor(appearanceId, direction, action);
  const left = seatTransform.offsetX - seatTransform.drawW * seatTransform.originX;
  const top = seatTransform.offsetY - seatTransform.drawH * seatTransform.originY;
  const drawW = seatTransform.drawW * anchor.width;
  const drawH = drawW * (asset.height / asset.width);
  const bottomCenterX = left + seatTransform.drawW * anchor.x;
  const bottomCenterY = top + seatTransform.drawH * anchor.bandY;
  return {
    direction,
    textureKey: asset.textureKey,
    bottomCenterX,
    bottomCenterY,
    drawW,
    drawH,
    topRelY: bottomCenterY - drawH,
  };
}

/** Backwards-compatible seated idle crown placement helper. */
export function computeSeatedV3CrownPlacement(
  appearanceId: SpriteAppearanceId,
  direction: Direction8,
  seatTransform: SeatedV3Transform
): CrownPlacement {
  return computeSeatedV4CrownPlacement(appearanceId, 'idle', direction, seatTransform);
}

/**
 * Computes exact SpriteV3Body-local crown placement for all 384x384 pre-cut PNG frames
 * (standing, walking, running, jumping, chair/floor sit, emotes, and 8-direction Point Target V1).
 * Tracks exact per-frame head center & hair top plus jump/run visual lift.
 */
export function computeSpriteV3FrameCrownPlacement(params: {
  appearanceId: SpriteAppearanceId;
  frameId: string;
  direction: Direction8;
  visualLiftWorldPx: number;
  isPointFrame?: boolean;
}): CrownPlacement {
  const { appearanceId, frameId, direction, visualLiftWorldPx, isPointFrame } = params;
  const asset = getMayorCrownAsset(direction);
  const gender = appearanceToSeatingGender(appearanceId);
  const isFemale = gender === 'female';

  let socket: FrameHeadSocket | undefined;
  if (isPointFrame) {
    socket = POINT_V1_HEAD_SOCKETS[frameId];
  } else {
    socket = isFemale ? FEMALE_V1_HEAD_SOCKETS[frameId] : MALE_V3_HEAD_SOCKETS[frameId];
  }
  const [cx, hairTopY] = socket ?? [192, isFemale ? 72 : 66];

  // Match the Seating V3 head-to-crown scale (~105px source width on a ~290px tall character)
  // and tuck the lower rim slightly into the hair so it never floats above the head.
  const crownSourceW = isFemale ? 102 : 104;
  const rimDropSourcePx = isFemale ? 31 : 34;

  const drawW = crownSourceW * V3_UNIFORM_SPRITE_SCALE;
  const drawH = drawW * (asset.height / asset.width);
  const bottomCenterX = (cx - V3_ANCHOR_X) * V3_UNIFORM_SPRITE_SCALE;
  const bottomCenterY =
    (hairTopY + rimDropSourcePx - V3_ANCHOR_Y) * V3_UNIFORM_SPRITE_SCALE - visualLiftWorldPx;

  return {
    direction,
    textureKey: asset.textureKey,
    bottomCenterX,
    bottomCenterY,
    drawW,
    drawH,
    topRelY: bottomCenterY - drawH,
  };
}

/**
 * Authoritative visibility rule: only the ONE publicly announced, living Village Chief
 * wears the golden crown. Dead players, hidden roles, or null/unannounced chiefs show no crown.
 */
export function shouldShowMayorCrown(
  player: { playerId: string; isAlive: boolean } | null | undefined,
  publicMayorId: string | null | undefined
): boolean {
  return Boolean(
    player &&
      player.isAlive &&
      typeof publicMayorId === 'string' &&
      publicMayorId.length > 0 &&
      player.playerId === publicMayorId
  );
}
