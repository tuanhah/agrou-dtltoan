import { describe, expect, it } from 'vitest';
import { PuppetMotion, directions, type Performance } from '../src/characters/PuppetMotion';
import { ArticulatedMotion } from '../src/characters/ArticulatedMotion';
import { length } from '../src/characters/Skeleton';

function context(): Performance {
  return {
    animation: 'idle',
    time: 0,
    dt: 1 / 60,
    direction: 'south',
    seated: false,
    speaking: false,
    x: 0,
    y: 0,
    scale: 0.56,
    preview: false,
    lookX: 0,
    lookY: 0,
    legacy: new ArticulatedMotion().pose,
    duration: 2,
  };
}
describe('production puppet', () => {
  for (const action of ['walking', 'running'] as const) {
    it(action + ' plants each supporting ankle on the actual ground plane in eight directions', () => {
      for (const [i, direction] of directions.entries()) {
        const motion = new PuppetMotion(),
          p = context();
        p.direction = direction;
        motion.reset(direction);
        const dx = Math.sin((i * Math.PI) / 4),
          dy = 0.46 * Math.cos((i * Math.PI) / 4);
        const plants = new Map<string, { x: number; y: number }>();
        let air = 0,
          contacts = 0;
        motion.update(p);
        p.animation = action;
        for (let k = 0; k < 145; k++) {
          p.dt = [0.016, 0.021, 0.014, 0.013][k % 4];
          p.time += p.dt;
          const travel = (action === 'walking' ? 86 : 172) * p.dt;
          p.x += travel * dx;
          p.y += travel * dy;
          const pose = motion.update(p);
          if (!pose.leftLeg.contact && !pose.rightLeg.contact) air++;
          for (const part of ['leftLeg', 'rightLeg'] as const) {
            const leg = pose[part];
            if (!leg.contact) {
              plants.delete(part);
              continue;
            }
            const pt = { x: p.x + leg.end.x * pose.mirror * p.scale, y: p.y + leg.end.y * p.scale };
            if (plants.has(part)) {
              expect(length(plants.get(part)!, pt)).toBeLessThan(0.001);
              contacts++;
            }
            plants.set(part, pt);
          }
        }
        expect(contacts).toBeGreaterThan(55);
        if (action === 'walking') expect(air).toBe(0);
        else expect(air).toBeGreaterThan(10);
      }
    });
  }
  it('retains both segment lengths when a held hand is interrupted', () => {
    const p = context(),
      motion = new PuppetMotion();
    p.animation = 'voting';
    for (let i = 0; i < 64; i++) {
      p.time += p.dt;
      motion.update(p);
    }
    p.time = 0;
    p.animation = 'idle';
    for (let i = 0; i < 20; i++) {
      p.time += p.dt;
      const arm = motion.update(p).rightArm;
      expect(length(arm.root, arm.joint)).toBeCloseTo(27, 4);
      expect(length(arm.joint, arm.end)).toBeCloseTo(24, 4);
      expect(arm.end.x).toBeGreaterThan(30);
    }
  });
  it('rises only after the torso has transferred over the feet', () => {
    const p = context(),
      motion = new PuppetMotion();
    p.direction = 'east';
    p.seated = true;
    p.animation = 'seated_idle';
    const sitting = motion.update(p);
    p.animation = 'standing_up';
    for (let i = 1; i <= 60; i++) {
      p.time = i / 60;
      const pose = motion.update(p);
      if (i === 18) {
        expect(pose.neck.x - sitting.neck.x).toBeGreaterThan(17);
        expect(Math.abs(pose.pelvis.y - sitting.pelvis.y)).toBeLessThan(2);
      }
      expect(pose.leftLeg.end).toEqual(sitting.leftLeg.end);
      if (i === 60) expect(pose.pelvis.y).toBeCloseTo(-73);
    }
  });
});
