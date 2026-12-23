import { resolveCollision, type ObstacleEllipse, type RoomBounds } from '@/characters/MovementMath';

interface Point {
  x: number;
  y: number;
}

// Cinematic walks use the same footprints as keyboard movement. Build the
// route once, then remove intermediate steps that have clear line of sight.
export function walkingRoute(
  start: Point,
  end: Point,
  bounds: RoomBounds,
  objects: ObstacleEllipse[],
): Point[] {
  const free = (x: number, y: number) => {
    const p = resolveCollision(x, y, bounds, objects, 20);
    return Math.abs(x - p.x) + Math.abs(y - p.y) < 0.01;
  };
  const clear = (a: Point, b: Point) => {
    const dx = b.x - a.x,
      dy = b.y - a.y,
      n = Math.ceil(Math.hypot(dx, dy) / 4);
    for (let i = 1; i <= n; i++) if (!free(a.x + (dx * i) / n, a.y + (dy * i) / n)) return false;
    return true;
  };
  if (clear(start, end)) return [end];
  const step = 10,
    cols = Math.ceil(bounds.maxX / step) + 1;
  const queue: Point[] = [{ x: start.x, y: start.y }];
  const parent = [-1];
  const visited = new Set<number>();
  for (let i = 0; i < queue.length; i++) {
    const p = queue[i];
    if (Math.hypot(p.x - end.x, p.y - end.y) < step * 2 && clear(p, end)) {
      const path = [end];
      let prev = p;
      for (let j = parent[i]; j >= 0; j = parent[j]) {
        if (!clear(queue[j], path[0])) path.unshift(prev);
        prev = queue[j];
      }
      return path;
    }
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const x = p.x + step * dx,
        y = p.y + step * dy;
      const key = Math.round(y / step) * cols + Math.round(x / step);
      if (visited.has(key)) continue;
      visited.add(key);
      if (!free(x, y)) continue;
      queue.push({ x, y });
      parent.push(i);
    }
  }
  return [];
}
