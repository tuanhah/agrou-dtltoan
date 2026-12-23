import { AnimationName } from '@/multiplayer/PlayerState';

export type AnimationEventMarkerName =
  | 'foot_contact'
  | 'head_contact'
  | 'ball_release'
  | 'ball_capture'
  | 'hand_grab'
  | 'hand_release'
  | 'clap_contact'
  | 'trophy_lift'
  | 'vfx_start'
  | 'sound_start'
  | 'animation_complete';

export interface AnimationEventMarker {
  timeSec: number;
  event: AnimationEventMarkerName;
}

export interface FiredAnimationEvent {
  animation: AnimationName;
  event: AnimationEventMarkerName;
  timeSec: number;
}

/**
 * Authoritative timeline markers synchronizing props, foot/head contacts,
 * hand grabs, claps, VFX, and audio directly to body animation timestamps
 * (works accurately even in 0.25x slow-motion or frame-stepping!).
 */
export const ANIMATION_EVENT_TIMELINES: Partial<Record<AnimationName, readonly AnimationEventMarker[]>> = {
  siuuu_celebration: [
    { timeSec: 0.25, event: 'foot_contact' },
    { timeSec: 0.55, event: 'foot_contact' },
    { timeSec: 1.45, event: 'head_contact' },
    { timeSec: 1.45, event: 'ball_release' },
    { timeSec: 1.95, event: 'foot_contact' },
    { timeSec: 2.45, event: 'foot_contact' },
    { timeSec: 2.8, event: 'foot_contact' },
    { timeSec: 3.85, event: 'foot_contact' },
    { timeSec: 3.85, event: 'vfx_start' },
    { timeSec: 3.85, event: 'sound_start' },
    { timeSec: 5.95, event: 'animation_complete' },
  ],
  m10_trophy_celebration: [
    { timeSec: 0.2, event: 'hand_grab' },
    { timeSec: 0.9, event: 'trophy_lift' },
    { timeSec: 1.15, event: 'vfx_start' },
    { timeSec: 2.95, event: 'hand_release' },
    { timeSec: 3.15, event: 'animation_complete' },
  ],
  m10_soft_cry: [
    { timeSec: 1.2, event: 'hand_grab' },
    { timeSec: 2.1, event: 'vfx_start' },
    { timeSec: 2.6, event: 'hand_release' },
    { timeSec: 3.95, event: 'animation_complete' },
  ],
  skyward_tribute: [
    { timeSec: 0.8, event: 'ball_capture' },
    { timeSec: 1.05, event: 'foot_contact' },
    { timeSec: 1.3, event: 'foot_contact' },
    { timeSec: 1.55, event: 'foot_contact' },
    { timeSec: 1.85, event: 'vfx_start' },
    { timeSec: 3.95, event: 'animation_complete' },
  ],
  neymar_rainbow_flick: [
    { timeSec: 0.5, event: 'ball_capture' },
    { timeSec: 1.25, event: 'foot_contact' },
    { timeSec: 1.3, event: 'ball_release' },
    { timeSec: 2.6, event: 'ball_capture' },
    { timeSec: 3.4, event: 'foot_contact' },
    { timeSec: 4.95, event: 'animation_complete' },
  ],
  clapping: [
    { timeSec: 0.45, event: 'clap_contact' },
    { timeSec: 0.75, event: 'clap_contact' },
    { timeSec: 1.05, event: 'clap_contact' },
    { timeSec: 1.35, event: 'clap_contact' },
    { timeSec: 1.96, event: 'animation_complete' },
  ],
  football_shot: [
    { timeSec: 0.24, event: 'foot_contact' },
    { timeSec: 0.25, event: 'ball_release' },
    { timeSec: 0.25, event: 'sound_start' },
    { timeSec: 1.28, event: 'animation_complete' },
  ],
  waving: [
    { timeSec: 0.48, event: 'vfx_start' },
    { timeSec: 1.78, event: 'animation_complete' },
  ],
  hand_heart: [
    { timeSec: 0.85, event: 'vfx_start' },
    { timeSec: 1.96, event: 'animation_complete' },
  ],
  thumbs_up: [
    { timeSec: 0.45, event: 'vfx_start' },
    { timeSec: 1.48, event: 'animation_complete' },
  ],
  thumbs_down: [
    { timeSec: 0.45, event: 'vfx_start' },
    { timeSec: 1.48, event: 'animation_complete' },
  ],
  laughing: [
    { timeSec: 0.45, event: 'vfx_start' },
    { timeSec: 2.46, event: 'animation_complete' },
  ],
  celebrating: [
    { timeSec: 0.35, event: 'vfx_start' },
    { timeSec: 0.9, event: 'foot_contact' },
    { timeSec: 1.96, event: 'animation_complete' },
  ],
  angry: [
    { timeSec: 0.9, event: 'foot_contact' },
    { timeSec: 1.18, event: 'foot_contact' },
    { timeSec: 0.45, event: 'vfx_start' },
    { timeSec: 1.96, event: 'animation_complete' },
  ],
  crying: [
    { timeSec: 0.65, event: 'vfx_start' },
    { timeSec: 2.96, event: 'animation_complete' },
  ],
  thinking: [
    { timeSec: 0.75, event: 'vfx_start' },
    { timeSec: 2.46, event: 'animation_complete' },
  ],
  facepalm: [
    { timeSec: 0.45, event: 'hand_grab' },
    { timeSec: 1.35, event: 'hand_release' },
    { timeSec: 1.78, event: 'animation_complete' },
  ],
};
