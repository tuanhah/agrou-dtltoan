/**
 * Whole path under load: the production server, real accounts and rooms, and real browser audio
 * (every player has their own connections in Chrome, sends a voice-like sound and decodes everybody).
 *
 *   npm run build && node scripts/voice-load.mjs [--plan 2,4,8,12,12x3] [--seconds 8]
 *
 * --url https://… --token … measures a running server; --relay sends everything through its TURN server.
 * "12x3" means three rooms of twelve at once. Uses a temporary account file.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { chromium } from '@playwright/test';
import { build } from 'esbuild';
import WebSocket from 'ws';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { values } = parseArgs({ options: {
  plan: { type: 'string', default: '2,4,8,12,12x3' }, seconds: { type: 'string', default: '8' },
  /** Another server that is already running, with its metrics token. */
  url: { type: 'string' }, token: { type: 'string', default: 'voice-load' },
  /**
   * The game's own port behind the reverse proxy: for the numbers, which the proxy hides, and for
   * making accounts, which it rightly limits per address.
   */
  inside: { type: 'string' },
  /** Through the TURN server only: proves that it works. */
  relay: { type: 'boolean', default: false },
} });
const seconds = Number(values.seconds);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dtl-voice-load-'));
const port = 4391;
const base = values.url ?? `http://127.0.0.1:${port}`;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const server = values.url ? null : spawn(process.execPath, [path.join(ROOT, 'server/dtlServer.mjs')], {
  env: { ...process.env, PORT: String(port), DTL_STORE_PATH: path.join(dir, 'store.json'), DTL_METRICS_TOKEN: values.token, DTL_VOICE_PORT: '44490' },
  stdio: ['ignore', 'inherit', 'inherit'],
});
for (let i = 0; i < 100; i++) {
  if ((await fetch(`${base}/healthz`).catch(() => null))?.ok) break;
  await wait(100);
}
const metrics = async () => (await fetch(`${values.inside ?? base}/internal/metrics`, { headers: { Authorization: `Bearer ${values.token}` } })).json();

const client = await build({
  stdin: { contents: "import { Device } from 'mediasoup-client'; window.Device = Device;", resolveDir: ROOT },
  bundle: true, write: false, format: 'iife', target: 'es2022',
});
const browser = await chromium.launch({ channel: 'chrome', args: ['--autoplay-policy=no-user-gesture-required'] });

const post = async (url, body, cookie) => {
  const res = await fetch((cookie ? base : values.inside ?? base) + url, {
    method: 'POST', body: JSON.stringify(body),
    headers: { 'Content-Type': 'application/json', ...(cookie && { Cookie: cookie }), 'X-Forwarded-For': `10.${[0, 0, 0].map(() => Math.floor(Math.random() * 250)).join('.')}` },
  });
  const data = await res.json();
  if (!res.ok) throw new Error(`${url}: ${res.status} ${data.error}`);
  return { data, cookie: res.headers.get('set-cookie')?.split(';')[0] };
};

