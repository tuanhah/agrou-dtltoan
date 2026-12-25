import { describe, expect, it } from 'vitest';
import { mapLeft, mapPan } from '@/ui/MapPan';
import { V2_VILLAGE_BENCHES, V2_WORLD_HEIGHT, V2_WORLD_WIDTH } from '@/world/VillageV2Layout';

const MAP = 479;

describe('Map larger than a phone screen', () => {
  it('stays still when all of it fits', () => expect(mapPan(279, 279, 100)).toBe(0));

  it('keeps every seated player in view', () => {
    for (const view of [330, 383]) {
      const pan = mapPan(MAP, view, null);
      for (const b of V2_VILLAGE_BENCHES) {
        const y = (b.sitY / V2_WORLD_HEIGHT) * MAP - pan;
        expect(y).toBeGreaterThan(50);
        expect(y).toBeLessThan(view - 8);
      }
    }
  });

  it('follows a walking player to both ends without leaving the picture', () => {
    for (let y = 120; y <= 700; y += 20) {
      const pan = mapPan(MAP, 295, y);
      const feet = (y / V2_WORLD_HEIGHT) * MAP - pan;
      expect(pan).toBeGreaterThanOrEqual(0);
      expect(pan).toBeLessThanOrEqual(MAP - 295);
      expect(feet).toBeGreaterThan(0);
      expect(feet).toBeLessThan(295);
    }
  });
});

describe('Map behind the panels of a computer screen', () => {
  const ratio = V2_WORLD_WIDTH / V2_WORLD_HEIGHT;
  // Window, then what the header, the side column and the dock cover
  const SCREENS = [[2515, 1278, 90, 452, 170], [1920, 1080, 75, 380, 150], [1366, 768, 58, 303, 114], [1280, 720, 58, 303, 114], [1200, 900, 58, 303, 114]];

  it.each(SCREENS)('%ix%i: every bench is clear of the panels and the picture has no gap', (width, height, top, right, bottom) => {
    const mapWidth = Math.max(width, height * ratio);
    const mapHeight = mapWidth / ratio;
    const left = mapLeft(mapWidth, width, right);
    const pan = mapPan(mapHeight, height, null, { top, right, bottom });
    expect(left).toBeLessThanOrEqual(0);
    expect(left + mapWidth).toBeGreaterThanOrEqual(width - right);
    expect(pan).toBeLessThanOrEqual(mapHeight - height + 0.01);
    for (const b of V2_VILLAGE_BENCHES) {
      const x = left + (b.sitX / V2_WORLD_WIDTH) * mapWidth;
      const y = (b.sitY / V2_WORLD_HEIGHT) * mapHeight - pan;
      expect(x).toBeGreaterThan(40);
      expect(x).toBeLessThan(width - right - 40);
      expect(y).toBeGreaterThan(top + 60);
      expect(y).toBeLessThan(height - bottom - 20);
    }
  });
});
