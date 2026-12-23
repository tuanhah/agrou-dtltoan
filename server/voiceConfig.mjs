import crypto from 'node:crypto';
import os from 'node:os';

const int = (v, fallback, min, max) => {
  const n = Number.parseInt(String(v ?? ''), 10);
  return Number.isInteger(n) && n >= min && n <= max ? n : fallback;
};
const list = (v) => String(v ?? '').split(',').map((s) => s.trim()).filter(Boolean);

/** Voice settings from the environment; every name is documented in `.env.example`. */
export function readVoiceConfig(env = process.env) {
  let iceServers = [];
  try {
    const parsed = JSON.parse(env.DTL_ICE_SERVERS || '[]');
    if (Array.isArray(parsed)) iceServers = parsed;
  } catch {
    console.warn('[DTL Voice] DTL_ICE_SERVERS is not valid JSON; ignored.');
  }
  const secret = env.DTL_VOICE_SECRET || '';
  if (secret && secret.length < 32) throw new Error('DTL_VOICE_SECRET must have at least 32 characters.');
  return {
    enabled: env.DTL_VOICE_ENABLED !== '0',
    listenIp: env.DTL_VOICE_LISTEN_IP || '',
    announcedAddress: env.DTL_VOICE_ANNOUNCED_ADDRESS || '',
    port: int(env.DTL_VOICE_PORT, 44400, 1024, 65000),
    /** A port chosen on purpose is open in the firewall: never move away from it silently. */
    portIsFixed: Boolean(env.DTL_VOICE_PORT),
    workers: int(env.DTL_VOICE_WORKERS, 1, 1, Math.max(1, os.cpus().length)),
    bitrate: int(env.DTL_VOICE_BITRATE, 28_000, 12_000, 64_000),
    tokenSeconds: int(env.DTL_VOICE_TOKEN_SECONDS, 120, 30, 3600),
    // Without one, tokens simply stop working when this process restarts, as do its connections
    secret: secret || crypto.randomBytes(32).toString('hex'),
    iceServers,
    turnUrls: list(env.DTL_TURN_URLS),
    turnSecret: env.DTL_TURN_SECRET || '',
    turnSeconds: int(env.DTL_TURN_SECONDS, 6 * 3600, 300, 24 * 3600),
  };
}

/** STUN/TURN for one connection. TURN passwords are made on the spot and expire (coturn `use-auth-secret`). */
export function iceServersFor(config, now = Date.now()) {
  if (!config.turnUrls.length || !config.turnSecret) return config.iceServers;
  const username = `${Math.floor(now / 1000) + config.turnSeconds}:${crypto.randomBytes(6).toString('hex')}`;
  const credential = crypto.createHmac('sha1', config.turnSecret).update(username).digest('base64');
  return [...config.iceServers, { urls: config.turnUrls, username, credential }];
}
