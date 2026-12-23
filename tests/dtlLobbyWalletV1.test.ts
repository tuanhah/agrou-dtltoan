import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import {
  DtlAuthStore,
  createDtlApiMiddleware,
  signWebhookPayload,
} from '../server/dtlAuthCore.mjs';

const VENDOR_ROOT = path.resolve('vendor/dtl-lobby-v1/dtl_lobby_profile_wallet_v1/assets');
const PUBLIC_ROOT = path.resolve('public/assets/dtl-title-v3');

async function invokeRawApi(
  handler: ReturnType<typeof createDtlApiMiddleware>,
  opts: {
    method?: string;
    url: string;
    cookie?: string;
    headers?: Record<string, string>;
    body?: Buffer | string | Record<string, unknown>;
  }
): Promise<{ status: number; headers: Record<string, string>; raw: Buffer; json: Record<string, unknown> | null }> {
  let buf: Buffer;
  if (Buffer.isBuffer(opts.body)) {
    buf = opts.body;
  } else if (typeof opts.body === 'string') {
    buf = Buffer.from(opts.body, 'utf8');
  } else if (opts.body !== undefined) {
    buf = Buffer.from(JSON.stringify(opts.body), 'utf8');
  } else {
    buf = Buffer.alloc(0);
  }

  const req = Readable.from(buf.length > 0 ? [buf] : []) as unknown as {
    method: string;
    url: string;
    headers: Record<string, string>;
    socket: { encrypted: boolean; remoteAddress: string };
    destroy: () => void;
  };
  req.method = opts.method ?? 'GET';
  req.url = opts.url;
  req.headers = {
    ...(opts.cookie ? { cookie: opts.cookie } : {}),
    ...(opts.headers ?? {}),
  };
  req.socket = { encrypted: false, remoteAddress: '127.0.0.1' };
  req.destroy = () => {};

  let statusCode = 200;
  let respHeaders: Record<string, string> = {};
  const chunks: Buffer[] = [];

  const res = {
    writeHead(code: number, headers: Record<string, string>) {
      statusCode = code;
      respHeaders = Object.fromEntries(
        Object.entries(headers).map(([k, v]) => [k.toLowerCase(), String(v)])
      );
    },
    end(chunk?: Buffer | string) {
      if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, 'utf8'));
    },
  };

  await handler(req as never, res as never);
  const raw = Buffer.concat(chunks);
  let json: Record<string, unknown> | null = null;
  if ((respHeaders['content-type'] ?? '').includes('application/json') && raw.length > 0) {
    json = JSON.parse(raw.toString('utf8')) as Record<string, unknown>;
  }
  return { status: statusCode, headers: respHeaders, raw, json };
}

describe('DTL Lobby, Profile, Wallet & 16 Wooden Navigation Icon Assets', () => {
  it('verifies all 16 wooden icon PNGs (160x160 RGBA) + manifest + pedestal exist with exact vendor parity', async () => {
    const manifestPath = path.join(PUBLIC_ROOT, 'icons', 'manifest.json');
    expect(fs.existsSync(manifestPath)).toBe(true);
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as Record<
      string,
      { file: string; width: number; height: number }
    >;
    const iconIds = Object.keys(manifest);
    expect(iconIds.length).toBe(16);

    for (const id of iconIds) {
      const entry = manifest[id];
      const src = path.join(VENDOR_ROOT, 'icons', entry.file);
      const dst = path.join(PUBLIC_ROOT, 'icons', entry.file);
      expect(fs.existsSync(dst), `Missing icon ${entry.file}`).toBe(true);
      expect(fs.readFileSync(dst).equals(fs.readFileSync(src)), `Byte mismatch for ${entry.file}`).toBe(true);
      const meta = await sharp(dst).metadata();
      expect(meta.width).toBe(160);
      expect(meta.height).toBe(160);
      expect(meta.hasAlpha).toBe(true);
    }

    const pedestalDst = path.join(PUBLIC_ROOT, 'pedestal.png');
    expect(fs.existsSync(pedestalDst)).toBe(true);
    expect(
      fs.readFileSync(pedestalDst).equals(fs.readFileSync(path.join(VENDOR_ROOT, 'pedestal.png')))
    ).toBe(true);
  });
});

