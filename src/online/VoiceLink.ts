import type { types } from 'mediasoup-client';
import { exposeForDev } from '@/dev/devMode';
import { voiceSettings } from '@/multiplayer/VoiceSettings';
import type { VoiceStreamMessage } from './protocol';
import type { RoomNetwork } from './RoomNetwork';

/** `idle`: nothing to connect (outside a room, or voice is off there). */
export type VoiceLinkState = 'idle' | 'connecting' | 'connected' | 'lost';

export interface VoiceQuality {
  /** Milliseconds to the voice server and back; null while nothing is measured. */
  rttMs: number | null;
  jitterMs: number | null;
  /** Percent of the audio packets of the last interval that never arrived. */
  lossPercent: number | null;
}

type SinkAudio = HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> };
interface Voice {
  consumer: types.Consumer;
  audio: SinkAudio;
  /** iPhones ignore an element's volume: there the sound goes through a gain node. */
  gain: GainNode | null;
  source: MediaStreamAudioSourceNode | null;
}

const RETRY_MIN_MS = 1_000;
const RETRY_MAX_MS = 15_000;
/** A short radio gap heals by itself; after this the connection is rebuilt. */
const GAP_MS = 4_000;

const volumeIsFixed = (() => {
  let known: boolean | null = null;
  return () => {
    if (known === null) {
      const a = new Audio();
      a.volume = 0.5;
      known = a.volume !== 0.5;
    }
    return known;
  };
})();

/**
 * This player's two audio connections to the voice server: one up, opened with the microphone,
 * and one down with everybody the server lets them hear. The server alone starts and stops
 * streams; this side only plays them.
 */
export class VoiceLink {
  public state: VoiceLinkState = 'idle';
  private device: types.Device | null = null;
  private send: types.Transport | null = null;
  private recv: types.Transport | null = null;
  private producer: types.Producer | null = null;
  private bitrate = 28_000;
  private readonly voices = new Map<string, Voice>();
  private track: MediaStreamTrack | null = null;
  private micOn = false;
  private toldMuted = true;
  private hearing = true;
  private toldDeaf = false;
  /** One step at a time: answers of an older connection must not reach a newer one. */
  private queue: Promise<void> = Promise.resolve();
  private generation = 0;
  /** Streams ended by the server before this side had opened them. */
  private readonly gone = new Set<string>();
  private retryMs = RETRY_MIN_MS;
  private retryTimer = 0;
  private gapTimer = 0;
  private ctx: AudioContext | null = null;
  private lastCounts = { lost: 0, received: 0 };
  private readonly stateListeners = new Set<(s: VoiceLinkState) => void>();

  constructor(private readonly net: RoomNetwork) {
    exposeForDev('__VOICE_LINK__', this);
    net.on('voice', () => this.sync());
    net.on('voiceStream', (msg) => this.onStream(msg));
    net.on('status', (status) => {
      if (status !== 'online') this.reset(status === 'offline' ? 'idle' : 'lost');
    });
    voiceSettings.onChange((now, before) => {
      for (const id of this.voices.keys()) this.applySound(id);
      if (now.outputId !== before.outputId) for (const v of this.voices.values()) this.applyOutput(v);
    });
    // Browsers hold back sound until the player has touched the page
    const wake = () => {
      void this.ctx?.resume().catch(() => {});
      for (const v of this.voices.values()) if (v.audio.paused) void v.audio.play().catch(() => {});
    };
    window.addEventListener('pointerdown', wake);
    window.addEventListener('keydown', wake);
  }

  public onState(cb: (s: VoiceLinkState) => void): void {
    this.stateListeners.add(cb);
  }

  /** The microphone was opened, exchanged or given back. */
  public setStream(stream: MediaStream | null): void {
    this.track = stream?.getAudioTracks()[0] ?? null;
    this.sync();
  }

  /**
   * The microphone button. Push-to-talk switches the track itself, at once; telling the server
   * about every press would cut off the first word.
   */
  public setMicOn(on: boolean): void {
    if (this.micOn === on) return;
    this.micOn = on;
    this.sync();
  }

  public setHearing(on: boolean): void {
    this.hearing = on;
    for (const id of this.voices.keys()) this.applySound(id);
    this.sync();
  }

  // --- Connection -------------------------------------------------------------------

  private setState(state: VoiceLinkState): void {
    if (this.state === state) return;
    this.state = state;
    for (const cb of this.stateListeners) cb(state);
  }

  private wanted(): boolean {
    const { voice, status, room } = this.net;
    return status === 'online' && Boolean(voice.token) && !voice.down && room?.micEnabled !== false;
  }

