import crypto from 'node:crypto';
import {
  DTL_SHOP_CATALOG, hashPassword, isBanned, normalizeDisplayName, parseCookies, readJsonBody, sanitizeUserProfile, sendJson, verifyPassword,
} from './dtlAuthCore.mjs';

export const ADMIN_COOKIE_NAME = 'dtl_admin';
const IDLE_MS = 2 * 3600_000;
const MAX_MS = 12 * 3600_000;
const PAGE = 25;
const MAX_LOG = 5000;
const MAX_ANNOUNCEMENTS = 200;
const MAX_COINS = 10_000_000;
const LEVELS = ['info', 'event', 'maintenance'];
/** Vietnam has no summer time, so days can be counted with a fixed offset. */
const VN_OFFSET_MS = 7 * 3600_000;
const RECOVERY_TTL = 15 * 60_000;
const digest = (code) => crypto.createHash('sha256').update(code).digest('hex');
const DAY_MS = 86_400_000;

const newId = (prefix) => `${prefix}_${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
const fail = (status, error) => ({ status, error });
const length = (s) => Array.from(s).length;
const text = (v) => String(v ?? '').trim().normalize('NFC');

function reasonOf(body) {
  const reason = text(body.reason);
  return length(reason) >= 3 && length(reason) <= 200 ? reason : null;
}

function pageOf(items, rawPage) {
  const pages = Math.max(1, Math.ceil(items.length / PAGE));
  const page = Math.min(pages, Math.max(1, Number.parseInt(rawPage, 10) || 1));
  return { items: items.slice((page - 1) * PAGE, page * PAGE), page, pages, total: items.length };
}

/** What players may see now: switched on and within its dates, pinned first. */
export function liveAnnouncements(store, now = Date.now()) {
  return store.announcements
    .filter((a) => a.active && (!a.startsAt || a.startsAt <= now) && (!a.endsAt || a.endsAt > now))
    .sort((a, b) => Number(b.pinned) - Number(a.pinned) || (b.startsAt ?? b.createdAt) - (a.startsAt ?? a.createdAt))
    .slice(0, 30)
    .map((a) => ({ id: a.id, title: a.title, body: a.body, level: a.level, pinned: a.pinned, date: a.startsAt ?? a.createdAt, updatedAt: a.updatedAt }));
}

/**
 * Everything behind /admin. Rights come from `DTL_ADMIN_IDS` (player IDs) on the server, never from
 * the account data, and need their own short sign-in: a stolen game session opens nothing here.
 */
export class AdminApi {
  constructor(store) {
    this.store = store;
    this.sessions = new Map(); // token -> { userId, startedAt, seenAt }
    this.doneRequests = new Set(store.ledger.filter((t) => t.type === 'admin_adjust' && t.requestId).map((t) => t.requestId));
  }

  isAdmin(user) {
    return Boolean(user) && this.store.adminIds.has(user.publicId);
  }

  login({ email, password }, ip, now = Date.now()) {
    if (!this.store.adminIds.size) return fail(503, 'Chưa có quản trị viên. Hãy đặt DTL_ADMIN_IDS trên máy chủ rồi khởi động lại.');
    if (!this.store.checkRateLimit(`admin:${ip}`, now)) return fail(429, 'Bạn thử đăng nhập quá nhiều lần, vui lòng đợi ít phút.');
    const user = this.store.usersByEmail.get(text(email).toLowerCase());
    // One answer for every failure: it must not tell which accounts are administrators
    if (!user || user.deleted || !verifyPassword(String(password ?? ''), user.passwordHash) || !this.isAdmin(user) || isBanned(user, now)) {
      return fail(401, 'Email hoặc mật khẩu không đúng, hoặc tài khoản không có quyền quản trị.');
    }
    const token = crypto.randomBytes(32).toString('hex');
    this.sessions.set(token, { userId: user.userId, startedAt: now, seenAt: now });
    this.log(user, 'login', user, '', now);
    this.store.saveToDisk();
    return { status: 200, token, admin: this.adminView(user) };
  }

  adminOf(token, now = Date.now()) {
    const session = this.sessions.get(token);
    if (!session) return null;
    const user = this.store.usersById.get(session.userId);
    if (user?.deleted || now - session.seenAt > IDLE_MS || now - session.startedAt > MAX_MS || !this.isAdmin(user) || isBanned(user, now)) {
      this.sessions.delete(token);
      return null;
    }
    session.seenAt = now;
    return user;
  }

  adminView(user) {
    return { publicId: user.publicId, displayName: user.displayName };
  }

  log(admin, action, target, detail, now = Date.now()) {
    this.store.adminLog.push({
      id: newId('LOG'), at: now, action,
      ...(action === 'recovered'
        ? { actorId: admin.publicId, actorName: admin.displayName }
        : { adminId: admin.publicId, adminName: admin.displayName }),
      target: typeof target === 'string' ? target : `${target.displayName} (${target.publicId})`, detail,
    });
    if (this.store.adminLog.length > MAX_LOG) this.store.adminLog.splice(0, this.store.adminLog.length - MAX_LOG);
  }

  stats(now = Date.now()) {
    const { store } = this;
    const today = Math.floor((now + VN_OFFSET_MS) / DAY_MS) * DAY_MS - VN_OFFSET_MS;
    const local = new Date(now + VN_OFFSET_MS);
    const month = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), 1) - VN_OFFSET_MS;
    const users = [...store.usersById.values()].filter((u) => !u.deleted);
    const paid = store.ledger.filter((t) => t.type === 'topup');
    const sum = (from) => paid.filter((t) => t.createdAt >= from).reduce((n, t) => n + t.amountVnd, 0);
    const orders = this.orderList(now);
    return {
      players: users.length,
      newToday: users.filter((u) => u.createdAt >= today).length,
      banned: users.filter((u) => isBanned(u, now)).length,
      online: store.liveConnections?.() ?? 0,
      rooms: store.rooms.size,
      matches: [...store.rooms.values()].filter((r) => r.matchActive).length,
      revenueToday: sum(today),
      revenueMonth: sum(month),
      revenueTotal: sum(0),
      waitingOrders: orders.filter((o) => o.status === 'pending' || o.status === 'manual_review').length,
      coins: users.reduce((n, u) => n + (u.coins || 0), 0),
      announcements: liveAnnouncements(store, now).length,
      paymentConfigured: store.isPaymentProviderConfigured(),
    };
  }

  playerRow(u, now) {
    return {
      publicId: u.publicId, displayName: u.displayName, email: u.email, coins: u.coins, createdAt: u.createdAt,
      profileAvatar: sanitizeUserProfile(u).profileAvatar, isAdmin: this.isAdmin(u),
      deleted: u.deleted ?? null,
      recoveryUntil: u.recovery?.expiresAt > now ? u.recovery.expiresAt : null,
      ban: isBanned(u, now) ? { reason: u.ban.reason, at: u.ban.at, until: u.ban.until } : null,
      room: [...this.store.rooms.values()].find((r) => r.players.some((p) => p.userId === u.userId))?.code ?? null,
    };
  }

  players(query, now = Date.now()) {
    const q = text(query.get('q')).toLowerCase();
    const filter = query.get('filter');
    const sort = query.get('sort');
    const found = [...this.store.usersById.values()].filter((u) =>
      (filter === 'deleted' ? Boolean(u.deleted) : !u.deleted) &&
      (!q || u.displayName.toLowerCase().includes(q) || u.publicId.toLowerCase().includes(q) || u.email.includes(q)) &&
      (filter !== 'banned' || isBanned(u, now)));
    found.sort((a, b) => (sort === 'coins' ? b.coins - a.coins : b.createdAt - a.createdAt));
    const page = pageOf(found, query.get('page'));
    return { ...page, items: page.items.map((u) => this.playerRow(u, now)) };
  }

  player(u, now = Date.now()) {
    const ledger = this.store.ledger.filter((t) => t.userId === u.userId);
    return {
      ...this.playerRow(u, now), owned: u.owned,
      paidVnd: ledger.filter((t) => t.type === 'topup').reduce((n, t) => n + t.amountVnd, 0),
      ledger: ledger.slice(-50).reverse().map(({ userId: _hidden, ...t }) => t),
    };
  }

  orderList(now) {
    let changed = false;
    for (const o of this.store.topupOrders.values()) {
      if (o.status !== 'pending' || o.expiresAt > now) continue;
      o.status = 'expired';
      changed = true;
    }
    if (changed) this.store.saveToDisk();
    return [...this.store.topupOrders.values()].sort((a, b) => b.createdAt - a.createdAt);
  }

  orderRow(o) {
    const u = this.store.usersById.get(o.userId);
    const { userId: _hidden, ...rest } = o;
    return { ...rest, player: u ? { publicId: u.publicId, displayName: u.displayName } : null };
  }

  orders(query, now = Date.now()) {
    const q = text(query.get('q')).toLowerCase();
    const status = query.get('status');
    const rows = this.orderList(now).map((o) => this.orderRow(o)).filter((o) =>
      (!status || (status === 'waiting' ? o.status === 'pending' || o.status === 'manual_review' : o.status === status)) &&
      (!q || [o.orderId, o.providerTxId, o.player?.publicId, o.player?.displayName].some((v) => String(v ?? '').toLowerCase().includes(q))));
    return pageOf(rows, query.get('page'));
  }

  /** Credits a paid order once. The bank reference may never be used for a second one. */
  credit(admin, order, rawReference, now) {
    const reference = text(rawReference);
    if (!/^[\p{L}\p{N}._\-/ ]{4,64}$/u.test(reference)) return fail(400, 'Hãy nhập mã giao dịch ngân hàng (4–64 ký tự).');
    if (this.store.processedProviderTxIds.has(reference)) return fail(409, 'Mã giao dịch này đã được cộng xu trước đó.');
    const user = this.store.usersById.get(order.userId);
    if (!user) return fail(404, 'Tài khoản nhận xu không tồn tại.');
    Object.assign(order, { status: 'paid', paidAt: now, providerTxId: reference, approvedBy: admin.publicId });
    this.store.topupOrders.set(order.orderId, order);
    this.store.processedProviderTxIds.add(reference);
    user.coins += order.coins;
    this.store.ledger.push({
      txId: newId('TX'), userId: user.userId, orderId: order.orderId, providerTxId: reference, type: 'topup', coins: order.coins,
      amountVnd: order.amountVnd, currency: order.currency, status: 'paid', createdAt: now, adminId: admin.publicId,
    });
    this.log(admin, 'topup', user, `+${order.coins} xu, ${order.amountVnd} đ, mã GD ${reference}, đơn ${order.orderId}`, now);
    this.store.saveToDisk();
    return { status: 200, order: this.orderRow(order), balance: user.coins };
  }

  orderAction(admin, order, action, body, now) {
    // An order that ran out may still be approved: the money can arrive late
    if (!['pending', 'expired', 'manual_review'].includes(order.status)) {
      return fail(409, 'Đơn này đã được xử lý.');
    }
    if (action === 'approve') return this.credit(admin, order, body.reference, now);
    if (action !== 'reject') return null;
    const reason = reasonOf(body);
    if (!reason) return fail(400, 'Hãy ghi lý do (3–200 ký tự).');
    order.status = 'cancelled';
    this.log(admin, 'order_reject', order.orderId, reason, now);
    this.store.saveToDisk();
    return { status: 200, order: this.orderRow(order) };
  }

  // Persist revocations before disconnecting live clients. A failed write must not
  // consume a valid code or leave a changed password only in memory.
  commitAccount(user, patch, disconnect = false) {
    const before = { ...user };
    const revoked = [];
    Object.assign(user, patch);
    if (disconnect) {
      for (const [token, s] of this.store.sessions) {
        if (s.userId !== user.userId) continue;
        revoked.push([token, s]);
        this.store.sessions.delete(token);
      }
    }
    try {
      this.store.saveToDisk(true);
    } catch (err) {
      for (const key of Object.keys(patch)) delete user[key];
      Object.assign(user, before);
      for (const [token, session] of revoked) this.store.sessions.set(token, session);
      this.store.adminLog.pop();
      throw err;
    }
    if (!disconnect) return;
    this.store.disconnectSocial?.(user.userId);
    for (const room of [...this.store.rooms.values()]) {
      if (room.players.some((p) => p.userId === user.userId)) this.store.leaveRoom(user.userId, room.code);
    }
  }

  recover({ email, code, password }, ip, now = Date.now()) {
    if (!this.store.checkRateLimit('recover:' + ip, now)) return fail(429, 'Hãy đợi vài phút trước khi thử lại.');
    if (typeof password !== 'string' || password.length < 8 || password.length > 128) return fail(400, 'Mật khẩu phải có 8–128 ký tự.');
    const user = this.store.usersByEmail.get(text(email).toLowerCase());
    const key = text(code).replace(/[-\s]/g, '').toUpperCase();
    const reset = user?.recovery;
    const matches = crypto.timingSafeEqual(Buffer.from(digest(key)), Buffer.from(reset?.hash ?? '0'.repeat(64)));
    if (!reset || !matches || reset.expiresAt <= now || user.deleted || this.isAdmin(user) || isBanned(user, now)) {
      return fail(400, 'Email hoặc mã không đúng, mã đã hết hạn hoặc không còn hiệu lực.');
    }
    const passwordHash = hashPassword(password);
    this.log(user, 'recovered', user, 'Người chơi tự đặt lại mật khẩu', now);
    this.commitAccount(user, { passwordHash, recovery: null }, true);
    return { status: 200 };
  }

  playerAction(admin, user, action, body, now) {
    const { store } = this;
    if (user.deleted && action !== 'restore') return fail(409, 'Hãy khôi phục tài khoản trước.');
    if (['delete', 'restore', 'reset-password', 'cancel-reset', 'ban', 'unban'].includes(action)) {
      if (this.isAdmin(user)) return fail(403, 'Không thể làm việc này với tài khoản quản trị.');
      let patch;
      let disconnect = false;
      let issued;
      let detail = '';
      if (action === 'delete') {
        const reason = reasonOf(body);
        if (!reason || text(body.confirmId) !== user.publicId) return fail(400, 'Nhập đúng ID và lý do xóa (3–200 ký tự).');
        patch = { deleted: { at: now, reason }, recovery: null };
        disconnect = true;
        detail = reason;
      } else if (action === 'restore') {
        if (!user.deleted) return fail(409, 'Tài khoản chưa bị xóa.');
        patch = { deleted: null };
      } else if (action === 'reset-password') {
        if (isBanned(user, now)) return fail(409, 'Tài khoản đang bị khóa.');
        const key = crypto.randomBytes(16).toString('hex').toUpperCase();
        const expiresAt = now + RECOVERY_TTL;
        patch = { recovery: { hash: digest(key), expiresAt } };
        issued = { code: key.match(/.{4}/g).join('-'), expiresAt };
      } else if (action === 'cancel-reset') {
        patch = { recovery: null };
      } else if (action === 'ban') {
        const [reason, days] = [reasonOf(body), Number(body.days ?? 0)];
        if (!reason) return fail(400, 'Hãy ghi lý do (3–200 ký tự).');
        if (!Number.isInteger(days) || days < 0 || days > 3650) return fail(400, 'Số ngày khoá không hợp lệ.');
        patch = { ban: { reason, at: now, until: days ? now + days * DAY_MS : null }, recovery: null };
        disconnect = true;
        detail = (days ? days + ' ngày' : 'Vĩnh viễn') + ': ' + reason;
      } else {
        if (!isBanned(user, now)) return fail(409, 'Tài khoản này không bị khoá.');
        patch = { ban: null };
      }
      this.log(admin, action, user, detail, now);
      this.commitAccount(user, patch, disconnect);
      return { status: 200, player: this.player(user, now), ...issued };
    }
    if (action === 'topup') {
      const [coins, amountVnd] = [Number(body.coins), Number(body.amountVnd)];
      if (!Number.isInteger(coins) || coins < 1 || coins > MAX_COINS) return fail(400, 'Số xu không hợp lệ.');
      if (!Number.isInteger(amountVnd) || amountVnd < 1000 || amountVnd > 1_000_000_000) return fail(400, 'Số tiền không hợp lệ.');
      return this.credit(admin, {
        orderId: newId('ORD'), userId: user.userId, packageId: 'manual', coins, amountVnd, currency: 'VND', provider: 'manual',
        status: 'pending', createdAt: now, expiresAt: now, paidAt: null, providerTxId: null,
      }, body.reference, now);
    }
    if (action === 'coins') {
      const [amount, reason] = [Number(body.amount), reasonOf(body)];
      if (!Number.isInteger(amount) || !amount || Math.abs(amount) > MAX_COINS) return fail(400, 'Số xu không hợp lệ.');
      if (!reason) return fail(400, 'Hãy ghi lý do (3–200 ký tự).');
      if (user.coins + amount < 0) return fail(400, `Người chơi chỉ có ${user.coins} xu.`);
      const request = text(body.requestId);
      if (!request || request.length > 100) return fail(400, 'Thiếu mã yêu cầu.');
      // A repeated click or a resent request must not pay twice
      if (this.doneRequests.has(request)) return fail(409, 'Yêu cầu này đã được thực hiện.');
      this.doneRequests.add(request);
      store.ledger.push({
        txId: newId('TX'), userId: user.userId, orderId: newId('ADM'), type: 'admin_adjust', coins: amount, amountVnd: 0,
        currency: 'xu', status: 'completed', createdAt: now, adminId: admin.publicId, note: reason, requestId: request,
      });
      this.log(admin, 'coins', user, `${amount > 0 ? '+' : ''}${amount} xu: ${reason}`, now);
      try {
        this.commitAccount(user, { coins: user.coins + amount });
      } catch (err) {
        store.ledger.pop();
        this.doneRequests.delete(request);
        throw err;
      }
      return { status: 200, player: this.player(user, now) };
    } else if (action === 'rename') {
      const before = user.displayName;
      const result = store.updateProfile(user.userId, { displayName: normalizeDisplayName(body.displayName) });
      if (result.error) return result;
      this.log(admin, 'rename', user, `Tên cũ: ${before}`, now);
    } else if (action === 'reset-avatar') {
      store.updateProfile(user.userId, { profileAvatar: { type: 'game', id: user.character === 'female' ? 'female' : 'male' } });
      this.log(admin, 'reset_avatar', user, '', now);
    } else return null;
    store.saveToDisk();
    return { status: 200, player: this.player(user, now) };
  }

  /** Checks the whole notice; `before` fills what the request leaves out. */
  cleanAnnouncement(body, before = {}) {
    const all = { level: 'info', active: true, pinned: false, startsAt: null, endsAt: null, ...before, ...body };
    const [title, content] = [text(all.title), String(all.body ?? '').replace(/\r\n?/g, '\n').trim().normalize('NFC')];
    if (length(title) < 3 || length(title) > 80) return fail(400, 'Tiêu đề phải từ 3–80 ký tự.');
    if (!content || length(content) > 2000) return fail(400, 'Nội dung phải từ 1–2000 ký tự.');
    if (!LEVELS.includes(all.level)) return fail(400, 'Loại thông báo không hợp lệ.');
    for (const at of [all.startsAt, all.endsAt]) {
      if (at !== null && (!Number.isSafeInteger(at) || at <= 0)) return fail(400, 'Thời gian không hợp lệ.');
    }
    if (all.startsAt && all.endsAt && all.endsAt <= all.startsAt) return fail(400, 'Thời gian kết thúc phải sau thời gian bắt đầu.');
    return { value: { title, body: content, level: all.level, active: Boolean(all.active), pinned: Boolean(all.pinned), startsAt: all.startsAt, endsAt: all.endsAt } };
  }

  saveAnnouncement(admin, id, body, now) {
    const { announcements } = this.store;
    const before = id ? announcements.find((a) => a.id === id) : null;
    if (id && !before) return fail(404, 'Không tìm thấy thông báo.');
    if (!id && announcements.length >= MAX_ANNOUNCEMENTS) return fail(409, 'Đã có quá nhiều thông báo, hãy xoá bớt.');
    const clean = this.cleanAnnouncement(body, before ?? {});
    if (clean.error) return clean;
    const item = before ?? { id: newId('TB'), createdAt: now, createdBy: admin.publicId };
    // Only new words make it unread again, not pinning or switching it
    const changed = item.title !== clean.value.title || item.body !== clean.value.body;
    Object.assign(item, clean.value, changed ? { updatedAt: now } : {});
    if (!before) announcements.push(item);
    this.log(admin, before ? 'notice_edit' : 'notice_new', item.title, item.active ? 'Đang bật' : 'Đang tắt', now);
    this.store.saveToDisk();
    return { status: before ? 200 : 201, announcement: item };
  }

  deleteAnnouncement(admin, id, now) {
    const at = this.store.announcements.findIndex((a) => a.id === id);
    if (at < 0) return fail(404, 'Không tìm thấy thông báo.');
    const [gone] = this.store.announcements.splice(at, 1);
    this.log(admin, 'notice_delete', gone.title, '', now);
    this.store.saveToDisk();
    return { status: 200 };
  }

  rooms() {
    return [...this.store.rooms.values()].map((r) => ({
      code: r.code, name: r.name, isPrivate: r.isPrivate, matchActive: r.matchActive, maxPlayers: r.maxPlayers, createdAt: r.createdAt,
      hostPublicId: r.hostPublicId, players: r.players.map((p) => ({ publicId: p.publicId, displayName: p.displayName })),
    })).sort((a, b) => b.createdAt - a.createdAt);
  }

  closeRoom(admin, code, now) {
    const room = this.store.rooms.get(code);
    if (!room) return fail(404, 'Phòng không còn nữa.');
    this.log(admin, 'room_close', `${room.name} (${room.code})`, `${room.players.length} người`, now);
    for (const p of [...room.players]) this.store.leaveRoom(p.userId, code);
    this.store.saveToDisk();
    return { status: 200 };
  }

  /** Every signed-in request. Null means there is no such address. */
  route(admin, method, parts, query, body, now) {
    const [area, id, action] = parts;
    const get = method === 'GET';
    if (area === 'me' && get) return { status: 200, admin: this.adminView(admin) };
    if (area === 'stats' && get) return { status: 200, stats: this.stats(now) };
    if (area === 'log' && get) return { status: 200, ...pageOf([...this.store.adminLog].reverse(), query.get('page')) };
    if (area === 'vouchers' && !action) {
      if (get && !id) {
        const rows = this.store.vouchers.list(query, now);
        return { status: 200, ...pageOf(rows, query.get('page')), catalog: DTL_SHOP_CATALOG.map(({ id, name }) => ({ id, name })) };
      }
      if ((!id && method === 'POST') || (id && method === 'PATCH')) {
        const codes = this.store.vouchers.codes;
        const before = codes.get(id)?.active;
        const result = this.store.vouchers.change(id, body, now);
        if (result.error) return result;
        const v = result.voucher;
        this.log(admin, id ? 'voucher_toggle' : 'voucher_create', v.code, v.reward + ' · ' + v.limit + ' lượt · ' + (v.active ? 'Bật' : 'Tắt'), now);
        try {
          this.store.saveToDisk(true);
        } catch (err) {
          if (id) codes.get(id).active = before;
          else codes.delete(v.code);
          this.store.adminLog.pop();
          throw err;
        }
        return result;
      }
    }
    if (area === 'players') {
      if (!id) return get ? { status: 200, ...this.players(query, now) } : null;
      const user = this.store.usersByPublicId.get(id);
      if (!user) return fail(404, 'Không tìm thấy người chơi.');
      if (!action) return get ? { status: 200, player: this.player(user, now) } : null;
      return method === 'POST' ? this.playerAction(admin, user, action, body, now) : null;
    }
    if (area === 'orders') {
      if (!id) return get ? { status: 200, ...this.orders(query, now) } : null;
      const order = this.store.topupOrders.get(id);
      if (!order) return fail(404, 'Không tìm thấy đơn nạp.');
      return method === 'POST' ? this.orderAction(admin, order, action, body, now) : null;
    }
    if (area === 'announcements') {
      if (get && !id) return { status: 200, items: [...this.store.announcements].sort((a, b) => b.createdAt - a.createdAt) };
      if (method === 'POST' && !id) return this.saveAnnouncement(admin, null, body, now);
      if (method === 'PATCH' && id) return this.saveAnnouncement(admin, id, body, now);
      if (method === 'DELETE' && id) return this.deleteAnnouncement(admin, id, now);
    }
    if (area === 'reports') {
      if (get && !id) return { status: 200, ...this.store.social.reports(query.get('page')) };
      if (method === 'POST' && action === 'done') {
        if (!this.store.social.finishReport(id, admin.publicId, now)) return fail(404, 'Báo cáo này đã được xử lý.');
        this.log(admin, 'report_done', `Báo cáo #${Number(id)}`, '', now);
        this.store.saveToDisk();
        return { status: 200 };
      }
    }
    if (area === 'rooms') {
      if (get && !id) return { status: 200, items: this.rooms() };
      if (method === 'POST' && action === 'close') return this.closeRoom(admin, id, now);
    }
    return null;
  }

  async handle(req, res, { url, method, ip, isSecure }) {
    const cookie = (token, seconds) =>
      `${ADMIN_COOKIE_NAME}=${token}; HttpOnly; Path=/api/admin; SameSite=Strict; Max-Age=${seconds}${isSecure ? '; Secure' : ''}`;
    if (method !== 'GET') {
      const { origin } = req.headers;
      let foreign = false;
      try {
        foreign = Boolean(origin) && new URL(origin).host !== req.headers.host;
      } catch {
        foreign = true;
      }
      if (foreign) return sendJson(res, 403, { ok: false, error: 'Yêu cầu từ trang khác bị từ chối.' });
    }
    const parts = url.pathname.slice('/api/admin/'.length).split('/').map(decodeURIComponent);
    const token = parseCookies(req.headers.cookie)[ADMIN_COOKIE_NAME];
    if (method === 'POST' && parts[0] === 'login') {
      const { token: created, ...result } = this.login(await readJsonBody(req), ip);
      return sendJson(res, result.status, { ok: !result.error, ...result }, created ? { 'Set-Cookie': cookie(created, MAX_MS / 1000) } : {});
    }
    if (method === 'POST' && parts[0] === 'logout') {
      this.sessions.delete(token);
      return sendJson(res, 200, { ok: true }, { 'Set-Cookie': cookie('', 0) });
    }
    const admin = this.adminOf(token);
    if (!admin) return sendJson(res, 401, { ok: false, error: 'Vui lòng đăng nhập trang quản trị.' });
    const body = method === 'GET' ? {} : await readJsonBody(req, 32768);
    const result = this.route(admin, method, parts, url.searchParams, body && typeof body === 'object' ? body : {}, Date.now());
    if (!result) return sendJson(res, 404, { ok: false, error: 'API endpoint không tồn tại.' });
    return sendJson(res, result.status, { ok: !result.error, ...result });
  }
}
