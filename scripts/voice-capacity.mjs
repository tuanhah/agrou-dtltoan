/**
 * How many rooms one media worker carries. A second set of workers plays the players: it sends
 * encrypted Opus-sized packets for every speaker and receives every stream of every listener, so the
 * worker under test does its real job (decrypt, route, encrypt per listener). Not included: the
 * one-time connection setup of browsers, and the network of the host.
 *
 *   node scripts/voice-capacity.mjs [--speakers 3] [--rooms 5,10,20,40] [--seconds 6] [--people 12]
 */
import os from 'node:os';
import { parseArgs } from 'node:util';
import * as mediasoup from 'mediasoup';
import { OPUS } from '../server/voiceSfu.mjs';

const { values } = parseArgs({ options: {
  speakers: { type: 'string', default: '3' }, rooms: { type: 'string', default: '5,10,20,40' },
  seconds: { type: 'string', default: '6' }, people: { type: 'string', default: '12' },
} });
const [speakers, seconds, people] = [Number(values.speakers), Number(values.seconds), Number(values.people)];
const steps = values.rooms.split(',').map(Number);
/** 28 kbit/s in 20 ms packets. */
const PAYLOAD = 70;

const sut = await mediasoup.createWorker({ logLevel: 'error' });
const players = await Promise.all(Array.from({ length: Math.max(1, Math.min(4, os.cpus().length - 2)) }, () => mediasoup.createWorker({ logLevel: 'error' })));
const srtp = { listenInfo: { protocol: 'udp', ip: '127.0.0.1', recvBufferSize: 1_000_000, sendBufferSize: 1_000_000 }, enableSrtp: true, rtcpMux: true };
const sources = [];
const sinks = [];

async function addRoom(n) {
  const S = await sut.createRouter({ mediaCodecs: [OPUS] });
  const G = await players[n % players.length].createRouter({ mediaCodecs: [OPUS] });
  const direct = await G.createDirectTransport();
  const seats = await Promise.all(Array.from({ length: people }, async () => {
    const [s, g] = await Promise.all([S.createPlainTransport(srtp), G.createPlainTransport(srtp)]);
    await Promise.all([
      s.connect({ ip: '127.0.0.1', port: g.tuple.localPort, srtpParameters: g.srtpParameters }),
      g.connect({ ip: '127.0.0.1', port: s.tuple.localPort, srtpParameters: s.srtpParameters }),
    ]);
    return { s, g };
  }));
  for (let i = 0; i < speakers; i++) {
    const ssrc = 100_000 + n * 100 + i;
    const source = await direct.produce({ kind: 'audio', rtpParameters: {
      codecs: [{ mimeType: 'audio/opus', payloadType: 111, clockRate: 48000, channels: 2 }], encodings: [{ ssrc }],
    } });
    const up = await seats[i].g.consume({ producerId: source.id, rtpCapabilities: G.rtpCapabilities });
    const voice = await seats[i].s.produce({ kind: 'audio', rtpParameters: up.rtpParameters });
    for (let j = 0; j < people; j++) {
      if (j === i) continue;
      const down = await seats[j].s.consume({ producerId: voice.id, rtpCapabilities: S.rtpCapabilities });
      sinks.push(await seats[j].g.produce({ kind: 'audio', rtpParameters: down.rtpParameters }));
    }
    const packet = Buffer.alloc(12 + PAYLOAD, 0x55);
    packet[0] = 0x80;
    packet[1] = 111;
    packet.writeUInt32BE(ssrc, 8);
    sources.push({ source, packet, seq: 0 });
  }
}

let sent = 0;
let next = performance.now();
const clock = setInterval(() => {
  while (performance.now() >= next) {
    next += 20;
    for (const x of sources) {
      x.packet.writeUInt16BE(x.seq & 0xffff, 2);
      x.packet.writeUInt32BE((x.seq * 960) >>> 0, 4);
      x.seq += 1;
      x.source.send(x.packet);
    }
    sent += sources.length;
  }
}, 5);

async function counts() {
  const all = await Promise.all(sinks.map((s) => s.getStats()));
  let received = 0;
  let lost = 0;
  let jitter = 0;
  for (const [s] of all) {
    received += s?.packetCount ?? 0;
    lost += Math.max(0, s?.packetsLost ?? 0);
    jitter = Math.max(jitter, ((s?.jitter ?? 0) / 48000) * 1000);
  }
  return { received, lost, jitter };
}
const cpu = async () => {
  const u = await sut.getResourceUsage();
  return u.ru_utime + u.ru_stime;
};

console.log(`${os.platform()} · ${os.cpus()[0]?.model} · ${people} people per room, ${speakers} speaking at once`);
const rows = [];
let rooms = 0;
for (const target of steps) {
  while (rooms < target) await addRoom(rooms++);
  await new Promise((r) => setTimeout(r, 1500));
  const [c0, k0, s0, t0] = [await counts(), await cpu(), sent, performance.now()];
  await new Promise((r) => setTimeout(r, seconds * 1000));
  const [k1, s1, t1, c1] = [await cpu(), sent, performance.now(), await counts()];
  const wall = (t1 - t0) / 1000;
  const [got, lost] = [c1.received - c0.received, c1.lost - c0.lost];
  rows.push({
    rooms, players: rooms * people, streamsOut: sinks.length,
    // Below 50 the players could not keep up and the row says little about the worker
    'packets/s per speaker': Math.round((s1 - s0) / sources.length / wall),
    'worker CPU % of a core': Math.round((k1 - k0) / 10 / wall),
    'worker RAM MB': Math.round((await sut.getResourceUsage()).ru_maxrss / 1024),
    'loss %': Math.round((lost / Math.max(1, got + lost)) * 10_000) / 100,
    'worst jitter ms': Math.round(c1.jitter * 10) / 10,
    'out Mbit/s': Math.round((got / wall) * (12 + 8 + PAYLOAD + 16 + 28) * 8 / 1e5) / 10,
  });
}
clearInterval(clock);
console.table(rows);
for (const w of [sut, ...players]) w.close();
