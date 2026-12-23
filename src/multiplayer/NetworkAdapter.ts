import {
  AnimationName,
  CharacterId,
  ChatMessagePayload,
  Direction8,
  EmoteName,
  PlayerStateSnapshot,
  SeatOwnershipEvent,
  SpriteAppearanceId,
  characterIdToAppearanceId,
  deserializePlayerState,
  serializePlayerState,
} from './PlayerState';
import {
  PublicJudgmentEvent,
  sanitizePublicJudgmentEvent,
} from '@/werewolf/JudgmentRuntime';
import { CommChannelId } from '@/werewolf/ChatVoiceRuntime';

export type Unsubscribe = () => void;

export interface VoiceSpeakingEvent {
  playerId: string;
  displayName?: string;
  gender?: 'male' | 'female';
  isSpeaking: boolean;
  level: number;
  channel: CommChannelId;
  authorized: boolean;
  timestamp: number;
}

/**
 * Transport-agnostic multiplayer synchronization interface.
 * Rendering and character simulation depend only on this contract,
 * allowing a real WebSocket / Colyseus / Socket.IO + WebRTC voice adapter
 * to be plugged in without changing character code.
 */
export interface INetworkAdapter {
  readonly isConnected: boolean;
  readonly isSimulatedTransport: boolean;

  connect(roomId: string, localPlayer: PlayerStateSnapshot): Promise<void>;
  disconnect(): void;

  // Outbound state sync
  sendPosition(playerId: string, x: number, y: number, direction: Direction8): void;
  sendAnimation(playerId: string, animation: AnimationName, actionStartTimestamp?: number | null): void;
  sendAppearance(playerId: string, characterId: CharacterId, appearanceId?: SpriteAppearanceId): void;
  sendEmote(
    playerId: string,
    emote: EmoteName | null,
    emoteStartTimestamp?: number | null,
    targetPlayerId?: string | null
  ): void;
  sendSeatChange(event: SeatOwnershipEvent): void;
  sendFloorSit(playerId: string, isOnFloor: boolean): void;
  sendSpeakingStatus(
    playerId: string,
    isSpeaking: boolean,
    level?: number,
    channel?: CommChannelId,
    meta?: { displayName?: string; gender?: 'male' | 'female'; authorized?: boolean }
  ): void;
  sendChatMessage(payload: ChatMessagePayload): void;
  sendPublicJudgment(event: PublicJudgmentEvent): void;

  // Inbound subscriptions
  onPlayerJoin(cb: (player: PlayerStateSnapshot) => void): Unsubscribe;
  onPlayerLeave(cb: (playerId: string) => void): Unsubscribe;
  onStateUpdate(cb: (state: PlayerStateSnapshot) => void): Unsubscribe;
  onSeatChange(cb: (event: SeatOwnershipEvent) => void): Unsubscribe;
  onSpeakingChange(cb: (playerId: string, isSpeaking: boolean, event?: VoiceSpeakingEvent) => void): Unsubscribe;
  onChatMessage(cb: (payload: ChatMessagePayload) => void): Unsubscribe;
  onPublicJudgment(cb: (event: PublicJudgmentEvent) => void): Unsubscribe;

  /** Snapshot of all known players for debugging / inspector UI */
  getAllPlayerStates(): PlayerStateSnapshot[];
}

/**
 * Future WebRTC voice-chat hook interface (not yet connected to a real microphone).
 */
export interface IVoiceChatAdapter {
  readonly isMicrophoneActive: boolean;
  readonly isSimulated: boolean;
  startVoiceSession(roomId: string, playerId: string): Promise<void>;
  stopVoiceSession(): void;
  setMuted(muted: boolean): void;
  onRemoteSpeakingChange(cb: (playerId: string, speaking: boolean, level: number) => void): Unsubscribe;
}

/**
 * Local in-memory loopback adapter used by the Character Playground and
 * 12-character stress test. Clearly flagged as `isSimulatedTransport = true`.
 */
export class LocalLoopbackNetworkAdapter implements INetworkAdapter {
  public isConnected = false;
  public readonly isSimulatedTransport: boolean = true;

  private players = new Map<string, PlayerStateSnapshot>();
  private joinListeners = new Set<(player: PlayerStateSnapshot) => void>();
  private leaveListeners = new Set<(playerId: string) => void>();
  private stateListeners = new Set<(state: PlayerStateSnapshot) => void>();
  private seatListeners = new Set<(event: SeatOwnershipEvent) => void>();
  private speakingListeners = new Set<
    (playerId: string, isSpeaking: boolean, event?: VoiceSpeakingEvent) => void
  >();
  private chatListeners = new Set<(payload: ChatMessagePayload) => void>();
  private judgmentListeners = new Set<(event: PublicJudgmentEvent) => void>();
  protected lastPublicJudgment: PublicJudgmentEvent | null = null;

