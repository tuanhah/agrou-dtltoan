import rawUiManifest from '../../vendor/agrou-chat-voice-v1/agrou_chat_voice_v1/ui-manifest.json';
import type { MatchPhase } from './WerewolfServerEngine';

export type VoiceMode = 'ptt' | 'open';
export type VoicePermissionState = 'idle' | 'requesting' | 'granted' | 'denied' | 'no-device';
export type VoiceMicState =
  | 'muted'
  | 'ready'
  | 'transmitting'
  | 'forbidden-by-phase'
  | 'disconnected'
  | 'permission-denied'
  | 'no-device';

/** `wolf_pack` carries voice only, during the wolves' own call at night. */
export type CommChannelId = 'village' | 'spirit_forest' | 'wolf_pack';

export interface ChatVoiceManifestSchema {
  version: string;
  designResolution: { width: number; height: number };
  palette: {
    wood: string;
    gold: string;
    cream: string;
    speaking: string;
    muted: string;
    nightLocked: string;
  };
  assets: Record<string, { file: string; native?: [number, number]; usage?: string }>;
  layout: {
    desktop: {
      chatWidthPx: number;
      chatMinWidthPx: number;
      gapPx: number;
      voiceDockHeightPx: number;
      micVisualPx: number;
      minimumTouchTargetPx: number;
      mapAspectRatio: string;
    };
    narrow: {
      breakpointPx: number;
      chat: string;
      voice: string;
    };
  };
  motion: {
    speaking: {
      attackMs: number;
      releaseMs: number;
      color: string;
      effects: string[];
      reducedMotion: string;
    };
    voiceMeter: {
      bars: number;
      range: [number, number];
    };
  };
  input: {
    pushToTalk: string;
    send: string;
    messageMaxCodePoints: number;
    doNotCaptureWhileTyping: boolean;
  };
  visibility: {
    publicVillageChannel: string;
    localMicState: string;
    voiceSpeakerIndicator: string;
    voteIdentity: string;
  };
}

export const CHAT_VOICE_MANIFEST = rawUiManifest as unknown as ChatVoiceManifestSchema;

export const CHAT_VOICE_PUBLIC_BASE = '/assets/chat-voice-v1';

export const CHAT_VOICE_PATHS = {
  manifest: `${CHAT_VOICE_PUBLIC_BASE}/ui-manifest.json`,
  chatFrame: `${CHAT_VOICE_PUBLIC_BASE}/chat_panel.png`,
  voiceDock: `${CHAT_VOICE_PUBLIC_BASE}/voice_dock.png`,
  micOn: `${CHAT_VOICE_PUBLIC_BASE}/mic_on.png`,
  micOff: `${CHAT_VOICE_PUBLIC_BASE}/mic_off.png`,
  hearOn: `${CHAT_VOICE_PUBLIC_BASE}/hear_on.png`,
  hearOff: `${CHAT_VOICE_PUBLIC_BASE}/hear_off.png`,
  chatIcon: `${CHAT_VOICE_PUBLIC_BASE}/chat.png`,
  sendIcon: `${CHAT_VOICE_PUBLIC_BASE}/send.png`,
} as const;

export const MAX_CHAT_CODEPOINTS = CHAT_VOICE_MANIFEST.input.messageMaxCodePoints; // 240
export const SPEAKING_ATTACK_MS = CHAT_VOICE_MANIFEST.motion.speaking.attackMs; // 120
export const SPEAKING_RELEASE_MS = CHAT_VOICE_MANIFEST.motion.speaking.releaseMs; // 280
export const VOICE_METER_BARS = CHAT_VOICE_MANIFEST.motion.voiceMeter.bars; // 8
export const SPEAKER_LEVEL_THRESHOLD = 0.08;

