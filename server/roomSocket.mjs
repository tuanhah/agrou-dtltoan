import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { WebSocketServer } from 'ws';
import { SESSION_COOKIE_NAME, parseCookies } from './dtlAuthCore.mjs';
import { attachSocialSocket } from './socialSocket.mjs';
import { iceServersFor, readVoiceConfig } from './voiceConfig.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const ROOM_SOCKET_PATH = '/ws/room';
const TICK_MS = 100;
const HEARTBEAT_MS = 15_000;

/** The match rules are shared TypeScript: bundle them once for this process. */
async function loadRoomHub() {
  const out = await build({
    entryPoints: [path.join(ROOT, 'src/online/RoomHub.ts')],
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'node',
    target: 'node20',
    alias: { '@': path.join(ROOT, 'src') },
    logLevel: 'error',
  });
  const code = Buffer.from(out.outputFiles[0].contents).toString('base64');
  return (await import(`data:text/javascript;base64,${code}`)).RoomHub;
}

/** The media server. Without it the game still runs, only silent. */
async function startVoice(config) {
  if (!config.enabled) return null;
  try {
    const { VoiceSfu } = await import('./voiceSfu.mjs');
    const sfu = await VoiceSfu.start(config);
    const ports = sfu.workers.map((w) => w.port).join(', ');
    console.log(`[DTL Voice] Ready on UDP/TCP ${ports}, address ${config.announcedAddress || 'local network only'}`);
    return sfu;
  } catch (err) {
    console.error('[DTL Voice] Failed to start; the game runs without voice:', err);
    return null;
  }
}

function sameOrigin(req) {
  try {
    return new URL(String(req.headers.origin)).host === req.headers.host;
  } catch {
    return false;
  }
}

/** Adds the live room connection to an HTTP server that already serves the DTL API. */
export function attachRoomSocket(httpServer, store, options = {}) {
  const config = readVoiceConfig(options.env);
  const wss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });
  const social = attachSocialSocket(httpServer, store, sameOrigin);
  let voice = null;
  store.liveConnections = () => wss.clients.size;
  const hubReady = Promise.all([loadRoomHub(), startVoice(config)]).then(([RoomHub, sfu]) => {
    voice = sfu;
    if (closed) sfu?.close();
    return new RoomHub(store, { iceServers: () => iceServersFor(config), voice: sfu });
  });
  let closed = false;
  hubReady.catch((err) => console.error('[DTL] Room server failed to start:', err));

  let ticking = null;
  let beating = null;
  hubReady.then((hub) => {
    ticking = setInterval(() => {
      try {
        hub.tick();
      } catch (err) {
        console.error('[DTL] Room clock error:', err);
      }
    }, TICK_MS);
    ticking.unref();
  }, () => {});
  beating = setInterval(() => {
    for (const ws of wss.clients) {
      if (ws.isAlive === false) ws.terminate();
      else {
        ws.isAlive = false;
        ws.ping();
      }
    }
  }, HEARTBEAT_MS);
  beating.unref();

  httpServer.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url || '/', 'http://localhost');
    // Any other upgrade (such as Vite's live reload) belongs to someone else
    if (url.pathname !== ROOM_SOCKET_PATH) return;
    if (!sameOrigin(req)) {
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      const code = String(url.searchParams.get('code') ?? '').toUpperCase();
      const token = parseCookies(req.headers.cookie)[SESSION_COOKIE_NAME];
      ws.on('error', () => {});
      ws.on('pong', () => {
        ws.isAlive = true;
      });
      hubReady.then((hub) => {
        if (ws.readyState !== ws.OPEN) return;
        const user = store.getUserBySessionToken(token);
        if (!user) {
          ws.send(JSON.stringify({ t: 'bye', reason: 'auth' }));
          ws.close();
          return;
        }
        const client = hub.connect(user, code, { send: (text) => ws.send(text), close: () => ws.close() });
        if (!client) return;
        ws.on('close', () => hub.disconnect(code, client));
        ws.on('message', (data, isBinary) => {
          if (isBinary) return;
          try {
            hub.receive(code, client, data.toString());
          } catch (err) {
            console.error('[DTL] Room message error:', err);
          }
        });
      }, () => ws.close());
    });
  });
  httpServer.on('close', () => {
    closed = true;
    voice?.close();
    clearInterval(ticking);
    clearInterval(beating);
    for (const ws of wss.clients) ws.terminate();
  });
  return {
    ready: hubReady,
    connections: () => wss.clients.size,
    /** Null when voice does not run. */
    voiceMetrics: async () => (voice ? voice.metrics() : null),
    voiceWanted: config.enabled,
    voiceRunning: () => Boolean(voice?.workers.length),
    close: () => {
      closed = true;
      social.close();
      voice?.close();
      for (const ws of wss.clients) ws.terminate();
    },
  };
}
