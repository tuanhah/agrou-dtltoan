import { TimeOfDayPhase, WorldMapId } from '@/world/EnvironmentLayers';
import { dtlAudio } from './DtlAudioEngine';

export type AmbientSceneProfile =
  | 'silent'
  | 'tavern'
  | 'forest_day'
  | 'forest_night'
  | 'forest_dawn'
  | 'plaza'
  | 'spirit_forest'
  | 'victory';

/**
 * 100% original procedural Web Audio API ambient soundscape controller.
 * Synthesizes warm, clearly audible, cross-fading atmospheric audio for:
 * - Daytime forest breeze, river water, melodic multi-note songbirds & campfire crackle
 * - Nighttime crickets, soft wind, nocturnal owl hoots, campfire crackle & distant wolf howl
 * - Cozy medieval tavern hearth ambience
 * - Peaceful Spirit Forest pentatonic wind chimes & breeze
 *
 * Properly unlocks on first user gesture and tracks DtlAudioEngine volume & mute settings.
 */
export class AmbientSoundManager {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private noiseGain: GainNode | null = null;
  private noiseFilter: BiquadFilterNode | null = null;
  private started = false;
  private muted = false;
  private unlockBound = false;
  private paused = false;
  private activeProfile: AmbientSceneProfile = 'silent';
  private eventTimerMs = 900;

  constructor() {
    this.muted = dtlAudio.isMuted();
    this.bindAutoplayUnlock();
    dtlAudio.onPreferencesChange((prefs) => {
      this.muted = prefs.muted;
      this.applyGain();
    });
  }

  private bindAutoplayUnlock(): void {
    if (this.unlockBound || typeof window === 'undefined') return;
    this.unlockBound = true;
    const unlock = () => {
      if (this.activeProfile === 'silent' || this.muted) return;
      if (this.ensureEngine()) {
        this.applyProfileBed(this.activeProfile);
      }
    };
    window.addEventListener('pointerdown', unlock, { passive: true, capture: true });
    window.addEventListener('keydown', unlock, { passive: true, capture: true });
    window.addEventListener('touchstart', unlock, { passive: true, capture: true });
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    this.applyGain();
  }

  /** Out of the village its sounds stop too; the wind bed loops by itself and would go on forever. */
  public setPaused(paused: boolean): void {
    if (this.paused === paused) return;
    this.paused = paused;
    if (paused) this.ctx?.suspend().catch(() => {});
    else if (this.activeProfile !== 'silent' && this.ensureEngine()) this.applyProfileBed(this.activeProfile);
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public getActiveProfile(): AmbientSceneProfile {
    return this.activeProfile;
  }

  private applyGain(): void {
    if (!this.masterGain || !this.ctx) return;
    const sfxScale = dtlAudio.getEffectiveSfxVolume();
    const target =
      this.muted || this.activeProfile === 'silent' || sfxScale <= 0.001
        ? 0.0001
        : 0.42 * sfxScale;
    this.masterGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.3);
  }

