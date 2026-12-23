import { defineConfig, loadEnv } from 'vite';
import path from 'path';
import { DtlAuthStore, createDtlApiMiddleware } from './server/dtlAuthCore.mjs';
import { attachRoomSocket } from './server/roomSocket.mjs';

const dtlAuthStore = new DtlAuthStore({
  // Browser tests bring their own file, so they never write into real accounts
  persistPath: process.env.DTL_STORE_PATH || path.resolve(__dirname, '.cache/dtl-auth-store.json'),
  // The only names `npm run dev` takes from .env: the others describe the real server
  adminIds: process.env.DTL_ADMIN_IDS ?? loadEnv('', __dirname, 'DTL_ADMIN').DTL_ADMIN_IDS,
});
const dtlApiMiddleware = createDtlApiMiddleware(dtlAuthStore);
const DTL_SPA_ROUTES = new Set([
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

export default defineConfig({
  plugins: [
    {
      name: 'dtl-auth-backend',
      configureServer(server) {
        if (server.httpServer) attachRoomSocket(server.httpServer, dtlAuthStore);
        server.middlewares.use(dtlApiMiddleware);
        server.middlewares.use((req, _res, next) => {
          const p = (req.url || '/').split('?')[0];
          if (DTL_SPA_ROUTES.has(p)) {
            req.url = '/index.html';
          }
          if (p === '/admin' || p === '/admin/') req.url = '/admin.html';
          next();
        });
      },
      configurePreviewServer(server) {
        attachRoomSocket(server.httpServer, dtlAuthStore);
        server.middlewares.use(dtlApiMiddleware);
        server.middlewares.use((req, _res, next) => {
          const p = (req.url || '/').split('?')[0];
          if (DTL_SPA_ROUTES.has(p)) {
            req.url = '/index.html';
          }
          if (p === '/admin' || p === '/admin/') req.url = '/admin.html';
          next();
        });
      },
    },
  ],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'src'),
    },
  },
  // Found only when somebody enters a room; preparing it then would reload the page in the middle of a game
  optimizeDeps: { include: ['mediasoup-client'] },
  server: {
    port: 5173,
    host: true,
    watch: {
      ignored: ['**/.cache/**'],
    },
  },
  build: {
    // Only the game and /admin: the animation and map review pages under docs/ open with `npm run dev`
    target: 'es2022',
    sourcemap: false,
    rollupOptions: { input: { index: path.resolve(__dirname, 'index.html'), admin: path.resolve(__dirname, 'admin.html') } },
  },
});
