import { CharacterId, CharacterStateName, EmoteName } from '@/multiplayer/PlayerState';

/**
 * Temporarily disables character-specific signatures (Q), football skills (R/T),
 * and heavy character-specific ambient/spawn/trail VFX while the universal
 * 12-character animation system is active and verified.
 *
 * All signature & football source code remains intact in the repo and can be
 * re-enabled by setting this flag to false.
 */
export const UNIVERSAL_MODE_ONLY = true;

export type UniversalSlotKey = '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | '0';

export interface UniversalEmoteSpec {
  slot: UniversalSlotKey;
  emote: EmoteName;
  label: string;
  icon: string;
  state: CharacterStateName;
  durationMs: number;
  interruptibleByMove: boolean;
}

/**
 * Ten-slot emote bar (1–9, 0). Slots 1–7 each have their own sprite action; 8, 9 and 0 share the
 * closest one (like / dislike) and are told apart by the icon shown over the head.
 */
export const UNIVERSAL_EMOTE_SPECS: Record<UniversalSlotKey, UniversalEmoteSpec> = {
  '1': { slot: '1', emote: 'waving', label: 'Giơ tay / Vote', icon: '✋', state: 'GESTURE', durationMs: 2000, interruptibleByMove: true },
  '2': { slot: '2', emote: 'hand_heart', label: 'Bắn tim', icon: '❤️', state: 'GESTURE', durationMs: 2000, interruptibleByMove: true },
  '3': { slot: '3', emote: 'thumbs_up', label: 'Like', icon: '👍', state: 'GESTURE', durationMs: 1950, interruptibleByMove: true },
  '4': { slot: '4', emote: 'thumbs_down', label: 'Dislike', icon: '👎', state: 'GESTURE', durationMs: 1950, interruptibleByMove: true },
  '5': { slot: '5', emote: 'pointing', label: 'Chỉ người chơi', icon: '👉', state: 'GESTURE', durationMs: 1950, interruptibleByMove: true },
  '6': { slot: '6', emote: 'thinking', label: 'Suy nghĩ', icon: '💭', state: 'EMOTE', durationMs: 1950, interruptibleByMove: true },
  '7': { slot: '7', emote: 'shocked', label: 'Bất ngờ', icon: '😮', state: 'EMOTE', durationMs: 2000, interruptibleByMove: true },
  '8': { slot: '8', emote: 'laughing', label: 'Cười', icon: '😂', state: 'EMOTE', durationMs: 1950, interruptibleByMove: true },
  '9': { slot: '9', emote: 'crying', label: 'Khóc', icon: '😢', state: 'EMOTE', durationMs: 1950, interruptibleByMove: true },
  '0': { slot: '0', emote: 'clapping', label: 'Vỗ tay', icon: '👏', state: 'EMOTE', durationMs: 1950, interruptibleByMove: true },
};

export const UNIVERSAL_EMOTE_LIST: readonly UniversalEmoteSpec[] = [
  UNIVERSAL_EMOTE_SPECS['1'],
  UNIVERSAL_EMOTE_SPECS['2'],
  UNIVERSAL_EMOTE_SPECS['3'],
  UNIVERSAL_EMOTE_SPECS['4'],
  UNIVERSAL_EMOTE_SPECS['5'],
  UNIVERSAL_EMOTE_SPECS['6'],
  UNIVERSAL_EMOTE_SPECS['7'],
  UNIVERSAL_EMOTE_SPECS['8'],
  UNIVERSAL_EMOTE_SPECS['9'],
  UNIVERSAL_EMOTE_SPECS['0'],
] as const;

export interface CharacterJointOffsets {
  headY: number;
  shoulderY: number;
  hipY: number;
  handScale: number;
  handOffsetY: number;
}

/**
 * Per-character rig/joint offsets ensuring consistent hand, face, and ground alignment
 * across all 12 characters.
 */
export const CHARACTER_JOINT_OFFSETS: Record<CharacterId, CharacterJointOffsets> = {
  male: { headY: -88, shoulderY: -54, hipY: -34, handScale: 0.72, handOffsetY: 0 },
  female: { headY: -88, shoulderY: -54, hipY: -34, handScale: 0.7, handOffsetY: 1 },
  blaze: { headY: -89, shoulderY: -55, hipY: -34, handScale: 0.72, handOffsetY: 0 },
  streamer: { headY: -89, shoulderY: -54, hipY: -34, handScale: 0.71, handOffsetY: 0 },
  nerdy: { headY: -88, shoulderY: -54, hipY: -34, handScale: 0.7, handOffsetY: 0 },
  frost: { headY: -89, shoulderY: -54, hipY: -34, handScale: 0.7, handOffsetY: 0 },
  yuna: { headY: -88, shoulderY: -54, hipY: -34, handScale: 0.69, handOffsetY: 1 },
  wony: { headY: -88, shoulderY: -54, hipY: -34, handScale: 0.69, handOffsetY: 1 },
  nova: { headY: -89, shoulderY: -54, hipY: -34, handScale: 0.7, handOffsetY: 0 },
  cr7: { headY: -90, shoulderY: -55, hipY: -35, handScale: 0.73, handOffsetY: -1 },
  m10: { headY: -88, shoulderY: -54, hipY: -34, handScale: 0.71, handOffsetY: 0 },
  neymar: { headY: -89, shoulderY: -55, hipY: -35, handScale: 0.72, handOffsetY: 0 },
};

export function getUniversalEmoteByName(emote: EmoteName): UniversalEmoteSpec | undefined {
  return UNIVERSAL_EMOTE_LIST.find((spec) => spec.emote === emote);
}
