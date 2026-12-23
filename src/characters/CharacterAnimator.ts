import { AnimationName } from '@/multiplayer/PlayerState';
import { ANIMATION_EVENT_TIMELINES, FiredAnimationEvent } from './AnimationEvents';
import { ArticulatedMotion, MotionContext } from './ArticulatedMotion';
import type { SkeletonPose } from './Skeleton';

export type HandPoseKey =
  | 'hand_relaxed'
  | 'hand_open'
  | 'hand_fist'
  | 'hand_point'
  | 'hand_thumbs_up'
  | 'hand_thumbs_down'
  | 'hand_peace'
  | 'hand_finger_heart'
  | 'hand_grip'
  | 'hand_clap'
  | 'hand_wave'
  | 'hand_face_cover'
  | 'hand_hold';

export interface HandTargetPose {
  active: boolean;
  /** Local coordinates relative to character ground anchor (0, 0), in world px */
  x: number;
  y: number;
  rot: number;
  pose: HandPoseKey;
}

export type FacialExpression =
  | 'neutral'
  | 'blink'
  | 'happy'
  | 'laugh'
  | 'cry'
  | 'angry'
  | 'shocked'
  | 'thinking'
  | 'sleep'
  | 'talk';

export interface RigPose {
  rootX: number;
  rootY: number;
  rootRot: number;
  rootScaleX: number;
  rootScaleY: number;

  torsoX: number;
  torsoY: number;
  torsoRot: number;
  torsoScaleX: number;
  torsoScaleY: number;

  headX: number;
  headY: number;
  headRot: number;

  hairBackRot: number;
  hairBackScaleY: number;

  armLRot: number;
  armLY: number;
  armRRot: number;
  armRY: number;

  legLRot: number;
  legLY: number;
  legLScaleY: number;
  legRRot: number;
  legRY: number;
  legRScaleY: number;

  leftHand: HandTargetPose;
  rightHand: HandTargetPose;

  expression: FacialExpression;
}

