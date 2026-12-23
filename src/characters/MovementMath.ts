import { Direction8 } from '@/multiplayer/PlayerState';

export interface RoomBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  /** Walkable foot positions, including the arched bridge deck. */
  walkable?: { x: number; y: number }[];
}

export interface ObstacleEllipse {
  cx: number;
  cy: number;
  rx: number;
  ry: number;
}

/**
 * Pure helper: convert an input vector (ix, iy) into one of 8 compass directions.
 */
export function vectorToDirection8(ix: number, iy: number, fallback: Direction8 = 'south'): Direction8 {
  if (Math.abs(ix) < 0.001 && Math.abs(iy) < 0.001) return fallback;
  const angle = Math.atan2(iy, ix);
  const octant = Math.round(angle / (Math.PI / 4)) & 7;
  const map: Direction8[] = [
    'east',
    'south-east',
    'south',
    'south-west',
    'west',
    'north-west',
    'north',
    'north-east',
  ];
  return map[octant] ?? fallback;
}

/**
 * Pure helper: normalize input vector so diagonal movement has the exact same speed as cardinal movement.
 */
export function normalizeInput(ix: number, iy: number): { nx: number; ny: number; magnitude: number } {
  const len = Math.hypot(ix, iy);
  if (len < 0.0001) return { nx: 0, ny: 0, magnitude: 0 };
  return { nx: ix / len, ny: iy / len, magnitude: Math.min(1, len) };
}

// Project an outside foot point to the nearest edge. The polygon already
// includes rail/bank clearance, so the narrow bridge remains traversable.
export function constrainToPath(x: number, y: number, polygon: NonNullable<RoomBounds['walkable']>) {
  let inside = false,
    nearest = Infinity,
    px = x,
    py = y;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[j],
      b = polygon[i],
      dx = b.x - a.x,
      dy = b.y - a.y;
    if (a.y > y !== b.y > y && x < a.x + (dx * (y - a.y)) / dy) inside = !inside;
    const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy || 1)));
    const u = a.x + dx * t,
      v = a.y + dy * t,
      distance = (x - u) ** 2 + (y - v) ** 2;
    if (distance < nearest) {
      nearest = distance;
      px = u;
      py = v;
    }
  }
  return inside ? { x, y } : { x: px, y: py };
}

/**
 * Pure helper: clamp position inside room walls and push smoothly out of elliptical obstacles (e.g. table).
 */
export function resolveCollision(
  x: number,
  y: number,
  bounds: RoomBounds,
  obstacles: ObstacleEllipse[],
  radius: number,
): { x: number; y: number } {
  let rx = Math.max(bounds.minX + radius, Math.min(bounds.maxX - radius, x));
  let ry = Math.max(bounds.minY + radius, Math.min(bounds.maxY - radius, y));

  if (bounds.walkable) ({ x: rx, y: ry } = constrainToPath(rx, ry, bounds.walkable));
  for (const obs of obstacles) {
    const ex = obs.rx + radius;
    const ey = obs.ry + radius * (bounds.walkable ? 0.46 : 1);
    const dx = rx - obs.cx;
    const dy = ry - obs.cy;
    const norm = (dx * dx) / (ex * ex) + (dy * dy) / (ey * ey);
    if (norm < 1) {
      if (norm < 0.0001) {
        ry = obs.cy + ey;
      } else {
        const scale = 1 / Math.sqrt(norm);
        rx = obs.cx + dx * scale;
        ry = obs.cy + dy * scale;
      }
    }
  }

  rx = Math.max(bounds.minX + radius, Math.min(bounds.maxX - radius, rx));
  ry = Math.max(bounds.minY + radius, Math.min(bounds.maxY - radius, ry));
  return bounds.walkable ? constrainToPath(rx, ry, bounds.walkable) : { x: rx, y: ry };
}
