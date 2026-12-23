import { describe, expect, it } from 'vitest';
import { DtlAudioEngine, DtlMusicMood, DtlPhaseCue, DtlUiCue } from '@/audio/DtlAudioEngine';
import { UNIVERSAL_EMOTE_LIST } from '@/characters/UniversalAnimationLibrary';

describe('DTL Dynamic Audio Engine (BGM, UI, Emotes, Movement & Phase Cues)', () => {
  it('supports independent music/SFX volume clamping, mute suppression, and voice-chat auto-ducking', () => {
    const audio = new DtlAudioEngine();
    expect(audio.isMuted()).toBe(false);
    expect(audio.getEffectiveMusicVolume()).toBeGreaterThan(0.4);
    expect(audio.getEffectiveSfxVolume()).toBeGreaterThan(0.6);

    audio.setMusicVolume(1.5);
    expect(audio.getPreferences().musicVolume).toBe(1);
    audio.setSfxVolume(-0.3);
    expect(audio.getPreferences().sfxVolume).toBe(0);
    audio.setSfxVolume(0.8);

    audio.setVoiceDucking(true);
    expect(audio.getTelemetry().voiceDucked).toBe(true);
    audio.setVoiceDucking(false);
    expect(audio.getTelemetry().voiceDucked).toBe(false);

    // Muting blocks all cues cleanly
    audio.setMuted(true);
    expect(audio.getEffectiveMusicVolume()).toBe(0);
    expect(audio.getEffectiveSfxVolume()).toBe(0);
    const before = audio.getTelemetry().totalPlayedCount;
    audio.playUi('click');
    audio.playEmote('thumbs_up');
    audio.playPhase('night_fall');
    expect(audio.getTelemetry().totalPlayedCount).toBe(before);
  });

  it('switches cleanly across all 8 music moods and fires every UI, emote, movement, chat, voice, and phase cue', () => {
    const audio = new DtlAudioEngine();
    const moods: DtlMusicMood[] = ['title', 'tavern', 'day', 'vote', 'night', 'victory', 'defeat', 'silent'];
    for (const m of moods) {
      audio.setMusicMood(m);
      expect(audio.getMusicMood()).toBe(m);
    }

    const uiCues: DtlUiCue[] = ['hover', 'click', 'confirm', 'cancel', 'open', 'close', 'error', 'toast', 'coin'];
    for (const c of uiCues) audio.playUi(c);

    for (const spec of UNIVERSAL_EMOTE_LIST) {
      audio.playEmote(spec.emote);
    }

    for (const mv of ['step_walk', 'step_run', 'jump', 'land', 'sit', 'stand'] as const) {
      audio.playMovement(mv);
    }
    audio.playChat('send');
    audio.playChat('receive');
    audio.playVoiceCue('mic_on');
    audio.playVoiceCue('mic_off');

    const phaseCues: DtlPhaseCue[] = [
      'match_start',
      'role_reveal_villager',
      'role_reveal_werewolf',
      'role_reveal_neutral',
      'night_fall',
      'dawn_break',
      'vote_open',
      'chief_election',
      'mayor_elected',
      'countdown_tick',
      'turn_alert',
      'victory',
      'defeat',
    ];
    for (const pc of phaseCues) audio.playPhase(pc);

    const tel = audio.getTelemetry();
    expect(tel.totalPlayedCount).toBeGreaterThanOrEqual(
      uiCues.length + UNIVERSAL_EMOTE_LIST.length + 10 + phaseCues.length
    );
    expect(tel.recentCues).toContain('phase:mayor_elected');
    expect(tel.recentCues).toContain('phase:night_fall');
    expect(tel.recentCues).toContain('phase:dawn_break');
  });
});
