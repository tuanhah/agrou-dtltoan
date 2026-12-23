import { WebSocketServer } from 'ws';
import { SESSION_COOKIE_NAME, parseCookies } from './dtlAuthCore.mjs';

export const SOCIAL_SOCKET_PATH = '/ws/me';
const HEARTBEAT_MS = 20_000;

/**
 * One quiet connection per open game page: friend requests, room invites, achievements and who is
 * online. It carries nothing while nothing happens, and it only listens to the session it came with.
 */
export function attachSocialSocket(httpServer, store, sameOrigin) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 256 });
  store.disconnectSocial = (userId) => {
    for (const ws of wss.clients) if (ws.userId === userId) ws.close(4001, 'signed out');
  };
  const beat = setInterval(() => {
    for (const ws of wss.clients) {
      // Signed out, banned or gone
      if (!ws.isAlive || !store.getUserBySessionToken(ws.token)) {
        ws.terminate();
        continue;
      }
      ws.isAlive = false;
      ws.ping();
    }
  }, HEARTBEAT_MS);
  beat.unref();

  httpServer.on('upgrade', (req, socket, head) => {
    const { pathname } = new URL(req.url || '/', 'http://localhost');
    if (pathname !== SOCIAL_SOCKET_PATH) return;
    const token = parseCookies(req.headers.cookie)[SESSION_COOKIE_NAME];
    const user = sameOrigin(req) ? store.getUserBySessionToken(token) : null;
    if (!user) {
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      ws.isAlive = true;
      ws.token = token;
      ws.userId = user.userId;
      ws.on('error', () => {});
      ws.on('pong', () => {
        ws.isAlive = true;
      });
      const leave = store.social.connect(user, (message) => {
        if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(message));
      });
      if (!leave) {
        ws.close(4008, 'too many');
        return;
      }
      ws.on('close', leave);
    });
  });

  const close = () => {
    clearInterval(beat);
    for (const ws of wss.clients) ws.terminate();
  };
  httpServer.on('close', close);
  return { connections: () => wss.clients.size, close };
}
