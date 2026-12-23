import type { AnimationName } from '@/multiplayer/PlayerState';
import type { RigPose } from './CharacterAnimator';
import { add, clamp, length, mix, Point, REST, rotate, SkeletonPose, smooth, solveLimb } from './Skeleton';

export interface MotionContext {
  x: number; y: number; scale: number;
  /** Preview walks are explicitly in place; real locomotion uses resolved world displacement. */
  preview?: boolean;
  seated?: boolean;
  lookX?: number;
  lookY?: number;
  turn?: number;
  facingX?: number;
}
interface Controls {
  hipX: number; hipY: number; hipAngle: number; spine: number; head: number;
  shoulderL: number; shoulderR: number;
  handLX: number; handLY: number; handRX: number; handRY: number;
  wristL: number; wristR: number;
  footLX: number; footLY: number; footRX: number; footRY: number;
  footLAngle: number; footRAngle: number;
}
const neutral = (): Controls => ({
  hipX: 0, hipY: 0, hipAngle: 0, spine: 0, head: 0,
  shoulderL: 0, shoulderR: 0,
  handLX: -39, handLY: -77, handRX: 38, handRY: -77,
  wristL: 0, wristR: 0,
  footLX: -22, footLY: -10, footRX: 21, footRY: -10,
  footLAngle: 0, footRAngle: 0,
});
const CHAIR = new Set<AnimationName>(['seated_idle', 'campfire_sitting', 'night_sleep', 'waking_up']);
const FLOOR = new Set<AnimationName>(['sit_cross_legged', 'sit_legs_extended', 'sit_knees_raised', 'kneeling', 'squatting']);
const gestureEnvelope = (t: number, duration: number) => smooth(t / 0.3) * smooth((duration - t) / 0.38);
const armLengths = (side: 'leftArm' | 'rightArm') => [length(REST[side].root, REST[side].joint), length(REST[side].joint, REST[side].end)];
const legLengths = (side: 'leftLeg' | 'rightLeg') => [length(REST[side].root, REST[side].joint), length(REST[side].joint, REST[side].end)];

/**
 * One body solver for every skin. Posture, locomotion, gesture, attention and
 * secondary motion compose before IK; there is no independent floating hand layer.
 */
export class ArticulatedMotion {
  private controls = neutral();
  private phase = 0;
  private previousOrigin?: Point;
  private plants: Array<Point | undefined> = [];
  private wasContact = [false, false];
  private previousAnimation: AnimationName = 'idle';
  private transitionTime = 1;
  private transitionFrom = neutral();
  private attention = 0;
  private eyeOpen = 1;
  private settlingFeet = false;
  public pose: SkeletonPose;
  public phaseDistance = 0;
  constructor() { this.pose = this.solve(this.controls, [true, true]); }
  public beginTransition(): void { this.transitionFrom = { ...this.controls }; this.transitionTime = 0; }

  public reset(): void {
    this.controls = neutral(); this.transitionFrom = neutral();
    this.previousOrigin = undefined; this.plants = []; this.wasContact = [false, false];
    this.phase = 0; this.phaseDistance = 0; this.transitionTime = 1;
    this.previousAnimation = 'idle'; this.pose = this.solve(this.controls, [true, true]);
    this.eyeOpen = 1; this.attention = 0;
  }