  public async connect(_roomId: string, localPlayer: PlayerStateSnapshot): Promise<void> {
    this.isConnected = true;
    this.registerPlayer(localPlayer);
  }

  public disconnect(): void {
    this.isConnected = false;
    this.players.clear();
  }

  public registerPlayer(player: PlayerStateSnapshot): void {
    const copy = { ...player, timestamp: Date.now() };
    this.players.set(player.playerId, copy);
    this.joinListeners.forEach((cb) => cb(copy));
  }

  public unregisterPlayer(playerId: string): void {
    if (this.players.delete(playerId)) {
      this.leaveListeners.forEach((cb) => cb(playerId));
    }
  }

  public sendPosition(playerId: string, x: number, y: number, direction: Direction8): void {
    const existing = this.players.get(playerId);
    if (!existing) return;
    existing.x = Math.round(x * 100) / 100;
    existing.y = Math.round(y * 100) / 100;
    existing.direction = direction;
    existing.timestamp = Date.now();
    this.emitState(existing);
  }

  public sendAnimation(
    playerId: string,
    animation: AnimationName,
    actionStartTimestamp?: number | null
  ): void {
    const existing = this.players.get(playerId);
    if (!existing) return;
    const changed = existing.animation !== animation;
    existing.animation = animation;
    if (
      animation === 'idle' ||
      animation === 'walking' ||
      animation === 'running' ||
      animation === 'jumping' ||
      animation === 'landing' ||
      animation === 'sitting_down' ||
      animation === 'seated_idle' ||
      animation === 'campfire_sitting' ||
      animation === 'sit_cross_legged' ||
      animation === 'standing_up'
    ) {
      existing.emote = null;
      existing.emoteStartTimestamp = null;
      existing.targetPlayerId = null;
    }
    if (actionStartTimestamp !== undefined) {
      existing.actionStartTimestamp = actionStartTimestamp;
    } else if (changed) {
      existing.actionStartTimestamp = Date.now();
    }
    existing.timestamp = Date.now();
    this.emitState(existing);
  }

  public sendAppearance(
    playerId: string,
    characterId: CharacterId,
    appearanceId?: SpriteAppearanceId
  ): void {
    const existing = this.players.get(playerId);
    if (!existing) return;
    existing.characterId = characterId;
    existing.characterType = characterId;
    existing.appearanceId = appearanceId ?? characterIdToAppearanceId(characterId);
    existing.timestamp = Date.now();
    this.emitState(existing);
  }

  public sendEmote(
    playerId: string,
    emote: EmoteName | null,
    emoteStartTimestamp: number | null = emote ? Date.now() : null,
    targetPlayerId: string | null = null
  ): void {
    const existing = this.players.get(playerId);
    if (!existing) return;
    existing.emote = emote;
    existing.emoteStartTimestamp = emoteStartTimestamp;
    if (emote) {
      existing.animation = emote;
      existing.actionStartTimestamp = emoteStartTimestamp ?? Date.now();
    } else {
      existing.actionStartTimestamp = existing.actionStartTimestamp ?? null;
    }
    existing.targetPlayerId = targetPlayerId;
    existing.timestamp = Date.now();
    this.emitState(existing);
  }

  public sendSeatChange(event: SeatOwnershipEvent): void {
    if (event.playerId) {
      const existing = this.players.get(event.playerId);
      if (existing) {
        existing.isSitting = event.action === 'claimed';
        existing.isOnFloor = false;
        existing.seatId = event.action === 'claimed' ? event.seatId : null;
        existing.actionStartTimestamp = Date.now();
        existing.timestamp = Date.now();
        this.emitState(existing);
      }
    }
    this.seatListeners.forEach((cb) => cb(event));
  }

  public sendFloorSit(playerId: string, isOnFloor: boolean): void {
    const existing = this.players.get(playerId);
    if (!existing) return;
    existing.isOnFloor = isOnFloor;
    if (isOnFloor) {
      existing.isSitting = false;
      existing.seatId = null;
      existing.animation = 'sit_cross_legged';
    } else {
      existing.animation = 'standing_up';
    }
    existing.actionStartTimestamp = Date.now();
    existing.timestamp = Date.now();
    this.emitState(existing);
  }

