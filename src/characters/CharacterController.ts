import Phaser from 'phaser';
import { EmoteName } from '@/multiplayer/PlayerState';
import { Character } from './Character';
import { ActionBarSlot, EmoteDispatcher } from './EmoteDispatcher';
import { UNIVERSAL_MODE_ONLY } from './UniversalAnimationLibrary';
import {
  normalizeInput,
  ObstacleEllipse,
  resolveCollision,
  RoomBounds,
  vectorToDirection8,
} from './MovementMath';
import { findWalkPath, Point } from './WalkPath';

export type { ObstacleEllipse, RoomBounds };
export { normalizeInput, resolveCollision, vectorToDirection8 };

export interface MovementConfig {
  walkSpeed: number;
  runSpeed: number;
  acceleration: number;
  deceleration: number;
  characterRadius: number;
}

export const DEFAULT_MOVEMENT_CONFIG: MovementConfig = {
  walkSpeed: 112,
  runSpeed: 218,
  acceleration: 1080,
  deceleration: 1280,
  characterRadius: 20,
};

export const EMOTE_KEY_BINDINGS: Record<string, EmoteName> = {
  ONE: 'waving',
  TWO: 'hand_heart',
  THREE: 'thumbs_up',
  FOUR: 'thumbs_down',
  FIVE: 'pointing',
  SIX: 'thinking',
  SEVEN: 'shocked',
  EIGHT: 'laughing',
  NINE: 'crying',
  ZERO: 'clapping',
};

export interface ControllerCallbacks {
  onInteractPressed?: () => void;
  onEmoteWheelPressed?: () => void;
  onCancelEmotePressed?: () => void;
  /** A touch wants to move a character that sits. */
  onStandUpNeeded?: () => void;
  onFootstepDust?: (x: number, y: number, isRunning: boolean) => void;
}

/**
 * Frame-rate-independent 8-directional character controller with smooth
 * acceleration/deceleration, collision sliding, jump, interact, and emote hotkeys.
 */
export class CharacterController {
  public readonly character: Character;
  public readonly config: MovementConfig;
  public vx = 0;
  public vy = 0;

  private bounds: RoomBounds;
  private obstacles: ObstacleEllipse[];
  private callbacks: ControllerCallbacks;

  private keys?: {
    W: Phaser.Input.Keyboard.Key;
    A: Phaser.Input.Keyboard.Key;
    S: Phaser.Input.Keyboard.Key;
    D: Phaser.Input.Keyboard.Key;
    UP: Phaser.Input.Keyboard.Key;
    DOWN: Phaser.Input.Keyboard.Key;
    LEFT: Phaser.Input.Keyboard.Key;
    RIGHT: Phaser.Input.Keyboard.Key;
    SHIFT: Phaser.Input.Keyboard.Key;
    SPACE: Phaser.Input.Keyboard.Key;
    E: Phaser.Input.Keyboard.Key;
    Q: Phaser.Input.Keyboard.Key;
    R: Phaser.Input.Keyboard.Key;
    T: Phaser.Input.Keyboard.Key;
    B: Phaser.Input.Keyboard.Key;
    X: Phaser.Input.Keyboard.Key;
  };
  private emoteKeys: Array<{ key: Phaser.Input.Keyboard.Key; slot: Exclude<ActionBarSlot, 'Q'>; emote: EmoteName }> = [];
  private dustTimerMs = 0;
  private keyboardBound = false;
  /** Seat-locked rounds: no walking, running, jumping or stand-up; seated emotes still allowed. */
  private locomotionLocked = false;
  private stick: { x: number; y: number; run: boolean } | null = null;
  private walk: { to: Point; path: Point[] | null; stuckMs: number; onArrive?: () => void } | null = null;

  constructor(
    character: Character,
    bounds: RoomBounds,
    obstacles: ObstacleEllipse[],
    callbacks: ControllerCallbacks = {},
    config: Partial<MovementConfig> = {}
  ) {
    this.character = character;
    this.bounds = bounds;
    this.obstacles = obstacles;
    this.callbacks = callbacks;
    this.config = { ...DEFAULT_MOVEMENT_CONFIG, ...config };
  }

