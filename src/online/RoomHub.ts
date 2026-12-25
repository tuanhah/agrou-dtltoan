import { ROOM_PLAYERS } from '../../shared/phaseTimings.mjs';
import { deckProblem } from '../../shared/roleDeck.mjs';
import { UNIVERSAL_EMOTE_LIST } from '../characters/UniversalAnimationLibrary';
import { ChatChannelAuthority, CommChannelId, derivePhaseCommPermissions } from '../werewolf/ChatVoiceRuntime';
import type { MatchRecord } from '../werewolf/WerewolfServerEngine';
import { OnlineMatch } from './OnlineMatch';
import type {
  ByeReason, ChatLine, ClientMessage, PeerState, RoomSnapshot, ServerMessage, VoiceChannel, VoiceRequest,
} from './protocol';

/** The part of the account/room store the hub needs (`server/dtlAuthCore.mjs`). */
export interface StoredRoom {
  code: string;
  maxPlayers: number;
  deck: import('../../shared/roleDeck.mjs').RoleDeck | null;
  timings: import('../../shared/phaseTimings.mjs').PhaseTimings;
  rules: import('../../shared/roomRules.mjs').RoomRules;
  hostUserId: string;
  hostPublicId: string;
  hostName: string;
  micEnabled: boolean;
  players: Array<{ userId: string; publicId: string; displayName: string; character?: string; badge?: string | null }>;
  matchActive: boolean;
  /** Public ids playing the match this server runs; null when none runs. */
  matchPlayerIds?: string[] | null;
  name?: string;
  mode?: string;
}
export interface RoomStore {
  rooms: Map<string, StoredRoom>;
  roomView(room: StoredRoom, viewerId: string): Record<string, unknown>;
  leaveRoom(userId: string, code: string): unknown;
  onRoomChanged: ((code: string) => void) | null;
  awardMatchRewards?: (
    matchId: string,
    entries: Array<{ publicId: string; won: boolean; isMvp: boolean; score: number }>,
    nowMs?: number
  ) => unknown;
  recordMatch?: (
    match: MatchRecord & { matchId: string; roomName: string; mode: string; startedAt: number; endedAt: number }
  ) => unknown;
}
export interface HubSocket {
  send(text: string): void;
  close(): void;
}

/** Everything a voice token is tied to. */
export interface VoiceClaims {
  room: string;
  player: string;
  channel: VoiceChannel | null;
  epoch: number;
}
/** The media server (`server/voiceSfu.mjs`). It obeys the routes; it never decides them. */
export interface VoiceMedia {
  issue(claims: VoiceClaims, now: number): string;
  verify(token: unknown, claims: VoiceClaims, now: number): boolean;
  /** Listener id -> ids that listener may hear. Rights taken away stop before this returns. */
  setRoutes(code: string, routes: Map<string, string[]>): void;
  request(
    code: string, id: string, notify: (msg: ServerMessage) => void, q: VoiceRequest, routes: Map<string, string[]>
  ): Promise<unknown>;
  leave(code: string, id: string): void;
  closeRoom(code: string): void;
  onReset: ((code: string) => void) | null;
}

interface Client {
  socket: HubSocket;
  userId: string;
  id: string;
  state: PeerState | null;
  lastView: string;
  lastVoice: string;
  /** Grows with every change of this player's voice rights; older tokens stop working. */
  voiceEpoch: number;
  voiceChannel: VoiceChannel | null;
  tokenAt: number;
  lastGhosts: string;
  /** Message allowance, refilled over time. */
  tokens: number;
  tokensAt: number;
  /** When the latest emotes were shown. */
  emotes: number[];
}

interface LiveRoom {
  code: string;
  clients: Map<string, Client>;
  ready: Set<string>;
  slots: Map<string, number>;
  offlineSince: Map<string, number>;
  known: Map<string, string>;
  chat: ChatChannelAuthority;
  history: ChatLine[];
  match: OnlineMatch | null;
  rewardedMatchId: string | null;
  matchStartedAt: number;
  matchSeq: number;
  pushedAt: number;
  settingsKey: string;
  hostId: string;
}