export function createNeutralPose(): RigPose {
  return {
    rootX: 0,
    rootY: 0,
    rootRot: 0,
    rootScaleX: 1,
    rootScaleY: 1,
    torsoX: 0,
    torsoY: 0,
    torsoRot: 0,
    torsoScaleX: 1,
    torsoScaleY: 1,
    headX: 0,
    headY: 0,
    headRot: 0,
    hairBackRot: 0,
    hairBackScaleY: 1,
    armLRot: 0,
    armLY: 0,
    armRRot: 0,
    armRY: 0,
    legLRot: 0,
    legLY: 0,
    legLScaleY: 1,
    legRRot: 0,
    legRY: 0,
    legRScaleY: 1,
    leftHand: { active: false, x: -24, y: -44, rot: 0, pose: 'hand_relaxed' },
    rightHand: { active: false, x: 24, y: -44, rot: 0, pose: 'hand_relaxed' },
    expression: 'neutral',
  };
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/**
 * Duration (ms) for one-shot / timed animations. Null means looping.
 */
export const ANIMATION_DURATIONS_MS: Partial<Record<AnimationName, number>> = {
  landing: 260,
  turning: 560,
  small_jump: 650,
  happy_jump: 1100,
  sitting_down: 920,
  standing_up: 1040,
  waking_up: 2400,
  werewolf_howl: 2800,
  werewolf_attack: 1600,
  getting_up: 650,
  forward_roll: 1250,
  side_roll: 1150,
  tumbling: 1500,
  spin: 1100,
  stretching: 1800,
  stumble: 1250,
  raise_one_hand: 1600,
  raise_both_hands: 1700,
  waving: 1800,
  thumbs_up: 1500,
  thumbs_down: 1500,
  pointing: 1500,
  clapping: 2000,
  facepalm: 1800,
  hand_heart: 2000,
  peace_sign: 1600,
  scratch_head: 1800,
  shrug: 1600,
  cover_face: 1800,
  cross_arms: 2200,
  stretch_arms: 1800,
  happy: 1800,
  smiling: 1800,
  laughing: 2500,
  laugh_stomach: 2500,
  sad: 2400,
  crying: 3000,
  angry: 2000,
  shocked: 1600,
  confused: 2000,
  embarrassed: 2000,
  thinking: 2500,
  tired: 2400,
  sleeping: 4000,
  excited: 2100,
  disappointed: 2200,
  dancing: 3200,
  celebrating: 2000,
  talking: 2400,
  playing_cards: 1800,
  picking_up: 900,
  holding_cards: 2600,
  examining_cards: 2400,
  drawing_card: 1400,
  placing_card: 1300,
  picking_token: 1400,
  rolling_dice: 1800,
  turn_thinking: 2400,
  waiting_turn: 2600,
  win_celebration: 2800,
  lose_reaction: 2400,
  handshake: 2200,
  high_five: 1600,
  friendly_hug: 2400,
  fist_bump: 1500,
  friendly_bow: 1800,
  dance_together: 3200,
  take_selfie: 2400,
  point_at_player: 1600,
  victory_together: 2600,
  defeat_commiserate: 2400,
  // Signature Celebrations & Actions
  energy_charge: 3000,
  streamer_hype: 3000,
  brilliant_idea: 2500,
  arcane_orb: 4000,
  flower_dance: 4000,
  idol_performance: 4000,
  cyber_scan: 3500,
  siuuu_celebration: 6000,
  skyward_tribute: 4000,
  samba_showtime: 5000,
  football_freestyle: 2200,
  football_shot: 1300,
  cr7_calm_down: 2200,
  m10_trophy_celebration: 3200,
  m10_soft_cry: 4000,
  neymar_rainbow_flick: 5000,
  neymar_stepover_combo: 2400,
  blaze_shadowbox: 2400,
  streamer_adjust_mic: 2200,
  nerdy_read_book: 3000,
  frost_floating_meditation: 3200,
  yuna_hair_brush: 2200,
  wony_fashion_pose: 2400,
  nova_panel_tap: 2400,
  // Werewolf Role Ability & Target Reaction Timelines
  role_villager_vote: 2000,
  role_seer_cast: 2500,
  role_guard_shield: 2300,
  role_witch_heal: 2400,
  role_witch_poison: 2400,
  role_hunter_aim: 2400,
  role_cupid_bow: 2600,
  role_little_girl_peek: 2600,
  role_elder_staff: 2400,
  role_werewolf_transform: 2800,
  role_white_wolf_transform: 2800,
  role_chief_vote: 2200,
  role_lovers_bond: 2200,
  role_tanner_surprised: 1700,
  role_tanner_celebrate: 3200,
  role_pied_piper_flute: 2800,
  role_target_healed: 1600,
  role_target_hit: 1100,
  role_target_blocked: 1100,
  role_target_eliminated: 2400,
};

/**
 * Procedural + keyframed layered rig animator.
 * Produces articulated limb, torso, head, hair secondary motion,
 * weight/squash-stretch, breathing, blinking, and facial expressions
 * with smooth cross-fading between animations.
 */
type IdleVariation = 'none' | 'weight_shift' | 'look_around' | 'stretch' | 'check_room';

export class CharacterAnimator {
  public readonly bodyMotion = new ArticulatedMotion();
  private motionContext?: MotionContext;
  public get skeleton(): Readonly<SkeletonPose> { return this.bodyMotion.pose; }
  public setMotionContext(context: MotionContext): void { this.motionContext = context; }
  private currentAnimation: AnimationName = 'idle';
  private animTimeSec = 0;
  private globalTimeSec = Math.random() * 12; // Unique phase seed per character so 12 players never sync robotically!
  private stridePhase = 0; // Distance-synchronized walk/run stride phase
  private blinkTimerSec = 1.6 + Math.random() * 2.5;
  private blinkDurationSec = 0.13;
  private isBlinking = false;
  private turnPulse = 0;
  private speakingOverlay = false;
  private voiceAmplitude = 0; // 0..1 future microphone amplitude hook
  private playbackSpeed = 1.0; // Slow-motion / speed control for Animation Lab

  // Randomized living idle variations
  private idleVar: IdleVariation = 'none';
  private idleVarTimerSec = 2.8 + Math.random() * 3.5;
  private idleVarElapsedSec = 0;
  private idleVarDurationSec = 2.2;

  private pose: RigPose = createNeutralPose();
  private firedMarkerIndices = new Set<number>();
  private eventListeners = new Set<(ev: FiredAnimationEvent) => void>();

  public onAnimationEvent(listener: (ev: FiredAnimationEvent) => void): () => void {
    this.eventListeners.add(listener);
    return () => this.eventListeners.delete(listener);
  }

  public get animation(): AnimationName {
    return this.currentAnimation;
  }

  public setPlaybackSpeed(speed: number): void {
    this.playbackSpeed = Math.max(0.1, Math.min(2.5, speed));
  }

  public getPlaybackSpeed(): number {
    return this.playbackSpeed;
  }

  public setVoiceAmplitude(amp: number): void {
    this.voiceAmplitude = Math.max(0, Math.min(1, amp));
  }

  public setAnimation(anim: AnimationName, restart = false): void {
    if (this.currentAnimation !== anim || restart) {
      this.bodyMotion.beginTransition();
      this.currentAnimation = anim;
      this.animTimeSec = 0;
      this.firedMarkerIndices.clear();
    }
  }

  public triggerTurnPulse(): void {
    this.turnPulse = 1;
  }

  public setSpeakingOverlay(speaking: boolean): void {
    this.speakingOverlay = speaking;
  }

  public resetPose(): void {
    this.bodyMotion.reset();
    this.pose = createNeutralPose();
    this.animTimeSec = 0;
    this.turnPulse = 0;
  }

  public update(deltaMs: number, speedRatio = 0): RigPose {
    const dt = (Math.min(deltaMs, 50) / 1000) * this.playbackSpeed;
    const prevTime = this.animTimeSec;
    this.animTimeSec += dt;
    this.globalTimeSec += dt;

    // Emit exact timeline animation event markers (works in slow-motion & frame-stepping!)
    const markers = ANIMATION_EVENT_TIMELINES[this.currentAnimation];
    if (markers) {
      for (let i = 0; i < markers.length; i++) {
        if (!this.firedMarkerIndices.has(i) && this.animTimeSec >= markers[i].timeSec && prevTime <= markers[i].timeSec + 0.25) {
          this.firedMarkerIndices.add(i);
          const payload: FiredAnimationEvent = {
            animation: this.currentAnimation,
            event: markers[i].event,
            timeSec: markers[i].timeSec,
          };
          this.eventListeners.forEach((fn) => fn(payload));
        }
      }
    }

    // Advance stride phase strictly proportional to real ground movement speed (no foot sliding!)
    if (this.currentAnimation === 'walking' || this.currentAnimation === 'running') {
      const effectiveSpeed = Math.max(0.25, speedRatio);
      this.stridePhase += dt * (this.currentAnimation === 'running' ? 14.2 : 9.4) * effectiveSpeed;
    }

    // Living idle variation scheduler (staggered per character)
    if (this.currentAnimation === 'idle') {
      if (this.idleVar === 'none') {
        this.idleVarTimerSec -= dt;
        if (this.idleVarTimerSec <= 0) {
          const choices: IdleVariation[] = ['weight_shift', 'look_around', 'stretch', 'check_room'];
          this.idleVar = choices[Math.floor(Math.random() * choices.length)];
          this.idleVarElapsedSec = 0;
          this.idleVarDurationSec = this.idleVar === 'stretch' ? 1.9 : 2.4;
        }
      } else {
        this.idleVarElapsedSec += dt;
        if (this.idleVarElapsedSec >= this.idleVarDurationSec) {
          this.idleVar = 'none';
          this.idleVarTimerSec = 3.2 + Math.random() * 4.2;
        }
      }
    } else {
      this.idleVar = 'none';
    }

    // Periodic natural blink timer
    this.blinkTimerSec -= dt;
    if (this.blinkTimerSec <= 0) {
      if (!this.isBlinking) {
        this.isBlinking = true;
        this.blinkTimerSec = this.blinkDurationSec;
      } else {
        this.isBlinking = false;
        this.blinkTimerSec = 2.4 + Math.random() * 2.8;
      }
    }

    // Turn follow-through decay
    if (this.turnPulse > 0) {
      this.turnPulse = Math.max(0, this.turnPulse - dt * 6.5);
    }

    const target = this.evaluateTargetPose(this.currentAnimation, this.animTimeSec, speedRatio);

    // Clamp limb joint rotations and offsets to cohesive, non-tearing anatomical ranges
    // so 2D cutout arms & legs stay seamlessly attached to shoulders and hips in all 32 animations.
    const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));
    target.armLRot = clamp(target.armLRot, -0.28, 0.28);
    target.armRRot = clamp(target.armRRot, -0.28, 0.28);
    target.armLY = clamp(target.armLY, -3.5, 2.5);
    target.armRY = clamp(target.armRY, -3.5, 2.5);
    target.legLRot = clamp(target.legLRot, -0.22, 0.22);
    target.legRRot = clamp(target.legRRot, -0.22, 0.22);
    target.legLY = clamp(target.legLY, -7, 3);
    target.legRY = clamp(target.legRY, -7, 3);
    target.headRot = clamp(target.headRot, -0.18, 0.18);
    target.torsoRot = clamp(target.torsoRot, -0.14, 0.14);

    // Overlay natural blinking & voice-amplitude speaking cadence
    if (this.currentAnimation === 'blinking') {
      target.expression = Math.sin(this.animTimeSec * 7) > 0.2 ? 'blink' : 'neutral';
    } else if ((this.speakingOverlay || this.voiceAmplitude > 0.08) && target.expression === 'neutral') {
      const amp = this.voiceAmplitude > 0.08 ? this.voiceAmplitude : 0.7;
      target.expression = Math.sin(this.globalTimeSec * 16) > -0.1 ? 'talk' : 'neutral';
      target.torsoRot += Math.sin(this.globalTimeSec * 7.5) * 0.03 * amp;
      target.rootScaleY *= 1 + Math.abs(Math.sin(this.globalTimeSec * 13)) * 0.018 * amp;
    } else if (this.isBlinking && target.expression === 'neutral') {
      target.expression = 'blink';
    }

    // Add subtle turning anticipation / squash-stretch
    if (this.turnPulse > 0.01) {
      const p = Math.sin(this.turnPulse * Math.PI);
      target.rootScaleX *= 1 - p * 0.1;
      target.rootScaleY *= 1 + p * 0.04;
      target.hairBackRot += p * 0.14;
    }

    // Smoothly blend current pose toward target pose (frame-rate independent exponential smoothing)
    const blend = 1 - Math.exp(-18 * dt);
    this.pose.rootX = lerp(this.pose.rootX, target.rootX, blend);
    this.pose.rootY = lerp(this.pose.rootY, target.rootY, blend);
    this.pose.rootRot = lerp(this.pose.rootRot, target.rootRot, blend);
    this.pose.rootScaleX = lerp(this.pose.rootScaleX, target.rootScaleX, blend);
    this.pose.rootScaleY = lerp(this.pose.rootScaleY, target.rootScaleY, blend);

    this.pose.torsoX = lerp(this.pose.torsoX, target.torsoX, blend);
    this.pose.torsoY = lerp(this.pose.torsoY, target.torsoY, blend);
    this.pose.torsoRot = lerp(this.pose.torsoRot, target.torsoRot, blend);
    this.pose.torsoScaleX = lerp(this.pose.torsoScaleX, target.torsoScaleX, blend);
    this.pose.torsoScaleY = lerp(this.pose.torsoScaleY, target.torsoScaleY, blend);

    this.pose.headX = lerp(this.pose.headX, target.headX, blend);
    this.pose.headY = lerp(this.pose.headY, target.headY, blend);
    this.pose.headRot = lerp(this.pose.headRot, target.headRot, blend);

    this.pose.hairBackRot = lerp(this.pose.hairBackRot, target.hairBackRot, blend);
    this.pose.hairBackScaleY = lerp(this.pose.hairBackScaleY, target.hairBackScaleY, blend);

    this.pose.armLRot = lerp(this.pose.armLRot, target.armLRot, blend);
    this.pose.armLY = lerp(this.pose.armLY, target.armLY, blend);
    this.pose.armRRot = lerp(this.pose.armRRot, target.armRRot, blend);
    this.pose.armRY = lerp(this.pose.armRY, target.armRY, blend);

    this.pose.legLRot = lerp(this.pose.legLRot, target.legLRot, blend);
    this.pose.legLY = lerp(this.pose.legLY, target.legLY, blend);
    this.pose.legLScaleY = lerp(this.pose.legLScaleY, target.legLScaleY, blend);
    this.pose.legRRot = lerp(this.pose.legRRot, target.legRRot, blend);
    this.pose.legRY = lerp(this.pose.legRY, target.legRY, blend);
    this.pose.legRScaleY = lerp(this.pose.legRScaleY, target.legRScaleY, blend);

    // Smooth dual-hand FK/IK interpolation
    this.pose.leftHand.active = target.leftHand.active;
    this.pose.leftHand.pose = target.leftHand.pose;
    this.pose.leftHand.x = lerp(this.pose.leftHand.x, target.leftHand.x, blend);
    this.pose.leftHand.y = lerp(this.pose.leftHand.y, target.leftHand.y, blend);
    this.pose.leftHand.rot = lerp(this.pose.leftHand.rot, target.leftHand.rot, blend);

    this.pose.rightHand.active = target.rightHand.active;
    this.pose.rightHand.pose = target.rightHand.pose;
    this.pose.rightHand.x = lerp(this.pose.rightHand.x, target.rightHand.x, blend);
    this.pose.rightHand.y = lerp(this.pose.rightHand.y, target.rightHand.y, blend);
    this.pose.rightHand.rot = lerp(this.pose.rightHand.rot, target.rightHand.rot, blend);

    this.pose.expression = target.expression;
    this.bodyMotion.update(this.currentAnimation, this.animTimeSec, this.globalTimeSec, dt, speedRatio, this.pose, this.motionContext, this.speakingOverlay || this.voiceAmplitude > 0.08);
    return this.pose;
  }

  public getCurrentPose(): Readonly<RigPose> {
    return this.pose;
  }

  private evaluateTargetPose(anim: AnimationName, t: number, speedRatio: number): RigPose {
    const p = createNeutralPose();
    const breath = Math.sin(this.globalTimeSec * 2.6);
    const breathLag = Math.sin(this.globalTimeSec * 2.6 - 0.55);

    switch (anim) {
      case 'idle':
      case 'breathing':
      case 'blinking': {
        const amp = anim === 'breathing' ? 1.8 : 1.0;
        p.torsoScaleY = 1 + breath * 0.024 * amp;
        p.torsoScaleX = 1 - breath * 0.014 * amp;
        p.rootY = -breath * 1.1 * amp;
        p.torsoRot = Math.sin(this.globalTimeSec * 1.2) * 0.022;

        // Apply staggered living idle variation
        if (anim === 'idle' && this.idleVar !== 'none') {
          const u = Math.min(1, this.idleVarElapsedSec / this.idleVarDurationSec);
          const env = Math.sin(u * Math.PI);
          if (this.idleVar === 'weight_shift') {
            p.rootX += Math.sin(u * Math.PI * 2) * 3.5;
            p.rootRot += Math.sin(u * Math.PI * 2) * 0.045;
          } else if (this.idleVar === 'look_around') {
            p.rootScaleX *= 1 - Math.abs(Math.sin(u * Math.PI * 2)) * 0.06;
            p.torsoRot += Math.sin(u * Math.PI * 2) * 0.055;
          } else if (this.idleVar === 'stretch') {
            p.rootScaleY *= 1 + env * 0.08;
            p.rootScaleX *= 1 - env * 0.05;
            p.rootY -= env * 4;
          } else if (this.idleVar === 'check_room') {
            p.rootRot += Math.sin(u * Math.PI * 3) * 0.05;
            p.rootY -= Math.abs(Math.sin(u * Math.PI * 2)) * 2.5;
          }
        }
        break;
      }

      case 'walking': {
        const phase = this.stridePhase;
        const s = Math.sin(phase);
        const bob = Math.abs(s);
        const intensity = Math.max(0.45, Math.min(1, speedRatio || 0.8));

        // Natural heel-toe stride weight transfer (speed-synced)
        p.rootY = -bob * 5.2 * intensity;
        p.rootX = Math.cos(phase) * 2.2 * intensity;
        p.rootRot = s * 0.058 * intensity;
        p.rootScaleY = 1 + (bob - 0.5) * 0.04 * intensity;
        p.rootScaleX = 1 - (bob - 0.5) * 0.03 * intensity;
        p.torsoRot = s * 0.03 * intensity;
        break;
      }

      case 'running': {
        const phase = this.stridePhase;
        const s = Math.sin(phase);
        const bob = Math.abs(s);

        // Visibly distinct athletic running posture: forward lean, deeper contact squash, pumping arms
        p.rootY = -bob * 9.5;
        p.rootRot = 0.1 + s * 0.065;
        p.rootScaleY = 1 + (bob - 0.45) * 0.085;
        p.rootScaleX = 1 - (bob - 0.45) * 0.06;
        p.torsoRot = 0.065;
        p.leftHand = {
          active: true,
          x: -24 + s * 10,
          y: -48 - s * 11,
          rot: 0.35 - s * 0.55,
          pose: 'hand_fist',
        };
        p.rightHand = {
          active: true,
          x: 24 - s * 10,
          y: -48 + s * 11,
          rot: -0.35 - s * 0.55,
          pose: 'hand_fist',
        };
        break;
      }

      case 'small_jump': {
        const u = Math.min(1, t / 0.65);
        if (u < 0.2) {
          const c = u / 0.2;
          p.rootScaleY = 1 - c * 0.12;
          p.rootScaleX = 1 + c * 0.1;
          p.rootY = c * 5;
        } else if (u < 0.78) {
          const arc = Math.sin(((u - 0.2) / 0.58) * Math.PI);
          p.rootY = -arc * 34;
          p.rootScaleY = 1 + arc * 0.08;
          p.rootScaleX = 1 - arc * 0.05;
        } else {
          const l = Math.sin(((u - 0.78) / 0.22) * Math.PI);
          p.rootScaleY = 1 - l * 0.1;
          p.rootScaleX = 1 + l * 0.08;
          p.rootY = l * 4;
        }
        break;
      }

      case 'happy_jump': {
        const hop = Math.abs(Math.sin(t * Math.PI * 2.2));
        p.rootY = -hop * 42;
        p.rootScaleY = 1 + hop * 0.1;
        p.rootScaleX = 1 - hop * 0.06;
        p.rootRot = Math.sin(t * Math.PI * 2.2) * 0.08;
        p.expression = 'happy';
        break;
      }

      case 'jumping': {
        // SPACE - NORMAL JUMP (0.9s):
        // 0.0-0.15s crouch anticipation -> 0.15-0.35s push upward & swing arms up -> 0.35-0.60s airborne balance
        if (t < 0.15) {
          const c = t / 0.15;
          p.rootScaleX = 1 + c * 0.11;
          p.rootScaleY = 1 - c * 0.12;
          p.rootY = c * 6;
          p.torsoRot = 0.05 * c;
          p.leftHand = { active: true, x: -28 - c * 4, y: -42 + c * 6, rot: 0.45 * c, pose: 'hand_open' };
          p.rightHand = { active: true, x: 28 + c * 4, y: -42 + c * 6, rot: -0.45 * c, pose: 'hand_open' };
        } else if (t < 0.35) {
          const u = (t - 0.15) / 0.2;
          p.rootScaleX = 0.92;
          p.rootScaleY = 1.1;
          p.torsoRot = -0.04;
          p.leftHand = { active: true, x: -27, y: -48 - u * 34, rot: 0.35, pose: 'hand_open' };
          p.rightHand = { active: true, x: 27, y: -48 - u * 34, rot: -0.35, pose: 'hand_open' };
        } else {
          p.rootScaleX = 0.95;
          p.rootScaleY = 1.05;
          p.torsoRot = -0.02;
          p.leftHand = { active: true, x: -30, y: -74, rot: 0.45, pose: 'hand_open' };
          p.rightHand = { active: true, x: 30, y: -74, rot: -0.45, pose: 'hand_open' };
        }
        p.expression = 'happy';
        break;
      }

      case 'landing': {
        const k = Math.sin(Math.min(1, t / 0.22) * Math.PI);
        p.rootScaleX = 1 + k * 0.16;
        p.rootScaleY = 1 - k * 0.14;
        p.rootY = k * 6;
        p.torsoY = k * 3;
        p.headY = k * 4.5;
        p.hairBackRot = -k * 0.16;
        p.armLRot = k * 0.45;
        p.armRRot = -k * 0.45;
        p.legLScaleY = 1 - k * 0.12;
        p.legRScaleY = 1 - k * 0.12;
        break;
      }

      case 'sitting_down': {
        const k = Math.min(1, t / 0.34);
        const ease = k * k * (3 - 2 * k);
        p.rootY = ease * 14;
        p.rootScaleY = 1 - Math.sin(ease * Math.PI) * 0.09;
        p.rootScaleX = 1 + Math.sin(ease * Math.PI) * 0.06;
        p.torsoRot = Math.sin(ease * Math.PI) * 0.08;
        p.legLScaleY = 1 - ease * 0.28;
        p.legRScaleY = 1 - ease * 0.28;
        p.legLY = -ease * 10;
        p.legRY = -ease * 10;
        p.legLRot = -ease * 0.22;
        p.legRRot = ease * 0.22;
        p.armLRot = ease * 0.25;
        p.armRRot = -ease * 0.25;
        break;
      }

      case 'seated_idle': {
        p.rootY = 10;
        p.rootScaleY = 0.89 + breath * 0.015;
        p.rootScaleX = 1.04 - breath * 0.01;
        p.torsoRot = Math.sin(this.globalTimeSec * 1.1) * 0.018;
        break;
      }

      case 'standing_up': {
        const k = Math.min(1, t / 0.32);
        const ease = 1 - Math.pow(1 - k, 3);
        p.rootY = (1 - ease) * 14;
        p.rootScaleY = 1 + Math.sin(ease * Math.PI) * 0.08;
        p.rootScaleX = 1 - Math.sin(ease * Math.PI) * 0.05;
        p.torsoRot = Math.sin(ease * Math.PI) * -0.07;
        p.legLScaleY = 0.72 + ease * 0.28;
        p.legRScaleY = 0.72 + ease * 0.28;
        p.legLY = -(1 - ease) * 10;
        p.legRY = -(1 - ease) * 10;
        p.legLRot = -(1 - ease) * 0.22;
        p.legRRot = (1 - ease) * 0.22;
        break;
      }

      case 'talking': {
        const talk = Math.sin(t * 14);
        const gest = Math.sin(t * 6.5);
        p.torsoScaleY = 1 + breath * 0.02;
        p.headRot = Math.sin(t * 5.2) * 0.06;
        p.headY = Math.abs(talk) * -1.4;
        p.armRRot = -0.55 + gest * 0.28;
        p.armRY = -4;
        p.armLRot = 0.2 + gest * 0.14;
        p.expression = talk > -0.15 ? 'talk' : 'neutral';
        break;
      }

      case 'playing_cards': {
        const deal = Math.sin(t * 5.5);
        p.torsoRot = 0.06 + deal * 0.04;
        p.headRot = 0.07;
        p.headY = 1.5;
        p.armRRot = -0.75 + Math.max(0, deal) * 0.55;
        p.armRY = -5;
        p.armLRot = 0.45;
        p.armLY = -3;
        p.expression = 'thinking';
        break;
      }

      case 'picking_up': {
        const k = Math.sin(Math.min(1, t / 0.75) * Math.PI);
        p.rootY = k * 14;
        p.rootScaleY = 1 - k * 0.12;
        p.rootScaleX = 1 + k * 0.08;
        p.torsoRot = k * 0.18;
        p.headRot = k * 0.16;
        p.armRRot = -k * 0.85;
        p.armLRot = k * 0.45;
        break;
      }

      case 'waving': {
        // KEY 1 - WAVE HELLO (1.8s):
        // 0.0-0.3s raise shoulder & bend elbow -> 0.3-0.5s open hand near head ->
        // 0.5-1.3s wave 3 times + head tilt + smile -> 1.3-1.8s lower smoothly
        const lift = t < 0.5 ? Math.min(1, t / 0.5) : t > 1.3 ? Math.max(0, (1.8 - t) / 0.5) : 1;
        const ease = lift * lift * (3 - 2 * lift);
        const wave = t >= 0.5 && t <= 1.3 ? Math.sin(((t - 0.5) / 0.8) * Math.PI * 6) : 0;
        p.torsoRot = -0.055 * ease + wave * 0.025;
        p.rootY = -2.5 * ease;
        p.rightHand = {
          active: true,
          x: 24 + ease * 10 + wave * 7,
          y: -44 - ease * 52,
          rot: -0.2 + wave * 0.48,
          pose: t < 0.3 ? 'hand_relaxed' : 'hand_wave',
        };
        p.expression = t >= 0.45 ? 'happy' : 'neutral';
        break;
      }

      case 'clapping': {
        // KEY 5 - CLAP (2.0s):
        // 0.0-0.3s raise both arms to chest -> 0.3-1.5s 4 palm-to-palm claps -> 1.5-2.0s lower
        const env = t < 0.3 ? t / 0.3 : t > 1.5 ? Math.max(0, (2.0 - t) / 0.5) : 1;
        const ease = env * env * (3 - 2 * env);
        let gap = 22 * (1 - ease) + 14 * ease;
        let bounce = 0;
        if (t >= 0.3 && t <= 1.5) {
          // 4 exact clap peaks centered at 0.45, 0.75, 1.05, 1.35s
          const cycle = ((t - 0.3) / 0.3) % 1;
          const contact = Math.sin(cycle * Math.PI); // peaks at 0.5 -> 0.45, 0.75, 1.05, 1.35
          gap = 20 - contact * 16;
          bounce = contact;
        }
        p.rootY = -bounce * 3.5 * ease;
        p.torsoRot = Math.sin(t * 10) * 0.03 * ease;
        p.leftHand = { active: true, x: -gap, y: -44 - ease * 18, rot: 0.28 * ease, pose: 'hand_clap' };
        p.rightHand = { active: true, x: gap, y: -44 - ease * 18, rot: -0.28 * ease, pose: 'hand_clap' };
        p.expression = 'happy';
        break;
      }

      case 'facepalm': {
        const env = t < 0.4 ? t / 0.4 : t > 1.35 ? Math.max(0, (1.8 - t) / 0.45) : 1;
        const ease = env * env * (3 - 2 * env);
        p.rootRot = 0.09 * ease;
        p.rootY = 4 * ease;
        p.rightHand = {
          active: true,
          x: 26 - ease * 20,
          y: -46 - ease * 48,
          rot: -0.35 * ease,
          pose: 'hand_face_cover',
        };
        break;
      }

      case 'hand_heart': {
        // KEY 2 - SEND HEART (2.0s):
        // 0.0-0.4s raise both arms to chest -> 0.4-0.8s form heart pose together ->
        // 0.8-1.2s smile & hold -> 1.2-1.5s gently move hands forward -> 1.5-2.0s lower smoothly
        const env = t < 0.4 ? t / 0.4 : t > 1.5 ? Math.max(0, (2.0 - t) / 0.5) : 1;
        const ease = env * env * (3 - 2 * env);
        const form = t < 0.4 ? 0 : t < 0.8 ? (t - 0.4) / 0.4 : t > 1.5 ? Math.max(0, (2.0 - t) / 0.5) : 1;
        const push = t >= 1.2 && t <= 1.5 ? Math.sin(((t - 1.2) / 0.3) * Math.PI) : 0;
        const spread = 24 - form * 15 + push * 2;
        p.rootY = -3.5 * ease - push * 2;
        p.rootScaleY = 1 + push * 0.035;
        p.leftHand = {
          active: true,
          x: -spread,
          y: -44 - ease * 24 - push * 4,
          rot: 0.32 * form,
          pose: form > 0.35 ? 'hand_finger_heart' : 'hand_open',
        };
        p.rightHand = {
          active: true,
          x: spread,
          y: -44 - ease * 24 - push * 4,
          rot: -0.32 * form,
          pose: form > 0.35 ? 'hand_finger_heart' : 'hand_open',
        };
        p.expression = t >= 0.7 ? 'happy' : 'neutral';
        break;
      }

      case 'thumbs_up': {
        // KEY 3 - LIKE (1.5s):
        // 0.0-0.3s raise right forearm -> 0.3-0.6s thumbs-up & extend forward ->
        // 0.6-1.1s smile & nod twice -> 1.1-1.5s lower arm
        const lift = t < 0.3 ? t / 0.3 : t > 1.1 ? Math.max(0, (1.5 - t) / 0.4) : 1;
        const ease = lift * lift * (3 - 2 * lift);
        const extend = t >= 0.3 && t <= 1.1 ? Math.min(1, (t - 0.3) / 0.3) : 0;
        const nod = t >= 0.6 && t <= 1.1 ? Math.sin(((t - 0.6) / 0.5) * Math.PI * 4) : 0;
        p.rootY = nod * 2.8;
        p.rootRot = -0.04 * ease + nod * 0.035;
        p.rightHand = {
          active: true,
          x: 24 + extend * 12,
          y: -44 - ease * 26 + nod * 2,
          rot: -0.08 * ease,
          pose: t >= 0.3 ? 'hand_thumbs_up' : 'hand_relaxed',
        };
        p.expression = t >= 0.55 ? 'happy' : 'neutral';
        break;
      }

      case 'thumbs_down': {
        // KEY 4 - DISLIKE (1.5s):
        // 0.0-0.3s raise right forearm -> 0.3-0.6s rotate wrist to thumbs-down ->
        // 0.6-1.1s disappointed expression & shake head twice -> 1.1-1.5s lower arm
        const lift = t < 0.3 ? t / 0.3 : t > 1.1 ? Math.max(0, (1.5 - t) / 0.4) : 1;
        const ease = lift * lift * (3 - 2 * lift);
        const flip = t >= 0.3 && t <= 1.1 ? Math.min(1, (t - 0.3) / 0.3) : 0;
        const shake = t >= 0.6 && t <= 1.1 ? Math.sin(((t - 0.6) / 0.5) * Math.PI * 4) : 0;
        p.rootX = shake * 3.5;
        p.rootRot = shake * 0.055;
        p.rightHand = {
          active: true,
          x: 24 + flip * 11,
          y: -44 - ease * 20,
          rot: 0.12 * flip,
          pose: t >= 0.3 ? 'hand_thumbs_down' : 'hand_relaxed',
        };
        p.expression = t >= 0.55 ? 'shocked' : 'neutral';
        break;
      }

      case 'peace_sign':
      case 'pointing': {
        const env = t < 0.28 ? t / 0.28 : t > 1.25 ? Math.max(0, (1.55 - t) / 0.3) : 1;
        const ease = env * env * (3 - 2 * env);
        const poseKey = anim === 'peace_sign' ? 'hand_peace' : 'hand_point';
        p.rootRot = (anim === 'pointing' ? 0.07 : -0.04) * ease;
        p.rightHand = {
          active: true,
          x: 24 + ease * 14,
          y: -48 - ease * 26,
          rot: anim === 'pointing' ? 0.35 * ease : -0.1 * ease,
          pose: poseKey,
        };
        p.expression = 'happy';
        break;
      }

      case 'happy': {
        const hop = Math.abs(Math.sin(t * 8));
        p.rootY = -hop * 6;
        p.rootScaleY = 1 + hop * 0.06;
        p.rootScaleX = 1 - hop * 0.04;
        p.headRot = Math.sin(t * 4) * 0.08;
        p.expression = 'happy';
        break;
      }

      case 'laughing': {
        // KEY 6 - LAUGH (2.5s):
        // 0.0-0.4s smile/open mouth -> 0.4-0.8s tilt head back slightly ->
        // 0.8-1.8s bend torso forward, left hand on stomach, right hand near mouth, shoulder chuckle ->
        // 1.8-2.5s straighten torso & relax arms
        const env = t < 0.4 ? t / 0.4 : t > 1.8 ? Math.max(0, (2.5 - t) / 0.7) : 1;
        const ease = env * env * (3 - 2 * env);
        const chuckle = t >= 0.4 && t <= 1.9 ? Math.sin(t * 17) : 0;
        if (t < 0.8) {
          const back = t < 0.4 ? t / 0.4 : 1;
          p.rootRot = -0.075 * back;
          p.rootY = -2.5 * back;
        } else if (t < 1.8) {
          const bend = Math.min(1, (t - 0.8) / 0.25);
          p.rootRot = 0.085 * bend + chuckle * 0.045;
          p.rootY = (4.5 - Math.abs(chuckle) * 5.5) * bend;
        } else {
          p.rootRot = 0.07 * ease;
          p.rootY = 3 * ease;
        }
        p.rootScaleY = 1 + chuckle * 0.04 * ease;
        const holdFactor = t < 0.65 ? 0 : t < 0.9 ? (t - 0.65) / 0.25 : t > 1.8 ? Math.max(0, (2.5 - t) / 0.7) : 1;
        if (holdFactor > 0.02) {
          p.leftHand = {
            active: true,
            x: -24 + holdFactor * 16,
            y: -44 + chuckle * 3,
            rot: 0.35 * holdFactor,
            pose: 'hand_open',
          };
          p.rightHand = {
            active: true,
            x: 24 - holdFactor * 10,
            y: -44 - holdFactor * 30 + chuckle * 3.5,
            rot: -0.35 * holdFactor,
            pose: 'hand_open',
          };
        }
        p.expression = 'laugh';
        break;
      }

      case 'crying': {
        // KEY 9 - CRY (3.0s):
        // 0.0-0.5s lower head & relax shoulders -> 0.5-1.0s watery eyes ->
        // 1.0-2.0s raise right hand to eye, bend elbow, rotate wrist, wipe tears ->
        // 2.0-2.5s move hand away + shoulder sob -> 2.5-3.0s lower arm & recover
        const drop = t < 0.5 ? t / 0.5 : t > 2.5 ? Math.max(0, (3.0 - t) / 0.5) : 1;
        const dropEase = drop * drop * (3 - 2 * drop);
        const sob = t >= 0.5 && t <= 2.5 ? Math.sin(t * 9.5) : 0;
        p.rootY = dropEase * (6 + Math.abs(sob) * 2.2);
        p.rootRot = dropEase * 0.085;
        p.rootScaleY = 1 - dropEase * 0.05;
        if (t >= 0.95 && t <= 2.55) {
          const raise = t < 1.3 ? (t - 0.95) / 0.35 : t > 2.0 ? Math.max(0, (2.55 - t) / 0.55) : 1;
          const rEase = raise * raise * (3 - 2 * raise);
          const wipe = t >= 1.25 && t <= 2.0 ? Math.sin(((t - 1.25) / 0.75) * Math.PI * 4) * 5.5 : 0;
          p.rightHand = {
            active: true,
            x: 24 - rEase * 15 + wipe,
            y: -44 - rEase * 44,
            rot: -0.35 * rEase + wipe * 0.04,
            pose: 'hand_face_cover',
          };
        }
        p.expression = t >= 0.45 ? 'cry' : 'neutral';
        break;
      }

      case 'angry': {
        // KEY 8 - ANGRY (2.0s):
        // 0.0-0.4s frown/puff cheeks -> 0.4-0.8s clench fists & lean forward ->
        // 0.8-1.3s stomp foot twice -> 1.3-1.7s cross both arms & hold annoyed -> 1.7-2.0s relax
        const env = t < 0.3 ? t / 0.3 : t > 1.7 ? Math.max(0, (2.0 - t) / 0.3) : 1;
        const stomp1 = t >= 0.8 && t <= 1.02 ? Math.sin(((t - 0.8) / 0.22) * Math.PI) : 0;
        const stomp2 = t >= 1.08 && t <= 1.3 ? Math.sin(((t - 1.08) / 0.22) * Math.PI) : 0;
        const stomp = Math.max(stomp1, stomp2);
        const shake = t >= 0.4 && t <= 1.3 ? Math.sin(t * 32) * 2.0 : 0;
        p.rootX = shake;
        p.rootY = stomp * 10;
        p.rootScaleX = 1 + (0.05 + stomp * 0.08) * env;
        p.rootScaleY = 1 - (0.04 + stomp * 0.09) * env;
        p.rootRot = (t < 1.3 ? 0.065 : -0.03) * env;
        if (t >= 0.4 && t < 1.3) {
          p.leftHand = { active: true, x: -27, y: -48 + stomp * 5, rot: 0.38, pose: 'hand_fist' };
          p.rightHand = { active: true, x: 27, y: -48 + stomp * 5, rot: -0.38, pose: 'hand_fist' };
        } else if (t >= 1.3 && t <= 1.85) {
          const cross = t > 1.7 ? Math.max(0, (1.85 - t) / 0.15) : 1;
          p.leftHand = { active: true, x: -6 * cross - 18 * (1 - cross), y: -54, rot: 0.65 * cross, pose: 'hand_fist' };
          p.rightHand = { active: true, x: 6 * cross + 18 * (1 - cross), y: -54, rot: -0.65 * cross, pose: 'hand_fist' };
        }
        p.expression = 'angry';
        break;
      }

      case 'shocked': {
        const env = t < 0.16 ? t / 0.16 : t > 1.25 ? Math.max(0, (1.6 - t) / 0.35) : 1;
        const pop = Math.exp(-t * 5.0);
        p.rootX = -10 * env + Math.sin(t * 28) * 1.2 * env;
        p.rootY = -pop * 18;
        p.rootRot = -0.11 * env;
        p.rootScaleY = 1 + pop * 0.14;
        p.rootScaleX = 1 - pop * 0.08;
        p.leftHand = { active: true, x: -24, y: -48 - env * 36, rot: 0.25, pose: 'hand_open' };
        p.rightHand = { active: true, x: 24, y: -48 - env * 36, rot: -0.25, pose: 'hand_open' };
        p.expression = 'shocked';
        break;
      }

      case 'thinking': {
        // KEY 0 - THINKING (2.5s):
        // 0.0-0.4s left arm across stomach -> 0.4-0.8s right elbow bends to chin ->
        // 0.8-1.8s tilt head & hold thoughtful pose -> 1.8-2.5s lower both arms to neutral
        const leftEnv = t < 0.4 ? t / 0.4 : t > 1.8 ? Math.max(0, (2.5 - t) / 0.7) : 1;
        const rightEnv = t < 0.4 ? 0 : t < 0.8 ? (t - 0.4) / 0.4 : t > 1.8 ? Math.max(0, (2.5 - t) / 0.7) : 1;
        const lEase = leftEnv * leftEnv * (3 - 2 * leftEnv);
        const rEase = rightEnv * rightEnv * (3 - 2 * rightEnv);
        p.rootRot = (-0.085 + Math.sin(t * 2.1) * 0.025) * rEase;
        p.leftHand = {
          active: lEase > 0.02,
          x: -24 + lEase * 18,
          y: -44 - lEase * 6,
          rot: 0.55 * lEase,
          pose: 'hand_relaxed',
        };
        p.rightHand = {
          active: rEase > 0.02,
          x: 24 - rEase * 15,
          y: -44 - rEase * 32,
          rot: -0.2 * rEase,
          pose: 'hand_point',
        };
        p.expression = t >= 0.7 ? 'thinking' : 'neutral';
        break;
      }

      case 'sleeping': {
        const env = t < 0.55 ? t / 0.55 : t > 3.45 ? Math.max(0, (4.0 - t) / 0.55) : 1;
        const s = env * env * (3 - 2 * env);
        const slowBreath = Math.sin(t * 2.2);
        p.rootRot = s * 1.46;
        p.rootY = s * 22;
        p.rootX = s * 16;
        p.rootScaleY = 1 + slowBreath * 0.03 * s;
        p.rootScaleX = 1 - slowBreath * 0.02 * s;
        p.expression = 'sleep';
        break;
      }

      case 'dancing': {
        const beat = t * 9.5;
        const sway = Math.sin(beat);
        const bounce = Math.abs(sway);
        p.rootX = sway * 9;
        p.rootY = -bounce * 11;
        p.rootRot = sway * 0.11;
        p.rootScaleY = 1 + (bounce - 0.5) * 0.08;
        p.rootScaleX = 1 - (bounce - 0.5) * 0.05;
        p.leftHand = {
          active: true,
          x: -28 + sway * 8,
          y: -62 - sway * 24,
          rot: 0.4 + sway * 0.4,
          pose: 'hand_open',
        };
        p.rightHand = {
          active: true,
          x: 28 + sway * 8,
          y: -62 + sway * 24,
          rot: -0.4 + sway * 0.4,
          pose: 'hand_open',
        };
        p.expression = 'happy';
        break;
      }

      case 'celebrating': {
        // KEY 7 - CELEBRATE (2.0s):
        // 0.0-0.3s bend knees & prepare -> 0.3-0.8s jump upward & raise both arms overhead ->
        // 0.8-1.2s land with knee absorption -> 1.2-1.6s hold victory pose with clenched fists -> 1.6-2.0s relax
        if (t < 0.3) {
          const k = t / 0.3;
          p.rootY = k * 10;
          p.rootScaleY = 1 - k * 0.13;
          p.rootScaleX = 1 + k * 0.1;
          p.leftHand = { active: true, x: -26, y: -42 + k * 6, rot: 0.25, pose: 'hand_fist' };
          p.rightHand = { active: true, x: 26, y: -42 + k * 6, rot: -0.25, pose: 'hand_fist' };
        } else if (t < 0.8) {
          const arc = Math.sin(((t - 0.3) / 0.5) * Math.PI);
          p.rootY = -arc * 48;
          p.rootScaleY = 1 + arc * 0.1;
          p.rootScaleX = 1 - arc * 0.06;
          p.leftHand = { active: true, x: -26, y: -62 - arc * 44, rot: 0.32, pose: 'hand_fist' };
          p.rightHand = { active: true, x: 26, y: -62 - arc * 44, rot: -0.32, pose: 'hand_fist' };
        } else if (t < 1.2) {
          const land = Math.sin(((t - 0.8) / 0.4) * Math.PI);
          p.rootY = land * 9;
          p.rootScaleY = 1 - land * 0.12;
          p.rootScaleX = 1 + land * 0.1;
          p.leftHand = { active: true, x: -28, y: -84, rot: 0.28, pose: 'hand_fist' };
          p.rightHand = { active: true, x: 28, y: -84, rot: -0.28, pose: 'hand_fist' };
        } else if (t < 1.6) {
          p.rootScaleY = 1.03;
          p.leftHand = { active: true, x: -27, y: -92, rot: 0.25, pose: 'hand_fist' };
          p.rightHand = { active: true, x: 27, y: -92, rot: -0.25, pose: 'hand_fist' };
        } else {
          const relax = Math.min(1, (t - 1.6) / 0.4);
          p.leftHand = { active: true, x: -26, y: -92 + relax * 46, rot: 0.2 * (1 - relax), pose: 'hand_fist' };
          p.rightHand = { active: true, x: 26, y: -92 + relax * 46, rot: -0.2 * (1 - relax), pose: 'hand_fist' };
        }
        p.expression = 'happy';
        break;
      }

      // =====================================================================
      // 7 SIGNATURE CHARACTER EMOTES (synced to exact VFX timelines)
      // =====================================================================
      case 'energy_charge': {
        // Blaze — Energy Awakening (3.0s)
        // 0.0-0.5s: Crouch anticipation -> 0.5-2.0s: Rising tension shake -> 2.0-2.4s: Shockwave burst -> 2.4-3.0s: Settle
        if (t < 0.5) {
          const k = t / 0.5;
          p.rootY = k * 10;
          p.rootScaleX = 1 + k * 0.1;
          p.rootScaleY = 1 - k * 0.1;
          p.torsoRot = 0.05 * k;
        } else if (t < 2.0) {
          const intensity = Math.min(1, (t - 0.5) / 1.1);
          p.rootX = Math.sin(t * 48) * (1.4 + intensity * 2.2);
          p.rootY = 10 - intensity * 4;
          p.rootScaleX = 1.09 + Math.sin(t * 20) * 0.02;
          p.rootScaleY = 0.91 + intensity * 0.04;
          p.torsoRot = 0.04 * (1 - intensity);
          p.expression = 'angry';
        } else if (t < 2.45) {
          const burst = Math.sin(((t - 2.0) / 0.45) * Math.PI);
          p.rootY = -burst * 14;
          p.rootScaleX = 1 - burst * 0.07;
          p.rootScaleY = 1 + burst * 0.12;
          p.expression = 'laugh';
        }
        break;
      }

      case 'streamer_hype': {
        // Streamer — Streamer Hype (3.0s): rhythmic elastic celebration hops
        const hop = Math.abs(Math.sin(t * 10.5));
        const sway = Math.sin(t * 6.5);
        p.rootY = -hop * 12;
        p.rootScaleY = 1 + hop * 0.08;
        p.rootScaleX = 1 - hop * 0.05;
        p.rootRot = sway * 0.08;
        p.expression = 'laugh';
        break;
      }

      case 'brilliant_idea': {
        // Nerdy — Brilliant Idea (2.5s): 0.0-0.9s thinking lean -> 0.9-2.2s lightbulb aha pop!
        if (t < 0.92) {
          p.rootRot = -0.07;
          p.torsoRot = -0.04;
          p.rootScaleY = 0.98;
          p.expression = 'thinking';
        } else if (t < 2.2) {
          const pop = Math.exp(-(t - 0.92) * 5.2);
          p.rootY = -pop * 12;
          p.rootScaleY = 1 + pop * 0.1;
          p.rootScaleX = 1 - pop * 0.05;
          p.rootRot = 0.06;
          p.expression = 'happy';
        }
        break;
      }

      case 'arcane_orb': {
        // Frost — Arcane Orbit (4.0s): controlled poised levitation & gentle sway
        const ease = t < 0.6 ? t / 0.6 : t > 3.4 ? Math.max(0, (4.0 - t) / 0.6) : 1;
        p.rootY = -7 * ease + Math.sin(t * 3.2) * 3.5 * ease;
        p.rootRot = Math.sin(t * 2.1) * 0.04 * ease;
        p.rootScaleY = 1 + 0.025 * ease;
        p.expression = 'neutral';
        break;
      }

      case 'flower_dance': {
        // Yuna — Petal Waltz (4.0s): slow graceful turn & peaceful waltz sway
        const ease = t < 0.55 ? t / 0.55 : t > 3.35 ? Math.max(0, (4.0 - t) / 0.65) : 1;
        const waltz = Math.sin(t * 2.4);
        // Gentle turn-width modulation simulating a poised twirl
        p.rootScaleX = 1 - Math.abs(Math.sin(t * 1.9)) * 0.2 * ease;
        p.rootX = waltz * 6 * ease;
        p.rootY = -Math.abs(waltz) * 5 * ease;
        p.rootRot = waltz * 0.07 * ease;
        p.expression = 'happy';
        break;
      }

      case 'idol_performance': {
        // Wony — Idol Showtime (4.0s): 0-1.75s 4-beat dance -> 1.75-2.95s heart pose -> 2.95-3.7s finishing pose
        if (t < 1.75) {
          const beat = t * 8.2;
          const sway = Math.sin(beat);
          const bounce = Math.abs(sway);
          p.rootX = sway * 8;
          p.rootY = -bounce * 11;
          p.rootRot = sway * 0.09;
          p.rootScaleY = 1 + (bounce - 0.5) * 0.07;
          p.expression = 'happy';
        } else if (t < 2.95) {
          const pulse = Math.sin((t - 1.75) * 6) * 0.03;
          p.rootY = -4;
          p.rootScaleY = 1.03 + pulse;
          p.rootRot = 0.05;
          p.expression = 'happy';
        } else if (t < 3.75) {
          const pop = Math.exp(-(t - 2.95) * 4.5);
          p.rootY = -pop * 12;
          p.rootRot = -0.1;
          p.rootScaleY = 1 + pop * 0.09;
          p.expression = 'laugh';
        }
        break;
      }

      case 'cyber_scan': {
        // Nova — Cyber Hologram (3.5s): poised focused cyber-stance (base artwork stays clean, no glitch distortion!)
        const ease = t < 0.35 ? t / 0.35 : t > 3.0 ? Math.max(0, (3.5 - t) / 0.5) : 1;
        p.rootRot = -0.04 * ease + Math.sin(t * 2.5) * 0.02 * ease;
        p.rootScaleY = 1 + 0.02 * ease;
        p.expression = 'thinking';
        break;
      }

      // =====================================================================
      // FOOTBALL LEGENDS SIGNATURE CELEBRATIONS & ACTIONS
      // =====================================================================
      case 'siuuu_celebration': {
        // CR7 — Cinematic Header into SIUUU (6.0s, 8 distinct phases)
        if (t < 0.7) {
          // Phase 1: Preparation steps & knee crouch
          const step = Math.abs(Math.sin(t * Math.PI * 3));
          p.rootY = t > 0.45 ? ((t - 0.45) / 0.25) * 10 : -step * 6;
          p.rootScaleY = t > 0.45 ? 0.91 : 1;
          p.rootScaleX = t > 0.45 ? 1.07 : 1;
          p.rootRot = Math.sin(t * Math.PI * 3) * 0.05;
        } else if (t < 1.7) {
          // Phase 2 & 3: Powerful vertical takeoff -> Peak Header Contact at 1.45s
          const u = (t - 0.7) / 1.0;
          const arc = Math.sin(u * Math.PI);
          p.rootY = -arc * 92;
          p.rootRot = t >= 1.35 && t <= 1.58 ? -0.15 : 0.05 * arc;
          p.rootScaleY = 1 + arc * 0.09;
        } else if (t < 2.2) {
          // Phase 4: First landing absorption
          const land = Math.sin(((t - 1.7) / 0.5) * Math.PI);
          p.rootY = land * 9;
          p.rootScaleY = 1 - land * 0.11;
          p.rootScaleX = 1 + land * 0.09;
        } else if (t < 3.0) {
          // Phase 5: Energetic celebration run steps
          const run = Math.sin((t - 2.2) * 15);
          p.rootY = -Math.abs(run) * 9;
          p.rootRot = 0.09 + run * 0.05;
        } else if (t < 3.85) {
          // Phase 6: High SIUUU celebratory jump + mid-air rotation
          const u = (t - 3.0) / 0.85;
          const arc = Math.sin(u * Math.PI);
          p.rootY = -arc * 88;
          const c = Math.cos(u * Math.PI * 2);
          p.rootScaleX = Math.abs(c) < 0.16 ? Math.sign(c || 1) * 0.16 : c;
          p.rootScaleY = 1 + arc * 0.09;
        } else if (t < 4.5) {
          // Phase 7: Iconic wide-stance celebration landing + arms sweep outward/downward
          const land = Math.sin(Math.min(1, (t - 3.85) / 0.35) * Math.PI);
          p.rootY = land * 10;
          p.rootScaleX = 1.09 + land * 0.1;
          p.rootScaleY = 0.94 - land * 0.08;
          p.leftHand = { active: true, x: -34, y: -38, rot: 0.45, pose: 'hand_fist' };
          p.rightHand = { active: true, x: 34, y: -38, rot: -0.45, pose: 'hand_fist' };
          p.expression = 'laugh';
        } else {
          // Phase 8: Hold finishing pose while breathing -> smooth relax
          const relax = Math.min(1, (t - 4.5) / 1.5);
          p.rootScaleX = 1.07 - relax * 0.07;
          p.rootScaleY = 0.96 + relax * 0.04 + breath * 0.015;
          if (relax < 0.65) {
            p.leftHand = { active: true, x: -34 + relax * 10, y: -38, rot: 0.3, pose: 'hand_fist' };
            p.rightHand = { active: true, x: 34 - relax * 10, y: -38, rot: -0.3, pose: 'hand_fist' };
          }
          p.expression = 'laugh';
        }
        break;
      }

      case 'm10_trophy_celebration': {
        // Both gripping hands lift trophy from chest level (-60) to overhead (-122)!
        const lift = t < 0.9 ? t / 0.9 : t > 2.85 ? Math.max(0, (3.2 - t) / 0.35) : 1;
        const ease = lift * lift * (3 - 2 * lift);
        const hop = t >= 0.95 && t <= 2.7 ? Math.abs(Math.sin(t * 7.5)) * 10 : 0;
        const handY = -58 - ease * 62;
        p.rootY = -hop;
        p.rootScaleY = 1 + (hop > 0 ? 0.05 : 0);
        p.leftHand = { active: true, x: -13, y: handY, rot: 0.2, pose: 'hand_grip' };
        p.rightHand = { active: true, x: 13, y: handY, rot: -0.2, pose: 'hand_grip' };
        p.expression = 'happy';
        break;
      }

      case 'm10_soft_cry': {
        // MESSI SOFT EMOTIONAL CRY (4.0s):
        // 0.0-0.6s pause -> 0.6-1.2s head lowers -> 1.2-2.0s right hand arcs to eye
        // 2.0-2.5s gentle tear wipe -> 2.5-3.1s hand lowers + breath -> 3.1-4.0s recover
        const headDrop = t < 1.2 ? Math.min(1, t / 1.1) : t > 3.1 ? Math.max(0, (4.0 - t) / 0.9) : 1;
        p.rootY = headDrop * 5;
        p.rootRot = headDrop * 0.06;
        p.rootScaleY = 1 - headDrop * 0.04 + breath * 0.015;
        if (t >= 1.15 && t <= 3.1) {
          const raise = t < 1.9 ? (t - 1.15) / 0.75 : t > 2.55 ? Math.max(0, (3.1 - t) / 0.55) : 1;
          const ease = raise * raise * (3 - 2 * raise);
          const wipe = t >= 1.95 && t <= 2.55 ? Math.sin((t - 1.95) * 11) * 4 : 0;
          p.rightHand = {
            active: true,
            x: 24 - ease * 16 + wipe,
            y: -48 - ease * 40,
            rot: -0.35 * ease,
            pose: 'hand_open',
          };
        }
        break;
      }

      case 'neymar_rainbow_flick': {
        const u = Math.min(1, t / 3.0);
        if (u < 0.35) {
          p.rootY = (u / 0.35) * 8;
          p.rootScaleY = 0.94;
        } else if (u < 0.72) {
          const flick = Math.sin(((u - 0.35) / 0.37) * Math.PI);
          p.rootY = -flick * 22;
          p.rootRot = -flick * 0.12;
        } else {
          p.rootRot = 0.06;
          p.expression = 'happy';
        }
        break;
      }

      case 'neymar_stepover_combo': {
        const weave = Math.sin(t * 14);
        p.rootX = weave * 11;
        p.rootY = -Math.abs(weave) * 7;
        p.rootRot = weave * 0.1;
        p.expression = 'happy';
        break;
      }

      case 'blaze_shadowbox': {
        const punch = Math.sin(t * 15);
        p.rootX = punch * 7;
        p.rootRot = punch * 0.11;
        p.rootY = -Math.abs(punch) * 5;
        p.expression = 'angry';
        break;
      }

      case 'streamer_adjust_mic':
      case 'nerdy_read_book':
      case 'yuna_hair_brush':
      case 'nova_panel_tap': {
        const env = Math.sin(Math.min(1, t / 2.4) * Math.PI);
        p.rootRot = (anim === 'nerdy_read_book' ? 0.07 : -0.05) * env + Math.sin(t * 3.5) * 0.025;
        p.rootY = env * (anim === 'nerdy_read_book' ? 4 : -2);
        break;
      }

      case 'frost_floating_meditation': {
        const env = Math.sin(Math.min(1, t / 3.2) * Math.PI);
        p.rootY = -28 * env + Math.sin(t * 4) * 4 * env;
        p.rootScaleY = 1 + 0.03 * env;
        break;
      }

      case 'wony_fashion_pose': {
        const step = Math.floor(t / 0.8) % 3;
        p.rootRot = step === 0 ? -0.1 : step === 1 ? 0.1 : -0.06;
        p.rootScaleY = 1.04;
        p.expression = 'happy';
        break;
      }

      case 'skyward_tribute': {
        // M10 — Skyward Tribute (4.0s)
        // 0.0-0.8s: poised receive -> 0.8-1.8s: 4 controlled touches -> 1.8-3.4s: calm skyward gaze
        if (t < 0.8) {
          p.rootRot = 0.04;
          p.rootScaleY = 0.98;
        } else if (t < 1.8) {
          const touch = Math.abs(Math.sin((t - 0.8) * Math.PI * 4));
          p.rootY = -touch * 6;
          p.rootRot = Math.sin((t - 0.8) * Math.PI * 4) * 0.06;
        } else if (t < 3.5) {
          const ease = Math.min(1, (t - 1.8) / 0.45);
          p.rootY = -4 * ease;
          p.rootScaleY = 1 + 0.045 * ease;
          p.rootRot = -0.04 * ease;
          p.expression = 'happy';
        }
        break;
      }

      case 'samba_showtime': {
        // Neymar — Samba Showtime (5.0s)
        // 0.0-1.0s: rapid stepovers -> 1.0-2.0s: rainbow flick hop -> 2.0-4.4s: Samba dance -> 4.4-5.0s: pose
        if (t < 1.0) {
          const weave = Math.sin(t * Math.PI * 4);
          p.rootX = weave * 10;
          p.rootY = -Math.abs(weave) * 6;
          p.rootRot = weave * 0.09;
        } else if (t < 2.0) {
          const flick = Math.sin(((t - 1.0) / 1.0) * Math.PI);
          p.rootY = -flick * 18;
          p.rootRot = -flick * 0.1;
          p.rootScaleY = 1 + flick * 0.08;
        } else if (t < 4.45) {
          const beat = (t - 2.0) * 9.5;
          const sway = Math.sin(beat);
          const bounce = Math.abs(sway);
          p.rootX = sway * 9;
          p.rootY = -bounce * 10;
          p.rootRot = sway * 0.11;
          p.rootScaleY = 1 + (bounce - 0.5) * 0.08;
          p.expression = 'happy';
        } else {
          p.rootRot = -0.07;
          p.rootScaleY = 1.04;
          p.expression = 'laugh';
        }
        break;
      }

      case 'football_freestyle': {
        const beat = t * 9.5;
        const hop = Math.abs(Math.sin(beat));
        p.rootX = Math.sin(beat * 0.5) * 6;
        p.rootY = -hop * 9;
        p.rootRot = Math.sin(beat) * 0.07;
        p.expression = 'happy';
        break;
      }

      case 'football_shot': {
        if (t < 0.25) {
          const k = t / 0.25;
          p.rootRot = -0.11 * k;
          p.rootScaleX = 1 - 0.05 * k;
          p.rootScaleY = 1 + 0.04 * k;
        } else if (t < 0.65) {
          const k = Math.sin(((t - 0.25) / 0.4) * Math.PI);
          p.rootRot = 0.13 * k;
          p.rootY = -k * 8;
          p.rootScaleX = 1 + 0.08 * k;
          p.rootScaleY = 1 - 0.06 * k;
        }
        break;
      }

      // =====================================================================
      // FLOOR SITTING, RESTING, ACROBATIC, GESTURES, EMOTIONS, BOARD & SOCIAL
      // =====================================================================
      case 'turning': {
        const w = Math.sin(Math.min(1, t / 0.24) * Math.PI);
        p.rootScaleX = 1 - w * 0.18;
        p.rootScaleY = 1 + w * 0.04;
        p.torsoRot = w * 0.07;
        break;
      }

      case 'sit_cross_legged':
      case 'sit_legs_extended':
      case 'sit_knees_raised': {
        const ease = Math.min(1, t / 0.45);
        const s = ease * ease * (3 - 2 * ease);
        p.rootY = s * 18;
        p.rootScaleY = 1 - s * 0.14 + breath * 0.015;
        p.rootScaleX = 1 + s * (anim === 'sit_cross_legged' ? 0.08 : 0.05);
        p.rootRot = anim === 'sit_legs_extended' ? -0.07 * s : Math.sin(this.globalTimeSec * 1.3) * 0.02;
        break;
      }

      case 'kneeling':
      case 'squatting': {
        const ease = Math.min(1, t / 0.35);
        p.rootY = ease * (anim === 'squatting' ? 20 : 15);
        p.rootScaleY = 1 - ease * (anim === 'squatting' ? 0.16 : 0.12) + breath * 0.015;
        p.rootScaleX = 1 + ease * 0.07;
        p.rootRot = anim === 'squatting' ? 0.06 * ease : 0.02 * ease;
        break;
      }

      case 'lying_back':
      case 'lying_side':
      case 'sleeping_floor': {
        const ease = Math.min(1, t / 0.55);
        const s = ease * ease * (3 - 2 * ease);
        // True horizontal resting posture on floor with slow breathing rise
        p.rootRot = s * (anim === 'lying_side' ? -1.42 : 1.48);
        p.rootY = s * 22;
        p.rootX = s * (anim === 'lying_side' ? -18 : 18);
        p.rootScaleY = 1 + Math.sin(this.globalTimeSec * 1.7) * 0.02;
        p.expression = anim === 'sleeping_floor' ? 'sleep' : 'neutral';
        break;
      }

      case 'forward_roll': {
        // 7-phase forward roll: crouch -> lower head -> compact curl -> forward roll -> foot contact -> stand up
        if (t < 0.2) {
          const k = t / 0.2;
          p.rootY = k * 14;
          p.rootScaleY = 1 - k * 0.18;
          p.rootScaleX = 1 + k * 0.12;
          p.rootRot = k * 0.18;
        } else if (t < 0.92) {
          const u = (t - 0.2) / 0.72;
          p.rootY = 18 - Math.sin(u * Math.PI) * 18;
          p.rootX = Math.sin(u * Math.PI) * 26;
          p.rootScaleX = 0.84;
          p.rootScaleY = 0.74; // Compact tucked curl
          p.rootRot = u * Math.PI * 2;
        } else {
          const u = Math.min(1, (t - 0.92) / 0.33);
          const recover = 1 - u;
          p.rootY = recover * 10;
          p.rootScaleY = 1 - recover * 0.1;
          p.rootScaleX = 1 + recover * 0.08;
        }
        break;
      }

      case 'side_roll':
      case 'tumbling': {
        const dur = anim === 'tumbling' ? 1.5 : 1.15;
        const u = Math.min(1, t / dur);
        const env = Math.sin(u * Math.PI);
        p.rootX = Math.sin(u * Math.PI * 2) * 24;
        p.rootY = -env * 16 + 12 * env;
        p.rootScaleX = 1 - env * 0.16;
        p.rootScaleY = 1 - env * 0.2;
        p.rootRot = u * Math.PI * (anim === 'tumbling' ? 4 : 2);
        break;
      }

      case 'crawling': {
        const crawl = Math.sin(t * 7.5);
        p.rootY = 20 + Math.abs(crawl) * 3;
        p.rootRot = 0.26 + crawl * 0.05;
        p.rootScaleY = 0.82;
        p.rootScaleX = 1.08;
        break;
      }

      case 'spin': {
        const u = Math.min(1, t / 1.1);
        const c = Math.cos(u * Math.PI * 2);
        p.rootScaleX = Math.abs(c) < 0.16 ? Math.sign(c || 1) * 0.16 : c;
        p.rootY = -Math.sin(u * Math.PI) * 18;
        p.expression = 'happy';
        break;
      }

      case 'stretching':
      case 'stretch_arms': {
        const env = Math.sin(Math.min(1, t / 1.8) * Math.PI);
        p.rootScaleY = 1 + env * 0.12;
        p.rootScaleX = 1 - env * 0.06;
        p.rootY = -env * 6;
        p.rootRot = Math.sin(t * 2.5) * 0.05 * env;
        break;
      }

      case 'stumble': {
        const u = Math.min(1, t / 1.25);
        if (u < 0.5) {
          p.rootRot = Math.sin(u * Math.PI * 3) * 0.22;
          p.rootX = u * 16;
          p.rootY = Math.sin(u * Math.PI) * 10;
          p.expression = 'shocked';
        } else {
          const rec = (u - 0.5) / 0.5;
          p.rootRot = (1 - rec) * 0.14;
          p.rootX = (1 - rec) * 16;
          p.rootScaleY = 1 - Math.sin(rec * Math.PI) * 0.08;
        }
        break;
      }

      case 'getting_up': {
        const u = Math.min(1, t / 0.65);
        const ease = 1 - Math.pow(1 - u, 3);
        p.rootY = (1 - ease) * 20;
        p.rootRot = (1 - ease) * 0.45;
        p.rootScaleY = 0.85 + ease * 0.15;
        break;
      }

      // Expressive Hand Gestures (remaining gestures not handled above)
      case 'raise_one_hand':
      case 'raise_both_hands': {
        const env = Math.sin(Math.min(1, t / 1.6) * Math.PI);
        p.rootY = -env * 5;
        p.rootScaleY = 1 + env * 0.05;
        p.rootRot = -0.05 * env;
        p.rightHand = { active: true, x: 26, y: -48 - env * 54, rot: -0.2, pose: 'hand_open' };
        if (anim === 'raise_both_hands') {
          p.leftHand = { active: true, x: -26, y: -48 - env * 54, rot: 0.2, pose: 'hand_open' };
        }
        p.expression = 'happy';
        break;
      }

      case 'cover_face':
      case 'scratch_head':
      case 'shrug':
      case 'cross_arms': {
        const env = Math.sin(Math.min(1, t / 1.8) * Math.PI);
        p.rootY = env * (anim === 'shrug' ? -4 : 5);
        p.rootScaleY = 1 + (anim === 'shrug' ? 0.05 : -0.05) * env;
        p.rootScaleX = 1 + (anim === 'cross_arms' ? 0.04 : 0) * env;
        p.rootRot = Math.sin(t * 4) * 0.05 * env;
        p.expression = anim === 'scratch_head' || anim === 'shrug' ? 'thinking' : 'neutral';
        break;
      }

      // Emotions
      case 'smiling':
      case 'excited': {
        const hop = anim === 'excited' ? Math.abs(Math.sin(t * 12)) * 10 : Math.sin(t * 3) * 2;
        p.rootY = -hop;
        p.rootScaleY = 1 + (anim === 'excited' ? 0.07 : 0.02);
        p.rootRot = Math.sin(t * 6) * (anim === 'excited' ? 0.08 : 0.02);
        p.expression = 'happy';
        break;
      }

      case 'laugh_stomach': {
        // Laughing while holding stomach: bent gently forward + rhythmic chuckle hops
        const chuckle = Math.sin(t * 17);
        p.rootY = 5 - Math.abs(chuckle) * 6;
        p.rootRot = 0.09 + chuckle * 0.05;
        p.rootScaleY = 0.94 + chuckle * 0.04;
        p.rootScaleX = 1.05;
        p.expression = 'laugh';
        break;
      }

      case 'sad':
      case 'disappointed':
      case 'tired': {
        const sigh = Math.sin(t * 2.2);
        p.rootY = 6 + sigh * 2;
        p.rootRot = 0.08;
        p.rootScaleY = 0.94 + sigh * 0.02;
        p.rootScaleX = 1.03;
        p.expression = anim === 'tired' ? 'sleep' : 'cry';
        break;
      }

      case 'confused':
      case 'embarrassed': {
        p.rootRot = anim === 'confused' ? -0.11 + Math.sin(t * 3) * 0.04 : Math.sin(t * 14) * 0.04;
        p.rootY = anim === 'embarrassed' ? 3 : 0;
        p.expression = anim === 'confused' ? 'thinking' : 'happy';
        break;
      }

      // Board-Game Interactions
      case 'holding_cards':
      case 'examining_cards':
      case 'drawing_card':
      case 'placing_card':
      case 'picking_token':
      case 'rolling_dice':
      case 'turn_thinking':
      case 'waiting_turn':
      case 'win_celebration':
      case 'lose_reaction': {
        if (anim === 'rolling_dice') {
          const shake = t < 0.7 ? Math.sin(t * 28) * 0.07 : 0;
          const toss = t >= 0.7 ? Math.sin(Math.min(1, (t - 0.7) / 0.5) * Math.PI) : 0;
          p.rootRot = shake + toss * 0.12;
          p.rootY = -toss * 8;
        } else if (anim === 'win_celebration') {
          const hop = Math.abs(Math.sin(t * 10));
          p.rootY = -hop * 14;
          p.rootRot = Math.sin(t * 10) * 0.09;
          p.expression = 'laugh';
        } else if (anim === 'lose_reaction') {
          p.rootY = 8;
          p.rootRot = 0.11;
          p.rootScaleY = 0.93;
          p.expression = 'cry';
        } else {
          p.rootRot = Math.sin(t * 3.5) * 0.05 + (anim === 'placing_card' ? 0.08 : 0);
          p.rootY = Math.sin(t * 4) * 2;
          p.expression = anim === 'turn_thinking' ? 'thinking' : 'neutral';
        }
        break;
      }

      // Social Interactions
      case 'handshake':
      case 'high_five':
      case 'friendly_hug':
      case 'fist_bump':
      case 'friendly_bow':
      case 'dance_together':
      case 'take_selfie':
      case 'point_at_player':
      case 'victory_together':
      case 'defeat_commiserate': {
        if (anim === 'friendly_bow') {
          const bow = Math.sin(Math.min(1, t / 1.8) * Math.PI);
          p.rootRot = bow * 0.24;
          p.rootY = bow * 8;
        } else if (anim === 'high_five' || anim === 'victory_together') {
          const jump = Math.abs(Math.sin(t * Math.PI * 2.5));
          p.rootY = -jump * 16;
          p.rootScaleY = 1 + jump * 0.08;
          p.expression = 'happy';
        } else if (anim === 'dance_together') {
          const beat = t * 9.5;
          p.rootX = Math.sin(beat) * 8;
          p.rootY = -Math.abs(Math.sin(beat)) * 10;
          p.rootRot = Math.sin(beat) * 0.1;
          p.expression = 'happy';
        } else if (anim === 'defeat_commiserate') {
          p.rootY = 6;
          p.rootRot = 0.09;
          p.rootScaleY = 0.94;
        } else {
          const pulse = Math.sin(t * 6) * 0.06;
          p.rootRot = pulse;
          p.rootY = -Math.abs(pulse) * 45;
          p.expression = 'happy';
        }
        break;
      }
    }

    return p;
  }
}