  private ensureEngine(): boolean {
    if (this.muted || this.paused || typeof window === 'undefined') return false;
    const AudioCtx =
      window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return false;
    if (!this.ctx) {
      try {
        this.ctx = new AudioCtx();
        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.value = 0.0001;
        this.masterGain.connect(this.ctx.destination);

        // Continuous warm pink-noise bed (wind / river / hearth murmur)
        const bufSize = this.ctx.sampleRate * 2;
        const buf = this.ctx.createBuffer(1, bufSize, this.ctx.sampleRate);
        const data = buf.getChannelData(0);
        let b0 = 0;
        let b1 = 0;
        let b2 = 0;
        for (let i = 0; i < bufSize; i++) {
          const white = Math.random() * 2 - 1;
          b0 = 0.997 * b0 + white * 0.029;
          b1 = 0.985 * b1 + white * 0.032;
          b2 = 0.95 * b2 + white * 0.048;
          data[i] = (b0 + b1 + b2) * 0.42;
        }
        const src = this.ctx.createBufferSource();
        src.buffer = buf;
        src.loop = true;

        this.noiseFilter = this.ctx.createBiquadFilter();
        this.noiseFilter.type = 'bandpass';
        this.noiseFilter.frequency.value = 420;
        this.noiseFilter.Q.value = 0.75;

        this.noiseGain = this.ctx.createGain();
        this.noiseGain.gain.value = 0.001;

        src.connect(this.noiseFilter).connect(this.noiseGain).connect(this.masterGain);
        src.start();
        this.started = true;
      } catch {
        return false;
      }
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.started;
  }

  public syncToMap(mapId: WorldMapId, phase: TimeOfDayPhase): void {
    let next: AmbientSceneProfile = 'forest_day';
    if (mapId === 'classic') next = 'silent';
    else if (mapId === 'lobby') next = 'tavern';
    else if (mapId === 'spirit_forest') next = 'spirit_forest';
    else if (mapId === 'judgment_plaza') next = 'plaza';
    else if (mapId.startsWith('victory')) next = 'victory';
    else if (phase === 'night') next = 'forest_night';
    else if (phase === 'dawn') next = 'forest_dawn';
    else next = 'forest_day';

    this.setProfile(next);
  }

  public setProfile(profile: AmbientSceneProfile): void {
    if (this.activeProfile === profile) {
      if (profile !== 'silent' && !this.paused && this.ctx?.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return;
    }
    this.activeProfile = profile;
    if (profile === 'silent') {
      this.applyGain();
      return;
    }
    if (!this.ensureEngine()) return;
    this.applyProfileBed(profile);
  }

  private applyProfileBed(profile: Exclude<AmbientSceneProfile, 'silent'>): void {
    if (!this.ctx || !this.masterGain || !this.noiseFilter || !this.noiseGain) return;
    const now = this.ctx.currentTime;
    this.applyGain();

    const bedSettings: Record<Exclude<AmbientSceneProfile, 'silent'>, { freq: number; gain: number }> = {
      tavern: { freq: 220, gain: 0.24 },
      forest_day: { freq: 540, gain: 0.2 },
      forest_dawn: { freq: 450, gain: 0.18 },
      forest_night: { freq: 300, gain: 0.22 },
      plaza: { freq: 480, gain: 0.16 },
      spirit_forest: { freq: 680, gain: 0.15 },
      victory: { freq: 360, gain: 0.13 },
    };
    const cfg = bedSettings[profile];
    this.noiseFilter.frequency.setTargetAtTime(cfg.freq, now, 0.55);
    this.noiseGain.gain.setTargetAtTime(cfg.gain, now, 0.55);
  }

  public update(deltaMs: number): void {
    if (this.muted || !this.started || !this.ctx || this.ctx.state !== 'running') return;
    if (this.activeProfile === 'silent') return;

    this.eventTimerMs -= deltaMs;
    if (this.eventTimerMs > 0) return;

    // Lively organic ambient cues (songbirds, campfire crackle, crickets, owls, wolf howl, chimes)
    this.eventTimerMs = 1150 + Math.random() * 1950;

    switch (this.activeProfile) {
      case 'forest_day':
      case 'forest_dawn': {
        const r = Math.random();
        if (r < 0.55) this.playBirdChirp();
        else this.playCampfireCrackle();
        break;
      }
      case 'forest_night': {
        const r = Math.random();
        if (r < 0.14) this.playDistantWolfHowl();
        else if (r < 0.34) this.playOwlHoot();
        else if (r < 0.72) this.playNightCricket();
        else this.playCampfireCrackle();
        break;
      }
      case 'tavern':
      case 'plaza':
        this.playCampfireCrackle();
        break;
      case 'spirit_forest':
        this.playSpiritChime();
        break;
      default:
        break;
    }
  }

  private playBirdChirp(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const base = 1750 + Math.random() * 620;
    const count = Math.random() < 0.5 ? 2 : 3;
    for (let i = 0; i < count; i++) {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      const t = now + i * 0.125;
      const pitch = base * (i === 1 ? 1.12 : 1);
      osc.frequency.setValueAtTime(pitch, t);
      osc.frequency.exponentialRampToValueAtTime(pitch * 1.26, t + 0.075);
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.11, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.1);
      osc.connect(g).connect(this.masterGain);
      osc.start(t);
      osc.stop(t + 0.12);
    }
  }

  private playCampfireCrackle(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const pops = 1 + Math.floor(Math.random() * 2);
    for (let p = 0; p < pops; p++) {
      const t = now + p * (0.08 + Math.random() * 0.12);
      const len = Math.floor(this.ctx.sampleRate * 0.038);
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) {
        d[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len * 0.24));
      }
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      const hp = this.ctx.createBiquadFilter();
      hp.type = 'bandpass';
      hp.frequency.value = 1800 + Math.random() * 1100;
      hp.Q.value = 1.2;
      const g = this.ctx.createGain();
      g.gain.value = 0.16;
      src.connect(hp).connect(g).connect(this.masterGain);
      src.start(t);
    }
  }

  private playNightCricket(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    for (let i = 0; i < 4; i++) {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = 3850 + (i % 2) * 140;
      const t = now + i * 0.07;
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.05, t + 0.014);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.052);
      osc.connect(g).connect(this.masterGain);
      osc.start(t);
      osc.stop(t + 0.058);
    }
  }

  private playOwlHoot(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const pattern = [
      { t: 0, dur: 0.28, f0: 440, f1: 392 },
      { t: 0.42, dur: 0.16, f0: 415, f1: 392 },
      { t: 0.62, dur: 0.34, f0: 392, f1: 349 },
    ];
    for (const h of pattern) {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(h.f0, now + h.t);
      osc.frequency.exponentialRampToValueAtTime(h.f1, now + h.t + h.dur);
      g.gain.setValueAtTime(0.001, now + h.t);
      g.gain.linearRampToValueAtTime(0.085, now + h.t + 0.05);
      g.gain.exponentialRampToValueAtTime(0.001, now + h.t + h.dur);
      osc.connect(g).connect(this.masterGain);
      osc.start(now + h.t);
      osc.stop(now + h.t + h.dur + 0.02);
    }
  }

  private playDistantWolfHowl(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const lp = this.ctx.createBiquadFilter();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(195, now);
    osc.frequency.exponentialRampToValueAtTime(355, now + 0.65);
    osc.frequency.exponentialRampToValueAtTime(215, now + 1.65);
    lp.type = 'lowpass';
    lp.frequency.value = 820;
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.11, now + 0.45);
    g.gain.exponentialRampToValueAtTime(0.001, now + 1.7);
    osc.connect(lp).connect(g).connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 1.75);
  }

  private playSpiritChime(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const pentatonic = [523.25, 587.33, 659.25, 783.99, 987.77];
    const freq = pentatonic[Math.floor(Math.random() * pentatonic.length)];
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = freq;
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.1, now + 0.06);
    g.gain.exponentialRampToValueAtTime(0.001, now + 1.35);
    osc.connect(g).connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 1.4);
  }
}
