import crypto from 'node:crypto';
import { DTL_SHOP_CATALOG, sanitizeUserProfile } from './dtlAuthCore.mjs';

const fail = (status, error) => ({ status, error });
const normalize = (s) => typeof s === 'string' ? s.trim().toUpperCase() : '';
const itemOf = (id) => DTL_SHOP_CATALOG.find((item) => item.id === id);
const rewardName = (v) => v.itemId ? itemOf(v.itemId)?.name ?? 'Vật phẩm đã gỡ' : v.coins.toLocaleString('vi-VN') + ' xu';

function state(v, now) {
  if (!v.active) return 'paused';
  if (v.endsAt && v.endsAt <= now) return 'expired';
  if (v.used >= v.limit) return 'full';
  return 'active';
}

// Claims and wallet movements share the same durable record. Rebuild only the lookup index at startup.
export class Vouchers {
  constructor(store) {
    this.store = store;
    this.codes = new Map();
    this.claims = new Set();
  }

  load(rows) {
    for (const v of rows ?? []) this.codes.set(v.code, { ...v, used: 0 });
    const byId = new Map(Array.from(this.codes.values(), (v) => [v.id, v]));
    for (const tx of this.store.ledger) {
      if (tx.type !== 'voucher') continue;
      const v = byId.get(tx.orderId);
      if (!v) continue;
      this.claims.add(v.id + '/' + tx.userId);
      v.used++;
    }
  }

  list(query, now) {
    const q = normalize(query.get('q'));
    const rows = [...this.codes.values()].reverse().filter((v) => v.code.includes(q));
    return rows.map((v) => ({ ...v, state: state(v, now), reward: rewardName(v) }));
  }

  change(rawCode, body, now) {
    let v;
    if (rawCode) {
      v = this.codes.get(rawCode);
      if (!v) return fail(404, 'Không tìm thấy voucher.');
      if (typeof body.active !== 'boolean') return fail(400, 'Trạng thái không hợp lệ.');
      v.active = body.active;
    } else {
      const code = normalize(body.code);
      if (!/^[A-Z0-9][A-Z0-9_-]{3,31}$/.test(code)) return fail(400, 'Mã gồm 4–32 ký tự A–Z, số, dấu gạch ngang hoặc gạch dưới. Bắt đầu bằng chữ hoặc số.');
      if (this.codes.has(code)) return fail(409, 'Mã này đã tồn tại.');
      const { coins = 0, itemId = null, limit, endsAt = null } = body;
      if (!Number.isSafeInteger(limit) || limit < 1 || limit > 1_000_000) return fail(400, 'Số lượt phải từ 1 đến 1.000.000.');
      if (endsAt !== null && (!Number.isSafeInteger(endsAt) || endsAt <= now || endsAt > 8640000000000000)) return fail(400, 'Hạn dùng phải ở trong tương lai.');
      if (itemId !== null ? (!itemOf(itemId) || coins !== 0) : (!Number.isSafeInteger(coins) || coins < 1 || coins > 10_000_000)) {
        return fail(400, 'Chọn một vật phẩm hoặc nhập 1–10.000.000 xu.');
      }
      v = { id: 'VC_' + crypto.randomBytes(10).toString('hex'), code, coins, itemId, limit, endsAt, active: true, createdAt: now, used: 0 };
      this.codes.set(code, v);
    }
    return { status: 200, voucher: { ...v, state: state(v, now), reward: rewardName(v) } };
  }

  redeem(user, code, now = Date.now()) {
    const store = this.store;
    if (!store.checkRateLimit('voucher:' + user.userId, now)) return fail(429, 'Bạn đã thử nhiều lần. Hãy đợi vài phút.');
    const v = this.codes.get(normalize(code));
    if (!v) return fail(404, 'Mã voucher không đúng.');
    const claim = v.id + '/' + user.userId;
    if (this.claims.has(claim)) return fail(409, 'Bạn đã nhận quà từ mã này.');
    if (state(v, now) !== 'active') return fail(409, 'Voucher đã hết hạn, hết lượt hoặc đang tạm dừng.');
    if (v.itemId && !itemOf(v.itemId)) return fail(409, 'Vật phẩm không còn trong cửa hàng.');
    if (v.itemId && user.owned.includes(v.itemId)) return fail(409, 'Bạn đã sở hữu vật phẩm này. Mã vẫn còn lượt.');
    if (!Number.isSafeInteger(user.coins + v.coins)) return fail(409, 'Số dư vượt giới hạn.');
    const tx = {
      txId: 'TX_' + crypto.randomBytes(10).toString('hex'), userId: user.userId, orderId: v.id,
      type: 'voucher', itemId: v.itemId, itemName: itemOf(v.itemId)?.name, coins: v.coins, amountVnd: 0, currency: 'xu',
      status: 'completed', createdAt: now, note: v.code,
    };
    // No await between checking the quota and committing the single-process store.
    this.claims.add(claim);
    v.used++;
    user.coins += v.coins;
    if (v.itemId) user.owned.push(v.itemId);
    store.ledger.push(tx);
    try {
      store.saveToDisk(true);
    } catch (err) {
      store.ledger.pop();
      if (v.itemId) user.owned.pop();
      user.coins -= v.coins;
      v.used--;
      this.claims.delete(claim);
      throw err;
    }
    return { status: 200, user: sanitizeUserProfile(user), reward: rewardName(v) };
  }
}