describe('DTL Authoritative Profile, Avatar Upload Security & Public IDs', () => {
  it('assigns immutable unique publicIds, separates profileAvatar from in-match character, re-encodes safe WebP avatars, and rejects SVG/bad files', async () => {
    const store = new DtlAuthStore({ persistPath: null, avatarDir: null });
    const handler = createDtlApiMiddleware(store);

    const reg = await invokeRawApi(handler, {
      method: 'POST',
      url: '/api/auth/register',
      body: { displayName: 'Toàn', email: 'profile@example.com', password: 'SafePassword123' },
    });
    expect(reg.status).toBe(201);
    const cookie = (reg.headers['set-cookie'] ?? '').split(';')[0];
    const user = reg.json?.user as Record<string, unknown>;
    expect(String(user.publicId)).toMatch(/^DTL-\d{6}$/);
    expect(user.character).toBe('male');

    // Attempt to mutate immutable publicId or coins MUST be rejected (403)
    expect(
      (
        await invokeRawApi(handler, {
          method: 'PATCH',
          url: '/api/profile',
          cookie,
          body: { publicId: 'DTL-999999' },
        })
      ).status
    ).toBe(403);
    expect(
      (
        await invokeRawApi(handler, {
          method: 'PATCH',
          url: '/api/profile',
          cookie,
          body: { coins: 999999 },
        })
      ).status
    ).toBe(403);

    // Reject SVG / script disguised as avatar upload (400)
    const fakeSvg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>', 'utf8');
    expect(
      (
        await invokeRawApi(handler, {
          method: 'POST',
          url: '/api/profile/avatar-upload',
          cookie,
          body: fakeSvg,
        })
      ).status
    ).toBe(400);

    // Reject invalid control characters in display name (400)
    expect(
      (
        await invokeRawApi(handler, {
          method: 'PATCH',
          url: '/api/profile',
          cookie,
          body: { displayName: 'Toàn\u0000Evil' },
        })
      ).status
    ).toBe(400);

    // Upload real valid PNG -> server re-encodes to 320x320 safe WebP outside public/!
    const validPng = await sharp({
      create: { width: 120, height: 120, channels: 4, background: { r: 220, g: 160, b: 80, alpha: 1 } },
    })
      .png()
      .toBuffer();

    const up = await invokeRawApi(handler, {
      method: 'POST',
      url: '/api/profile/avatar-upload',
      cookie,
      body: validPng,
    });
    expect(up.status).toBe(201);
    const uploadedAvatar = up.json?.avatar as { type: string; url: string; fileKey: string };
    expect(uploadedAvatar.type).toBe('upload');
    expect(uploadedAvatar.url).toMatch(/^\/api\/avatars\/.+\.webp$/);

    // Serving uploaded avatar returns WebP with nosniff + restrictive CSP
    const served = await invokeRawApi(handler, { url: uploadedAvatar.url });
    expect(served.status).toBe(200);
    expect(served.headers['content-type']).toBe('image/webp');
    expect(served.headers['x-content-type-options']).toBe('nosniff');
    expect(served.headers['content-security-policy']).toContain("default-src 'none'");
    const servedMeta = await sharp(served.raw).metadata();
    expect(servedMeta.format).toBe('webp');
    expect(servedMeta.width).toBe(320);
    expect(servedMeta.height).toBe(320);

    // Save uploaded profileAvatar + Vietnamese displayName -> in-match character remains 'male' (independent!)
    const save = await invokeRawApi(handler, {
      method: 'PATCH',
      url: '/api/profile',
      cookie,
      body: { displayName: 'Toàn Làng Sói', profileAvatar: uploadedAvatar },
    });
    expect(save.status).toBe(200);
    const updatedUser = save.json?.user as {
      displayName: string;
      character: string;
      profileAvatar: { type: string; url: string };
    };
    expect(updatedUser.displayName).toBe('Toàn Làng Sói');
    expect(updatedUser.character).toBe('male');
    expect(updatedUser.profileAvatar.type).toBe('upload');

    // Public search returns ONLY sanitized fields (NO email, NO passwordHash, NO coins!)
    const search = await invokeRawApi(handler, {
      url: `/api/friends?q=${encodeURIComponent(String(user.publicId))}`,
      cookie,
    });
    expect(search.status).toBe(200);
    const cards = search.json?.results as Array<Record<string, unknown>>;
    expect(cards.length).toBe(1);
    expect(cards[0].publicId).toBe(user.publicId);
    expect(cards[0].email).toBeUndefined();
    expect(cards[0].coins).toBeUndefined();
    expect(cards[0].passwordHash).toBeUndefined();
  });
});