  public sendSpeakingStatus(
    playerId: string,
    isSpeaking: boolean,
    level = isSpeaking ? 0.65 : 0,
    channel: CommChannelId = 'village',
    meta?: { displayName?: string; gender?: 'male' | 'female'; authorized?: boolean }
  ): void {
    const existing = this.players.get(playerId);
    if (existing) {
      existing.isSpeaking = isSpeaking;
      existing.timestamp = Date.now();
      this.emitState(existing);
    }
    const ev: VoiceSpeakingEvent = {
      playerId,
      displayName: meta?.displayName ?? existing?.displayName ?? playerId,
      gender:
        meta?.gender ??
        (existing?.characterId === 'female' || existing?.appearanceId === 'default-female'
          ? 'female'
          : 'male'),
      isSpeaking,
      level: isSpeaking ? Math.max(0, Math.min(1, level)) : 0,
      channel,
      authorized: meta?.authorized ?? true,
      timestamp: Date.now(),
    };
    this.emitSpeaking(ev);
  }

  public sendChatMessage(payload: ChatMessagePayload): void {
    this.emitChat({ ...payload });
  }

  public sendPublicJudgment(event: PublicJudgmentEvent): void {
    const clean = sanitizePublicJudgmentEvent(event);
    this.lastPublicJudgment = clean;
    this.emitPublicJudgment(clean);
  }

  public onPlayerJoin(cb: (player: PlayerStateSnapshot) => void): Unsubscribe {
    this.joinListeners.add(cb);
    return () => this.joinListeners.delete(cb);
  }

  public onPlayerLeave(cb: (playerId: string) => void): Unsubscribe {
    this.leaveListeners.add(cb);
    return () => this.leaveListeners.delete(cb);
  }

  public onStateUpdate(cb: (state: PlayerStateSnapshot) => void): Unsubscribe {
    this.stateListeners.add(cb);
    return () => this.stateListeners.delete(cb);
  }

  public onSeatChange(cb: (event: SeatOwnershipEvent) => void): Unsubscribe {
    this.seatListeners.add(cb);
    return () => this.seatListeners.delete(cb);
  }

  public onSpeakingChange(
    cb: (playerId: string, isSpeaking: boolean, event?: VoiceSpeakingEvent) => void
  ): Unsubscribe {
    this.speakingListeners.add(cb);
    return () => this.speakingListeners.delete(cb);
  }

  public onChatMessage(cb: (payload: ChatMessagePayload) => void): Unsubscribe {
    this.chatListeners.add(cb);
    return () => this.chatListeners.delete(cb);
  }

  public onPublicJudgment(cb: (event: PublicJudgmentEvent) => void): Unsubscribe {
    this.judgmentListeners.add(cb);
    return () => this.judgmentListeners.delete(cb);
  }

  public getAllPlayerStates(): PlayerStateSnapshot[] {
    return Array.from(this.players.values()).map((p) => ({ ...p }));
  }

  protected emitSpeaking(ev: VoiceSpeakingEvent): void {
    const copy = { ...ev };
    this.speakingListeners.forEach((cb) => cb(copy.playerId, copy.isSpeaking, copy));
  }

  protected emitChat(payload: ChatMessagePayload): void {
    const copy = { ...payload };
    this.chatListeners.forEach((cb) => cb(copy));
  }

  protected emitPublicJudgment(event: PublicJudgmentEvent): void {
    const clean = sanitizePublicJudgmentEvent(event);
    this.judgmentListeners.forEach((cb) => cb(clean));
  }

  protected emitState(state: PlayerStateSnapshot): void {
    const copy = { ...state };
    this.stateListeners.forEach((cb) => cb(copy));
  }

  protected getInternalPlayer(playerId: string): PlayerStateSnapshot | undefined {
    return this.players.get(playerId);
  }

  protected upsertRemotePlayer(snapshot: PlayerStateSnapshot): void {
    const existed = this.players.has(snapshot.playerId);
    const copy = { ...snapshot, timestamp: snapshot.timestamp ?? Date.now() };
    this.players.set(snapshot.playerId, copy);
    if (!existed) {
      this.joinListeners.forEach((cb) => cb({ ...copy }));
    } else {
      this.stateListeners.forEach((cb) => cb({ ...copy }));
    }
  }
}

export interface MultiClientSyncPacket {
  type: 'join' | 'state' | 'leave' | 'sync_request' | 'public_judgment' | 'speaking' | 'chat';
  senderId: string;
  payload?: string;
}

