import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
// @ts-expect-error plain JavaScript server module
import { DtlAuthStore, createDtlApiMiddleware } from '../server/dtlAuthCore.mjs';

const PASSWORD = 'matkhau-test';
let dir: string;
let store: any;
let server: http.Server;
let base: string;

const open = async (adminIds = 'DTL-100001') => {
  store = new DtlAuthStore({ persistPath: path.join(dir, 'store.json'), adminIds });
  server = http.createServer(createDtlApiMiddleware(store));
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as any).port}`;
};
const close = () => new Promise((r) => {
  server.closeAllConnections();
  server.close(r);
});
async function call(method: string, url: string, cookie = '', body?: unknown, headers: Record<string, string> = {}) {
  const res = await fetch(`${base}/api/${url}`, {
    method, headers: { 'Content-Type': 'application/json', Cookie: cookie, ...headers }, ...(body !== undefined && { body: JSON.stringify(body) }),
  });
  const set = res.headers.get('set-cookie') ?? '';
  return { status: res.status, data: (await res.json()) as any, set, cookie: set.split(';')[0] };
}
const signUp = async (name: string) => {
  const r = await call('POST', 'auth/register', '', { displayName: name, email: `${name}@example.com`, password: PASSWORD });
  return { cookie: r.cookie, id: r.data.user.publicId as string };
};
const signIn = async (name = 'chu') => (await call('POST', 'admin/login', '', { email: `${name}@example.com`, password: PASSWORD })).cookie;

let boss: { cookie: string; id: string };
let player: { cookie: string; id: string };
beforeEach(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dtl-admin-'));
  await open();
  boss = await signUp('chu');
  player = await signUp('khach');
});
afterEach(async () => {
  await close();
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('Admin access', () => {
  it('refuses players, game sessions, strangers and other sites on every address', async () => {
    const urls: [string, string][] = [
      ['GET', 'vouchers'], ['POST', 'vouchers'], ['PATCH', 'vouchers/TEST'], ['GET', 'me'], ['GET', 'stats'], ['GET', 'players'], ['GET', `players/${player.id}`], ['GET', 'orders'], ['GET', 'announcements'], ['GET', 'rooms'], ['GET', 'log'],
      ['POST', `players/${player.id}/coins`], ['POST', `players/${player.id}/ban`], ['POST', 'announcements'], ['DELETE', 'announcements/x'], ['POST', 'orders/x/approve'],
    ];
    for (const [method, url] of urls) {
      // The administrator's own game session is not enough either
      for (const cookie of ['', player.cookie, boss.cookie, 'dtl_admin=abc']) {
        expect((await call(method, `admin/${url}`, cookie, method === 'GET' ? undefined : {})).status, `${method} ${url}`).toBe(401);
      }
    }
    expect((await call('POST', 'admin/login', '', { email: 'khach@example.com', password: PASSWORD })).status).toBe(401);
    expect((await call('POST', 'admin/login', '', { email: 'chu@example.com', password: 'sai-mat-khau' })).status).toBe(401);
    const admin = await signIn();
    expect((await call('POST', `admin/players/${player.id}/coins`, admin, { amount: 5, reason: 'thử', requestId: 'a' }, { Origin: 'https://evil.example' })).status).toBe(403);
    expect(store.usersByPublicId.get(player.id).coins).toBe(1500);
  });

  it('signs in with a strict cookie, signs out, and expires', async () => {
    const login = await call('POST', 'admin/login', '', { email: 'chu@example.com', password: PASSWORD });
    expect(login.set).toMatch(/HttpOnly.*Path=\/api\/admin.*SameSite=Strict/);
    expect(JSON.stringify(login.data)).not.toContain(login.cookie.split('=')[1]);
    expect((await call('GET', 'admin/me', login.cookie)).status).toBe(200);
    await call('POST', 'admin/logout', login.cookie, {});
    expect((await call('GET', 'admin/me', login.cookie)).status).toBe(401);

    const again = await signIn();
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 3 * 3600_000);
    expect((await call('GET', 'admin/me', again)).status).toBe(401);
    vi.restoreAllMocks();
  });

  it('has no administrator unless the server names one', async () => {
    await close();
    await open('');
    expect((await call('POST', 'admin/login', '', { email: 'chu@example.com', password: PASSWORD })).status).toBe(503);
  });
});

describe('Admin work', () => {
  it('publishes notices to players only when they are live, and keeps them after a restart', async () => {
    const admin = await signIn();
    const now = Date.now();
    const add = (body: object) => call('POST', 'admin/announcements', admin, { title: 'Cập nhật', body: 'Nội dung', ...body });
    const first = await add({ title: 'Đang hiện' });
    await add({ title: 'Hẹn giờ', startsAt: now + 60_000 });
    await add({ title: 'Hết hạn', startsAt: now - 9000, endsAt: now - 5000 });
    await add({ title: 'Đang tắt', active: false });
    await add({ title: 'Ghim', pinned: true });
    for (const bad of [{ title: 'x' }, { body: '' }, { body: 'a'.repeat(2001) }, { level: 'hack' }, { startsAt: 'mai' }, { startsAt: 9, endsAt: 8 }]) {
      expect((await add(bad)).status).toBe(400);
    }
    const seen = async () => (await call('GET', 'announcements')).data.announcements;
    expect((await seen()).map((a: any) => a.title)).toEqual(['Ghim', 'Đang hiện']);
    expect(JSON.stringify(await seen())).not.toContain('DTL-100001');

    const id = first.data.announcement.id;
    await call('PATCH', `admin/announcements/${id}`, admin, { active: false });
    expect((await seen()).map((a: any) => a.title)).toEqual(['Ghim']);
    await close();
    await open();
    expect(store.announcements).toHaveLength(5);
    expect(store.adminLog.length).toBeGreaterThan(5);
    expect((await call('DELETE', `admin/announcements/${id}`, await signIn())).status).toBe(200);
    expect(store.announcements).toHaveLength(4);
  });

  it('credits a bank transfer exactly once and counts it as income', async () => {
    const admin = await signIn();
    const topup = (body: object) => call('POST', `admin/players/${player.id}/topup`, admin, { coins: 550, amountVnd: 50_000, reference: 'FT2212001', ...body });
    const both = await Promise.all([topup({}), topup({})]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
    for (const bad of [{ reference: '' }, { reference: '<b>x</b>' }, { coins: 1.5, reference: 'FT2' }, { coins: -5, reference: 'FT22' }, { amountVnd: 0, reference: 'FT23' }]) {
      expect((await topup(bad)).status).toBe(400);
    }
    expect(store.usersByPublicId.get(player.id).coins).toBe(2050);
    expect((await call('GET', 'admin/stats', admin)).data.stats).toMatchObject({ revenueToday: 50_000, revenueTotal: 50_000 });
    // The player sees the money, not who handled it
    const wallet = (await call('GET', 'wallet', player.cookie)).data.wallet;
    expect(wallet.transactions[0]).toMatchObject({ type: 'topup', coins: 550 });
    expect(JSON.stringify(wallet)).not.toContain(boss.id);
  });

  it('approves a waiting or late order once, and never a rejected one', async () => {
    store.paymentWebhookSecret = 's';
    store.paymentProviderName = 'bank';
    const admin = await signIn();
    const order = () => store.createTopupOrder(store.usersByPublicId.get(player.id).userId, { packageId: 'small' }, Date.now() - 3600_000).order.orderId;
    const [a, b] = [order(), order()];
    const act = (id: string, what: string, body: object) => call('POST', `admin/orders/${id}/${what}`, admin, body).then((r) => r.status);
    expect((await call('GET', 'admin/orders?status=expired', admin)).data.total).toBe(2);
    expect(await act(a, 'approve', { reference: 'FT01' })).toBe(200);
    expect(await act(a, 'approve', { reference: 'FT02' })).toBe(409);
    expect(await act(b, 'approve', { reference: 'FT01' })).toBe(409);
    expect(await act(b, 'reject', { reason: 'Không nhận được tiền' })).toBe(200);
    expect(await act(b, 'approve', { reference: 'FT03' })).toBe(409);
    expect(store.usersByPublicId.get(player.id).coins).toBe(1600);
  });

  it('changes coins once per request, never below zero, and writes it down', async () => {
    const admin = await signIn();
    const coins = (body: object) => call('POST', `admin/players/${player.id}/coins`, admin, { amount: 100, reason: 'Quà sự kiện', requestId: 'r1', ...body }).then((r) => r.status);
    expect(await coins({})).toBe(200);
    expect(await coins({})).toBe(409);
    expect(await coins({ amount: -5000, requestId: 'r2' })).toBe(400);
    expect(await coins({ reason: '', requestId: 'r3' })).toBe(400);
    expect(store.usersByPublicId.get(player.id).coins).toBe(1600);
    const log = (await call('GET', 'admin/log', admin)).data.items;
    expect(log[0]).toMatchObject({ action: 'coins', adminId: boss.id, detail: '+100 xu: Quà sự kiện' });
    expect(JSON.stringify((await call('GET', 'wallet', player.cookie)).data)).not.toContain('Quà sự kiện');
  });

  it('locks a player out at once, says why, and lets them back when it ends', async () => {
    const admin = await signIn();
    const { room } = (await call('POST', 'rooms', player.cookie, { name: 'Phòng thử' })).data;
    expect((await call('POST', `admin/players/${player.id}/ban`, admin, { days: 1, reason: 'Chửi bậy' })).status).toBe(200);
    expect(store.rooms.has(room.code)).toBe(false);
    expect((await call('GET', 'auth/me', player.cookie)).status).toBe(401);
    const login = () => call('POST', 'auth/login', '', { email: 'khach@example.com', password: PASSWORD });
    const refused = await login();
    expect(refused.status).toBe(403);
    expect(refused.data.error).toContain('Chửi bậy');
    // A wrong password does not reveal the lock
    expect((await call('POST', 'auth/login', '', { email: 'khach@example.com', password: 'sai' })).status).toBe(401);
    store.usersByPublicId.get(player.id).ban.until = Date.now() - 1;
    expect((await login()).status).toBe(200);
    expect((await call('POST', `admin/players/${boss.id}/ban`, admin, { days: 0, reason: 'tự khoá' })).status).toBe(403);
  });

  it('issues a single-use code and only signs the player out on redemption', async () => {
    const admin = await signIn();
    const issue = () => call('POST', `admin/players/${player.id}/reset-password`, admin, {});
    const recover = (code: string, email = 'khach@example.com') => call('POST', 'auth/recover', '', { code, email, password: 'new-password' });
    const old = (await issue()).data.code;
    const { code, password } = (await issue()).data;
    expect(password).toBeUndefined();
    expect(code).toHaveLength(39);
    expect((await recover(old)).status).toBe(400);
    expect((await recover(code, 'chu@example.com')).status).toBe(400);
    expect((await call('GET', 'auth/me', player.cookie)).status).toBe(200);
    expect((await call('POST', `admin/players/${boss.id}/reset-password`, admin, {})).status).toBe(403);
    expect(fs.readFileSync(store.persistPath, 'utf8')).not.toContain(code);
    expect(JSON.stringify((await call('GET', `admin/players/${player.id}`, admin)).data)).not.toContain(code);
    await close();
    await open();
    expect((await recover(code)).status).toBe(200);
    expect((await recover(code)).status).toBe(400);
    expect((await call('GET', 'auth/me', player.cookie)).status).toBe(401);
    expect((await call('POST', 'auth/login', '', { email: 'khach@example.com', password: PASSWORD })).status).toBe(401);
    expect((await call('POST', 'auth/login', '', { email: 'khach@example.com', password: 'new-password' })).status).toBe(200);
  });

  it('expires and cancels reset codes, protects admins, preserves banned status and wallet through restoration', async () => {
    const admin = await signIn();
    const act = (action: string, body = {}, id = player.id) => call('POST', `admin/players/${id}/${action}`, admin, body);
    const recover = (code: string) => call('POST', 'auth/recover', '', { code, email: 'khach@example.com', password: 'new-password' });
    const first = (await act('reset-password')).data;
    store.usersByPublicId.get(player.id).recovery.expiresAt = Date.now() - 1;
    expect((await recover(first.code)).status).toBe(400);
    const second = (await act('reset-password')).data;
    await act('cancel-reset');
    expect((await recover(second.code)).status).toBe(400);
    expect((await act('delete', { confirmId: boss.id, reason: 'thử' }, boss.id)).status).toBe(403);
    expect((await act('delete', { reason: 'thử' })).status).toBe(400);
    await act('coins', { amount: 100, reason: 'Tặng xu', requestId: 'gift' });
    await act('ban', { days: 1, reason: 'Vi phạm' });
    expect((await act('delete', { confirmId: player.id, reason: 'Tài khoản trùng' })).status).toBe(200);
    expect((await call('GET', 'admin/players', admin)).data.total).toBe(1);
    expect((await call('GET', 'admin/players?filter=deleted', admin)).data.items[0].publicId).toBe(player.id);
    expect(store.searchPublicPlayers(player.id)).toHaveLength(0);
    expect((await act('coins', { amount: 20, reason: 'Quà', requestId: 'abc' })).status).toBe(409);
    await close();
    await open();
    const login = () => call('POST', 'auth/login', '', { email: 'khach@example.com', password: PASSWORD });
    expect((await login()).status).toBe(403);
    const restored = await call('POST', `admin/players/${player.id}/restore`, await signIn(), {});
    expect(restored.data.player.coins).toBe(1600);
    expect(restored.data.player.ban.reason).toBe('Vi phạm');
    expect((await login()).status).toBe(403);
  });

  it('enforces voucher quota, wallet integrity and duplicate protection after restart', async () => {
    const admin = await signIn();
    const create = (body: object) => call('POST', 'admin/vouchers', admin, { code: 'LangDTL', coins: 80, limit: 1, ...body });
    const redeem = (cookie: string, code = ' langdtl ') => call('POST', 'vouchers/redeem', cookie, { code, coins: 100000 });
    for (const bad of [{coins: -1}, {coins: 0}, {limit: 0}, {endsAt: 1}, {itemId: 'unknown'}, {code: '<XSS>'}]) expect((await create(bad)).status).toBe(400);
    expect((await create({})).status).toBe(200);
    expect((await create({code: 'LANGDTL'})).status).toBe(409);
    expect((await redeem('')).status).toBe(401);
    await call('PATCH', 'admin/vouchers/LANGDTL', admin, {active:false});
    expect((await redeem(player.cookie)).status).toBe(409);
    await call('PATCH', 'admin/vouchers/LANGDTL', admin, {active:true});
    vi.spyOn(store,'saveToDisk').mockImplementationOnce(() => { throw Error('disk'); });
    expect((await redeem(player.cookie)).status).toBe(500);
    expect(store.ledger).toHaveLength(0);
    const both = await Promise.all([redeem(player.cookie), redeem(player.cookie)]);
    expect(both.map(r => r.status).sort()).toEqual([200, 409]);
    expect((await redeem(boss.cookie)).status).toBe(409);
    expect((await create({code: 'MOON', coins: 0, itemId: 'moon', limit: 5})).status).toBe(200);
    expect((await redeem(player.cookie, 'MOON')).data.user.owned).toContain('moon');
    await close();
    await open();
    expect((await redeem(player.cookie, 'MOON')).status).toBe(409);
    expect((await redeem(boss.cookie)).status).toBe(409);
    expect((await call('GET','wallet',player.cookie)).data.wallet).toMatchObject({balance:1580});
    expect(store.ledger).toHaveLength(2);
    expect((await call('GET','admin/stats',await signIn())).data.stats.revenueTotal).toBe(0);
  });

  it('renames and closes rooms', async () => {
    const admin = await signIn();
    const back = await call('POST', 'auth/login', '', { email: 'khach@example.com', password: PASSWORD });
    expect(back.status).toBe(200);
    expect((await call('POST', `admin/players/${player.id}/rename`, admin, { displayName: 'Tên Mới' })).data.player.displayName).toBe('Tên Mới');
    const { room } = (await call('POST', 'rooms', back.cookie, { name: 'Phòng thử' })).data;
    expect((await call('GET', 'admin/rooms', admin)).data.items[0].players[0].displayName).toBe('Tên Mới');
    expect((await call('POST', `admin/rooms/${room.code}/close`, admin, {})).status).toBe(200);
    expect(store.rooms.size).toBe(0);
    const all = JSON.stringify([(await call('GET', 'admin/players', admin)).data, (await call('GET', `admin/players/${player.id}`, admin)).data]);
    expect(all).not.toMatch(/passwordHash|token/);
  });

  it('keeps a damaged account file instead of erasing it', async () => {
    const file = path.join(dir, 'store.json');
    fs.writeFileSync(file, '{"users": [');
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    new DtlAuthStore({ persistPath: file });
    quiet.mockRestore();
    const kept = fs.readdirSync(dir).find((f) => f.includes('.hong-'))!;
    expect(fs.readFileSync(path.join(dir, kept), 'utf8')).toBe('{"users": [');
  });
});
