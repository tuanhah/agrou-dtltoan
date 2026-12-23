import { roleActing, type RolePose } from './RoleActing';
import type { AnimationName, Direction8 } from '@/multiplayer/PlayerState';
import { clamp, mix, smooth, solveLimb, type Point, type Limb, type SkeletonPose } from './Skeleton';

export const directions: Direction8[] = [
  'south',
  'south-east',
  'east',
  'north-east',
  'north',
  'north-west',
  'west',
  'south-west',
];
export interface Performance {
  animation: AnimationName;
  time: number;
  dt: number;
  direction: Direction8;
  seated: boolean;
  speaking: boolean;
  x: number;
  y: number;
  scale: number;
  preview: boolean;
  lookX: number;
  lookY: number;
  legacy: Readonly<SkeletonPose>;
  duration: number;
}
export type Hand = 'rest' | 'palm' | 'point' | 'grip' | 'claw' | 'peace';
export type ExpressionKind = 'neutral' | 'joy' | 'focused' | 'fierce' | 'surprised' | 'sad' | 'peek';
export interface Drawing extends SkeletonPose {
  headDirection?: Direction8;
  direction: Direction8;
  mirror: number;
  side: number;
  back: boolean;
  seat: number;
  role?: RolePose;
  expression: ExpressionKind;
  mouth: number;
  hands: [Hand, Hand];
  animation: AnimationName;
  beat: number;
}
const point = (x: number, y: number) => ({ x, y });
const tween = (a: Point, b: Point, w: number) => point(mix(a.x, b.x, w), mix(a.y, b.y, w));
const tau = Math.PI * 2;
const walking = (a: AnimationName) => ['walking', 'running', 'werewolf_prowl'].includes(a);
export const windowed = (t: number, a: number, b: number, c: number, d: number) =>
  smooth((t - a) / (b - a)) * smooth((d - t) / (d - c));
export function keys(t: number, frames: number[][]): number[] {
  const i = frames.findIndex((f) => f[0] >= t);
  if (i < 1) return frames[i === 0 ? 0 : frames.length - 1].slice(1);
  const a = frames[i - 1],
    b = frames[i];
  const u = (t - a[0]) / (b[0] - a[0]);
  // Tangents are limited to the smaller adjacent slope to avoid overshoot.
  return a.slice(1).map((v, k) => {
    const j = k + 1,
      delta = b[j] - v;
    const slope = (x: number) =>
      x * delta <= 0 ? 0 : Math.sign(delta) * Math.min(Math.abs(x), Math.abs(delta));
    const m0 = i === 1 ? 0 : slope(((v - frames[i - 2][j]) * (b[0] - a[0])) / (a[0] - frames[i - 2][0]));
    const m1 =
      i === frames.length - 1
        ? 0
        : slope(((frames[i + 1][j] - b[j]) * (b[0] - a[0])) / (frames[i + 1][0] - b[0]));
    return v + smooth(u) * delta + u * (1 - u) * ((1 - u) * m0 - u * m1);
  });
}

