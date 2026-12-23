import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import {
  SEATING_V3_ANCHORS,
  SEATING_V3_FRAMES,
  SEAT_DIRECTIONS,
  SEATED_VISUAL_HEIGHT,
  computeSeatedV3Transform,
  facingToFire,
  resolveSeatVisualBranch,
} from '@/characters/SeatedSpritesV3';
import { computeSeatedV3CrownPlacement } from '@/characters/MayorCrownV1';
import { V2_TAVERN_BENCHES, V2_VILLAGE_BENCHES, V2_VILLAGE_CENTER } from '@/world/VillageV2Layout';

const RING = [
  'south',
  'south-west',
  'south-west',
  'west',
  'north-west',
  'north-west',
  'north',
  'north-east',
  'north-east',
  'east',
  'south-east',
  'south-east',
];

const VENDOR_ROOT = path.resolve('vendor/dtl-seated-emotes-v4/dtl_seated_actions_v4');

describe('DTL Seating V3 (One-Piece Character + Stool Composite)', () => {
  it('turns all 12 seats of both maps cleanly into the campfire center', () => {
    expect(V2_VILLAGE_BENCHES.map((b) => b.facing)).toEqual(RING);
    expect(V2_TAVERN_BENCHES.map((b) => b.facing)).toEqual(RING);
    for (const b of V2_VILLAGE_BENCHES) {
      const dx = V2_VILLAGE_CENTER.x - b.sitX;
      if (b.facing.includes('east')) expect(dx).toBeGreaterThan(0);
      if (b.facing.includes('west')) expect(dx).toBeLessThan(0);
    }
    // Bottom 3 seats MUST face north / north-east / north-west into the fire
    expect(V2_VILLAGE_BENCHES[5].facing).toBe('north-west');
    expect(V2_VILLAGE_BENCHES[6].facing).toBe('north');
    expect(V2_VILLAGE_BENCHES[7].facing).toBe('north-east');
  });

  it('undoes isometric vertical compression and safely falls back when seat is on the fire', () => {
    expect(facingToFire({ x: 0, y: 0 }, { x: 100, y: 50 }, 0.5)).toBe('south-east');
    expect(facingToFire({ x: 0, y: 0 }, { x: -100, y: 0 }, 0.5)).toBe('west');
    expect(facingToFire({ x: 5, y: 5 }, { x: 5, y: 5 }, 0.5)).toBe('south');
  });

  it('installs all 16 transparent composite V3 PNGs byte-identical to vendor with valid normalized anchors', async () => {
    expect(SEAT_DIRECTIONS).toHaveLength(8);
    expect(SEATING_V3_FRAMES).toHaveLength(16);
    expect(new Set(SEATING_V3_FRAMES.map((f) => f.textureKey)).size).toBe(16);
    expect(Object.keys(SEATING_V3_ANCHORS)).toHaveLength(16);

    for (const f of SEATING_V3_FRAMES) {
      const pubFile = path.resolve('public', f.publicPath.slice(1));
      const venFile = path.join(VENDOR_ROOT, f.vendorRelPath);
      expect(fs.existsSync(pubFile), `Missing public V3 sprite: ${pubFile}`).toBe(true);
      expect(fs.existsSync(venFile), `Missing vendor V3 sprite: ${venFile}`).toBe(true);
      expect(fs.readFileSync(pubFile).equals(fs.readFileSync(venFile))).toBe(true);

      const meta = await sharp(pubFile).metadata();
      expect(meta.hasAlpha).toBe(true);
      expect(meta.width).toBe(f.anchor.width);
      expect(meta.height).toBe(f.anchor.height);
      expect(f.anchor.groundX).toBeGreaterThan(0);
      expect(f.anchor.groundX).toBeLessThan(1);
      expect(f.anchor.groundY).toBeGreaterThan(0.9);
      expect(f.anchor.groundY).toBeLessThanOrEqual(1);
    }
  });

  it('enforces single-branch seat rendering (empty / grave / composite / separate_stool) with zero duplicate stools', () => {
    expect(
      resolveSeatVisualBranch({ hasPlayer: false, isAlive: false, isSeatedOnStool: false, usesDefaultV3: true })
    ).toBe('empty');
    expect(
      resolveSeatVisualBranch({ hasPlayer: true, isAlive: false, isSeatedOnStool: true, usesDefaultV3: true })
    ).toBe('grave');
    expect(
      resolveSeatVisualBranch({ hasPlayer: true, isAlive: true, isSeatedOnStool: true, usesDefaultV3: true })
    ).toBe('composite_v3');
    // Non-default skin keeps separate stool
    expect(
      resolveSeatVisualBranch({ hasPlayer: true, isAlive: true, isSeatedOnStool: true, usesDefaultV3: false })
    ).toBe('separate_stool');
    // DTL V4: Seated pointing and seated emotes STAY on one-piece composite (never showing duplicate stool!)
    expect(
      resolveSeatVisualBranch({
        hasPlayer: true,
        isAlive: true,
        isSeatedOnStool: true,
        usesDefaultV3: true,
        hasLocalPointPose: true,
      })
    ).toBe('composite_v3');
    // Leaving the seat (STAND_UP) atomically restores the separate empty stool
    expect(
      resolveSeatVisualBranch({
        hasPlayer: true,
        isAlive: true,
        isSeatedOnStool: true,
        isStandingUp: true,
        usesDefaultV3: true,
      })
    ).toBe('separate_stool');
  });

  it('aligns every composite sprite to exact seat ground anchor and unified compact SEATED_VISUAL_HEIGHT across all 12 seats', () => {
    for (const bench of V2_VILLAGE_BENCHES) {
      for (const app of ['default-male', 'default-female'] as const) {
        const tr = computeSeatedV3Transform(app, bench.facing, bench);
        expect(Number.isFinite(tr.scale) && tr.scale > 0).toBe(true);
        // Exact stool ground anchor alignment (0px drift from bench.spriteX / bench.spriteBottomY)
        expect(bench.sitX + tr.offsetX).toBeCloseTo(bench.spriteX, 4);
        expect(bench.sitY + tr.offsetY).toBeCloseTo(bench.spriteBottomY, 4);
        // Compact V4 unified visual height (~18-20% smaller than V3, strictly SEATED_VISUAL_HEIGHT * depthScale)
        expect(tr.drawH).toBeCloseTo(SEATED_VISUAL_HEIGHT * bench.depthScale, 4);
        expect(tr.drawH / bench.spriteW).toBeGreaterThanOrEqual(2.0);
        expect(tr.drawH / bench.spriteW).toBeLessThanOrEqual(2.2);
        // Visual top stays safely above head for overhead UI placement
        expect(tr.visualTopRelY).toBeLessThan(-70);
        expect(tr.visualTopRelY).toBeGreaterThan(-125);
      }
    }
  });

  it('places the 8-direction Village Chief golden crown cleanly on top of every seat head without any floating banner', () => {
    for (const bench of V2_VILLAGE_BENCHES) {
      for (const app of ['default-male', 'default-female'] as const) {
        const tr = computeSeatedV3Transform(app, bench.facing, bench);
        const crown = computeSeatedV3CrownPlacement(app, bench.facing, tr);
        expect(crown.direction).toBe(bench.facing);
        expect(crown.drawW).toBeGreaterThan(20);
        expect(crown.drawH).toBeGreaterThan(12);
        // Crown rim seats right into top hair region (slightly below sprite top) and crown top rises above hair
        expect(crown.bottomCenterY).toBeGreaterThan(tr.visualTopRelY);
        expect(crown.bottomCenterY).toBeLessThan(tr.visualTopRelY + tr.drawH * 0.25);
        expect(crown.topRelY).toBeLessThan(tr.visualTopRelY);
      }
    }
  });
});
