import {
  LocalLoopbackNetworkAdapter,
  Unsubscribe,
} from '@/multiplayer/NetworkAdapter';
import {
  AnimationName,
  ChatMessagePayload,
  Direction8,
  EmoteName,
  PlayerStateSnapshot,
  SpriteAppearanceId,
  appearanceIdToCharacterId,
} from '@/multiplayer/PlayerState';
import type { CommChannelId } from '@/werewolf/ChatVoiceRuntime';
import type { SeatGhostView } from '@/werewolf/SeatGhostAuthority';
import type { ActionValidationResult } from '@/werewolf/WerewolfServerEngine';
import type {
  ByeReason, ClientMessage, MatchCommand, MatchSnapshot, PeerState, RoomSnapshot, ServerMessage,
  VoiceGrant, VoiceRequest, VoiceStreamMessage,
} from './protocol';

/** `offline` is practice without a room; `lost` keeps trying to reconnect. */
export type RoomStatus = 'offline' | 'connecting' | 'online' | 'lost';

export interface RoomEvents {
  status: RoomStatus;
  room: RoomSnapshot;
  match: MatchSnapshot | null;
  /** This player's voice rights changed, or their token was renewed. */
  voice: VoiceGrant;
  voiceStream: VoiceStreamMessage;
  chatFail: { tempId: string; error: string };
  seatTaken: null;
  emote: { id: string; emote: EmoteName; target: string | null };
  notice: string;
  bye: ByeReason;
}

const MOVE_MS = 50;
const COMMAND_TIMEOUT_MS = 8_000;
const PING_MS = 10_000;
const VOICE_TIMEOUT_MS = 8_000;
const NO_VOICE: VoiceGrant = { channel: null, sendTo: [], hearFrom: [], token: '', down: false };
/** Server times inside a snapshot, moved to this computer's clock on arrival. */
const TIME_KEY = /(AtMs|deadlineMs)$/;

function shiftTimes(value: unknown, by: number): void {
  if (!value || typeof value !== 'object') return;
  for (const [key, v] of Object.entries(value)) {
    if (typeof v === 'number' && TIME_KEY.test(key)) (value as Record<string, number>)[key] = v + by;
    else shiftTimes(v, by);
  }
}

/**
 * The game's one network object. Without a room it only echoes locally, as before; inside a
 * room it talks to the room server. The account's public id is swapped for the fixed local
 * player id on the way in and out, so the scene and HUD keep a single name for "me".
 */
export class RoomNetwork extends LocalLoopbackNetworkAdapter {
  public status: RoomStatus = 'offline';
  public room: RoomSnapshot | null = null;
  public match: MatchSnapshot | null = null;
  public ghosts: SeatGhostView | null = null;
  public voice: VoiceGrant = NO_VOICE;
  public iceServers: RTCIceServer[] = [];

  private readonly handlers = new Map<keyof RoomEvents, Set<(v: never) => void>>();
  private readonly pending = new Map<string, (r: ActionValidationResult) => void>();
  private readonly voicePending = new Map<string, (r: { ok: boolean; data?: unknown; error?: string }) => void>();
  /** Other players shown as speaking right now. */
  private readonly speaking = new Set<string>();
  private socket: WebSocket | null = null;
  private code: string | null = null;
  private localId = 'player_001';
  private serverId = '';
  private attempt = 0;
  private retryTimer = 0;
  private pingTimer = 0;
  private seq = 0;
  /** Local clock minus server clock, from the fastest message so far. */
  private clockOffset = Infinity;
  private lastSent = '';
  private lastSentAt = 0;
  private flushTimer = 0;

  public on<K extends keyof RoomEvents>(event: K, cb: (v: RoomEvents[K]) => void): Unsubscribe {
    const set = this.handlers.get(event) ?? new Set();
    this.handlers.set(event, set);
    set.add(cb as (v: never) => void);
    return () => set.delete(cb as (v: never) => void);
  }

  private fire<K extends keyof RoomEvents>(event: K, value: RoomEvents[K]): void {
    this.handlers.get(event)?.forEach((cb) => (cb as (v: RoomEvents[K]) => void)(value));
  }

  /** True from entering a room until leaving it, also while the connection is being restored. */
  public get inRoom(): boolean {
    return this.code !== null;
  }

  public joinRoom(code: string, localId: string): void {
    this.leaveRoom();
    this.code = code;
    this.localId = localId;
    (this as { isSimulatedTransport: boolean }).isSimulatedTransport = false;
    this.open();
  }

