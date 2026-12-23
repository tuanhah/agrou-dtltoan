import { TimeOfDayPhase } from './EnvironmentLayers';

export interface RGB {
  r: number;
  g: number;
  b: number;
}

export interface EnvironmentLightingState {
  skyTop: RGB;
  skyBottom: RGB;
  ambientColor: RGB;
  ambientAlpha: number;
  moonAlpha: number;
  sunAlpha: number;
  starsAlpha: number;
  windowGlowAlpha: number;
  campfireGlowAlpha: number;
  fogAlpha: number;
  fireflyIntensity: number;
  sunRayAlpha: number;
  shadowOffsetX: number;
  shadowAlpha: number;
  /** Weight (0..1) of the dedicated hand-painted nighttime village illustration */
  nightBaseAlpha: number;
  /** Weight (0..1) of the dedicated hand-painted dawn/sunrise village illustration */
  dawnBaseAlpha: number;
}

const PRESETS: Record<TimeOfDayPhase, EnvironmentLightingState> = {
  day: {
    skyTop: { r: 86, g: 171, b: 229 },
    skyBottom: { r: 194, g: 233, b: 251 },
    ambientColor: { r: 255, g: 244, b: 214 },
    ambientAlpha: 0.04,
    moonAlpha: 0,
    sunAlpha: 1,
    starsAlpha: 0,
    windowGlowAlpha: 0.05,
    campfireGlowAlpha: 0.25,
    fogAlpha: 0.06,
    fireflyIntensity: 0,
    sunRayAlpha: 0.28,
    shadowOffsetX: 6,
    shadowAlpha: 0.34,
    nightBaseAlpha: 0,
    dawnBaseAlpha: 0,
  },
  sunset: {
    skyTop: { r: 109, g: 64, b: 128 },
    skyBottom: { r: 245, g: 148, b: 84 },
    ambientColor: { r: 185, g: 82, b: 48 },
    ambientAlpha: 0.12,
    moonAlpha: 0.25,
    sunAlpha: 0.65,
    starsAlpha: 0.22,
    windowGlowAlpha: 0.65,
    campfireGlowAlpha: 0.72,
    fogAlpha: 0.14,
    fireflyIntensity: 0.32,
    sunRayAlpha: 0.2,
    shadowOffsetX: 12,
    shadowAlpha: 0.38,
    nightBaseAlpha: 0,
    dawnBaseAlpha: 0.95,
  },
  night: {
    skyTop: { r: 13, g: 21, b: 51 },
    skyBottom: { r: 42, g: 37, b: 88 },
    ambientColor: { r: 24, g: 26, b: 68 },
    ambientAlpha: 0.14,
    moonAlpha: 1,
    sunAlpha: 0,
    starsAlpha: 0.95,
    windowGlowAlpha: 0.96,
    campfireGlowAlpha: 1.0,
    fogAlpha: 0.34,
    fireflyIntensity: 1.0,
    sunRayAlpha: 0,
    shadowOffsetX: -5,
    shadowAlpha: 0.45,
    nightBaseAlpha: 1,
    dawnBaseAlpha: 0,
  },
  dawn: {
    skyTop: { r: 86, g: 92, b: 158 },
    skyBottom: { r: 251, g: 176, b: 138 },
    ambientColor: { r: 245, g: 162, b: 124 },
    ambientAlpha: 0.08,
    moonAlpha: 0.3,
    sunAlpha: 0.85,
    starsAlpha: 0.2,
    windowGlowAlpha: 0.35,
    campfireGlowAlpha: 0.45,
    fogAlpha: 0.26,
    fireflyIntensity: 0.12,
    sunRayAlpha: 0.34,
    shadowOffsetX: -10,
    shadowAlpha: 0.32,
    nightBaseAlpha: 0,
    dawnBaseAlpha: 1,
  },
};

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerpRgb(a: RGB, b: RGB, t: number): RGB {
  return {
    r: Math.round(lerp(a.r, b.r, t)),
    g: Math.round(lerp(a.g, b.g, t)),
    b: Math.round(lerp(a.b, b.b, t)),
  };
}

export function rgbToHex(c: RGB): number {
  return ((c.r & 255) << 16) | ((c.g & 255) << 8) | (c.b & 255);
}

export function cloneLightingState(s: EnvironmentLightingState): EnvironmentLightingState {
  return {
    ...s,
    skyTop: { ...s.skyTop },
    skyBottom: { ...s.skyBottom },
    ambientColor: { ...s.ambientColor },
  };
}

