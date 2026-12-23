/**
 * Whole matches under load, without voice: the production server, real accounts, 12-player rooms, and
 * the notification line of every player. Prints CPU, memory, traffic and answer times.
 *
 *   npm run build && node scripts/match-load.mjs [--rooms 3] [--seconds 40]
 *
 * Uses a temporary account file; voice has its own script, voice-load.mjs.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import WebSocket from 'ws';
import { act, api, connect, register, say } from '../e2e/helpers/roomPlayers.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { values } = parseArgs({ options: { rooms: { type: 'string', default: '3' }, seconds: { type: 'string', default: '40' } } });
const port = 4392;
const base = `http://127.0.0.1:${port}`;
const token = 'match-load';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dtl-match-load-'));
const server = spawn(process.execPath, [path.join(ROOT, 'server/dtlServer.mjs')], {
  env: { ...process.env, PORT: String(port), DTL_STORE_PATH: path.join(dir, 'store.json'), DTL_METRICS_TOKEN: token, DTL_VOICE_PORT: '44491' }, stdio: ['ignore', 'ignore', 'inherit'],
});
const metrics = async () => (await fetch(`${base}/internal/metrics`, { headers: { Authorization: `Bearer ${token}` } })).json();
const quick = { cupid: 5, seer: 9, guard: 5, werewolves: 5, white_wolf: 5, witch: 5, pied_piper: 5, election: 15, discussion: 15, vote: 15, hunter: 5, chief: 5 };
let bytes = 0;
const timers = [];
try {
  for (let i = 0; i < 100 && !(await fetch(`${base}/healthz`).catch(() => null))?.ok; i++) await wait(100);
  const idle = await metrics();
  const everybody = [];
  for (let r = 0; r < Number(values.rooms); r++) {
    const players = [];
    for (let i = 0; i < 12; i++) players.push(await register(base, `Tải ${r}-${i}`));
    const { room } = await api(base, players[0], '/api/rooms', { name: `Tải ${r}`, maxPlayers: 12, timings: quick, deck: { werewolf: 2, seer: 1, guard: 1, witch: 1 } });
    for (const [i, p] of players.entries()) {
      if (i) await api(base, p, `/api/rooms/${room.code}/join`, {});
      await connect(base, p, room.code);
      p.ws.on('message', (raw) => { bytes += raw.length; });
      p.me = new WebSocket(`${base.replace('http', 'ws')}/ws/me`, { headers: { Cookie: p.cookie, Origin: base } });
      say(p, { t: 'ready', ready: true });
    }
    await wait(300);
    say(players[0], { t: 'start' });
    timers.push(setInterval(() => players.forEach((p) => act(p)), 400));
    everybody.push(...players);
  }
  await wait(1500);
  const running = new Set(everybody.filter((p) => p.match).map((p) => p.match.view.matchId)).size;
  const [t0, b0, m0] = [performance.now(), bytes, await metrics()];
  const cpu0 = m0.cpuSeconds ?? m0.cpu;
  const times = [];
  while (performance.now() - t0 < Number(values.seconds) * 1000) {
    const p = everybody[times.length % everybody.length];
    const at = performance.now();
    await fetch(`${base}/api/${['friends', 'players/me', 'matches', 'friends?q=T%E1%BA%A3i'][times.length % 4]}`, { headers: { Cookie: p.cookie } }).then((x) => x.text());
    times.push(performance.now() - at);
    await wait(150);
  }
  const secs = (performance.now() - t0) / 1000;
  times.sort((a, b) => a - b);
  console.log(JSON.stringify({
    players: everybody.length, matchesRunning: running, kbPerSecondPerPlayer: +((bytes - b0) / 1024 / secs / everybody.length).toFixed(2),
    apiMs: { median: +times[times.length >> 1].toFixed(1), p95: +times[Math.floor(times.length * 0.95)].toFixed(1), max: +times.at(-1).toFixed(1) }, cpu0,
  }, null, 1));
  console.log('idle', JSON.stringify(idle));
  console.log('before', JSON.stringify(m0));
  console.log('after', JSON.stringify(await metrics()));
} finally {
  timers.forEach(clearInterval);
  server.kill();
  await wait(500);
  fs.rmSync(dir, { recursive: true, force: true });
}
process.exit(0);