  public leaveRoom(): void {
    this.code = null;
    this.closeSocket();
    window.clearTimeout(this.retryTimer);
    this.attempt = 0;
    this.room = null;
    this.match = null;
    this.ghosts = null;
    this.takeVoice(NO_VOICE);
    this.clockOffset = Infinity;
    this.dropPeers();
    (this as { isSimulatedTransport: boolean }).isSimulatedTransport = true;
    this.setStatus('offline');
  }

  // --- Room actions -----------------------------------------------------------------

  public setReady(ready: boolean): void {
    this.send({ t: 'ready', ready });
  }
  public startMatch(): void {
    this.send({ t: 'start' });
  }
  public kick(id: string): void {
    this.send({ t: 'kick', id });
  }
  public transferHost(id: string): void {
    this.send({ t: 'transfer', id });
  }
  public sendGhostMove(dx: number, dy: number, dt: number): void {
    this.send({ t: 'ghost', dx, dy, dt });
  }

  /** Asks the voice server for something about this player's own audio connections. */
  public async askVoice<T>(q: VoiceRequest): Promise<T> {
    let r = await this.askVoiceOnce(q);
    // The refusal came with a fresh token
    if (r.error === 'token') r = await this.askVoiceOnce(q);
    if (!r.ok) throw new Error(r.error ?? 'failed');
    return r.data as T;
  }

  private askVoiceOnce(q: VoiceRequest): Promise<{ ok: boolean; data?: unknown; error?: string }> {
    if (this.status !== 'online') return Promise.resolve({ ok: false, error: 'offline' });
    const rid = `v${++this.seq}`;
    return new Promise((resolve) => {
      const timer = window.setTimeout(() => done({ ok: false, error: 'timeout' }), VOICE_TIMEOUT_MS);
      const done = (r: { ok: boolean; data?: unknown; error?: string }) => {
        window.clearTimeout(timer);
        this.voicePending.delete(rid);
        resolve(r);
      };
      this.voicePending.set(rid, done);
      this.send({ t: 'sfu', rid, token: this.voice.token, q });
    });
  }

  private takeVoice(next: VoiceGrant): void {
    this.voice = next;
    // Whoever may no longer be heard also stops being shown as speaking
    for (const id of [...this.speaking]) if (!next.hearFrom.includes(id)) this.showSpeaking(id, false, 0, 'village');
  }

  private showSpeaking(id: string, on: boolean, level: number, channel: CommChannelId): void {
    if (on) this.speaking.add(id);
    else this.speaking.delete(id);
    const who = this.room?.members.find((m) => m.id === id);
    this.emitSpeaking({
      playerId: id, displayName: who?.name ?? id, gender: who?.gender, isSpeaking: on,
      level, channel, authorized: true, timestamp: Date.now(),
    });
  }

  /** Sends a match command; resolves with the server's answer. */
  public command(c: MatchCommand): Promise<ActionValidationResult> {
    const lost = { ok: false, error: 'Mất kết nối. Hãy thử lại khi đã kết nối.' };
    if (this.status !== 'online' || !this.match) return Promise.resolve(lost);
    const rid = `c${++this.seq}`;
    return new Promise((resolve) => {
      const timer = window.setTimeout(() => done(lost), COMMAND_TIMEOUT_MS);
      const done = (r: ActionValidationResult) => {
        window.clearTimeout(timer);
        this.pending.delete(rid);
        resolve(r);
      };
      this.pending.set(rid, done);
      this.send({ t: 'cmd', rid, match: this.match!.view.matchId, c });
    });
  }

  // --- Connection -------------------------------------------------------------------

  private open(): void {
    if (!this.code) return;
    this.setStatus(this.attempt === 0 ? 'connecting' : 'lost');
    const scheme = window.location.protocol === 'https:' ? 'wss' : 'ws';
    const socket = new WebSocket(`${scheme}://${window.location.host}/ws/room?code=${encodeURIComponent(this.code)}`);
    this.socket = socket;
    socket.onmessage = (ev) => {
      if (this.socket === socket) this.receive(String(ev.data));
    };
    socket.onclose = () => {
      if (this.socket !== socket) return;
      this.closeSocket();
      this.takeVoice(NO_VOICE);
      this.dropPeers();
      this.setStatus('lost');
      const wait = Math.min(8_000, 500 * 2 ** this.attempt++);
      this.retryTimer = window.setTimeout(() => this.open(), wait);
    };
  }

