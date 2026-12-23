import crypto from 'node:crypto';
import { ACHIEVEMENTS, REPORT_REASONS, achievementById } from '../shared/achievements.mjs';
import { sanitizePublicPlayerCard } from './dtlAuthCore.mjs';
import { GameDb } from './gameDb.mjs';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
export const INVITE_MS = 2 * MINUTE;
const MAX_FRIENDS = 200;
const MAX_REQUESTS = 50;
const MAX_SOCKETS = 5;
export const PAGE = 10;

const fail = (status, error) => ({ status, error });
const OK = { status: 200 };
const NO_PLAYER = () => fail(404, 'Không tìm thấy người chơi này.');

/** Added up over all finished online matches of one player. The only source of career numbers. */
const COUNTERS_SQL = `
  SELECT COUNT(*) AS matches, COALESCE(SUM(won), 0) AS wins, COALESCE(SUM(mvp), 0) AS mvps,
    COALESCE(SUM(play_ms), 0) AS playMs, COALESCE(SUM(wolf_finds), 0) AS wolf_finds,
    COALESCE(SUM(witch_saves), 0) AS witch_saves, COALESCE(SUM(guard_blocks), 0) AS guard_blocks,
    COALESCE(SUM(correct_votes), 0) AS correct_votes, COALESCE(SUM(won AND chief), 0) AS chief_wins,
    COALESCE(SUM(won AND role IN ('werewolf', 'white_wolf')), 0) AS wolf_wins
  FROM match_players WHERE user_id = ?`;

/**
 * Friends, room invites, match history, achievements and reports. Everything is decided here from
 * the session's own account and from results the match server produced; the browser only asks.
 */
export class Social {
  constructor(store, { file = null, now = Date.now } = {}) {
    this.store = store;
    this.file = file;
    this.now = now;
    this.opened = null;
    /** userId -> open notification connections */
    this.sockets = new Map();
    /** Live only as long as the rooms they lead to, which are in memory too. */
    this.invites = new Map();
    this.hits = new Map();
  }

  /** Opened on first use. A damaged file must not stop the game: then this run remembers nothing. */
  get db() {
    if (!this.opened) {
      try {
        this.opened = new GameDb(this.file);
      } catch (err) {
        console.error(`[DTL] Cannot open ${this.file}; friends and history are NOT saved until this is repaired:`, err);
        this.opened = new GameDb(null);
      }
    }
    return this.opened;
  }

  close() {
    this.opened?.close();
    this.opened = null;
  }

  // --- Limits -----------------------------------------------------------------------

  /** At most `max` calls per `windowMs` for this key. */
  allow(key, max, windowMs) {
    const now = this.now();
    if (this.hits.size > 5000) {
      for (const [k, h] of this.hits) if (h.until <= now) this.hits.delete(k);
    }
    const recent = (this.hits.get(key)?.at ?? []).filter((t) => now - t < windowMs);
    const ok = recent.length < max;
    if (ok) recent.push(now);
    this.hits.set(key, { at: recent, until: now + windowMs });
    return ok;
  }

  // --- Live connections ---------------------------------------------------------------

  connect(user, send) {
    const mine = this.sockets.get(user.userId) ?? new Set();
    if (mine.size >= MAX_SOCKETS) return null;
    const first = mine.size === 0;
    mine.add(send);
    this.sockets.set(user.userId, mine);
    const now = this.now();
    send({
      t: 'hello',
      requests: Number(this.db.get('SELECT COUNT(*) AS n FROM friend_requests WHERE to_id = ?', user.userId).n),
      invites: [...this.invites.values()].filter((i) => i.toId === user.userId && i.expiresAt > now).map((i) => this.inviteView(i)),
      achievements: this.db.all('SELECT achievement_id AS id FROM achievements WHERE user_id = ? AND seen = 0', user.userId).map((r) => r.id),
    });
    if (first) this.tellPresence(user.userId);
    return () => {
      mine.delete(send);
      if (mine.size) return;
      this.sockets.delete(user.userId);
      this.tellPresence(user.userId);
    };
  }

