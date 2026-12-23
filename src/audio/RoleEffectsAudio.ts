import {
  ALL_ROLE_EFFECT_SFX_IDS,
  RoleEffectSfxId,
  getRoleEffectSfxPublicPath,
} from '@/werewolf/RoleEffectsManifest';
import {
  ALL_JUDGMENT_SFX_IDS,
  JUDGMENT_SFX_PATHS,
  JudgmentSfxId,
} from '@/werewolf/JudgmentRuntime';
import { RoleAnimationEvent, canClientViewAnimationEvent } from '@/werewolf/RoleAbilitySync';

export type AnySfxId = RoleEffectSfxId | JudgmentSfxId;

export interface RoleEffectSfxPlaybackRecord {
  sfxId: AnySfxId;
  atMs: number;
  viewerId: string | null;
  played: boolean;
  reason?: 'muted' | 'unauthorized' | 'throttled' | 'no_audio_env';
}

/**
 * Supplied WAV SFX player & cache for agrou-role-effects-v1.
 *
 * - Preloads & caches all 15 supplied PCM16 WAV files into WebAudio AudioBuffers
 *   (with safe HTMLAudioElement fallback if decodeAudioData is unavailable).
 * - Automatically unlocks AudioContext on first user gesture to avoid autoplay blocks.
 * - Strictly respects global mute state and volume settings.
 * - Prevents duplicate/clipping overlap via per-cue minimum interval throttling
 *   and tracks active nodes so `stopAll()` cleans up cleanly on phase/scene exit.
 * - Enforces viewer authorization before playing any event-bound private SFX.
 */
export class RoleEffectsAudio {
  private ctx: AudioContext | null = null;
  private buffers = new Map<AnySfxId, AudioBuffer>();
  private loadingPromises = new Map<AnySfxId, Promise<AudioBuffer | null>>();
  private activeSources = new Set<{ node: AudioBufferSourceNode; tag: string }>();
  private activeHtmlAudio = new Set<{ audio: HTMLAudioElement; tag: string }>();
  private tagGenerations = new Map<string, number>();
  private lastPlayedAt = new Map<AnySfxId, number>();
  private muted = false;
  private volume = 0.78;
  private preloaded = false;
  private unlockBound = false;
  private userGestureUnlocked = typeof window === 'undefined';
  private history: RoleEffectSfxPlaybackRecord[] = [];
  private readonly minOverlapGapMs = 55;

