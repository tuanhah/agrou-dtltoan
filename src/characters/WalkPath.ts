import { ObstacleEllipse, resolveCollision, RoomBounds } from './MovementMath';

export interface Point {
  x: number;
  y: number;
}

const CELL = 16;

/**
 * Way for a tapped destination: corner points around houses, stools, the fire and the river.
 * Ends at the closest reachable place when the destination itself cannot be stood on.
 */
export function findWalkPath(from: Point, to: Point, bounds: RoomBounds, obstacles: ObstacleEllipse[], radius: number): Point[] {
  const free = (x: number, y: number) => {
    const r = resolveCollision(x, y, bounds, obstacles, radius);
    return Math.abs(r.x - x) + Math.abs(r.y - y) < 1;
  };
  const clear = (a: Point, b: Point) => {
    const steps = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 8);
    for (let i = 1; i <= steps; i++) if (!free(a.x + ((b.x - a.x) * i) / steps, a.y + ((b.y - a.y) * i) / steps)) return false;
    return true;
  };
  const goal = resolveCollision(to.x, to.y, bounds, obstacles, radius);
  if (clear(from, goal)) return [goal];

  const cols = Math.ceil((bounds.maxX - bounds.minX) / CELL) + 1;
  const rows = Math.ceil((bounds.maxY - bounds.minY) / CELL) + 1;
  const at = (i: number): Point => ({ x: bounds.minX + (i % cols) * CELL, y: bounds.minY + Math.floor(i / cols) * CELL });
  const cellOf = (p: Point) =>
    Math.max(0, Math.min(rows - 1, Math.round((p.y - bounds.minY) / CELL))) * cols +
    Math.max(0, Math.min(cols - 1, Math.round((p.x - bounds.minX) / CELL)));
  const left = (i: number) => Math.hypot(at(i).x - goal.x, at(i).y - goal.y);

  const start = cellOf(from);
  const cost = new Map<number, number>([[start, 0]]);
  const parent = new Map<number, number>();
  const open = new Set<number>([start]);
  const done = new Set<number>();
  let best = start;
  while (open.size) {
    let cur = -1;
    let low = Infinity;
    for (const i of open) {
      const f = cost.get(i)! + left(i);
      if (f < low) { low = f; cur = i; }
    }
    open.delete(cur);
    done.add(cur);
    if (left(cur) < left(best)) best = cur;
    if (left(cur) < CELL) break;
    const cx = cur % cols;
    const cy = Math.floor(cur / cols);
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const nx = cx + dx;
        const ny = cy + dy;
        const next = ny * cols + nx;
        if (nx < 0 || ny < 0 || nx >= cols || ny >= rows || done.has(next)) continue;
        const p = at(next);
        if (!free(p.x, p.y)) continue;
        const g = cost.get(cur)! + CELL * Math.hypot(dx, dy);
        if (g >= (cost.get(next) ?? Infinity)) continue;
        cost.set(next, g);
        parent.set(next, cur);
        open.add(next);
      }
    }
  }

  const cells: Point[] = [];
  for (let i: number | undefined = best; i !== undefined && i !== start; i = parent.get(i)) cells.unshift(at(i));
  const end = cells.at(-1) ?? from;
  if (clear(end, goal)) cells.push(goal);
  // Keep only the corners
  const path: Point[] = [];
  let here = from;
  for (let i = 0; i < cells.length; ) {
    let far = i;
    while (far + 1 < cells.length && clear(here, cells[far + 1])) far++;
    here = cells[far];
    path.push(here);
    i = far + 1;
  }
  return path;
}
