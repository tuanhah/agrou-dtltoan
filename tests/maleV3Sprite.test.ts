import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import {
  direction8ToCardinal4,
  getAllV3ManifestFrames,
  getV3Clip,
  getV3ClipDurationMs,
  MALE_V3_MANIFEST,
  mapGameToV3Action,
  resolveV3Direction,
  sampleV3Clip,
  V3_ANCHOR_X,
  V3_ANCHOR_Y,
  V3_DIRECTIONAL_CHAIR_FRAMES,
  V3_FRAME_HEIGHT,
  V3_FRAME_WIDTH,
  V3_ORIGIN_X,
  V3_ORIGIN_Y,
  V3ActionName,
} from '@/characters/SpriteV3Runtime';
import { CharacterStateMachine } from '@/characters/CharacterStateMachine';

describe('Approved Default Male V3 Sprite Pack & Runtime Integration', () => {
  it('verifies all 78 manifest PNG frames exist on disk at exact 384x384 with transparent alpha and canonical anchor (192,352)', async () => {
    const frames = getAllV3ManifestFrames();
    expect(frames.length).toBe(78);
    expect(V3_FRAME_WIDTH).toBe(384);
    expect(V3_FRAME_HEIGHT).toBe(384);
    expect(V3_ANCHOR_X).toBe(192);
    expect(V3_ANCHOR_Y).toBe(352);
    expect(V3_ORIGIN_X).toBeCloseTo(0.5, 5);
    expect(V3_ORIGIN_Y).toBeCloseTo(352 / 384, 5);

    for (const f of frames) {
      const diskPath = path.resolve('public', f.publicPath.replace(/^\//, ''));
      expect(fs.existsSync(diskPath), `Missing V3 PNG frame: ${diskPath}`).toBe(true);
      const meta = await sharp(diskPath).metadata();
      expect(meta.width).toBe(384);
      expect(meta.height).toBe(384);
      expect(meta.hasAlpha).toBe(true);
    }
  });

  it('samples every clip across all 15 manifest actions at start, midpoint, end and past-end with valid lift & events', () => {
    const actions = Object.keys(MALE_V3_MANIFEST.animations) as V3ActionName[];
    expect(actions.length).toBe(15);

    for (const act of actions) {
      const dirMap = MALE_V3_MANIFEST.animations[act];
      for (const [dir, clip] of Object.entries(dirMap)) {
        if (!clip) continue;
        const total = clip.durationsMs.reduce((a, b) => a + b, 0);
        for (const t of [0, total * 0.25, total * 0.5, total - 1, total + 50]) {
          const s = sampleV3Clip(clip, t, false);
          expect(MALE_V3_MANIFEST.frames[s.frame], `Invalid frame ${s.frame} in ${act}.${dir}`).toBeDefined();
          expect(Number.isFinite(s.visualLiftPx)).toBe(true);
        }
      }
    }

    // Verify parabolic jump visualLift peaks at 68px at midpoint of frame 1 (230..930ms -> mid 580ms)
    const { clip: jumpEast } = getV3Clip('jump', 'east');
    const jumpPeak = sampleV3Clip(jumpEast, 230 + 350, false);
    expect(jumpPeak.frame).toBe('jump_east_air');
    expect(jumpPeak.visualLiftPx).toBeCloseTo(68, 1);

    // Verify 8-frame side run visualLiftPx = 24px on frames 4 and 8 (index 3 and 7)
    const { clip: runEast } = getV3Clip('run', 'east');
    expect(sampleV3Clip(runEast, 71 * 3 + 10, false).visualLiftPx).toBe(24);
    expect(sampleV3Clip(runEast, 71 * 0 + 10, false).visualLiftPx).toBe(0);

    // Verify heart clip one-shot event threshold at 450ms
    const { clip: heartEast } = getV3Clip('heart', 'east');
    expect(heartEast.event?.name).toBe('heartProjectile');
    expect(heartEast.event?.atMs).toBe(450);
  });

  it('enforces 4-direction locomotion, target-facing heart/point, and east/west-only 3/4 poses without rotating bitmaps', () => {
    expect(direction8ToCardinal4('north')).toBe('north');
    expect(direction8ToCardinal4('south')).toBe('south');
    expect(direction8ToCardinal4('north-east')).toBe('east');
    expect(direction8ToCardinal4('south-west')).toBe('west');

    // Target-facing heart & point resolve from actual target world X delta
    expect(resolveV3Direction('heart', 'south', 'west', 120)).toBe('east');
    expect(resolveV3Direction('heart', 'south', 'east', -120)).toBe('west');
    expect(resolveV3Direction('point', 'north', 'east', -80)).toBe('west');

    // Non-locomotion 3/4 poses preserve last horizontal direction rather than fabricating north/south
    expect(resolveV3Direction('chair', 'north', 'west')).toBe('west');
    expect(resolveV3Direction('floor', 'south', 'east')).toBe('east');
    expect(resolveV3Direction('vote', 'north', 'east')).toBe('east');
  });

  it('maps chair vs floor sitting and standFromChair vs standFromFloor and locks movement until standing', () => {
    expect(mapGameToV3Action('SITTING', 'seated_idle', 'chair')).toBe('chair');
    expect(mapGameToV3Action('SIT_FLOOR', 'sit_cross_legged', 'floor')).toBe('floor');
    expect(mapGameToV3Action('STAND_UP', 'standing_up', 'chair')).toBe('standFromChair');
    expect(mapGameToV3Action('STAND_UP', 'standing_up', 'floor')).toBe('standFromFloor');
    expect(getV3ClipDurationMs('standFromFloor', 'east')).toBe(500);

    // Floor sitting locks player movement until standing up completes
    const sm = new CharacterStateMachine();
    expect(sm.transition('SIT_FLOOR', { animation: 'sit_cross_legged' })).toBe(true);
    expect(sm.isOnFloor).toBe(true);
    expect(sm.canMove()).toBe(false);

    expect(sm.transition('STAND_UP', { animation: 'standing_up', durationMs: 500 })).toBe(true);
    expect(sm.canMove()).toBe(false);
    sm.update(550);
    expect(sm.state).toBe('IDLE');
    expect(sm.canMove()).toBe(true);
  });

  it('verifies directional campfire-facing chair sprites exist at 384x384 with alpha', async () => {
    expect(V3_DIRECTIONAL_CHAIR_FRAMES.length).toBe(4);
    for (const f of V3_DIRECTIONAL_CHAIR_FRAMES) {
      const diskPath = path.resolve('public', f.publicPath.replace(/^\//, ''));
      expect(fs.existsSync(diskPath), `Missing directional chair PNG: ${diskPath}`).toBe(true);
      const meta = await sharp(diskPath).metadata();
      expect(meta.width).toBe(384);
      expect(meta.height).toBe(384);
      expect(meta.hasAlpha).toBe(true);
    }

  });
});
