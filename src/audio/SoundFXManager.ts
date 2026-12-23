import { CharacterId, EmoteName } from '@/multiplayer/PlayerState';
import { dtlAudio } from './DtlAudioEngine';
import { RoleEffectsAudio } from './RoleEffectsAudio';

/**
 * 100% original procedural Web Audio API sound effects synthesizer +
 * supplied Role Effects V1 WAV audio player sharing one unified mute/volume control.
 */
export class SoundFXManager {
  private ctx: AudioContext | null = null;
  private muted = false;
  public readonly roleEffectsAudio = new RoleEffectsAudio();

  constructor() {
    this.roleEffectsAudio.bindAutoplayUnlock();
    this.syncFromDtlAudio();
    dtlAudio.onPreferencesChange(() => this.syncFromDtlAudio());
  }

  private syncFromDtlAudio(): void {
    const prefs = dtlAudio.getPreferences();
    this.muted = prefs.muted;
    this.roleEffectsAudio.setMuted(prefs.muted);
    this.roleEffectsAudio.setVolume(Math.max(0.05, 0.85 * prefs.sfxVolume));
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    this.roleEffectsAudio.setMuted(muted);
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public toggleMuted(): boolean {
    this.muted = !this.muted;
    this.roleEffectsAudio.setMuted(this.muted);
    dtlAudio.setMuted(this.muted);
    return this.muted;
  }

  public playEmoteSound(emote: EmoteName): void {
    if (this.muted) return;
    dtlAudio.playEmote(emote);
  }

  public playFootstep(running: boolean): void {
    if (this.muted) return;
    dtlAudio.playMovement(running ? 'step_run' : 'step_walk');
  }

  public playJump(): void {
    if (this.muted) return;
    dtlAudio.playMovement('jump');
  }

  public playLand(): void {
    if (this.muted) return;
    dtlAudio.playMovement('land');
  }

  public playSit(): void {
    if (this.muted) return;
    dtlAudio.playMovement('sit');
  }

  public playStand(): void {
    if (this.muted) return;
    dtlAudio.playMovement('stand');
  }

  /** Soft original hand-clap sound synthesized via filtered noise burst */
  public playClap(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const sampleRate = ctx.sampleRate;
    const len = Math.floor(sampleRate * 0.085);
    const buf = ctx.createBuffer(1, len, sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      const env = Math.exp(-i / (sampleRate * 0.02));
      data[i] = (Math.random() * 2 - 1) * env;
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1450, now);
    filter.Q.setValueAtTime(1.4, now);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.16, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.085);

    src.connect(filter).connect(gain).connect(ctx.destination);
    src.start(now);
  }

  /** Subtle original card-flip whoosh sound */
  public playCardFlip(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const len = Math.floor(ctx.sampleRate * 0.14);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      const t = i / len;
      data[i] = (Math.random() * 2 - 1) * Math.sin(t * Math.PI) * 0.6;
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(700, now);
    filter.frequency.exponentialRampToValueAtTime(2200, now + 0.12);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.11, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
    src.connect(filter).connect(gain).connect(ctx.destination);
    src.start(now);
  }