  public update(anim: AnimationName, t: number, clock: number, dt: number, ratio: number, legacy: Readonly<RigPose>, context?: MotionContext, speaking = false): SkeletonPose {
    if (anim !== this.previousAnimation) {
      const wasLocomotion = ['walking', 'running', 'werewolf_prowl'].includes(this.previousAnimation);
      const isLocomotion = ['walking', 'running', 'werewolf_prowl'].includes(anim);
      this.settlingFeet = wasLocomotion && ['idle', 'breathing', 'talking'].includes(anim);
      if (isLocomotion && !wasLocomotion) {
        this.phase = anim === 'running' ? 0.22 : 0.32;
        this.plants = []; this.wasContact = [false, false];
      }
      this.previousAnimation = anim;
      this.transitionFrom = { ...this.controls };
      this.transitionTime = 0;
    }
    this.transitionTime += dt;
    const c = neutral();
    const breath = Math.sin(clock * 1.85);
    const sway = Math.sin(clock * 0.67);
    c.hipX = sway * 1.3;
    c.hipY = Math.sin(clock * 1.85 - 0.6) * 0.22;
    c.hipAngle = sway * 0.014;
    c.spine = -sway * 0.014 + breath * 0.006;
    c.head = Math.sin(clock * 0.52 - 0.5) * 0.022;
    c.shoulderL = -breath * 0.65; c.shoulderR = -breath * 0.65;
    c.handLX += sway * 0.6; c.handRX += sway * 0.6;
    let seat = context?.seated || CHAIR.has(anim) ? 1 : 0;
    if (anim === 'sitting_down') seat = smooth((t - 0.12) / 0.64);
    if (anim === 'standing_up' || anim === 'getting_up') seat = 1 - smooth((t - 0.16) / 0.67);
    if (FLOOR.has(anim)) seat = 1.45;
    if (seat > 0) {
      c.hipY = 32 * seat;
      c.handLX = -30; c.handRX = 30;
      c.handLY = -54 + (seat - 1) * 12; c.handRY = c.handLY;
      c.footLX = -28; c.footRX = 28;
      c.spine = 0.02 + breath * 0.008;
    }
    if (anim === 'sitting_down' || anim === 'standing_up' || anim === 'getting_up') {
      const duration = anim === 'sitting_down' ? 0.92 : 1.04;
      const anticipate = Math.sin(clamp(t / duration, 0, 1) * Math.PI);
      c.spine += anticipate * 0.12;
      c.hipX -= anticipate * 3;
      c.handLX -= anticipate * 4; c.handRX += anticipate * 4;
      c.handLY -= anticipate * 12; c.handRY -= anticipate * 12;
      c.head -= anticipate * 0.07;
    }

    const locomotion = anim === 'walking' || anim === 'running' || anim === 'werewolf_prowl';
    let contacts = [true, true];
    let dx = 0, dy = 0, distance = 0;
    if (context) {
      if (this.previousOrigin) {
        dx = (context.x - this.previousOrigin.x) / context.scale;
        dy = (context.y - this.previousOrigin.y) / context.scale;
        distance = Math.hypot(dx, dy);
        if (distance > 100) { this.plants = []; distance = 0; dx = dy = 0; }
      }
      this.previousOrigin = { x: context.x, y: context.y };
    }
    const run = anim === 'running';
    const directionFactor = distance > 0.001 ? 0.4 + 0.6 * Math.abs(dx / distance) : 1;
    const stride = (run ? 104 : anim === 'werewolf_prowl' ? 58 : 76) * directionFactor;
    if (locomotion) {
      const preview = !context || context.preview;
      const travel = preview ? dt * (run ? 290 : 170) * Math.max(0, ratio) : distance;
      this.phaseDistance += travel;
      this.phase += travel / stride;
      const cycle = this.phase * Math.PI * 2;
      const swing = Math.sin(cycle);
      c.hipX = Math.sin(cycle) * (run ? 2.3 : 1.6);
      c.hipY = (run ? 12 : 10) + Math.cos(cycle * 2) * (run ? 3.5 : 1.9);
      c.hipAngle = swing * (run ? 0.035 : 0.023);
      const heading = distance > 0.001 ? dx / distance : context?.facingX ?? 1;
      c.spine = (run ? 0.075 : 0.022) * heading - swing * 0.025;
      c.head = -c.spine * 0.5;
      c.handLX = -38 + swing * (run ? 12 : 7);
      c.handRX = 38 - swing * (run ? 12 : 7);
      c.handLY = -79 - Math.max(0, swing) * (run ? 26 : 9);
      c.handRY = -79 - Math.max(0, -swing) * (run ? 26 : 9);
      const stance = run ? 0.44 : 0.64;
      for (let side = 0; side < 2; side++) {
        const u = (this.phase + side * 0.5) % 1;
        const contact = u < stance;
        contacts[side] = contact;
        const swingU = clamp((u - stance) / (1 - stance), 0, 1);
        const forward = contact ? mix(1, -1, u / stance) : -Math.cos(swingU * Math.PI);
        const lift = contact ? 0 : Math.sin(swingU * Math.PI) * (run ? 22 : 12);
        const baseX = side ? 21 : -22;
        let x = baseX + forward * (run ? 20 : 14);
        let y = -10 - lift;
        if (context && !preview) {
          const vx = distance > 0.001 ? dx / distance : 0;
          const vy = distance > 0.001 ? dy / distance : 0;
          if (contact && (!this.wasContact[side] || !this.plants[side])) {
            const previousFoot = side ? this.pose.rightLeg.end : this.pose.leftLeg.end;
            this.plants[side] = this.transitionTime < 0.18
              ? { x: context.x + (previousFoot.x - dx) * context.scale, y: context.y + (previousFoot.y + 10 - dy) * context.scale }
              : { x: context.x + (baseX + vx * stride * stance * 0.5) * context.scale, y: context.y + vy * stride * stance * 0.5 * context.scale };
          }
          if (contact && this.plants[side]) {
            x = (this.plants[side]!.x - context.x) / context.scale;
            y = -10 + (this.plants[side]!.y - context.y) / context.scale;
          } else {
            x = baseX + vx * forward * stride * stance * 0.5;
            y = -10 + vy * forward * stride * stance * 0.5 - lift;
          }
        }
        if (side === 0) { c.footLX = x; c.footLY = y; c.footLAngle = contact ? 0 : -Math.sin(swingU * Math.PI) * 0.18; }
        else { c.footRX = x; c.footRY = y; c.footRAngle = contact ? 0 : -Math.sin(swingU * Math.PI) * 0.18; }
      }
      if (anim === 'werewolf_prowl') { c.hipY += 17; c.spine += 0.11; c.handLY = -91; c.handRY = -91; c.head -= 0.1; }
    } else { this.plants = []; }

    const dur = 0.001 * (legacyDuration(anim));
    const env = gestureEnvelope(t, dur);
    const talk = speaking || anim === 'talking' || anim === 'discussing';
    if (talk) {
      const beat = Math.sin(t * 5.2) * 0.5 + 0.5;
      const alternate = Math.sin(t * 1.5);
      c.spine += Math.sin(t * 3.1) * 0.024;
      c.head += Math.sin(t * 4.3 - 0.4) * 0.035;
      c.shoulderR -= beat * 2;
      c.handRX = 38 + beat * 8; c.handRY = -98 - beat * 8 + c.hipY * 0.3;
      c.handLX = -36 - Math.max(0, alternate) * 6;
      c.handLY = -82 - Math.max(0, alternate) * 14 + c.hipY * 0.4;
      c.wristR = -0.3 - beat * 0.25;
    }
    switch (anim) {
      case 'raise_one_hand': case 'voting': case 'waving': case 'peace_sign': {
        const hold = anim === 'voting' ? smooth(t / 0.55) : env;
        c.handRX = mix(c.handRX, 35, hold);
        c.handRY = mix(c.handRY, -169 + seat * 28, hold);
        c.shoulderR -= 4 * hold; c.spine -= 0.035 * hold;
        c.head -= 0.04 * hold; c.hipX += 2 * hold;
        c.wristR = anim === 'waving' ? Math.sin(t * 14) * 0.35 * hold : 0;
        if (anim === 'waving') c.handRX += Math.sin(t * 14) * 4 * hold;
        break;
      }
      case 'pointing': case 'point_at_player': case 'suspect_point': {
        const hold = anim === 'suspect_point' ? smooth(t / 0.5) : env;
        const side = (context?.lookX ?? 1) < 0 ? -1 : 1;
        c.spine += side * 0.055 * hold; c.head -= side * 0.04 * hold;
        c.hipX -= side * 2.5 * hold;
        if (side > 0) { c.handRX = mix(c.handRX, 69, hold); c.handRY = mix(c.handRY, -121 + seat * 32 + (context?.lookY ?? 0) * 12, hold); c.shoulderR -= 2 * hold; }
        else { c.handLX = mix(c.handLX, -69, hold); c.handLY = mix(c.handLY, -121 + seat * 32 + (context?.lookY ?? 0) * 12, hold); c.shoulderL -= 2 * hold; }
        break;
      }
      case 'night_sleep': case 'sleeping': case 'sleeping_floor': {
        const e = smooth(t / 1.15);
        c.hipY += 3 * e; c.spine += 0.08 * e;
        c.head += 0.2 * e; c.shoulderL += e * 4; c.shoulderR += e * 4;
        c.handLX = mix(c.handLX, -26, e); c.handRX = mix(c.handRX, 27, e);
        c.handLY = mix(c.handLY, -53, e); c.handRY = mix(c.handRY, -53, e);
        break;
      }
      case 'waking_up': {
        const slump = 1 - smooth(t / 0.8);
        const stretch = Math.sin(clamp((t - 0.5) / 1.65, 0, 1) * Math.PI);
        c.head += 0.2 * slump - stretch * 0.06; c.spine += 0.08 * slump - stretch * 0.04;
        c.handLX = mix(c.handLX, -37, stretch); c.handRX = mix(c.handRX, 37, stretch);
        c.handLY = mix(c.handLY, -126, stretch); c.handRY = mix(c.handRY, -126, stretch);
        c.shoulderL -= stretch * 3; c.shoulderR -= stretch * 3;
        break;
      }
      case 'werewolf_howl': case 'werewolf_attack': {
        const e = env, howl = anim === 'werewolf_howl';
        c.hipY += (howl ? 5 : 17) * e; c.spine += (howl ? -0.09 : 0.13) * e;
        c.head += (howl ? -0.13 : 0.08) * e;
        c.handLX = mix(c.handLX, howl ? -48 : -50, e); c.handRX = mix(c.handRX, howl ? 48 : 62, e);
        c.handLY = mix(c.handLY, howl ? -114 : -104, e); c.handRY = mix(c.handRY, howl ? -114 : -112, e);
        c.shoulderL -= 3 * e; c.shoulderR -= 3 * e;
        if (!howl) {
          const lunge = Math.sin(clamp((t - 0.3) / 0.8, 0, 1) * Math.PI);
          c.hipX += lunge * 9; c.spine += lunge * 0.055;
        }
        break;
      }

      // =====================================================================
      // WEREWOLF ROLE ABILITY ARTICULATED BODY CHOREOGRAPHY (ALL 14 ROLES)
      // =====================================================================
      case 'role_villager_vote': {
        const side = (context?.lookX ?? 1) < 0 ? -1 : 1;
        const raise = smooth(t / 0.35) * smooth((2.0 - t) / 0.35);
        const point = smooth((t - 0.55) / 0.3) * smooth((1.8 - t) / 0.35);
        c.spine += side * 0.05 * point - 0.03 * raise;
        c.head += Math.sin(t * 6) * 0.04 * raise - side * 0.03 * point;
        if (side > 0) {
          c.handRX = mix(c.handRX, mix(36, 70, point), raise);
          c.handRY = mix(c.handRY, mix(-164, -124, point) + seat * 26, raise);
          c.shoulderR -= 4 * raise;
        } else {
          c.handLX = mix(c.handLX, mix(-36, -70, point), raise);
          c.handLY = mix(c.handLY, mix(-164, -124, point) + seat * 26, raise);
          c.shoulderL -= 4 * raise;
        }
        break;
      }

      case 'role_seer_cast': {
        const lift = smooth(t / 0.45) * smooth((2.5 - t) / 0.45);
        const circle = t >= 0.4 && t <= 1.9 ? t * 5.2 : 0;
        const pulseLean = smooth((t - 1.15) / 0.25) * smooth((1.85 - t) / 0.35);
        c.spine += -0.04 * lift + 0.09 * pulseLean;
        c.head += -0.05 * lift + 0.04 * pulseLean;
        c.hipY += 3 * pulseLean;
        c.handLX = mix(c.handLX, -26 + Math.cos(circle) * 7, lift);
        c.handLY = mix(c.handLY, -126 + Math.sin(circle) * 6 + seat * 24, lift);
        c.handRX = mix(c.handRX, 26 - Math.cos(circle) * 7, lift);
        c.handRY = mix(c.handRY, -126 - Math.sin(circle) * 6 + seat * 24, lift);
        c.shoulderL -= 3 * lift; c.shoulderR -= 3 * lift;
        break;
      }

      case 'role_guard_shield': {
        const brace = smooth(t / 0.38) * smooth((2.3 - t) / 0.42);
        const plant = smooth((t - 0.5) / 0.28) * smooth((1.95 - t) / 0.35);
        const side = (context?.lookX ?? 1) < 0 ? -1 : 1;
        c.hipY += 10 * plant;
        c.spine += side * 0.06 * plant;
        c.head -= side * 0.04 * plant;
        c.handLX = mix(c.handLX, -40 + side * 14, brace);
        c.handLY = mix(c.handLY, -118 + seat * 24, brace);
        c.handRX = mix(c.handRX, 44 + side * 12, brace);
        c.handRY = mix(c.handRY, -128 + seat * 24, brace);
        c.shoulderL -= 3 * brace; c.shoulderR -= 4 * brace;
        break;
      }

      case 'role_witch_heal':
      case 'role_witch_poison': {
        const poison = anim === 'role_witch_poison';
        const windup = smooth((t - 0.25) / 0.45) * (1 - smooth((t - 0.78) / 0.18));
        const release = smooth((t - 0.78) / 0.2) * smooth((2.2 - t) / 0.45);
        const side = (context?.lookX ?? 1) < 0 ? -1 : 1;
        const holdEnv = smooth(t / 0.28) * smooth((2.4 - t) / 0.4);
        c.spine += (-side * 0.12 * windup) + (side * 0.13 * release);
        c.hipX += (-side * 3.5 * windup) + (side * 4 * release);
        c.hipY += (poison ? 7 : 4) * release;
        c.head += side * 0.05 * release;
        if (side > 0) {
          c.handRX = mix(c.handRX, 14 * windup + 68 * release + 34 * Math.max(0, 1 - windup - release), holdEnv);
          c.handRY = mix(c.handRY, -158 * windup + (poison ? -114 : -144) * release + -108 * Math.max(0, 1 - windup - release) + seat * 24, holdEnv);
          c.handLX = mix(c.handLX, -46, release);
          c.handLY = mix(c.handLY, -92 + seat * 20, release);
        } else {
          c.handLX = mix(c.handLX, -14 * windup - 68 * release - 34 * Math.max(0, 1 - windup - release), holdEnv);
          c.handLY = mix(c.handLY, -158 * windup + (poison ? -114 : -144) * release + -108 * Math.max(0, 1 - windup - release) + seat * 24, holdEnv);
          c.handRX = mix(c.handRX, 46, release);
          c.handRY = mix(c.handRY, -92 + seat * 20, release);
        }
        break;
      }

      case 'role_hunter_aim':
      case 'role_cupid_bow': {
        const isCupid = anim === 'role_cupid_bow';
        const durBow = isCupid ? 2.6 : 2.4;
        const hold = smooth(t / 0.35) * smooth((durBow - t) / 0.42);
        const draw = isCupid
          ? Math.max(
              smooth((t - 0.35) / 0.32) * (1 - smooth((t - 0.85) / 0.14)),
              smooth((t - 1.15) / 0.3) * (1 - smooth((t - 1.65) / 0.14))
            )
          : smooth((t - 0.35) / 0.5) * (1 - smooth((t - 1.18) / 0.16));
        const recoil = smooth((t - (isCupid ? 0.88 : 1.2)) / 0.14) * smooth((durBow - 0.35 - t) / 0.35);
        const side = (context?.lookX ?? 1) < 0 ? -1 : 1;
        c.spine += side * (0.08 * hold - 0.04 * draw + 0.03 * recoil);
        c.head += side * 0.05 * hold;
        c.hipY += 5 * hold;
        if (side > 0) {
          c.handRX = mix(c.handRX, 66, hold);
          c.handRY = mix(c.handRY, -126 + seat * 24 + (context?.lookY ?? 0) * 14, hold);
          c.handLX = mix(c.handLX, mix(10, -24, draw) - recoil * 6, hold);
          c.handLY = mix(c.handLY, -124 + seat * 24, hold);
        } else {
          c.handLX = mix(c.handLX, -66, hold);
          c.handLY = mix(c.handLY, -126 + seat * 24 + (context?.lookY ?? 0) * 14, hold);
          c.handRX = mix(c.handRX, mix(-10, 24, draw) + recoil * 6, hold);
          c.handRY = mix(c.handRY, -124 + seat * 24, hold);
        }
        break;
      }

      case 'role_little_girl_peek': {
        const peek = smooth((t - 0.3) / 0.4) * smooth((2.5 - t) / 0.45);
        const scan = Math.sin(clamp((t - 0.7) / 1.35, 0, 1) * Math.PI * 2);
        c.spine += 0.08 * peek;
        c.hipY += 5 * peek;
        c.head += scan * 0.19 * peek;
        c.handLX = mix(c.handLX, -24, peek);
        c.handLY = mix(c.handLY, -108 + seat * 22, peek);
        c.handRX = mix(c.handRX, 24, peek);
        c.handRY = mix(c.handRY, -108 + seat * 22, peek);
        break;
      }

      case 'role_elder_staff': {
        const lift = smooth(t / 0.5) * (1 - smooth((t - 0.68) / 0.18));
        const slam = smooth((t - 0.68) / 0.18) * smooth((2.4 - t) / 0.42);
        const active = clamp(lift + slam, 0, 1);
        c.hipY += -2 * lift + 9 * slam;
        c.spine += -0.07 * lift + 0.09 * slam;
        c.head += -0.08 * lift + 0.04 * slam;
        c.handRX = mix(c.handRX, 34, active);
        c.handRY = mix(c.handRY, -162 * lift + -92 * slam + seat * 22, active);
        c.handLX = mix(c.handLX, -20, active);
        c.handLY = mix(c.handLY, -148 * lift + -88 * slam + seat * 22, active);
        break;
      }

      case 'role_werewolf_transform':
      case 'role_white_wolf_transform': {
        const isWhite = anim === 'role_white_wolf_transform';
        const crouch = smooth(t / 0.45) * (1 - smooth((t - 0.75) / 0.25));
        const slash = smooth((t - 0.75) / 0.22) * (1 - smooth((t - 1.45) / 0.25));
        const howl = smooth((t - 1.45) / 0.28) * smooth((2.75 - t) / 0.4);
        const active = clamp(crouch + slash + howl, 0, 1);
        const side = (context?.lookX ?? 1) < 0 ? -1 : 1;
        c.hipY += 16 * crouch + 12 * slash + (isWhite ? 2 : 5) * howl;
        c.hipX += side * 5 * slash;
        c.spine += 0.14 * crouch + side * 0.14 * slash - (isWhite ? 0.06 : 0.12) * howl;
        c.head += 0.1 * crouch + 0.05 * slash - (isWhite ? 0.08 : 0.16) * howl;
        c.handLX = mix(c.handLX, -54 * crouch - (side < 0 ? 68 : 42) * slash - 52 * howl, active);
        c.handLY = mix(c.handLY, -96 * crouch - 118 * slash - (isWhite ? 124 : 138) * howl + seat * 22, active);
        c.handRX = mix(c.handRX, 54 * crouch + (side > 0 ? 68 : 42) * slash + 52 * howl, active);
        c.handRY = mix(c.handRY, -96 * crouch - 118 * slash - (isWhite ? 124 : 138) * howl + seat * 22, active);
        c.shoulderL -= 4 * (slash + howl); c.shoulderR -= 4 * (slash + howl);
        break;
      }

      case 'role_chief_vote': {
        const hold = smooth(t / 0.38) * smooth((2.2 - t) / 0.4);
        const tap = Math.sin(clamp((t - 0.65) / 0.45, 0, 1) * Math.PI);
        c.spine -= 0.05 * hold;
        c.head -= 0.04 * hold;
        c.handRX = mix(c.handRX, 44, hold);
        c.handRY = mix(c.handRY, -152 + tap * 22 + seat * 24, hold);
        c.handLX = mix(c.handLX, -26, hold);
        c.handLY = mix(c.handLY, -102 + seat * 20, hold);
        c.shoulderR -= 4 * hold;
        break;
      }

      case 'role_lovers_bond': {
        const hold = smooth(t / 0.4) * smooth((2.2 - t) / 0.45);
        const sway = Math.sin(t * 3.8) * hold;
        c.spine += sway * 0.05;
        c.head += sway * 0.06;
        c.handLX = mix(c.handLX, -14, hold);
        c.handLY = mix(c.handLY, -112 + seat * 22, hold);
        c.handRX = mix(c.handRX, 14, hold);
        c.handRY = mix(c.handRY, -112 + seat * 22, hold);
        break;
      }

      case 'role_tanner_surprised': {
        const pop = smooth(t / 0.18) * smooth((1.7 - t) / 0.4);
        c.spine -= 0.11 * pop;
        c.hipX -= 4 * pop;
        c.hipY -= 2 * pop;
        c.head -= 0.09 * pop;
        c.handLX = mix(c.handLX, -46, pop);
        c.handLY = mix(c.handLY, -146 + seat * 22, pop);
        c.handRX = mix(c.handRX, 46, pop);
        c.handRY = mix(c.handRY, -146 + seat * 22, pop);
        break;
      }

      case 'role_tanner_celebrate': {
        const dance = smooth(t / 0.25) * smooth((3.2 - t) / 0.45);
        const beat = Math.sin(t * 10.5);
        const hop = Math.abs(beat);
        c.hipX += beat * 5 * dance;
        c.hipY += (4 - hop * 8) * dance;
        c.hipAngle += beat * 0.07 * dance;
        c.spine += -beat * 0.09 * dance;
        c.head += beat * 0.12 * dance;
        c.handLX = mix(c.handLX, -48 + beat * 12, dance);
        c.handLY = mix(c.handLY, -138 - beat * 24 + seat * 24, dance);
        c.handRX = mix(c.handRX, 48 + beat * 12, dance);
        c.handRY = mix(c.handRY, -138 + beat * 24 + seat * 24, dance);
        if (!seat && hop > 0.35) {
          c.footLY -= Math.max(0, beat) * 12 * dance;
          c.footRY -= Math.max(0, -beat) * 12 * dance;
        }
        break;
      }

      case 'role_pied_piper_flute': {
        const play = smooth(t / 0.4) * smooth((2.8 - t) / 0.45);
        const melody = Math.sin(t * 4.4);
        const finger = Math.sin(t * 16);
        c.spine += melody * 0.06 * play;
        c.head += 0.07 * play + melody * 0.05 * play;
        c.shoulderL -= (2 + melody * 1.5) * play;
        c.shoulderR -= (2 - melody * 1.5) * play;
        c.handLX = mix(c.handLX, 8 + finger * 2, play);
        c.handLY = mix(c.handLY, -138 + finger * 2.5 + seat * 26, play);
        c.handRX = mix(c.handRX, 38 - finger * 2, play);
        c.handRY = mix(c.handRY, -136 - finger * 2.5 + seat * 26, play);
        break;
      }

      case 'role_target_healed': {
        const e = smooth(t / 0.35) * smooth((1.6 - t) / 0.45);
        c.spine -= 0.06 * e;
        c.head -= 0.08 * e;
        c.handLX = mix(c.handLX, -46, e);
        c.handLY = mix(c.handLY, -124 + seat * 22, e);
        c.handRX = mix(c.handRX, 46, e);
        c.handRY = mix(c.handRY, -124 + seat * 22, e);
        break;
      }

      case 'role_target_hit':
      case 'role_target_blocked': {
        const hit = Math.sin(clamp(t / 0.65, 0, 1) * Math.PI);
        const blocked = anim === 'role_target_blocked';
        c.hipX -= (blocked ? 2 : 5) * hit;
        c.hipY += (blocked ? 6 : 10) * hit;
        c.spine -= (blocked ? 0.05 : 0.12) * hit;
        c.head -= (blocked ? 0.04 : 0.1) * hit;
        c.handLX = mix(c.handLX, blocked ? -32 : -52, hit);
        c.handLY = mix(c.handLY, -118 + seat * 22, hit);
        c.handRX = mix(c.handRX, blocked ? 32 : 52, hit);
        c.handRY = mix(c.handRY, -118 + seat * 22, hit);
        break;
      }

      case 'role_target_eliminated': {
        const drop = smooth(t / 0.55);
        c.hipY += 20 * drop;
        c.spine += 0.16 * drop;
        c.head += 0.24 * drop;
        c.shoulderL += 5 * drop; c.shoulderR += 5 * drop;
        c.handLX = mix(c.handLX, -32, drop);
        c.handLY = mix(c.handLY, -56 + seat * 12, drop);
        c.handRX = mix(c.handRX, 32, drop);
        c.handRY = mix(c.handRY, -56 + seat * 12, drop);
        break;
      }
      case 'turning': {
        const turn = context?.turn ?? 1;
        const e = Math.sin(clamp(t / 0.56, 0, 1) * Math.PI);
        c.head += turn * 0.11 * e; c.spine += turn * 0.065 * e;
        c.hipAngle -= turn * 0.035 * e;
        if (turn > 0) { c.footRY -= 5 * e; c.footRX += 4 * e; }
        else { c.footLY -= 5 * e; c.footLX -= 4 * e; }
        break;
      }
      case 'jumping': case 'small_jump': case 'happy_jump': case 'landing': {
        const landing = anim === 'landing';
        const e = landing ? Math.sin(clamp(t / 0.32, 0, 1) * Math.PI) : smooth(t / 0.14);
        c.hipY += e * (landing ? 13 : 5);
        c.spine += e * 0.06; c.head -= e * 0.035;
        c.handLX -= e * 7; c.handRX += e * 7;
        c.handLY -= e * (landing ? 5 : 20); c.handRY -= e * (landing ? 5 : 20);
        if (!landing) { c.footLY -= 7 * e; c.footRY -= 10 * e; contacts = [false, false]; }
        break;
      }
      default: {
        // Retain the broad existing action library as authored targets, now attached
        // to actual arm chains. Convert its former world-sized hands into rig units.
        if (!locomotion && !CHAIR.has(anim) && !['idle', 'breathing', 'blinking', 'sitting_down', 'standing_up', 'getting_up', 'talking'].includes(anim) && !FLOOR.has(anim)) {
          c.spine += clamp(legacy.torsoRot, -0.14, 0.14) * 0.7;
          c.head += legacy.headRot;
          c.hipX += clamp(legacy.rootX, -5, 5);
          c.hipY += clamp(legacy.rootY, -4, 13);
          c.hipAngle += clamp(legacy.rootRot, -0.07, 0.07);
          if (legacy.leftHand.active) { c.handLX = legacy.leftHand.x * 1.35; c.handLY = -77 + (legacy.leftHand.y + 44) * 1.4 + c.hipY * 0.6; c.wristL = legacy.leftHand.rot * 0.5; }
          else { c.handLX -= Math.sin(legacy.armLRot) * 20; c.handLY += legacy.armLY; }
          if (legacy.rightHand.active) { c.handRX = legacy.rightHand.x * 1.35; c.handRY = -77 + (legacy.rightHand.y + 44) * 1.4 + c.hipY * 0.6; c.wristR = legacy.rightHand.rot * 0.5; }
          else { c.handRX -= Math.sin(legacy.armRRot) * 20; c.handRY += legacy.armRY; }
          // Emotional posture has delayed head response, shoulder changes, hip support.
          if (['sad', 'crying', 'disappointed', 'tired', 'lose_reaction'].includes(anim)) {
            c.hipY += 3 * env; c.shoulderL += 3 * env; c.shoulderR += 3 * env; c.head += 0.09 * env;
          }
          if (['happy', 'laughing', 'laugh_stomach', 'celebrating', 'excited'].includes(anim)) {
            c.hipY += Math.sin(t * 7) * 2 * env; c.shoulderL -= env * 2; c.shoulderR -= env * 2;
          }
          if (anim === 'angry') { c.hipY += 5 * env; c.spine += 0.07 * env; c.shoulderL -= 2 * env; c.shoulderR -= 2 * env; }
        }
      }
    }
    // Attention leads with the head; a smaller chest response preserves balance.
    this.attention = mix(this.attention, clamp(context?.lookX ?? 0, -1, 1), 1 - Math.exp(-5 * dt));
    const attention = this.attention;
    c.head += attention * 0.09; c.spine += attention * 0.025;
    if (anim !== 'turning') {
      c.head += (context?.turn ?? 0) * 0.065;
      c.spine += (context?.turn ?? 0) * 0.025;
    }
    const fade = smooth(this.transitionTime / (locomotion ? 0.18 : 0.28));
    for (const key of Object.keys(c) as Array<keyof Controls>) c[key] = mix(this.transitionFrom[key], c[key], fade);
    // Stopping uses two small recovery steps; it never drags both shoes along
    // the floor to regain the rest pose.
    if (this.settlingFeet && this.transitionTime < 0.52) {
      for (let side = 0; side < 2; side++) {
        const u = clamp((this.transitionTime - side * 0.26) / 0.26, 0, 1);
        const lift = Math.sin(u * Math.PI) * 5;
        contacts[side] = u === 0 || u === 1;
        if (side) {
          c.footRX = mix(this.transitionFrom.footRX, 21, smooth(u));
          c.footRY = mix(this.transitionFrom.footRY, -10, smooth(u)) - lift;
        } else {
          c.footLX = mix(this.transitionFrom.footLX, -22, smooth(u));
          c.footLY = mix(this.transitionFrom.footLY, -10, smooth(u)) - lift;
        }
      }
    }
    // Planted feet are constraints, applied after the state crossfade.
    if (locomotion && context && !context.preview) {
      for (let side = 0; side < 2; side++) {
        if (contacts[side] && this.plants[side]) {
          const x = (this.plants[side]!.x - context.x) / context.scale;
          const y = -10 + (this.plants[side]!.y - context.y) / context.scale;
          if (side) { c.footRX = x; c.footRY = y; } else { c.footLX = x; c.footLY = y; }
        }
      }
    }
    this.controls = c;
    // Solve support height before the knees. Foot constraints must remain reachable
    // even when moving vertically in the game's projected ground plane.
    for (const side of [0, 1]) {
      if (!contacts[side]) continue;
      const footX = side ? c.footRX : c.footLX;
      const footY = side ? c.footRY : c.footLY;
      const hipX = c.hipX + (side ? 14 : -14);
      const reach = 62.8;
      const verticalReach = Math.sqrt(Math.max(1, reach * reach - (footX - hipX) ** 2));
      c.hipY = Math.max(c.hipY, footY + 73 - verticalReach);
    }
    this.wasContact = contacts;
    this.pose = this.solve(c, contacts);
    const sleep = ['night_sleep', 'sleeping', 'sleeping_floor', 'role_target_eliminated'].includes(anim);
    const peekEye = anim === 'role_little_girl_peek'
      ? 0.08 + 0.72 * smooth((t - 0.25) / 0.45) * smooth((2.45 - t) / 0.35)
      : null;
    const eyeTarget =
      peekEye !== null
        ? peekEye
        : sleep
          ? 1 - smooth((t - 0.35) / 0.6)
          : anim === 'waking_up'
            ? smooth((t - 0.2) / 0.65)
            : legacy.expression === 'blink'
              ? 0.05
              : 1;
    this.eyeOpen = mix(this.eyeOpen, eyeTarget, 1 - Math.exp(-24 * dt));
    this.pose.eyeOpen = this.eyeOpen;
    return this.pose;
  }