/** One page plays one room; the page does the media, this side the room connections. */
async function openRoom(count) {
  const users = [];
  for (let i = 0; i < count; i++) {
    const r = await post('/api/auth/register', { displayName: `Tải ${i}`, email: `load-${Date.now()}-${Math.random()}@example.com`, password: 'matkhau-load' });
    users.push({ cookie: r.cookie, voice: null, waiting: new Map() });
  }
  const { data: { room } } = await post('/api/rooms', { name: 'Load', maxPlayers: Math.max(6, count) }, users[0].cookie);
  for (const u of users.slice(1)) await post(`/api/rooms/${room.code}/join`, {}, u.cookie);
  const page = await (await browser.newContext()).newPage();
  await page.route('http://load.localhost/', (r) => r.fulfill({ contentType: 'text/html', body: '<body></body>' }));
  await page.goto('http://load.localhost/');
  await page.addScriptTag({ content: client.outputFiles[0].text });
  await page.exposeFunction('ask', (i, q) => new Promise((resolve) => {
    const rid = String(Math.random());
    users[i].waiting.set(rid, resolve);
    users[i].ws.send(JSON.stringify({ t: 'sfu', rid, token: users[i].voice.token, q }));
  }));
  await page.exposeFunction('ice', (i) => users[i].ice);
  await page.evaluate((relay) => {
    const ctx = new AudioContext();
    window.people = [];
    /** Syllables of a low voice: noise and a tone, louder and softer four times a second. */
    const voice = (i) => {
      const out = ctx.createMediaStreamDestination();
      const [tone, wave, loud] = [ctx.createOscillator(), ctx.createOscillator(), ctx.createGain()];
      const depth = ctx.createGain();
      tone.type = 'sawtooth';
      tone.frequency.value = 110 + i * 15;
      wave.frequency.value = 3 + i * 0.2;
      loud.gain.value = 0.15;
      depth.gain.value = 0.14;
      wave.connect(depth).connect(loud.gain);
      tone.connect(loud).connect(out);
      tone.start();
      wave.start();
      return out.stream.getAudioTracks()[0];
    };
    const must = async (i, q) => {
      const r = await window.ask(i, q);
      if (!r.ok) throw new Error(`${q.op}: ${r.error}`);
      return r.data;
    };
    window.join = async (i) => {
      const { caps, bitrate } = await must(i, { op: 'join' });
      const device = await window.Device.factory();
      await device.load({ routerRtpCapabilities: caps });
      const net = relay ? { iceServers: await window.ice(i), iceTransportPolicy: 'relay' } : {};
      const me = { queue: Promise.resolve(), consumers: new Map() };
      window.people[i] = me;
      const wire = (t, dir) => t.on('connect', ({ dtlsParameters }, ok, no) => must(i, { op: 'connect', dir, dtls: dtlsParameters }).then(ok, no));
      // Queued behind the join, as streams may be announced before the transport exists here
      let ready;
      me.queue = new Promise((r) => { ready = r; });
      me.recv = device.createRecvTransport({ ...await must(i, { op: 'recv', caps: device.recvRtpCapabilities }), ...net });
      wire(me.recv, 'recv');
      ready();
      me.send = device.createSendTransport({ ...await must(i, { op: 'send' }), ...net });
      wire(me.send, 'send');
      me.send.on('produce', ({ rtpParameters }, ok, no) => must(i, { op: 'produce', rtp: rtpParameters }).then(ok, no));
      await me.send.produce({ track: voice(i), codecOptions: { opusDtx: true, opusFec: true, opusNack: true, opusMaxAverageBitrate: bitrate, opusPtime: 20 } });
      await must(i, { op: 'mute', on: false });
    };
    window.streamed = (i, m) => {
      const me = window.people[i];
      if (!me) return window.setTimeout(() => window.streamed(i, m), 50);
      me.queue = me.queue.then(async () => {
        const c = await me.recv.consume({ id: m.consumer, producerId: m.producer, kind: 'audio', rtpParameters: m.rtp });
        const audio = new Audio();
        audio.srcObject = new MediaStream([c.track]);
        audio.volume = 0.001;
        void audio.play();
        me.consumers.set(m.id, { c, audio });
      });
    };
    window.measure = async () => {
      const sum = { streams: 0, received: 0, lost: 0, concealed: 0, samples: 0, bufferSeconds: 0, buffered: 0, jitterMs: 0, rttMs: 0, silent: 0 };
      for (const p of window.people) {
        const stats = await p.recv.getStats();
        stats.forEach((s) => {
          if (s.type === 'candidate-pair' && s.nominated) sum.rttMs = Math.max(sum.rttMs, (s.currentRoundTripTime ?? 0) * 1000);
          if (s.type !== 'inbound-rtp') return;
          sum.streams += 1;
          sum.received += s.packetsReceived;
          sum.lost += Math.max(0, s.packetsLost);
          // Silence made up on purpose between words is not damage
          sum.concealed += Math.max(0, (s.concealedSamples ?? 0) - (s.silentConcealedSamples ?? 0));
          sum.samples += s.totalSamplesReceived ?? 0;
          sum.bufferSeconds += s.jitterBufferDelay ?? 0;
          sum.buffered += s.jitterBufferEmittedCount ?? 0;
          sum.jitterMs = Math.max(sum.jitterMs, s.jitter * 1000);
          if (!s.packetsReceived) sum.silent += 1;
        });
      }
      return sum;
    };
  }, values.relay);
  await Promise.all(users.map((u, i) => new Promise((resolve, reject) => {
    u.ws = new WebSocket(`${base.replace('http', 'ws')}/ws/room?code=${room.code}`, { headers: { Cookie: u.cookie, Origin: base } });
    u.ws.on('error', reject);
    u.ws.on('message', (raw) => {
      const m = JSON.parse(String(raw));
      if (m.t === 'welcome') u.ice = m.iceServers;
      if (m.t === 'voice') {
        u.voice = m;
        if (m.sendTo.length === count - 1) resolve();
      }
      if (m.t === 'sfuRes') {
        u.waiting.get(m.rid)?.(m);
        u.waiting.delete(m.rid);
      }
      if (m.t === 'sfuNew') void page.evaluate(([k, x]) => window.streamed(k, x), [i, m]).catch(() => {});
    });
  })));
  await page.evaluate((n) => Promise.all(Array.from({ length: n }, (_, i) => window.join(i))), count);
  return { page, close: async () => { for (const u of users) u.ws.close(); await page.context().close(); } };
}

