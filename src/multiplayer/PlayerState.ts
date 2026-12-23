export type CharacterGender = 'male' | 'female';

export type SpriteAppearanceId = 'default-male' | 'default-female';

export type CharacterId =
  | 'male'
  | 'female'
  | 'blaze'
  | 'streamer'
  | 'nerdy'
  | 'frost'
  | 'yuna'
  | 'wony'
  | 'nova'
  | 'cr7'
  | 'm10'
  | 'neymar';

export type Direction8 =
  | 'north'
  | 'north-east'
  | 'east'
  | 'south-east'
  | 'south'
  | 'south-west'
  | 'west'
  | 'north-west';

export type CharacterStateName =
  | 'IDLE'
  | 'WALK'
  | 'RUN'
  | 'TURN'
  | 'JUMP'
  | 'LAND'
  | 'SIT_DOWN'
  | 'SITTING'
  | 'SIT_CHAIR'
  | 'SIT_FLOOR'
  | 'SQUAT'
  | 'KNEEL'
  | 'LIE_DOWN'
  | 'CRAWL'
  | 'ROLL'
  | 'STAND_UP'
  | 'TALK'
  | 'GESTURE'
  | 'EMOTE'
  | 'INTERACT'
  | 'SOCIAL_INTERACTION'
  | 'BOARD_GAME_INTERACTION'
  | 'SIGNATURE_ANIMATION';

export type SignatureEmoteName =
  | 'energy_charge'
  | 'streamer_hype'
  | 'brilliant_idea'
  | 'arcane_orb'
  | 'flower_dance'
  | 'idol_performance'
  | 'cyber_scan'
  | 'siuuu_celebration'
  | 'skyward_tribute'
  | 'samba_showtime'
  | 'football_freestyle'
  | 'football_shot'
  | 'cr7_calm_down'
  | 'm10_trophy_celebration'
  | 'm10_soft_cry'
  | 'neymar_rainbow_flick'
  | 'neymar_stepover_combo'
  | 'blaze_shadowbox'
  | 'streamer_adjust_mic'
  | 'nerdy_read_book'
  | 'frost_floating_meditation'
  | 'yuna_hair_brush'
  | 'wony_fashion_pose'
  | 'nova_panel_tap';

export type AnimationCategory =
  | 'Locomotion'
  | 'Sitting & Resting'
  | 'Acrobatic'
  | 'Gestures'
  | 'Emotions'
  | 'Board Game'
  | 'Social'
  | 'Signature';

export type RoleAbilityAnimationName =
  | 'role_villager_vote'
  | 'role_seer_cast'
  | 'role_guard_shield'
  | 'role_witch_heal'
  | 'role_witch_poison'
  | 'role_hunter_aim'
  | 'role_cupid_bow'
  | 'role_little_girl_peek'
  | 'role_elder_staff'
  | 'role_werewolf_transform'
  | 'role_white_wolf_transform'
  | 'role_chief_vote'
  | 'role_lovers_bond'
  | 'role_tanner_surprised'
  | 'role_tanner_celebrate'
  | 'role_pied_piper_flute'
  | 'role_target_healed'
  | 'role_target_hit'
  | 'role_target_blocked'
  | 'role_target_eliminated';

