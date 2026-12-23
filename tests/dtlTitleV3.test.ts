import fs from 'node:fs';
import { Readable } from 'node:stream';
import path from 'node:path';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { resolveDonateQrDisplayState } from '@/auth/dtlAuthClient';
import {
  DtlAuthStore,
  createDtlApiMiddleware,
  hashPassword,
  verifyPassword,
} from '../server/dtlAuthCore.mjs';

async function invokeApi(
  handler: ReturnType<typeof createDtlApiMiddleware>,
  opts: { method?: string; url: string; cookie?: string; body?: unknown }
): Promise<{ status: number; headers: Record<string, string>; json: Record<string, unknown> }> {
  const payload = opts.body !== undefined ? JSON.stringify(opts.body) : '';
  const req = Readable.from(payload ? [Buffer.from(payload, 'utf8')] : []) as unknown as {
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
    ...(payload ? { 'content-type': 'application/json' } : {}),
  };
  req.socket = { encrypted: false, remoteAddress: '127.0.0.1' };
  req.destroy = () => {};

  let statusCode = 200;
  let respHeaders: Record<string, string> = {};
  let respBody = '';

  const res = {
    writeHead(code: number, headers: Record<string, string>) {
      statusCode = code;
      respHeaders = Object.fromEntries(
        Object.entries(headers).map(([k, v]) => [k.toLowerCase(), String(v)])
      );
    },
    end(chunk?: string) {
      if (chunk) respBody += chunk;
    },
  };

  await handler(req as never, res as never);
  return {
    status: statusCode,
    headers: respHeaders,
    json: respBody ? (JSON.parse(respBody) as Record<string, unknown>) : {},
  };
}

const VENDOR_ASSETS = path.resolve('vendor/dtl-title-v3/dtl_pregame_title_v3/assets');
const PUBLIC_ASSETS = path.resolve('public/assets/dtl-title-v3');

describe('DTL Title V3 Assets, Branding & Donate QR Policy', () => {
  it('verifies all supplied DTL_Title_V3 assets are copied byte-for-byte with valid images', async () => {
    const required = [
      'splash.webp',
      'moon-crest.png',
      'button-wood.png',
      'button-gold.png',
      'button-green.png',
      'donate-frame.png',
      'title-font.ttf',
      'reward.wav',
    ];
    for (const file of required) {
      const src = path.join(VENDOR_ASSETS, file);
      const dst = path.join(PUBLIC_ASSETS, file);
      expect(fs.existsSync(dst), `Missing public asset ${file}`).toBe(true);
      expect(fs.readFileSync(dst).equals(fs.readFileSync(src)), `Byte mismatch for ${file}`).toBe(true);
    }

    for (const imgFile of ['moon-crest.png', 'button-wood.png', 'button-gold.png', 'button-green.png', 'donate-frame.png']) {
      const meta = await sharp(path.join(PUBLIC_ASSETS, imgFile)).metadata();
      expect(meta.hasAlpha).toBe(true);
      expect((meta.width ?? 0) > 100).toBe(true);
    }

    // index.html uses strictly DTL title and never creates a fake donate-qr.png
    const html = fs.readFileSync(path.resolve('index.html'), 'utf8');
    expect(html).toContain('<title>DTL</title>');
    expect(fs.existsSync(path.resolve('public/assets/donate-qr.png'))).toBe(false);
  });

  it('enforces exact donate QR visibility for present, missing, and broken states across dev & production', () => {
    expect(resolveDonateQrDisplayState({ isDev: true, status: 'present' })).toEqual({
      panelVisible: true,
      imageVisible: true,
      placeholderVisible: false,
    });
    expect(resolveDonateQrDisplayState({ isDev: false, status: 'present' })).toEqual({
      panelVisible: true,
      imageVisible: true,
      placeholderVisible: false,
    });
    // Dev: missing/broken shows explicit placeholder (never fake QR)
    expect(resolveDonateQrDisplayState({ isDev: true, status: 'missing' })).toEqual({
      panelVisible: true,
      imageVisible: false,
      placeholderVisible: true,
    });
    expect(resolveDonateQrDisplayState({ isDev: true, status: 'broken' })).toEqual({
      panelVisible: true,
      imageVisible: false,
      placeholderVisible: true,
    });
    // Production: missing/broken MUST hide the entire donate panel cleanly
    expect(resolveDonateQrDisplayState({ isDev: false, status: 'missing' })).toEqual({
      panelVisible: false,
      imageVisible: false,
      placeholderVisible: false,
    });
    expect(resolveDonateQrDisplayState({ isDev: false, status: 'broken' })).toEqual({
      panelVisible: false,
      imageVisible: false,
      placeholderVisible: false,
    });
  });
});