/**
 * Multi-tab browser synchronization adapter built on top of LocalLoopbackNetworkAdapter
 * using the standard Web BroadcastChannel API. Replicates compact player state snapshots
 * (appearanceId, position, direction, action & actionStartTimestamp — never individual frames)
 * across live browser clients on the same origin, including clean disconnect/reconnect recovery.
 */
export class BroadcastChannelNetworkAdapter extends LocalLoopbackNetworkAdapter {
  public readonly isSimulatedTransport = false;
  private channel: BroadcastChannel | null = null;
  private localPlayerId: string | null = null;
  private lastBroadcastAtMs = 0;
  private lastSignature = '';

  public override async connect(roomId: string, localPlayer: PlayerStateSnapshot): Promise<void> {
    this.disconnect();
    this.localPlayerId = localPlayer.playerId;
    await super.connect(roomId, localPlayer);

    if (typeof BroadcastChannel !== 'undefined') {
      const ch = new BroadcastChannel(`agrou_mp_${roomId}`);
      this.channel = ch;
      ch.onmessage = (ev: MessageEvent<MultiClientSyncPacket>) => {
        this.handleIncomingPacket(ev.data);
      };
      this.postPacket({
        type: 'join',
        senderId: localPlayer.playerId,
        payload: serializePlayerState(localPlayer),
      });
      this.postPacket({
        type: 'sync_request',
        senderId: localPlayer.playerId,
      });
    }
  }

  public override disconnect(): void {
    if (this.channel && this.localPlayerId) {
      this.postPacket({
        type: 'leave',
        senderId: this.localPlayerId,
      });
    }
    this.channel?.close();
    this.channel = null;
    this.localPlayerId = null;
    this.lastSignature = '';
    super.disconnect();
  }

  public handleIncomingPacket(packet: MultiClientSyncPacket): void {
    if (!packet || packet.senderId === this.localPlayerId) return;

    if (packet.type === 'leave') {
      this.emitSpeaking({
        playerId: packet.senderId,
        isSpeaking: false,
        level: 0,
        channel: 'village',
        authorized: true,
        timestamp: Date.now(),
      });
      this.unregisterPlayer(packet.senderId);
      return;
    }

    if (packet.type === 'sync_request') {
      if (this.localPlayerId) {
        const local = this.getInternalPlayer(this.localPlayerId);
        if (local) {
          this.postPacket({
            type: 'join',
            senderId: this.localPlayerId,
            payload: serializePlayerState(local),
          });
        }
        // Share active in-window public judgment event so late/reconnecting peers stay in sync
        // (stale/expired events are automatically rejected by JudgmentEventGuard on the receiver)
        if (this.lastPublicJudgment && Date.now() < this.lastPublicJudgment.expiresAtMs) {
          this.postPacket({
            type: 'public_judgment',
            senderId: this.localPlayerId,
            payload: JSON.stringify(sanitizePublicJudgmentEvent(this.lastPublicJudgment)),
          });
        }
      }
      return;
    }

    if (packet.type === 'public_judgment' && packet.payload) {
      try {
        const parsed = JSON.parse(packet.payload) as PublicJudgmentEvent;
        const clean = sanitizePublicJudgmentEvent(parsed);
        this.lastPublicJudgment = clean;
        this.emitPublicJudgment(clean);
      } catch (err) {
        console.warn('[BroadcastChannelNetworkAdapter] Ignored malformed public judgment packet:', err);
      }
      return;
    }

    if (packet.type === 'speaking' && packet.payload) {
      try {
        const parsed = JSON.parse(packet.payload) as Partial<VoiceSpeakingEvent>;
        if (!parsed.playerId) return;
        const ev: VoiceSpeakingEvent = {
          playerId: String(parsed.playerId),
          displayName: parsed.displayName ? String(parsed.displayName) : undefined,
          gender: parsed.gender === 'female' ? 'female' : 'male',
          isSpeaking: Boolean(parsed.isSpeaking),
          level: Math.max(0, Math.min(1, Number(parsed.level) || 0)),
          channel: parsed.channel === 'spirit_forest' ? 'spirit_forest' : 'village',
          authorized: Boolean(parsed.authorized),
          timestamp: Number.isFinite(parsed.timestamp) ? Number(parsed.timestamp) : Date.now(),
        };
        const existing = this.getInternalPlayer(ev.playerId);
        if (existing) {
          existing.isSpeaking = ev.isSpeaking;
        }
        this.emitSpeaking(ev);
      } catch (err) {
        console.warn('[BroadcastChannelNetworkAdapter] Ignored malformed speaking packet:', err);
      }
      return;
    }

    if (packet.type === 'chat' && packet.payload) {
      try {
        const parsed = JSON.parse(packet.payload) as Partial<ChatMessagePayload>;
        if (!parsed.playerId || typeof parsed.text !== 'string') return;
        this.emitChat({
          messageId: parsed.messageId ? String(parsed.messageId) : undefined,
          playerId: String(parsed.playerId),
          senderName: parsed.senderName ? String(parsed.senderName) : undefined,
          gender: parsed.gender === 'female' ? 'female' : 'male',
          channel: parsed.channel === 'spirit_forest' ? 'spirit_forest' : 'village',
          isSystem: Boolean(parsed.isSystem),
          text: String(parsed.text),
          timestamp: Number.isFinite(parsed.timestamp) ? Number(parsed.timestamp) : Date.now(),
        });
      } catch (err) {
        console.warn('[BroadcastChannelNetworkAdapter] Ignored malformed chat packet:', err);
      }
      return;
    }

    if ((packet.type === 'join' || packet.type === 'state') && packet.payload) {
      try {
        const snap = deserializePlayerState(packet.payload);
        this.upsertRemotePlayer(snap);
      } catch (err) {
        console.warn('[BroadcastChannelNetworkAdapter] Ignored malformed peer state:', err);
      }
    }
  }