  private solve(c: Controls, contacts: boolean[]): SkeletonPose {
    const pelvis = { x: c.hipX, y: REST.pelvis.y + c.hipY };
    const chest = add(pelvis, rotate({ x: 0, y: -48 }, c.spine));
    const neck = add(chest, rotate({ x: 0, y: -18 }, c.spine * 0.65));
    const shoulder = (side: number, lift: number) => add(chest, rotate({ x: side * 23, y: -5 + lift }, c.spine));
    const hip = (side: number) => add(pelvis, rotate({ x: side * 14, y: 0 }, c.hipAngle));
    const [al, af] = armLengths('leftArm'), [ar, arf] = armLengths('rightArm');
    const [ll, lc] = legLengths('leftLeg'), [rl, rc] = legLengths('rightLeg');
    // A consistent elbow pole keeps raised forearms outside the face and avoids
    // changing IK branches halfway through a reach.
    const leftArm = solveLimb(shoulder(-1, c.shoulderL), { x: c.handLX, y: c.handLY }, al, af, -1, c.wristL);
    const rightArm = solveLimb(shoulder(1, c.shoulderR), { x: c.handRX, y: c.handRY }, ar, arf, 1, c.wristR);
    for (const [key, limb] of [['leftArm', leftArm], ['rightArm', rightArm]] as const) {
      const rest = REST[key];
      limb.angle += Math.atan2(limb.end.y - limb.joint.y, limb.end.x - limb.joint.x) - Math.atan2(rest.end.y - rest.joint.y, rest.end.x - rest.joint.x);
    }
    return {
      pelvis, chest, neck, headAngle: clamp(c.head + c.spine * 0.35, -0.32, 0.32), chestAngle: c.spine, pelvisAngle: c.hipAngle,
      eyeOpen: this.eyeOpen, leftArm, rightArm,
      leftLeg: solveLimb(hip(-1), { x: c.footLX, y: c.footLY }, ll, lc, 1, c.footLAngle, contacts[0]),
      rightLeg: solveLimb(hip(1), { x: c.footRX, y: c.footRY }, rl, rc, -1, c.footRAngle, contacts[1]),
    };
  }
}

function legacyDuration(anim: AnimationName): number {
  if (anim === 'waving') return 1800;
  if (anim === 'werewolf_howl') return 2800;
  if (anim === 'werewolf_attack') return 1600;
  if (['pointing', 'point_at_player', 'raise_one_hand'].includes(anim)) return 1600;
  return 2400;
}