  private sync(): void {
    const { generation } = this;
    this.queue = this.queue
      .then(() => (generation === this.generation ? this.step(generation) : undefined))
      .catch((err: Error) => {
        if (generation !== this.generation) return;
        // The rights changed on the way; the new ones start another round by themselves
        if (err.message === 'forbidden' || err.message === 'token') return;
        console.warn('[DTL Voice]', err.message);
        this.retry();
      });
  }

  private async step(generation: number): Promise<void> {
    if (!this.wanted()) {
      if (this.state !== 'idle') this.reset('idle');
      return;
    }
    const stale = () => generation !== this.generation;
    if (this.retryTimer) return;
    if (!this.recv) {
      this.setState(this.state === 'lost' ? 'lost' : 'connecting');
      // Loaded with the first room, not with the title screen
      const { Device } = await import('mediasoup-client');
      const joined = await this.net.askVoice<{ caps: types.RtpCapabilities; bitrate: number }>({ op: 'join' });
      const device = await Device.factory();
      await device.load({ routerRtpCapabilities: joined.caps });
      if (stale()) return;
      this.device = device;
      this.bitrate = joined.bitrate;
      this.toldMuted = true;
      this.toldDeaf = false;
      const options = await this.net.askVoice<types.TransportOptions>({ op: 'recv', caps: device.recvRtpCapabilities });
      if (stale()) return;
      this.recv = this.wire(device.createRecvTransport({ ...options, iceServers: this.net.iceServers }), 'recv');
      // Without a stream yet there is no connection to wait for
      this.setState('connected');
    }
    if (this.toldDeaf === this.hearing) {
      await this.net.askVoice({ op: 'deaf', on: !this.hearing });
      this.toldDeaf = !this.hearing;
      if (stale()) return;
    }
    await this.stepMicrophone(stale);
  }

  private async stepMicrophone(stale: () => boolean): Promise<void> {
    const { device, track } = this;
    if (!device || (!track && !this.producer)) return;
    if (track && !this.producer && this.net.voice.channel) {
      if (track.readyState !== 'live' || !device.canProduce('audio')) return;
      if (!this.send) {
        const options = await this.net.askVoice<types.TransportOptions>({ op: 'send' });
        if (stale()) return;
        this.send = this.wire(device.createSendTransport({ ...options, iceServers: this.net.iceServers }), 'send');
      }
      const producer = await this.send.produce({
        track, stopTracks: false, disableTrackOnPause: false,
        codecOptions: { opusStereo: false, opusDtx: true, opusFec: true, opusNack: true, opusMaxAverageBitrate: this.bitrate, opusPtime: 20 },
      });
      if (stale()) return producer.close();
      this.producer = producer;
    } else if (this.producer && this.producer.track !== track) {
      // A closed microphone leaves the line in place, silent, for the next one
      await this.producer.replaceTrack({ track });
    }
    const muted = !this.micOn || !this.track;
    if (this.producer && muted !== this.toldMuted) {
      this.toldMuted = muted;
      await this.net.askVoice({ op: 'mute', on: muted });
    }
  }

  private wire(transport: types.Transport, dir: 'send' | 'recv'): types.Transport {
    transport.on('connect', ({ dtlsParameters }, done, fail) => {
      this.net.askVoice({ op: 'connect', dir, dtls: dtlsParameters }).then(() => done(), fail);
    });
    if (dir === 'send') {
      transport.on('produce', ({ rtpParameters }, done, fail) => {
        this.net.askVoice<{ id: string }>({ op: 'produce', rtp: rtpParameters }).then(done, fail);
      });
    }
    transport.on('connectionstatechange', (state) => {
      if (transport !== this.send && transport !== this.recv) return;
      if (state === 'failed') this.retry();
      else if (state === 'disconnected') {
        window.clearTimeout(this.gapTimer);
        this.gapTimer = window.setTimeout(() => this.retry(), GAP_MS);
      } else if (state === 'connected') {
        window.clearTimeout(this.gapTimer);
        this.retryMs = RETRY_MIN_MS;
        this.setState('connected');
      }
    });
    return transport;
  }

  private retry(): void {
    this.reset('lost');
    this.retryTimer = window.setTimeout(() => {
      this.retryTimer = 0;
      this.sync();
    }, this.retryMs);
    this.retryMs = Math.min(RETRY_MAX_MS, this.retryMs * 2);
  }

  private reset(state: VoiceLinkState): void {
    this.generation += 1;
    // A request that hangs belongs to the old connection: nobody waits for it any more
    this.queue = Promise.resolve();
    window.clearTimeout(this.retryTimer);
    window.clearTimeout(this.gapTimer);
    this.retryTimer = 0;
    for (const id of [...this.voices.keys()]) this.drop(id);
    const { send, recv } = this;
    this.send = this.recv = this.producer = this.device = null;
    send?.close();
    recv?.close();
    this.gone.clear();
    this.lastCounts = { lost: 0, received: 0 };
    if (state === 'idle') {
      void this.ctx?.close().catch(() => {});
      this.ctx = null;
      this.retryMs = RETRY_MIN_MS;
    }
    this.setState(state);
  }

