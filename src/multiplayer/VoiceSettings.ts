import type { VoiceMode } from '@/werewolf/ChatVoiceRuntime';

/** How loud one other player is on this computer. */
export interface PlayerSound {
  /** 0-1. */
  volume: number;
  muted: boolean;
}

export interface VoiceSettingsData {
  /** Empty: whatever the system uses. */
  inputId: string;
  outputId: string;
  /** Loudness of all other players, 0-1. */
  master: number;
  mode: VoiceMode;
  echoCancellation: boolean;
  noiseSuppression: boolean;
  autoGainControl: boolean;
  /** By public player id, so a choice lasts beyond one match. */
  players: Record<string, PlayerSound>;
}

export const DEFAULT_VOICE_SETTINGS: VoiceSettingsData = {
  inputId: '', outputId: '', master: 1, mode: 'ptt',
  echoCancellation: true, noiseSuppression: true, autoGainControl: true, players: {},
};
const KEY = 'dtl-voice';
const PLAYERS_MAX = 100;

const unit = (v: unknown, fallback: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : fallback;

/** Reads saved settings; anything damaged falls back to its default. */
export function parseVoiceSettings(text: string | null): VoiceSettingsData {
  let raw: Partial<Record<keyof VoiceSettingsData, unknown>> = {};
  try {
    const v: unknown = JSON.parse(text ?? '{}');
    if (v && typeof v === 'object') raw = v;
  } catch {
    // Damaged: defaults
  }
  const d = DEFAULT_VOICE_SETTINGS;
  const flag = (v: unknown, fallback: boolean) => (typeof v === 'boolean' ? v : fallback);
  const players: Record<string, PlayerSound> = {};
  if (raw.players && typeof raw.players === 'object') {
    for (const [id, p] of Object.entries(raw.players as Record<string, Partial<PlayerSound> | null>).slice(-PLAYERS_MAX)) {
      players[id] = { volume: unit(p?.volume, 1), muted: p?.muted === true };
    }
  }
  return {
    inputId: typeof raw.inputId === 'string' ? raw.inputId : d.inputId,
    outputId: typeof raw.outputId === 'string' ? raw.outputId : d.outputId,
    master: unit(raw.master, d.master),
    mode: raw.mode === 'open' ? 'open' : 'ptt',
    echoCancellation: flag(raw.echoCancellation, d.echoCancellation),
    noiseSuppression: flag(raw.noiseSuppression, d.noiseSuppression),
    autoGainControl: flag(raw.autoGainControl, d.autoGainControl),
    players,
  };
}

/** The player's sound choices, kept in this browser only. */
class VoiceSettings {
  private data = parseVoiceSettings(this.read());
  private readonly listeners = new Set<(now: VoiceSettingsData, before: VoiceSettingsData) => void>();

  private read(): string | null {
    try {
      return window.localStorage.getItem(KEY);
    } catch {
      return null;
    }
  }

  public get(): Readonly<VoiceSettingsData> {
    return this.data;
  }

  public playerSound(id: string): PlayerSound {
    return this.data.players[id] ?? { volume: 1, muted: false };
  }

  public set(patch: Partial<VoiceSettingsData>): void {
    const before = this.data;
    this.data = { ...before, ...patch };
    try {
      window.localStorage.setItem(KEY, JSON.stringify(this.data));
    } catch {
      // Private windows: the choice lasts until the page closes
    }
    for (const cb of [...this.listeners]) cb(this.data, before);
  }

  public setPlayer(id: string, patch: Partial<PlayerSound>): void {
    const next = { ...this.playerSound(id), ...patch };
    const { [id]: _old, ...others } = this.data.players;
    const kept = Object.entries(others).slice(-(PLAYERS_MAX - 1));
    this.set({ players: Object.fromEntries([...kept, [id, next]]) });
  }

  public onChange(cb: (now: VoiceSettingsData, before: VoiceSettingsData) => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }
}

export const voiceSettings = new VoiceSettings();
