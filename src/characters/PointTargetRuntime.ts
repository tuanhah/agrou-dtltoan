import rawPointManifest from '../../vendor/agrou-point-target-v1/point-manifest.json';
import { CharacterId, Direction8, SpriteAppearanceId } from '@/multiplayer/PlayerState';
import { V3_UNIFORM_SPRITE_SCALE } from './SpriteV3Runtime';

export type PointDirection8 =
  | 'east'
  | 'southeast'
  | 'south'
  | 'southwest'
  | 'west'
  | 'northwest'
  | 'north'
  | 'northeast';

export type PointGender = 'male' | 'female';
export type PointPosture = 'seated' | 'standing';

export interface Point2D {
  x: number;
  y: number;
}

export interface PointFrameMeta {
  file: string;
  width: number;
  height: number;
  anchor: Point2D;
  fingertip: Point2D;
  sourceCell: { x: number; y: number; w: number; h: number; row: number; col: number };
  sourceAtlas: string;
  opaqueBounds: { x: number; y: number; w: number; h: number };
  annotationDistancePx: number;
}

export interface PointTargetManifest {
  version: string;
  game: string;
  size: { width: number; height: number };
  anchor: Point2D;
  directions: PointDirection8[];
  frames: Record<PointGender, Record<PointPosture, Record<PointDirection8, PointFrameMeta>>>;
  visibility: {
    selection: 'local_only';
    publicVote: 'aggregate_counts_only';
    socialPoint: 'separate_authorized_emote';
  };
  effects: {
    line: string;
    ring: string;
    sound: string;
    transitionMs: number;
    reduceMotion: string;
  };
}

export interface PointPoseSelection {
  gender: PointGender;
  posture: PointPosture;
  direction: PointDirection8;
  frame: PointFrameMeta;
  textureKey: string;
}

export interface PointingGeometry {
  start: Point2D;
  end: Point2D;
  distance: number;
  angle: number;
}

export interface RegisteredPointFrame {
  gender: PointGender;
  posture: PointPosture;
  direction: PointDirection8;
  textureKey: string;
  publicPath: string;
  meta: PointFrameMeta;
}

export interface ProjectableCamera {
  scrollX: number;
  scrollY: number;
  zoom: number;
  width: number;
  height: number;
  rotation?: number;
}

/**
 * Canonical manifest imported directly from vendor/agrou-point-target-v1/point-manifest.json.
 * Every frame is a complete-body 384x384 transparent PNG anchored at (192, 352) with an
 * annotated fingertip coordinate verified on the opaque character silhouette.
 */
export const POINT_TARGET_MANIFEST: PointTargetManifest =
  rawPointManifest as unknown as PointTargetManifest;

export const POINT_DIRECTIONS: readonly PointDirection8[] = [
  'east',
  'southeast',
  'south',
  'southwest',
  'west',
  'northwest',
  'north',
  'northeast',
] as const;

export const POINT_DIRECTION_LABELS_VI: Record<PointDirection8, string> = {
  east: 'phải',
  southeast: 'chéo xuống phải',
  south: 'xuống',
  southwest: 'chéo xuống trái',
  west: 'trái',
  northwest: 'chéo lên trái',
  north: 'lên',
  northeast: 'chéo lên phải',
};

export const POINT_TARGET_SFX_PATH = '/assets/point-target/sfx/target_select.wav';
export const POINT_DEFAULT_HYSTERESIS_DEG = 5;
export const POINT_TRANSITION_MS = POINT_TARGET_MANIFEST.effects.transitionMs; // 130ms

/**
 * Namespaced Phaser texture cache key strictly separated by gender, posture, and direction
 * so male/female and seated/standing frames never collide or pollute each other.
 */
export function getPointTargetTextureKey(
  gender: PointGender,
  posture: PointPosture,
  direction: PointDirection8
): string {
  return `point_v1_${gender}_${posture}_${direction}`;
}

export function getAllPointTargetFrames(): RegisteredPointFrame[] {
  const list: RegisteredPointFrame[] = [];
  for (const gender of ['male', 'female'] as const) {
    for (const posture of ['seated', 'standing'] as const) {
      for (const direction of POINT_DIRECTIONS) {
        const meta = POINT_TARGET_MANIFEST.frames[gender][posture][direction];
        const fileName = meta.file.split('/').pop() ?? `${gender}_${posture}_${direction}.png`;
        list.push({
          gender,
          posture,
          direction,
          textureKey: getPointTargetTextureKey(gender, posture, direction),
          publicPath: `/assets/point-target/frames/${fileName}`,
          meta,
        });
      }
    }
  }
  return list;
}

export function resolvePointGender(
  characterId: CharacterId,
  appearanceId?: SpriteAppearanceId | null
): PointGender | null {
  if (appearanceId === 'default-female' || characterId === 'female') return 'female';
  if (appearanceId === 'default-male' || characterId === 'male') return 'male';
  return null;
}

function wrapDeg(angleDeg: number): number {
  return ((angleDeg % 360) + 360) % 360;
}

function angleDiffDeg(a: number, b: number): number {
  return Math.abs(((a - b + 540) % 360) - 180);
}