  push(userId, message) {
    for (const send of this.sockets.get(userId) ?? []) send(message);
  }

  tellPresence(userId) {
    const user = this.store.usersById.get(userId);
    if (!user) return;
    const message = { t: 'presence', id: user.publicId, status: this.statusOf(user) };
    for (const { friend_id: id } of this.db.all('SELECT friend_id FROM friends WHERE user_id = ?', userId)) {
      if (this.sockets.has(id)) this.push(id, message);
    }
  }

  roomOf(userId) {
    for (const room of this.store.rooms.values()) if (room.players.some((p) => p.userId === userId)) return room;
    return null;
  }

  statusOf(user) {
    if (!this.sockets.has(user.userId)) return 'offline';
    const room = this.roomOf(user.userId);
    if (!room) return 'online';
    return room.matchPlayerIds?.includes(user.publicId) ? 'playing' : 'room';
  }

  // --- Friends ------------------------------------------------------------------------

  userByPublicId(publicId) {
    const user = typeof publicId === 'string' && this.store.usersByPublicId.get(publicId.trim().toUpperCase());
    return user && !user.deleted ? user : null;
  }

  isBlocked(byId, userId) {
    return Boolean(this.db.get('SELECT 1 AS x FROM blocks WHERE user_id = ? AND blocked_id = ?', byId, userId));
  }

  areFriends(a, b) {
    return Boolean(this.db.get('SELECT 1 AS x FROM friends WHERE user_id = ? AND friend_id = ?', a, b));
  }

  /** What `userId` may know about the other person. Being blocked by them is not said. */
  relation(userId, otherId) {
    if (userId === otherId) return 'self';
    if (this.isBlocked(userId, otherId)) return 'blocked';
    if (this.areFriends(userId, otherId)) return 'friend';
    if (this.db.get('SELECT 1 AS x FROM friend_requests WHERE from_id = ? AND to_id = ?', userId, otherId)) return 'sent';
    if (this.db.get('SELECT 1 AS x FROM friend_requests WHERE from_id = ? AND to_id = ?', otherId, userId)) return 'received';
    return 'none';
  }

  card(user) {
    return { ...sanitizePublicPlayerCard(user), title: this.titleOf(user.userId) };
  }

  cards(rows, extra = () => ({})) {
    return rows.flatMap((row) => {
      const user = this.store.usersById.get(row.id);
      return user && !user.deleted ? [{ ...this.card(user), at: Number(row.at), ...extra(user) }] : [];
    });
  }

  overview(userId) {
    const rank = { online: 0, room: 1, playing: 2, offline: 3 };
    const { db } = this;
    return {
      status: 200,
      friends: this.cards(db.all('SELECT friend_id AS id, since AS at FROM friends WHERE user_id = ?', userId), (u) => ({ status: this.statusOf(u) }))
        .sort((a, b) => rank[a.status] - rank[b.status] || a.displayName.localeCompare(b.displayName, 'vi')),
      received: this.cards(db.all('SELECT from_id AS id, at FROM friend_requests WHERE to_id = ? ORDER BY at DESC LIMIT 100', userId)),
      sent: this.cards(db.all('SELECT to_id AS id, at FROM friend_requests WHERE from_id = ? ORDER BY at DESC', userId)),
      blocked: this.cards(db.all('SELECT blocked_id AS id, at FROM blocks WHERE user_id = ? ORDER BY at DESC', userId)),
    };
  }

  search(userId, query) {
    if (!this.allow(`search:${userId}`, 40, MINUTE)) return fail(429, 'Bạn tìm quá nhanh, hãy đợi một chút.');
    const q = String(query ?? '').slice(0, 40);
    const results = this.store.searchPublicPlayers(q).flatMap((card) => {
      const user = this.userByPublicId(card.publicId);
      if (!user || this.isBlocked(user.userId, userId)) return [];
      // Looking up one's exact ID still returns the public card, with no friend action.
      if (user.userId === userId && q.trim().toUpperCase() !== user.publicId) return [];
      return [{ ...this.card(user), relation: this.relation(userId, user.userId) }];
    });
    return { status: 200, results };
  }

