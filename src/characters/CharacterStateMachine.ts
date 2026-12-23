import { AnimationName, CharacterStateName, EmoteName } from '@/multiplayer/PlayerState';

export interface StateTransitionContext {
  animation?: AnimationName;
  emote?: EmoteName | null;
  durationMs?: number;
  onComplete?: () => void;
  force?: boolean;
}

export interface StateChangeEvent {
  previousState: CharacterStateName;
  currentState: CharacterStateName;
  animation: AnimationName;
  emote: EmoteName | null;
}

const STATE_PRIORITY: Record<CharacterStateName, number> = {
  IDLE: 10,
  TALK: 14,
  GESTURE: 18,
  EMOTE: 20,
  INTERACT: 24,
  BOARD_GAME_INTERACTION: 26,
  SOCIAL_INTERACTION: 28,
  TURN: 29,
  WALK: 30,
  CRAWL: 31,
  RUN: 35,
  SIT_FLOOR: 38,
  SQUAT: 38,
  KNEEL: 38,
  LIE_DOWN: 39,
  SITTING: 40,
  SIT_CHAIR: 40,
  LAND: 45,
  JUMP: 50,
  ROLL: 55,
  SIGNATURE_ANIMATION: 56,
  SIT_DOWN: 60,
  STAND_UP: 60,
};

const DEFAULT_ANIMATION_FOR_STATE: Record<CharacterStateName, AnimationName> = {
  IDLE: 'idle',
  WALK: 'walking',
  RUN: 'running',
  TURN: 'turning',
  JUMP: 'jumping',
  LAND: 'landing',
  SIT_DOWN: 'sitting_down',
  SITTING: 'seated_idle',
  SIT_CHAIR: 'seated_idle',
  SIT_FLOOR: 'sit_cross_legged',
  SQUAT: 'squatting',
  KNEEL: 'kneeling',
  LIE_DOWN: 'lying_back',
  CRAWL: 'crawling',
  ROLL: 'forward_roll',
  STAND_UP: 'standing_up',
  TALK: 'talking',
  GESTURE: 'waving',
  EMOTE: 'happy',
  INTERACT: 'picking_up',
  SOCIAL_INTERACTION: 'handshake',
  BOARD_GAME_INTERACTION: 'holding_cards',
  SIGNATURE_ANIMATION: 'waving',
};

const NON_INTERRUPTIBLE_STATES = new Set<CharacterStateName>(['SIT_DOWN', 'STAND_UP', 'JUMP', 'ROLL']);
const FLOOR_POSTURE_STATES = new Set<CharacterStateName>(['SIT_FLOOR', 'SQUAT', 'KNEEL', 'LIE_DOWN']);
const CHAIR_SEATED_STATES = new Set<CharacterStateName>(['SIT_DOWN', 'SITTING', 'SIT_CHAIR']);

export class CharacterStateMachine {
  private _state: CharacterStateName = 'IDLE';
  private _animation: AnimationName = 'idle';
  private _emote: EmoteName | null = null;
  private _isSeatedContext = false;
  private _isSpeakingOverlay = false;

  private elapsedMs = 0;
  private timedDurationMs: number | null = null;
  private completionCallback: (() => void) | null = null;
  private listeners = new Set<(event: StateChangeEvent) => void>();

  public get state(): CharacterStateName {
    return this._state;
  }

  public get animation(): AnimationName {
    return this._animation;
  }

  public get emote(): EmoteName | null {
    return this._emote;
  }

  public get isSeated(): boolean {
    return this._isSeatedContext || CHAIR_SEATED_STATES.has(this._state);
  }

  public get isOnFloor(): boolean {
    return FLOOR_POSTURE_STATES.has(this._state) || this._state === 'CRAWL';
  }

  public get isSpeaking(): boolean {
    return this._isSpeakingOverlay || this._state === 'TALK';
  }

  public get durationMs(): number | null { return this.timedDurationMs; }

  public get stateElapsedMs(): number {
    return this.elapsedMs;
  }

  public canMove(): boolean {
    if (this._isSeatedContext) return false;
    return (
      !CHAIR_SEATED_STATES.has(this._state) &&
      !FLOOR_POSTURE_STATES.has(this._state) &&
      this._state !== 'STAND_UP' &&
      this._state !== 'ROLL'
    );
  }

  public canJump(): boolean {
    if (this._isSeatedContext || this.isOnFloor) return false;
    return !NON_INTERRUPTIBLE_STATES.has(this._state);
  }

  public isInterruptible(): boolean {
    return !NON_INTERRUPTIBLE_STATES.has(this._state);
  }