export interface CommunicationState {
  phase: 'day' | 'night';
  /**
   * Seat & Ghost V1: server-confirmed eliminated player. Grants ONLY the private spirit
   * channel (chat + voice) at any phase; never the living village channel.
   */
  ghostChannel?: boolean;
  matchPhase: MatchPhase;
  dayNumber: number;
  nightNumber: number;
  channel: CommChannelId;
  alive: boolean;
  isSpectator: boolean;
  authorized: boolean;
  voiceConnected: boolean;
  micEnabled: boolean;
  hearEnabled: boolean;
  mode: VoiceMode;
  holding: boolean;
  localLevel: number;
  permissionState: VoicePermissionState;
  errorMessageVi: string | null;
  /**
   * Channel the room server lets this player speak in (null: none). Undefined outside a room,
   * where the phase rules below decide.
   */
  voiceGrant?: CommChannelId | null;
}

export const INITIAL_COMMUNICATION_STATE: CommunicationState = {
  phase: 'day',
  matchPhase: 'LOBBY',
  dayNumber: 1,
  nightNumber: 0,
  channel: 'village',
  alive: true,
  isSpectator: false,
  authorized: true,
  voiceConnected: true,
  micEnabled: false, // Mic MUST default OFF — never request permission on page load
  hearEnabled: true,
  mode: 'ptt',
  holding: false,
  localLevel: 0,
  permissionState: 'idle',
  errorMessageVi: null,
};

/**
 * Derives channel & phase permissions strictly from authoritative match phase & alive state.
 * Never invents secret role channels that existing game rules do not support.
 */
export function derivePhaseCommPermissions(params: {
  matchPhase: MatchPhase;
  isAlive: boolean;
  isSpectator?: boolean;
  dayNumber?: number;
  nightNumber?: number;
  /** Server-confirmed eliminated participant of the running match (ghost channel access). */
  isEliminatedPlayer?: boolean;
}): Pick<
  CommunicationState,
  | 'phase'
  | 'matchPhase'
  | 'dayNumber'
  | 'nightNumber'
  | 'channel'
  | 'alive'
  | 'isSpectator'
  | 'authorized'
  | 'ghostChannel'
> {
  const isNightLocked = params.matchPhase === 'NIGHT' || params.matchPhase === 'ROLE_REVEAL';
  const isSpectator = Boolean(params.isSpectator) || !params.isAlive;
  const channel: CommChannelId = isSpectator ? 'spirit_forest' : 'village';
  const ghostChannel = Boolean(params.isEliminatedPlayer) && !params.isAlive;
  const authorized = ghostChannel || (!isNightLocked && !isSpectator);
  return {
    phase: isNightLocked ? 'night' : 'day',
    matchPhase: params.matchPhase,
    dayNumber: Math.max(1, params.dayNumber ?? 1),
    nightNumber: Math.max(0, params.nightNumber ?? 0),
    channel,
    alive: params.isAlive,
    isSpectator,
    authorized,
    ghostChannel,
  };
}

/** Eliminated players talk only among spirits, in every phase. */
function isGhostComm(s: CommunicationState): boolean {
  return Boolean(s.ghostChannel) && !s.alive && s.channel === 'spirit_forest';
}

/** May this player speak now? The server's grant wins over anything worked out on this screen. */
function maySpeak(s: CommunicationState): boolean {
  if (s.voiceGrant !== undefined) return s.voiceGrant !== null;
  return s.authorized && (isGhostComm(s) || (s.alive && !s.isSpectator && s.phase === 'day'));
}

/** Channel the player's voice goes to. */
export function voiceChannelOf(s: CommunicationState): CommChannelId {
  return s.voiceGrant ?? s.channel;
}

export function isVoicePermitted(s: CommunicationState): boolean {
  return (
    maySpeak(s) &&
    s.voiceConnected &&
    s.permissionState !== 'denied' &&
    s.permissionState !== 'no-device'
  );
}

export function isTransmitting(s: CommunicationState): boolean {
  return (
    isVoicePermitted(s) &&
    s.micEnabled &&
    s.permissionState === 'granted' &&
    (s.mode === 'open' || (s.mode === 'ptt' && s.holding))
  );
}

export function deriveVoiceMicState(s: CommunicationState): VoiceMicState {
  if (!s.voiceConnected) return 'disconnected';
  if (!maySpeak(s)) return 'forbidden-by-phase';
  if (s.permissionState === 'denied') return 'permission-denied';
  if (s.permissionState === 'no-device') return 'no-device';
  if (!s.micEnabled || s.permissionState !== 'granted') return 'muted';
  if (isTransmitting(s)) return 'transmitting';
  return 'ready';
}

