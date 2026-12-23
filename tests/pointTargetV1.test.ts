import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import {
  POINT_DIRECTIONS,
  POINT_TARGET_MANIFEST,
  POINT_TARGET_SFX_PATH,
  computePointingGeometry,
  computeSpritePoint,
  directionFromScreen,
  getAllPointTargetFrames,
  getPointTargetTextureKey,
  projectWorldPointToScreen,
  resolvePointGender,
  selectPointPose,
} from '@/characters/PointTargetRuntime';
import {
  V3_DIRECTIONAL_CHAIR_FRAMES,
  V3_UNIFORM_SPRITE_SCALE,
  getAllRegisteredSpriteFrames,
} from '@/characters/SpriteV3Runtime';
import { V2_VILLAGE_BENCHES } from '@/world/VillageV2Layout';
import { WerewolfServerEngine } from '@/werewolf/WerewolfServerEngine';

describe('AGROU Directional Point Target V1 Pack & Runtime', () => {
  it('verifies all 32 complete-body pointing PNGs (384x384 RGBA, anchor 192,352, opaque fingertip pixel), byte-parity with vendor, and WAV SFX', async () => {
    const frames = getAllPointTargetFrames();
    expect(frames.length).toBe(32);
    expect(POINT_TARGET_MANIFEST.size).toEqual({ width: 384, height: 384 });
    expect(POINT_TARGET_MANIFEST.anchor).toEqual({ x: 192, y: 352 });
    expect(POINT_TARGET_MANIFEST.visibility).toEqual({
      selection: 'local_only',
      publicVote: 'aggregate_counts_only',
      socialPoint: 'separate_authorized_emote',
    });

    const publicManifestPath = path.resolve('public/assets/point-target/point-manifest.json');
    expect(fs.existsSync(publicManifestPath)).toBe(true);

    const sfxPath = path.resolve('public', POINT_TARGET_SFX_PATH.replace(/^\//, ''));
    expect(fs.existsSync(sfxPath)).toBe(true);
    const wavHeader = fs.readFileSync(sfxPath).subarray(0, 12).toString('ascii');
    expect(wavHeader.slice(0, 4)).toBe('RIFF');
    expect(wavHeader.slice(8, 12)).toBe('WAVE');

    for (const f of frames) {
      const pubPath = path.resolve('public', f.publicPath.replace(/^\//, ''));
      const vendorPath = path.resolve('vendor/agrou-point-target-v1', f.meta.file);
      expect(fs.existsSync(pubPath), `Missing public pointing PNG: ${pubPath}`).toBe(true);
      expect(fs.existsSync(vendorPath), `Missing vendor pointing PNG: ${vendorPath}`).toBe(true);
      expect(fs.readFileSync(pubPath).equals(fs.readFileSync(vendorPath))).toBe(true);

      const { data, info } = await sharp(pubPath)
        .ensureAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });
      expect(info.width).toBe(384);
      expect(info.height).toBe(384);
      expect(f.meta.anchor).toEqual({ x: 192, y: 352 });

      // Annotated fingertip lies on opaque foreground silhouette
      const tipAlpha = data[(f.meta.fingertip.y * 384 + f.meta.fingertip.x) * 4 + 3];
      expect(tipAlpha, `Transparent fingertip pixel on ${f.textureKey}`).toBeGreaterThan(70);

      // Frame has both transparent background and opaque body
      let hasZeroAlpha = false;
      let opaquePixels = 0;
      for (let i = 3; i < data.length; i += 4) {
        if (data[i] === 0) hasZeroAlpha = true;
        if (data[i] > 155) opaquePixels++;
      }
      expect(hasZeroAlpha).toBe(true);
      expect(opaquePixels).toBeGreaterThan(1000);
    }
  });

  it('namespaces all 32 pointing texture keys cleanly without colliding with Male V3 or Female V1 caches', () => {
    const seen = new Set<string>();
    for (const f of getAllRegisteredSpriteFrames()) {
      seen.add(f.textureKey);
    }
    for (const f of V3_DIRECTIONAL_CHAIR_FRAMES) {
      seen.add(f.textureKey);
    }
    for (const f of getAllPointTargetFrames()) {
      expect(f.textureKey).toBe(getPointTargetTextureKey(f.gender, f.posture, f.direction));
      expect(seen.has(f.textureKey), `Texture key collision: ${f.textureKey}`).toBe(false);
      seen.add(f.textureKey);
    }
    expect(seen.size).toBe(78 + 78 + V3_DIRECTIONAL_CHAIR_FRAMES.length + 32);
    expect(resolvePointGender('male', 'default-male')).toBe('male');
    expect(resolvePointGender('female', 'default-female')).toBe('female');
    expect(resolvePointGender('blaze', null)).toBeNull();
  });

  it('resolves all 8 screen-space directions accurately with 5-degree hysteresis, camera zoom/pan projection, invalid-vector guards, and exact fingertip geometry', () => {
    const origin = { x: 400, y: 400 };
    for (const [idx, expectedDir] of POINT_DIRECTIONS.entries()) {
      const rad = (idx * Math.PI) / 4;
      const target = { x: origin.x + Math.cos(rad) * 200, y: origin.y + Math.sin(rad) * 200 };
      expect(directionFromScreen(origin, target)).toBe(expectedDir);

      for (const gender of ['male', 'female'] as const) {
        for (const posture of ['seated', 'standing'] as const) {
          const pose = selectPointPose(gender, posture, origin, target);
          expect(pose?.direction).toBe(expectedDir);
          expect(pose?.textureKey).toBe(`point_v1_${gender}_${posture}_${expectedDir}`);

          // Verify exact fingertip projection formula (never sprite center!)
          const tip = computeSpritePoint(origin, pose!.frame, pose!.frame.fingertip, V3_UNIFORM_SPRITE_SCALE);
          expect(tip.x).toBeCloseTo(
            origin.x + (pose!.frame.fingertip.x - 192) * V3_UNIFORM_SPRITE_SCALE,
            5
          );
          expect(tip.y).toBeCloseTo(
            origin.y + (pose!.frame.fingertip.y - 352) * V3_UNIFORM_SPRITE_SCALE,
            5
          );
          const geo = computePointingGeometry(origin, target, pose!.frame, V3_UNIFORM_SPRITE_SCALE);
          expect(geo.start).toEqual(tip);
          expect(geo.end).toEqual(target);
          expect(Number.isFinite(geo.angle)).toBe(true);
        }
      }
    }

    // Invalid / zero / coinciding vectors cleanly return null (no pointing at self)
    expect(directionFromScreen({ x: 100, y: 100 }, { x: 100, y: 100 })).toBeNull();
    expect(directionFromScreen({ x: 100, y: 100 }, { x: 100.4, y: 100.4 })).toBeNull();
    expect(directionFromScreen({ x: 0, y: 0 }, { x: Number.NaN, y: 50 })).toBeNull();
    expect(directionFromScreen(null, { x: 10, y: 10 })).toBeNull();

    // Hysteresis around 22.5° sector boundary (default 5° -> holds previous up to 27.5°)
    const ptAt = (deg: number) => ({
      x: Math.cos((deg * Math.PI) / 180) * 100,
      y: Math.sin((deg * Math.PI) / 180) * 100,
    });
    expect(directionFromScreen({ x: 0, y: 0 }, ptAt(25), 'east')).toBe('east');
    expect(directionFromScreen({ x: 0, y: 0 }, ptAt(35), 'east')).toBe('southeast');
    expect(directionFromScreen({ x: 0, y: 0 }, ptAt(359))).toBe('east');

    // Camera projection invariance under zoom & scroll, and correct rotation projection
    const camZoomed = { scrollX: 120, scrollY: 40, zoom: 1.45, width: 1280, height: 720, rotation: 0 };
    const aScreen = projectWorldPointToScreen({ x: 640, y: 560 }, camZoomed);
    const bScreen = projectWorldPointToScreen({ x: 640, y: 310 }, camZoomed);
    expect(directionFromScreen(aScreen, bScreen)).toBe('north');

    // All 132 ordered pairs across all 12 real village campfire benches resolve cleanly
    expect(V2_VILLAGE_BENCHES.length).toBe(12);
    let pairsTested = 0;
    for (const seatA of V2_VILLAGE_BENCHES) {
      for (const seatB of V2_VILLAGE_BENCHES) {
        if (seatA.seatId === seatB.seatId) continue;
        const pMale = selectPointPose('male', 'seated', { x: seatA.sitX, y: seatA.sitY }, { x: seatB.sitX, y: seatB.sitY });
        const pFemale = selectPointPose('female', 'seated', { x: seatA.sitX, y: seatA.sitY }, { x: seatB.sitX, y: seatB.sitY });
        expect(pMale).not.toBeNull();
        expect(pFemale).not.toBeNull();
        pairsTested++;
      }
    }
    expect(pairsTested).toBe(132);

    // Explicitly check Dũng (seat_07 / 6 o'clock) -> Hà (seat_01 / 12 o'clock) is strictly NORTH
    const seatDung = V2_VILLAGE_BENCHES[6];
    const seatHa = V2_VILLAGE_BENCHES[0];
    expect(
      directionFromScreen(
        { x: seatDung.sitX, y: seatDung.sitY },
        { x: seatHa.sitX, y: seatHa.sitY }
      )
    ).toBe('north');
    // Explicitly check Bình (seat_10 / 9 o'clock) -> Minh (seat_04 / 3 o'clock) is strictly EAST
    const seatBinh = V2_VILLAGE_BENCHES[9];
    const seatMinh = V2_VILLAGE_BENCHES[3];
    expect(
      directionFromScreen(
        { x: seatBinh.sitX, y: seatBinh.sitY },
        { x: seatMinh.sitX, y: seatMinh.sitY }
      )
    ).toBe('east');
  });

  it('keeps anonymous vote selection & submission strictly private with zero public directional leaks', () => {
    const engine = new WerewolfServerEngine('point_privacy_check');
    engine.startMatch([
      { playerId: 'dung', displayName: 'Dũng', roleId: 'villager' },
      { playerId: 'ha', displayName: 'Hà', roleId: 'werewolf' },
      { playerId: 'minh', displayName: 'Minh', roleId: 'seer' },
      { playerId: 'an', displayName: 'An', roleId: 'guard' },
    ]);
    engine.beginDayVote();

    // Dũng commits anonymous vote for Hà
    expect(engine.submitDayVote('dung', 'ha', 'req_1').ok).toBe(true);

    // Public broadcast has ONLY aggregate counts — ZERO voter identity or directional pose
    const pub = engine.getPublicVoteBroadcast()!;
    expect(JSON.stringify(pub)).not.toContain('ownVoteTargetId');
    expect(pub.counts.find((c) => c.targetId === 'ha')?.count).toBe(1);

    // Other clients (Hà, Minh, An) see ZERO animation/point events from Dũng
    expect(engine.getClientView('ha').animationEvents).toEqual([]);
    expect(engine.getClientView('minh').animationEvents).toEqual([]);
    expect(engine.getClientView('minh').voteSnapshot?.ownVoteTargetId).toBeNull();
  });
});