  private closeSocket(): void {
    const { socket } = this;
    this.socket = null;
    window.clearInterval(this.pingTimer);
    window.clearTimeout(this.flushTimer);
    this.flushTimer = 0;
    socket?.close();
    this.lastSent = '';
    for (const done of [...this.voicePending.values()]) done({ ok: false, error: 'offline' });
    for (const done of [...this.pending.values()]) done({ ok: false, error: 'Mất kết nối. Hãy thử lại khi đã kết nối.' });
  }

  private setStatus(status: RoomStatus): void {
    if (this.status === status) return;
    this.status = status;
    this.fire('status', status);
  }

  private send(msg: ClientMessage): void {
    if (this.socket?.readyState !== WebSocket.OPEN || !this.serverId) return;
    this.socket.send(JSON.stringify(msg).replaceAll(`"${this.localId}"`, `"${this.serverId}"`));
  }

  private toLocalTime(value: unknown, serverNow: number): void {
    this.clockOffset = Math.min(this.clockOffset, Date.now() - serverNow);
    shiftTimes(value, this.clockOffset);
  }

  private receive(text: string): void {
    let msg = JSON.parse(text) as ServerMessage;
    if (msg.t === 'welcome') this.serverId = msg.you;
    if (this.serverId) msg = JSON.parse(text.replaceAll(`"${this.serverId}"`, `"${this.localId}"`)) as ServerMessage;
    switch (msg.t) {
      case 'welcome':
        this.attempt = 0;
        this.iceServers = msg.iceServers as RTCIceServer[];
        this.clockOffset = Date.now() - msg.now;
        this.pingTimer = window.setInterval(() => this.send({ t: 'ping' }), PING_MS);
        this.setStatus('online');
        for (const m of msg.history) this.emitChatLine(m);
        this.pushOwnState();
        return;
      case 'room': {
        const matchOver = this.match && !msg.room.matchActive;
        this.room = msg.room;
        this.fire('room', msg.room);
        // The match ended while this client was away
        if (matchOver) this.takeMatch(null);
        return;
      }
      case 'match':
        this.toLocalTime(msg.m, msg.now);
        this.takeMatch(msg.m);
        return;
      case 'ghosts':
        this.toLocalTime(msg.g, msg.now);
        this.ghosts = msg.g;
        return;
      case 'judgment':
        this.toLocalTime(msg.ev, msg.now);
        this.emitPublicJudgment(msg.ev);
        return;
      case 'peer':
        if (!this.match) {
          const badge = msg.badge ?? this.room?.members.find((m) => m.id === msg.id)?.badge ?? null;
          this.upsertRemotePlayer(this.peerSnapshot(msg.id, msg.name, msg.s, badge));
        }
        return;
      case 'peerLeft':
        this.unregisterPlayer(msg.id);
        return;
      case 'seatTaken':
        this.fire('seatTaken', null);
        return;
      case 'emote':
        this.fire('emote', { id: msg.id, emote: msg.emote as EmoteName, target: msg.target });
        return;
      case 'chat':
        this.emitChatLine(msg.m);
        return;
      case 'chatFail':
        this.fire('chatFail', { tempId: msg.tmp, error: msg.error });
        return;
      case 'speak':
        this.showSpeaking(msg.id, msg.on, msg.level, msg.channel);
        return;
      case 'voice': {
        const { t: _t, ...grant } = msg;
        this.takeVoice(grant);
        this.fire('voice', grant);
        return;
      }
      case 'sfuRes':
        this.voicePending.get(msg.rid)?.(msg);
        return;
      case 'sfuNew':
      case 'sfuGone':
      case 'sfuReset':
        this.fire('voiceStream', msg);
        return;
      case 'res':
        this.pending.get(msg.rid)?.({ ok: msg.ok, error: msg.error });
        return;
      case 'error':
        this.fire('notice', msg.error);
        return;
      case 'bye':
        this.leaveRoom();
        this.fire('bye', msg.reason);
        return;
    }
  }

  private takeMatch(next: MatchSnapshot | null): void {
    const started = next && !this.match;
    this.match = next;
    if (!next || next.view.seatGhost.viewerStatus !== 'dead') this.ghosts = null;
    if (started) this.dropPeers();
    this.fire('match', next);
    // Back in the lobby: show the others where this player stands
    if (!next) this.pushOwnState();
  }

