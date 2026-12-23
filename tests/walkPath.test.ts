import { describe, expect, it } from 'vitest';
import { resolveCollision } from '@/characters/MovementMath';
import { findWalkPath } from '@/characters/WalkPath';
import { V2_VILLAGE_BENCHES, V2_VILLAGE_BOUNDS, V2_VILLAGE_OBSTACLES } from '@/world/VillageV2Layout';

const RADIUS = 20;
const from = { x: 309, y: 468 };
const walk = (a: { x: number; y: number }, to: { x: number; y: number }) => findWalkPath(a, to, V2_VILLAGE_BOUNDS, V2_VILLAGE_OBSTACLES, RADIUS);

describe('Walk to a tapped place', () => {
  it('reaches every bench from every other bench without crossing an obstacle', () => {
    for (const start of V2_VILLAGE_BENCHES) {
      for (const seat of V2_VILLAGE_BENCHES) {
        let here = resolveCollision(start.standX, start.standY, V2_VILLAGE_BOUNDS, V2_VILLAGE_OBSTACLES, RADIUS);
        for (const p of walk(here, { x: seat.standX, y: seat.standY })) {
          for (let t = 0.1; t <= 1; t += 0.1) {
            const x = here.x + (p.x - here.x) * t;
            const y = here.y + (p.y - here.y) * t;
            const r = resolveCollision(x, y, V2_VILLAGE_BOUNDS, V2_VILLAGE_OBSTACLES, RADIUS);
            expect(Math.hypot(r.x - x, r.y - y)).toBeLessThan(6);
          }
          here = p;
        }
        expect(Math.hypot(here.x - seat.sitX, here.y - seat.sitY), `${start.seatId} to ${seat.seatId}`).toBeLessThan(100);
      }
    }
  });

  it('stops at the edge when the tap is off the walkable ground', () => {
    const path = walk(from, { x: 20, y: 20 });
    const end = path.at(-1) ?? from;
    const r = resolveCollision(end.x, end.y, V2_VILLAGE_BOUNDS, V2_VILLAGE_OBSTACLES, RADIUS);
    expect(Math.hypot(r.x - end.x, r.y - end.y)).toBeLessThan(2);
  });
});