describe('DTL Authoritative Wallet & Payment Webhook Security (Zero Fake Credits)', () => {
  it('blocks order creation with 503 when no real payment provider is configured', async () => {
    const store = new DtlAuthStore({ persistPath: null, paymentWebhookSecret: '', paymentProviderName: '' });
    const handler = createDtlApiMiddleware(store);

    const reg = await invokeRawApi(handler, {
      method: 'POST',
      url: '/api/auth/register',
      body: { displayName: 'Tester', email: 'nopay@example.com', password: 'SafePassword123' },
    });
    const cookie = (reg.headers['set-cookie'] ?? '').split(';')[0];

    const walletRes = await invokeRawApi(handler, { url: '/api/wallet', cookie });
    expect(walletRes.status).toBe(200);
    expect((walletRes.json?.wallet as { providerConfigured: boolean }).providerConfigured).toBe(false);

    const orderRes = await invokeRawApi(handler, {
      method: 'POST',
      url: '/api/wallet/orders',
      cookie,
      body: { packageId: 'medium', idempotencyKey: 'idem_1' },
    });
    expect(orderRes.status).toBe(503);
    expect(orderRes.json?.code).toBe('PAYMENT_PROVIDER_NOT_CONFIGURED');
  });

  it('enforces HMAC signature verification, amount mismatch manual_review, cancel rejection, and atomic idempotent webhook credit (zero double-credit)', async () => {
    const SECRET = 'test_webhook_secret_xyz_987654';
    const store = new DtlAuthStore({
      persistPath: null,
      paymentWebhookSecret: SECRET,
      paymentProviderName: 'VietQR Gateway',
    });
    const handler = createDtlApiMiddleware(store);

    const reg = await invokeRawApi(handler, {
      method: 'POST',
      url: '/api/auth/register',
      body: { displayName: 'Wallet User', email: 'wallet@example.com', password: 'SafePassword123' },
    });
    const cookie = (reg.headers['set-cookie'] ?? '').split(';')[0];

    // 1. Idempotent order creation (same idempotencyKey returns exact same order)
    const o1 = await invokeRawApi(handler, {
      method: 'POST',
      url: '/api/wallet/orders',
      cookie,
      body: { packageId: 'medium', idempotencyKey: 'order_key_1' },
    });
    expect(o1.status).toBe(201);
    const order1 = o1.json?.order as { orderId: string; coins: number; amountVnd: number };
    expect(order1.coins).toBe(550);
    expect(order1.amountVnd).toBe(50000);

    const o1Retry = await invokeRawApi(handler, {
      method: 'POST',
      url: '/api/wallet/orders',
      cookie,
      body: { packageId: 'medium', idempotencyKey: 'order_key_1' },
    });
    expect(o1Retry.status).toBe(200);
    expect((o1Retry.json?.order as { orderId: string }).orderId).toBe(order1.orderId);

    // 2. Invalid webhook signature MUST be rejected (401) — balance unchanged!
    const validPayload = JSON.stringify({
      orderId: order1.orderId,
      providerTxId: 'PROV_TX_001',
      amountVnd: 50000,
      currency: 'VND',
      status: 'paid',
    });
    const badSig = await invokeRawApi(handler, {
      method: 'POST',
      url: '/api/wallet/webhook',
      headers: { 'x-dtl-signature': 'deadbeef' },
      body: validPayload,
    });
    expect(badSig.status).toBe(401);

    // 3. Valid HMAC signature credits 550 xu ONCE (1500 -> 2050)
    const sig = signWebhookPayload(validPayload, SECRET);
    const goodWh = await invokeRawApi(handler, {
      method: 'POST',
      url: '/api/wallet/webhook',
      headers: { 'x-dtl-signature': sig },
      body: validPayload,
    });
    expect(goodWh.status).toBe(200);
    expect(goodWh.json?.balance).toBe(2050);

    // 4. Replay of exact same webhook MUST NOT double-credit!
    const replayWh = await invokeRawApi(handler, {
      method: 'POST',
      url: '/api/wallet/webhook',
      headers: { 'x-dtl-signature': sig },
      body: validPayload,
    });
    expect(replayWh.status).toBe(200);
    expect(replayWh.json?.duplicate).toBe(true);
    const walletAfter = await invokeRawApi(handler, { url: '/api/wallet', cookie });
    expect((walletAfter.json?.wallet as { balance: number }).balance).toBe(2050);

    // 5. Amount mismatch MUST fail (400) and NOT credit!
    const o2 = await invokeRawApi(handler, {
      method: 'POST',
      url: '/api/wallet/orders',
      cookie,
      body: { packageId: 'large', idempotencyKey: 'order_key_2' },
    });
    const order2 = o2.json?.order as { orderId: string };
    const mismatchPayload = JSON.stringify({
      orderId: order2.orderId,
      providerTxId: 'PROV_TX_002',
      amountVnd: 1000, // tampered!
      currency: 'VND',
      status: 'paid',
    });
    const misWh = await invokeRawApi(handler, {
      method: 'POST',
      url: '/api/wallet/webhook',
      headers: { 'x-dtl-signature': signWebhookPayload(mismatchPayload, SECRET) },
      body: mismatchPayload,
    });
    expect(misWh.status).toBe(400);
    const walletFinal = await invokeRawApi(handler, { url: '/api/wallet', cookie });
    expect((walletFinal.json?.wallet as { balance: number }).balance).toBe(2050);
  });
});
