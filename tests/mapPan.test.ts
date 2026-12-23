import { describe, expect, it } from 'vitest';
import { mapPan } from '@/ui/MapPan';
import { V2_VILLAGE_BENCHES, V2_WORLD_HEIGHT } from '@/world/VillageV2Layout';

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