  public override sendSpeakingStatus(
    playerId: string,
    isSpeaking: boolean,
    level = isSpeaking ? 0.65 : 0,
    channel: CommChannelId = 'village',
    meta?: { displayName?: string; gender?: 'male' | 'female'; authorized?: boolean }
  ): void {
    super.sendSpeakingStatus(playerId, isSpeaking, level, channel, meta);
    if (this.channel && this.localPlayerId && playerId === this.localPlayerId) {
      const existing = this.getInternalPlayer(playerId);
      const ev: VoiceSpeakingEvent = {
        playerId,
        displayName: meta?.displayName ?? existing?.displayName ?? playerId,
        gender:
          meta?.gender ??
          (existing?.characterId === 'female' || existing?.appearanceId === 'default-female'
            ? 'female'
            : 'male'),
        isSpeaking,
        level: isSpeaking ? Math.max(0, Math.min(1, level)) : 0,
        channel,
        authorized: meta?.authorized ?? true,
        timestamp: Date.now(),
      };
      this.postPacket({
        type: 'speaking',
        senderId: this.localPlayerId,
        payload: JSON.stringify(ev),
      });
    }
  }

  public override sendChatMessage(payload: ChatMessagePayload): void {
    super.sendChatMessage(payload);
    if (this.channel && this.localPlayerId) {
      this.postPacket({
        type: 'chat',
        senderId: this.localPlayerId,
        payload: JSON.stringify(payload),
      });
    }
  }

  public override sendPublicJudgment(event: PublicJudgmentEvent): void {
    const clean = sanitizePublicJudgmentEvent(event);
    this.lastPublicJudgment = clean;
    this.emitPublicJudgment(clean);
    if (this.channel && this.localPlayerId) {
      this.postPacket({
        type: 'public_judgment',
        senderId: this.localPlayerId,
        payload: JSON.stringify(clean),
      });
    }
  }

  protected override emitState(state: PlayerStateSnapshot): void {
    super.emitState(state);
    if (!this.channel || state.playerId !== this.localPlayerId) return;

    const now = Date.now();
    const sig = `${state.characterId}|${state.appearanceId}|${state.x}|${state.y}|${state.direction}|${state.animation}|${state.isSitting}|${state.isOnFloor}|${state.seatId}|${state.emote}|${state.emoteStartTimestamp}|${state.targetPlayerId}`;
    const isDiscreteChange = sig !== this.lastSignature;
    if (!isDiscreteChange && now - this.lastBroadcastAtMs < 400) return;

    // Throttle high-frequency position ticks to ~25 Hz while sending discrete appearance/action changes immediately
    const coreChanged =
      !this.lastSignature ||
      this.lastSignature.split('|').slice(4).join('|') !== sig.split('|').slice(4).join('|') ||
      this.lastSignature.split('|')[0] !== state.characterId;

    if (!coreChanged && now - this.lastBroadcastAtMs < 40) return;

    this.lastSignature = sig;
    this.lastBroadcastAtMs = now;
    this.postPacket({
      type: 'state',
      senderId: state.playerId,
      payload: serializePlayerState(state),
    });
  }

  private postPacket(packet: MultiClientSyncPacket): void {
    try {
      this.channel?.postMessage(packet);
    } catch {
      // Ignore closed channel races during tab unload
    }
  }
}