// Key times, seat compression, forward lean, head lag, hand reach.
const descend = [
  [0, 0, 0, 0, 0],
  [0.12, 0, 0.055, 0.02, 0.04],
  [0.32, 0.19, 0.24, 0.1, 0.72],
  [0.52, 0.65, 0.31, 0.13, 1],
  [0.72, 1, 0.16, 0.09, 0.45],
  [0.8, 1.025, 0.066, 0.045, 0.1],
  [0.92, 1, 0, 0, 0],
];
const ascend = [
  [0, 1, 0, 0, 0],
  [0.16, 1, 0.14, 0.06, 0.14],
  [0.32, 0.97, 0.39, 0.17, 0.55],
  [0.48, 0.72, 0.36, 0.15, 0.8],
  [0.71, 0.17, 0.21, 0.05, 0.63],
  [0.88, 0, -0.031, -0.05, 0.08],
  [1.04, 0, 0, 0, 0],
];
// Upper arm and forearm angles from downward vertical. The hand travels OUT
// around the cheek on the ascent and trails the elbow on the way down.
const salute = [
  [0, 18, 12, 0],
  [0.1, 15, 8, 0],
  [0.22, 33, 54, 0],
  [0.34, 61, 119, 0],
  [0.46, 91, 159, 1],
  [0.6, 119, 174, 1],
  [0.73, 114, 172, 1],
  [1.03, 115, 172, 1],
  [1.19, 94, 154, 1],
  [1.34, 55, 101, 0],
  [1.52, 15, 16, 0],
  [1.6, 18, 12, 0],
];
const idleKeys = [
  [0, 0, 0],
  [0.65, 0.65, -0.008],
  [1.45, 1.6, -0.016],
  [2.3, 1.9, 0.01],
  [3.4, 0.25, 0.02],
  [4.6, -1.7, 0.009],
  [5.5, -1.25, -0.004],
  [6.4, 0, 0],
];
const rad = Math.PI / 180;
export function armFK(root: Point, s: number, upper: number, lower: number, projection = 1): Limb {
  const joint = point(
    root.x + s * 27 * Math.sin(upper * rad) * projection,
    root.y + 27 * Math.cos(upper * rad),
  );
  const end = point(
    joint.x + s * 24 * Math.sin(lower * rad) * projection,
    joint.y + 24 * Math.cos(lower * rad),
  );
  return { root, joint, end, angle: -s * lower * rad, contact: false };
}
export function reach(root: Point, x: number, y: number, pole: number): Limb {
  const limb = solveLimb(root, point(x, y), 27, 24, pole);
  limb.angle = Math.atan2(limb.joint.x - limb.end.x, limb.end.y - limb.joint.y);
  return limb;
}
export function blendLimb(a: Limb, b: Limb, w: number): Limb {
  const angle = a.angle + Math.atan2(Math.sin(b.angle - a.angle), Math.cos(b.angle - a.angle)) * w;
  return {
    root: tween(a.root, b.root, w),
    joint: tween(a.joint, b.joint, w),
    end: tween(a.end, b.end, w),
    angle,
    contact: w >= 1 ? b.contact : a.contact && b.contact,
  };
}

// Interpolate the two joint headings independently. Linear interpolation of
// wrist positions can collapse a forearm when interrupting an overhead pose.
function blendArm(a: Limb, b: Limb, w: number): Limb {
  const l = blendLimb(a, b, w);
  const segment = (start: Point, a0: Point, a1: Point, b0: Point, b1: Point) => {
    const ax = a1.x - a0.x,
      ay = a1.y - a0.y,
      bx = b1.x - b0.x,
      by = b1.y - b0.y;
    const turn = Math.atan2(ax * by - ay * bx, ax * bx + ay * by);
    const angle = Math.atan2(ay, ax) + turn * w;
    const len = mix(Math.hypot(ax, ay), Math.hypot(bx, by), w);
    return point(start.x + Math.cos(angle) * len, start.y + Math.sin(angle) * len);
  };
  l.joint = segment(l.root, a.root, a.joint, b.root, b.joint);
  l.end = segment(l.joint, a.joint, a.end, b.joint, b.end);
  return l;
}