  /** Subtle original faction-specific role reveal sound */
  public playRoleReveal(faction: 'villager' | 'werewolf' | 'neutral'): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    const notes =
      faction === 'villager'
        ? [392.0, 493.88, 587.33] // Warm G-major village chime
        : faction === 'werewolf'
          ? [146.83, 174.61, 220.0] // Low D-minor moonlit chord
          : [329.63, 415.3, 493.88]; // Mysterious neutral triad

    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = faction === 'werewolf' ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freq, now + i * 0.08);
      gain.gain.setValueAtTime(0.001, now + i * 0.08);
      gain.gain.linearRampToValueAtTime(0.09, now + i * 0.08 + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.08 + 0.55);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now + i * 0.08);
      osc.stop(now + i * 0.08 + 0.6);
    });
  }

  /** Original procedural SFX for all 14 Werewolf role abilities */
  public playRoleAbilitySound(
    cue:
      | 'vote'
      | 'chief_vote'
      | 'seer_pulse'
      | 'shield_cast'
      | 'shield_block'
      | 'potion_throw'
      | 'potion_heal'
      | 'potion_poison'
      | 'bow_release'
      | 'arrow_hit'
      | 'cupid_arrow'
      | 'little_girl_peek'
      | 'staff_slam'
      | 'werewolf_howl'
      | 'werewolf_slash'
      | 'white_wolf_slash'
      | 'tanner_surprised'
      | 'tanner_celebrate'
      | 'flute_melody'
      | 'broken_heart'
  ): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    const tone = (
      freqStart: number,
      freqEnd: number,
      startOffset: number,
      dur: number,
      type: OscillatorType = 'sine',
      vol = 0.1
    ) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freqStart, now + startOffset);
      if (freqEnd !== freqStart) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(30, freqEnd), now + startOffset + dur);
      }
      gain.gain.setValueAtTime(0.001, now + startOffset);
      gain.gain.linearRampToValueAtTime(vol, now + startOffset + Math.min(0.03, dur * 0.25));
      gain.gain.exponentialRampToValueAtTime(0.001, now + startOffset + dur);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now + startOffset);
      osc.stop(now + startOffset + dur + 0.02);
    };

    switch (cue) {
      case 'vote':
        tone(340, 260, 0, 0.14, 'triangle', 0.11);
        tone(520, 520, 0.06, 0.12, 'sine', 0.08);
        break;
      case 'chief_vote':
        tone(220, 140, 0, 0.18, 'triangle', 0.14);
        [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(f, f, 0.07 + i * 0.06, 0.35, 'sine', 0.09));
        break;
      case 'seer_pulse':
        [440, 554.37, 659.25, 880].forEach((f, i) => tone(f, f * 1.03, i * 0.09, 0.42, 'sine', 0.07));
        break;
      case 'shield_cast':
        tone(293.66, 440, 0, 0.28, 'triangle', 0.1);
        tone(587.33, 587.33, 0.1, 0.35, 'sine', 0.08);
        break;
      case 'shield_block':
        tone(980, 620, 0, 0.16, 'triangle', 0.16);
        tone(420, 180, 0.02, 0.22, 'sawtooth', 0.07);
        break;
      case 'potion_throw':
        tone(540, 240, 0, 0.18, 'sine', 0.08);
        break;
      case 'potion_heal':
        [523.25, 659.25, 783.99, 987.77].forEach((f, i) => tone(f, f * 1.02, i * 0.07, 0.32, 'sine', 0.08));
        break;
      case 'potion_poison':
        tone(240, 110, 0, 0.28, 'sawtooth', 0.08);
        [190, 250, 165].forEach((f, i) => tone(f, f * 1.35, 0.08 + i * 0.1, 0.14, 'sine', 0.07));
        break;
      case 'bow_release':
        tone(460, 190, 0, 0.16, 'triangle', 0.12);
        break;
      case 'arrow_hit':
        tone(180, 75, 0, 0.14, 'square', 0.09);
        break;
      case 'cupid_arrow':
        [587.33, 739.99, 880, 1174.66].forEach((f, i) => tone(f, f, i * 0.06, 0.3, 'sine', 0.07));
        break;
      case 'little_girl_peek':
        tone(660, 740, 0, 0.18, 'sine', 0.05);
        tone(820, 780, 0.22, 0.18, 'sine', 0.045);
        break;
      case 'staff_slam':
        tone(130, 52, 0, 0.28, 'triangle', 0.18);
        tone(392, 523.25, 0.08, 0.45, 'sine', 0.08);
        break;
      case 'werewolf_howl':
        tone(165, 310, 0, 0.42, 'sawtooth', 0.075);
        tone(310, 210, 0.42, 0.58, 'triangle', 0.08);
        break;
      case 'werewolf_slash':
        tone(380, 110, 0, 0.18, 'sawtooth', 0.12);
        tone(260, 90, 0.06, 0.18, 'triangle', 0.1);
        break;
      case 'white_wolf_slash':
        tone(760, 280, 0, 0.22, 'triangle', 0.1);
        tone(1180, 620, 0.05, 0.28, 'sine', 0.07);
        break;
      case 'tanner_surprised':
        tone(320, 760, 0, 0.18, 'triangle', 0.11);
        break;
      case 'tanner_celebrate':
        [392, 493.88, 587.33, 783.99, 659.25, 783.99, 1046.5].forEach((f, i) =>
          tone(f, f, i * 0.1, 0.16, 'triangle', 0.1)
        );
        break;
      case 'flute_melody':
        [587.33, 659.25, 739.99, 659.25, 880, 783.99].forEach((f, i) =>
          tone(f, f * 1.01, i * 0.16, 0.24, 'sine', 0.08)
        );
        break;
      case 'broken_heart':
        tone(440, 311.13, 0, 0.3, 'sine', 0.09);
        tone(311.13, 220, 0.26, 0.45, 'triangle', 0.08);
        break;
    }
  }

  private ensureContext(): AudioContext | null {
    if (this.muted || typeof window === 'undefined') return null;
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!this.ctx) {
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  public playSignatureSound(characterId: CharacterId): void {
    switch (characterId) {
      case 'blaze':
        this.playBlazeAwakening();
        break;
      case 'streamer':
        this.playStreamerHype();
        break;
      case 'nerdy':
        this.playNerdyIdea();
        break;
      case 'frost':
        this.playFrostArcane();
        break;
      case 'yuna':
        this.playYunaChimes();
        break;
      case 'wony':
        this.playWonyShowtime();
        break;
      case 'nova':
        this.playNovaCyberScan();
        break;
      case 'cr7':
        this.playCR7StadiumCheer();
        break;
      case 'm10':
        this.playM10Tribute();
        break;
      case 'neymar':
        this.playNeymarSambaPercussion();
        break;
      case 'female':
        this.playSoftChime(587.33, 880);
        break;
      case 'male':
      default:
        this.playSoftChime(523.25, 783.99);
        break;
    }
  }

  /** Blaze: Deep rising energy charge hum + crisp soft shockwave impact at 2.0s */
  private playBlazeAwakening(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    // Rising energy hum (0.4s -> 2.0s)
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(75, now + 0.35);
    osc.frequency.exponentialRampToValueAtTime(240, now + 1.95);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(220, now + 0.35);
    filter.frequency.exponentialRampToValueAtTime(1400, now + 1.95);

    gain.gain.setValueAtTime(0.001, now + 0.35);
    gain.gain.linearRampToValueAtTime(0.11, now + 1.2);
    gain.gain.linearRampToValueAtTime(0.16, now + 1.95);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 2.25);

    osc.connect(filter).connect(gain).connect(ctx.destination);
    osc.start(now + 0.35);
    osc.stop(now + 2.3);

    // Soft punchy shockwave impact at 2.0s
    const boom = ctx.createOscillator();
    const bGain = ctx.createGain();
    boom.type = 'sine';
    boom.frequency.setValueAtTime(150, now + 2.0);
    boom.frequency.exponentialRampToValueAtTime(42, now + 2.45);
    bGain.gain.setValueAtTime(0.24, now + 2.0);
    bGain.gain.exponentialRampToValueAtTime(0.001, now + 2.5);
    boom.connect(bGain).connect(ctx.destination);
    boom.start(now + 2.0);
    boom.stop(now + 2.55);
  }

  /** Streamer: Playful notification pops + upbeat cheering chord */
  private playStreamerHype(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    // Three bubbly chat notification pops
    const popTimes = [0.2, 0.85, 1.5];
    const popFreqs = [520, 660, 820];
    popTimes.forEach((t, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(popFreqs[idx] * 0.7, now + t);
      osc.frequency.exponentialRampToValueAtTime(popFreqs[idx] * 1.25, now + t + 0.09);
      gain.gain.setValueAtTime(0.14, now + t);
      gain.gain.exponentialRampToValueAtTime(0.001, now + t + 0.14);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now + t);
      osc.stop(now + t + 0.15);
    });

    // Cheerful major arpeggio burst at 1.75s
    [523.25, 659.25, 783.99, 1046.5].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + 1.75 + i * 0.06);
      gain.gain.setValueAtTime(0.1, now + 1.75 + i * 0.06);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 2.35 + i * 0.06);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now + 1.75 + i * 0.06);
      osc.stop(now + 2.4 + i * 0.06);
    });
  }

  /** Nerdy: Inquisitive "?" pluck followed by bright lightbulb idea ding */
  private playNerdyIdea(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    // Curious rising pluck
    const q = ctx.createOscillator();
    const qg = ctx.createGain();
    q.type = 'triangle';
    q.frequency.setValueAtTime(340, now + 0.15);
    q.frequency.exponentialRampToValueAtTime(480, now + 0.35);
    qg.gain.setValueAtTime(0.1, now + 0.15);
    qg.gain.exponentialRampToValueAtTime(0.001, now + 0.4);
    q.connect(qg).connect(ctx.destination);
    q.start(now + 0.15);
    q.stop(now + 0.42);

    // Bright lightbulb "DING!" at 0.95s
    [1318.5, 1975.5].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + 0.95);
      gain.gain.setValueAtTime(i === 0 ? 0.16 : 0.07, now + 0.95);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 1.9);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now + 0.95);
      osc.stop(now + 1.95);
    });
  }

  /** Frost: Ethereal crystalline shimmer and harmonic bells */
  private playFrostArcane(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const notes = [659.25, 783.99, 987.77, 1174.66, 1318.5, 1567.98];
    notes.forEach((freq, i) => {
      const t = now + 0.25 + i * 0.28;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.09, t + 0.08);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 1.15);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 1.2);
    });
  }

  /** Yuna: Soft filtered wind breeze + delicate pentatonic wind chimes */
  private playYunaChimes(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    // Soft filtered breeze (1.8s)
    const bufSize = Math.floor(ctx.sampleRate * 1.8);
    const buf = ctx.createBuffer(1, bufSize, ctx.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < bufSize; i++) ch[i] = (Math.random() * 2 - 1) * 0.35;

    const noise = ctx.createBufferSource();
    noise.buffer = buf;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(600, now + 0.2);
    bp.frequency.linearRampToValueAtTime(1100, now + 1.2);
    bp.Q.value = 3.5;

    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.001, now + 0.2);
    ng.gain.linearRampToValueAtTime(0.07, now + 0.9);
    ng.gain.exponentialRampToValueAtTime(0.001, now + 2.0);
    noise.connect(bp).connect(ng).connect(ctx.destination);
    noise.start(now + 0.2);
    noise.stop(now + 2.05);

    // Pentatonic chimes
    [880, 1046.5, 1174.66, 1567.98, 1760].forEach((freq, i) => {
      const t = now + 0.45 + i * 0.36;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.08, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 1.1);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 1.15);
    });
  }

  /** Wony: Original 4-beat upbeat synth-pop rhythmic cues + finishing sparkle chord */
  private playWonyShowtime(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const beatNotes = [523.25, 587.33, 659.25, 783.99, 880, 783.99, 1046.5];
    beatNotes.forEach((freq, i) => {
      const t = now + 0.15 + i * 0.38;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.11, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.3);
    });
  }

  /** Nova: Digital UI boot bleeps + sweeping sonar scan + glitch clicks */
  private playNovaCyberScan(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    // UI panel open bleeps
    [980, 1280, 1560].forEach((freq, i) => {
      const t = now + 0.2 + i * 0.16;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'square';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.045, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.08);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.09);
    });

    // Sweeping horizontal scan tone (0.9s -> 2.3s)
    const scan = ctx.createOscillator();
    const sg = ctx.createGain();
    scan.type = 'sine';
    scan.frequency.setValueAtTime(420, now + 0.9);
    scan.frequency.linearRampToValueAtTime(1180, now + 1.6);
    scan.frequency.linearRampToValueAtTime(520, now + 2.35);
    sg.gain.setValueAtTime(0.001, now + 0.9);
    sg.gain.linearRampToValueAtTime(0.08, now + 1.1);
    sg.gain.exponentialRampToValueAtTime(0.001, now + 2.45);
    scan.connect(sg).connect(ctx.destination);
    scan.start(now + 0.9);
    scan.stop(now + 2.5);

    // Complete confirmation double-beep at 2.6s
    [1320, 1760].forEach((freq, i) => {
      const t = now + 2.55 + i * 0.1;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.09, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.2);
    });
  }

  public playBallKick(power = 1): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(160 * power, now);
    osc.frequency.exponentialRampToValueAtTime(48, now + 0.14);
    g.gain.setValueAtTime(0.18 * Math.min(1.2, power), now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    osc.connect(g).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.17);
  }

  /** CR7: Jump whoosh + landing impact boom + original stadium crowd roar swell */
  private playCR7StadiumCheer(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    // Jump takeoff whoosh at 0.55s
    const whoosh = ctx.createOscillator();
    const wg = ctx.createGain();
    whoosh.type = 'triangle';
    whoosh.frequency.setValueAtTime(190, now + 0.55);
    whoosh.frequency.exponentialRampToValueAtTime(520, now + 1.0);
    wg.gain.setValueAtTime(0.001, now + 0.55);
    wg.gain.linearRampToValueAtTime(0.1, now + 0.78);
    wg.gain.exponentialRampToValueAtTime(0.001, now + 1.05);
    whoosh.connect(wg).connect(ctx.destination);
    whoosh.start(now + 0.55);
    whoosh.stop(now + 1.1);

    // Landing impact boom at 2.15s
    const boom = ctx.createOscillator();
    const bg = ctx.createGain();
    boom.type = 'sine';
    boom.frequency.setValueAtTime(145, now + 2.15);
    boom.frequency.exponentialRampToValueAtTime(38, now + 2.65);
    bg.gain.setValueAtTime(0.24, now + 2.15);
    bg.gain.exponentialRampToValueAtTime(0.001, now + 2.7);
    boom.connect(bg).connect(ctx.destination);
    boom.start(now + 2.15);
    boom.stop(now + 2.75);

    // Synthesized stadium crowd roar swell (2.15s -> 3.85s)
    const bufLen = Math.floor(ctx.sampleRate * 1.75);
    const buf = ctx.createBuffer(1, bufLen, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < bufLen; i++) data[i] = (Math.random() * 2 - 1) * 0.5;
    const noise = ctx.createBufferSource();
    noise.buffer = buf;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(650, now + 2.15);
    bp.frequency.linearRampToValueAtTime(1150, now + 2.75);
    bp.Q.value = 1.1;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.001, now + 2.15);
    ng.gain.linearRampToValueAtTime(0.14, now + 2.45);
    ng.gain.exponentialRampToValueAtTime(0.001, now + 3.85);
    noise.connect(bp).connect(ng).connect(ctx.destination);
    noise.start(now + 2.15);
    noise.stop(now + 3.9);
  }

  /** M10: Crisp rhythmic ball touches + uplifting skyward chord */
  private playM10Tribute(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    // 4 soft controlled ball touches (0.4s, 0.85s, 1.25s, 1.6s)
    [0.4, 0.85, 1.25, 1.6].forEach((t) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(175, now + t);
      osc.frequency.exponentialRampToValueAtTime(62, now + t + 0.1);
      g.gain.setValueAtTime(0.12, now + t);
      g.gain.exponentialRampToValueAtTime(0.001, now + t + 0.12);
      osc.connect(g).connect(ctx.destination);
      osc.start(now + t);
      osc.stop(now + t + 0.13);
    });

    // Uplifting skyward major-7th swell at 1.95s
    [523.25, 659.25, 783.99, 987.77, 1046.5].forEach((freq, i) => {
      const t = now + 1.95 + i * 0.14;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.09, t + 0.12);
      g.gain.exponentialRampToValueAtTime(0.001, t + 1.35);
      osc.connect(g).connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 1.4);
    });
  }

  /** Neymar: Original Samba-inspired percussion groove + playful trick pops */
  private playNeymarSambaPercussion(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    // Original syncopated Samba surdo/agogo percussion pattern (0.2s -> 4.4s)
    const pattern = [
      { t: 0.25, f: 140, type: 'sine' as OscillatorType },
      { t: 0.6, f: 165, type: 'sine' as OscillatorType },
      { t: 1.05, f: 220, type: 'triangle' as OscillatorType },
      { t: 1.5, f: 340, type: 'triangle' as OscillatorType },
      { t: 2.0, f: 110, type: 'sine' as OscillatorType },
      { t: 2.25, f: 680, type: 'triangle' as OscillatorType },
      { t: 2.45, f: 880, type: 'triangle' as OscillatorType },
      { t: 2.75, f: 110, type: 'sine' as OscillatorType },
      { t: 3.0, f: 680, type: 'triangle' as OscillatorType },
      { t: 3.25, f: 880, type: 'triangle' as OscillatorType },
      { t: 3.55, f: 1046.5, type: 'triangle' as OscillatorType },
      { t: 3.9, f: 783.99, type: 'triangle' as OscillatorType },
      { t: 4.25, f: 1174.66, type: 'sine' as OscillatorType },
    ];
    for (const hit of pattern) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = hit.type;
      osc.frequency.setValueAtTime(hit.f, now + hit.t);
      osc.frequency.exponentialRampToValueAtTime(hit.f * 0.72, now + hit.t + 0.14);
      g.gain.setValueAtTime(0.11, now + hit.t);
      g.gain.exponentialRampToValueAtTime(0.001, now + hit.t + 0.18);
      osc.connect(g).connect(ctx.destination);
      osc.start(now + hit.t);
      osc.stop(now + hit.t + 0.2);
    }
  }

  private playSoftChime(f1: number, f2: number): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    [f1, f2].forEach((f, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, now + i * 0.12);
      gain.gain.setValueAtTime(0.09, now + i * 0.12);
      gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.12 + 0.45);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now + i * 0.12);
      osc.stop(now + i * 0.12 + 0.48);
    });
  }
}
