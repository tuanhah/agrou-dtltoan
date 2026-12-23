import crypto from 'node:crypto';

/**
 * Short-lived proof that the room server let this player use voice now. Bound to the room, the
 * player and the grant (channel + epoch), so a token from the day is worthless at night.
 */
export class VoiceTokens {
  constructor(secret, ttlSeconds) {
    this.secret = secret;
    this.ttlMs = ttlSeconds * 1000;
  }

  #sign(body) {
    return crypto.createHmac('sha256', this.secret).update(body).digest();
  }

  issue({ room, player, channel, epoch }, now = Date.now()) {
    const body = Buffer.from(JSON.stringify([room, player, channel, epoch, now + this.ttlMs])).toString('base64url');
    return `${body}.${this.#sign(body).toString('base64url')}`;
  }

  verify(token, { room, player, channel, epoch }, now = Date.now()) {
    if (typeof token !== 'string' || token.length > 600) return false;
    const [body, mac, extra] = token.split('.');
    if (!body || !mac || extra !== undefined) return false;
    const given = Buffer.from(mac, 'base64url');
    const wanted = this.#sign(body);
    if (given.length !== wanted.length || !crypto.timingSafeEqual(given, wanted)) return false;
    try {
      const [r, p, c, e, exp] = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
      return r === room && p === player && c === channel && e === epoch && exp > now;
    } catch {
      return false;
    }
  }
}
