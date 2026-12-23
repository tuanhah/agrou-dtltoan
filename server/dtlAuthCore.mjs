import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { ROOM_PLAYERS, normalizeTimings } from '../shared/phaseTimings.mjs';
import { deckProblem, normalizeDeck } from '../shared/roleDeck.mjs';
import { AdminApi, liveAnnouncements } from './adminApi.mjs';
import { Vouchers } from './vouchers.mjs';
import { Social } from './social.mjs';

export const SESSION_COOKIE_NAME = 'dtl_session';
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const RATE_WINDOW_MS = 5 * 60 * 1000; // 5 minutes
const RATE_MAX_ATTEMPTS = 30;
const ORDER_TTL_MS = 15 * 60 * 1000; // 15 minutes
const MAX_AVATAR_BYTES = 5 * 1024 * 1024; // 5 MB
const MAX_AVATAR_PIXELS = 25_000_000;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const CONTROL_OR_BIDI_RE = /[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u;

export const DTL_SHOP_CATALOG = Object.freeze([
  { id: 'tree', name: 'Huy hiệu Cổ Thụ', desc: 'Biểu tượng gắn cạnh tên trong phòng.', img: 'village.png', price: 250, rarity: 'Thường', type: 'badge' },
  { id: 'moon', name: 'Huy hiệu Sói Bạc', desc: 'Dấu ấn ánh trăng, chỉ dùng trang trí.', img: 'white_wolf.png', price: 450, rarity: 'Hiếm', type: 'badge' },
  { id: 'orb', name: 'Khung Tinh Tú', desc: 'Viền hồ sơ phát sáng xanh dịu.', img: 'seer_orb.png', price: 700, rarity: 'Hiếm', type: 'frame' },
  { id: 'heart', name: 'Huy hiệu Tình Yêu', desc: 'Huy hiệu trái tim hồng bên tên.', img: 'cupid_charm.png', price: 350, rarity: 'Hiếm', type: 'badge' },
  { id: 'spirit', name: 'Khung Linh Hồn', desc: 'Viền hồ sơ ánh tím huyền bí.', img: 'spirit_charm.png', price: 850, rarity: 'Sử thi', type: 'frame' },
  { id: 'flute', name: 'Huy hiệu Khúc Ca', desc: 'Huy hiệu âm nhạc của người lữ hành.', img: 'magic_flute.png', price: 400, rarity: 'Hiếm', type: 'badge' },
  { id: 'shield', name: 'Huy hiệu Lá Chắn', desc: 'Trang trí tên, không tăng khả năng bảo vệ.', img: 'guardian_shield.png', price: 300, rarity: 'Thường', type: 'badge' },
  { id: 'star', name: 'Khung Vinh Quang', desc: 'Viền vàng ấm cho hồ sơ người chơi.', img: 'trophy.png', price: 950, rarity: 'Sử thi', type: 'frame' },
]);

export const DTL_TOPUP_PACKAGES = Object.freeze([
  Object.freeze({ id: 'small', coins: 100, priceVnd: 10000, currency: 'VND', available: true }),
  Object.freeze({ id: 'medium', coins: 550, priceVnd: 50000, currency: 'VND', available: true }),
  Object.freeze({ id: 'large', coins: 1200, priceVnd: 100000, currency: 'VND', available: true }),
]);

/** Maps a room may use. The game has one village map. */
export const ROOM_MAP_IDS = Object.freeze(['lang_anh_lua']);

export const DTL_OWNED_GAME_AVATARS = Object.freeze(['male', 'female']);

export const MATCH_REWARD_COINS = Object.freeze({
  win: 5,
  mvp: 10,
});

function normalizePlayerStats(raw) {
  return {
    matchesPlayed: Math.max(0, Number.isFinite(raw?.matchesPlayed) ? Math.floor(raw.matchesPlayed) : 0),
    wins: Math.max(0, Number.isFinite(raw?.wins) ? Math.floor(raw.wins) : 0),
    mvpCount: Math.max(0, Number.isFinite(raw?.mvpCount) ? Math.floor(raw.mvpCount) : 0),
    totalScore: Math.max(0, Number.isFinite(raw?.totalScore) ? Math.floor(raw.totalScore) : 0),
  };
}

export function normalizeDisplayName(raw) {
  return String(raw ?? '').trim().normalize('NFC');
}

export function validateDisplayName(raw) {
  const value = normalizeDisplayName(raw);
  const len = Array.from(value).length;
  if (len < 2 || len > 24 || CONTROL_OR_BIDI_RE.test(value)) {
    return { ok: false, error: 'Tên hiển thị phải từ 2–24 ký tự và không chứa ký tự điều khiển.' };
  }
  return { ok: true, value };
}

/**
 * Verifies real binary magic bytes (NEVER trusts client extension or MIME).
 * Strictly allows PNG, JPEG, and WebP only — rejects SVG, scripts, HTML, GIF, etc.
 */
export function detectImageSignature(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 12) return null;
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return 'png';
  }
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'jpeg';
  }
  // WebP: RIFF....WEBP
  if (
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'webp';
  }
  return null;
}

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password, storedHash) {
  if (typeof storedHash !== 'string' || !storedHash.includes(':')) return false;
  const [salt, keyHex] = storedHash.split(':');
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(keyHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

/** A lock with an end date opens by itself. */
export function isBanned(record, nowMs = Date.now()) {
  return Boolean(record?.ban) && (!record.ban.until || record.ban.until > nowMs);
}

export function signWebhookPayload(rawBody, secret) {
  return crypto.createHmac('sha256', secret).update(rawBody, 'utf8').digest('hex');
}

export function verifyWebhookSignature(rawBody, providedSig, secret) {
  if (!secret || typeof providedSig !== 'string' || !providedSig) return false;
  const expected = signWebhookPayload(rawBody, secret);
  const a = Buffer.from(providedSig.trim().toLowerCase(), 'utf8');
  const b = Buffer.from(expected.toLowerCase(), 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function parseCookies(cookieHeader) {
  const out = {};
  if (typeof cookieHeader !== 'string' || !cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) out[key] = decodeURIComponent(val);
  }
  return out;
}

function normalizeProfileAvatar(record) {
  const pa = record.profileAvatar;
  if (pa && pa.type === 'upload' && typeof pa.url === 'string' && pa.url.startsWith('/api/avatars/')) {
    return { type: 'upload', url: pa.url, fileKey: pa.fileKey ?? null };
  }
  const id = pa?.id === 'female' || (!pa && record.avatar === 'female') ? 'female' : 'male';
  return { type: 'game', id };
}

export function sanitizeUserProfile(record) {
  const character = record.character === 'female' || (!record.character && record.avatar === 'female')
    ? 'female'
    : 'male';
  return {
    userId: record.userId,
    publicId: record.publicId,
    displayName: record.displayName,
    email: record.email,
    /** Legacy alias kept synced with in-match character sprite */
    avatar: character,
    /** In-match animated character sprite (male / female) */
    character,
    /** Account profile portrait (independent of in-match character) */
    profileAvatar: normalizeProfileAvatar(record),
    ownedAvatars: Array.isArray(record.ownedAvatars) ? [...record.ownedAvatars] : ['male', 'female'],
    coins: Number.isFinite(record.coins) ? record.coins : 0,
    owned: Array.isArray(record.owned) ? [...record.owned] : ['tree'],
    equip: {
      badge: record.equip?.badge ?? null,
      frame: record.equip?.frame ?? null,
    },
    settings: {
      sound: record.settings?.sound !== false,
      reducedMotion: Boolean(record.settings?.reducedMotion),
    },
    stats: normalizePlayerStats(record.stats),
    createdAt: record.createdAt,
  };
}

export function sanitizePublicPlayerCard(record) {
  return {
    publicId: record.publicId,
    displayName: record.displayName,
    profileAvatar: normalizeProfileAvatar(record),
    badge: record.equip?.badge ?? null,
    frame: record.equip?.frame ?? null,
  };
}

/**
 * Authoritative server-side store for DTL authentication, immutable public IDs,
 * profile avatar uploads (sharp re-encoded, EXIF stripped, outside public/),
 * wallet orders + HMAC webhook ledger, rooms, shop, and cosmetics.
 * ZERO guest accounts, ZERO mock payments, ZERO client-trusted prices/balances.
 */
export class DtlAuthStore {
  constructor(options = {}) {
    this.persistPath = options.persistPath ?? null;
    this.avatarDir =
      options.avatarDir ??
      (this.persistPath ? path.join(path.dirname(this.persistPath), 'dtl-avatars') : null);
    this.rateLimitEnabled = options.rateLimitEnabled !== false;
    this.rateMaxAttempts = options.rateMaxAttempts ?? RATE_MAX_ATTEMPTS;
    this.paymentWebhookSecret =
      options.paymentWebhookSecret ?? process.env.DTL_PAYMENT_WEBHOOK_SECRET ?? '';
    this.paymentProviderName =
      options.paymentProviderName ?? process.env.DTL_PAYMENT_PROVIDER_NAME ?? '';
    this.nextPublicSeq = 100001;
    this.usersByEmail = new Map();
    this.usersById = new Map();
    this.usersByPublicId = new Map();
    this.sessions = new Map(); // token -> { userId, expiresAt }
    this.rateBuckets = new Map(); // ip -> number[] timestamps
    this.rooms = new Map(); // code -> room record
    /** Called with the room code after a room or its members change (live room server). */
    this.onRoomChanged = null;
    this.purchaseIdempotency = new Map();
    this.topupOrders = new Map(); // orderId -> order record
    this.orderIdempotency = new Map(); // `${userId}:${idemKey}` -> orderId
    this.processedProviderTxIds = new Set();
    this.rewardedMatchIds = new Set();
    this.ledger = []; // immutable wallet credit/debit entries
    /** Player IDs that may use /admin. IDs, not emails: anybody could sign up with a free email first. */
    this.adminIds = new Set(
      String(options.adminIds ?? process.env.DTL_ADMIN_IDS ?? '').split(',').map((s) => s.trim().toUpperCase()).filter(Boolean)
    );
    this.announcements = [];
    this.adminLog = [];
    /** Set by the room server: how many room connections are open. */
    this.liveConnections = null;
    /** Friends, match history and achievements: a database file of its own beside the account file. */
    this.social = new Social(this, { file: this.persistPath ? `${this.persistPath.replace(/\.json$/i, '')}.db` : null });
    this.memoryAvatars = new Map(); // fileKey -> Buffer (used when avatarDir is null in unit tests)
    this.vouchers = new Vouchers(this);
    this.loadFromDisk();
  }

  isPaymentProviderConfigured() {
    return Boolean(this.paymentWebhookSecret && this.paymentProviderName);
  }

  allocatePublicId() {
    while (this.usersByPublicId.has(`DTL-${this.nextPublicSeq}`)) {
      this.nextPublicSeq += 1;
    }
    const id = `DTL-${this.nextPublicSeq}`;
    this.nextPublicSeq += 1;
    return id;
  }

  loadFromDisk() {
    if (!this.persistPath) return;
    try {
      if (!fs.existsSync(this.persistPath)) return;
      const raw = JSON.parse(fs.readFileSync(this.persistPath, 'utf8'));
      if (Number.isInteger(raw.nextPublicSeq) && raw.nextPublicSeq > this.nextPublicSeq) {
        this.nextPublicSeq = raw.nextPublicSeq;
      }
      if (Array.isArray(raw.users)) {
        for (const u of raw.users) {
          if (u?.email && u?.userId && u?.passwordHash) {
            if (!u.publicId) u.publicId = this.allocatePublicId();
            if (!u.character) u.character = u.avatar === 'female' ? 'female' : 'male';
            if (!u.profileAvatar) u.profileAvatar = { type: 'game', id: u.character };
            if (!Array.isArray(u.ownedAvatars)) u.ownedAvatars = ['male', 'female'];
            u.stats = normalizePlayerStats(u.stats);
            const norm = String(u.email).trim().toLowerCase();
            this.usersByEmail.set(norm, u);
            this.usersById.set(u.userId, u);
            this.usersByPublicId.set(u.publicId, u);
          }
        }
      }
      if (Array.isArray(raw.sessions)) {
        const now = Date.now();
        for (const s of raw.sessions) {
          if (s?.token && s?.userId && s.expiresAt > now && this.usersById.has(s.userId)) {
            this.sessions.set(s.token, { userId: s.userId, expiresAt: s.expiresAt });
          }
        }
      }
      if (Array.isArray(raw.topupOrders)) {
        for (const o of raw.topupOrders) {
          if (o?.orderId) this.topupOrders.set(o.orderId, o);
        }
      }
      if (Array.isArray(raw.processedProviderTxIds)) {
        for (const tx of raw.processedProviderTxIds) this.processedProviderTxIds.add(tx);
      }
      if (Array.isArray(raw.rewardedMatchIds)) {
        for (const mid of raw.rewardedMatchIds) {
          if (typeof mid === 'string' && mid) this.rewardedMatchIds.add(mid);
        }
      }
      if (Array.isArray(raw.ledger)) {
        this.ledger = raw.ledger;
      }
      this.vouchers.load(Array.isArray(raw.vouchers) ? raw.vouchers : []);
      if (Array.isArray(raw.announcements)) this.announcements = raw.announcements;
      if (Array.isArray(raw.adminLog)) this.adminLog = raw.adminLog;
    } catch (err) {
      // Start clean, but keep the damaged file: the next save would otherwise erase every account
      const kept = `${this.persistPath}.hong-${Date.now()}`;
      console.error(`[DTL] Cannot read the account file, a copy is kept at ${kept}:`, err);
      try {
        fs.copyFileSync(this.persistPath, kept);
      } catch {
        // Nothing more can be done here
      }
    }
  }

  saveToDisk(atomic = false) {
    if (!this.persistPath) return;
    try {
      fs.mkdirSync(path.dirname(this.persistPath), { recursive: true });
      const now = Date.now();
      const payload = {
        nextPublicSeq: this.nextPublicSeq,
        users: Array.from(this.usersById.values()),
        sessions: Array.from(this.sessions.entries())
          .filter(([, s]) => s.expiresAt > now)
          .map(([token, s]) => ({ token, userId: s.userId, expiresAt: s.expiresAt })),
        topupOrders: Array.from(this.topupOrders.values()),
        processedProviderTxIds: Array.from(this.processedProviderTxIds),
        rewardedMatchIds: Array.from(this.rewardedMatchIds).slice(-5000),
        ledger: this.ledger,
        vouchers: [...this.vouchers.codes.values()],
        announcements: this.announcements,
        adminLog: this.adminLog,
      };
      const json = JSON.stringify(payload, null, 2);
      // Written beside it and swapped in, so a crash halfway never leaves half a file
      const temp = `${this.persistPath}.tmp`;
      try {
        fs.writeFileSync(temp, json, 'utf8');
        fs.renameSync(temp, this.persistPath);
      } catch (err) {
        if (atomic) throw err;
        // Windows refuses the swap while another program has the file open
        fs.writeFileSync(this.persistPath, json, 'utf8');
      }
    } catch (err) {
      if (atomic) throw err;
      console.error('[DTL] Cannot save the account file:', err);
    }
  }

  checkRateLimit(ip, nowMs = Date.now()) {
    if (!this.rateLimitEnabled) return true;
    const key = ip || 'local';
    const arr = (this.rateBuckets.get(key) ?? []).filter((t) => nowMs - t < RATE_WINDOW_MS);
    if (arr.length >= this.rateMaxAttempts) {
      this.rateBuckets.set(key, arr);
      return false;
    }
    arr.push(nowMs);
    this.rateBuckets.set(key, arr);
    return true;
  }

  createSession(userId, nowMs = Date.now()) {
    const token = crypto.randomBytes(32).toString('hex');
    this.sessions.set(token, { userId, expiresAt: nowMs + SESSION_TTL_MS });
    this.saveToDisk();
    return token;
  }

  getUserBySessionToken(token, nowMs = Date.now()) {
    if (!token || typeof token !== 'string') return null;
    const sess = this.sessions.get(token);
    if (!sess) return null;
    if (sess.expiresAt <= nowMs) {
      this.sessions.delete(token);
      this.saveToDisk();
      return null;
    }
    const user = this.usersById.get(sess.userId);
    return user && !user.deleted && !isBanned(user, nowMs) ? user : null;
  }

  revokeSession(token) {
    if (!token) return;
    if (this.sessions.delete(token)) {
      this.saveToDisk();
    }
  }

  register({ displayName, email, password }, ip = 'local', nowMs = Date.now()) {
    if (!this.checkRateLimit(ip, nowMs)) {
      return { status: 429, error: 'Bạn thao tác quá nhanh, vui lòng thử lại sau ít phút.' };
    }
    const nameCheck = validateDisplayName(displayName);
    if (!nameCheck.ok) {
      return { status: 400, error: nameCheck.error };
    }
    const cleanEmail = String(email ?? '').trim().toLowerCase();
    const rawPass = String(password ?? '');
    if (!EMAIL_RE.test(cleanEmail)) {
      return { status: 400, error: 'Địa chỉ email không hợp lệ.' };
    }
    if (rawPass.length < 8 || rawPass.length > 128) {
      return { status: 400, error: 'Mật khẩu phải có từ 8 đến 128 ký tự.' };
    }
    if (this.usersByEmail.has(cleanEmail)) {
      return { status: 409, error: 'Email này đã được đăng ký. Vui lòng đăng nhập.' };
    }

    const userId = `u_${crypto.randomBytes(8).toString('hex')}`;
    const publicId = this.allocatePublicId();
    const record = {
      userId,
      publicId,
      displayName: nameCheck.value,
      email: cleanEmail,
      passwordHash: hashPassword(rawPass),
      avatar: 'male',
      character: 'male',
      profileAvatar: { type: 'game', id: 'male' },
      ownedAvatars: ['male', 'female'],
      uploadedAvatarKeys: [],
      coins: 1500,
      owned: ['tree'],
      equip: { badge: 'tree', frame: null },
      settings: { sound: true, reducedMotion: false },
      stats: normalizePlayerStats(null),
      createdAt: nowMs,
    };
    this.usersByEmail.set(cleanEmail, record);
    this.usersById.set(userId, record);
    this.usersByPublicId.set(publicId, record);
    const token = this.createSession(userId, nowMs);
    return { status: 201, token, user: sanitizeUserProfile(record) };
  }

  login({ email, password }, ip = 'local', nowMs = Date.now()) {
    if (!this.checkRateLimit(ip, nowMs)) {
      return { status: 429, error: 'Bạn thử đăng nhập quá nhiều lần, vui lòng đợi ít phút.' };
    }
    const cleanEmail = String(email ?? '').trim().toLowerCase();
    const rawPass = String(password ?? '');
    if (!EMAIL_RE.test(cleanEmail) || rawPass.length < 1) {
      return { status: 400, error: 'Vui lòng nhập email và mật khẩu hợp lệ.' };
    }
    const record = this.usersByEmail.get(cleanEmail);
    if (!record || !verifyPassword(rawPass, record.passwordHash)) {
      return { status: 401, error: 'Email hoặc mật khẩu không đúng.' };
    }
    if (record.deleted) return { status: 403, error: 'Tài khoản đã bị xóa. Hãy liên hệ quản trị viên để khôi phục.' };
    if (isBanned(record, nowMs)) {
      const until = record.ban.until
        ? `đến ${new Date(record.ban.until).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', dateStyle: 'short', timeStyle: 'short' })}`
        : 'vĩnh viễn';
      return { status: 403, error: `Tài khoản bị khoá ${until}. Lý do: ${record.ban.reason}` };
    }
    const token = this.createSession(record.userId, nowMs);
    return { status: 200, token, user: sanitizeUserProfile(record) };
  }

  async uploadAvatarImage(userId, rawBuffer, ip = 'local', nowMs = Date.now()) {
    if (!this.checkRateLimit(`upload:${ip}`, nowMs)) {
      return { status: 429, error: 'Bạn tải ảnh quá nhanh, vui lòng thử lại sau ít phút.' };
    }
    const record = this.usersById.get(userId);
    if (!record) return { status: 401, error: 'Phiên đăng nhập không hợp lệ.' };
    if (!Buffer.isBuffer(rawBuffer) || rawBuffer.length === 0) {
      return { status: 400, error: 'Chưa nhận được dữ liệu ảnh.' };
    }
    if (rawBuffer.length > MAX_AVATAR_BYTES) {
      return { status: 413, error: 'Ảnh vượt quá giới hạn tối đa 5 MB.' };
    }
    const sig = detectImageSignature(rawBuffer);
    if (!sig) {
      return { status: 400, error: 'Định dạng ảnh không hợp lệ. Chỉ chấp nhận PNG, JPG hoặc WEBP thật.' };
    }

    try {
      const meta = await sharp(rawBuffer, { limitInputPixels: MAX_AVATAR_PIXELS }).metadata();
      if (
        !meta.width ||
        !meta.height ||
        meta.width * meta.height > MAX_AVATAR_PIXELS ||
        !['png', 'jpeg', 'webp'].includes(String(meta.format || ''))
      ) {
        return { status: 400, error: 'Kích thước hoặc định dạng ảnh không hợp lệ.' };
      }

      // Re-encode server-side to safe 320x320 WebP, automatically stripping all EXIF/metadata
      const safeWebp = await sharp(rawBuffer, { limitInputPixels: MAX_AVATAR_PIXELS })
        .rotate()
        .resize(320, 320, { fit: 'cover', position: 'centre' })
        .webp({ quality: 86 })
        .toBuffer();

      const fileKey = `${record.userId}_${crypto.randomBytes(10).toString('hex')}.webp`;
      if (this.avatarDir) {
        fs.mkdirSync(this.avatarDir, { recursive: true });
        fs.writeFileSync(path.join(this.avatarDir, fileKey), safeWebp);
      } else {
        this.memoryAvatars.set(fileKey, safeWebp);
      }

      if (!Array.isArray(record.uploadedAvatarKeys)) record.uploadedAvatarKeys = [];
      record.uploadedAvatarKeys.push(fileKey);
      // Keep only the latest 3 uploaded keys per user (safely clean old unused files)
      while (record.uploadedAvatarKeys.length > 3) {
        const oldKey = record.uploadedAvatarKeys.shift();
        if (oldKey && oldKey !== record.profileAvatar?.fileKey) {
          this.deleteAvatarFile(oldKey);
        }
      }
      this.saveToDisk();

      return {
        status: 201,
        avatar: {
          type: 'upload',
          url: `/api/avatars/${fileKey}`,
          fileKey,
        },
      };
    } catch {
      return { status: 400, error: 'Không thể giải mã ảnh. Vui lòng chọn tệp PNG, JPG hoặc WEBP hợp lệ.' };
    }
  }

  deleteAvatarFile(fileKey) {
    if (!fileKey || typeof fileKey !== 'string') return;
    const safeName = path.basename(fileKey);
    this.memoryAvatars.delete(safeName);
    if (this.avatarDir) {
      const full = path.join(this.avatarDir, safeName);
      try {
        if (fs.existsSync(full)) fs.unlinkSync(full);
      } catch {
        // Ignore cleanup race
      }
    }
  }

  readAvatarFile(fileKey) {
    if (!fileKey || typeof fileKey !== 'string' || !/^[a-zA-Z0-9_-]+\.webp$/.test(fileKey)) {
      return null;
    }
    if (this.memoryAvatars.has(fileKey)) {
      return this.memoryAvatars.get(fileKey);
    }
    if (this.avatarDir) {
      const full = path.join(this.avatarDir, fileKey);
      if (fs.existsSync(full)) {
        return fs.readFileSync(full);
      }
    }
    return null;
  }

  updateProfile(userId, patch) {
    const record = this.usersById.get(userId);
    if (!record) return { status: 401, error: 'Phiên đăng nhập không hợp lệ.' };

    // Strictly reject attempts to mutate immutable fields
    if (patch.publicId !== undefined && patch.publicId !== record.publicId) {
      return { status: 403, error: 'ID người chơi là cố định và không thể thay đổi.' };
    }
    if (patch.coins !== undefined) {
      return { status: 403, error: 'Không thể chỉnh sửa số dư xu trực tiếp từ client.' };
    }

    if (patch.displayName !== undefined) {
      const nameCheck = validateDisplayName(patch.displayName);
      if (!nameCheck.ok) {
        return { status: 400, error: nameCheck.error };
      }
      record.displayName = nameCheck.value;
    }

    // Separate in-match character sprite (`character` / legacy `avatar`)
    const nextChar = patch.character ?? patch.avatar;
    if (nextChar !== undefined) {
      if (nextChar !== 'male' && nextChar !== 'female') {
        return { status: 400, error: 'Nhân vật trong trận không hợp lệ (chỉ hỗ trợ Nam hoặc Nữ).' };
      }
      record.character = nextChar;
      record.avatar = nextChar;
    }

    // Account profile portrait (independent of in-match character!)
    if (patch.profileAvatar !== undefined) {
      const pa = patch.profileAvatar;
      if (pa?.type === 'game') {
        const ownedList = Array.isArray(record.ownedAvatars) ? record.ownedAvatars : DTL_OWNED_GAME_AVATARS;
        if (!ownedList.includes(pa.id)) {
          return { status: 403, error: 'Bạn chưa sở hữu avatar này.' };
        }
        const prevKey = record.profileAvatar?.fileKey;
        record.profileAvatar = { type: 'game', id: pa.id };
        if (prevKey) this.deleteAvatarFile(prevKey);
      } else if (pa?.type === 'upload') {
        const fk = typeof pa.fileKey === 'string' ? path.basename(pa.fileKey) : '';
        const allowedKeys = Array.isArray(record.uploadedAvatarKeys) ? record.uploadedAvatarKeys : [];
        if (!fk || !allowedKeys.includes(fk) || !this.readAvatarFile(fk)) {
          return { status: 403, error: 'Ảnh tải lên không hợp lệ hoặc không thuộc tài khoản của bạn.' };
        }
        const prevKey = record.profileAvatar?.fileKey;
        record.profileAvatar = { type: 'upload', url: `/api/avatars/${fk}`, fileKey: fk };
        if (prevKey && prevKey !== fk) this.deleteAvatarFile(prevKey);
      } else {
        return { status: 400, error: 'Thông tin ảnh đại diện không hợp lệ.' };
      }
    }

    if (patch.settings && typeof patch.settings === 'object') {
      if (typeof patch.settings.sound === 'boolean') {
        record.settings.sound = patch.settings.sound;
      }
      if (typeof patch.settings.reducedMotion === 'boolean') {
        record.settings.reducedMotion = patch.settings.reducedMotion;
      }
    }

    this.saveToDisk();
    return { status: 200, user: sanitizeUserProfile(record) };
  }

  // =========================================================================
  // WALLET & AUTHORITATIVE TOP-UP ORDERS / WEBHOOK LEDGER (ZERO FAKE CREDITS)
  // =========================================================================

  getWalletSummary(userId, nowMs = Date.now()) {
    const record = this.usersById.get(userId);
    if (!record) return { status: 401, error: 'Vui lòng đăng nhập để xem ví xu.' };

    // Expire stale pending orders cleanly without crediting
    let mutated = false;
    const orders = [];
    for (const order of this.topupOrders.values()) {
      if (order.userId !== userId) continue;
      if (order.status === 'pending' && order.expiresAt <= nowMs) {
        order.status = 'expired';
        mutated = true;
      }
      orders.push({
        orderId: order.orderId,
        packageId: order.packageId,
        coins: order.coins,
        amountVnd: order.amountVnd,
        currency: order.currency,
        status: order.status,
        createdAt: order.createdAt,
        expiresAt: order.expiresAt,
        paidAt: order.paidAt ?? null,
      });
    }
    if (mutated) this.saveToDisk();
    orders.sort((a, b) => b.createdAt - a.createdAt);

    const transactions = this.ledger
      .filter((tx) => tx.userId === userId)
      .slice(-30)
      .reverse()
      // Who approved it and the internal note stay in /admin
      .map(({ adminId: _admin, note: _note, requestId: _request, ...tx }) => tx);

    return {
      status: 200,
      wallet: {
        balance: record.coins,
        currency: 'xu',
        providerConfigured: this.isPaymentProviderConfigured(),
        providerName: this.paymentProviderName || null,
        packages: DTL_TOPUP_PACKAGES,
        orders: orders.slice(0, 20),
        transactions,
      },
    };
  }

  createTopupOrder(userId, { packageId, idempotencyKey }, nowMs = Date.now()) {
    const record = this.usersById.get(userId);
    if (!record) return { status: 401, error: 'Yêu cầu đăng nhập để tạo lệnh nạp xu.' };

    if (!this.isPaymentProviderConfigured()) {
      return {
        status: 503,
        code: 'PAYMENT_PROVIDER_NOT_CONFIGURED',
        error:
          'Cổng thanh toán thực chưa được cấu hình trên máy chủ. Hệ thống không hỗ trợ nạp xu mô phỏng trong bản chạy thật.',
      };
    }

    const pkg = DTL_TOPUP_PACKAGES.find((p) => p.id === packageId && p.available);
    if (!pkg) {
      return { status: 400, error: 'Gói nạp xu không hợp lệ hoặc tạm ngừng cung cấp.' };
    }

    const cleanIdem = typeof idempotencyKey === 'string' && idempotencyKey.trim()
      ? `${userId}:${idempotencyKey.trim()}`
      : null;
    if (cleanIdem && this.orderIdempotency.has(cleanIdem)) {
      const existing = this.topupOrders.get(this.orderIdempotency.get(cleanIdem));
      if (existing) {
        return { status: 200, order: existing, idempotent: true };
      }
    }

    const orderId = `ORD_${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
    const order = {
      orderId,
      userId,
      packageId: pkg.id,
      coins: pkg.coins,
      amountVnd: pkg.priceVnd,
      currency: pkg.currency,
      provider: this.paymentProviderName,
      status: 'pending',
      createdAt: nowMs,
      expiresAt: nowMs + ORDER_TTL_MS,
      paidAt: null,
      providerTxId: null,
    };
    this.topupOrders.set(orderId, order);
    if (cleanIdem) this.orderIdempotency.set(cleanIdem, orderId);
    this.saveToDisk();
    return { status: 201, order };
  }

  cancelTopupOrder(userId, orderId) {
    const order = this.topupOrders.get(orderId);
    if (!order || order.userId !== userId) {
      return { status: 404, error: 'Không tìm thấy đơn nạp xu.' };
    }
    if (order.status !== 'pending') {
      return { status: 409, error: 'Chỉ có thể hủy đơn đang ở trạng thái chờ thanh toán.' };
    }
    order.status = 'cancelled';
    this.saveToDisk();
    return { status: 200, order };
  }

  /**
   * Authoritative payment provider webhook handler.
   * Verifies HMAC-SHA256 signature, amount, currency, order state, and replay protection.
   * Atomically credits coins ONCE per verified transaction — NEVER double credits!
   */
  handlePaymentWebhook(rawBody, signatureHeader, nowMs = Date.now()) {
    if (!this.isPaymentProviderConfigured()) {
      return { status: 503, error: 'Cổng thanh toán chưa được cấu hình.' };
    }
    if (!verifyWebhookSignature(rawBody, signatureHeader, this.paymentWebhookSecret)) {
      return { status: 401, error: 'Chữ ký xác thực giao dịch không hợp lệ.' };
    }

    let payload;
    try {
      payload = JSON.parse(rawBody);
    } catch {
      return { status: 400, error: 'Payload webhook không hợp lệ.' };
    }

    const { orderId, providerTxId, amountVnd, currency, status } = payload ?? {};
    if (!orderId || !providerTxId) {
      return { status: 400, error: 'Thiếu mã đơn hàng hoặc mã giao dịch nhà cung cấp.' };
    }

    const order = this.topupOrders.get(orderId);
    if (!order) {
      return { status: 404, error: 'Không tìm thấy đơn nạp xu.' };
    }

    // Strict replay / duplicate protection (zero double-credit!)
    if (this.processedProviderTxIds.has(providerTxId) || order.status === 'paid') {
      return { status: 200, duplicate: true, order };
    }

    if (order.status === 'pending' && order.expiresAt <= nowMs) {
      order.status = 'expired';
      this.saveToDisk();
      return { status: 409, error: 'Đơn hàng đã hết hạn, từ chối cộng xu.' };
    }

    if (order.status !== 'pending') {
      return { status: 409, error: `Đơn hàng đang ở trạng thái ${order.status}, không thể xác nhận.` };
    }

    if (status === 'failed' || status === 'cancelled') {
      order.status = status;
      this.saveToDisk();
      return { status: 200, order };
    }

    if (status !== 'paid') {
      return { status: 400, error: 'Trạng thái giao dịch không hợp lệ.' };
    }

    // Strict amount & currency mismatch check -> manual review, NO credit!
    if (Number(amountVnd) !== order.amountVnd || String(currency) !== order.currency) {
      order.status = 'manual_review';
      this.saveToDisk();
      return { status: 400, error: 'Số tiền hoặc loại tiền tệ không khớp đơn hàng (chuyển kiểm tra thủ công).' };
    }

    const user = this.usersById.get(order.userId);
    if (!user) {
      return { status: 404, error: 'Tài khoản nhận xu không tồn tại.' };
    }

    // Atomic credit + immutable ledger record
    order.status = 'paid';
    order.paidAt = nowMs;
    order.providerTxId = String(providerTxId);
    this.processedProviderTxIds.add(String(providerTxId));
    user.coins += order.coins;

    const ledgerEntry = {
      txId: `TX_${crypto.randomBytes(6).toString('hex').toUpperCase()}`,
      userId: user.userId,
      orderId: order.orderId,
      providerTxId: String(providerTxId),
      type: 'topup',
      coins: order.coins,
      amountVnd: order.amountVnd,
      currency: order.currency,
      status: 'paid',
      createdAt: nowMs,
    };
    this.ledger.push(ledgerEntry);
    this.saveToDisk();

    return { status: 200, order, ledgerEntry, balance: user.coins };
  }

  // =========================================================================
  // MATCH SCORING, MVP & COIN REWARDS (+5 xu win, +10 xu MVP — IDEMPOTENT)
  // =========================================================================

  /**
   * Authoritative server-side payout for completed online matches.
   * Credits +10 xu to the match MVP and +5 xu to winning teammates ONCE per matchId.
   */
  awardMatchRewards(matchId, entries, nowMs = Date.now()) {
    const cleanMatchId = String(matchId ?? '').trim();
    if (!cleanMatchId || !Array.isArray(entries)) {
      return { ok: false, error: 'Dữ liệu kết quả trận đấu không hợp lệ.' };
    }
    if (this.rewardedMatchIds.has(cleanMatchId)) {
      return { ok: true, duplicate: true, payouts: [] };
    }

    const payouts = [];
    let mvpAssigned = false;

    for (const raw of entries) {
      const publicId = String(raw?.publicId ?? '').trim();
      if (!publicId) continue;
      const user = this.usersByPublicId.get(publicId);
      if (!user) continue;

      const won = Boolean(raw?.won);
      const isMvp = Boolean(raw?.isMvp) && !mvpAssigned;
      if (isMvp) mvpAssigned = true;
      const safeScore = Math.max(0, Math.min(1000, Math.round(Number(raw?.score) || 0)));
      const coins = isMvp ? MATCH_REWARD_COINS.mvp : won ? MATCH_REWARD_COINS.win : 0;

      user.stats = normalizePlayerStats(user.stats);
      user.stats.matchesPlayed += 1;
      if (won) user.stats.wins += 1;
      if (isMvp) user.stats.mvpCount += 1;
      user.stats.totalScore += safeScore;

      if (coins > 0) {
        user.coins += coins;
        this.ledger.push({
          txId: `TX_${crypto.randomBytes(6).toString('hex').toUpperCase()}`,
          userId: user.userId,
          orderId: cleanMatchId,
          type: 'match_reward',
          rewardKind: isMvp ? 'mvp' : 'win',
          coins,
          amountVnd: 0,
          currency: 'xu',
          status: 'completed',
          createdAt: nowMs,
        });
      }

      payouts.push({ publicId, won, isMvp, score: safeScore, coins, balance: user.coins });
    }

    this.rewardedMatchIds.add(cleanMatchId);
    this.saveToDisk();
    return { ok: true, duplicate: false, payouts };
  }

  // =========================================================================
  // SHOP, INVENTORY & ROOMS (ALL AUTHENTICATED)
  // =========================================================================

  buyShopItem(userId, itemId, idempotencyKey) {
    const record = this.usersById.get(userId);
    if (!record) return { status: 401, error: 'Yêu cầu đăng nhập để mua vật phẩm.' };
    if (idempotencyKey && this.purchaseIdempotency.has(`${userId}:${idempotencyKey}`)) {
      return this.purchaseIdempotency.get(`${userId}:${idempotencyKey}`);
    }
    const item = DTL_SHOP_CATALOG.find((i) => i.id === itemId);
    if (!item) return { status: 404, error: 'Vật phẩm không tồn tại.' };
    if (record.owned.includes(item.id)) {
      return { status: 409, error: 'Bạn đã sở hữu vật phẩm này.' };
    }
    if (record.coins < item.price) {
      return { status: 400, error: 'Không đủ xu để mua vật phẩm này.' };
    }
    record.coins -= item.price;
    record.owned.push(item.id);
    this.ledger.push({
      txId: `TX_${crypto.randomBytes(6).toString('hex').toUpperCase()}`,
      userId,
      orderId: item.id,
      type: 'shop_purchase',
      coins: -item.price,
      amountVnd: 0,
      currency: 'xu',
      status: 'completed',
      createdAt: Date.now(),
    });
    this.saveToDisk();
    const res = { status: 200, user: sanitizeUserProfile(record) };
    if (idempotencyKey) {
      this.purchaseIdempotency.set(`${userId}:${idempotencyKey}`, res);
    }
    return res;
  }

  equipCosmetic(userId, { type, itemId }) {
    const record = this.usersById.get(userId);
    if (!record) return { status: 401, error: 'Yêu cầu đăng nhập.' };
    if (type !== 'badge' && type !== 'frame') {
      return { status: 400, error: 'Loại trang bị không hợp lệ.' };
    }
    if (itemId === null) {
      record.equip[type] = null;
      if (type === 'badge') this.syncUserBadgeInRooms(record);
      this.saveToDisk();
      return { status: 200, user: sanitizeUserProfile(record) };
    }
    const item = DTL_SHOP_CATALOG.find((i) => i.id === itemId && i.type === type);
    if (!item || !record.owned.includes(item.id)) {
      return { status: 403, error: 'Bạn chưa sở hữu vật phẩm này.' };
    }
    record.equip[type] = item.id;
    if (type === 'badge') this.syncUserBadgeInRooms(record);
    this.saveToDisk();
    return { status: 200, user: sanitizeUserProfile(record) };
  }

  syncUserBadgeInRooms(record) {
    const nextBadge = record.equip?.badge ?? null;
    for (const room of this.rooms.values()) {
      const member = room.players.find((p) => p.userId === record.userId);
      if (member && member.badge !== nextBadge) {
        member.badge = nextBadge;
        this.onRoomChanged?.(room.code);
      }
    }
  }

  listRooms() {
    return Array.from(this.rooms.values()).map((r) => ({
      code: r.code,
      name: r.name,
      hostName: r.hostName,
      hostPublicId: r.hostPublicId,
      maxPlayers: r.maxPlayers,
      playerCount: r.players.length,
      mode: r.mode,
      isPrivate: r.isPrivate,
      micEnabled: r.micEnabled,
      timings: r.timings,
      createdAt: r.createdAt,
    }));
  }

  /** What a member of the room may see. Never includes the password hash or account ids. */
  roomView(room, viewerId) {
    return {
      code: room.code,
      name: room.name,
      hostName: room.hostName,
      hostPublicId: room.hostPublicId,
      maxPlayers: room.maxPlayers,
      playerCount: room.players.length,
      mode: room.mode,
      mapId: room.mapId ?? ROOM_MAP_IDS[0],
      isPrivate: room.isPrivate,
      micEnabled: room.micEnabled,
      timings: room.timings,
      deck: room.deck,
      matchActive: room.matchActive,
      revision: room.revision,
      isHost: room.hostUserId === viewerId,
    };
  }

  /** Checks the settings of a new room, or of `current` when it is being edited. */
  validateRoomSettings({ name, maxPlayers, deck, isPrivate, password, timings, mapId }, current = null) {
    if (mapId !== undefined && mapId !== null && !ROOM_MAP_IDS.includes(mapId)) {
      return { status: 400, error: 'Bản đồ không hợp lệ.' };
    }
    const cleanName = normalizeDisplayName(name);
    if (Array.from(cleanName).length < 2 || Array.from(cleanName).length > 32) {
      return { status: 400, error: 'Tên phòng phải từ 2–32 ký tự.' };
    }
    const cap = Number(maxPlayers);
    if (!Number.isInteger(cap) || cap < ROOM_PLAYERS.min || cap > ROOM_PLAYERS.max) {
      return { status: 400, error: `Số người tối đa phải từ ${ROOM_PLAYERS.min} đến ${ROOM_PLAYERS.max}.` };
    }
    if (current && cap < current.players.length) {
      return { status: 400, error: `Phòng đang có ${current.players.length} người, không thể giảm xuống ${cap}.` };
    }
    const priv = Boolean(isPrivate);
    const newPassword = String(password ?? '');
    // Editing a room that is already private: an empty field keeps the old password
    const keepPassword = priv && Boolean(current?.passwordHash) && newPassword === '';
    if (priv && !keepPassword && newPassword.length < 4) {
      return { status: 400, error: 'Phòng riêng tư cần mật khẩu ít nhất 4 ký tự.' };
    }
    // No deck means the suggested line-up for however many people play
    const cleanDeck = deck ? normalizeDeck(deck) : null;
    const problem = cleanDeck && deckProblem(cleanDeck, cap);
    if (problem) return { status: 400, error: problem };
    return {
      settings: {
        name: cleanName,
        maxPlayers: cap,
        mode: cleanDeck ? 'Tự chọn vai' : 'Cổ điển',
        mapId: ROOM_MAP_IDS[0],
        deck: cleanDeck,
        isPrivate: priv,
        passwordHash: !priv ? null : keepPassword ? current.passwordHash : hashPassword(newPassword),
        timings: normalizeTimings(timings),
      },
    };
  }

  createRoom(userId, input) {
    const user = this.usersById.get(userId);
    if (!user) return { status: 401, error: 'Yêu cầu đăng nhập.' };
    const checked = this.validateRoomSettings({
      ...input,
      name: input.name || `Làng của ${user.displayName}`,
      maxPlayers: input.maxPlayers ?? ROOM_PLAYERS.max,
    });
    if (checked.error) return checked;
    let code = '';
    do {
      code = `DTL${crypto.randomInt(1000, 9999)}`;
    } while (this.rooms.has(code));

    const room = {
      code,
      ...checked.settings,
      hostUserId: user.userId,
      hostPublicId: user.publicId,
      hostName: user.displayName,
      micEnabled: input.micEnabled !== false,
      players: [
        {
          userId: user.userId,
          publicId: user.publicId,
          displayName: user.displayName,
          character: user.character,
          badge: user.equip?.badge ?? null,
        },
      ],
      createdAt: Date.now(),
      matchActive: false,
      revision: 1,
    };
    this.rooms.set(code, room);
    this.onRoomChanged?.(code);
    return { status: 201, room: this.roomView(room, userId) };
  }

  /** The room, if it exists and the user is in it (and hosts it, when `hostOnly`). */
  findRoomFor(userId, code, hostOnly = false) {
    const room = this.rooms.get(String(code ?? '').trim().toUpperCase());
    if (!room) return { status: 404, error: 'Không tìm thấy mã phòng này.' };
    if (!room.players.some((p) => p.userId === userId)) {
      return { status: 403, error: 'Bạn không ở trong phòng này.' };
    }
    if (hostOnly && room.hostUserId !== userId) {
      return { status: 403, error: 'Chỉ chủ phòng được thay đổi cài đặt.' };
    }
    return { room };
  }

  getRoom(userId, code) {
    const found = this.findRoomFor(userId, code);
    return found.error ? found : { status: 200, room: this.roomView(found.room, userId) };
  }

  updateRoomSettings(userId, code, input) {
    const found = this.findRoomFor(userId, code, true);
    if (found.error) return found;
    const { room } = found;
    if (room.matchActive) {
      return { status: 409, error: 'Trận đấu đang diễn ra, chưa thể đổi cài đặt.' };
    }
    const checked = this.validateRoomSettings(
      {
        name: input.name ?? room.name,
        maxPlayers: input.maxPlayers ?? room.maxPlayers,
        deck: input.deck === undefined ? room.deck : input.deck,
        isPrivate: input.isPrivate ?? room.isPrivate,
        password: input.password,
        mapId: input.mapId,
        timings: input.timings ? { ...room.timings, ...input.timings } : room.timings,
      },
      room
    );
    if (checked.error) return checked;
    Object.assign(room, checked.settings);
    room.revision += 1;
    this.onRoomChanged?.(room.code);
    return { status: 200, room: this.roomView(room, userId) };
  }

  /** `invited`: a checked invitation (server/social.mjs) stands in for the password. */
  joinRoom(userId, code, password = '', { invited = false } = {}) {
    const user = this.usersById.get(userId);
    if (!user) return { status: 401, error: 'Yêu cầu đăng nhập.' };
    const room = this.rooms.get(String(code ?? '').trim().toUpperCase());
    if (!room) return { status: 404, error: 'Không tìm thấy mã phòng này.' };
    if (room.players.some((p) => p.userId === userId)) {
      return { status: 200, room: this.roomView(room, userId) };
    }
    // Someone who left a running match may come back to it; newcomers wait for the lobby
    const returning = Boolean(room.matchPlayerIds?.includes(user.publicId));
    if (room.matchPlayerIds && !returning) {
      return { status: 409, error: 'Trận đấu đang diễn ra. Hãy vào lại khi trận kết thúc.' };
    }
    if (room.players.length >= room.maxPlayers) {
      return { status: 409, error: 'Phòng đã đầy.' };
    }
    if (room.isPrivate && !returning && !invited && !verifyPassword(String(password ?? ''), room.passwordHash)) {
      return { status: 403, error: 'Mật khẩu phòng không đúng.' };
    }
    room.players.push({
      userId: user.userId,
      publicId: user.publicId,
      displayName: user.displayName,
      character: user.character,
      badge: user.equip?.badge ?? null,
    });
    this.onRoomChanged?.(room.code);
    return { status: 200, room: this.roomView(room, userId) };
  }

  leaveRoom(userId, code) {
    const room = this.rooms.get(String(code ?? '').trim().toUpperCase());
    if (!room) return { status: 200, ok: true };
    room.players = room.players.filter((p) => p.userId !== userId);
    if (room.players.length === 0) {
      this.rooms.delete(room.code);
    } else if (room.hostUserId === userId) {
      room.hostUserId = room.players[0].userId;
      room.hostPublicId = room.players[0].publicId;
      room.hostName = room.players[0].displayName;
      room.revision += 1;
    }
    this.onRoomChanged?.(room.code);
    return { status: 200, ok: true };
  }

  /** A match of the room server is over: into the players' history, once. */
  recordMatch(match) {
    return this.social.recordMatch(match);
  }

  searchPublicPlayers(query) {
    const q = String(query ?? '').trim().toLowerCase();
    if (!q) return [];
    const results = [];
    for (const u of this.usersById.values()) {
      if (u.deleted) continue;
      if (
        u.publicId.toLowerCase().includes(q) ||
        u.displayName.toLowerCase().includes(q)
      ) {
        results.push(sanitizePublicPlayerCard(u));
      }
      if (results.length >= 20) break;
    }
    return results;
  }
}

export function sendJson(res, status, data, extraHeaders = {}) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extraHeaders,
  });
  res.end(body);
}

function buildSessionCookie(token, isSecure, clear = false) {
  const parts = [
    `${SESSION_COOKIE_NAME}=${clear ? '' : encodeURIComponent(token)}`,
    'HttpOnly',
    'Path=/',
    'SameSite=Lax',
    clear ? 'Max-Age=0' : `Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`,
  ];
  if (isSecure) parts.push('Secure');
  return parts.join('; ');
}

function readRawBody(req, maxBytes = 16384) {
  return new Promise((resolve, reject) => {
    let total = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error('PAYLOAD_TOO_LARGE'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

export async function readJsonBody(req, maxBytes = 16384) {
  const buf = await readRawBody(req, maxBytes);
  if (buf.length === 0) return {};
  try {
    return JSON.parse(buf.toString('utf8'));
  } catch {
    throw new Error('INVALID_JSON');
  }
}

/**
 * Connect/Node HTTP middleware handling all `/api/*` endpoints for DTL.
 */
export function createDtlApiMiddleware(store) {
  const admin = new AdminApi(store);
  return async (req, res, next) => {
    const rawUrl = req.url || '/';
    const urlObj = new URL(rawUrl, 'http://localhost');
    const pathname = urlObj.pathname;

    if (!pathname.startsWith('/api/')) {
      if (typeof next === 'function') {
        next();
        return;
      }
      sendJson(res, 404, { error: 'Not found' });
      return;
    }

    const method = (req.method || 'GET').toUpperCase();
    const cookies = parseCookies(req.headers.cookie);
    const sessionToken = cookies[SESSION_COOKIE_NAME] || null;
    const isSecure =
      Boolean(req.socket?.encrypted) ||
      String(req.headers['x-forwarded-proto'] || '').toLowerCase() === 'https';
    const clientIp =
      String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() ||
      req.socket?.remoteAddress ||
      'local';

    try {
      // Safe serving of re-encoded WebP avatars (outside public/ executable dir)
      if (method === 'GET' && pathname.startsWith('/api/avatars/')) {
        const fileKey = pathname.slice('/api/avatars/'.length);
        const buf = store.readAvatarFile(fileKey);
        if (!buf) {
          res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('Avatar not found');
          return;
        }
        res.writeHead(200, {
          'Content-Type': 'image/webp',
          'Content-Length': String(buf.length),
          'Cache-Control': 'private, max-age=86400',
          'X-Content-Type-Options': 'nosniff',
          'Content-Security-Policy': "default-src 'none'",
        });
        res.end(buf);
        return;
      }

      if (pathname.startsWith('/api/admin/')) {
        await admin.handle(req, res, { url: urlObj, method, ip: clientIp, isSecure });
        return;
      }

      if (method === 'GET' && pathname === '/api/announcements') {
        sendJson(res, 200, { ok: true, announcements: liveAnnouncements(store) });
        return;
      }

      // Payment provider verified webhook (HMAC-SHA256 authenticated)
      if (method === 'POST' && pathname === '/api/wallet/webhook') {
        const rawBuf = await readRawBody(req, 32768);
        const sig = String(req.headers['x-dtl-signature'] || '');
        const result = store.handlePaymentWebhook(rawBuf.toString('utf8'), sig);
        if (result.error) {
          sendJson(res, result.status, { ok: false, error: result.error });
          return;
        }
        sendJson(res, result.status, { ok: true, ...result });
        return;
      }

      if (method === 'POST' && (pathname === '/api/auth/recover' || pathname === '/api/vouchers/redeem')) {
        if (req.headers.origin && new URL(req.headers.origin).host !== req.headers.host) {
          return sendJson(res, 403, { ok: false, error: 'Yêu cầu từ trang khác bị từ chối.' });
        }
        const body = await readJsonBody(req, 2048);
        if (pathname === '/api/auth/recover') {
          const result = admin.recover(body ?? {}, clientIp);
          return sendJson(res, result.status, { ...result, ok: !result.error });
        }
        const user = store.getUserBySessionToken(sessionToken);
        if (!user) return sendJson(res, 401, { ok: false, error: 'Vui lòng đăng nhập để nhận quà.' });
        const result = store.vouchers.redeem(user, body?.code);
        return sendJson(res, result.status, { ...result, ok: !result.error });
      }

      // Public auth endpoints
      if (method === 'POST' && pathname === '/api/auth/register') {
        const body = await readJsonBody(req);
        const result = store.register(body, clientIp);
        if (result.error) {
          sendJson(res, result.status, { ok: false, error: result.error });
          return;
        }
        sendJson(
          res,
          201,
          { ok: true, authenticated: true, user: result.user },
          { 'Set-Cookie': buildSessionCookie(result.token, isSecure) }
        );
        return;
      }

      if (method === 'POST' && pathname === '/api/auth/login') {
        const body = await readJsonBody(req);
        const result = store.login(body, clientIp);
        if (result.error) {
          sendJson(res, result.status, { ok: false, error: result.error });
          return;
        }
        sendJson(
          res,
          200,
          { ok: true, authenticated: true, user: result.user },
          { 'Set-Cookie': buildSessionCookie(result.token, isSecure) }
        );
        return;
      }

      if (method === 'POST' && pathname === '/api/auth/logout') {
        store.revokeSession(sessionToken);
        sendJson(
          res,
          200,
          { ok: true, authenticated: false },
          { 'Set-Cookie': buildSessionCookie('', isSecure, true) }
        );
        return;
      }

      if (method === 'GET' && pathname === '/api/auth/me') {
        const user = store.getUserBySessionToken(sessionToken);
        if (!user) {
          sendJson(res, 401, { ok: false, authenticated: false, error: 'Chưa đăng nhập.' });
          return;
        }
        sendJson(res, 200, { ok: true, authenticated: true, user: sanitizeUserProfile(user) });
        return;
      }

      // Explicitly reject any legacy guest endpoints — ZERO guest accounts allowed!
      if (pathname.startsWith('/api/auth/guest')) {
        sendJson(res, 403, { ok: false, error: 'Chế độ khách / chơi thử đã bị tắt.' });
        return;
      }

      // All remaining endpoints STRICTLY require authenticated session!
      const authedUser = store.getUserBySessionToken(sessionToken);
      if (!authedUser) {
        sendJson(res, 401, { ok: false, error: 'Vui lòng đăng nhập tài khoản DTL để tiếp tục.' });
        return;
      }

      if (method === 'PATCH' && pathname === '/api/profile') {
        const body = await readJsonBody(req);
        const result = store.updateProfile(authedUser.userId, body);
        if (result.error) {
          sendJson(res, result.status, { ok: false, error: result.error });
          return;
        }
        sendJson(res, 200, { ok: true, user: result.user });
        return;
      }

      if (method === 'POST' && pathname === '/api/profile/avatar-upload') {
        const rawBuf = await readRawBody(req, MAX_AVATAR_BYTES + 1024);
        const result = await store.uploadAvatarImage(authedUser.userId, rawBuf, clientIp);
        if (result.error) {
          sendJson(res, result.status, { ok: false, error: result.error });
          return;
        }
        sendJson(res, result.status, { ok: true, avatar: result.avatar });
        return;
      }

      if (method === 'GET' && pathname === '/api/wallet') {
        const result = store.getWalletSummary(authedUser.userId);
        if (result.error) {
          sendJson(res, result.status, { ok: false, error: result.error });
          return;
        }
        sendJson(res, 200, { ok: true, wallet: result.wallet });
        return;
      }

      if (method === 'POST' && pathname === '/api/wallet/orders') {
        const body = await readJsonBody(req);
        const result = store.createTopupOrder(authedUser.userId, body);
        if (result.error) {
          sendJson(res, result.status, { ok: false, code: result.code, error: result.error });
          return;
        }
        sendJson(res, result.status, { ok: true, order: result.order, idempotent: Boolean(result.idempotent) });
        return;
      }

      if (method === 'POST' && pathname.startsWith('/api/wallet/orders/') && pathname.endsWith('/cancel')) {
        const orderId = pathname.slice('/api/wallet/orders/'.length, -'/cancel'.length);
        const result = store.cancelTopupOrder(authedUser.userId, orderId);
        if (result.error) {
          sendJson(res, result.status, { ok: false, error: result.error });
          return;
        }
        sendJson(res, 200, { ok: true, order: result.order });
        return;
      }

      if (method === 'GET' && pathname === '/api/shop/catalog') {
        sendJson(res, 200, { ok: true, catalog: DTL_SHOP_CATALOG, balance: authedUser.coins });
        return;
      }

      if (method === 'POST' && pathname === '/api/shop/buy') {
        const body = await readJsonBody(req);
        const result = store.buyShopItem(authedUser.userId, body.itemId, body.idempotencyKey);
        if (result.error) {
          sendJson(res, result.status, { ok: false, error: result.error });
          return;
        }
        sendJson(res, 200, { ok: true, user: result.user });
        return;
      }

      if (method === 'POST' && pathname === '/api/inventory/equip') {
        const body = await readJsonBody(req);
        const result = store.equipCosmetic(authedUser.userId, body);
        if (result.error) {
          sendJson(res, result.status, { ok: false, error: result.error });
          return;
        }
        sendJson(res, 200, { ok: true, user: result.user });
        return;
      }

      if (method === 'GET' && pathname === '/api/rooms') {
        sendJson(res, 200, { ok: true, rooms: store.listRooms() });
        return;
      }

      if (method === 'POST' && pathname === '/api/rooms') {
        const body = await readJsonBody(req);
        const result = store.createRoom(authedUser.userId, body);
        if (result.error) {
          sendJson(res, result.status, { ok: false, error: result.error });
          return;
        }
        sendJson(res, result.status, { ok: true, room: result.room });
        return;
      }

      if (method === 'POST' && pathname.startsWith('/api/rooms/') && pathname.endsWith('/join')) {
        const code = pathname.slice('/api/rooms/'.length, -'/join'.length);
        const body = await readJsonBody(req);
        const result = store.joinRoom(authedUser.userId, code, body.password);
        if (result.error) {
          sendJson(res, result.status, { ok: false, error: result.error });
          return;
        }
        sendJson(res, 200, { ok: true, room: result.room });
        return;
      }

      if (method === 'POST' && pathname.startsWith('/api/rooms/') && pathname.endsWith('/leave')) {
        const code = pathname.slice('/api/rooms/'.length, -'/leave'.length);
        store.leaveRoom(authedUser.userId, code);
        sendJson(res, 200, { ok: true });
        return;
      }

      const roomPath = /^\/api\/rooms\/([^/]+)$/.exec(pathname);
      if (roomPath) {
        const [, code] = roomPath;
        let result = null;
        if (method === 'GET') {
          result = store.getRoom(authedUser.userId, code);
        } else if (method === 'PATCH') {
          result = store.updateRoomSettings(authedUser.userId, code, await readJsonBody(req));
        }
        if (result) {
          if (result.error) sendJson(res, result.status, { ok: false, error: result.error });
          else sendJson(res, 200, { ok: true, room: result.room });
          return;
        }
      }

      const social = await store.social.route(authedUser, method, pathname, urlObj.searchParams, () => readJsonBody(req, 4096));
      if (social) {
        sendJson(res, social.status, { ok: !social.error, ...social });
        return;
      }

      sendJson(res, 404, { ok: false, error: 'API endpoint không tồn tại.' });
    } catch (err) {
      if (err?.message === 'INVALID_JSON') {
        sendJson(res, 400, { ok: false, error: 'Dữ liệu gửi lên không đúng định dạng JSON.' });
        return;
      }
      if (err?.message === 'PAYLOAD_TOO_LARGE') {
        sendJson(res, 413, { ok: false, error: 'Dữ liệu gửi lên vượt quá giới hạn tối đa (5 MB).' });
        return;
      }
      sendJson(res, 500, { ok: false, error: 'Lỗi máy chủ nội bộ.' });
    }
  };
}
