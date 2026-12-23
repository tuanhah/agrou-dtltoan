/** Native artwork coordinates, relative to the shared (128, 242) ground anchor. */
export interface Point { x: number; y: number }
export interface Limb { root: Point; joint: Point; end: Point; angle: number; contact: boolean }
export interface SkeletonPose {
  pelvis: Point;
  chest: Point;
  neck: Point;
  headAngle: number;
  chestAngle: number;
  pelvisAngle: number;
  eyeOpen: number;
  leftArm: Limb;
  rightArm: Limb;
  leftLeg: Limb;
  rightLeg: Limb;
}
export interface BindLimb { root: Point; joint: Point; end: Point }
export interface BindSkeleton {
  pelvis: Point; chest: Point; neck: Point;
  leftArm: BindLimb; rightArm: BindLimb; leftLeg: BindLimb; rightLeg: BindLimb;
}
export const REST: BindSkeleton = {
  pelvis: { x: 0, y: -73 },
  chest: { x: 0, y: -121 },
  neck: { x: 0, y: -139 },
  leftArm: { root: { x: -23, y: -126 }, joint: { x: -34, y: -100 }, end: { x: -39, y: -77 } },
  rightArm: { root: { x: 23, y: -126 }, joint: { x: 32, y: -100 }, end: { x: 38, y: -77 } },
  leftLeg: { root: { x: -14, y: -73 }, joint: { x: -18, y: -40 }, end: { x: -22, y: -10 } },
  rightLeg: { root: { x: 14, y: -73 }, joint: { x: 16, y: -40 }, end: { x: 21, y: -10 } },
};
export const clamp = (n: number, a: number, b: number) => Math.max(a, Math.min(b, n));
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (t: number) => { const u = clamp(t, 0, 1); return u * u * (3 - 2 * u); };
export const rotate = (p: Point, a: number): Point => ({ x: p.x * Math.cos(a) - p.y * Math.sin(a), y: p.x * Math.sin(a) + p.y * Math.cos(a) });
export const add = (a: Point, b: Point): Point => ({ x: a.x + b.x, y: a.y + b.y });
export const length = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.y - a.y);

/** Analytic two-bone IK. Reach limits prevent stretching and singular knees/elbows. */
export function solveLimb(root: Point, goal: Point, upper: number, lower: number, bend: number, angle = 0, contact = false): Limb {
  const dx = goal.x - root.x, dy = goal.y - root.y;
  const rawDistance = Math.hypot(dx, dy);
  const distance = clamp(rawDistance, Math.abs(upper - lower) + 0.05, upper + lower - 0.03);
  const heading = Math.atan2(dy, dx);
  const offset = Math.acos(clamp((upper * upper + distance * distance - lower * lower) / (2 * upper * distance), -1, 1));
  const a = heading + offset * Math.sign(bend || 1);
  return {
    root: { ...root },
    joint: { x: root.x + Math.cos(a) * upper, y: root.y + Math.sin(a) * upper },
    end: { x: root.x + Math.cos(heading) * distance, y: root.y + Math.sin(heading) * distance },
    angle, contact,
  };
}

/** A segment's rigid transform from the bind skeleton into the animated skeleton. */
export function transformSegment(p: Point, from: Point, to: Point, nextFrom: Point, nextTo: Point): Point {
  const angle = Math.atan2(nextTo.y - nextFrom.y, nextTo.x - nextFrom.x) - Math.atan2(to.y - from.y, to.x - from.x);
  return add(nextFrom, rotate({ x: p.x - from.x, y: p.y - from.y }, angle));
}