export class PuppetMotion {
  private clock = 0;
  private phase = 0.26;
  private prev?: Point;
  private last?: Drawing;
  private from?: Drawing;
  private elapsed = 0;
  private view = 0;
  private turnTime = 0;
  private previousTime = 0;
  private stance: (Point | undefined)[] = [];
  private look = 0;
  public reset(dir: Direction8 = 'south', clock = 0) {
    this.last = this.from = this.prev = undefined;
    this.view = directions.indexOf(dir);
    this.turnTime = 0;
    this.clock = clock;
    this.phase = 0.26;
    this.stance = [];
    this.look = 0;
  }
  public update(p: Performance): Drawing {
    const { animation: a, time: t, dt, legacy } = p;
    this.clock += dt;
    const active = walking(a),
      run = a === 'running',
      prowl = a === 'werewolf_prowl';
    const changed = this.last?.animation !== a || t < this.previousTime - 0.0001;
    this.previousTime = t;
    if (changed) {
      this.from = this.last;
      this.elapsed = 0;
      if (!this.from || !walking(this.from.animation)) {
        this.phase = 0.26;
        this.stance = [];
      }
    }
    this.elapsed += dt;
    const target = directions.indexOf(p.direction);
    const diff = ((target - this.view + 12) % 8) - 4;
    if (!this.last) this.view = target;
    else if (diff) {
      this.turnTime += dt;
      if (this.turnTime >= 0.052) {
        this.view = (this.view + Math.sign(diff) + 8) % 8;
        this.turnTime -= 0.052;
      }
    } else this.turnTime = 0.052;
    const direction = directions[this.view],
      mirror = this.view > 4 ? -1 : 1;
    const lookHeading = Math.round((Math.atan2(p.lookX, p.lookY) * 4) / Math.PI);
    const gazeDelta = ((lookHeading - this.view + 12) % 8) - 4;
    const headDirection =
      a === 'listening' && t > 0.12 && Math.abs(p.lookX) + Math.abs(p.lookY) > 0.2
        ? directions[(this.view + Math.sign(gazeDelta) + 8) % 8]
        : direction;
    const side = [0, Math.SQRT1_2, 1, Math.SQRT1_2, 0, Math.SQRT1_2, 1, Math.SQRT1_2][this.view],
      back = direction.startsWith('north');
    const depth = (back ? -1 : 1) * Math.sqrt(1 - side * side);
    const clock = this.clock;
    const breath = Math.sin((clock * tau) / 3.2);
    const [shift, tilt] = keys(clock % 6.4, idleKeys);
    const standing = a === 'standing_up' || a === 'getting_up';
    let seat = Number(
        p.seated || ['seated_idle', 'campfire_sitting', 'waking_up', 'night_sleep', 'sleeping'].includes(a),
      ),
      lean = 0,
      nod = 0,
      extend = 0;
    if (a === 'sitting_down' || standing || (a === 'sleeping' && !p.seated))
      [seat, lean, nod, extend] = keys(a === 'getting_up' ? t * 1.6 : t, standing ? ascend : descend);
    let hipX = shift * (1 - seat * 0.65) - seat * side * 26,
      hipY = seat * 28;
    let spine = (lean + 0.027 * seat) * (0.26 + 0.74 * side) + tilt * 0.55,
      head = tilt + nod;
    this.look = mix(this.look, p.lookX * mirror, 1 - Math.exp(-dt * 7));
    head += this.look * 0.075;
    spine += this.look * 0.03;
    const dx = this.prev ? (p.x - this.prev.x) / p.scale : 0,
      dy = this.prev ? (p.y - this.prev.y) / p.scale : 0;
    this.prev = point(p.x, p.y);
    const stride = run ? 138 : prowl ? 75 : 96,
      stance = run ? 0.36 : 0.56;
    const travel = Math.hypot(dx, dy / 0.46);
    if (active) {
      this.phase += p.preview ? dt * (run ? 2.22 : prowl ? 1.05 : 1.58) : travel < 100 ? travel / stride : 0;
    }
    const phase = this.phase % 1;
    const beat = t / Math.max(0.01, p.duration);
    const cycle = phase * tau;
    const strideWeight = active ? 1 : 0;
    if (active) {
      hipX = -Math.sin(cycle) * 3.1 * (1 - side) - side * (run ? 4 : 1);
      hipY = run
        ? 5 + 5 * Math.cos((phase - 0.135) * tau * 2)
        : 6.5 + 2.6 * Math.cos((phase - 0.085) * tau * 2);
      if (prowl) hipY += 12;
      spine = side * (run ? 0.23 : prowl ? 0.26 : 0.072) - Math.cos(cycle) * 0.022;
      head = spine * 0.44 - Math.sin(cycle * 2) * 0.016;
    }
    const saluteAction = ['raise_one_hand', 'waving', 'voting', 'peace_sign', 'raise_both_hands'].includes(a);
    const saluteTime = a === 'voting' ? Math.min(0.87, t) : a === 'waving' ? (t * 1.6) / 1.8 : t;
    const [up, fore, open] = keys(saluteTime, salute);
    const lift = saluteAction ? smooth((up - 20) / 90) : 0;
    const pointAction = ['point_at_player', 'pointing', 'suspect_point'].includes(a);
    const pointWeight = pointAction
      ? a === 'suspect_point'
        ? smooth(t / 0.5)
        : windowed(t, 0.08, 0.48, 1.04, 1.52)
      : 0;
    hipX += lift * 1.6 - pointWeight * 2;
    spine += -0.064 * lift + 0.073 * pointWeight;
    head += -0.055 * lift - 0.035 * pointWeight;
    const sleep = ['sleeping', 'night_sleep', 'sleeping_floor'].includes(a)
      ? smooth(t / 1.18)
      : a === 'waking_up'
        ? 1 - smooth(t / 0.88)
        : 0;
    const stretch = a === 'waking_up' ? windowed(t, 0.49, 1.26, 1.49, 2.31) : 0;
    spine += 0.116 * sleep - 0.055 * stretch;
    head += 0.265 * sleep - 0.1 * stretch;
    const talk =
      (a === 'talking' || a === 'discussing' || p.speaking) &&
      !active &&
      !sleep &&
      !saluteAction &&
      !pointAction;
    const speech = talk ? (a === 'talking' ? windowed(t, 0, 0.3, 2.06, 2.4) : smooth(t / 0.34)) : 0;
    const phrase = t % 4.7;
    const leftBeat = windowed(phrase, 1.07, 1.52, 1.87, 2.39) + windowed(phrase, 3.02, 3.4, 3.55, 3.99);
    const rightBeat = windowed(phrase, 0.09, 0.51, 0.87, 1.44) + windowed(phrase, 2.38, 2.89, 3.5, 4.36);
    head += speech * (0.045 * Math.sin(t * 7) + 0.029 * rightBeat);
    spine += speech * (rightBeat - leftBeat) * 0.045;
    const role = roleActing(a, beat, side, seat);
    if (role) {
      hipX += role.shift;
      hipY += role.drop;
      spine += role.lean;
      head += role.tilt;
    }
    const custom =
      role ||
      active ||
      saluteAction ||
      pointAction ||
      talk ||
      standing ||
      [
        'idle',
        'breathing',
        'blinking',
        'turning',
        'sitting_down',
        'seated_idle',
        'campfire_sitting',
        'night_sleep',
        'waking_up',
        'sleeping',
        'listening',
        'discussing',
      ].includes(a);
    if (!custom) {
      hipX += legacy.pelvis.x;
      hipY += clamp(legacy.pelvis.y + 73 - 32 * seat, -3, 22);
      spine += legacy.chestAngle;
      head += legacy.headAngle;
    }
    const turn = a === 'turning' ? Math.sin(Math.PI * clamp(t / 0.56, 0, 1)) : Math.sign(diff) * 0.45;
    head += turn * 0.082;
    spine += turn * 0.038;
    const pelvis = point(hipX, -73 + hipY);
    const chest = point(hipX + 48 * Math.sin(spine), pelvis.y - 48 * Math.cos(spine) - breath * 0.82);
    const neck = point(
      chest.x + 18 * Math.sin(spine),
      chest.y - 18 * Math.cos(spine) + sleep * 3 + (1 - side) * lean * 12,
    );
    const hands: [Hand, Hand] = ['rest', 'rest'];
    const arm = (i: number) => {
      const s = i * 2 - 1,
        raising = saluteAction && (i === 1 || a === 'raise_both_hands');
      const root = point(
        chest.x + s * (22 - 17 * side * side) + 5 * spine,
        chest.y - 5 + s * spine * 16 - breath * 0.58 - (raising ? lift * 4 : 0) - stretch * 3,
      );
      let l = armFK(root, s, 20 + breath, 13 + shift, 1 - side * 0.81);
      if (active) {
        const pump = Math.cos((phase + 0.5 * i - 0.026) * tau);
        const f = back ? -1 : 1;
        const upper = run ? -pump * 48 - 12 : -pump * 32 - 4;
        const lower = run ? upper + 78 : upper + 16;
        l = armFK(root, 1, upper, lower, side);
        l.joint.x += s * (1 - side) * 11;
        l.end.x += s * (1 - side) * (16 + f * pump * 4);
        l.angle *= side;
        if (!run && side < 0.9) {
          const forward = smooth((1 - pump) * 0.5);
          // Draw the advancing forearm across the pocket in the front view.
          // The opposite elbow trails outside the side seam.
          const projected = armFK(root, s, 26 - 10 * forward, 9 - 58 * forward);
          projected.joint.y -= 4 * (1 - forward);
          projected.end.y -= 4 + forward * 3;
          l = blendLimb(l, projected, 1 - side);
        }
        if (run && side < 0.9) {
          const w = smooth((pump + 0.8) / 1.6);
          l = blendLimb(l, armFK(root, s, 29, mix(-14, -138, w)), 1 - side);
        }
        if (run) hands[i] = 'grip';
      } else if (seat > 0 || extend > 0) {
        const lapX = pelvis.x + s * (back ? 31 : 20 - 11 * side) + side * (back ? 12 : 29);
        const bent = reach(
          root,
          lapX + s * extend * 5,
          pelvis.y - 7 - extend * 9,
          side > 0.8 ? 1 : s < 0 ? 1 : -1,
        );
        l = blendLimb(l, bent, clamp(seat + extend * 0.76, 0, 1));
      }
      const cue = role?.arms[i];
      if (cue) {
        const dst = reach(root, chest.x + cue.x, chest.y + cue.y, cue.pole);
        // Anatomically prevent upward "chicken-wing" elbows whenever the hand is below/near
        // shoulder height or crosses in front of the chest (flute, shield, potion, bow draw).
        const inward = (dst.end.x - root.x) * s;
        const elbowFlippedUp = dst.joint.y < root.y - 4 && cue.y > -48;
        if ((inward < 14 && cue.y > -48) || elbowFlippedUp) {
          const weight = elbowFlippedUp ? 1 : smooth((14 - inward) / 16);
          const joint = point(root.x + s * 10, root.y + 25);
          for (let k = 0; k < 4; k++) {
            for (const [v, radius] of [
              [dst.end, 24],
              [root, 27],
            ] as const) {
              const dx = joint.x - v.x,
                dy = joint.y - v.y;
              const f = Math.min(1, radius / Math.max(0.001, Math.hypot(dx, dy)));
              joint.x = v.x + dx * f;
              joint.y = v.y + dy * f;
            }
          }
          dst.joint = tween(dst.joint, joint, weight);
          dst.angle = Math.atan2(dst.joint.x - dst.end.x, dst.end.y - dst.joint.y);
        }
        l = blendArm(l, dst, cue.weight);
        if (cue.weight > 0.35) hands[i] = cue.hand;
      } else if (raising) {
        const waving = a === 'waving' ? Math.sin(t * 14) * 12 * lift : 0;
        const raised = armFK(root, s, up, fore + waving - side * lift * 20);
        raised.angle = -s * (fore + waving * 1.7) * rad;
        l = blendArm(l, raised, smooth((up - 16) / 33));
        if (open > 0.33) hands[i] = a === 'peace_sign' ? 'peace' : 'palm';
      } else if (pointAction && i === 1) {
        l = blendLimb(l, armFK(root, 1, 76 - p.lookY * 11, 105 - p.lookY * 14), pointWeight);
        if (pointWeight > 0.3) hands[i] = 'point';
      } else if (speech) {
        const w = (i ? rightBeat : leftBeat) * speech;
        const gest =
          side > 0.45
            ? armFK(root, 1, (i ? 34 : 6) + Math.sin(t * 6) * 6, 118 + Math.sin(t * 8) * 14)
            : armFK(root, s, 18 + Math.sin(t * 6) * 5, 129 + Math.sin(t * 8) * 13);
        l = blendArm(l, gest, w);
        if (w > 0.45) hands[i] = 'palm';
      } else if (stretch) {
        l = blendArm(l, armFK(root, s, 86, 150), stretch);
        if (stretch > 0.5) hands[i] = 'palm';
      } else if (!custom) {
        const old = i ? legacy.rightArm : legacy.leftArm;
        const x = old.end.x - legacy.chest.x;
        const y = old.end.y - legacy.chest.y;
        l = reach(root, chest.x + x, chest.y + y, y < -12 ? s : -s);
      }
      return l;
    };
    const leg = (i: number) => {
      const s = i * 2 - 1;
      const u = (phase + i * 0.5) % 1,
        contact = !active || u < stance;
      const root = point(pelvis.x + s * (14 - side * 10), pelvis.y - 4);
      const base = s * (20 - 16 * side);
      let x = base,
        y = -10,
        roll = 0;
      if (active) {
        const q = clamp((u - stance) / (1 - stance), 0, 1);
        const swing = contact
          ? 0.5 * stance - u
          : stance * (smooth(q) - 0.5) - Math.sin(q * 2 * Math.PI) * 0.045;
        const rise = contact
          ? 0
          : Math.sin(q * Math.PI) * (run ? 16 + 10 * side : 9 + 4 * side) * (1.28 - 0.56 * q);
        x += side * stride * swing;
        y += depth * 0.46 * stride * swing - rise;
        roll = side * (contact ? 0 : Math.sin(q * 2 * Math.PI) * (run ? 0.5 : 0.29));
        if (!p.preview && contact) {
          if (!this.stance[i] || travel > 90) {
            const previous = i ? this.last?.rightLeg : this.last?.leftLeg;
            if (
              this.elapsed <= dt &&
              previous?.contact &&
              this.last?.mirror === mirror &&
              this.last.direction === direction &&
              travel < 12
            ) {
              this.stance[i] = point(
                p.x + (mirror * previous.end.x - dx) * p.scale,
                p.y + (previous.end.y - dy) * p.scale,
              );
            } else this.stance[i] = point(p.x + mirror * x * p.scale, p.y + y * p.scale);
          }
          x = (mirror * (this.stance[i]!.x - p.x)) / p.scale;
          y = (this.stance[i]!.y - p.y) / p.scale;
        } else this.stance[i] = undefined;
      } else this.stance[i] = undefined;
      const end = point(x, y);
      const knee = solveLimb(root, end, 34, 34, -1).joint;
      // A front-facing thigh folds in depth. The projected kneecap remains
      // above the ankle, rather than rotating both knees out to the sides.
      const passing = active ? Math.max(0, -Math.sin(u * tau)) : 0;
      const frontKnee = point(
        mix(root.x, x, 0.56) + s * (seat * 3 - passing * 2),
        mix(root.y, y, 0.52) - seat * 14 - passing * (run ? 8 : 5),
      );
      const joint = tween(frontKnee, knee, side);
      return { root, joint, end, angle: roll, contact };
    };
    const blink = (clock + 1.24) % 3.2;
    const expression: ExpressionKind =
      role?.expression ??
      (a === 'angry'
        ? 'fierce'
        : a === 'crying' || a === 'sad'
          ? 'sad'
          : a === 'shocked'
            ? 'surprised'
            : a === 'laughing' || a === 'celebrating' || a === 'happy' || a === 'waving'
              ? 'joy'
              : a === 'running' || a === 'point_at_player' || a === 'suspect_point'
                ? 'focused'
                : 'neutral');
    const result: Drawing = {
      role,
      expression,
      animation: a,
      direction,
      headDirection,
      side,
      back,
      mirror,
      seat,
      beat,
      hands,
      pelvis,
      chest,
      neck,
      chestAngle: spine,
      pelvisAngle: strideWeight * 0.028 * Math.sin(cycle),
      headAngle: clamp(head, -0.37, 0.37),
      eyeOpen:
        (role?.eyes ?? 1) *
        (1 -
          Math.max(
            sleep,
            windowed(blink, 0.01, 0.06, 0.12, 0.18),
            a === 'blinking' ? windowed(t % 1, 0.2, 0.25, 0.31, 0.4) : 0,
          )),
      mouth:
        role?.mouth ??
        (a === 'laughing' || a === 'celebrating'
          ? 0.55 + Math.abs(Math.sin(t * 14)) * 0.45
          : a === 'shocked'
            ? 0.65
            : speech * Math.max(0, Math.sin(t * 17) * 0.68 + Math.sin(t * 8) * 0.3 + 0.22)),
      leftArm: arm(0),
      rightArm: arm(1),
      leftLeg: leg(0),
      rightLeg: leg(1),
    };
    const old = this.from;
    if (old && this.elapsed < 0.28) {
      const w = smooth(this.elapsed / (active ? 0.16 : 0.28));
      for (const k of ['chest', 'pelvis', 'neck'] as const) result[k] = tween(old[k], result[k], w);
      for (const k of ['seat', 'chestAngle', 'headAngle', 'eyeOpen', 'mouth'] as const)
        result[k] = mix(old[k], result[k], w);
      for (const k of ['leftArm', 'rightArm', 'leftLeg', 'rightLeg'] as const) {
        const goal = result[k];
        result[k] = (k === 'leftArm' || k === 'rightArm' ? blendArm : blendLimb)(old[k], goal, w);
        if (k === 'leftLeg' || k === 'rightLeg') {
          if (active && goal.contact && !p.preview) {
            result[k].end = goal.end;
            result[k].contact = true;
          } else if (!active && walking(old.animation)) {
            const first = old.leftLeg.contact ? 'rightLeg' : 'leftLeg';
            const u = clamp((this.elapsed - (k === first ? 0 : 0.14)) / 0.14, 0, 1);
            const foot = (result[k].end = tween(old[k].end, goal.end, smooth(u)));
            foot.y -= Math.sin(u * Math.PI) * 6;
            result[k].contact = u >= 1 || (u === 0 && old[k].contact);
            result[k].joint = tween(old[k].joint, goal.joint, smooth(u));
          }
        }
      }
      if (w < 0.48) result.hands = old.hands;
    }
    this.last = result;
    return result;
  }
}