  public bindAutoplayUnlock(): void {
    if (this.unlockBound || typeof window === 'undefined') return;
    this.unlockBound = true;
    const unlock = () => {
      this.userGestureUnlocked = true;
      const ctx = this.ensureContext();
      if (ctx && ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }
      if (!this.preloaded) {
        void this.preloadAll();
      }
    };
    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('keydown', unlock, { passive: true });
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (muted) {
      this.stopAll();
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setVolume(volume: number): void {
    this.volume = Math.max(0, Math.min(1, volume));
  }

  public getVolume(): number {
    return this.volume;
  }

  public getPlaybackHistory(): readonly RoleEffectSfxPlaybackRecord[] {
    return this.history;
  }

  public clearPlaybackHistory(): void {
    this.history = [];
  }

  public preloadAll(): Promise<void> {
    if (this.preloaded) return Promise.resolve();
    this.preloaded = true;
    if (typeof window === 'undefined' || typeof fetch === 'undefined') {
      return Promise.resolve();
    }
    const allIds: AnySfxId[] = [...ALL_ROLE_EFFECT_SFX_IDS, ...ALL_JUDGMENT_SFX_IDS];
    return Promise.all(allIds.map((id) => this.loadBuffer(id))).then(() => {});
  }

  private resolveSfxUrl(id: AnySfxId): string {
    if (id in JUDGMENT_SFX_PATHS) {
      return `${JUDGMENT_SFX_PATHS[id as JudgmentSfxId]}?v=1`;
    }
    return `${getRoleEffectSfxPublicPath(id as RoleEffectSfxId)}?v=1`;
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
      } catch {
        return null;
      }
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private loadBuffer(id: AnySfxId): Promise<AudioBuffer | null> {
    const cached = this.buffers.get(id);
    if (cached) return Promise.resolve(cached);
    const pending = this.loadingPromises.get(id);
    if (pending) return pending;

    const ctx = this.ensureContext();
    if (!ctx || typeof fetch === 'undefined') return Promise.resolve(null);

    const url = this.resolveSfxUrl(id);
    const promise = fetch(url)
      .then((res) => (res.ok ? res.arrayBuffer() : null))
      .then((buf) => (buf ? ctx.decodeAudioData(buf.slice(0)) : null))
      .then((decoded) => {
        if (decoded) {
          this.buffers.set(id, decoded);
        }
        return decoded;
      })
      .catch(() => null)
      .finally(() => {
        this.loadingPromises.delete(id);
      });

    this.loadingPromises.set(id, promise);
    return promise;
  }

  private record(entry: RoleEffectSfxPlaybackRecord): void {
    this.history.push(entry);
    if (this.history.length > 80) {
      this.history.splice(0, this.history.length - 80);
    }
  }

  /**
   * Plays a supplied WAV cue directly (role effects, UI cues, or Judgment Scene V1 cues).
   * Supports optional `tag` (e.g. `'judgment'`) so queued/active audio for a cinematic can be
   * cancelled cleanly on skip, phase change, or scene exit without disturbing unrelated audio.
   */
  public play(
    sfxId: AnySfxId,
    volumeScale = 1,
    viewerId: string | null = null,
    tag = 'default'
  ): boolean {
    const now = Date.now();
    if (this.muted || this.volume <= 0.001) {
      this.record({ sfxId, atMs: now, viewerId, played: false, reason: 'muted' });
      return false;
    }

    const prev = this.lastPlayedAt.get(sfxId) ?? 0;
    if (now - prev < this.minOverlapGapMs) {
      this.record({ sfxId, atMs: now, viewerId, played: false, reason: 'throttled' });
      return false;
    }
    this.lastPlayedAt.set(sfxId, now);

    if (typeof window === 'undefined') {
      // Headless unit test mode: record logical play without failing
      this.record({ sfxId, atMs: now, viewerId, played: true });
      return true;
    }

    // Never autoplay audio before a user gesture in live browsers
    if (!this.userGestureUnlocked) {
      this.record({ sfxId, atMs: now, viewerId, played: false, reason: 'no_audio_env' });
      return false;
    }

    const ctx = this.ensureContext();
    const targetGain = Math.max(0.01, Math.min(1, this.volume * volumeScale));
    const gen = this.tagGenerations.get(tag) ?? 0;

    if (ctx) {
      const existing = this.buffers.get(sfxId);
      if (existing) {
        this.startBufferSource(ctx, existing, targetGain, tag);
        this.record({ sfxId, atMs: now, viewerId, played: true });
        return true;
      }
      // Decode lazily if not yet cached, then play promptly ONLY if tag wasn't cancelled
      void this.loadBuffer(sfxId).then((decoded) => {
        if (this.muted || (this.tagGenerations.get(tag) ?? 0) !== gen) return;
        if (decoded && this.ctx) {
          this.startBufferSource(this.ctx, decoded, targetGain, tag);
        } else {
          this.playHtmlFallback(sfxId, targetGain, tag);
        }
      });
      this.record({ sfxId, atMs: now, viewerId, played: true });
      return true;
    }

    this.playHtmlFallback(sfxId, targetGain, tag);
    this.record({ sfxId, atMs: now, viewerId, played: true });
    return true;
  }

  /**
   * Strictly viewer-gated audio playback for server-issued role animation events.
   * Unauthorized viewers NEVER hear secret night SFX.
   */
  public playForAuthorizedEvent(
    sfxId: RoleEffectSfxId,
    event: RoleAnimationEvent,
    viewerId: string,
    volumeScale = 1
  ): boolean {
    if (!canClientViewAnimationEvent(viewerId, event)) {
      this.record({
        sfxId,
        atMs: Date.now(),
        viewerId,
        played: false,
        reason: 'unauthorized',
      });
      return false;
    }
    return this.play(sfxId, volumeScale, viewerId);
  }

  private startBufferSource(
    ctx: AudioContext,
    buffer: AudioBuffer,
    gainValue: number,
    tag: string
  ): void {
    try {
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      const gain = ctx.createGain();
      // Slight soft ceiling prevents clipping when multiple effects layer
      const polyScale = this.activeSources.size >= 3 ? 0.72 : 1;
      gain.gain.setValueAtTime(gainValue * polyScale, ctx.currentTime);
      src.connect(gain).connect(ctx.destination);
      const entry = { node: src, tag };
      this.activeSources.add(entry);
      src.onended = () => {
        this.activeSources.delete(entry);
        try {
          src.disconnect();
          gain.disconnect();
        } catch {
          // ignore
        }
      };
      src.start(0);
    } catch {
      // ignore audio graph errors during shutdown
    }
  }

  private playHtmlFallback(sfxId: AnySfxId, gainValue: number, tag: string): void {
    if (typeof Audio === 'undefined') return;
    try {
      const audio = new Audio(this.resolveSfxUrl(sfxId));
      audio.volume = Math.max(0, Math.min(1, gainValue));
      const entry = { audio, tag };
      this.activeHtmlAudio.add(entry);
      const cleanup = () => this.activeHtmlAudio.delete(entry);
      audio.addEventListener('ended', cleanup, { once: true });
      audio.addEventListener('error', cleanup, { once: true });
      audio.play().catch(cleanup);
    } catch {
      // ignore autoplay rejections gracefully
    }
  }

  /**
   * Immediately stops all active & pending audio associated with a specific tag (e.g. `'judgment'`).
   */
  public stopTag(tag: string): void {
    this.tagGenerations.set(tag, (this.tagGenerations.get(tag) ?? 0) + 1);
    for (const entry of Array.from(this.activeSources)) {
      if (entry.tag !== tag) continue;
      this.activeSources.delete(entry);
      try {
        entry.node.stop();
        entry.node.disconnect();
      } catch {
        // ignore
      }
    }
    for (const entry of Array.from(this.activeHtmlAudio)) {
      if (entry.tag !== tag) continue;
      this.activeHtmlAudio.delete(entry);
      try {
        entry.audio.pause();
        entry.audio.currentTime = 0;
      } catch {
        // ignore
      }
    }
  }

  public stopAll(): void {
    for (const tag of this.tagGenerations.keys()) {
      this.tagGenerations.set(tag, (this.tagGenerations.get(tag) ?? 0) + 1);
    }
    for (const entry of this.activeSources) {
      try {
        entry.node.stop();
        entry.node.disconnect();
      } catch {
        // ignore
      }
    }
    this.activeSources.clear();
    for (const entry of this.activeHtmlAudio) {
      try {
        entry.audio.pause();
        entry.audio.currentTime = 0;
      } catch {
        // ignore
      }
    }
    this.activeHtmlAudio.clear();
  }
}
