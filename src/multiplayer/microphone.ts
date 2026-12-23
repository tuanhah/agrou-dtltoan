import type { VoicePermissionState } from '@/werewolf/ChatVoiceRuntime';
import { voiceSettings } from './VoiceSettings';

export class MicError extends Error {
  constructor(public readonly state: Extract<VoicePermissionState, 'denied' | 'no-device'>, message: string) {
    super(message);
  }
}

function explain(err: unknown): MicError {
  switch ((err as { name?: string } | null)?.name) {
    case 'NotAllowedError':
    case 'PermissionDeniedError':
    case 'SecurityError':
      return new MicError('denied', 'Micro bị chặn. Hãy cho phép micro ở biểu tượng cạnh thanh địa chỉ.');
    case 'NotReadableError':
    case 'AbortError':
      return new MicError('no-device', 'Micro đang được ứng dụng khác dùng.');
    default:
      return new MicError('no-device', 'Không tìm thấy micro. Hãy cắm micro rồi bấm lại.');
  }
}

/** Opens the chosen microphone; one that is gone is replaced by the system's own. */
export async function openMicrophone(): Promise<MediaStream> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    const secure = typeof window === 'undefined' || window.isSecureContext !== false;
    throw new MicError('no-device', secure ? 'Trình duyệt này không hỗ trợ micro.' : 'Micro chỉ dùng được khi mở game bằng HTTPS.');
  }
  const s = voiceSettings.get();
  const audio: MediaTrackConstraints = {
    echoCancellation: s.echoCancellation, noiseSuppression: s.noiseSuppression, autoGainControl: s.autoGainControl,
    channelCount: 1,
  };
  const open = (deviceId: string) =>
    navigator.mediaDevices.getUserMedia({ audio: deviceId ? { ...audio, deviceId: { exact: deviceId } } : audio, video: false });
  try {
    return await open(s.inputId);
  } catch (err) {
    const name = (err as { name?: string } | null)?.name;
    if (!s.inputId || (name !== 'OverconstrainedError' && name !== 'NotFoundError')) throw explain(err);
    try {
      return await open('');
    } catch (again) {
      throw explain(again);
    }
  }
}

export interface SoundDevices {
  inputs: MediaDeviceInfo[];
  outputs: MediaDeviceInfo[];
}

/** Names stay empty until the player has allowed the microphone once. */
export async function listSoundDevices(): Promise<SoundDevices> {
  const all = (await navigator.mediaDevices?.enumerateDevices?.().catch(() => [])) ?? [];
  // Chrome also lists "default" and "communications", which repeat real devices
  const real = all.filter((d) => d.deviceId && d.deviceId !== 'default' && d.deviceId !== 'communications');
  return { inputs: real.filter((d) => d.kind === 'audioinput'), outputs: real.filter((d) => d.kind === 'audiooutput') };
}

export const canChooseOutput = (): boolean =>
  typeof HTMLMediaElement !== 'undefined' && 'setSinkId' in HTMLMediaElement.prototype;

/** Reads how loud a stream is now, 0-1, on the scale the voice meter uses. */
export class LevelMeter {
  private readonly source: MediaStreamAudioSourceNode;
  private readonly analyser: AnalyserNode;
  private readonly samples: Uint8Array<ArrayBuffer>;

  constructor(private readonly ctx: AudioContext, stream: MediaStream) {
    this.source = ctx.createMediaStreamSource(stream);
    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 512;
    this.source.connect(this.analyser);
    this.samples = new Uint8Array(new ArrayBuffer(this.analyser.fftSize));
    if (ctx.state === 'suspended') void ctx.resume().catch(() => {});
  }

  public read(): number {
    this.analyser.getByteTimeDomainData(this.samples);
    let sum = 0;
    for (const v of this.samples) sum += ((v - 128) / 128) ** 2;
    return Math.min(1, Math.sqrt(sum / this.samples.length) * 3.8);
  }

  public close(): void {
    this.source.disconnect();
  }
}

/**
 * Microphone check before (or during) a game: a live meter and a few seconds played back.
 * The recording stays in this page's memory and is dropped after playing.
 */
export class MicTest {
  private stream: MediaStream | null = null;
  private ctx: AudioContext | null = null;
  private meter: LevelMeter | null = null;
  private stopEcho: (() => void) | null = null;
  private run = 0;

  /** `borrowed`: a microphone the game already holds; phones cannot open it twice. */
  public async start(borrowed: MediaStream | null = null): Promise<void> {
    this.stop();
    const run = this.run;
    const stream = borrowed ? borrowed.clone() : await openMicrophone();
    if (run !== this.run) {
      for (const t of stream.getTracks()) t.stop();
      return;
    }
    // A copy has its own switch: checking the microphone never opens the game's one
    for (const t of stream.getAudioTracks()) t.enabled = true;
    this.stream = stream;
    this.ctx = new AudioContext();
    this.meter = new LevelMeter(this.ctx, stream);
  }

  public get running(): boolean {
    return this.stream !== null;
  }

  public level(): number {
    return this.meter?.read() ?? 0;
  }

  /** Records for a moment, then plays it back through the chosen output. */
  public async echo(seconds: number, onPlay: () => void): Promise<void> {
    const { stream } = this;
    if (!stream || typeof MediaRecorder === 'undefined') throw new Error('Trình duyệt này không nghe lại được.');
    const parts: Blob[] = [];
    const rec = new MediaRecorder(stream);
    rec.ondataavailable = (e) => parts.push(e.data);
    await new Promise<void>((resolve) => {
      rec.onstop = () => resolve();
      const timer = window.setTimeout(() => rec.state !== 'inactive' && rec.stop(), seconds * 1000);
      this.stopEcho = () => {
        window.clearTimeout(timer);
        if (rec.state !== 'inactive') rec.stop();
      };
      rec.start();
    });
    if (this.stream !== stream) return;
    const url = URL.createObjectURL(new Blob(parts, { type: rec.mimeType }));
    const audio = new Audio(url) as HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> };
    const { outputId, master } = voiceSettings.get();
    audio.volume = master;
    if (outputId) await audio.setSinkId?.(outputId).catch(() => {});
    onPlay();
    try {
      await new Promise<void>((resolve) => {
        audio.onended = audio.onerror = () => resolve();
        this.stopEcho = () => {
          audio.pause();
          resolve();
        };
        void audio.play().catch(() => resolve());
      });
    } finally {
      URL.revokeObjectURL(url);
      this.stopEcho = null;
    }
  }

  public stop(): void {
    this.run += 1;
    const { stream } = this;
    this.stream = null;
    this.stopEcho?.();
    this.stopEcho = null;
    this.meter?.close();
    this.meter = null;
    for (const t of stream?.getTracks() ?? []) t.stop();
    void this.ctx?.close().catch(() => {});
    this.ctx = null;
  }
}
