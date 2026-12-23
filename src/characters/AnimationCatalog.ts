import { AnimationCategory, AnimationName, CharacterStateName } from '@/multiplayer/PlayerState';

export interface AnimationCatalogEntry {
  id: AnimationName;
  label: string;
  category: AnimationCategory;
  state: CharacterStateName;
  icon: string;
  durationMs?: number;
  /** Optional physical prop or comic gesture cue rendered near hands/head */
  propCue?:
    | 'cards'
    | 'dice'
    | 'token'
    | 'camera'
    | 'thumbs_up'
    | 'thumbs_down'
    | 'peace'
    | 'heart'
    | 'wave'
    | 'point'
    | 'shrug'
    | 'facepalm'
    | 'handshake'
    | 'high_five'
    | 'fist_bump';
}

export const ANIMATION_CATALOG: readonly AnimationCatalogEntry[] = [
  { id: 'campfire_sitting', label: 'Campfire: Seated Breathing', category: 'Sitting & Resting', state: 'SIT_CHAIR', icon: '🪵' },
  { id: 'discussing', label: 'Campfire: Discuss', category: 'Social', state: 'TALK', icon: '💬' },
  { id: 'voting', label: 'Campfire: Hold Vote', category: 'Gestures', state: 'GESTURE', icon: '✋' },
  { id: 'suspect_point', label: 'Campfire: Point at Suspect', category: 'Gestures', state: 'GESTURE', icon: '👉' },
  { id: 'listening', label: 'Campfire: Follow Speaker', category: 'Social', state: 'SITTING', icon: '👀' },
  { id: 'night_sleep', label: 'Night: Sleep Until Dawn', category: 'Sitting & Resting', state: 'SIT_CHAIR', icon: '🌙' },
  { id: 'waking_up', label: 'Dawn: Wake and Stretch', category: 'Sitting & Resting', state: 'GESTURE', icon: '🌅', durationMs: 2400 },
  { id: 'werewolf_prowl', label: 'Werewolf: Cautious Prowl', category: 'Locomotion', state: 'WALK', icon: '🐾' },
  { id: 'werewolf_howl', label: 'Werewolf: Howl', category: 'Emotions', state: 'EMOTE', icon: '🐺', durationMs: 2800 },
  { id: 'werewolf_attack', label: 'Werewolf: Crouch and Lunge', category: 'Emotions', state: 'EMOTE', icon: '🐺', durationMs: 1600 },
  // Locomotion & Living Idle
  { id: 'idle', label: 'Living Idle', category: 'Locomotion', state: 'IDLE', icon: '🧍' },
  { id: 'breathing', label: 'Deep Breathing', category: 'Locomotion', state: 'IDLE', icon: '💨' },
  { id: 'blinking', label: 'Natural Blinking', category: 'Locomotion', state: 'IDLE', icon: '👀' },
  { id: 'walking', label: 'Natural Walk', category: 'Locomotion', state: 'WALK', icon: '🚶' },
  { id: 'running', label: 'Athletic Run', category: 'Locomotion', state: 'RUN', icon: '🏃' },
  { id: 'turning', label: 'Natural Turn', category: 'Locomotion', state: 'TURN', icon: '🔄', durationMs: 560 },
  { id: 'jumping', label: 'Jump', category: 'Locomotion', state: 'JUMP', icon: '⬆️' },
  { id: 'small_jump', label: 'Small Hop', category: 'Locomotion', state: 'EMOTE', icon: '🦘', durationMs: 650 },
  { id: 'happy_jump', label: 'Happy Jump', category: 'Locomotion', state: 'EMOTE', icon: '🌟', durationMs: 1100 },
  { id: 'landing', label: 'Landing Recovery', category: 'Locomotion', state: 'LAND', icon: '⬇️', durationMs: 260 },

  // Sitting & Resting
  { id: 'sitting_down', label: 'Sit on Chair', category: 'Sitting & Resting', state: 'SIT_DOWN', icon: '🪑', durationMs: 920 },
  { id: 'seated_idle', label: 'Chair Seated Idle', category: 'Sitting & Resting', state: 'SIT_CHAIR', icon: '💺' },
  { id: 'sit_cross_legged', label: 'Sit Cross-Legged', category: 'Sitting & Resting', state: 'SIT_FLOOR', icon: '🧘' },
  { id: 'sit_legs_extended', label: 'Sit Legs Extended', category: 'Sitting & Resting', state: 'SIT_FLOOR', icon: '🛋️' },
  { id: 'sit_knees_raised', label: 'Sit Knees Raised', category: 'Sitting & Resting', state: 'SIT_FLOOR', icon: '🦵' },
  { id: 'kneeling', label: 'Kneel', category: 'Sitting & Resting', state: 'KNEEL', icon: '🧎' },
  { id: 'squatting', label: 'Squat', category: 'Sitting & Resting', state: 'SQUAT', icon: '🏋️' },
  { id: 'lying_back', label: 'Lie on Back', category: 'Sitting & Resting', state: 'LIE_DOWN', icon: '🛌' },
  { id: 'lying_side', label: 'Lie on Side', category: 'Sitting & Resting', state: 'LIE_DOWN', icon: '😴' },
  { id: 'sleeping_floor', label: 'Sleep on Floor', category: 'Sitting & Resting', state: 'LIE_DOWN', icon: '💤' },
  { id: 'standing_up', label: 'Stand Up Naturally', category: 'Sitting & Resting', state: 'STAND_UP', icon: '🧍', durationMs: 1040 },

  // Acrobatic & Playful
  { id: 'forward_roll', label: 'Forward Roll', category: 'Acrobatic', state: 'ROLL', icon: '🤸', durationMs: 1250 },
  { id: 'side_roll', label: 'Side Roll', category: 'Acrobatic', state: 'ROLL', icon: '🌀', durationMs: 1150 },
  { id: 'tumbling', label: 'Playful Tumble', category: 'Acrobatic', state: 'ROLL', icon: '🎡', durationMs: 1500 },
  { id: 'crawling', label: 'Crawl', category: 'Acrobatic', state: 'CRAWL', icon: '🐾' },
  { id: 'spin', label: 'Playful Spin', category: 'Acrobatic', state: 'EMOTE', icon: '💫', durationMs: 1100 },
  { id: 'stretching', label: 'Full Stretch', category: 'Acrobatic', state: 'EMOTE', icon: '🙆', durationMs: 1800 },
  { id: 'stumble', label: 'Playful Stumble', category: 'Acrobatic', state: 'EMOTE', icon: '😵', durationMs: 1250 },
  { id: 'getting_up', label: 'Get Back Up', category: 'Acrobatic', state: 'STAND_UP', icon: '💪', durationMs: 650 },

  // Expressive Hand Gestures
  { id: 'raise_one_hand', label: 'Raise One Hand', category: 'Gestures', state: 'GESTURE', icon: '🙋', durationMs: 1600 },
  { id: 'raise_both_hands', label: 'Raise Both Hands', category: 'Gestures', state: 'GESTURE', icon: '🙌', durationMs: 1700 },
  { id: 'waving', label: 'Wave', category: 'Gestures', state: 'GESTURE', icon: '👋', durationMs: 1800, propCue: 'wave' },
  { id: 'thumbs_up', label: 'Thumbs Up', category: 'Gestures', state: 'GESTURE', icon: '👍', durationMs: 1500, propCue: 'thumbs_up' },
  { id: 'thumbs_down', label: 'Thumbs Down', category: 'Gestures', state: 'GESTURE', icon: '👎', durationMs: 1500, propCue: 'thumbs_down' },
  { id: 'pointing', label: 'Pointing', category: 'Gestures', state: 'GESTURE', icon: '👉', durationMs: 1500, propCue: 'point' },
  { id: 'clapping', label: 'Clap', category: 'Gestures', state: 'GESTURE', icon: '👏', durationMs: 1900 },
  { id: 'facepalm', label: 'Facepalm', category: 'Gestures', state: 'GESTURE', icon: '🤦', durationMs: 1800, propCue: 'facepalm' },
  { id: 'hand_heart', label: 'Hand Heart', category: 'Gestures', state: 'GESTURE', icon: '🫶', durationMs: 1900, propCue: 'heart' },
  { id: 'peace_sign', label: 'Peace Sign', category: 'Gestures', state: 'GESTURE', icon: '✌️', durationMs: 1600, propCue: 'peace' },
  { id: 'scratch_head', label: 'Scratch Head', category: 'Gestures', state: 'GESTURE', icon: '🤔', durationMs: 1800 },
  { id: 'shrug', label: 'Shrug Shoulders', category: 'Gestures', state: 'GESTURE', icon: '🤷', durationMs: 1600, propCue: 'shrug' },
  { id: 'cover_face', label: 'Cover Face', category: 'Gestures', state: 'GESTURE', icon: '🙈', durationMs: 1800 },
  { id: 'cross_arms', label: 'Cross Arms', category: 'Gestures', state: 'GESTURE', icon: '🙅', durationMs: 2200 },
  { id: 'stretch_arms', label: 'Stretch Arms', category: 'Gestures', state: 'GESTURE', icon: '🙆', durationMs: 1800 },

  // Facial Expressions & Emotions
  { id: 'happy', label: 'Happy', category: 'Emotions', state: 'EMOTE', icon: '😊', durationMs: 1800 },
  { id: 'smiling', label: 'Warm Smile', category: 'Emotions', state: 'EMOTE', icon: '🙂', durationMs: 1800 },
  { id: 'laughing', label: 'Laughing', category: 'Emotions', state: 'EMOTE', icon: '😂', durationMs: 2100 },
  { id: 'laugh_stomach', label: 'Laugh Holding Stomach', category: 'Emotions', state: 'EMOTE', icon: '🤣', durationMs: 2500 },
  { id: 'sad', label: 'Sad', category: 'Emotions', state: 'EMOTE', icon: '😢', durationMs: 2400 },
  { id: 'crying', label: 'Crying', category: 'Emotions', state: 'EMOTE', icon: '😭', durationMs: 2500 },
  { id: 'angry', label: 'Angry', category: 'Emotions', state: 'EMOTE', icon: '😠', durationMs: 2100 },
  { id: 'shocked', label: 'Shocked', category: 'Emotions', state: 'EMOTE', icon: '😱', durationMs: 1600 },
  { id: 'confused', label: 'Confused', category: 'Emotions', state: 'EMOTE', icon: '😕', durationMs: 2000 },
  { id: 'embarrassed', label: 'Embarrassed', category: 'Emotions', state: 'EMOTE', icon: '😳', durationMs: 2000 },
  { id: 'thinking', label: 'Thinking', category: 'Emotions', state: 'EMOTE', icon: '💭', durationMs: 2600 },
  { id: 'tired', label: 'Tired / Yawn', category: 'Emotions', state: 'EMOTE', icon: '🥱', durationMs: 2400 },
  { id: 'sleeping', label: 'Sleeping', category: 'Emotions', state: 'EMOTE', icon: '😴', durationMs: 4000 },
  { id: 'excited', label: 'Excited', category: 'Emotions', state: 'EMOTE', icon: '🤩', durationMs: 2100 },
  { id: 'disappointed', label: 'Disappointed', category: 'Emotions', state: 'EMOTE', icon: '😞', durationMs: 2200 },
  { id: 'dancing', label: 'Dancing', category: 'Emotions', state: 'EMOTE', icon: '💃', durationMs: 3200 },
  { id: 'celebrating', label: 'Celebrating', category: 'Emotions', state: 'EMOTE', icon: '🎉', durationMs: 2400 },

  // Board-Game Specific Interactions
  { id: 'talking', label: 'Talking (Mic)', category: 'Board Game', state: 'TALK', icon: '🗣️', durationMs: 2400 },
  { id: 'holding_cards', label: 'Hold Cards', category: 'Board Game', state: 'BOARD_GAME_INTERACTION', icon: '🃏', durationMs: 2600, propCue: 'cards' },
  { id: 'examining_cards', label: 'Examine Cards', category: 'Board Game', state: 'BOARD_GAME_INTERACTION', icon: '🔍', durationMs: 2400, propCue: 'cards' },
  { id: 'drawing_card', label: 'Draw a Card', category: 'Board Game', state: 'BOARD_GAME_INTERACTION', icon: '🎴', durationMs: 1400, propCue: 'cards' },
  { id: 'placing_card', label: 'Place a Card', category: 'Board Game', state: 'BOARD_GAME_INTERACTION', icon: '🂡', durationMs: 1300, propCue: 'cards' },
  { id: 'picking_token', label: 'Pick Up Token', category: 'Board Game', state: 'BOARD_GAME_INTERACTION', icon: '♟️', durationMs: 1400, propCue: 'token' },
  { id: 'rolling_dice', label: 'Roll Dice', category: 'Board Game', state: 'BOARD_GAME_INTERACTION', icon: '🎲', durationMs: 1800, propCue: 'dice' },
  { id: 'turn_thinking', label: 'Think Before Turn', category: 'Board Game', state: 'BOARD_GAME_INTERACTION', icon: '🧠', durationMs: 2400 },
  { id: 'waiting_turn', label: 'Wait for Turn', category: 'Board Game', state: 'BOARD_GAME_INTERACTION', icon: '⏳', durationMs: 2600 },
  { id: 'win_celebration', label: 'Celebrate Win', category: 'Board Game', state: 'BOARD_GAME_INTERACTION', icon: '🏆', durationMs: 2800 },
  { id: 'lose_reaction', label: 'React to Loss', category: 'Board Game', state: 'BOARD_GAME_INTERACTION', icon: '💔', durationMs: 2400 },
  { id: 'playing_cards', label: 'Play Cards', category: 'Board Game', state: 'BOARD_GAME_INTERACTION', icon: '♠️', durationMs: 1800, propCue: 'cards' },
  { id: 'picking_up', label: 'Pick Up Object', category: 'Board Game', state: 'BOARD_GAME_INTERACTION', icon: '🤏', durationMs: 900, propCue: 'token' },

  // Social Interactions (Paired 2-Player Support!)
  { id: 'handshake', label: 'Handshake', category: 'Social', state: 'SOCIAL_INTERACTION', icon: '🤝', durationMs: 2200, propCue: 'handshake' },
  { id: 'high_five', label: 'High Five', category: 'Social', state: 'SOCIAL_INTERACTION', icon: '🙏', durationMs: 1600, propCue: 'high_five' },
  { id: 'friendly_hug', label: 'Friendly Hug', category: 'Social', state: 'SOCIAL_INTERACTION', icon: '🤗', durationMs: 2400, propCue: 'heart' },
  { id: 'fist_bump', label: 'Fist Bump', category: 'Social', state: 'SOCIAL_INTERACTION', icon: '👊', durationMs: 1500, propCue: 'fist_bump' },
  { id: 'friendly_bow', label: 'Friendly Bow', category: 'Social', state: 'SOCIAL_INTERACTION', icon: '🙇', durationMs: 1800 },
  { id: 'dance_together', label: 'Dance Together', category: 'Social', state: 'SOCIAL_INTERACTION', icon: '👯', durationMs: 3200 },
  { id: 'take_selfie', label: 'Take a Selfie', category: 'Social', state: 'SOCIAL_INTERACTION', icon: '🤳', durationMs: 2400, propCue: 'camera' },
  { id: 'point_at_player', label: 'Point at Player', category: 'Social', state: 'SOCIAL_INTERACTION', icon: '🫵', durationMs: 1600, propCue: 'point' },
  { id: 'victory_together', label: 'Celebrate Victory', category: 'Social', state: 'SOCIAL_INTERACTION', icon: '🥇', durationMs: 2600 },
  { id: 'defeat_commiserate', label: 'React to Defeat', category: 'Social', state: 'SOCIAL_INTERACTION', icon: '😮‍💨', durationMs: 2400 },

  // Character Signatures
  { id: 'energy_charge', label: 'Blaze: Energy Awakening', category: 'Signature', state: 'SIGNATURE_ANIMATION', icon: '🔥', durationMs: 3000 },
  { id: 'streamer_hype', label: 'Streamer: Streamer Hype', category: 'Signature', state: 'SIGNATURE_ANIMATION', icon: '🎮', durationMs: 3000 },
  { id: 'brilliant_idea', label: 'Nerdy: Brilliant Idea', category: 'Signature', state: 'SIGNATURE_ANIMATION', icon: '💡', durationMs: 2500 },
  { id: 'arcane_orb', label: 'Frost: Arcane Orbit', category: 'Signature', state: 'SIGNATURE_ANIMATION', icon: '❄️', durationMs: 4000 },
  { id: 'flower_dance', label: 'Yuna: Petal Waltz', category: 'Signature', state: 'SIGNATURE_ANIMATION', icon: '🌸', durationMs: 4000 },
  { id: 'idol_performance', label: 'Wony: Idol Showtime', category: 'Signature', state: 'SIGNATURE_ANIMATION', icon: '⭐', durationMs: 4000 },
  { id: 'cyber_scan', label: 'Nova: Cyber Hologram', category: 'Signature', state: 'SIGNATURE_ANIMATION', icon: '💠', durationMs: 3500 },
  { id: 'siuuu_celebration', label: 'CR7: Header into SIUUU', category: 'Signature', state: 'SIGNATURE_ANIMATION', icon: '⚽', durationMs: 5000 },
  { id: 'cr7_calm_down', label: 'CR7: Calm Down', category: 'Signature', state: 'SIGNATURE_ANIMATION', icon: '✋', durationMs: 2200 },
  { id: 'skyward_tribute', label: 'M10: Skyward Tribute', category: 'Signature', state: 'SIGNATURE_ANIMATION', icon: '🔟', durationMs: 4000 },
  { id: 'm10_trophy_celebration', label: 'M10: Trophy Celebration', category: 'Signature', state: 'SIGNATURE_ANIMATION', icon: '🏆', durationMs: 3200 },
  { id: 'm10_soft_cry', label: 'M10: Soft Emotional Cry', category: 'Signature', state: 'SIGNATURE_ANIMATION', icon: '🥹', durationMs: 2800 },
  { id: 'samba_showtime', label: 'Neymar: Samba Showtime', category: 'Signature', state: 'SIGNATURE_ANIMATION', icon: '🇧🇷', durationMs: 5000 },
  { id: 'neymar_rainbow_flick', label: 'Neymar: Rainbow Flick', category: 'Signature', state: 'SIGNATURE_ANIMATION', icon: '🌈', durationMs: 3000 },
  { id: 'neymar_stepover_combo', label: 'Neymar: Stepover Combo', category: 'Signature', state: 'SIGNATURE_ANIMATION', icon: '⚡', durationMs: 2400 },
  { id: 'blaze_shadowbox', label: 'Blaze: Shadowboxing Combo', category: 'Signature', state: 'SIGNATURE_ANIMATION', icon: '🥊', durationMs: 2400 },
  { id: 'streamer_adjust_mic', label: 'Streamer: Adjust Mic', category: 'Signature', state: 'SIGNATURE_ANIMATION', icon: '🎙️', durationMs: 2200 },
  { id: 'nerdy_read_book', label: 'Nerdy: Read Book', category: 'Signature', state: 'SIGNATURE_ANIMATION', icon: '📖', durationMs: 3000 },
  { id: 'frost_floating_meditation', label: 'Frost: Floating Meditation', category: 'Signature', state: 'SIGNATURE_ANIMATION', icon: '🧘', durationMs: 3200 },
  { id: 'yuna_hair_brush', label: 'Yuna: Hair Brush & Smile', category: 'Signature', state: 'SIGNATURE_ANIMATION', icon: '🌸', durationMs: 2200 },
  { id: 'wony_fashion_pose', label: 'Wony: Fashion Photo Pose', category: 'Signature', state: 'SIGNATURE_ANIMATION', icon: '📸', durationMs: 2400 },
  { id: 'nova_panel_tap', label: 'Nova: Hologram Panel Tap', category: 'Signature', state: 'SIGNATURE_ANIMATION', icon: '🖥️', durationMs: 2400 },
  { id: 'football_freestyle', label: 'Football Freestyle', category: 'Signature', state: 'SIGNATURE_ANIMATION', icon: '🤹', durationMs: 2200 },
  { id: 'football_shot', label: 'Football Shot', category: 'Signature', state: 'SIGNATURE_ANIMATION', icon: '💥', durationMs: 1300 },
];

export function getCatalogEntry(id: AnimationName): AnimationCatalogEntry | undefined {
  return ANIMATION_CATALOG.find((e) => e.id === id);
}

export function getCatalogByCategory(category: AnimationCategory | 'All'): AnimationCatalogEntry[] {
  if (category === 'All') return [...ANIMATION_CATALOG];
  return ANIMATION_CATALOG.filter((e) => e.category === category);
}
