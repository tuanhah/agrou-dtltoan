import { describe, expect, it } from 'vitest';
import { ArticulatedMotion, MotionContext } from '@/characters/ArticulatedMotion';
import { ANIMATION_CATALOG } from '@/characters/AnimationCatalog';
import { createNeutralPose } from '@/characters/CharacterAnimator';
import { length, REST } from '@/characters/Skeleton';
import { bindRegion, deformVertex } from '@/characters/SkeletonSkin';
import { skinProfile, retargetSkeleton } from '@/characters/SkinProfiles';

const legacy = createNeutralPose();
describe('Articulated body, support constraints and skinning', () => {
  it('preserves both bone lengths across the complete animation catalog and interruptions', () => {
    const motion = new ArticulatedMotion();
    for (const clip of ANIMATION_CATALOG) {
      for (let frame = 0; frame < 90; frame++) {
        const pose = motion.update(clip.id, frame / 60, frame / 60, 1 / 60, 0.7, legacy);
        for (const side of ['leftArm', 'rightArm', 'leftLeg', 'rightLeg'] as const) {
          const limb = pose[side], bind = REST[side];
          expect(length(limb.root, limb.joint), `${clip.id} ${side} upper`).toBeCloseTo(length(bind.root, bind.joint), 6);
          expect(length(limb.joint, limb.end), `${clip.id} ${side} lower`).toBeCloseTo(length(bind.joint, bind.end), 6);
        }
      }
    }
  });

  it.each([[1, 0], [-1, 0], [0, 1], [0, -1], [0.707, 0.707]])('locks stance feet in world space for direction %s,%s', (vx, vy) => {
    const motion = new ArticulatedMotion();
    const previous: Array<{ x: number; y: number } | undefined> = [];
    let contacts = 0;
    for (let i = 0; i < 180; i++) {
      const context: MotionContext = { x: i * vx * 1.2, y: i * vy * 1.2, scale: 0.56 };
      const p = motion.update('walking', i / 60, i / 60, 1 / 60, 0.6, legacy, context);
      [p.leftLeg, p.rightLeg].forEach((leg, side) => {
        const point = { x: context.x + leg.end.x * context.scale, y: context.y + (leg.end.y + 10) * context.scale };
        if (leg.contact && previous[side]) {
          contacts++;
          expect(length(point, previous[side]!), `frame ${i} side ${side}`).toBeLessThan(0.001);
        }
        previous[side] = leg.contact ? point : undefined;
      });
    }
    expect(contacts).toBeGreaterThan(50);
  });

  it('does not advance a real gait when blocked by collision', () => {
    const motion = new ArticulatedMotion();
    for (let i = 0; i < 30; i++) motion.update('walking', i / 60, i / 60, 1 / 60, 1, legacy, { x: 100, y: 100, scale: 0.56 });
    expect(motion.phaseDistance).toBe(0);
  });

  it('keeps seated hips and feet through speech, votes, pointing and night/dawn', () => {
    const motion = new ArticulatedMotion();
    for (const anim of ['campfire_sitting', 'discussing', 'voting', 'suspect_point', 'night_sleep', 'waking_up'] as const) {
      for (let i = 0; i < 100; i++) motion.update(anim, i / 60, i / 60, 1 / 60, 0, legacy, { x: 100, y: 100, scale: 0.56, seated: true });
      expect(motion.pose.pelvis.y).toBeGreaterThan(-45);
      expect(motion.pose.leftLeg.end.y).toBeCloseTo(-10, 5);
      expect(motion.pose.rightLeg.end.y).toBeCloseTo(-10, 5);
    }
  });

  it('moves actual arm and torso artwork and bends knees when sitting', () => {
    const motion = new ArticulatedMotion();
    for (let i = 0; i < 60; i++) motion.update('voting', i / 60, 0, 1 / 60, 0, legacy);
    const binding = { x: 38, y: -77, region: bindRegion(38, -77) };
    expect(length(binding, deformVertex(binding, motion.pose))).toBeGreaterThan(45);
    const before = motion.pose;
    for (let i = 0; i < 60; i++) motion.update('seated_idle', i / 60, 0, 1 / 60, 0, legacy);
    expect(motion.pose.pelvis.y - before.pelvis.y).toBeGreaterThan(20);
    expect(Math.abs(motion.pose.leftLeg.joint.x - motion.pose.leftLeg.root.x)).toBeGreaterThan(20);
  });

  it('crossfades state changes with no first-frame pose jump', () => {
    const motion = new ArticulatedMotion();
    for (let i = 0; i < 90; i++) motion.update('voting', i / 60, 0, 1 / 60, 0, legacy);
    const before = structuredClone(motion.pose);
    const after = motion.update('idle', 0, 0, 1 / 120, 0, legacy);
    expect(length(before.rightArm.end, after.rightArm.end)).toBeLessThan(1);
    expect(length(before.neck, after.neck)).toBeLessThan(0.5);
  });

  it('binds long hair, capes and skirts independently from moving limbs', () => {
    expect(bindRegion(-36, -110, skinProfile('char_yuna_view_south'))).toBe('hair');
    expect(bindRegion(34, -55, skinProfile('char_frost_view_south'))).toBe('garment');
    expect(bindRegion(20, -60, skinProfile('char_wony_view_south'))).toBe('garment');
  });

  it('retargets profile shoulders and preserves side-view bone lengths', () => {
    const motion = new ArticulatedMotion();
    for (let i = 0; i < 60; i++) motion.update('voting', i / 60, 0, 1 / 60, 0, legacy);
    for (const direction of ['east', 'west']) {
      const profile = skinProfile(`char_male_view_${direction}`);
      const pose = retargetSkeleton(motion.pose, profile);
      expect(Math.abs(pose.rightArm.root.x)).toBeLessThan(8);
      for (const side of ['leftArm', 'rightArm', 'leftLeg', 'rightLeg'] as const) {
        expect(length(pose[side].root, pose[side].joint)).toBeCloseTo(length(profile.bind[side].root, profile.bind[side].joint), 6);
        expect(length(pose[side].joint, pose[side].end)).toBeCloseTo(length(profile.bind[side].joint, profile.bind[side].end), 6);
      }
    }
  });

  it('raises a recovery foot while settling after movement instead of sliding it on the floor', () => {
    const motion = new ArticulatedMotion();
    for (let i = 0; i < 40; i++) motion.update('walking', i / 60, 0, 1 / 60, 0.6, legacy);
    let sawRecoveryStep = false;
    for (let i = 0; i < 34; i++) {
      const p = motion.update('idle', i / 60, 0, 1 / 60, 0, legacy);
      if (!p.leftLeg.contact && p.leftLeg.end.y < -11) sawRecoveryStep = true;
    }
    expect(sawRecoveryStep).toBe(true);
    expect(motion.pose.leftLeg.end.x).toBeCloseTo(-22, 4);
    expect(motion.pose.rightLeg.end.x).toBeCloseTo(21, 4);
  });
});
