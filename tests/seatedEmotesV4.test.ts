import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import {
  SEAT_DIRECTIONS,
  SEATED_DEPTH_SCALE_MAX,
  SEATED_DEPTH_SCALE_MIN,
  SEATED_DESIGN_HEIGHT_PX,
  SEATED_EMOTE_BUBBLE_ICONS,
  SEATED_V4_ACTIONS,
  SEATED_VISUAL_HEIGHT,
  SEATING_V4_ANCHORS,
  SEATING_V4_FRAMES,
  computeSeatedV4Transform,
  resolveSeatVisualBranch,
  resolveSeatedV4Pose,
} from '@/characters/SeatedSpritesV3';
import { computeSeatedV4CrownPlacement } from '@/characters/MayorCrownV1';
import { UNIVERSAL_EMOTE_LIST } from '@/characters/UniversalAnimationLibrary';
import { V2_TAVERN_BENCHES, V2_VILLAGE_BENCHES } from '@/world/VillageV2Layout';

const VENDOR_ROOT = path.resolve('vendor/dtl-seated-emotes-v4/dtl_seated_actions_v4');

describe('DTL Seated Emotes V4 — Compact SEATED_VISUAL_HEIGHT & 48 Composite Sprites', () => {
  it('installs all 48 transparent composite PNGs (16 idle + 16 point + 16 like) byte-identical to vendor with no exposed source atlases', async () => {
    expect(SEATED_V4_ACTIONS).toEqual(['idle', 'point', 'like']);
    expect(SEATING_V4_FRAMES).toHaveLength(48);
    expect(Object.keys(SEATING_V4_ANCHORS)).toHaveLength(48);
    expect(new Set(SEATING_V4_FRAMES.map((f) => f.textureKey)).size).toBe(48);
    expect(fs.existsSync(path.resolve('public/assets/seating-v4/like-atlas.png'))).toBe(false);
    expect(fs.existsSync(path.resolve('public/assets/seating-v4/point-atlas.png'))).toBe(false);

    for (const f of SEATING_V4_FRAMES) {
      const pubFile = path.resolve('public', f.publicPath.slice(1));
      const venFile = path.join(VENDOR_ROOT, f.vendorRelPath);
      expect(fs.existsSync(pubFile), `Missing public V4 sprite: ${pubFile}`).toBe(true);
      expect(fs.existsSync(venFile), `Missing vendor V4 sprite: ${venFile}`).toBe(true);
      expect(fs.readFileSync(pubFile).equals(fs.readFileSync(venFile))).toBe(true);

      const meta = await sharp(pubFile).metadata();
      expect(meta.hasAlpha).toBe(true);
      expect(meta.width).toBe(f.anchor.width);
      expect(meta.height).toBe(f.anchor.height);
      expect(f.anchor.groundX).toBeGreaterThan(0.2);
      expect(f.anchor.groundX).toBeLessThan(0.8);
      expect(f.anchor.groundY).toBeGreaterThan(0.94);
      expect(f.anchor.groundY).toBeLessThanOrEqual(1);
    }
  });

  it('uses ONE unified SEATED_VISUAL_HEIGHT (~18–20% smaller than V3) with zero height/ground drift across idle, point, like, male & female', () => {
    // 144 design px vs 176 design px V3 reference = 18.18% reduction
    expect(SEATED_DESIGN_HEIGHT_PX).toBe(144);
    expect(SEATED_VISUAL_HEIGHT).toBeCloseTo((144 * 720) / 941, 6);

    for (const benches of [V2_VILLAGE_BENCHES, V2_TAVERN_BENCHES]) {
      for (const bench of benches) {
        expect(bench.depthScale).toBeGreaterThanOrEqual(SEATED_DEPTH_SCALE_MIN - 1e-6);
        expect(bench.depthScale).toBeLessThanOrEqual(SEATED_DEPTH_SCALE_MAX + 1e-6);

        const expectedH = SEATED_VISUAL_HEIGHT * bench.depthScale;
        for (const app of ['default-male', 'default-female'] as const) {
          for (const action of SEATED_V4_ACTIONS) {
            for (const dir of SEAT_DIRECTIONS) {
              const tr = computeSeatedV4Transform(app, action, dir, bench);
              // Strictly identical visual height across idle, pointing (even with extended arm!), and like
              expect(tr.drawH).toBeCloseTo(expectedH, 6);
              // Exact 0.00px seat ground anchor invariant across all actions
              expect(bench.sitX + tr.offsetX).toBeCloseTo(bench.spriteX, 6);
              expect(bench.sitY + tr.offsetY).toBeCloseTo(bench.spriteBottomY, 6);
              // Per-action Mayor Crown placement sits cleanly on head across idle, point, and like
              const crown = computeSeatedV4CrownPlacement(app, action, dir, tr);
              expect(crown.direction).toBe(dir);
              expect(crown.drawW).toBeGreaterThan(18);
              expect(crown.bottomCenterY).toBeGreaterThan(tr.visualTopRelY);
              expect(crown.topRelY).toBeLessThan(tr.visualTopRelY);
            }
          }
        }
      }
    }
  });

  it('routes every seated universal emote cleanly onto V4 composites (point/like native, all others idle+bubble, zero standing fallback)', () => {
    // Local private target pointing overrides to V4 point composite facing target
    expect(
      resolveSeatedV4Pose({
        state: 'SITTING',
        animation: 'seated_idle',
        seatFacing: 'north',
        localPointDirection: 'north-west',
      })
    ).toEqual({ action: 'point', direction: 'north-west', bubbleIcon: null });

    // Social pointing emote (slot 5) -> V4 point composite
    expect(
      resolveSeatedV4Pose({
        state: 'GESTURE',
        animation: 'pointing',
        seatFacing: 'north',
        socialPointDirection: 'north-east',
      })
    ).toEqual({ action: 'point', direction: 'north-east', bubbleIcon: null });

    // Like emote (slot 3) -> V4 like composite
    expect(
      resolveSeatedV4Pose({
        state: 'GESTURE',
        animation: 'thumbs_up',
        seatFacing: 'south',
      })
    ).toEqual({ action: 'like', direction: 'south', bubbleIcon: null });

    // Every single universal emote in slots 1–9, 0 resolves to a valid V4 composite (never undefined!)
    for (const spec of UNIVERSAL_EMOTE_LIST) {
      const res = resolveSeatedV4Pose({
        state: spec.state,
        animation: spec.emote,
        seatFacing: 'north',
        socialPointDirection: 'west',
      });
      if (spec.emote === 'pointing') {
        expect(res).toEqual({ action: 'point', direction: 'west', bubbleIcon: null });
      } else if (spec.emote === 'thumbs_up') {
        expect(res).toEqual({ action: 'like', direction: 'north', bubbleIcon: null });
      } else {
        expect(res.action).toBe('idle');
        expect(res.direction).toBe('north');
        expect(res.bubbleIcon).toBe(SEATED_EMOTE_BUBBLE_ICONS[spec.emote]);
        expect(typeof res.bubbleIcon).toBe('string');
      }
    }

    // Seated idle has no bubble
    expect(
      resolveSeatedV4Pose({ state: 'SITTING', animation: 'campfire_sitting', seatFacing: 'east' })
    ).toEqual({ action: 'idle', direction: 'east', bubbleIcon: null });

    // Single visual branch invariant across empty, grave, composite, stand-up
    expect(resolveSeatVisualBranch({ hasPlayer: false, isAlive: false, usesDefaultV3: true })).toBe('empty');
    expect(resolveSeatVisualBranch({ hasPlayer: true, isAlive: false, isSeatedOnStool: true, usesDefaultV3: true })).toBe('grave');
    expect(resolveSeatVisualBranch({ hasPlayer: true, isAlive: true, isSeatedOnStool: true, usesDefaultV3: true })).toBe('composite_v3');
    expect(resolveSeatVisualBranch({ hasPlayer: true, isAlive: true, isSeatedOnStool: true, isStandingUp: true, usesDefaultV3: true })).toBe('separate_stool');
  });
});
