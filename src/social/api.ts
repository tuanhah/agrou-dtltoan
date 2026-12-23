import type { DtlPublicPlayerCard, DtlRoomSummary, ProfileAvatarData } from '@/auth/dtlAuthClient';
import type { AchievementId, ReportReason } from '../../shared/achievements.mjs';
import type { RoleId } from '@/werewolf/RoleDefinitions';
import type { VictoryResult } from '@/werewolf/WerewolfServerEngine';

export type Relation = 'self' | 'none' | 'sent' | 'received' | 'friend' | 'blocked';
export type LiveStatus = 'offline' | 'online' | 'room' | 'playing';

export type PlayerCard = DtlPublicPlayerCard & { title: string | null };
export type FriendCard = PlayerCard & { status: LiveStatus; at: number };
export interface FriendsOverview {
  friends: FriendCard[];
  received: Array<PlayerCard & { at: number }>;
  sent: Array<PlayerCard & { at: number }>;
  blocked: Array<PlayerCard & { at: number }>;
}
export interface PlayerProfile extends PlayerCard {
  relation: Relation;
  /** Only told about friends and oneself. */
  status: LiveStatus | null;
  joinedAt: number;
  matches: number;
  wins: number;
  mvps: number;
  playMs: number;
  favouriteRole: RoleId | null;
  titleId: AchievementId | null;
  achievements: Array<{ id: AchievementId; unlockedAt: number | null; progress: number }>;
}
interface PlayedRole {
  role: RoleId;
  won: boolean;
  isMvp: boolean;
  isAlive: boolean;
  score: number;
  highlights: string[];
}
export interface MatchItem extends PlayedRole {
  id: string;
  mode: string;
  startedAt: number;
  endedAt: number;
  playerCount: number;
  winner: VictoryResult['winner'];
  mvpName: string | null;
}
export interface MatchDetail {
  id: string;
  roomName: string;
  mode: string;
  startedAt: number;
  endedAt: number;
  playerCount: number;
  winner: VictoryResult['winner'];
  reason: string;
  mvpName: string | null;
  nights: number;
  log: string[];
  players: Array<PlayedRole & { name: string; wasChief: boolean; isMe: boolean; publicId: string | null; profileAvatar: ProfileAvatarData | null }>;
}
export interface RoomInvite {
  id: string;
  from: PlayerCard;
  roomName: string;
  code: string;
  playerCount: number;
  maxPlayers: number;
  msLeft: number;
}

export type Answer<T> = ({ ok: true } & T) | { ok: false; error: string };

async function call<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<Answer<T>> {
  try {
    const res = await fetch(`/api/${path}`, {
      method, credentials: 'same-origin',
      ...(method === 'POST' && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body ?? {}) }),
    });
    const data = await res.json();
    if (res.ok && data.ok) return data;
    return { ok: false, error: typeof data.error === 'string' ? data.error : 'Máy chủ không trả lời đúng.' };
  } catch {
    return { ok: false, error: 'Mất kết nối. Hãy thử lại.' };
  }
}

const e = encodeURIComponent;
export type FriendAction = 'add' | 'accept' | 'decline' | 'cancel' | 'remove' | 'block' | 'unblock';

export const social = {
  friends: () => call<FriendsOverview>('GET', 'friends'),
  search: (q: string) => call<{ results: Array<PlayerCard & { relation: Relation }> }>('GET', `friends?q=${e(q)}`),
  friend: (what: FriendAction, publicId: string) => call<{ relation: Relation }>('POST', `friends/${what}`, { publicId }),
  profile: (publicId: string) => call<{ profile: PlayerProfile }>('GET', `players/${e(publicId)}`),
  setTitle: (id: AchievementId | null) => call<{ title: string | null }>('POST', 'profile/title', { id }),
  matches: (before: string) => call<{ items: MatchItem[]; next: string | null }>('GET', `matches?before=${e(before)}`),
  match: (id: string) => call<{ match: MatchDetail }>('GET', `matches/${e(id)}`),
  report: (publicId: string, reason: ReportReason, note: string) => call<object>('POST', 'reports', { publicId, reason, note }),
  invite: (code: string, publicId: string) => call<object>('POST', `rooms/${e(code)}/invite`, { publicId }),
  answerInvite: (id: string, accept: boolean) => call<{ room?: DtlRoomSummary }>('POST', `invites/${e(id)}/${accept ? 'accept' : 'decline'}`),
  achievementsSeen: () => call<object>('POST', 'achievements/seen'),
};

export type SocialMessage =
  | { t: 'hello'; requests: number; invites: RoomInvite[]; achievements: AchievementId[] }
  | { t: 'request' | 'accepted' | 'declined'; from: PlayerCard }
  | { t: 'friends' }
  | { t: 'invite'; invite: RoomInvite }
  | { t: 'inviteGone'; id: string }
  | { t: 'achievements'; ids: AchievementId[] }
  | { t: 'presence'; id: string; status: LiveStatus };

/** The quiet line that brings requests, invites and achievements while the player is signed in. */
export class SocialLink {
  private socket: WebSocket | null = null;
  private retry = 0;
  private attempt = 0;
  private wanted = false;

  constructor(private readonly onMessage: (m: SocialMessage) => void) {}

  public start(): void {
    if (this.wanted) return;
    this.wanted = true;
    this.open();
  }

  public stop(): void {
    this.wanted = false;
    window.clearTimeout(this.retry);
    this.attempt = 0;
    const { socket } = this;
    this.socket = null;
    socket?.close();
  }

  private open(): void {
    const socket = new WebSocket(`${window.location.protocol === 'https:' ? 'wss' : 'ws'}://${window.location.host}/ws/me`);
    this.socket = socket;
    socket.onmessage = (ev) => {
      if (this.socket !== socket) return;
      this.attempt = 0;
      this.onMessage(JSON.parse(String(ev.data)) as SocialMessage);
    };
    socket.onclose = () => {
      if (this.socket !== socket || !this.wanted) return;
      // Slower and slower, with some chance, so a restarted server is not met by everybody at once
      this.attempt += 1;
      this.retry = window.setTimeout(() => this.open(), Math.min(60_000, 1000 * 2 ** this.attempt) * (0.7 + Math.random() * 0.6));
    };
  }
}
