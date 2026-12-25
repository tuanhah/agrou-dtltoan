import { EmoteName } from '@/multiplayer/PlayerState';

export type DtlMusicMood =
  | 'silent'
  | 'title'
  | 'tavern'
  | 'day'
  | 'vote'
  | 'night'
  | 'victory'
  | 'defeat';

export type DtlUiCue =
  | 'hover'
  | 'click'
  | 'confirm'
  | 'cancel'
  | 'open'
  | 'close'
  | 'error'
  | 'toast'
  | 'coin';

export type DtlPhaseCue =
  | 'match_start'
  | 'role_reveal_villager'
  | 'role_reveal_werewolf'
  | 'role_reveal_neutral'
  | 'night_fall'
  | 'dawn_break'
  | 'village_bell'
  | 'wolf_howl'
  | 'rooster'
  | 'vote_open'
  | 'chief_election'
  | 'mayor_elected'
  | 'countdown_tick'
  | 'turn_alert'
  | 'victory'
  | 'defeat';

export interface DtlAudioPreferences {
  muted: boolean;
  musicVolume: number; // 0..1
  sfxVolume: number; // 0..1
}

export interface DtlAudioTelemetry {
  unlocked: boolean;
  contextState: string;
  muted: boolean;
  musicVolume: number;
  sfxVolume: number;
  musicMood: DtlMusicMood;
  voiceDucked: boolean;
  recentCues: string[];
  totalPlayedCount: number;
}

const STORAGE_KEY = 'dtl_audio_prefs_v1';

const DEFAULT_PREFS: DtlAudioPreferences = {
  muted: false,
  musicVolume: 0.62,
  sfxVolume: 0.85,
};

function clamp01(v: number, fallback: number): number {
  return Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : fallback;
}

function loadPrefs(): DtlAudioPreferences {
  if (typeof window === 'undefined') return { ...DEFAULT_PREFS };
  try {
    const raw = window.localStorage?.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_PREFS };
    const parsed = JSON.parse(raw) as Partial<DtlAudioPreferences>;
    return {
      muted: Boolean(parsed.muted),
      musicVolume: clamp01(Number(parsed.musicVolume), DEFAULT_PREFS.musicVolume),
      sfxVolume: clamp01(Number(parsed.sfxVolume), DEFAULT_PREFS.sfxVolume),
    };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

function savePrefs(prefs: DtlAudioPreferences): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage?.setItem(STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore private-mode storage errors
  }
}

/**
 * Musical motifs per scene mood (frequencies in Hz):
 * Crafted with warm acoustic medieval folk intervals (D-minor mystery, G-major cozy tavern,
 * F-major pastoral village day, D-dorian voting pulse, E-minor nocturnal suspense).
 */
interface MoodPattern {
  stepMs: number;
  bass: ReadonlyArray<number | null>;
  arp: ReadonlyArray<number | null>;
  melody: ReadonlyArray<number | null>;
  drum: ReadonlyArray<number>; // 0=none, 1=soft wood tap, 2=deep bodhran thump
  padChord: readonly number[];
  level: number;
  arpType: OscillatorType;
}

const MOOD_PATTERNS: Record<Exclude<DtlMusicMood, 'silent' | 'victory' | 'defeat'>, MoodPattern> = {
  // Title / Auth: Moonlit mysterious harp & warm low cello in D minor
  title: {
    stepMs: 420,
    bass: [146.83, null, null, null, 116.54, null, null, null, 130.81, null, null, null, 110.0, null, null, null],
    arp: [293.66, 349.23, 440.0, 587.33, 349.23, 440.0, 523.25, 440.0, 261.63, 329.63, 392.0, 523.25, 220.0, 293.66, 329.63, 440.0],
    melody: [587.33, null, null, 523.25, 440.0, null, 349.23, null, 392.0, null, 523.25, null, 440.0, null, null, null],
    drum: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    padChord: [146.83, 220.0, 349.23],
    level: 0.34,
    arpType: 'triangle',
  },
  // Lobby / Waiting Tavern: Warm inviting G-major medieval tavern lute & gentle wood rhythm
  tavern: {
    stepMs: 320,
    bass: [196.0, null, 146.83, null, 164.81, null, 146.83, null, 130.81, null, 196.0, null, 146.83, null, 110.0, null],
    arp: [392.0, 493.88, 587.33, 493.88, 329.63, 493.88, 587.33, 493.88, 261.63, 392.0, 523.25, 392.0, 293.66, 440.0, 587.33, 440.0],
    melody: [587.33, null, 659.25, 587.33, 493.88, null, 392.0, null, 523.25, null, 587.33, 493.88, 440.0, null, null, null],
    drum: [2, 0, 1, 0, 2, 0, 1, 1, 2, 0, 1, 0, 2, 0, 1, 0],
    padChord: [196.0, 293.66, 392.0],
    level: 0.36,
    arpType: 'triangle',
  },
  // Village Day Discussion: Bright peaceful pastoral flute & plucked folk harp in F major
  day: {
    stepMs: 370,
    bass: [174.61, null, null, null, 130.81, null, null, null, 146.83, null, null, null, 116.54, null, 130.81, null],
    arp: [349.23, 440.0, 523.25, 440.0, 261.63, 392.0, 523.25, 392.0, 293.66, 440.0, 587.33, 440.0, 233.08, 349.23, 392.0, 523.25],
    melody: [523.25, null, 587.33, null, 698.46, null, 523.25, null, 440.0, null, 523.25, 440.0, 392.0, null, null, null],
    drum: [2, 0, 0, 1, 0, 0, 1, 0, 2, 0, 0, 1, 0, 0, 1, 0],
    padChord: [174.61, 261.63, 349.23],
    level: 0.3,
    arpType: 'triangle',
  },
  // Day Vote / Chief Election: Tense rhythmic tabletop suspense in D Dorian
  vote: {
    stepMs: 265,
    bass: [146.83, null, 146.83, null, 130.81, null, 146.83, null, 116.54, null, 130.81, null, 110.0, null, 130.81, null],
    arp: [293.66, null, 440.0, 349.23, 261.63, null, 392.0, 329.63, 233.08, null, 349.23, 293.66, 220.0, null, 329.63, 293.66],
    melody: [null, null, 587.33, null, null, null, 523.25, null, null, null, 466.16, null, 440.0, null, null, null],
    drum: [2, 0, 1, 0, 2, 1, 1, 0, 2, 0, 1, 0, 2, 1, 2, 1],
    padChord: [146.83, 220.0, 293.66],
    level: 0.33,
    arpType: 'triangle',
  },
  // Night Phase: Quiet suspenseful moonlit chimes & soft nocturnal pulse in E minor
  night: {
    stepMs: 540,
    bass: [164.81, null, null, null, null, null, 123.47, null, 130.81, null, null, null, 110.0, null, null, null],
    arp: [329.63, null, 493.88, null, 392.0, null, null, null, 261.63, null, 392.0, null, 246.94, null, 329.63, null],
    melody: [659.25, null, null, null, 587.33, null, null, null, 523.25, null, null, null, 493.88, null, null, null],
    drum: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    padChord: [164.81, 246.94, 329.63],
    level: 0.25,
    arpType: 'sine',
  },
};