  public canTransitionTo(next: CharacterStateName, force = false): boolean {
    if (force) return true;

    // Chair-seated states block locomotion/jump until STAND_UP completes
    if (
      this._isSeatedContext &&
      (next === 'WALK' || next === 'RUN' || next === 'JUMP' || next === 'ROLL' || next === 'CRAWL')
    ) {
      return false;
    }

    // Non-interruptible transitions must reach their natural successor
    if (this._state === 'JUMP') return next === 'LAND' || next === 'IDLE';
    if (this._state === 'SIT_DOWN') return next === 'SITTING' || next === 'SIT_CHAIR';
    if (this._state === 'STAND_UP') return next === 'IDLE';
    if (this._state === 'ROLL') return next === 'IDLE' || next === 'WALK';

    return true;
  }

  public getPriority(state: CharacterStateName = this._state): number {
    return STATE_PRIORITY[state];
  }

  public transition(next: CharacterStateName, ctx: StateTransitionContext = {}): boolean {
    if (!this.canTransitionTo(next, ctx.force)) {
      return false;
    }

    const previousState = this._state;
    const nextAnim = ctx.animation ?? DEFAULT_ANIMATION_FOR_STATE[next];
    const isEmoteLike =
      next === 'EMOTE' ||
      next === 'GESTURE' ||
      next === 'SOCIAL_INTERACTION' ||
      next === 'BOARD_GAME_INTERACTION' ||
      next === 'SIGNATURE_ANIMATION';
    const nextEmote = isEmoteLike ? (ctx.emote ?? (nextAnim as EmoteName)) : null;

    if (
      previousState === next &&
      this._animation === nextAnim &&
      this._emote === nextEmote &&
      !ctx.force
    ) {
      return true;
    }

    this._state = next;
    this._animation = nextAnim;
    this._emote = nextEmote;
    this.elapsedMs = 0;
    this.timedDurationMs = ctx.durationMs ?? null;
    this.completionCallback = ctx.onComplete ?? null;

    if (CHAIR_SEATED_STATES.has(next)) {
      this._isSeatedContext = true;
    } else if (next === 'IDLE' || next === 'WALK' || next === 'RUN' || next === 'JUMP') {
      this._isSeatedContext = false;
    }

    this.notify({
      previousState,
      currentState: this._state,
      animation: this._animation,
      emote: this._emote,
    });

    return true;
  }

  /**
   * Cancel any interruptible emote/gesture/posture (bound to X key).
   */
  public cancelInterruptible(): boolean {
    if (!this.isInterruptible()) return false;
    if (this._state === 'IDLE' || this._state === 'SITTING' || this._state === 'SIT_CHAIR') {
      return false;
    }
    this.timedDurationMs = null;
    this.completionCallback = null;
    if (this._isSeatedContext) {
      return this.transition('SITTING', { animation: 'seated_idle', force: true });
    }
    if (FLOOR_POSTURE_STATES.has(this._state)) {
      return this.transition('STAND_UP', { animation: 'standing_up', durationMs: 360, force: true });
    }
    return this.transition('IDLE', { animation: 'idle', force: true });
  }

  public setSpeakingOverlay(speaking: boolean): void {
    this._isSpeakingOverlay = speaking;
    if (speaking && this._state === 'IDLE') {
      this.transition('TALK', { animation: 'talking' });
    } else if (!speaking && this._state === 'TALK') {
      this.transition(this._isSeatedContext ? 'SITTING' : 'IDLE', { force: true });
    }
  }

  public update(deltaMs: number): void {
    this.elapsedMs += deltaMs;

    if (this.timedDurationMs !== null && this.elapsedMs >= this.timedDurationMs) {
      const cb = this.completionCallback;
      this.timedDurationMs = null;
      this.completionCallback = null;

      if (this._state === 'SIT_DOWN') {
        this._isSeatedContext = true;
        this.transition('SITTING', { animation: 'seated_idle', force: true });
      } else if (this._state === 'STAND_UP' || this._state === 'LAND' || this._state === 'JUMP' || this._state === 'ROLL') {
        this._isSeatedContext = false;
        this.transition('IDLE', { animation: 'idle', force: true });
      } else if (
        this._state === 'EMOTE' ||
        this._state === 'TURN' ||
        this._state === 'GESTURE' ||
        this._state === 'INTERACT' ||
        this._state === 'TALK' ||
        this._state === 'SOCIAL_INTERACTION' ||
        this._state === 'BOARD_GAME_INTERACTION' ||
        this._state === 'SIGNATURE_ANIMATION'
      ) {
        const returnState: CharacterStateName = this._isSeatedContext ? 'SITTING' : 'IDLE';
        const returnAnim: AnimationName = this._isSeatedContext ? 'seated_idle' : 'idle';
        this.transition(returnState, { animation: returnAnim, force: true });
      }

      if (cb) cb();
    }
  }

  public reset(): void {
    this._isSeatedContext = false;
    this._isSpeakingOverlay = false;
    this.timedDurationMs = null;
    this.completionCallback = null;
    this.transition('IDLE', { animation: 'idle', force: true });
  }

  public onStateChange(listener: (event: StateChangeEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify(event: StateChangeEvent): void {
    this.listeners.forEach((fn) => fn(event));
  }
}