  // --- Hearing ----------------------------------------------------------------------

  private onStream(msg: VoiceStreamMessage): void {
    if (msg.t === 'sfuReset') {
      this.retry();
      return;
    }
    if (msg.t === 'sfuGone') {
      if (this.voices.get(msg.id)?.consumer.id === msg.consumer) this.drop(msg.id);
      else this.gone.add(msg.consumer);
      return;
    }
    const { generation } = this;
    this.queue = this.queue.then(async () => {
      if (generation !== this.generation || !this.recv || this.gone.delete(msg.consumer)) return;
      const consumer = await this.recv.consume({
        id: msg.consumer, producerId: msg.producer, kind: 'audio', rtpParameters: msg.rtp as types.RtpParameters,
      });
      if (generation !== this.generation || this.gone.delete(msg.consumer)) return consumer.close();
      this.play(msg.id, consumer);
    }).catch((err: Error) => {
      if (generation !== this.generation) return;
      console.warn('[DTL Voice]', err.message);
      this.retry();
    });
  }

  private play(id: string, consumer: types.Consumer): void {
    this.drop(id);
    const stream = new MediaStream([consumer.track]);
    const audio = new Audio() as SinkAudio;
    audio.autoplay = true;
    audio.srcObject = stream;
    const voice: Voice = { consumer, audio, gain: null, source: null };
    if (volumeIsFixed()) {
      this.ctx ??= new AudioContext();
      voice.source = this.ctx.createMediaStreamSource(stream);
      voice.gain = this.ctx.createGain();
      voice.source.connect(voice.gain).connect(this.ctx.destination);
      audio.muted = true;
    }
    this.voices.set(id, voice);
    this.applySound(id);
    this.applyOutput(voice);
    void audio.play().catch(() => {});
  }

  private drop(id: string): void {
    const voice = this.voices.get(id);
    if (!voice) return;
    this.voices.delete(id);
    voice.consumer.close();
    voice.audio.pause();
    voice.audio.srcObject = null;
    voice.source?.disconnect();
    voice.gain?.disconnect();
  }

  private applySound(id: string): void {
    const voice = this.voices.get(id);
    if (!voice) return;
    const { volume, muted } = voiceSettings.playerSound(id);
    const level = this.hearing && !muted ? volume * voiceSettings.get().master : 0;
    if (voice.gain) voice.gain.gain.value = level;
    else {
      voice.audio.volume = level;
      voice.audio.muted = level === 0;
    }
  }

  private applyOutput(voice: Voice): void {
    const { outputId } = voiceSettings.get();
    // A device that was unplugged: back to the system's own
    void voice.audio.setSinkId?.(outputId).catch(() => voice.audio.setSinkId?.('').catch(() => {}));
  }

  // --- Quality ----------------------------------------------------------------------

  /** Numbers for the sound panel, measured since the previous call. */
  public async quality(): Promise<VoiceQuality> {
    const out: VoiceQuality = { rttMs: null, jitterMs: null, lossPercent: null };
    let lost = 0;
    let received = 0;
    for (const transport of [this.recv, this.send]) {
      const stats = await transport?.getStats().catch(() => null);
      stats?.forEach((s) => {
        if (s.type === 'candidate-pair' && s.nominated && typeof s.currentRoundTripTime === 'number') {
          out.rttMs = Math.round(s.currentRoundTripTime * 1000);
        }
        if (s.type !== 'inbound-rtp') return;
        lost += Math.max(0, s.packetsLost ?? 0);
        received += s.packetsReceived ?? 0;
        if (typeof s.jitter === 'number') out.jitterMs = Math.max(out.jitterMs ?? 0, Math.round(s.jitter * 1000));
      });
    }
    // Streams that ended take their counts with them, so a difference may be negative
    const [dLost, dReceived] = [lost - this.lastCounts.lost, received - this.lastCounts.received];
    this.lastCounts = { lost, received };
    if (dLost >= 0 && dReceived > 0) out.lossPercent = Math.round((dLost / (dLost + dReceived)) * 1000) / 10;
    return out;
  }

  /** For browser tests: whose sound arrives, and how much of it. */
  public async receivedBytes(): Promise<Record<string, number>> {
    const out: Record<string, number> = {};
    for (const [id, { consumer }] of this.voices) {
      out[id] = 0;
      (await consumer.getStats().catch(() => null))?.forEach((s) => {
        if (s.type === 'inbound-rtp') out[id] += s.bytesReceived ?? 0;
      });
    }
    return out;
  }
}