/**
 * Unified DTL Audio Engine:
 * - Adaptive medieval-fantasy procedural BGM across Title, Tavern Lobby, Village Day, Vote, Night & Ending.
 * - Warm wooden UI feedback, 10 distinct emote sounds, footsteps/jump/sit/stand, chat & mic cues,
 *   phase-transition horns/bells/fanfares, and final-5s countdown ticks.
 * - Automatic voice-chat ducking so teammates' voices are always crystal clear.
 * - Single shared autoplay unlock, tab-visibility suspension, and persistent volume settings.
 */
export class DtlAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private bgmGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private padOscs: OscillatorNode[] = [];
  private padGain: GainNode | null = null;

  private prefs: DtlAudioPreferences = loadPrefs();
  private mood: DtlMusicMood = 'silent';
  private voiceDucked = false;
  private narration: AudioBufferSourceNode | null = null;
  private voiceFiles = new Map<string, Promise<AudioBuffer | null>>();
  private tabHidden = false;
  private unlocked = false;
  private unlockBound = false;
  private uiSoundsBound = false;

  private bgmTimer: number | null = null;
  private bgmStep = 0;
  /** Goes up with every stop, so that a line still loading stays silent. */
  private voiceTurn = 0;
  private lastCueTime = new Map<string, number>();
  private recentCues: string[] = [];
  private totalPlayedCount = 0;
  private listeners = new Set<(prefs: DtlAudioPreferences) => void>();

  public init(): void {
    this.bindAutoplayUnlock();
    this.bindGlobalUiSounds();
  }

  public getPreferences(): Readonly<DtlAudioPreferences> {
    return { ...this.prefs };
  }

  public isMuted(): boolean {
    return this.prefs.muted;
  }

  public getEffectiveSfxVolume(): number {
    return this.prefs.muted ? 0 : this.prefs.sfxVolume;
  }

  public getEffectiveMusicVolume(): number {
    return this.prefs.muted ? 0 : this.prefs.musicVolume;
  }

  public onPreferencesChange(cb: (prefs: DtlAudioPreferences) => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  public setMuted(muted: boolean): void {
    if (this.prefs.muted === muted) return;
    this.prefs = { ...this.prefs, muted };
    savePrefs(this.prefs);
    this.applyMixerGains();
    this.notifyListeners();
  }

  public setMusicVolume(volume: number): void {
    const next = clamp01(volume, DEFAULT_PREFS.musicVolume);
    if (Math.abs(this.prefs.musicVolume - next) < 0.005) return;
    this.prefs = { ...this.prefs, musicVolume: next };
    savePrefs(this.prefs);
    this.applyMixerGains();
    this.notifyListeners();
  }

  public setSfxVolume(volume: number): void {
    const next = clamp01(volume, DEFAULT_PREFS.sfxVolume);
    if (Math.abs(this.prefs.sfxVolume - next) < 0.005) return;
    this.prefs = { ...this.prefs, sfxVolume: next };
    savePrefs(this.prefs);
    this.applyMixerGains();
    this.notifyListeners();
  }

  /** Softly ducks BGM while players are speaking on Voice Chat so speech always stays clear. */
  public setVoiceDucking(active: boolean): void {
    if (this.voiceDucked === active) return;
    this.voiceDucked = active;
    this.applyMixerGains();
  }

  public getMusicMood(): DtlMusicMood {
    return this.mood;
  }

  /** Transitions the adaptive procedural soundtrack cleanly to the current screen / match phase. */
  public setMusicMood(next: DtlMusicMood): void {
    if (this.mood === next) return;
    this.mood = next;
    this.bgmStep = 0;

    if (next === 'victory') {
      this.stopBgmLoop();
      this.playPhase('victory');
      return;
    }
    if (next === 'defeat') {
      this.stopBgmLoop();
      this.playPhase('defeat');
      return;
    }
    if (next === 'silent') {
      this.stopBgmLoop();
      return;
    }

    if (this.unlocked) {
      this.startBgmLoop();
    }
  }

  public bindAutoplayUnlock(): void {
    if (this.unlockBound || typeof window === 'undefined') return;
    this.unlockBound = true;

    const unlock = () => {
      this.unlocked = true;
      const ctx = this.ensureContext();
      if (ctx && ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }
      this.applyMixerGains();
      if (
        this.mood !== 'silent' &&
        this.mood !== 'victory' &&
        this.mood !== 'defeat' &&
        this.bgmTimer === null
      ) {
        this.startBgmLoop();
      }
    };

    window.addEventListener('pointerdown', unlock, { passive: true, capture: true });
    window.addEventListener('keydown', unlock, { passive: true, capture: true });
    window.addEventListener('touchstart', unlock, { passive: true, capture: true });

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        this.tabHidden = document.hidden;
        this.applyMixerGains();
      });
    }
  }

  /**
   * Attaches tactile wooden click & hover audio across all DTL interactive UI controls
   * (Title, Auth, Lobby, Modals, HUD, Voting Board, Role Intro) via a single lightweight delegate.
   */
  public bindGlobalUiSounds(): void {
    if (this.uiSoundsBound || typeof document === 'undefined') return;
    this.uiSoundsBound = true;

    const BTN_SELECTOR =
      'button:not(:disabled), [role="button"]:not([aria-disabled="true"]), .dtl-auth-tab, .cv-tabs button, .vhud-row:not(:disabled), .gh-seat:not([aria-disabled="true"])';
    let lastHovered: Element | null = null;

    document.addEventListener(
      'pointerover',
      (e) => {
        const el = (e.target as Element | null)?.closest?.(BTN_SELECTOR);
        if (!el || el === lastHovered) return;
        lastHovered = el;
        if (!this.unlocked) return;
        this.playUi('hover');
      },
      { passive: true }
    );

    document.addEventListener(
      'pointerdown',
      (e) => {
        const el = (e.target as Element | null)?.closest?.(BTN_SELECTOR);
        if (!el) return;
        // Unlock immediately on this gesture so the very first click plays crisply!
        this.unlocked = true;
        const ctx = this.ensureContext();
        if (ctx && ctx.state === 'suspended') {
          ctx.resume().catch(() => {});
        }
        if (
          this.mood !== 'silent' &&
          this.mood !== 'victory' &&
          this.mood !== 'defeat' &&
          this.bgmTimer === null
        ) {
          this.startBgmLoop();
        }

        // Skip generic click on emote slots (each emote plays its own custom expressive SFX!)
        if (el.classList.contains('gh-emote')) return;
        // Skip generic click on chat send (chat plays its own parchment pop)
        if (el.id === 'cv-send-btn') return;

        const cls = el.className?.toString() ?? '';
        const id = el.id ?? '';
        if (
          cls.includes('close') ||
          id.includes('close') ||
          id.includes('cancel') ||
          id.includes('back') ||
          id.includes('leave') ||
          id.includes('logout')
        ) {
          this.playUi('cancel');
        } else if (
          cls.includes('gold') ||
          cls.includes('green') ||
          cls.includes('primary') ||
          id === 'dtl-auth-submit' ||
          id === 'dtl-btn-quick-play' ||
          id === 'vhud-confirm-btn' ||
          id === 'dtl-ri-ack'
        ) {
          this.playUi('confirm');
        } else {
          this.playUi('click');
        }
      },
      { passive: true, capture: true }
    );
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;

    if (!this.ctx) {
      try {
        this.ctx = new AudioCtx();
        const compressor = this.ctx.createDynamicsCompressor();
        compressor.threshold.value = -16;
        compressor.knee.value = 18;
        compressor.ratio.value = 4;
        compressor.attack.value = 0.008;
        compressor.release.value = 0.16;

        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.value = this.prefs.muted ? 0 : 0.92;

        this.bgmGain = this.ctx.createGain();
        this.bgmGain.gain.value = 0.0001;

        this.sfxGain = this.ctx.createGain();
        this.sfxGain.gain.value = this.prefs.sfxVolume;

        this.bgmGain.connect(this.masterGain);
        this.sfxGain.connect(this.masterGain);
        this.masterGain.connect(compressor);
        compressor.connect(this.ctx.destination);
      } catch {
        return null;
      }
    }
    if (this.ctx.state === 'suspended' && this.unlocked) {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private applyMixerGains(): void {
    if (!this.ctx || !this.masterGain || !this.bgmGain || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const active = !this.prefs.muted && !this.tabHidden;
    this.masterGain.gain.setTargetAtTime(active ? 0.92 : 0.0001, now, 0.08);
    this.sfxGain.gain.setTargetAtTime(active ? this.prefs.sfxVolume : 0.0001, now, 0.06);

    const pat =
      this.mood !== 'silent' && this.mood !== 'victory' && this.mood !== 'defeat'
        ? MOOD_PATTERNS[this.mood]
        : null;
    const duck = this.voiceDucked || this.narration ? 0.34 : 1;
    const targetBgm = active && pat ? this.prefs.musicVolume * pat.level * duck : 0.0001;
    this.bgmGain.gain.setTargetAtTime(Math.max(0.0001, targetBgm), now, duck < 1 ? 0.2 : 0.6);
  }

  /** Loads a spoken line ahead of time; null when it cannot be loaded. */
  public preloadVoice(url: string): Promise<AudioBuffer | null> {
    const ctx = this.ensureContext();
    if (!ctx) return Promise.resolve(null);
    let file = this.voiceFiles.get(url);
    if (!file) {
      file = fetch(url).then((r) => r.arrayBuffer()).then((data) => ctx.decodeAudioData(data)).catch(() => {
        this.voiceFiles.delete(url);
        return null;
      });
      this.voiceFiles.set(url, file);
    }
    return file;
  }

  /** Speaks a recorded line over softer music; done when it ends, or at once if nothing can be heard. */
  public async playVoice(url: string): Promise<void> {
    if (this.prefs.muted || !this.unlocked) return;
    const turn = this.voiceTurn;
    const buffer = await this.preloadVoice(url);
    // Stopped while the file was still loading
    if (turn !== this.voiceTurn) return;
    if (!buffer || !this.ctx || !this.sfxGain) return;
    const source = this.ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(this.sfxGain);
    this.narration = source;
    this.applyMixerGains();
    this.recentCues.push(`voice:${url.split('/').pop()}`);
    if (this.recentCues.length > 40) this.recentCues.shift();
    await new Promise<void>((done) => {
      source.onended = () => done();
      // A sleeping sound device never reports the end
      window.setTimeout(done, buffer.duration * 1000 + 600);
      source.start();
    });
    if (this.narration === source) this.narration = null;
    this.applyMixerGains();
  }

  public stopVoice(): void {
    this.voiceTurn += 1;
    this.narration?.stop();
  }

  private notifyListeners(): void {
    const snap = this.getPreferences();
    this.listeners.forEach((cb) => cb(snap));
  }

  private canFire(cueKey: string, minGapMs: number): boolean {
    const now = Date.now();
    const prev = this.lastCueTime.get(cueKey) ?? 0;
    if (now - prev < minGapMs) return false;
    this.lastCueTime.set(cueKey, now);
    return true;
  }

  private recordCue(name: string): void {
    this.totalPlayedCount += 1;
    this.recentCues.push(name);
    if (this.recentCues.length > 40) this.recentCues.shift();
  }

  // =========================================================================
  // 1. ADAPTIVE MEDIEVAL-FANTASY PROCEDURAL BGM SEQUENCER
  // =========================================================================

  private startBgmLoop(): void {
    this.stopBgmLoop();
    if (this.mood === 'silent' || this.mood === 'victory' || this.mood === 'defeat') return;
    if (typeof window === 'undefined') return;
    const ctx = this.ensureContext();
    if (!ctx || !this.bgmGain) return;

    const pattern = MOOD_PATTERNS[this.mood];
    this.applyMixerGains();
    this.startPadDrone(pattern.padChord);

    const tick = () => {
      if (this.prefs.muted || this.tabHidden || !this.ctx || !this.bgmGain) return;
      if (this.ctx.state !== 'running') return;
      if (this.mood === 'silent' || this.mood === 'victory' || this.mood === 'defeat') return;

      const p = MOOD_PATTERNS[this.mood];
      const idx = this.bgmStep % p.arp.length;
      const now = this.ctx.currentTime + 0.015;

      const bass = p.bass[idx];
      if (bass) this.playBgmPluck(bass, now, 0.95, 0.34, 'triangle', 460);

      const arp = p.arp[idx];
      if (arp) this.playBgmPluck(arp, now, 0.52, 0.2, p.arpType, 1650);

      const mel = p.melody[idx];
      if (mel && (this.bgmStep >= 16 || this.mood === 'title')) {
        // Gentle flute/celesta melody enters warmly on phrase 2 (or immediately on Title)
        this.playBgmFlute(mel, now, p.stepMs / 1000 * 1.8, 0.14);
      }

      const drum = p.drum[idx] ?? 0;
      if (drum === 2) this.playBgmDrum(now, 108, 0.18);
      else if (drum === 1) this.playBgmWoodRim(now, 0.075);

      this.bgmStep += 1;
    };

    tick();
    this.bgmTimer = window.setInterval(tick, pattern.stepMs);
  }

  private stopBgmLoop(): void {
    if (this.bgmTimer !== null && typeof window !== 'undefined') {
      window.clearInterval(this.bgmTimer);
      this.bgmTimer = null;
    }
    this.stopPadDrone();
    this.applyMixerGains();
  }

  private startPadDrone(chord: readonly number[]): void {
    this.stopPadDrone();
    if (!this.ctx || !this.bgmGain) return;
    const now = this.ctx.currentTime;
    const padGain = this.ctx.createGain();
    padGain.gain.setValueAtTime(0.0001, now);
    padGain.gain.linearRampToValueAtTime(0.08, now + 1.4);

    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 540;
    padGain.connect(lp).connect(this.bgmGain);
    this.padGain = padGain;

    this.padOscs = chord.map((freq, i) => {
      const osc = this.ctx!.createOscillator();
      osc.type = i === 0 ? 'triangle' : 'sine';
      osc.frequency.value = freq;
      osc.detune.value = (i - 1) * 4;
      osc.connect(padGain);
      osc.start(now);
      return osc;
    });
  }

  private stopPadDrone(): void {
    if (this.padGain && this.ctx) {
      const now = this.ctx.currentTime;
      try {
        this.padGain.gain.setTargetAtTime(0.0001, now, 0.25);
      } catch {}
    }
    const oscs = this.padOscs;
    this.padOscs = [];
    this.padGain = null;
    if (oscs.length > 0 && this.ctx) {
      const stopAt = this.ctx.currentTime + 0.65;
      for (const osc of oscs) {
        try {
          osc.stop(stopAt);
        } catch {}
      }
    }
  }

  private playBgmPluck(
    freq: number,
    startAt: number,
    dur: number,
    vol: number,
    type: OscillatorType,
    cutoffHz: number
  ): void {
    if (!this.ctx || !this.bgmGain) return;
    const osc = this.ctx.createOscillator();
    const lp = this.ctx.createBiquadFilter();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, startAt);
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(cutoffHz, startAt);
    lp.frequency.exponentialRampToValueAtTime(Math.max(240, cutoffHz * 0.28), startAt + dur);
    g.gain.setValueAtTime(0.0001, startAt);
    g.gain.linearRampToValueAtTime(vol, startAt + 0.014);
    g.gain.exponentialRampToValueAtTime(0.0001, startAt + dur);
    osc.connect(lp).connect(g).connect(this.bgmGain);
    osc.start(startAt);
    osc.stop(startAt + dur + 0.03);
  }

  private playBgmFlute(freq: number, startAt: number, dur: number, vol: number): void {
    if (!this.ctx || !this.bgmGain) return;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq * 0.992, startAt);
    osc.frequency.linearRampToValueAtTime(freq, startAt + 0.06);
    g.gain.setValueAtTime(0.0001, startAt);
    g.gain.linearRampToValueAtTime(vol, startAt + 0.09);
    g.gain.exponentialRampToValueAtTime(0.0001, startAt + dur);
    osc.connect(g).connect(this.bgmGain);
    osc.start(startAt);
    osc.stop(startAt + dur + 0.04);
  }

  private playBgmDrum(startAt: number, pitchHz: number, vol: number): void {
    if (!this.ctx || !this.bgmGain) return;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(pitchHz, startAt);
    osc.frequency.exponentialRampToValueAtTime(48, startAt + 0.14);
    g.gain.setValueAtTime(0.0001, startAt);
    g.gain.linearRampToValueAtTime(vol, startAt + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, startAt + 0.16);
    osc.connect(g).connect(this.bgmGain);
    osc.start(startAt);
    osc.stop(startAt + 0.18);
  }

  private playBgmWoodRim(startAt: number, vol: number): void {
    if (!this.ctx || !this.bgmGain) return;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(780, startAt);
    osc.frequency.exponentialRampToValueAtTime(420, startAt + 0.04);
    g.gain.setValueAtTime(0.0001, startAt);
    g.gain.linearRampToValueAtTime(vol, startAt + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, startAt + 0.045);
    osc.connect(g).connect(this.bgmGain);
    osc.start(startAt);
    osc.stop(startAt + 0.055);
  }

  // =========================================================================
  // 2. CORE SFX SYNTHESIS HELPERS (WARM ORGANIC VOICES)
  // =========================================================================

  private tone(
    freqStart: number,
    freqEnd: number,
    offsetSec: number,
    durSec: number,
    type: OscillatorType = 'triangle',
    vol = 0.14,
    cutoffHz?: number
  ): void {
    if (this.prefs.muted || this.prefs.sfxVolume <= 0.001) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxGain) return;
    const now = ctx.currentTime + offsetSec;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(25, freqStart), now);
    if (freqEnd !== freqStart) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(25, freqEnd), now + durSec);
    }
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(vol, now + Math.min(0.018, durSec * 0.2));
    g.gain.exponentialRampToValueAtTime(0.0001, now + durSec);

    if (cutoffHz) {
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = cutoffHz;
      osc.connect(lp).connect(g).connect(this.sfxGain);
    } else {
      osc.connect(g).connect(this.sfxGain);
    }
    osc.start(now);
    osc.stop(now + durSec + 0.025);
  }

  private noise(
    offsetSec: number,
    durSec: number,
    filterType: BiquadFilterType,
    freqStart: number,
    freqEnd: number,
    q: number,
    vol: number
  ): void {
    if (this.prefs.muted || this.prefs.sfxVolume <= 0.001) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxGain) return;
    const now = ctx.currentTime + offsetSec;
    const len = Math.max(32, Math.floor(ctx.sampleRate * durSec));
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      const env = Math.sin((i / len) * Math.PI);
      data[i] = (Math.random() * 2 - 1) * env;
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(freqStart, now);
    if (freqEnd !== freqStart) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(60, freqEnd), now + durSec);
    }
    filter.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(vol, now + Math.min(0.015, durSec * 0.25));
    g.gain.exponentialRampToValueAtTime(0.0001, now + durSec);
    src.connect(filter).connect(g).connect(this.sfxGain);
    src.start(now);
  }

  // =========================================================================
  // 3. UI & NAVIGATION SOUNDS (WOODEN TABLETOP TACTILE FEEL)
  // =========================================================================

  public playUi(cue: DtlUiCue): void {
    if (this.prefs.muted) return;
    const minGap = cue === 'hover' ? 70 : 40;
    if (!this.canFire(`ui:${cue}`, minGap)) return;
    this.recordCue(`ui:${cue}`);
    const jitter = 0.97 + Math.random() * 0.06;

    switch (cue) {
      case 'hover':
        this.tone(620 * jitter, 760 * jitter, 0, 0.032, 'sine', 0.035);
        break;
      case 'click':
        // Warm hollow carved-wood tap
        this.tone(420 * jitter, 240 * jitter, 0, 0.055, 'triangle', 0.14, 1400);
        this.noise(0, 0.025, 'bandpass', 1800, 1200, 1.8, 0.07);
        break;
      case 'confirm':
        // Crisp wood knock + warm rising gold two-note chime
        this.tone(280, 160, 0, 0.07, 'triangle', 0.14, 900);
        this.tone(523.25 * jitter, 523.25 * jitter, 0.015, 0.14, 'triangle', 0.12, 2200);
        this.tone(783.99 * jitter, 783.99 * jitter, 0.065, 0.22, 'sine', 0.11);
        break;
      case 'cancel':
      case 'close':
        this.tone(440 * jitter, 280 * jitter, 0, 0.085, 'triangle', 0.11, 1200);
        break;
      case 'open':
        this.noise(0, 0.11, 'bandpass', 700, 1900, 1.2, 0.07);
        this.tone(360, 540, 0.02, 0.12, 'sine', 0.08);
        break;
      case 'error':
        this.tone(210, 145, 0, 0.11, 'triangle', 0.14, 700);
        this.tone(175, 130, 0.09, 0.13, 'triangle', 0.12, 650);
        break;
      case 'toast':
        this.tone(659.25, 659.25, 0, 0.14, 'sine', 0.08);
        this.tone(880, 880, 0.06, 0.22, 'sine', 0.08);
        break;
      case 'coin':
        this.tone(1174.66, 1174.66, 0, 0.16, 'sine', 0.11);
        this.tone(1567.98, 1567.98, 0.06, 0.28, 'sine', 0.1);
        break;
    }
  }

  // =========================================================================
  // 4. ALL 10 UNIVERSAL EMOTES + CHARACTER MOVEMENT / SEATING SFX
  // =========================================================================

  public playEmote(emote: EmoteName): void {
    if (this.prefs.muted || !this.canFire(`emote:${emote}`, 160)) return;
    this.recordCue(`emote:${emote}`);

    switch (emote) {
      case 'waving':
      case 'voting':
        // Bright friendly greeting chime (D5 -> F#5 -> A5)
        this.tone(587.33, 620, 0, 0.13, 'sine', 0.11);
        this.tone(739.99, 783.99, 0.08, 0.18, 'sine', 0.11);
        this.tone(880, 880, 0.16, 0.26, 'sine', 0.09);
        break;
      case 'hand_heart':
        // Warm sparkly harp glissando + sweet pop
        [523.25, 659.25, 783.99, 1046.5].forEach((f, i) =>
          this.tone(f, f * 1.01, i * 0.055, 0.28, 'sine', 0.1)
        );
        this.tone(420, 880, 0.24, 0.09, 'triangle', 0.09);
        break;
      case 'thumbs_up':
        // Upbeat two-note wooden marimba approval (C5 -> G5)
        this.tone(523.25, 523.25, 0, 0.11, 'triangle', 0.15, 2200);
        this.tone(783.99, 800, 0.085, 0.24, 'triangle', 0.15, 2600);
        break;
      case 'thumbs_down':
        // Playful low descending woodblock (G4 -> Eb4 -> C4)
        this.tone(392.0, 360.0, 0, 0.13, 'triangle', 0.14, 1100);
        this.tone(311.13, 250.0, 0.12, 0.26, 'triangle', 0.14, 950);
        break;
      case 'pointing':
        // Crisp confident wooden snap / lock-on
        this.noise(0, 0.035, 'bandpass', 2200, 1400, 2.2, 0.12);
        this.tone(680, 480, 0.01, 0.08, 'triangle', 0.12);
        this.tone(920, 920, 0.06, 0.11, 'sine', 0.08);
        break;
      case 'thinking':
        // Curious rising "hmm?" marimba contour
        this.tone(392.0, 440.0, 0, 0.16, 'sine', 0.11);
        this.tone(493.88, 622.25, 0.14, 0.26, 'sine', 0.11);
        break;
      case 'shocked':
        // Crisp expressive surprise pluck
        this.tone(320, 920, 0, 0.12, 'triangle', 0.14, 2400);
        this.tone(880, 660, 0.1, 0.2, 'sine', 0.1);
        break;
      case 'laughing':
      case 'happy':
        // Light bubbly giggle marimba hops
        [659.25, 783.99, 659.25, 880, 783.99].forEach((f, i) =>
          this.tone(f, f * 1.04, i * 0.075, 0.1, 'sine', 0.1)
        );
        break;
      case 'crying':
        // Gentle wistful falling flute sigh
        this.tone(523.25, 440.0, 0, 0.24, 'sine', 0.09);
        this.tone(415.3, 329.63, 0.22, 0.34, 'sine', 0.08);
        break;
      case 'clapping':
        // Crisp 4-beat organic hand clap rhythm
        [0, 0.22, 0.44, 0.66].forEach((t, i) => {
          this.noise(t, 0.075, 'bandpass', 1500 + (i % 2) * 180, 1250, 1.3, 0.16);
        });
        break;
      case 'celebrating':
        [523.25, 659.25, 783.99, 1046.5].forEach((f, i) =>
          this.tone(f, f, i * 0.07, 0.3, 'triangle', 0.12, 2600)
        );
        break;
      case 'angry':
        this.tone(180, 120, 0, 0.16, 'sawtooth', 0.07, 620);
        this.noise(0.04, 0.18, 'bandpass', 1100, 700, 1.5, 0.08);
        break;
      default:
        this.tone(540, 660, 0, 0.12, 'sine', 0.09);
        break;
    }
  }

  public playMovement(cue: 'step_walk' | 'step_run' | 'jump' | 'land' | 'sit' | 'stand'): void {
    if (this.prefs.muted) return;
    const gap = cue.startsWith('step') ? 160 : 90;
    if (!this.canFire(`move:${cue}`, gap)) return;
    this.recordCue(`move:${cue}`);
    const jitter = 0.92 + Math.random() * 0.16;

    switch (cue) {
      case 'step_walk':
        this.noise(0, 0.042, 'bandpass', 580 * jitter, 320, 1.1, 0.065);
        break;
      case 'step_run':
        this.noise(0, 0.048, 'bandpass', 720 * jitter, 360, 1.1, 0.095);
        this.tone(125 * jitter, 75, 0, 0.04, 'sine', 0.05);
        break;
      case 'jump':
        this.tone(240, 520, 0, 0.12, 'sine', 0.11);
        this.noise(0, 0.09, 'bandpass', 900, 2000, 1.2, 0.06);
        break;
      case 'land':
        this.tone(150, 68, 0, 0.09, 'sine', 0.12);
        this.noise(0, 0.06, 'lowpass', 520, 220, 0.9, 0.08);
        break;
      case 'sit':
        // Cozy wooden stool settle
        this.tone(260, 185, 0, 0.08, 'triangle', 0.11, 800);
        this.tone(340, 290, 0.04, 0.07, 'sine', 0.06);
        break;
      case 'stand':
        this.tone(240, 380, 0, 0.08, 'triangle', 0.1, 1100);
        this.noise(0, 0.06, 'bandpass', 900, 1500, 1.2, 0.05);
        break;
    }
  }

  // =========================================================================
  // 5. CHAT, VOICE & DRAMATIC MATCH PHASE CUES
  // =========================================================================

  public playChat(kind: 'send' | 'receive'): void {
    if (this.prefs.muted || !this.canFire(`chat:${kind}`, kind === 'receive' ? 350 : 80)) return;
    this.recordCue(`chat:${kind}`);
    if (kind === 'send') {
      this.tone(480, 720, 0, 0.075, 'sine', 0.1);
    } else {
      this.tone(660, 660, 0, 0.08, 'sine', 0.085);
      this.tone(880, 880, 0.06, 0.11, 'sine', 0.075);
    }
  }

  public playVoiceCue(kind: 'mic_on' | 'mic_off'): void {
    if (this.prefs.muted || !this.canFire(`voice:${kind}`, 120)) return;
    this.recordCue(`voice:${kind}`);
    if (kind === 'mic_on') {
      this.tone(520, 780, 0, 0.085, 'sine', 0.1);
    } else {
      this.tone(660, 420, 0, 0.085, 'sine', 0.09);
    }
  }

  public playPhase(cue: DtlPhaseCue): void {
    if (this.prefs.muted) return;
    const gap = cue === 'countdown_tick' ? 750 : 250;
    if (!this.canFire(`phase:${cue}`, gap)) return;
    this.recordCue(`phase:${cue}`);

    switch (cue) {
      case 'match_start':
        // Resonant village wooden drum + noble opening chord
        this.tone(110, 65, 0, 0.24, 'sine', 0.2);
        this.tone(146.83, 146.83, 0.06, 0.55, 'triangle', 0.14, 900);
        this.tone(220.0, 220.0, 0.14, 0.55, 'triangle', 0.13, 1200);
        this.tone(293.66, 293.66, 0.22, 0.7, 'sine', 0.13);
        this.tone(440.0, 440.0, 0.3, 0.8, 'sine', 0.11);
        break;
      case 'role_reveal_villager':
        this.noise(0, 0.12, 'bandpass', 700, 2100, 1.3, 0.08);
        [392.0, 493.88, 587.33, 783.99].forEach((f, i) =>
          this.tone(f, f, 0.05 + i * 0.075, 0.5, 'sine', 0.11)
        );
        break;
      case 'role_reveal_werewolf':
        this.noise(0, 0.14, 'bandpass', 450, 1100, 1.3, 0.09);
        [146.83, 174.61, 220.0, 261.63].forEach((f, i) =>
          this.tone(f, f * 0.99, 0.06 + i * 0.09, 0.65, 'triangle', 0.13, 900)
        );
        break;
      case 'role_reveal_neutral':
        this.noise(0, 0.12, 'bandpass', 650, 1800, 1.3, 0.08);
        [329.63, 415.3, 493.88, 659.25].forEach((f, i) =>
          this.tone(f, f, 0.05 + i * 0.08, 0.55, 'sine', 0.11)
        );
        break;
      case 'night_fall':
        // Deep hollow dusk gong + eerie distant wolf howl
        this.tone(130.81, 98.0, 0, 1.05, 'triangle', 0.18, 620);
        this.tone(261.63, 196.0, 0.02, 0.85, 'sine', 0.1);
        this.noise(0.05, 0.75, 'bandpass', 420, 220, 0.9, 0.08);
        this.tone(210, 355, 0.4, 0.55, 'triangle', 0.09, 900);
        this.tone(355, 225, 0.95, 0.7, 'triangle', 0.08, 800);
        break;
      case 'dawn_break':
        // Warm golden sunrise harp + bright morning bird flourish
        [293.66, 369.99, 440.0, 587.33, 739.99].forEach((f, i) =>
          this.tone(f, f, i * 0.075, 0.65, 'sine', 0.11)
        );
        this.tone(1760, 2280, 0.36, 0.11, 'sine', 0.06);
        this.tone(1920, 2480, 0.5, 0.13, 'sine', 0.06);
        break;
      case 'village_bell':
        // Two slow strokes of the bell in the square, after the dusk gong
        for (const at of [0.95, 1.85]) {
          this.tone(329.63, 327.5, at, 1.25, 'triangle', 0.1, 1500);
          this.tone(659.26, 655.0, at, 0.9, 'sine', 0.055);
          this.tone(987.77, 980.0, at + 0.01, 0.5, 'sine', 0.025);
        }
        break;
      case 'wolf_howl':
        // One long call with a fifth above it, answered from further away
        this.tone(196, 392, 0, 0.5, 'triangle', 0.12, 900);
        this.tone(392, 349.23, 0.48, 0.95, 'triangle', 0.12, 850);
        this.tone(349.23, 174.61, 1.4, 0.45, 'triangle', 0.08, 700);
        this.tone(233.08, 311.13, 0.95, 0.45, 'sine', 0.045);
        this.tone(311.13, 207.65, 1.38, 0.8, 'sine', 0.04);
        this.noise(0.05, 1.5, 'bandpass', 480, 300, 1.1, 0.03);
        break;
      case 'rooster':
        // Cock-a-doodle-doo, small and far
        this.tone(620, 840, 0.5, 0.12, 'sawtooth', 0.045, 2100);
        this.tone(840, 760, 0.66, 0.1, 'sawtooth', 0.045, 2100);
        this.tone(780, 1120, 0.8, 0.16, 'sawtooth', 0.05, 2400);
        this.tone(1120, 700, 0.96, 0.52, 'sawtooth', 0.05, 2200);
        break;
      case 'vote_open':
      case 'chief_election':
        // Resonant village bronze bell toll
        this.tone(392.0, 390.0, 0, 0.9, 'triangle', 0.16, 1800);
        this.tone(783.99, 780.0, 0, 0.7, 'sine', 0.12);
        this.tone(1174.66, 1170.0, 0.01, 0.45, 'sine', 0.06);
        if (cue === 'chief_election') {
          this.tone(587.33, 587.33, 0.24, 0.55, 'sine', 0.11);
        }
        break;
      case 'mayor_elected':
        // Noble royal brass/harp coronation fanfare
        [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
          this.tone(f, f, i * 0.09, i === 3 ? 0.85 : 0.34, 'triangle', 0.14, 2400);
          this.tone(f * 0.5, f * 0.5, i * 0.09, i === 3 ? 0.85 : 0.34, 'sine', 0.08);
        });
        break;
      case 'countdown_tick':
        // Subtle crisp wooden clock tick for final 5 seconds
        this.tone(860, 540, 0, 0.055, 'triangle', 0.12, 1800);
        this.noise(0, 0.02, 'highpass', 2400, 2400, 1, 0.05);
        break;
      case 'turn_alert':
        // Soft shimmering cue when it's your turn to act
        this.tone(659.25, 659.25, 0, 0.18, 'sine', 0.11);
        this.tone(987.77, 987.77, 0.09, 0.3, 'sine', 0.11);
        break;
      case 'victory':
        // Celebratory major arpeggio fanfare
        [392.0, 493.88, 587.33, 783.99, 987.77, 1174.66].forEach((f, i) => {
          this.tone(f, f, i * 0.095, i >= 4 ? 1.1 : 0.4, 'triangle', 0.14, 2600);
          this.tone(f * 0.5, f * 0.5, i * 0.095, i >= 4 ? 1.1 : 0.4, 'sine', 0.09);
        });
        break;
      case 'defeat':
        // Solemn descending minor bells
        [392.0, 349.23, 311.13, 261.63].forEach((f, i) => {
          this.tone(f, f * 0.985, i * 0.24, 0.9, 'triangle', 0.14, 1100);
        });
        break;
    }
  }

  public getTelemetry(): DtlAudioTelemetry {
    return {
      unlocked: this.unlocked,
      contextState: this.ctx?.state ?? 'uninitialized',
      muted: this.prefs.muted,
      musicVolume: this.prefs.musicVolume,
      sfxVolume: this.prefs.sfxVolume,
      musicMood: this.mood,
      voiceDucked: this.voiceDucked,
      recentCues: [...this.recentCues],
      totalPlayedCount: this.totalPlayedCount,
    };
  }
}

export const dtlAudio = new DtlAudioEngine();