export type AnimationName =
  | RoleAbilityAnimationName
  | 'campfire_sitting'
  | 'discussing'
  | 'voting'
  | 'suspect_point'
  | 'listening'
  | 'night_sleep'
  | 'waking_up'
  | 'werewolf_prowl'
  | 'werewolf_howl'
  | 'werewolf_attack'
  // Locomotion & Living Idle
  | 'idle'
  | 'breathing'
  | 'blinking'
  | 'walking'
  | 'running'
  | 'turning'
  | 'jumping'
  | 'small_jump'
  | 'happy_jump'
  | 'landing'
  // Sitting & Floor Resting
  | 'sitting_down'
  | 'seated_idle'
  | 'sit_cross_legged'
  | 'sit_legs_extended'
  | 'sit_knees_raised'
  | 'kneeling'
  | 'squatting'
  | 'lying_back'
  | 'lying_side'
  | 'sleeping_floor'
  | 'standing_up'
  // Acrobatic & Playful
  | 'forward_roll'
  | 'side_roll'
  | 'tumbling'
  | 'crawling'
  | 'spin'
  | 'stretching'
  | 'stumble'
  | 'getting_up'
  // Expressive Hand Gestures
  | 'raise_one_hand'
  | 'raise_both_hands'
  | 'waving'
  | 'thumbs_up'
  | 'thumbs_down'
  | 'pointing'
  | 'clapping'
  | 'facepalm'
  | 'hand_heart'
  | 'peace_sign'
  | 'scratch_head'
  | 'shrug'
  | 'cover_face'
  | 'cross_arms'
  | 'stretch_arms'
  // Facial Expressions & Emotions
  | 'happy'
  | 'smiling'
  | 'laughing'
  | 'laugh_stomach'
  | 'sad'
  | 'crying'
  | 'angry'
  | 'shocked'
  | 'confused'
  | 'embarrassed'
  | 'thinking'
  | 'tired'
  | 'sleeping'
  | 'excited'
  | 'disappointed'
  | 'dancing'
  | 'celebrating'
  // Talking & Board-Game Interactions
  | 'talking'
  | 'playing_cards'
  | 'picking_up'
  | 'holding_cards'
  | 'examining_cards'
  | 'drawing_card'
  | 'placing_card'
  | 'picking_token'
  | 'rolling_dice'
  | 'turn_thinking'
  | 'waiting_turn'
  | 'win_celebration'
  | 'lose_reaction'
  // Social Interactions
  | 'handshake'
  | 'high_five'
  | 'friendly_hug'
  | 'fist_bump'
  | 'friendly_bow'
  | 'dance_together'
  | 'take_selfie'
  | 'point_at_player'
  | 'victory_together'
  | 'defeat_commiserate'
  // Character Signature Emotes
  | SignatureEmoteName;

export type EmoteName = Exclude<
  AnimationName,
  | 'idle'
  | 'breathing'
  | 'blinking'
  | 'walking'
  | 'running'
  | 'turning'
  | 'jumping'
  | 'landing'
  | 'sitting_down'
  | 'seated_idle'
  | 'standing_up'
  | 'talking'
>;

export interface PlayerStateSnapshot {
  playerId: string;
  /** Canonical character ID used for registry lookup and multiplayer sync */
  characterId: CharacterId;
  /** Kept for backwards compatibility with earlier snapshots */
  characterType: CharacterId;
  /** Canonical appearance pack ID for full-body sprite packs (e.g. default-male / default-female) */
  appearanceId?: SpriteAppearanceId;
  x: number;
  y: number;
  direction: Direction8;
  animation: AnimationName;
  isSitting: boolean;
  isOnFloor?: boolean;
  seatId: string | null;
  isSpeaking: boolean;
  emote: EmoteName | null;
  /** Epoch timestamp (ms) when active emote started, for local cosmetic VFX sync */
  emoteStartTimestamp: number | null;
  /** Epoch timestamp (ms) when current action/clip started, for deterministic elapsed-time playback across clients */
  actionStartTimestamp?: number | null;
  /** Optional target player ID for directional social/interaction emotes (heart/point) */
  targetPlayerId?: string | null;
  /** Optional metadata for UI & simulation distinction */
  displayName?: string;
  badge?: string | null;
  isSimulated?: boolean;
  timestamp?: number;
}

export interface ChatMessagePayload {
  /** Set by the sender; comes back only to them, to match the pending line. */
  clientTempId?: string;
  messageId?: string;
  playerId: string;
  senderName?: string;
  gender?: CharacterGender;
  channel?: 'village' | 'spirit_forest';
  isSystem?: boolean;
  text: string;
  timestamp: number;
}

export interface SeatOwnershipEvent {
  seatId: string;
  playerId: string | null;
  action: 'claimed' | 'released';
}