export function getLocalMeterLevel(s: CommunicationState): number {
  if (!isTransmitting(s)) return 0;
  const lv = Number(s.localLevel);
  if (!Number.isFinite(lv)) return 0;
  return Math.max(0, Math.min(1, lv));
}

export function transitionCommunicationState(
  prev: CommunicationState,
  patch: Partial<CommunicationState>
): CommunicationState {
  const next: CommunicationState = { ...prev, ...patch };
  if (!isVoicePermitted(next) || next.permissionState !== 'granted') {
    next.micEnabled = false;
    next.holding = false;
  }
  if (!next.micEnabled || next.mode !== 'ptt') {
    next.holding = false;
  }
  if (!isTransmitting(next)) {
    next.localLevel = 0;
  } else {
    next.localLevel = Math.max(0, Math.min(1, Number(next.localLevel) || 0));
  }
  return next;
}

export function isChatAllowed(s: CommunicationState): boolean {
  return (
    s.authorized &&
    s.voiceConnected &&
    (isGhostComm(s) || (s.alive && !s.isSpectator && s.phase === 'day'))
  );
}

export interface RemoteSpeakerSignal {
  playerId: string;
  displayName?: string;
  gender?: 'male' | 'female';
  channel: CommChannelId;
  authorized: boolean;
  speaking: boolean;
  level: number;
  updatedAtMs: number;
}

/**
 * Strictly filters whether a remote speaker indicator may be shown on this viewer's screen.
 * Prevents cross-channel leaks (village vs spirit_forest), night leaks, muted-hear leaks,
 * and unauthorized speaker spoofing.
 */
export function isSpeakerVisibleToViewer(
  viewer: CommunicationState,
  speaker: RemoteSpeakerSignal | null | undefined
): boolean {
  if (!speaker || !viewer.hearEnabled || !viewer.voiceConnected) return false;
  if (!speaker.authorized || !speaker.speaking) return false;
  if (Number(speaker.level) <= SPEAKER_LEVEL_THRESHOLD) return false;

  // Village channel is only audible during public day phases (living OR observing spectators)
  if (speaker.channel === 'village') {
    return viewer.phase === 'day';
  }
  // Spirit Forest channel is strictly isolated to eliminated spectators — NEVER visible to living players!
  if (speaker.channel === 'spirit_forest') {
    return viewer.isSpectator || !viewer.alive;
  }
  // Wolves see each other talk only while the server keeps their channel open
  if (speaker.channel === 'wolf_pack') return viewer.voiceGrant === 'wolf_pack';
  return false;
}

export interface TrackedSpeakerVisual {
  playerId: string;
  displayName: string;
  gender: 'male' | 'female';
  active: boolean;
  level: number;
  channel: CommChannelId;
}

interface HysteresisSlot {
  playerId: string;
  displayName: string;
  gender: 'male' | 'female';
  channel: CommChannelId;
  rawActive: boolean;
  rawLevel: number;
  visibleActive: boolean;
  smoothedLevel: number;
  attackStartedAtMs: number | null;
  releaseStartedAtMs: number | null;
  lastSignalAtMs: number;
}

/**
 * Per-speaker 120ms attack / 280ms release hysteresis tracker (per ui-manifest.json).
 * Prevents rapid nameplate flicker while guaranteeing prompt stop on mute, channel switch,
 * or speaker silence across up to 12 simultaneous players.
 */
export class SpeakerActivityTracker {
  private slots = new Map<string, HysteresisSlot>();
  private readonly attackMs: number;
  private readonly releaseMs: number;
  private readonly staleTimeoutMs: number;

  constructor(
    attackMs = SPEAKING_ATTACK_MS,
    releaseMs = SPEAKING_RELEASE_MS,
    staleTimeoutMs = 2600
  ) {
    this.attackMs = Math.max(0, attackMs);
    this.releaseMs = Math.max(0, releaseMs);
    this.staleTimeoutMs = Math.max(500, staleTimeoutMs);
  }

