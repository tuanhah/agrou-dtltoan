import os from 'node:os';
import * as mediasoup from 'mediasoup';
import { VoiceTokens } from './voiceToken.mjs';

/**
 * Mono speech: DTX sends almost nothing in silence. FEC covers losses on the speaker's way up; a
 * packet lost on the way down is sent again (NACK), as the speaker never hears of that loss.
 */
export const OPUS = {
  kind: 'audio', mimeType: 'audio/opus', preferredPayloadType: 111, clockRate: 48000, channels: 2,
  parameters: { useinbandfec: 1, usedtx: 1, minptime: 10 },
  rtcpFeedback: [{ type: 'nack' }],
};
/** Above this a client is not sending speech; its producer is closed. */
const ABUSE_BPS = 160_000;
const SWEEP_MS = 15_000;
/** Voice requests one player may make in half a minute. */
const OPS_PER_WINDOW = 80;
const WINDOW_MS = 30_000;

export class VoiceError extends Error {}

/** Addresses offered to browsers when no public one is set: this computer and its own network. */
function localAddresses() {
  const own = Object.values(os.networkInterfaces()).flat()
    .filter((a) => a && a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254.'))
    .map((a) => a.address);
  return ['127.0.0.1', ...own];
}

/**
 * The media side of voice chat. It never decides who may talk: `RoomHub` hands over, for every
 * listener, the people they may hear, and this class makes the audio streams match exactly that.
 * A browser cannot ask for somebody's stream, so there is nothing to refuse and nothing to leak.
 */
export class VoiceSfu {
  constructor(config) {
    this.config = config;
    this.tokens = new VoiceTokens(config.secret, config.tokenSeconds);
    this.workers = [];
    /** code -> { slot, router, routes, members } */
    this.rooms = new Map();
    /** Set by the hub: the media of a room was lost, its players must join again. */
    this.onReset = null;
    this.closed = false;
  }

  static async start(config) {
    const sfu = new VoiceSfu(config);
    try {
      for (let i = 0; i < config.workers; i++) sfu.workers.push(await sfu.#startWorker(config.port + i));
    } catch (err) {
      sfu.close();
      throw err;
    }
    sfu.sweeper = setInterval(() => void sfu.#sweep().catch(() => {}), SWEEP_MS);
    sfu.sweeper.unref();
    return sfu;
  }

  async #startWorker(firstPort) {
    const worker = await mediasoup.createWorker({ logLevel: 'warn', logTags: ['ice', 'dtls', 'rtp', 'srtp'] });
    const { listenIp, announcedAddress, portIsFixed, workers } = this.config;
    const addresses = listenIp || announcedAddress ? [listenIp || '0.0.0.0'] : localAddresses();
    let server = null;
    let port = firstPort;
    for (; !server; port += workers) {
      try {
        server = await worker.createWebRtcServer({
          listenInfos: addresses.flatMap((ip) => ['udp', 'tcp'].map((protocol) => ({
            protocol, ip, port, ...(announcedAddress ? { announcedAddress } : {}),
          }))),
        });
      } catch (err) {
        // A second local server: take the next free port
        if (portIsFixed || port - firstPort > 40) {
          worker.close();
          throw new Error(`Voice port ${port} cannot be opened: ${err.message}`);
        }
      }
    }
    const slot = { worker, server, port: port - workers, firstPort, rooms: 0 };
    worker.on('died', () => {
      if (this.closed) return;
      console.error('[DTL Voice] Media worker stopped unexpectedly; restarting it.');
      void this.#replace(slot);
    });
    return slot;
  }

  async #replace(slot) {
    const lost = [...this.rooms].filter(([, room]) => room.slot === slot);
    for (const [code] of lost) this.rooms.delete(code);
    this.workers = this.workers.filter((s) => s !== slot);
    for (let wait = 500; !this.closed; wait = Math.min(15_000, wait * 2)) {
      try {
        this.workers.push(await this.#startWorker(slot.firstPort));
        break;
      } catch (err) {
        console.error('[DTL Voice] Restart failed:', err.message);
        await new Promise((done) => setTimeout(done, wait));
      }
    }
    if (!this.closed) for (const [code] of lost) this.onReset?.(code);
  }

  issue(claims, now) {
    return this.tokens.issue(claims, now);
  }
  verify(token, claims, now) {
    return this.tokens.verify(token, claims, now);
  }

  // --- Rules ------------------------------------------------------------------------

  /**
   * `routes`: listener id -> ids they may hear now. Taking a right away happens before this
   * returns: the worker handles messages in order, so not one later packet gets through.
   */
  setRoutes(code, routes) {
    const room = this.rooms.get(code);
    if (!room) return;
    room.routes = routes;
    for (const [id, member] of room.members) this.#gate(room, id, member);
    for (const [id, member] of room.members) {
      for (const [speaker, consumer] of member.consumers) {
        if (this.#allowed(room, id, speaker, consumer.producerId)) continue;
        this.#dropConsumer(member, speaker);
      }
      this.#fill(room, id, member);
    }
  }

  #allowed(room, listener, speaker, producerId) {
    return Boolean(room.routes.get(listener)?.includes(speaker))
      && room.members.get(speaker)?.producer?.id === producerId;
  }

  /** Publishing right: a producer nobody may hear is stopped at the server's door. */
  #gate(room, id, member) {
    if (!member.producer) return;
    const heard = !member.muted && [...room.routes.values()].some((speakers) => speakers.includes(id));
    if (heard && member.producer.paused) void member.producer.resume().catch(() => {});
    if (!heard && !member.producer.paused) void member.producer.pause().catch(() => {});
  }

  #dropConsumer(member, speaker) {
    const consumer = member.consumers.get(speaker);
    if (!consumer) return;
    member.consumers.delete(speaker);
    consumer.close();
    member.notify({ t: 'sfuGone', id: speaker, consumer: consumer.id });
  }

  #fill(room, id, member) {
    if (!member.recv || !member.caps) return;
    for (const speaker of room.routes.get(id) ?? []) {
      const producer = room.members.get(speaker)?.producer;
      if (!producer || member.consumers.has(speaker) || member.opening.has(speaker)) continue;
      void this.#consume(room, id, member, speaker, producer);
    }
  }

  async #consume(room, id, member, speaker, producer) {
    member.opening.add(speaker);
    let consumer = null;
    try {
      consumer = await member.recv.consume({ producerId: producer.id, rtpCapabilities: member.caps, paused: true, enableRtx: true });
    } catch {
      // The stream or the listener left in the meantime
    }
    member.opening.delete(speaker);
    if (!consumer) return;
    // The game may have moved on while the worker was busy
    if (room.members.get(id) !== member || !this.#allowed(room, id, speaker, producer.id)) {
      consumer.close();
      if (room.members.get(id) === member) this.#fill(room, id, member);
      return;
    }
    member.consumers.set(speaker, consumer);
    if (!member.deaf) await consumer.resume().catch(() => {});
    if (member.consumers.get(speaker) !== consumer) return;
    member.notify({ t: 'sfuNew', id: speaker, consumer: consumer.id, producer: producer.id, rtp: consumer.rtpParameters });
  }

  // --- Requests of one player -------------------------------------------------------

  /** The hub has checked the session, the room and the voice token before calling this. */
  async request(code, id, notify, msg, routes) {
    if (msg.op === 'join') return this.#join(code, id, notify, routes);
    const room = this.rooms.get(code);
    const member = room?.members.get(id);
    if (!member) throw new VoiceError('rejoin');
    const now = Date.now();
    if (now - member.windowAt > WINDOW_MS) [member.windowAt, member.ops] = [now, 0];
    if (++member.ops > OPS_PER_WINDOW) throw new VoiceError('busy');
    switch (msg.op) {
      case 'recv': {
        if (member.recv || !room.router.canConsume || typeof msg.caps !== 'object') throw new VoiceError('bad request');
        const transport = await this.#transport(room, member, 'recv');
        member.caps = msg.caps;
        queueMicrotask(() => this.#fill(room, id, member));
        return transport;
      }
      case 'send':
        if (member.send) throw new VoiceError('bad request');
        return this.#transport(room, member, 'send');
      case 'connect': {
        const transport = msg.dir === 'send' ? member.send : member.recv;
        if (!transport) throw new VoiceError('rejoin');
        await transport.connect({ dtlsParameters: msg.dtls });
        return {};
      }
      case 'produce':
        return this.#produce(room, id, member, msg.rtp);
      case 'mute':
        member.muted = msg.on === true;
        this.#gate(room, id, member);
        return {};
      case 'deaf':
        member.deaf = msg.on === true;
        for (const c of member.consumers.values()) await (member.deaf ? c.pause() : c.resume());
        return {};
      default:
        throw new VoiceError('bad request');
    }
  }

  async #room(code, routes) {
    const existing = this.rooms.get(code);
    if (existing) {
      await existing.ready;
      return existing;
    }
    const slot = [...this.workers].sort((a, b) => a.rooms - b.rooms)[0];
    if (!slot) throw new VoiceError('down');
    const room = { slot, router: null, routes, members: new Map(), ready: null };
    slot.rooms += 1;
    this.rooms.set(code, room);
    room.ready = slot.worker.createRouter({ mediaCodecs: [OPUS] }).then((router) => {
      room.router = router;
    });
    try {
      await room.ready;
    } catch (err) {
      if (this.rooms.get(code) === room) this.closeRoom(code);
      throw err;
    }
    return room;
  }

  async #join(code, id, notify, routes) {
    const room = await this.#room(code, routes);
    if (this.rooms.get(code) !== room) throw new VoiceError('rejoin');
    const old = room.members.get(id);
    const member = {
      notify, send: null, recv: null, caps: null, producer: null, consumers: new Map(), opening: new Set(),
      muted: true, deaf: false, windowAt: old?.windowAt ?? Date.now(), ops: (old?.ops ?? 0) + 5,
    };
    if (old) this.#remove(room, id);
    if (member.ops > OPS_PER_WINDOW && Date.now() - member.windowAt < WINDOW_MS) throw new VoiceError('busy');
    room.members.set(id, member);
    return { caps: room.router.rtpCapabilities, bitrate: this.config.bitrate };
  }

  async #transport(room, member, dir) {
    // Reserved before the wait, so two requests at once cannot open two
    member[dir] = { connect: () => Promise.reject(new VoiceError('rejoin')), close() {} };
    const transport = await room.router.createWebRtcTransport({
      webRtcServer: room.slot.server, enableUdp: true, enableTcp: true, preferUdp: true,
      initialAvailableOutgoingBitrate: 300_000, iceConsentTimeout: 20,
    });
    if (![...room.members.values()].includes(member)) {
      transport.close();
      throw new VoiceError('rejoin');
    }
    member[dir] = transport;
    return {
      id: transport.id, iceParameters: transport.iceParameters,
      iceCandidates: transport.iceCandidates, dtlsParameters: transport.dtlsParameters,
    };
  }

  async #produce(room, id, member, rtpParameters) {
    if (!member.send?.produce || member.producer || member.producing) throw new VoiceError('bad request');
    member.producing = true;
    let producer;
    try {
      // The router knows Opus only, so video or screen sharing cannot be published
      producer = await member.send.produce({ kind: 'audio', rtpParameters, paused: true });
    } finally {
      member.producing = false;
    }
    if (room.members.get(id) !== member) {
      producer.close();
      throw new VoiceError('rejoin');
    }
    member.producer = producer;
    this.#gate(room, id, member);
    for (const [other, m] of room.members) if (other !== id) this.#fill(room, other, m);
    return { id: producer.id };
  }

  // --- Leaving ----------------------------------------------------------------------

  #remove(room, id) {
    const member = room.members.get(id);
    if (!member) return;
    room.members.delete(id);
    member.send?.close();
    member.recv?.close();
    for (const other of room.members.values()) this.#dropConsumer(other, id);
  }

  leave(code, id) {
    const room = this.rooms.get(code);
    if (!room) return;
    this.#remove(room, id);
    if (room.members.size === 0) this.closeRoom(code);
  }

  closeRoom(code) {
    const room = this.rooms.get(code);
    if (!room) return;
    this.rooms.delete(code);
    room.slot.rooms -= 1;
    room.router?.close();
    void room.ready?.then(() => room.router?.close(), () => {});
  }

  /** Closes streams far above speech and says so in the log (ids only, never audio). */
  async #sweep() {
    for (const [code, room] of [...this.rooms]) {
      for (const [id, member] of [...room.members]) {
        const { producer } = member;
        if (!producer || producer.paused) continue;
        const stats = await producer.getStats().catch(() => []);
        if (!stats.some((s) => s.bitrate > ABUSE_BPS) || member.producer !== producer) continue;
        console.warn(`[DTL Voice] ${id} in ${code} sent more than speech needs; stream closed.`);
        this.#remove(room, id);
      }
    }
  }

  // --- Numbers for operators --------------------------------------------------------

  async metrics() {
    const out = {
      workers: this.workers.length, rooms: this.rooms.size, members: 0, producers: 0, activeProducers: 0, consumers: 0,
      bitrateInBps: 0, bitrateOutBps: 0, packetsLostIn: 0, packetsIn: 0, jitterMs: 0, rttMs: 0, workerCpuSeconds: 0, workerRssBytes: 0,
    };
    const jitters = [];
    const rtts = [];
    for (const room of this.rooms.values()) {
      for (const m of room.members.values()) {
        out.members += 1;
        if (m.producer) {
          out.producers += 1;
          if (!m.producer.paused) out.activeProducers += 1;
          for (const s of await m.producer.getStats().catch(() => [])) {
            out.bitrateInBps += s.bitrate;
            out.packetsIn += s.packetCount;
            out.packetsLostIn += Math.max(0, s.packetsLost);
            // mediasoup counts jitter in RTP clock units
            jitters.push((s.jitter / 48000) * 1000);
          }
        }
        for (const c of m.consumers.values()) {
          out.consumers += 1;
          for (const s of await c.getStats().catch(() => [])) {
            if (s.type !== 'outbound-rtp') continue;
            out.bitrateOutBps += s.bitrate;
            if (s.roundTripTime) rtts.push(s.roundTripTime);
          }
        }
      }
    }
    const mean = (v) => (v.length ? Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 10) / 10 : 0);
    out.jitterMs = mean(jitters);
    out.rttMs = mean(rtts);
    for (const { worker } of this.workers) {
      const usage = await worker.getResourceUsage().catch(() => null);
      if (!usage) continue;
      out.workerCpuSeconds += (usage.ru_utime + usage.ru_stime) / 1000;
      out.workerRssBytes += usage.ru_maxrss * 1024;
    }
    return out;
  }

  close() {
    this.closed = true;
    clearInterval(this.sweeper);
    this.rooms.clear();
    for (const { worker } of this.workers) worker.close();
  }
}