  // --- Lobby players ----------------------------------------------------------------

  private dropPeers(): void {
    for (const p of this.getAllPlayerStates()) {
      if (p.playerId !== this.localId) this.unregisterPlayer(p.playerId);
    }
  }

  private peerSnapshot(id: string, name: string, s: PeerState, badge: string | null = null): PlayerStateSnapshot {
    const characterId = appearanceIdToCharacterId(s.appearanceId);
    return {
      playerId: id, displayName: name, badge, characterId, characterType: characterId,
      appearanceId: s.appearanceId as SpriteAppearanceId, x: s.x, y: s.y,
      direction: s.direction as Direction8, animation: s.animation as AnimationName,
      isSitting: s.isSitting, isOnFloor: s.isOnFloor, seatId: s.seatId, isSpeaking: false,
      emote: s.emote as EmoteName | null, emoteStartTimestamp: s.emoteAt, actionStartTimestamp: s.actionAt,
      targetPlayerId: s.targetId, timestamp: Date.now(),
    };
  }

  private pushOwnState(): void {
    this.lastSent = '';
    const me = this.getInternalPlayer(this.localId);
    if (me) this.sendState(me);
  }

  private sendState(p: PlayerStateSnapshot): void {
    if (this.status !== 'online' || this.match) return;
    const s: PeerState = {
      x: p.x, y: p.y, direction: p.direction, animation: p.animation,
      appearanceId: p.appearanceId ?? (p.characterId === 'female' ? 'default-female' : 'default-male'),
      isSitting: p.isSitting, isOnFloor: Boolean(p.isOnFloor), seatId: p.seatId,
      emote: p.emote, emoteAt: p.emoteStartTimestamp ?? null, actionAt: p.actionStartTimestamp ?? null,
      targetId: p.targetPlayerId ?? null,
    };
    const key = JSON.stringify(s);
    if (key === this.lastSent) return;
    const wait = this.lastSentAt + MOVE_MS - Date.now();
    if (wait > 0) {
      this.flushTimer ||= window.setTimeout(() => {
        this.flushTimer = 0;
        const me = this.getInternalPlayer(this.localId);
        if (me) this.sendState(me);
      }, wait);
      return;
    }
    this.lastSent = key;
    this.lastSentAt = Date.now();
    this.send({ t: 'state', s });
  }

  protected override emitState(state: PlayerStateSnapshot): void {
    super.emitState(state);
    if (this.code && state.playerId === this.localId) this.sendState(state);
  }

  // --- Emotes, chat and voice -------------------------------------------------------

  public override sendEmote(
    playerId: string,
    emote: EmoteName | null,
    startedAt?: number | null,
    target?: string | null
  ): void {
    // Only this player's own emotes; the others' come from the server
    if (this.code && playerId !== this.localId) return;
    super.sendEmote(playerId, emote, startedAt, target);
    if (this.match && emote) this.send({ t: 'emote', emote, target: target ?? null });
  }

  public override sendChatMessage(payload: ChatMessagePayload): void {
    if (!this.code) super.sendChatMessage(payload);
    else if (this.status === 'online') this.send({ t: 'chat', text: payload.text, tmp: payload.clientTempId ?? '' });
    else this.fire('chatFail', { tempId: payload.clientTempId ?? '', error: 'Mất kết nối. Tin nhắn chưa được gửi.' });
  }

  private emitChatLine(m: Extract<ServerMessage, { t: 'chat' }>['m']): void {
    this.emitChat({
      messageId: m.messageId, clientTempId: m.clientTempId, playerId: m.senderId, senderName: m.senderName,
      gender: m.gender, channel: m.channel === 'spirit_forest' ? 'spirit_forest' : 'village', isSystem: m.isSystem, text: m.text,
      timestamp: Number.isFinite(this.clockOffset) ? m.timestamp + this.clockOffset : m.timestamp,
    });
  }

  public override sendSpeakingStatus(
    playerId: string,
    isSpeaking: boolean,
    level = isSpeaking ? 0.65 : 0,
    channel: CommChannelId = 'village',
    meta?: { displayName?: string; gender?: 'male' | 'female'; authorized?: boolean }
  ): void {
    super.sendSpeakingStatus(playerId, isSpeaking, level, channel, meta);
    if (this.code && playerId === this.localId) this.send({ t: 'speak', on: isSpeaking, level });
  }
}
