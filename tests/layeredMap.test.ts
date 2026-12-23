import { walkingRoute } from '@/world/MapRoute';
import layout from '@/world/map-layout.json';
import sharp from 'sharp';
import { expect, it } from 'vitest';
import { resolveCollision } from '@/characters/MovementMath';
import {
  point,
  V2_VILLAGE_BENCHES,
  V2_TAVERN_BENCHES,
  V2_VILLAGE_BOUNDS,
  V2_TAVERN_BOUNDS,
  V2_VILLAGE_OBSTACLES,
  V2_TAVERN_OBSTACLES,
  mapTextures,
} from '@/world/VillageV2Layout';

it('loads all map plates, transparent props and eight equal flame frames', async () => {
  for (const id of mapTextures) {
    const ext = /^(day|night|dawn|lobby)/.test(id) ? 'webp' : 'png';
    const m = await sharp('public/assets/maps/layered/' + id + '.' + ext).metadata();
    if (ext === 'png' || id.endsWith('-front')) expect(m.hasAlpha, id).toBe(true);
    if (ext === 'webp') expect([m.width, m.height]).toEqual([1672, 941]);
  }
  const sheet = await sharp('public/assets/maps/layered/flames.png').metadata();
  expect([sheet.width, sheet.height]).toEqual([320 * 4, 380 * 2]);
});

for (const [room, seats, bounds, objects] of [
  ['village', V2_VILLAGE_BENCHES, V2_VILLAGE_BOUNDS, V2_VILLAGE_OBSTACLES],
  ['lobby', V2_TAVERN_BENCHES, V2_TAVERN_BOUNDS, V2_TAVERN_OBSTACLES],
] as const) {
  it(room + ' gives every stool a clear exit and a solid footprint', () => {
    expect(new Set(seats.map((s) => s.seatId)).size).toBe(12);
    const blocked: string[] = [];
    for (const b of seats) {
      const stand = resolveCollision(b.standX, b.standY, bounds, objects, 20);
      if (Math.hypot(stand.x - b.standX, stand.y - b.standY) > 0.01) blocked.push(b.seatId);
      expect(Math.hypot(b.sitX - b.standX, b.sitY - b.standY)).toBeLessThan(92);
      expect(resolveCollision(b.sitX, b.sitY, bounds, objects, 20)).not.toEqual({ x: b.sitX, y: b.sitY });
    }
    expect(blocked).toEqual([]);
  });
}
it('follows the deck in both directions and blocks the river north and south', () => {
  const step = (x: number, y: number) => resolveCollision(x, y, V2_VILLAGE_BOUNDS, V2_VILLAGE_OBSTACLES, 20);
  let p = point([1280, 686]);
  for (let i = 0; i < 180; i++) p = step(p.x + 2, p.y);
  expect(p.x).toBeGreaterThan(1240);
  for (let i = 0; i < 180; i++) p = step(p.x - 2, p.y);
  expect(p.x).toBeLessThan(1000);
  for (const y of [400, 780]) {
    let bank = point([1150, y]);
    for (let i = 0; i < 80; i++) bank = step(bank.x + 2, bank.y);
    expect(bank.x).toBeLessThan(1070);
  }
});

it('provides an unobstructed path from every village stool to the judgment stairs', () => {
  for (const seat of V2_VILLAGE_BENCHES) {
    const start = { x: seat.standX, y: seat.standY };
    const path = walkingRoute(start, point(layout.stairs[0]), V2_VILLAGE_BOUNDS, V2_VILLAGE_OBSTACLES);
    expect(path.length, seat.seatId).toBeGreaterThan(0);
  }
});