describe('DTL Authoritative Auth Backend (No Guest, Scrypt Hashing, HttpOnly Sessions)', () => {
  it('hashes passwords with unique per-user salts and verifies via timingSafeEqual', () => {
    const h1 = hashPassword('SecretPass123!');
    const h2 = hashPassword('SecretPass123!');
    expect(h1).not.toBe(h2);
    expect(h1).not.toContain('SecretPass123!');
    expect(verifyPassword('SecretPass123!', h1)).toBe(true);
    expect(verifyPassword('WrongPass123!', h1)).toBe(false);
  });

  it('enforces register/login/logout/profile/shop auth through API middleware and blocks guest & unauthenticated access', async () => {
    const store = new DtlAuthStore({ persistPath: null, rateMaxAttempts: 10 });
    const handler = createDtlApiMiddleware(store);

    // 1. Unauthenticated access to /me, /profile, /rooms, /shop MUST return 401
    expect((await invokeApi(handler, { url: '/api/auth/me' })).status).toBe(401);
    expect((await invokeApi(handler, { url: '/api/rooms' })).status).toBe(401);
    expect((await invokeApi(handler, { url: '/api/shop/catalog' })).status).toBe(401);
    expect(
      (await invokeApi(handler, { method: 'PATCH', url: '/api/profile', body: { avatar: 'female' } })).status
    ).toBe(401);

    // 2. Legacy guest endpoint MUST be forbidden (403)
    expect((await invokeApi(handler, { method: 'POST', url: '/api/auth/guest' })).status).toBe(403);

    // 3. Register new account -> 201 + HttpOnly SameSite=Lax cookie + sanitized user (no passwordHash!)
    const regRes = await invokeApi(handler, {
      method: 'POST',
      url: '/api/auth/register',
      body: {
        displayName: 'Minh Toàn',
        email: 'Toan@Example.com',
        password: 'StrongPassword99',
      },
    });
    expect(regRes.status).toBe(201);
    const setCookie = regRes.headers['set-cookie'] ?? '';
    expect(setCookie).toContain('dtl_session=');
    expect(setCookie).toContain('HttpOnly');
    expect(setCookie).toContain('SameSite=Lax');

    const regUser = regRes.json.user as Record<string, unknown>;
    expect(regRes.json.ok).toBe(true);
    expect(regUser.displayName).toBe('Minh Toàn');
    expect(regUser.email).toBe('toan@example.com');
    expect(regUser.passwordHash).toBeUndefined();

    const cookiePair = setCookie.split(';')[0];

    // 4. Duplicate email MUST be rejected (409)
    const dupRes = await invokeApi(handler, {
      method: 'POST',
      url: '/api/auth/register',
      body: {
        displayName: 'Khác',
        email: 'toan@example.com',
        password: 'AnotherPassword99',
      },
    });
    expect(dupRes.status).toBe(409);

    // 5. Authenticated /me & /profile update work
    expect((await invokeApi(handler, { url: '/api/auth/me', cookie: cookiePair })).status).toBe(200);
    const patchRes = await invokeApi(handler, {
      method: 'PATCH',
      url: '/api/profile',
      cookie: cookiePair,
      body: { avatar: 'female', settings: { sound: false, reducedMotion: true } },
    });
    expect(patchRes.status).toBe(200);
    const patchUser = patchRes.json.user as { avatar: string; settings: { sound: boolean; reducedMotion: boolean } };
    expect(patchUser.avatar).toBe('female');
    expect(patchUser.settings).toEqual({ sound: false, reducedMotion: true });

    // 6. Logout invalidates session server-side
    const outRes = await invokeApi(handler, {
      method: 'POST',
      url: '/api/auth/logout',
      cookie: cookiePair,
    });
    expect(outRes.status).toBe(200);
    expect((await invokeApi(handler, { url: '/api/auth/me', cookie: cookiePair })).status).toBe(401);

    // 7. Login rejects wrong password (401) and accepts valid password (200)
    const badLogin = await invokeApi(handler, {
      method: 'POST',
      url: '/api/auth/login',
      body: { email: 'toan@example.com', password: 'WrongPassword00' },
    });
    expect(badLogin.status).toBe(401);

    const goodLogin = await invokeApi(handler, {
      method: 'POST',
      url: '/api/auth/login',
      body: { email: 'toan@example.com', password: 'StrongPassword99' },
    });
    expect(goodLogin.status).toBe(200);
    const goodUser = goodLogin.json.user as { avatar: string };
    expect(goodUser.avatar).toBe('female');
  });
});
