import { Character } from '@/characters/Character';
import { ANIMATION_DURATIONS_MS } from '@/characters/CharacterAnimator';
import { getCharacterDefinition } from '@/characters/CharacterRegistry';
import { getV3InGameDurationMs, mapGameToV3Action } from '@/characters/SpriteV3Runtime';
import {
  UNIVERSAL_EMOTE_SPECS,
  UNIVERSAL_MODE_ONLY,
  UniversalEmoteSpec,
  UniversalSlotKey,
} from '@/characters/UniversalAnimationLibrary';
import { CharacterStateName, EmoteName } from '@/multiplayer/PlayerState';

export type ActionBarSlot = UniversalSlotKey | 'Q';

export type EmoteDefinition = UniversalEmoteSpec;

export const ACTION_BAR_EMOTES: Record<UniversalSlotKey, EmoteDefinition> = UNIVERSAL_EMOTE_SPECS;

/**
 * Single shared emote dispatcher used by BOTH keyboard shortcuts (1-0)
 * and mouse clicks on the bottom action bar so both trigger the exact same
 * universal full-body animation, hand poses, facial expression, and light VFX pipeline.
 */
export class EmoteDispatcher {
  public static dispatchSlot(
    character: Character,
    slot: ActionBarSlot,
    options?: { ignoreCooldown?: boolean }
  ): boolean {
    if (slot === 'Q') {
      if (UNIVERSAL_MODE_ONLY) return false;
      return character.triggerSignatureEmote(options?.ignoreCooldown ?? false);
    }

    const def = ACTION_BAR_EMOTES[slot];
    return EmoteDispatcher.dispatchEmote(character, def.emote, {
      state: def.state,
      durationMs: def.durationMs,
      ignoreCooldown: options?.ignoreCooldown ?? true,
    });
  }

  public static dispatchEmote(
    character: Character,
    emote: EmoteName,
    options?: {
      state?: CharacterStateName;
      durationMs?: number;
      ignoreCooldown?: boolean;
    }
  ): boolean {
    const defByEmote = Object.values(ACTION_BAR_EMOTES).find((d) => d.emote === emote);
    const state = options?.state ?? defByEmote?.state ?? 'EMOTE';
    const v3Duration = character.isUsingSpriteV3()
      ? getV3InGameDurationMs(
          mapGameToV3Action(state, emote, character.getLastSitMode()),
          'east',
          character.getAppearanceId() ?? 'default-male'
        )
      : undefined;
    const durationMs =
      v3Duration ??
      options?.durationMs ??
      defByEmote?.durationMs ??
      ANIMATION_DURATIONS_MS[emote] ??
      getCharacterDefinition(character.characterId).signatureEmoteDurationMs;

    const ok = character.stateMachine.transition(state, {
      animation: emote,
      emote,
      durationMs,
      force: true,
      onComplete: () => {
        character.emoteStartTimestamp = null;
      },
    });

    if (ok) {
      character.emoteStartTimestamp = Date.now();
      character.onEmoteTriggeredCallback?.(emote, character.x, character.y);
    }
    return ok;
  }
}