  public reportSignal(
    signal: {
      playerId: string;
      displayName?: string;
      gender?: 'male' | 'female';
      channel: CommChannelId;
      speaking: boolean;
      level: number;
      immediateClear?: boolean;
    },
    nowMs = Date.now()
  ): void {
    const existing = this.slots.get(signal.playerId);
    const active = Boolean(signal.speaking) && Number(signal.level) > SPEAKER_LEVEL_THRESHOLD;
    const clampedLevel = active ? Math.max(SPEAKER_LEVEL_THRESHOLD, Math.min(1, Number(signal.level) || 0)) : 0;

    if (!existing) {
      if (!active) return;
      this.slots.set(signal.playerId, {
        playerId: signal.playerId,
        displayName: signal.displayName ?? signal.playerId,
        gender: signal.gender ?? 'male',
        channel: signal.channel,
        rawActive: true,
        rawLevel: clampedLevel,
        visibleActive: this.attackMs === 0,
        smoothedLevel: clampedLevel,
        attackStartedAtMs: nowMs,
        releaseStartedAtMs: null,
        lastSignalAtMs: nowMs,
      });
      return;
    }

    if (signal.displayName) existing.displayName = signal.displayName;
    if (signal.gender) existing.gender = signal.gender;
    existing.channel = signal.channel;
    existing.lastSignalAtMs = nowMs;

    if (signal.immediateClear && !active) {
      existing.rawActive = false;
      existing.rawLevel = 0;
      existing.visibleActive = false;
      existing.smoothedLevel = 0;
      existing.attackStartedAtMs = null;
      existing.releaseStartedAtMs = null;
      return;
    }

    if (active) {
      if (!existing.rawActive) {
        existing.attackStartedAtMs = nowMs;
      }
      existing.rawActive = true;
      existing.rawLevel = clampedLevel;
      existing.releaseStartedAtMs = null;
      existing.smoothedLevel = existing.smoothedLevel * 0.55 + clampedLevel * 0.45;
    } else {
      if (existing.rawActive) {
        existing.releaseStartedAtMs = nowMs;
      }
      existing.rawActive = false;
      existing.rawLevel = 0;
      existing.attackStartedAtMs = null;
    }
  }

  public step(nowMs = Date.now()): TrackedSpeakerVisual[] {
    const activeList: TrackedSpeakerVisual[] = [];

    for (const [id, slot] of this.slots.entries()) {
      // Auto-release stale remote speaker if heartbeats stop (e.g. abrupt peer disconnect)
      if (slot.rawActive && nowMs - slot.lastSignalAtMs > this.staleTimeoutMs) {
        slot.rawActive = false;
        slot.rawLevel = 0;
        slot.releaseStartedAtMs = nowMs;
      }

      if (slot.rawActive) {
        if (!slot.visibleActive) {
          const started = slot.attackStartedAtMs ?? nowMs;
          if (nowMs - started >= this.attackMs) {
            slot.visibleActive = true;
          }
        }
      } else if (slot.visibleActive) {
        const stoppedAt = slot.releaseStartedAtMs ?? nowMs;
        if (nowMs - stoppedAt >= this.releaseMs) {
          slot.visibleActive = false;
          slot.smoothedLevel = 0;
        }
      }

      if (slot.visibleActive) {
        activeList.push({
          playerId: slot.playerId,
          displayName: slot.displayName,
          gender: slot.gender,
          active: true,
          level: Math.max(0.15, Math.min(1, slot.smoothedLevel || slot.rawLevel || 0.45)),
          channel: slot.channel,
        });
      } else if (!slot.rawActive && nowMs - slot.lastSignalAtMs > this.releaseMs + 500) {
        this.slots.delete(id);
      }
    }

    return activeList;
  }

  public clearPlayer(playerId: string): void {
    this.slots.delete(playerId);
  }

  public clearAll(): void {
    this.slots.clear();
  }
}

// ============================================================================
// CHAT NORMALIZATION, VALIDATION, RATE LIMIT & DEDUPLICATION
// ============================================================================