  public setNavigationConstraints(bounds: RoomBounds, obstacles: ObstacleEllipse[]): void {
    this.bounds = bounds;
    this.obstacles = obstacles;
  }

  public setLocomotionLocked(locked: boolean): void {
    if (locked && !this.locomotionLocked) {
      this.vx = 0;
      this.vy = 0;
      this.character.previewLocomotion = false;
      this.stick = null;
      this.walk = null;
    }
    this.locomotionLocked = locked;
  }

  public isLocomotionLocked(): boolean {
    return this.locomotionLocked;
  }

  public bindKeyboard(scene: Phaser.Scene): void {
    const kb = scene.input.keyboard;
    if (!kb || this.keyboardBound) return;
    this.keyboardBound = true;

    this.keys = {
      W: kb.addKey(Phaser.Input.Keyboard.KeyCodes.W, false),
      A: kb.addKey(Phaser.Input.Keyboard.KeyCodes.A, false),
      S: kb.addKey(Phaser.Input.Keyboard.KeyCodes.S, false),
      D: kb.addKey(Phaser.Input.Keyboard.KeyCodes.D, false),
      UP: kb.addKey(Phaser.Input.Keyboard.KeyCodes.UP, false),
      DOWN: kb.addKey(Phaser.Input.Keyboard.KeyCodes.DOWN, false),
      LEFT: kb.addKey(Phaser.Input.Keyboard.KeyCodes.LEFT, false),
      RIGHT: kb.addKey(Phaser.Input.Keyboard.KeyCodes.RIGHT, false),
      SHIFT: kb.addKey(Phaser.Input.Keyboard.KeyCodes.SHIFT, false),
      SPACE: kb.addKey(Phaser.Input.Keyboard.KeyCodes.SPACE, false),
      E: kb.addKey(Phaser.Input.Keyboard.KeyCodes.E, false),
      Q: kb.addKey(Phaser.Input.Keyboard.KeyCodes.Q, false),
      R: kb.addKey(Phaser.Input.Keyboard.KeyCodes.R, false),
      T: kb.addKey(Phaser.Input.Keyboard.KeyCodes.T, false),
      B: kb.addKey(Phaser.Input.Keyboard.KeyCodes.B, false),
      X: kb.addKey(Phaser.Input.Keyboard.KeyCodes.X, false),
    };

    const keyCodeMap: Record<string, number> = {
      ONE: Phaser.Input.Keyboard.KeyCodes.ONE,
      TWO: Phaser.Input.Keyboard.KeyCodes.TWO,
      THREE: Phaser.Input.Keyboard.KeyCodes.THREE,
      FOUR: Phaser.Input.Keyboard.KeyCodes.FOUR,
      FIVE: Phaser.Input.Keyboard.KeyCodes.FIVE,
      SIX: Phaser.Input.Keyboard.KeyCodes.SIX,
      SEVEN: Phaser.Input.Keyboard.KeyCodes.SEVEN,
      EIGHT: Phaser.Input.Keyboard.KeyCodes.EIGHT,
      NINE: Phaser.Input.Keyboard.KeyCodes.NINE,
      ZERO: Phaser.Input.Keyboard.KeyCodes.ZERO,
    };

    const slotByKeyName: Record<string, Exclude<ActionBarSlot, 'Q'>> = {
      ONE: '1',
      TWO: '2',
      THREE: '3',
      FOUR: '4',
      FIVE: '5',
      SIX: '6',
      SEVEN: '7',
      EIGHT: '8',
      NINE: '9',
      ZERO: '0',
    };

    for (const [keyName, emote] of Object.entries(EMOTE_KEY_BINDINGS)) {
      const keyObj = kb.addKey(keyCodeMap[keyName], false);
      this.emoteKeys.push({ key: keyObj, slot: slotByKeyName[keyName], emote });
    }
  }

  private isTypingInInput(): boolean {
    const el = document.activeElement;
    return el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement;
  }