  addFriend(user, publicId) {
    const other = this.userByPublicId(publicId);
    if (!other) return NO_PLAYER();
    const [me, them] = [user.userId, other.userId];
    const { db } = this;
    switch (this.relation(me, them)) {
      case 'self': return fail(400, 'Bạn không thể kết bạn với chính mình.');
      case 'friend': return fail(409, 'Hai bạn đã là bạn bè.');
      case 'blocked': return fail(409, 'Bạn đang chặn người này. Hãy bỏ chặn trước.');
      case 'sent': return { status: 200, relation: 'sent' };
      case 'received': return this.answerRequest(user, publicId, true);
      default:
    }
    if (!this.allow(`request:${me}`, 10, 10 * MINUTE)) return fail(429, 'Bạn gửi quá nhiều lời mời. Hãy thử lại sau ít phút.');
    if (Number(db.get('SELECT COUNT(*) AS n FROM friend_requests WHERE from_id = ?', me).n) >= MAX_REQUESTS) {
      return fail(409, `Bạn đang có ${MAX_REQUESTS} lời mời chưa được trả lời.`);
    }
    // Somebody who blocked this player gets nothing, and the sender is not told
    if (this.isBlocked(them, me)) return { status: 200, relation: 'sent' };
    db.run('INSERT OR IGNORE INTO friend_requests (from_id, to_id, at) VALUES (?, ?, ?)', me, them, this.now());
    this.push(them, { t: 'request', from: this.card(user) });
    return { status: 200, relation: 'sent' };
  }

  answerRequest(user, publicId, accept) {
    const other = this.userByPublicId(publicId);
    if (!other) return NO_PLAYER();
    const [me, them] = [user.userId, other.userId];
    const { db } = this;
    const count = (id) => Number(db.get('SELECT COUNT(*) AS n FROM friends WHERE user_id = ?', id).n);
    if (accept && (count(me) >= MAX_FRIENDS || count(them) >= MAX_FRIENDS)) return fail(409, `Danh sách bạn bè đã đủ ${MAX_FRIENDS} người.`);
    const done = db.transaction(() => {
      if (!db.run('DELETE FROM friend_requests WHERE from_id = ? AND to_id = ?', them, me)) return false;
      if (accept) {
        db.run('DELETE FROM friend_requests WHERE from_id = ? AND to_id = ?', me, them);
        for (const [a, b] of [[me, them], [them, me]]) {
          db.run('INSERT OR IGNORE INTO friends (user_id, friend_id, since) VALUES (?, ?, ?)', a, b, this.now());
        }
      }
      return true;
    });
    if (!done) return fail(404, 'Lời mời này không còn nữa.');
    if (accept) this.push(them, { t: 'accepted', from: this.card(user) });
    return { status: 200, relation: accept ? 'friend' : 'none' };
  }

  /** Takes back an own request, ends a friendship, blocks or unblocks. */
  change(user, publicId, what) {
    const other = this.userByPublicId(publicId);
    if (!other || other.userId === user.userId) return NO_PLAYER();
    const [me, them] = [user.userId, other.userId];
    const { db } = this;
    db.transaction(() => {
      if (what === 'cancel') db.run('DELETE FROM friend_requests WHERE from_id = ? AND to_id = ?', me, them);
      if (what === 'unblock') db.run('DELETE FROM blocks WHERE user_id = ? AND blocked_id = ?', me, them);
      if (what === 'remove' || what === 'block') {
        db.run('DELETE FROM friends WHERE (user_id = ? AND friend_id = ?) OR (user_id = ? AND friend_id = ?)', me, them, them, me);
      }
      if (what === 'block') {
        db.run('DELETE FROM friend_requests WHERE (from_id = ? AND to_id = ?) OR (from_id = ? AND to_id = ?)', me, them, them, me);
        db.run('INSERT OR IGNORE INTO blocks (user_id, blocked_id, at) VALUES (?, ?, ?)', me, them, this.now());
      }
    });
    if (what === 'block') for (const i of [...this.invites.values()]) if (i.fromId === them && i.toId === me) this.invites.delete(i.id);
    this.push(them, { t: 'friends' });
    return { status: 200, relation: this.relation(me, them) };
  }