const SLOTS = 12;
/** A lobby member whose connection stays lost for this long gives up the seat. */
export const LOBBY_OFFLINE_MS = 60_000;
/** A match nobody is connected to any more is dropped. */
export const MATCH_EMPTY_MS = 120_000;
/** A voice token is renewed after this long; it lives longer than that. */
const VOICE_TOKEN_RENEW_MS = 12_000;
const HISTORY = 60;
const TOKENS_MAX = 160;
const TOKENS_PER_SECOND = 70;
/** More than this many emotes in the window are not passed on. */
const EMOTES_PER_WINDOW = 8;
const EMOTE_WINDOW_MS = 5_000;
const EMOTES = new Set<string>(UNIVERSAL_EMOTE_LIST.map((e) => e.emote));
const WORD = /^[a-z0-9_-]{1,40}$/i;

const num = (v: unknown, min: number, max: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : null;
const word = (v: unknown) => (typeof v === 'string' && WORD.test(v) ? v : null);

/** Live side of every room: presence, ready/start, chat, voice signalling and the match itself. */
export class RoomHub {
  private readonly rooms = new Map<string, LiveRoom>();

  constructor(
    private readonly store: RoomStore,
    private readonly options: {
      iceServers?: () => unknown[]; voice?: VoiceMedia | null; now?: () => number; rng?: () => number;
    } = {}
  ) {
    if (options.voice) {
      options.voice.onReset = (code) => {
        const room = this.rooms.get(code);
        if (room) this.broadcast(room, { t: 'sfuReset' });
      };
    }
    store.onRoomChanged = (code) => this.syncRoom(code);
    for (const code of store.rooms.keys()) this.syncRoom(code);
  }

  private now(): number {
    return this.options.now?.() ?? Date.now();
  }

  /** Opens a member's connection. The caller has already checked the session. */
  public connect(user: { userId: string; publicId: string }, code: string, socket: HubSocket): Client | null {
    const stored = this.store.rooms.get(code);
    if (!stored?.players.some((p) => p.userId === user.userId)) {
      this.write(socket, { t: 'bye', reason: 'closed' });
      socket.close();
      return null;
    }
    const room = this.live(stored);
    const id = user.publicId;
    const old = room.clients.get(id);
    if (old) this.bye(room, old, 'replaced');
    const now = this.now();
    const client: Client = {
      socket, userId: user.userId, id, state: null, lastView: '', lastVoice: '', voiceEpoch: 0, voiceChannel: null, tokenAt: 0, lastGhosts: '',
      tokens: TOKENS_MAX, tokensAt: now, emotes: [],
    };
    room.clients.set(id, client);
    room.offlineSince.delete(id);
    const seesGhosts = this.commOf(room, id).channel === 'spirit_forest';
    this.send(client, {
      t: 'welcome', you: id, now, iceServers: this.options.iceServers?.() ?? [],
      history: room.history.filter((m) => m.channel === 'village' || seesGhosts),
    });
    this.pushRoom(room);
    if (room.match) this.pushMatch(room);
    else this.sendPeers(room, client);
    this.pushVoice(room);
    return client;
  }

  public disconnect(code: string, client: Client): void {
    const room = this.rooms.get(code);
    // A replaced connection closes after the new one took its place
    if (!room || room.clients.get(client.id) !== client) return;
    room.clients.delete(client.id);
    this.options.voice?.leave(code, client.id);
    room.offlineSince.set(client.id, this.now());
    if (!room.match) room.ready.delete(client.id);
    this.broadcast(room, { t: 'peerLeft', id: client.id });
    this.pushRoom(room);
    this.pushVoice(room);
  }

  public receive(code: string, client: Client, text: string): void {
    const room = this.rooms.get(code);
    if (!room || room.clients.get(client.id) !== client) return;
    const now = this.now();
    client.tokens = Math.min(TOKENS_MAX, client.tokens + ((now - client.tokensAt) / 1000) * TOKENS_PER_SECOND);
    client.tokensAt = now;
    if (client.tokens < 1) return;
    client.tokens -= 1;
    let msg: ClientMessage;
    try {
      msg = JSON.parse(text) as ClientMessage;
    } catch {
      return;
    }
    if (msg && typeof msg === 'object') this.handle(room, client, msg, now);
  }

  private handle(room: LiveRoom, client: Client, msg: ClientMessage, now: number): void {
    const { id } = client;
    switch (msg.t) {
      case 'ping':
        this.send(client, { t: 'pong', now });
        if (now - client.tokenAt >= VOICE_TOKEN_RENEW_MS) this.sendVoice(room, client);
        return;
      case 'ready':
        if (room.match) return;
        if (msg.ready === true) room.ready.add(id);
        else room.ready.delete(id);
        this.pushRoom(room);
        return;
      case 'start':
        this.start(room, client, now);
        return;
      case 'kick':
      case 'transfer':
        this.hostAction(room, client, msg.t, String(msg.id));
        return;
      case 'state': {
        const state = room.match ? null : this.cleanState(msg.s);
        if (!state) return;
        if (state.seatId && state.seatId !== client.state?.seatId && this.seatOwner(room, state.seatId, id)) {
          this.send(client, { t: 'seatTaken' });
          return;
        }
        client.state = state;
        this.sendPeer(room, client);
        return;
      }
      case 'emote': {
        const emote = word(msg.emote);
        if (!emote || !EMOTES.has(emote)) return;
        client.emotes = client.emotes.filter((at) => now - at < EMOTE_WINDOW_MS);
        if (client.emotes.length >= EMOTES_PER_WINDOW) return;
        client.emotes.push(now);
        const target = typeof msg.target === 'string' && this.isMember(room, msg.target) ? msg.target : null;
        this.toChannel(room, id, { t: 'emote', id, emote, target });
        return;
      }
      case 'chat':
        this.chat(room, client, msg.text, msg.tmp, now);
        return;
      case 'cmd': {
        const rid = String(msg.rid).slice(0, 40);
        const { match } = room;
        if (!match || !msg.c || typeof msg.c !== 'object' || msg.match !== match.engine.matchId) {
          this.send(client, { t: 'res', rid, ok: false, error: 'Ván đấu đã thay đổi. Hãy thử lại.' });
          return;
        }
        const r = match.command(id, msg.c, now);
        // The new state goes first, so a result is always read against it
        this.advance(room, now);
        this.send(client, { t: 'res', rid, ok: r.ok, error: r.error });
        return;
      }
      case 'ghost': {
        const [dx, dy, dt] = [num(msg.dx, -1, 1), num(msg.dy, -1, 1), num(msg.dt, 0, 250)];
        if (room.match && dx !== null && dy !== null && dt !== null) {
          room.match.engine.submitGhostMove(id, dx, dy, dt, now);
        }
        return;
      }
      case 'speak': {
        const channel = this.voiceOf(room, id);
        if (!channel) return;
        const on = msg.on === true;
        const out: ServerMessage = { t: 'speak', id, on, level: on ? (num(msg.level, 0, 1) ?? 0) : 0, channel };
        // Also the end of speech goes to the hearers only: anything else would name a wolf
        for (const to of this.hearers(room, id)) this.sendTo(room, to, out);
        return;
      }
      case 'sfu':
        this.voiceRequest(room, client, msg, now);
        return;
    }
  }

  /** Clock of every room; call it a few times per second. */
  public tick(): void {
    const now = this.now();
    for (const room of [...this.rooms.values()]) {
      if (room.match) {
        if (room.clients.size === 0 && Math.min(...room.offlineSince.values()) + MATCH_EMPTY_MS < now) {
          this.endMatch(room);
        } else {
          this.advance(room, now, false);
          this.pushGhosts(room, now);
        }
        continue;
      }
      for (const [id, since] of [...room.offlineSince]) {
        if (now - since < LOBBY_OFFLINE_MS) continue;
        const member = this.store.rooms.get(room.code)?.players.find((p) => p.publicId === id);
        room.offlineSince.delete(id);
        if (member) this.store.leaveRoom(member.userId, room.code);
      }
    }
  }

  // --- Room members -----------------------------------------------------------------

  private live(stored: StoredRoom): LiveRoom {
    let room = this.rooms.get(stored.code);
    if (!room) {
      room = {
        code: stored.code, clients: new Map(), ready: new Set(), slots: new Map(), offlineSince: new Map(),
        known: new Map(), chat: new ChatChannelAuthority(), history: [], match: null, rewardedMatchId: null, matchStartedAt: 0, matchSeq: 0, pushedAt: 0,
        settingsKey: '', hostId: stored.hostPublicId,
      };
      this.rooms.set(stored.code, room);
      this.takeMembers(room, stored);
    }
    return room;
  }

  /** The store changed the room (join, leave, new settings, new host). */
  private syncRoom(code: string): void {
    const stored = this.store.rooms.get(code);
    const room = this.rooms.get(code);
    if (!stored) {
      if (!room) return;
      for (const c of [...room.clients.values()]) this.bye(room, c, 'closed');
      this.options.voice?.closeRoom(code);
      this.rooms.delete(code);
      return;
    }
    if (!room) {
      this.live(stored);
      return;
    }
    this.takeMembers(room, stored);
    this.pushRoom(room);
    this.pushVoice(room);
  }

  private takeMembers(room: LiveRoom, stored: StoredRoom): void {
    const now = this.now();
    const ids = new Set(stored.players.map((p) => p.publicId));
    for (const [id, name] of [...room.known]) {
      if (ids.has(id)) continue;
      const client = room.clients.get(id);
      if (client) this.bye(room, client, 'closed');
      room.known.delete(id);
      room.ready.delete(id);
      room.slots.delete(id);
      room.offlineSince.delete(id);
      this.broadcast(room, { t: 'peerLeft', id });
      this.system(room, `${name} đã rời phòng.`, now);
    }
    for (const p of stored.players) {
      if (room.known.has(p.publicId)) continue;
      const used = new Set(room.slots.values());
      const free = Array.from({ length: SLOTS }, (_, i) => i).find((i) => !used.has(i)) ?? 0;
      room.slots.set(p.publicId, free);
      if (!room.clients.has(p.publicId)) room.offlineSince.set(p.publicId, now);
      room.known.set(p.publicId, p.displayName);
      this.system(room, `${p.displayName} đã vào phòng.`, now);
    }
    if (stored.hostPublicId !== room.hostId) {
      room.hostId = stored.hostPublicId;
      this.system(room, `${stored.hostName} là chủ phòng mới.`, now);
    }
    const key = JSON.stringify([stored.deck, stored.timings, stored.maxPlayers, stored.rules]);
    if (room.settingsKey && room.settingsKey !== key && !room.match) {
      room.ready.clear();
      this.system(room, 'Chủ phòng vừa đổi cài đặt. Mọi người hãy sẵn sàng lại.', now);
    }
    room.settingsKey = key;
  }

  private hostAction(room: LiveRoom, client: Client, what: 'kick' | 'transfer', targetId: string): void {
    const stored = this.store.rooms.get(room.code);
    if (!stored || stored.hostUserId !== client.userId || room.match || targetId === client.id) return;
    const target = stored.players.find((p) => p.publicId === targetId);
    if (!target) return;
    if (what === 'kick') {
      const kicked = room.clients.get(targetId);
      if (kicked) this.bye(room, kicked, 'kicked');
      this.store.leaveRoom(target.userId, room.code);
      return;
    }
    stored.hostUserId = target.userId;
    stored.hostPublicId = target.publicId;
    stored.hostName = target.displayName;
    this.syncRoom(room.code);
  }

  private startProblem(room: LiveRoom, stored: StoredRoom): string | null {
    const count = stored.players.length;
    if (room.match) return 'Trận đấu đang diễn ra.';
    if (count < ROOM_PLAYERS.min) return `Cần thêm ${ROOM_PLAYERS.min - count} người nữa để bắt đầu.`;
    if (count > SLOTS) return `Tối đa ${SLOTS} người chơi.`;
    const offline = stored.players.find((p) => !room.clients.has(p.publicId));
    if (offline) return `${offline.displayName} đang mất kết nối.`;
    const waiting = stored.players.filter((p) => p.publicId !== stored.hostPublicId && !room.ready.has(p.publicId));
    if (waiting.length) return `Còn ${waiting.length} người chưa sẵn sàng.`;
    return stored.deck ? deckProblem(stored.deck, count) : null;
  }

  private snapshot(room: LiveRoom, stored: StoredRoom, client: Client): RoomSnapshot {
    return {
      ...(this.store.roomView(stored, client.userId) as unknown as RoomSnapshot),
      startProblem: this.startProblem(room, stored),
      members: stored.players
        .map((p) => ({
          id: p.publicId,
          name: p.displayName,
          gender: p.character === 'female' ? ('female' as const) : ('male' as const),
          badge: p.badge ?? null,
          slot: room.slots.get(p.publicId) ?? 0,
          host: p.publicId === stored.hostPublicId,
          ready: room.ready.has(p.publicId),
          online: room.clients.has(p.publicId),
        }))
        .sort((a, b) => a.slot - b.slot),
    };
  }

  // --- Match ------------------------------------------------------------------------

  private start(room: LiveRoom, client: Client, now: number): void {
    const stored = this.store.rooms.get(room.code);
    if (!stored) return;
    const problem =
      stored.hostUserId !== client.userId ? 'Chỉ chủ phòng được bắt đầu.' : this.startProblem(room, stored);
    if (problem) {
      this.send(client, { t: 'error', error: problem });
      return;
    }
    room.matchSeq += 1;
    const players = stored.players.map((p) => ({
      playerId: p.publicId,
      displayName: p.displayName,
      gender: p.character === 'female' ? ('female' as const) : ('male' as const),
    }));
    room.match = new OnlineMatch(
      `${room.code}_${now.toString(36)}_${room.matchSeq}`,
      players,
      { timings: stored.timings, deck: stored.deck, rules: stored.rules },
      { judgment: (ev) => this.broadcast(room, { t: 'judgment', ev, now: this.now() }) },
      now,
      this.options.rng
    );
    room.rewardedMatchId = null;
    room.matchStartedAt = now;
    stored.matchActive = true;
    stored.matchPlayerIds = players.map((p) => p.playerId);
    for (const c of room.clients.values()) {
      c.state = null;
      c.lastView = '';
    }
    this.system(room, 'Trận đấu bắt đầu. Hãy xem vai của bạn.', now);
    this.pushRoom(room);
    this.pushMatch(room);
    this.pushVoice(room);
  }

  private settleMatchRewards(room: LiveRoom, now: number): void {
    const { match } = room;
    if (!match || match.engine.getPhase() !== 'GAME_OVER') return;
    const matchKey = match.engine.matchId;
    if (room.rewardedMatchId === matchKey) return;
    const scoreboard = match.engine.getScoreboard();
    if (!scoreboard) return;
    room.rewardedMatchId = matchKey;
    this.store.awardMatchRewards?.(
      matchKey,
      scoreboard.entries.map((entry) => ({
        publicId: entry.playerId,
        won: entry.won && !match.hasForfeited(entry.playerId),
        isMvp: entry.isMvp && !match.hasForfeited(entry.playerId),
        score: entry.score,
      })),
      now
    );
    const record = match.engine.getMatchRecord();
    const stored = this.store.rooms.get(room.code);
    if (!record) return;
    try {
      this.store.recordMatch?.({
        ...record,
        players: record.players.map((p) => (match.hasForfeited(p.playerId) ? { ...p, won: false, isMvp: false } : p)),
        matchId: matchKey, roomName: stored?.name ?? room.code, mode: stored?.mode ?? '',
        startedAt: room.matchStartedAt, endedAt: now,
      });
    } catch (err) {
      // A full disk must not freeze the room on its result screen
      console.error('[DTL] Match history was not saved:', err);
    }
  }

  private advance(room: LiveRoom, now: number, commanded = true): void {
    const { match } = room;
    if (!match) return;
    const moved = match.tick(now, (id) => room.clients.has(id), (id) => !room.known.has(id));
    this.settleMatchRewards(room, now);
    if (match.isFinished()) {
      this.endMatch(room);
      return;
    }
    // Besides moves and commands, only slow things such as a rising ghost change a view
    if (!moved && !commanded && now - room.pushedAt < 500) return;
    room.pushedAt = now;
    this.pushMatch(room);
    this.pushVoice(room);
  }

  private endMatch(room: LiveRoom): void {
    const stored = this.store.rooms.get(room.code);
    room.match = null;
    room.rewardedMatchId = null;
    room.ready.clear();
    room.history = room.history.filter((m) => m.channel === 'village');
    if (stored) {
      stored.matchActive = false;
      stored.matchPlayerIds = null;
    }
    // The lobby grace period starts now for whoever is away
    for (const id of room.offlineSince.keys()) room.offlineSince.set(id, this.now());
    this.broadcast(room, { t: 'match', m: null, now: this.now() });
    this.pushRoom(room);
    this.pushVoice(room);
  }

  // --- Who may talk to whom ---------------------------------------------------------

  /** Same day/night/ghost rule the game screen uses, applied on the server. */
  private commOf(room: LiveRoom, id: string): { channel: CommChannelId; authorized: boolean; alive: boolean; night: boolean } {
    const { match } = room;
    if (!match) return { channel: 'village', authorized: true, alive: true, night: false };
    const isAlive = match.isAlive(id);
    const c = derivePhaseCommPermissions({
      matchPhase: match.engine.getPhase(),
      isAlive,
      isEliminatedPlayer: match.engine.canUseGhostChannel(id),
    });
    return { channel: c.channel, authorized: c.authorized && (!isAlive || !match.soleSpeaker() || match.soleSpeaker() === id), alive: isAlive, night: c.phase === 'night' };
  }

  private onlineIds(room: LiveRoom, except: string): string[] {
    return [...room.clients.keys()].filter((id) => id !== except);
  }

  /** People who may receive what `id` says or shows now; the dead are heard by the dead only. */
  private audience(room: LiveRoom, id: string): string[] {
    const me = this.commOf(room, id);
    if (!me.authorized) return [];
    return this.onlineIds(room, id).filter(
      (other) => me.channel === 'village' || this.commOf(room, other).channel === 'spirit_forest'
    );
  }

  /**
   * The channel `id` may speak in now, by the rules of the game; null: silence.
   * Lobby and result screen: everybody together. Day: the living. Night: only the wolves, during
   * their call. The dead: among themselves until the match is over.
   */
  private voiceOf(room: LiveRoom, id: string): VoiceChannel | null {
    if (!this.store.rooms.get(room.code)?.micEnabled) return null;
    const { match } = room;
    if (match && !match.has(id)) return null;
    if (!match || match.engine.getPhase() === 'GAME_OVER') return 'village';
    if (match.engine.canUseWolfVoice(id)) return 'wolf_pack';
    const comm = this.commOf(room, id);
    return comm.authorized ? comm.channel : null;
  }

  /** Online people who may hear `id` now. */
  private hearers(room: LiveRoom, id: string): string[] {
    const channel = this.voiceOf(room, id);
    if (!channel) return [];
    return this.onlineIds(room, id).filter(
      // The dead still listen to the village; every other channel is for its own members only
      (other) => channel === 'village' || this.voiceOf(room, other) === channel
    );
  }

  /** For every listener the people they may hear: the only thing the media server goes by. */
  private voiceRoutes(room: LiveRoom): Map<string, string[]> {
    const routes = new Map<string, string[]>([...room.clients.keys()].map((id) => [id, []]));
    for (const id of room.clients.keys()) for (const to of this.hearers(room, id)) routes.get(to)?.push(id);
    return routes;
  }

  private voiceRequest(room: LiveRoom, client: Client, msg: Extract<ClientMessage, { t: 'sfu' }>, now: number): void {
    const rid = String(msg.rid).slice(0, 40);
    const { voice } = this.options;
    const refuse = (error: string) => this.send(client, { t: 'sfuRes', rid, ok: false, error });
    if (!voice || !msg.q || typeof msg.q !== 'object') return refuse('down');
    if (!voice.verify(msg.token, this.voiceClaims(room, client), now)) {
      this.sendVoice(room, client);
      return refuse('token');
    }
    // Opening the microphone needs a channel; the routes still decide whether anybody hears it
    if ((msg.q.op === 'send' || msg.q.op === 'produce') && !client.voiceChannel) return refuse('forbidden');
    const still = () => room.clients.get(client.id) === client;
    voice.request(room.code, client.id, (m) => { if (still()) this.send(client, m); }, msg.q, this.voiceRoutes(room)).then(
      (data) => {
        if (still()) this.send(client, { t: 'sfuRes', rid, ok: true, data });
        // Left while the media server was busy: nothing of this player stays behind
        else if (!room.clients.has(client.id)) voice.leave(room.code, client.id);
      },
      (err: Error) => { if (still()) refuse(err.message === 'busy' ? 'busy' : 'rejoin'); }
    );
  }

  private voiceClaims(room: LiveRoom, client: Client): VoiceClaims {
    return { room: room.code, player: client.id, channel: client.voiceChannel, epoch: client.voiceEpoch };
  }

  private sendVoice(room: LiveRoom, client: Client, routes = this.voiceRoutes(room)): void {
    const { voice } = this.options;
    client.tokenAt = this.now();
    this.send(client, {
      t: 'voice', channel: client.voiceChannel, sendTo: this.hearers(room, client.id),
      hearFrom: routes.get(client.id) ?? [], down: !voice,
      token: voice?.issue(this.voiceClaims(room, client), client.tokenAt) ?? '',
    });
  }

  private toChannel(room: LiveRoom, id: string, msg: ServerMessage): void {
    for (const to of this.audience(room, id)) this.sendTo(room, to, msg);
  }

  private chat(room: LiveRoom, client: Client, text: unknown, rawTmp: unknown, now: number): void {
    const comm = this.commOf(room, client.id);
    const stored = this.store.rooms.get(room.code)?.players.find((p) => p.publicId === client.id);
    const tmp = String(rawTmp ?? '').slice(0, 60);
    if (comm.alive && !comm.night && !comm.authorized) {
      this.send(client, { t: 'chatFail', tmp, error: 'Hãy để người sắp rời làng nói lời cuối.' });
      return;
    }
    const r = room.chat.submitMessage({
      senderId: client.id,
      senderName: stored?.displayName ?? client.id,
      gender: stored?.character === 'female' ? 'female' : 'male',
      channel: comm.channel,
      rawText: typeof text === 'string' ? text.slice(0, 1000).replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, ' ') : '',
      senderAlive: comm.alive,
      phase: comm.night ? 'night' : 'day',
      // Ids from two players must not collide
      clientTempId: tmp && `${client.id}:${tmp}`,
      nowMs: now,
    });
    if (!r.ok || !r.message) {
      this.send(client, { t: 'chatFail', tmp, error: r.errorVi ?? 'Không gửi được tin nhắn.' });
      return;
    }
    const { messageId, senderId, senderName, gender, channel, timestamp } = r.message;
    const line: ChatLine = { messageId, senderId, senderName, gender, channel, text: r.message.text, timestamp, isSystem: false };
    this.remember(room, line);
    this.send(client, { t: 'chat', m: { ...line, clientTempId: tmp } });
    this.toChannel(room, client.id, { t: 'chat', m: line });
  }

  private system(room: LiveRoom, text: string, now: number): void {
    const { messageId, timestamp } = room.chat.recordSystemMessage(text, 'village', now);
    const m: ChatLine = {
      messageId, senderId: 'system', senderName: 'Hệ thống', gender: 'male', channel: 'village', text, timestamp, isSystem: true,
    };
    this.remember(room, m);
    this.broadcast(room, { t: 'chat', m });
  }

  private remember(room: LiveRoom, line: ChatLine): void {
    room.history.push(line);
    if (room.history.length > HISTORY) room.history.shift();
  }

  // --- Lobby movement ---------------------------------------------------------------

  private isMember(room: LiveRoom, id: string): boolean {
    return room.known.has(id);
  }

  private seatOwner(room: LiveRoom, seatId: string, except: string): boolean {
    return [...room.clients.values()].some((c) => c.id !== except && c.state?.seatId === seatId);
  }

  private cleanState(s: PeerState): PeerState | null {
    if (!s || typeof s !== 'object') return null;
    const [x, y] = [num(s.x, -200, 4000), num(s.y, -200, 4000)];
    const [direction, animation, appearanceId] = [word(s.direction), word(s.animation), word(s.appearanceId)];
    if (x === null || y === null || !direction || !animation) return null;
    return {
      x, y, direction, animation,
      appearanceId: appearanceId === 'default-female' ? 'default-female' : 'default-male',
      isSitting: s.isSitting === true,
      isOnFloor: s.isOnFloor === true,
      seatId: word(s.seatId),
      emote: word(s.emote),
      emoteAt: num(s.emoteAt, 0, Number.MAX_SAFE_INTEGER),
      actionAt: num(s.actionAt, 0, Number.MAX_SAFE_INTEGER),
      targetId: typeof s.targetId === 'string' ? s.targetId.slice(0, 40) : null,
    };
  }

  private peerMessage(room: LiveRoom, client: Client): ServerMessage | null {
    const p = this.store.rooms.get(room.code)?.players.find((x) => x.publicId === client.id);
    if (!client.state || !p) return null;
    return {
      t: 'peer', id: client.id, name: p.displayName,
      gender: client.state.appearanceId === 'default-female' ? 'female' : 'male',
      badge: p.badge ?? null,
      s: client.state,
    };
  }

  private sendPeer(room: LiveRoom, client: Client): void {
    const msg = this.peerMessage(room, client);
    if (msg) for (const to of this.onlineIds(room, client.id)) this.sendTo(room, to, msg);
  }

  private sendPeers(room: LiveRoom, to: Client): void {
    for (const c of room.clients.values()) {
      const msg = c === to ? null : this.peerMessage(room, c);
      if (msg) this.send(to, msg);
    }
  }

  // --- Sending ----------------------------------------------------------------------

  private pushRoom(room: LiveRoom): void {
    const stored = this.store.rooms.get(room.code);
    if (!stored) return;
    const now = this.now();
    for (const c of room.clients.values()) this.send(c, { t: 'room', room: this.snapshot(room, stored, c), now });
  }

  /**
   * Sends each player their own view, only when that view changed. An update that reached
   * everyone would tell the village that somebody just used a night skill.
   */
  private pushMatch(room: LiveRoom): void {
    const { match } = room;
    if (!match) return;
    const now = this.now();
    for (const c of room.clients.values()) {
      if (!match.has(c.id)) continue;
      const m = match.snapshotFor(c.id, now);
      const key = JSON.stringify({ ...m, view: { ...m.view, seatGhost: { ...m.view.seatGhost, ghosts: [] } } });
      if (key === c.lastView) continue;
      c.lastView = key;
      this.send(c, { t: 'match', m, now });
    }
  }

  private pushGhosts(room: LiveRoom, now: number): void {
    if (!room.match) return;
    for (const c of room.clients.values()) {
      if (room.match.isAlive(c.id) || !room.match.has(c.id)) continue;
      const g = room.match.engine.getSeatGhostView(c.id, now);
      const key = JSON.stringify(g.ghosts);
      if (key === c.lastGhosts) continue;
      c.lastGhosts = key;
      this.send(c, { t: 'ghosts', g, now });
    }
  }

  /** Applies the voice rules of this moment: first to the audio itself, then to the screens. */
  private pushVoice(room: LiveRoom): void {
    const routes = this.voiceRoutes(room);
    this.options.voice?.setRoutes(room.code, routes);
    // Only players whose own rights changed get a message, so nobody learns of the wolves' channel
    for (const c of room.clients.values()) {
      const channel = this.voiceOf(room, c.id);
      const key = JSON.stringify([channel, this.hearers(room, c.id), routes.get(c.id)]);
      if (key === c.lastVoice) continue;
      c.lastVoice = key;
      c.voiceChannel = channel;
      c.voiceEpoch += 1;
      this.sendVoice(room, c, routes);
    }
  }

  private bye(room: LiveRoom, client: Client, reason: ByeReason): void {
    if (room.clients.get(client.id) === client) {
      room.clients.delete(client.id);
      this.options.voice?.leave(room.code, client.id);
    }
    this.send(client, { t: 'bye', reason });
    client.socket.close();
  }

  private broadcast(room: LiveRoom, msg: ServerMessage): void {
    for (const c of room.clients.values()) this.send(c, msg);
  }

  private sendTo(room: LiveRoom, id: string, msg: ServerMessage): void {
    const c = room.clients.get(id);
    if (c) this.send(c, msg);
  }

  private send(client: Client, msg: ServerMessage): void {
    this.write(client.socket, msg);
  }

  private write(socket: HubSocket, msg: ServerMessage): void {
    try {
      socket.send(JSON.stringify(msg));
    } catch {
      // The connection just closed; its close event cleans up
    }
  }
}