/**
 * Reusable smooth Day / Sunset / Night / Dawn environmental state controller.
 * Avoids abrupt visual snaps when transitioning between Daytime, Nighttime, and Dawn
 * on the shared village layout while keeping every world coordinate identical.
 */
export class DayNightController {
  private currentPhase: TimeOfDayPhase = 'day';
  private targetPhase: TimeOfDayPhase = 'day';
  private fromState: EnvironmentLightingState = cloneLightingState(PRESETS.day);
  private currentState: EnvironmentLightingState = cloneLightingState(PRESETS.day);
  private transitionElapsedMs = 0;
  private transitionDurationMs = 1400;
  private isTransitioning = false;

  // Developer-tunable lighting multipliers
  public ambientScale = 1.0;
  public campfireScale = 1.0;
  public fogScale = 1.0;

  public getPhase(): TimeOfDayPhase {
    return this.targetPhase;
  }

  public getState(): Readonly<EnvironmentLightingState> {
    return this.currentState;
  }

  public setPhaseImmediate(phase: TimeOfDayPhase): void {
    this.currentPhase = phase;
    this.targetPhase = phase;
    this.fromState = cloneLightingState(PRESETS[phase]);
    this.currentState = cloneLightingState(PRESETS[phase]);
    this.isTransitioning = false;
    this.transitionElapsedMs = this.transitionDurationMs;
  }

  public transitionTo(phase: TimeOfDayPhase, durationMs = 1500): void {
    if (this.targetPhase === phase && !this.isTransitioning) return;
    this.fromState = cloneLightingState(this.currentState);
    this.currentPhase = this.targetPhase;
    this.targetPhase = phase;
    this.transitionDurationMs = Math.max(120, durationMs);
    this.transitionElapsedMs = 0;
    this.isTransitioning = true;
  }

  public update(deltaMs: number): EnvironmentLightingState {
    if (this.isTransitioning) {
      this.transitionElapsedMs += deltaMs;
      const rawT = Math.min(1, this.transitionElapsedMs / this.transitionDurationMs);
      const t = rawT * rawT * (3 - 2 * rawT); // smoothstep easing
      const target = PRESETS[this.targetPhase];

      this.currentState = {
        skyTop: lerpRgb(this.fromState.skyTop, target.skyTop, t),
        skyBottom: lerpRgb(this.fromState.skyBottom, target.skyBottom, t),
        ambientColor: lerpRgb(this.fromState.ambientColor, target.ambientColor, t),
        ambientAlpha: lerp(this.fromState.ambientAlpha, target.ambientAlpha, t),
        moonAlpha: lerp(this.fromState.moonAlpha, target.moonAlpha, t),
        sunAlpha: lerp(this.fromState.sunAlpha, target.sunAlpha, t),
        starsAlpha: lerp(this.fromState.starsAlpha, target.starsAlpha, t),
        windowGlowAlpha: lerp(this.fromState.windowGlowAlpha, target.windowGlowAlpha, t),
        campfireGlowAlpha: lerp(this.fromState.campfireGlowAlpha, target.campfireGlowAlpha, t),
        fogAlpha: lerp(this.fromState.fogAlpha, target.fogAlpha, t),
        fireflyIntensity: lerp(this.fromState.fireflyIntensity, target.fireflyIntensity, t),
        sunRayAlpha: lerp(this.fromState.sunRayAlpha, target.sunRayAlpha, t),
        shadowOffsetX: lerp(this.fromState.shadowOffsetX, target.shadowOffsetX, t),
        shadowAlpha: lerp(this.fromState.shadowAlpha, target.shadowAlpha, t),
        nightBaseAlpha: lerp(this.fromState.nightBaseAlpha, target.nightBaseAlpha, t),
        dawnBaseAlpha: lerp(this.fromState.dawnBaseAlpha, target.dawnBaseAlpha, t),
      };

      if (rawT >= 1) {
        this.isTransitioning = false;
        this.currentPhase = this.targetPhase;
      }
    }

    return {
      ...this.currentState,
      ambientAlpha: Math.min(0.85, this.currentState.ambientAlpha * this.ambientScale),
      campfireGlowAlpha: Math.min(1.4, this.currentState.campfireGlowAlpha * this.campfireScale),
      fogAlpha: Math.min(0.8, this.currentState.fogAlpha * this.fogScale),
    };
  }
}
