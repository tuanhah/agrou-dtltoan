import { ObstacleEllipse, RoomBounds } from '@/characters/MovementMath';
import {
  facingToFire,
  SEAT_HIP_HEIGHT,
  SEATED_DEPTH_SCALE_MAX,
  SEATED_DEPTH_SCALE_MIN,
  SEATED_V4_STOOL_DESIGN_WIDTH,
} from '@/characters/SeatedSpritesV3';
import { Direction8 } from '@/multiplayer/PlayerState';
import layout from './map-layout.json';

export interface DirectionalBenchSpec {
  seatId: string;
  index: number;
  textureKey: string;
  facing: Direction8;
  arc: 'top' | 'side' | 'bottom';
  spriteX: number;
  spriteY: number;
  spriteBottomY: number;
  spriteW: number;
  spriteH: number;
  depthScale: number;
  sitX: number;
  sitY: number;
  standX: number;
  standY: number;
}

export const [V2_WORLD_WIDTH, V2_WORLD_HEIGHT] = layout.world;
const sx = V2_WORLD_WIDTH / layout.sourceSize[0];
const sy = V2_WORLD_HEIGHT / layout.sourceSize[1];
export const point = ([x, y]: number[]) => ({ x: x * sx, y: y * sy });
export const sized = (obj: { x: number; y: number; width: number; height: number }) => ({
  ...point([obj.x, obj.y]),
  w: obj.width * sx,
  h: obj.height * sy,
});
export const V2_VILLAGE_CENTER = point(layout.center);
export const V2_TAVERN_CENTER = point(
  layout.lobby.stools[0].map((v, i) => (v + layout.lobby.stools[6][i]) / 2),
);
export const judgment = point(layout.judgment);
export const buildings = layout.objects.map((obj) => ({
  id: obj.id,
  ...sized(obj),
  ground: obj.ground * sy,
  footprint: { cx: obj.x * sx, cy: obj.ground * sy, rx: obj.footprint[0] * sx, ry: obj.footprint[1] * sy },
}));
export const mapTextures = [
  'day',
  'night',
  'dawn',
  'lobby',
  'day-front',
  'night-front',
  'dawn-front',
  'lobby-front',
  ...buildings.map((b) => b.id),
  'stool',
  'bridge',
  'rail',
  'waterfall',
];
export const V2_RIVER_RIPPLE_PATH = layout.river.map(point);
export const V2_VILLAGE_CHIMNEYS = layout.chimneys.map(point);
export const V2_VILLAGE_WARM_LIGHTS = layout.lights.map(point);

// Source rows specify the centre of the stool top, size, then the exit point.
/** How much the camera squeezes the ring of stools vertically. */
function ringSquash(rows: number[][]): number {
  const span = (axis: number, scale: number) => {
    const v = rows.map((r) => r[axis]);
    return (Math.max(...v) - Math.min(...v)) * scale;
  };
  return span(1, sy) / span(0, sx);
}
const VILLAGE_SQUASH = ringSquash(layout.stools);
const TAVERN_SQUASH = ringSquash(layout.lobby.stools);

function ringYRange(rows: number[][]): [minY: number, maxY: number] {
  const ys = rows.map((r) => r[1]);
  return [Math.min(...ys), Math.max(...ys)];
}
const VILLAGE_Y_RANGE = ringYRange(layout.stools);
const TAVERN_Y_RANGE = ringYRange(layout.lobby.stools);

function seat(row: number[], index: number, lobby = false): DirectionalBenchSpec {
  const [x, y, width = 76, height = 64, exitX = x, exitY = y + (index < 3 || index > 9 ? 88 : -45)] = row;
  const top = point([x, y]);
  const legacyH = height * sy;
  const center = lobby ? V2_TAVERN_CENTER : V2_VILLAGE_CENTER;
  const [minY, maxY] = lobby ? TAVERN_Y_RANGE : VILLAGE_Y_RANGE;
  const z = maxY > minY ? Math.max(0, Math.min(1, (y - minY) / (maxY - minY))) : 0.5;
  const depthScale =
    SEATED_DEPTH_SCALE_MIN + (SEATED_DEPTH_SCALE_MAX - SEATED_DEPTH_SCALE_MIN) * z;

  // Compact V4 stool size matched 1:1 with SEATED_VISUAL_HEIGHT so sitting/standing never inflates/shrinks the stool,
  // while keeping exact ground contact point (spriteBottomY), seat coordinates, and navigation exits unchanged.
  const spriteW = SEATED_V4_STOOL_DESIGN_WIDTH * sx * depthScale;
  const spriteH = spriteW * (height / width);
  const spriteBottomY = top.y + legacyH * 0.745;

  const stand = point([exitX, exitY]);
  if (lobby && (index === 3 || index === 9)) {
    stand.x = top.x - Math.sign(top.x - center.x) * 52;
    stand.y = top.y + 24;
  }
  return {
    seatId: 'seat_' + String(index + 1).padStart(2, '0'),
    index,
    textureKey: 'map_stool',
    facing: facingToFire(top, center, lobby ? TAVERN_SQUASH : VILLAGE_SQUASH),
    arc: index < 2 || index === 11 ? 'top' : index >= 4 && index <= 8 ? 'bottom' : 'side',
    spriteX: top.x,
    spriteY: spriteBottomY - spriteH * 0.5,
    spriteBottomY,
    spriteW,
    spriteH,
    depthScale,
    sitX: top.x,
    sitY: top.y + SEAT_HIP_HEIGHT,
    standX: stand.x,
    standY: stand.y,
  };
}

export const V2_VILLAGE_BENCHES = layout.stools.map((r, i) => seat(r, i));
export const V2_TAVERN_BENCHES = layout.lobby.stools.map((r, i) => seat(r, i, true));
export const stoolFootprints = (seats: DirectionalBenchSpec[]) =>
  seats.map((b) => ({
    cx: b.spriteX,
    cy: b.spriteBottomY - 9,
    rx: b.spriteW * 0.41,
    ry: b.spriteH * 0.19,
  }));
const bounds = (polygon: number[][]): RoomBounds => ({
  minX: 0,
  maxX: V2_WORLD_WIDTH,
  minY: 0,
  maxY: V2_WORLD_HEIGHT,
  walkable: polygon.map(point),
});
export const V2_VILLAGE_BOUNDS = bounds(layout.navigation);
export const V2_TAVERN_BOUNDS = bounds(layout.lobby.navigation);
export const V2_VILLAGE_OBSTACLES: ObstacleEllipse[] = [
  ...buildings.map((b) => b.footprint),
  ...stoolFootprints(V2_VILLAGE_BENCHES),
];
export const V2_TAVERN_OBSTACLES = stoolFootprints(V2_TAVERN_BENCHES);