  /** The on-screen stick; null when the finger is lifted. */
  public setStick(stick: { x: number; y: number; run: boolean } | null): void {
    this.stick = this.locomotionLocked ? null : stick;
    if (this.stick) this.walk = null;
  }

  /** Walks around obstacles to a tapped place. */
  public walkTo(to: Point, onArrive?: () => void): void {
    if (!this.locomotionLocked) this.walk = { to, path: null, stuckMs: 0, onArrive };
  }

  public cancelWalk(): void {
    this.walk = null;
  }

  /** One step of the stick or of a tapped walk; false when neither is in use. */
  private stepTouch(deltaMs: number): boolean {
    if (!this.stick && !this.walk) return false;
    const sm = this.character.stateMachine;
    if (sm.isSeated || sm.isOnFloor) this.callbacks.onStandUpNeeded?.();
    if (!sm.canMove() || this.character.isAligningSeat) {
      this.stepMovement(deltaMs, 0, 0, false);
      return true;
    }
    if (this.stick) {
      this.stepMovement(deltaMs, this.stick.x, this.stick.y, this.stick.run);
      return true;
    }
    const walk = this.walk!;
    const { x, y } = this.character;
    walk.path ??= findWalkPath({ x, y }, walk.to, this.bounds, this.obstacles, this.config.characterRadius);
    while (walk.path.length && Math.hypot(walk.path[0].x - x, walk.path[0].y - y) < 10) walk.path.shift();
    const next = walk.path[0];
    if (!next || walk.stuckMs > 500) {
      this.walk = null;
      this.stepMovement(deltaMs, 0, 0, false);
      walk.onArrive?.();
      return true;
    }
    const last = walk.path[walk.path.length - 1];
    const run = walk.path.length > 1 || Math.hypot(last.x - x, last.y - y) > 130;
    // The ground is seen at an angle: steps up and down the screen are shorter
    this.stepMovement(deltaMs, next.x - x, (next.y - y) / 0.46, run);
    walk.stuckMs = Math.hypot(this.character.x - x, this.character.y - y) < 0.2 ? walk.stuckMs + deltaMs : 0;
    return true;
  }

  public updateFromKeyboard(deltaMs: number): void {
    if (this.stepTouch(deltaMs)) return;
    if (!this.keys) return;
    if (this.isTypingInInput()) {
      this.stepMovement(deltaMs, 0, 0, false);
      return;
    }

    const locked = this.locomotionLocked;
    if (Phaser.Input.Keyboard.JustDown(this.keys.E) && !locked) {
      this.callbacks.onInteractPressed?.();
    }

    if (Phaser.Input.Keyboard.JustDown(this.keys.SPACE) && !locked) {
      this.character.startJump();
    }

    if (!UNIVERSAL_MODE_ONLY && Phaser.Input.Keyboard.JustDown(this.keys.Q)) {
      EmoteDispatcher.dispatchSlot(this.character, 'Q');
    }

    if (!UNIVERSAL_MODE_ONLY && Phaser.Input.Keyboard.JustDown(this.keys.R)) {
      this.character.triggerSecondaryAction();
    }

    if (Phaser.Input.Keyboard.JustDown(this.keys.B)) {
      this.callbacks.onEmoteWheelPressed?.();
    }

    if (Phaser.Input.Keyboard.JustDown(this.keys.X)) {
      this.character.cancelEmote();
      this.callbacks.onCancelEmotePressed?.();
    }

    if (!UNIVERSAL_MODE_ONLY && Phaser.Input.Keyboard.JustDown(this.keys.T)) {
      this.character.triggerTertiaryAction();
    }

    for (const binding of this.emoteKeys) {
      if (Phaser.Input.Keyboard.JustDown(binding.key)) {
        EmoteDispatcher.dispatchSlot(this.character, binding.slot);
      }
    }

    let ix = 0;
    let iy = 0;
    if (this.keys.A.isDown || this.keys.LEFT.isDown) ix -= 1;
    if (this.keys.D.isDown || this.keys.RIGHT.isDown) ix += 1;
    if (this.keys.W.isDown || this.keys.UP.isDown) iy -= 1;
    if (this.keys.S.isDown || this.keys.DOWN.isDown) iy += 1;

    if (locked) {
      this.stepMovement(deltaMs, 0, 0, false);
      return;
    }
    const isRunning = this.keys.SHIFT.isDown;
    this.stepMovement(deltaMs, ix, iy, isRunning);
  }

