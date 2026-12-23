export type TimedPhaseId =
  | 'cupid' | 'seer' | 'guard' | 'werewolves' | 'white_wolf' | 'witch' | 'pied_piper'
  | 'election' | 'discussion' | 'vote' | 'hunter' | 'chief';
export type PhaseTimings = Record<TimedPhaseId, number>;
export type TimingPresetId = 'fast' | 'default' | 'long';
export const PHASE_TIMINGS: Readonly<
  Record<TimedPhaseId, { fast: number; seconds: number; long: number; min: number; max: number }>
>;
export const TIMING_STEP: number;
export const ROOM_PLAYERS: Readonly<{ min: number; max: number }>;
export const TIMING_PRESETS: Readonly<Record<TimingPresetId, Readonly<PhaseTimings>>>;
export function normalizeTimings(raw: unknown): PhaseTimings;