export function countCodePoints(text: string): number {
  return [...String(text ?? '')].length;
}

export function normalizeChatText(raw: string, maxCodePoints = MAX_CHAT_CODEPOINTS): string {
  const trimmed = String(raw ?? '').replace(/\r?\n/g, ' ').trim();
  return [...trimmed].slice(0, maxCodePoints).join('');
}

export interface ChatMessageRecord {
  messageId: string;
  clientTempId?: string;
  senderId: string;
  senderName: string;
  gender: 'male' | 'female';
  channel: CommChannelId;
  text: string;
  timestamp: number;
  isSystem?: boolean;
  status: 'pending' | 'confirmed' | 'failed';
  errorVi?: string;
}

export interface ChatSubmitValidation {
  ok: boolean;
  message?: ChatMessageRecord;
  errorVi?: string;
  code?: 'empty' | 'too_long' | 'forbidden_phase' | 'rate_limited' | 'duplicate';
}

/**
 * Authoritative chat validator, rate-limiter, channel isolator & deduplicator.
 * - Rejects empty/whitespace-only messages and messages exceeding 240 Unicode codepoints.
 * - Enforces sliding-window rate limit per sender (5 messages / 4s, min 220ms spacing).
 * - Deduplicates by `messageId` and `clientTempId`.
 * - Enforces strict channel authorization (zero night village chat, zero living-player spirit leaks,
 *   zero vote identity exposure).
 */
export class ChatChannelAuthority {
  private seq = 1;
  private seenMessageIds = new Set<string>();
  private seenClientTempIds = new Set<string>();
  private senderTimestamps = new Map<string, number[]>();
  private history: ChatMessageRecord[] = [];

  private readonly maxPerWindow: number;
  private readonly windowMs: number;
  private readonly minIntervalMs: number;

  constructor(opts?: { maxPerWindow?: number; windowMs?: number; minIntervalMs?: number }) {
    this.maxPerWindow = opts?.maxPerWindow ?? 5;
    this.windowMs = opts?.windowMs ?? 4000;
    this.minIntervalMs = opts?.minIntervalMs ?? 220;
  }

  public submitMessage(params: {
    senderId: string;
    senderName: string;
    gender: 'male' | 'female';
    channel: CommChannelId;
    rawText: string;
    senderAlive: boolean;
    phase: 'day' | 'night';
    clientTempId?: string;
    nowMs?: number;
  }): ChatSubmitValidation {
    const now = params.nowMs ?? Date.now();

    if (params.clientTempId && this.seenClientTempIds.has(params.clientTempId)) {
      return { ok: false, code: 'duplicate', errorVi: 'Tin nhắn đã được gửi.' };
    }

    // Channel & phase authorization (server-side source of truth)
    if (params.channel === 'village') {
      if (!params.senderAlive || params.phase !== 'day') {
        return {
          ok: false,
          code: 'forbidden_phase',
          errorVi: !params.senderAlive
            ? 'Người chơi đã bị loại không thể nhắn vào kênh làng.'
            : 'Kênh làng đang khóa vào ban đêm.',
        };
      }
    } else if (params.channel === 'spirit_forest') {
      if (params.senderAlive) {
        return {
          ok: false,
          code: 'forbidden_phase',
          errorVi: 'Người chơi còn sống không thể truy cập kênh linh hồn.',
        };
      }
    }

    const trimmed = String(params.rawText ?? '').replace(/\r?\n/g, ' ').trim();
    const len = countCodePoints(trimmed);
    if (len === 0) {
      return { ok: false, code: 'empty', errorVi: 'Tin nhắn không được để trống.' };
    }
    if (len > MAX_CHAT_CODEPOINTS) {
      return {
        ok: false,
        code: 'too_long',
        errorVi: `Tin nhắn vượt quá giới hạn ${MAX_CHAT_CODEPOINTS} ký tự.`,
      };
    }

    // Per-sender rate limit
    const recent = (this.senderTimestamps.get(params.senderId) ?? []).filter(
      (ts) => now - ts < this.windowMs
    );
    const lastTs = recent[recent.length - 1] ?? 0;
    if (recent.length >= this.maxPerWindow || (lastTs > 0 && now - lastTs < this.minIntervalMs)) {
      this.senderTimestamps.set(params.senderId, recent);
      return {
        ok: false,
        code: 'rate_limited',
        errorVi: 'Bạn đang gửi tin quá nhanh, vui lòng chờ giây lát.',
      };
    }

    recent.push(now);
    this.senderTimestamps.set(params.senderId, recent);

    const messageId = `msg_${now}_${this.seq++}`;
    if (params.clientTempId) {
      this.seenClientTempIds.add(params.clientTempId);
    }
    this.seenMessageIds.add(messageId);

    const msg: ChatMessageRecord = {
      messageId,
      clientTempId: params.clientTempId,
      senderId: params.senderId,
      senderName: params.senderName,
      gender: params.gender,
      channel: params.channel,
      text: trimmed,
      timestamp: now,
      isSystem: false,
      status: 'confirmed',
    };
    this.pushHistory(msg);
    return { ok: true, message: { ...msg } };
  }