/**
 * Projects a world-space point into camera screen-space coordinates (Y-down),
 * accounting for camera scroll, zoom, viewport center, and optional camera rotation.
 */
export function projectWorldPointToScreen(
  worldPt: Point2D,
  camera?: ProjectableCamera | null
): Point2D {
  if (!camera) return { x: worldPt.x, y: worldPt.y };
  const cx = camera.scrollX + camera.width * 0.5;
  const cy = camera.scrollY + camera.height * 0.5;
  const dx = (worldPt.x - cx) * camera.zoom;
  const dy = (worldPt.y - cy) * camera.zoom;
  const rot = camera.rotation ?? 0;
  if (rot !== 0) {
    const cos = Math.cos(rot);
    const sin = Math.sin(rot);
    return {
      x: camera.width * 0.5 + dx * cos - dy * sin,
      y: camera.height * 0.5 + dx * sin + dy * cos,
    };
  }
  return {
    x: camera.width * 0.5 + dx,
    y: camera.height * 0.5 + dy,
  };
}

/**
 * Exact TypeScript implementation of `vendor/agrou-point-target-v1/runtime/point-target.js`.
 * Resolves screen-space vector (Y-down) into the nearest 45° sector with configurable hysteresis
 * (5° default, clamped to 0..15°) to avoid jitter when targets move near sector boundaries.
 * Returns null if points coincide (< 1px) or contain non-finite coordinates.
 */
export function directionFromScreen(
  source: Point2D | null | undefined,
  target: Point2D | null | undefined,
  previous: PointDirection8 | null = null,
  hysteresisDeg = POINT_DEFAULT_HYSTERESIS_DEG
): PointDirection8 | null {
  if (!source || !target) return null;
  const dx = target.x - source.x;
  const dy = target.y - source.y;
  if (!Number.isFinite(dx) || !Number.isFinite(dy) || Math.hypot(dx, dy) < 1) {
    return null;
  }

  const angle = wrapDeg((Math.atan2(dy, dx) * 180) / Math.PI);
  const sectorIdx = Math.round(angle / 45) % 8;
  const clampedHysteresis = Math.max(0, Math.min(15, hysteresisDeg));

  if (previous) {
    const priorIdx = POINT_DIRECTIONS.indexOf(previous);
    if (priorIdx >= 0 && angleDiffDeg(angle, priorIdx * 45) <= 22.5 + clampedHysteresis) {
      return POINT_DIRECTIONS[priorIdx];
    }
  }
  return POINT_DIRECTIONS[sectorIdx];
}

export function getPointPoseByDirection(
  gender: PointGender,
  posture: PointPosture,
  direction: PointDirection8
): PointPoseSelection | null {
  const frame = POINT_TARGET_MANIFEST.frames[gender]?.[posture]?.[direction];
  if (!frame) return null;
  return {
    gender,
    posture,
    direction,
    frame,
    textureKey: getPointTargetTextureKey(gender, posture, direction),
  };
}

export function selectPointPose(
  gender: PointGender,
  posture: PointPosture,
  sourceScreen: Point2D | null | undefined,
  targetScreen: Point2D | null | undefined,
  previous: PointDirection8 | null = null,
  hysteresisDeg = POINT_DEFAULT_HYSTERESIS_DEG
): PointPoseSelection | null {
  const direction = directionFromScreen(sourceScreen, targetScreen, previous, hysteresisDeg);
  if (!direction) return null;
  return getPointPoseByDirection(gender, posture, direction);
}

/**
 * Computes exact rendered coordinates of a local frame pixel (such as the annotated fingertip)
 * from the rendered ground anchor, manifest anchor (192,352), uniform sprite scale, and lift.
 */
export function computeSpritePoint(
  worldAnchor: Point2D,
  frame: Pick<PointFrameMeta, 'anchor'>,
  localPoint: Point2D,
  scale = V3_UNIFORM_SPRITE_SCALE,
  liftWorldPx = 0
): Point2D {
  return {
    x: worldAnchor.x + (localPoint.x - frame.anchor.x) * scale,
    y: worldAnchor.y + (localPoint.y - frame.anchor.y) * scale - liftWorldPx,
  };
}

/**
 * Computes line start (exact fingertip), line end (target anchor), Euclidean distance, and angle.
 */
export function computePointingGeometry(
  sourceWorldAnchor: Point2D,
  targetEndWorld: Point2D,
  frame: PointFrameMeta,
  scale = V3_UNIFORM_SPRITE_SCALE,
  liftWorldPx = 0
): PointingGeometry {
  const start = computeSpritePoint(sourceWorldAnchor, frame, frame.fingertip, scale, liftWorldPx);
  const end = { x: targetEndWorld.x, y: targetEndWorld.y };
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  return {
    start,
    end,
    distance: Math.hypot(dx, dy),
    angle: Math.atan2(dy, dx),
  };
}

export function pointDirection8ToDirection8(dir: PointDirection8): Direction8 {
  switch (dir) {
    case 'southeast':
      return 'south-east';
    case 'southwest':
      return 'south-west';
    case 'northwest':
      return 'north-west';
    case 'northeast':
      return 'north-east';
    default:
      return dir;
  }
}