  // --- Room invites -------------------------------------------------------------------

  inviteView(i) {
    const room = this.store.rooms.get(i.code);
    return {
      id: i.id, from: this.card(this.store.usersById.get(i.fromId)), roomName: room?.name ?? '', code: i.code,
      playerCount: room?.players.length ?? 0, maxPlayers: room?.maxPlayers ?? 0, msLeft: Math.max(0, i.expiresAt - this.now()),
    };
  }

  /** Why nobody can be brought into this room now; null when it is open. */
  roomProblem(room) {
    if (!room) return fail(404, 'Phòng không còn nữa.');
    if (room.matchPlayerIds) return fail(409, 'Phòng đang chơi dở một ván.');
    if (room.players.length >= room.maxPlayers) return fail(409, 'Phòng đã đầy.');
    return null;
  }

  invite(user, code, publicId) {
    const other = this.userByPublicId(publicId);
    if (!other) return NO_PLAYER();
    const found = this.store.findRoomFor(user.userId, code);
    if (found.error) return found;
    const { room } = found;
    if (room.isPrivate && room.hostUserId !== user.userId) return fail(403, 'Phòng riêng tư: chỉ chủ phòng được mời.');
    const problem = this.roomProblem(room);
    if (problem) return problem;
    if (!this.areFriends(user.userId, other.userId)) return fail(403, 'Chỉ mời được người trong danh sách bạn bè.');
    if (room.players.some((p) => p.userId === other.userId)) return fail(409, 'Người này đã ở trong phòng.');
    const status = this.statusOf(other);
    if (status === 'offline') return fail(409, 'Người này đang ngoại tuyến.');
    if (status === 'playing') return fail(409, 'Người này đang chơi dở một ván.');
    const now = this.now();
    for (const i of this.invites.values()) {
      if (i.expiresAt <= now) this.invites.delete(i.id);
      else if (i.toId === other.userId && i.code === room.code) return fail(409, 'Người này đã được mời, hãy đợi trả lời.');
    }
    if (!this.allow(`invite:${user.userId}`, 12, MINUTE) || !this.allow(`invite:${user.userId}:${other.userId}`, 3, 5 * MINUTE)) {
      return fail(429, 'Bạn mời quá nhiều lần. Hãy đợi một chút.');
    }
    const invite = { id: crypto.randomBytes(9).toString('base64url'), fromId: user.userId, toId: other.userId, code: room.code, expiresAt: now + INVITE_MS };
    this.invites.set(invite.id, invite);
    this.push(other.userId, { t: 'invite', invite: this.inviteView(invite) });
    return OK;
  }

  answerInvite(user, id, accept) {
    const invite = this.invites.get(id);
    if (!invite || invite.toId !== user.userId) return fail(404, 'Lời mời không còn nữa.');
    if (!accept || invite.expiresAt <= this.now()) {
      this.invites.delete(id);
      this.push(user.userId, { t: 'inviteGone', id });
      if (accept) return fail(410, 'Lời mời đã hết hạn.');
      this.push(invite.fromId, { t: 'declined', from: this.card(user) });
      return OK;
    }
    const room = this.store.rooms.get(invite.code);
    const problem = this.roomProblem(room)
      ?? (room.players.some((p) => p.userId === invite.fromId) ? null : fail(409, 'Người mời đã rời phòng.'))
      ?? (room.isPrivate && room.hostUserId !== invite.fromId ? fail(409, 'Người mời không còn là chủ phòng riêng tư này.') : null);
    if (problem) {
      // A match ends and a seat frees up; everything else stays wrong
      if (problem.status === 404) this.invites.delete(id);
      return problem;
    }
    const old = this.roomOf(user.userId);
    if (old && old !== room) {
      if (old.matchPlayerIds?.includes(user.publicId)) return fail(409, 'Bạn đang chơi dở một ván.');
      this.store.leaveRoom(user.userId, old.code);
    }
    const joined = this.store.joinRoom(user.userId, room.code, '', { invited: true });
    if (joined.error) return joined;
    this.invites.delete(id);
    this.push(user.userId, { t: 'inviteGone', id });
    return joined;
  }