  public recordSystemMessage(
    text: string,
    channel: CommChannelId = 'village',
    nowMs = Date.now()
  ): ChatMessageRecord {
    const msg: ChatMessageRecord = {
      messageId: `sys_${nowMs}_${this.seq++}`,
      senderId: 'system',
      senderName: 'Hệ thống',
      gender: 'male',
      channel,
      text: normalizeChatText(text, 280),
      timestamp: nowMs,
      isSystem: true,
      status: 'confirmed',
    };
    this.seenMessageIds.add(msg.messageId);
    this.pushHistory(msg);
    return { ...msg };
  }

  /**
   * Accepts an inbound confirmed message from network/peer, enforcing dedupe and channel visibility.
   */
  public acceptInboundMessage(
    msg: ChatMessageRecord,
    viewer: Pick<CommunicationState, 'alive' | 'isSpectator' | 'phase'>
  ): ChatMessageRecord | null {
    if (!msg || !msg.messageId || this.seenMessageIds.has(msg.messageId)) return null;
    if (!this.canViewerReadChannel(msg.channel, viewer)) return null;

    const cleanText = normalizeChatText(msg.text, MAX_CHAT_CODEPOINTS);
    if (!cleanText) return null;

    const sanitized: ChatMessageRecord = {
      messageId: String(msg.messageId),
      senderId: String(msg.senderId),
      senderName: String(msg.senderName || msg.senderId),
      gender: msg.gender === 'female' ? 'female' : 'male',
      channel: msg.channel === 'spirit_forest' ? 'spirit_forest' : 'village',
      text: cleanText,
      timestamp: Number.isFinite(msg.timestamp) ? msg.timestamp : Date.now(),
      isSystem: Boolean(msg.isSystem),
      status: 'confirmed',
    };
    this.seenMessageIds.add(sanitized.messageId);
    this.pushHistory(sanitized);
    return { ...sanitized };
  }

  public canViewerReadChannel(
    channel: CommChannelId,
    viewer: Pick<CommunicationState, 'alive' | 'isSpectator' | 'phase'>
  ): boolean {
    if (channel === 'spirit_forest') {
      return viewer.isSpectator || !viewer.alive;
    }
    return true;
  }

  public getVisibleHistory(
    viewer: Pick<CommunicationState, 'alive' | 'isSpectator' | 'phase'>
  ): ChatMessageRecord[] {
    return this.history
      .filter((m) => this.canViewerReadChannel(m.channel, viewer))
      .map((m) => ({ ...m }));
  }

  private pushHistory(msg: ChatMessageRecord): void {
    this.history.push(msg);
    if (this.history.length > 160) {
      this.history.splice(0, this.history.length - 160);
    }
  }

  public clear(): void {
    this.history = [];
    this.seenMessageIds.clear();
    this.seenClientTempIds.clear();
    this.senderTimestamps.clear();
  }
}

export function formatChatTime(timestampMs: number): string {
  try {
    return new Date(timestampMs).toLocaleTimeString('vi-VN', {
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '--:--';
  }
}
