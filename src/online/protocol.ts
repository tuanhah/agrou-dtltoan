import type { PhaseTimings } from '../../shared/phaseTimings.mjs';
import type { RoleDeck } from '../../shared/roleDeck.mjs';
import type { RoomRules } from '../../shared/roomRules.mjs';
import type { CommChannelId } from '../werewolf/ChatVoiceRuntime';
import type { PublicJudgmentEvent } from '../werewolf/JudgmentRuntime';
import type { StageId } from '../werewolf/PhaseSchedule';
import type { SeatGhostView } from '../werewolf/SeatGhostAuthority';
import type { RoleActionType } from '../werewolf/RoleDefinitions';
import type { ClientMatchStateView } from '../werewolf/WerewolfServerEngine';

/** Messages between a room member's browser and the room server. Player ids are public ids. */

export interface RoomMember {
  id: string;
  name: string;
  gender: 'male' | 'female';
  badge?: string | null;
  /** Lobby seat, 0-11. */
  slot: number;
  host: boolean;
  ready: boolean;
  online: boolean;
}

export interface RoomSnapshot {
  code: string;
  name: string;
  hostName: string;
  hostPublicId?: string;
  maxPlayers: number;
  playerCount: number;
  mode: string;
  mapId: string;
  isPrivate: boolean;
  micEnabled: boolean;
  timings: PhaseTimings;
  deck: RoleDeck | null;
  rules: RoomRules;
  matchActive: boolean;
  revision: number;
  isHost: boolean;
  members: RoomMember[];
  /** Why the match cannot start yet; null when the host may press start. */
  startProblem: string | null;
}

export interface MatchSnapshot {
  view: ClientMatchStateView;
  /** Part of the match now being timed; null while voting (the vote has its own deadline). */
  stage: { id: StageId | 'reveal' | 'over'; endsAtMs: number; seconds: number; speakerId?: string } | null;
  /** Living people who want to vote now, while the village talks; null in every other phase. */
  ready: { count: number; needed: number; mine: boolean } | null;
}

/** What a lobby player shows to the others. */
export interface PeerState {
  x: number;
  y: number;
  direction: string;
  animation: string;
  appearanceId: string;
  isSitting: boolean;
  isOnFloor: boolean;
  seatId: string | null;
  emote: string | null;
  emoteAt: number | null;
  actionAt: number | null;
  targetId: string | null;
}

export type MatchCommand =
  | { cmd: 'confirmRole' }
  | { cmd: 'act'; action: RoleActionType; targets: string[] }
  | { cmd: 'skip'; action: RoleActionType }
  | { cmd: 'vote'; target: string }
  | { cmd: 'withdraw' }
  | { cmd: 'readyToVote'; on: boolean }
  | { cmd: 'hunter'; target: string | null }
  | { cmd: 'chief'; target: string | null };

export interface ChatLine {
  messageId: string;
  clientTempId?: string;
  senderId: string;
  senderName: string;
  gender: 'male' | 'female';
  channel: CommChannelId;
  text: string;
  timestamp: number;
  isSystem: boolean;
}

/** Where a player may speak now; null: nowhere. Only the player concerned is told. */
export type VoiceChannel = CommChannelId;

/** What the server lets this player do with voice right now. */
export interface VoiceGrant {
  channel: VoiceChannel | null;
  /** People who hear this player, and people this player hears. */
  sendTo: string[];
  hearFrom: string[];
  /** Proof for voice requests; short-lived and tied to this very grant. */
  token: string;
  /** The voice server is not running. */
  down: boolean;
}

/** Requests about this player's own audio connections. Whom they hear is never up to them. */
export type VoiceRequest =
  | { op: 'join' }
  | { op: 'recv'; caps: unknown }
  | { op: 'send' }
  | { op: 'connect'; dir: 'send' | 'recv'; dtls: unknown }
  | { op: 'produce'; rtp: unknown }
  | { op: 'mute'; on: boolean }
  | { op: 'deaf'; on: boolean };

/** Audio the server starts or stops sending to this player. */
export type VoiceStreamMessage =
  | { t: 'sfuNew'; id: string; consumer: string; producer: string; rtp: unknown }
  | { t: 'sfuGone'; id: string; consumer: string }
  | { t: 'sfuReset' };

export type ClientMessage =
  | { t: 'ready'; ready: boolean }
  | { t: 'start' }
  | { t: 'kick'; id: string }
  | { t: 'transfer'; id: string }
  | { t: 'state'; s: PeerState }
  | { t: 'emote'; emote: string; target: string | null }
  | { t: 'chat'; text: string; tmp: string }
  | { t: 'cmd'; rid: string; match: string; c: MatchCommand }
  | { t: 'ghost'; dx: number; dy: number; dt: number }
  | { t: 'speak'; on: boolean; level: number }
  | { t: 'sfu'; rid: string; token: string; q: VoiceRequest }
  | { t: 'ping' };

export type ServerMessage =
  | { t: 'welcome'; you: string; now: number; iceServers: unknown[]; history: ChatLine[] }
  | { t: 'room'; room: RoomSnapshot; now: number }
  | { t: 'peer'; id: string; name: string; gender: 'male' | 'female'; badge?: string | null; s: PeerState }
  | { t: 'peerLeft'; id: string }
  | { t: 'seatTaken' }
  | { t: 'emote'; id: string; emote: string; target: string | null }
  | { t: 'chat'; m: ChatLine }
  | { t: 'chatFail'; tmp: string; error: string }
  | { t: 'match'; m: MatchSnapshot | null; now: number }
  | { t: 'ghosts'; g: SeatGhostView; now: number }
  | { t: 'judgment'; ev: PublicJudgmentEvent; now: number }
  | { t: 'res'; rid: string; ok: boolean; error?: string }
  | { t: 'speak'; id: string; on: boolean; level: number; channel: CommChannelId }
  | ({ t: 'voice' } & VoiceGrant)
  | { t: 'sfuRes'; rid: string; ok: boolean; data?: unknown; error?: string }
  | VoiceStreamMessage
  | { t: 'error'; error: string }
  | { t: 'bye'; reason: ByeReason }
  | { t: 'pong'; now: number };

/** Final: the client must not reconnect after one of these. */
export type ByeReason = 'kicked' | 'replaced' | 'closed' | 'auth';