export function characterIdToAppearanceId(characterId: CharacterId): SpriteAppearanceId | undefined {
  if (characterId === 'male') return 'default-male';
  if (characterId === 'female') return 'default-female';
  return undefined;
}

export function appearanceIdToCharacterId(appearanceId: string): CharacterId {
  if (appearanceId === 'default-female' || appearanceId === 'female') return 'female';
  return 'male';
}

export function createDefaultPlayerState(
  playerId: string,
  characterId: CharacterId,
  x: number,
  y: number,
  options?: { displayName?: string; isSimulated?: boolean }
): PlayerStateSnapshot {
  const appearanceId = characterIdToAppearanceId(characterId);
  return {
    playerId,
    characterId,
    characterType: characterId,
    appearanceId,
    x: Math.round(x * 100) / 100,
    y: Math.round(y * 100) / 100,
    direction: 'south',
    animation: 'idle',
    isSitting: false,
    isOnFloor: false,
    seatId: null,
    isSpeaking: false,
    emote: null,
    emoteStartTimestamp: null,
    actionStartTimestamp: null,
    targetPlayerId: null,
    displayName: options?.displayName ?? playerId,
    isSimulated: options?.isSimulated ?? false,
    timestamp: Date.now(),
  };
}

export function serializePlayerState(state: PlayerStateSnapshot): string {
  const appearanceId = state.appearanceId ?? characterIdToAppearanceId(state.characterId);
  return JSON.stringify({
    playerId: state.playerId,
    characterId: state.characterId,
    characterType: state.characterId,
    appearanceId,
    x: Math.round(state.x * 100) / 100,
    y: Math.round(state.y * 100) / 100,
    direction: state.direction,
    animation: state.animation,
    isSitting: state.isSitting,
    isOnFloor: Boolean(state.isOnFloor),
    seatId: state.seatId,
    isSpeaking: state.isSpeaking,
    emote: state.emote,
    emoteStartTimestamp: state.emoteStartTimestamp ?? null,
    actionStartTimestamp: state.actionStartTimestamp ?? state.emoteStartTimestamp ?? null,
    targetPlayerId: state.targetPlayerId ?? null,
    displayName: state.displayName,
  });
}

export function deserializePlayerState(raw: string): PlayerStateSnapshot {
  const parsed = JSON.parse(raw) as Partial<PlayerStateSnapshot>;
  const charId =
    parsed.characterId ??
    parsed.characterType ??
    (parsed.appearanceId ? appearanceIdToCharacterId(parsed.appearanceId) : undefined);
  if (!parsed.playerId || !charId) {
    throw new Error('Invalid PlayerStateSnapshot payload');
  }
  const appearanceId = parsed.appearanceId ?? characterIdToAppearanceId(charId);
  return {
    playerId: parsed.playerId,
    characterId: charId,
    characterType: charId,
    appearanceId,
    x: typeof parsed.x === 'number' ? parsed.x : 0,
    y: typeof parsed.y === 'number' ? parsed.y : 0,
    direction: parsed.direction ?? 'south',
    animation: parsed.animation ?? 'idle',
    isSitting: Boolean(parsed.isSitting),
    isOnFloor: Boolean(parsed.isOnFloor),
    seatId: parsed.seatId ?? null,
    isSpeaking: Boolean(parsed.isSpeaking),
    emote: parsed.emote ?? null,
    emoteStartTimestamp: typeof parsed.emoteStartTimestamp === 'number' ? parsed.emoteStartTimestamp : null,
    actionStartTimestamp:
      typeof parsed.actionStartTimestamp === 'number'
        ? parsed.actionStartTimestamp
        : typeof parsed.emoteStartTimestamp === 'number'
          ? parsed.emoteStartTimestamp
          : null,
    targetPlayerId: typeof parsed.targetPlayerId === 'string' ? parsed.targetPlayerId : null,
    displayName: parsed.displayName,
    isSimulated: parsed.isSimulated,
    timestamp: parsed.timestamp ?? Date.now(),
  };
}