  // --- Match history --------------------------------------------------------------------

  /** Called once by the match server when a match is over. The same match never counts twice. */
  recordMatch(m) {
    const { db } = this;
    const players = m.players.flatMap((p) => {
      const user = this.store.usersByPublicId.get(p.playerId);
      return user ? [{ ...p, user }] : [];
    });
    if (!players.length) return false;
    const playMs = Math.max(0, m.endedAt - m.startedAt);
    const unlocked = new Map();
    const isNew = db.transaction(() => {
      const added = db.run(
        `INSERT OR IGNORE INTO matches (match_id, room_name, mode, started_at, ended_at, player_count, winner, reason, mvp_name, nights, log)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        m.matchId, m.roomName, m.mode, m.startedAt, m.endedAt, m.players.length, m.winner, m.reasonVi,
        m.players.find((p) => p.isMvp)?.displayName ?? null, m.nights, JSON.stringify(m.log)
      );
      if (!added) return false;
      players.forEach((p, place) => {
        db.run(
          `INSERT INTO match_players (match_id, user_id, place, name, role, won, mvp, alive, chief, score, highlights, ended_at, play_ms,
             wolf_finds, witch_saves, guard_blocks, correct_votes)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          m.matchId, p.user.userId, place, p.displayName, p.roleId, Number(p.won), Number(p.isMvp), Number(p.isAlive), Number(p.wasChief), p.score,
          JSON.stringify(p.highlights), m.endedAt, playMs, p.wolfFinds, p.witchSaves, p.guardBlocks, p.correctVotes
        );
      });
      for (const { user } of players) {
        const counters = db.get(COUNTERS_SQL, user.userId);
        const fresh = ACHIEVEMENTS.filter((a) => Number(counters[a.counter]) >= a.goal && db.run(
          'INSERT OR IGNORE INTO achievements (user_id, achievement_id, at) VALUES (?, ?, ?)', user.userId, a.id, m.endedAt
        )).map((a) => a.id);
        if (fresh.length) unlocked.set(user.userId, fresh);
      }
      return true;
    });
    for (const [userId, ids] of unlocked) this.push(userId, { t: 'achievements', ids });
    return isNew;
  }

  /** Newest first. `before` is the `next` of the previous page. */
  matches(userId, before) {
    const [, at, id] = /^(\d{1,16})\.([\w-]{1,96})$/.exec(String(before ?? '')) ?? [];
    const rows = this.db.all(
      `SELECT m.match_id AS id, m.mode, m.started_at AS startedAt, m.ended_at AS endedAt, m.player_count AS playerCount, m.winner,
         m.mvp_name AS mvpName, p.role, p.won, p.mvp, p.alive, p.score, p.highlights
       FROM match_players p JOIN matches m ON m.match_id = p.match_id
       WHERE p.user_id = ? AND (p.ended_at, p.match_id) < (?, ?)
       ORDER BY p.ended_at DESC, p.match_id DESC LIMIT ?`,
      userId, at ? Number(at) : Number.MAX_SAFE_INTEGER, id ?? '', PAGE + 1
    );
    const items = rows.slice(0, PAGE).map(this.playerRow);
    const last = items[items.length - 1];
    return { status: 200, items, next: rows.length > PAGE ? `${last.endedAt}.${last.id}` : null };
  }

  playerRow({ won, mvp, alive, highlights, ...row }) {
    return { ...row, won: won === 1, isMvp: mvp === 1, isAlive: alive === 1, highlights: JSON.parse(highlights) };
  }

  /** Only people who played it may open a match. */
  match(userId, matchId) {
    const { db } = this;
    const none = fail(404, 'Không tìm thấy ván đấu này.');
    const id = String(matchId);
    if (!db.get('SELECT 1 AS x FROM match_players WHERE match_id = ? AND user_id = ?', id, userId)) return none;
    const m = db.get(
      `SELECT match_id AS id, room_name AS roomName, mode, started_at AS startedAt, ended_at AS endedAt, player_count AS playerCount,
         winner, reason, mvp_name AS mvpName, nights, log FROM matches WHERE match_id = ?`, id
    );
    const players = db.all(
      'SELECT user_id AS userId, name, role, won, mvp, alive, chief, score, highlights FROM match_players WHERE match_id = ? ORDER BY place', id
    ).map(({ userId: who, chief, ...row }) => {
      const user = this.store.usersById.get(who);
      return { ...this.playerRow(row), wasChief: chief === 1, isMe: who === userId, publicId: user?.publicId ?? null, profileAvatar: user ? sanitizePublicPlayerCard(user).profileAvatar : null };
    });
    return { status: 200, match: { ...m, log: JSON.parse(m.log), players } };
  }

  // --- Profile, achievements and titles ---------------------------------------------------

  titleOf(userId) {
    const row = this.db.get('SELECT achievement_id AS id FROM titles WHERE user_id = ?', userId);
    return achievementById(row?.id)?.name ?? null;
  }

  profile(viewerId, publicId) {
    const user = publicId === 'me' ? this.store.usersById.get(viewerId) : this.userByPublicId(publicId);
    if (!user) return NO_PLAYER();
    const { db } = this;
    const id = user.userId;
    const own = id === viewerId;
    const c = db.get(COUNTERS_SQL, id);
    const best = db.get('SELECT role FROM match_players WHERE user_id = ? GROUP BY role ORDER BY COUNT(*) DESC, MAX(ended_at) DESC LIMIT 1', id);
    const got = new Map(db.all('SELECT achievement_id AS id, at FROM achievements WHERE user_id = ?', id).map((r) => [r.id, Number(r.at)]));
    return {
      status: 200,
      profile: {
        ...this.card(user), relation: this.relation(viewerId, id), status: own || this.areFriends(viewerId, id) ? this.statusOf(user) : null,
        joinedAt: user.createdAt, matches: Number(c.matches), wins: Number(c.wins), mvps: Number(c.mvps), playMs: Number(c.playMs), favouriteRole: best?.role ?? null,
        titleId: db.get('SELECT achievement_id AS id FROM titles WHERE user_id = ?', id)?.id ?? null,
        achievements: ACHIEVEMENTS.map((a) => ({ id: a.id, unlockedAt: got.get(a.id) ?? null, progress: Math.min(a.goal, Number(c[a.counter])) })),
      },
    };
  }

  setTitle(userId, id) {
    const { db } = this;
    if (id === null) db.run('DELETE FROM titles WHERE user_id = ?', userId);
    else {
      if (typeof id !== 'string' || !db.get('SELECT 1 AS x FROM achievements WHERE user_id = ? AND achievement_id = ?', userId, id)) {
        return fail(403, 'Bạn chưa mở khóa danh hiệu này.');
      }
      db.run('INSERT INTO titles (user_id, achievement_id) VALUES (?, ?) ON CONFLICT (user_id) DO UPDATE SET achievement_id = excluded.achievement_id', userId, id);
    }
    return { status: 200, title: this.titleOf(userId) };
  }

  achievementsSeen(userId) {
    this.db.run('UPDATE achievements SET seen = 1 WHERE user_id = ? AND seen = 0', userId);
    return OK;
  }

  // --- Reports ----------------------------------------------------------------------------

  report(user, { publicId, reason, note } = {}) {
    const other = this.userByPublicId(publicId);
    if (!other || other.userId === user.userId) return NO_PLAYER();
    if (typeof reason !== 'string' || !Object.hasOwn(REPORT_REASONS, reason)) return fail(400, 'Hãy chọn lý do báo cáo.');
    const words = String(note ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 300);
    const { db } = this;
    const now = this.now();
    if (db.get('SELECT 1 AS x FROM reports WHERE reporter_id = ? AND target_id = ? AND at > ?', user.userId, other.userId, now - 60 * MINUTE)) {
      return fail(429, 'Bạn đã báo cáo người này. Quản trị viên sẽ xem.');
    }
    if (Number(db.get('SELECT COUNT(*) AS n FROM reports WHERE reporter_id = ? AND at > ?', user.userId, now - DAY).n) >= 10) {
      return fail(429, 'Bạn đã gửi đủ số báo cáo cho hôm nay.');
    }
    const room = this.roomOf(user.userId);
    const together = room?.players.some((p) => p.userId === other.userId) ? room.code : null;
    db.run('INSERT INTO reports (reporter_id, target_id, reason, note, room, at) VALUES (?, ?, ?, ?, ?, ?)', user.userId, other.userId, reason, words, together, now);
    return OK;
  }

  /** For /admin: open ones first. */
  reports(page) {
    const size = 30;
    const total = Number(this.db.get('SELECT COUNT(*) AS n FROM reports').n);
    const pages = Math.max(1, Math.ceil(total / size));
    const at = Math.min(pages, Math.max(1, Math.trunc(Number(page)) || 1));
    const who = (id) => {
      const u = this.store.usersById.get(id);
      return { publicId: u?.publicId ?? '—', displayName: u?.displayName ?? 'Tài khoản đã xóa' };
    };
    const items = this.db.all('SELECT * FROM reports ORDER BY done_at IS NOT NULL, at DESC LIMIT ? OFFSET ?', size, (at - 1) * size).map((r) => ({
      id: Number(r.id), reporter: who(r.reporter_id), target: who(r.target_id), reason: REPORT_REASONS[r.reason] ?? r.reason,
      note: r.note, room: r.room, at: Number(r.at), doneAt: r.done_at === null ? null : Number(r.done_at),
    }));
    return { items, total, page: at, pages };
  }

  finishReport(id, adminId, now) {
    return this.db.run('UPDATE reports SET done_at = ?, done_by = ? WHERE id = ? AND done_at IS NULL', now, adminId, Number(id)) > 0;
  }

  // --- HTTP ---------------------------------------------------------------------------------

  /** Requests of a signed-in player. Null: not one of ours. `body` is read only when needed. */
  async route(user, method, pathname, query, body) {
    const id = user.userId;
    const parts = pathname.slice('/api/'.length).split('/').map((p) => {
      try {
        return decodeURIComponent(p);
      } catch {
        return '';
      }
    });
    const [area, a, b] = parts;
    const is = (m, shape) => method === m && `${area}/${parts.length}` === shape;
    const input = async () => {
      const v = await body();
      return v && typeof v === 'object' ? v : {};
    };

    if (is('GET', 'friends/1') && !query.has('q')) return this.overview(id);
    if (is('GET', 'friends/1')) return this.search(id, query.get('q'));
    if (is('POST', 'friends/2')) {
      const { publicId } = await input();
      if (!this.allow(`friends:${id}`, 60, MINUTE)) return fail(429, 'Bạn thao tác quá nhanh.');
      if (a === 'add') return this.addFriend(user, publicId);
      if (a === 'accept' || a === 'decline') return this.answerRequest(user, publicId, a === 'accept');
      if (['cancel', 'remove', 'block', 'unblock'].includes(a)) return this.change(user, publicId, a);
    }
    if (is('GET', 'players/2')) return this.profile(id, a);
    if (is('GET', 'matches/1')) return this.matches(id, query.get('before'));
    if (is('GET', 'matches/2')) return this.match(id, a);
    if (is('POST', 'reports/1')) return this.report(user, await input());
    if (is('POST', 'profile/2') && a === 'title') return this.setTitle(id, (await input()).id ?? null);
    if (is('POST', 'achievements/2') && a === 'seen') return this.achievementsSeen(id);
    if (is('POST', 'rooms/3') && b === 'invite') return this.invite(user, a, (await input()).publicId);
    if (is('POST', 'invites/3') && (b === 'accept' || b === 'decline')) return this.answerInvite(user, a, b === 'accept');
    return null;
  }
}