const rows = [];
try {
  for (const step of values.plan.split(',')) {
    const [count, copies = 1] = step.split('x').map(Number);
    const rooms = await Promise.all(Array.from({ length: copies }, () => openRoom(count)));
    await wait(2500);
    const [a, m0, t0] = [await Promise.all(rooms.map((r) => r.page.evaluate(() => window.measure()))), await metrics(), performance.now()];
    await wait(seconds * 1000);
    const [b, m1, t1] = [await Promise.all(rooms.map((r) => r.page.evaluate(() => window.measure()))), await metrics(), performance.now()];
    const d = (key) => b.reduce((s, x) => s + x[key], 0) - a.reduce((s, x) => s + x[key], 0);
    const total = (key) => b.reduce((s, x) => s + x[key], 0);
    const wall = (t1 - t0) / 1000;
    rows.push({
      rooms: copies, people: count, streams: `${total('streams') - total('silent')}/${copies * count * (count - 1)}`,
      'loss %': Math.round((d('lost') / Math.max(1, d('lost') + d('received'))) * 10_000) / 100,
      'repaired sound %': Math.round((d('concealed') / Math.max(1, d('samples'))) * 10_000) / 100,
      'jitter ms': Math.round(Math.max(...b.map((x) => x.jitterMs))),
      'rtt ms': Math.round(Math.max(...b.map((x) => x.rttMs)) * 10) / 10,
      'buffer ms': Math.round((d('bufferSeconds') / Math.max(1, d('buffered'))) * 1000),
      'media CPU %': Math.round(((m1.voice.workerCpuSeconds - m0.voice.workerCpuSeconds) / wall) * 1000) / 10,
      'node CPU %': Math.round(((m1.nodeCpuSeconds - m0.nodeCpuSeconds) / wall) * 1000) / 10,
      'media RAM MB': Math.round(m1.voice.workerRssBytes / 1e6), 'node RAM MB': Math.round(m1.nodeRssBytes / 1e6),
      'out Mbit/s': Math.round(m1.voice.bitrateOutBps / 1e5) / 10,
    });
    await Promise.all(rooms.map((r) => r.close()));
    await wait(700);
    const left = (await metrics()).voice;
    if (left.rooms || left.consumers) throw new Error(`Not cleaned up: ${JSON.stringify(left)}`);
  }
  console.table(rows);
} finally {
  await browser.close();
  server?.kill();
  await wait(300);
  fs.rmSync(dir, { recursive: true, force: true });
}
