import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DtlAuthStore, createDtlApiMiddleware } from './dtlAuthCore.mjs';
import { attachRoomSocket } from './roomSocket.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT_DIR, 'dist');
const STORE_PATH = process.env.DTL_STORE_PATH || path.join(ROOT_DIR, '.cache', 'dtl-auth-store.json');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.wav': 'audio/wav',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
};

const SPA_ROUTES = new Set([
  '/',
  '/login',
  '/register',
  '/lobby',
  '/game',
  '/profile',
  '/wallet',
  '/voucher',
  '/shop',
  '/inventory',
  '/rooms',
  '/friends',
]);

/** The admin page may not be framed, cached or run anything that is not its own file. */
const ADMIN_HEADERS = {
  'Cache-Control': 'no-store', 'X-Frame-Options': 'DENY', 'X-Robots-Tag': 'noindex', 'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
};

const sameText = (a, b) => {
  const [x, y] = [a, b].map((v) => crypto.createHash('sha256').update(v).digest());
  return crypto.timingSafeEqual(x, y);
};

export function createDtlStandaloneServer(options = {}) {
  const metricsToken = options.metricsToken ?? process.env.DTL_METRICS_TOKEN ?? '';
  const distDir = options.distDir ?? DIST_DIR;
  const store = options.store ?? new DtlAuthStore({ persistPath: options.persistPath ?? STORE_PATH });
  const apiHandler = createDtlApiMiddleware(store);

  const server = http.createServer((req, res) => {
    const rawUrl = req.url || '/';
    const pathname = new URL(rawUrl, 'http://localhost').pathname;

    if (pathname === '/healthz') {
      const voiceOk = !rooms.voiceWanted || rooms.voiceRunning();
      res.writeHead(voiceOk ? 200 : 503, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ ok: voiceOk, voice: rooms.voiceRunning() }));
      return;
    }
    // Hidden unless a token is configured
    if (pathname === '/internal/metrics' && metricsToken) {
      if (!sameText(String(req.headers.authorization ?? ''), `Bearer ${metricsToken}`)) {
        res.writeHead(401).end();
        return;
      }
      void rooms.voiceMetrics().then((voice) => {
        const usage = process.cpuUsage();
        res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify({
          uptimeSeconds: Math.round(process.uptime()), nodeRssBytes: process.memoryUsage().rss,
          nodeCpuSeconds: (usage.user + usage.system) / 1e6, connections: rooms.connections(), voice,
        }));
      }, () => res.writeHead(500).end());
      return;
    }

    if (pathname.startsWith('/api/')) {
      apiHandler(req, res);
      return;
    }

    const safeRel = path.normalize(pathname).replace(/^(\.\.[/\\])+/, '');
    let filePath = path.join(distDir, safeRel === '/' || safeRel === '\\' ? 'index.html' : safeRel);

    if (pathname === '/admin' || pathname === '/admin/') filePath = path.join(distDir, 'admin.html');

    if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      if (SPA_ROUTES.has(pathname)) {
        filePath = path.join(distDir, 'index.html');
      } else {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not Found');
        return;
      }
    }

    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      ...(path.basename(filePath) === 'admin.html' && ADMIN_HEADERS),
    });
    fs.createReadStream(filePath).pipe(res);
  });

  const rooms = attachRoomSocket(server, store, { env: options.env });
  return { server, store, rooms };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 4174);
  // Behind a reverse proxy the default is right; a container has to listen on 0.0.0.0
  const host = process.env.HOST || '127.0.0.1';
  const { server, rooms } = createDtlStandaloneServer();
  server.listen(port, host, () => {
    console.log(`[DTL Server] Listening on http://${host}:${port}`);
  });
  const stop = () => {
    server.close(() => process.exit(0));
    rooms.close();
    server.closeAllConnections?.();
    setTimeout(() => process.exit(0), 3000).unref();
  };
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
  const every = Number(process.env.DTL_VOICE_LOG_SECONDS ?? 300);
  if (every > 0) {
    setInterval(() => void rooms.voiceMetrics().then((m) => {
      if (m?.rooms) console.log('[DTL Voice]', JSON.stringify(m));
    }, () => {}), every * 1000).unref();
  }
}