  /**
   * Reusable movement step usable by both keyboard input and AI/simulated players.
   */
  public stepMovement(deltaMs: number, inputX: number, inputY: number, isRunning: boolean): void {
    const dt = Math.min(deltaMs, 50) / 1000;
    const sm = this.character.stateMachine;
    if(this.character.animationPaused)return;
    if (this.character.isAligningSeat) {
      this.vx = 0; this.vy = 0;
      this.character.updateCharacter(deltaMs, 0.5);
      return;
    }

    if (!sm.canMove()) {
      this.vx = 0;
      this.vy = 0;
      this.character.updateCharacter(deltaMs, 0);
      return;
    }

    const { nx, ny, magnitude } = normalizeInput(inputX, inputY);
    if (magnitude > 0) this.character.previewLocomotion = false;
    if (this.character.previewLocomotion && magnitude === 0) {
      this.vx = 0; this.vy = 0;
      this.character.updateCharacter(deltaMs, isRunning ? 1 : 0.65);
      return;
    }
    const maxSpeed = isRunning ? this.config.runSpeed : this.config.walkSpeed;

    if (magnitude > 0) {
      const targetVx = nx * maxSpeed;
      const targetVy = ny * maxSpeed * 0.46; // Project the ground plane into the camera view.
      const accelStep = this.config.acceleration * dt;
      this.vx = moveToward(this.vx, targetVx, accelStep);
      this.vy = moveToward(this.vy, targetVy, accelStep);

      const newDir = vectorToDirection8(nx, ny, this.character.direction);
      if (newDir !== this.character.direction) {
        this.character.setDirection(newDir);
      }
    } else {
      const decelStep = this.config.deceleration * dt;
      this.vx = moveToward(this.vx, 0, decelStep);
      this.vy = moveToward(this.vy, 0, decelStep);
    }

    let speed = Math.hypot(this.vx, this.vy);
    let speedRatio = Math.min(1, speed / this.config.runSpeed);

    if (speed > 4) {
      const nextX = this.character.x + this.vx * dt;
      const nextY = this.character.y + this.vy * dt;
      const resolved = resolveCollision(
        nextX,
        nextY,
        this.bounds,
        this.obstacles,
        this.config.characterRadius
      );
      this.character.setPosition(resolved.x, resolved.y);
      // Drive gait from resolved displacement, including obstacle and wall stops.
      speed = Math.hypot(resolved.x - (nextX - this.vx * dt), resolved.y - (nextY - this.vy * dt)) / Math.max(dt, 0.001);
      speedRatio = Math.min(1, speed / this.config.runSpeed);

      // Locomotion state transition (do not override JUMP)
      if (sm.state !== 'JUMP') {
        const desiredState = speed < 2 ? 'IDLE' : isRunning && Math.hypot(this.vx,this.vy/.46) > this.config.walkSpeed * 0.9 ? 'RUN' : 'WALK';
        sm.transition(desiredState);
      }

      // Footstep dust VFX timer (only when grounded)
      if (this.character.jumpZ <= 0.1) {
        this.dustTimerMs += deltaMs;
        const interval = isRunning ? 130 : 280;
        if (this.dustTimerMs >= interval) {
          this.dustTimerMs = 0;
          this.callbacks.onFootstepDust?.(this.character.x, this.character.y, isRunning);
        }
      }
    } else {
      this.vx = 0;
      this.vy = 0;
      if (sm.state === 'WALK' || sm.state === 'RUN') {
        sm.transition('IDLE');
      }
    }

    this.character.updateCharacter(deltaMs, speedRatio);
  }
}

function moveToward(current: number, target: number, maxDelta: number): number {
  if (Math.abs(target - current) <= maxDelta) return target;
  return current + Math.sign(target - current) * maxDelta;
}
