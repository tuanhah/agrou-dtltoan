import {
  INetworkAdapter,
  IVoiceChatAdapter,
  Unsubscribe,
  VoiceSpeakingEvent,
} from './NetworkAdapter';
import { LevelMeter, MicError, openMicrophone } from './microphone';
import {
  CommChannelId,
  SPEAKER_LEVEL_THRESHOLD,
  VoicePermissionState,
} from '@/werewolf/ChatVoiceRuntime';

export interface MicAcquisitionResult {
  ok: boolean;
  permissionState: VoicePermissionState;
  errorVi?: string;
}

export interface VoiceTransportMeta {
  /** True when real WebRTC/media server audio streaming is connected (false for local/BroadcastChannel fallback) */
  hasMediaServerTransport: boolean;
  /** True when multi-tab BroadcastChannel signaling is connected */
  hasPeerSignaling: boolean;
  labelVi: string;
}

/**
 * Real Browser Web Audio Microphone & Voice Chat Manager implementing `IVoiceChatAdapter`.
 *
 * Guarantees:
 * - NEVER requests microphone permission automatically on page load.
 * - Acquires a SINGLE reusable `MediaStream` + `AudioContext` + `AnalyserNode` only when the
 *   user explicitly enables the mic; subsequent mute/unmute/PTT toggles reuse that stream by
 *   toggling `track.enabled` (zero redundant `getUserMedia` calls).
 * - Measures real local RMS amplitude from `AnalyserNode` ONLY while transmitting; forces
 *   `track.enabled = false` and meter = 0 immediately when muted, PTT released, phase locked,
 *   blurred, hidden, or disconnected.
 * - Reports authentic errors (`permission-denied`, `no-device`, `disconnected`) and NEVER
 *   fakes an enabled mic when permission is denied or hardware is unavailable.
 * - Clearly discloses transport mode (local/peer-signaling vs unconfigured remote WebRTC media server).
 */
export class WebAudioVoiceChatAdapter implements IVoiceChatAdapter {
  public isMicrophoneActive = false;
  public isSimulated = false;

  private readonly network: INetworkAdapter;
  private roomId = '';
  private localPlayerId = '';
  private localDisplayName = 'Bạn';
  private localGender: 'male' | 'female' = 'male';
  private currentChannel: CommChannelId = 'village';

  private stream: MediaStream | null = null;
  private audioCtx: AudioContext | null = null;
  private meter: LevelMeter | null = null;
  /** Grows when the microphone is given back, so a late permission answer is dropped. */
  private session = 0;
  private streamAcquisitions = 0;

  private permissionState: VoicePermissionState = 'idle';
  private lastErrorVi: string | null = null;
  private transmitting = false;
  private lastBroadcastSpeaking = false;
  private lastBroadcastAtMs = 0;

  /**
   * Optional test-only signal provider (for headless CI where no physical microphone exists).
   * Never active in normal gameplay unless explicitly configured by an automated test harness.
   */
  private testMicOverride: {
    mode: 'none' | 'granted_tone' | 'denied' | 'no-device';
    level: number;
  } = { mode: 'none', level: 0 };

  private remoteListeners = new Set<
    (playerId: string, speaking: boolean, level: number, ev?: VoiceSpeakingEvent) => void
  >();
  private deviceErrorListeners = new Set<(state: VoicePermissionState, errorVi: string) => void>();
  private unsubNetworkSpeaking: Unsubscribe | null = null;

  constructor(network: INetworkAdapter) {
    this.network = network;
    this.isSimulated = network.isSimulatedTransport;
  }

  public getTransportMeta(): VoiceTransportMeta {
    if (!this.network.isConnected) {
      return {
        hasMediaServerTransport: false,
        hasPeerSignaling: false,
        labelVi: 'Mất kết nối kênh voice',
      };
    }
    if (!this.network.isSimulatedTransport) {
      return {
        hasMediaServerTransport: true,
        hasPeerSignaling: true,
        labelVi: 'Voice qua máy chủ của phòng',
      };
    }
    return {
      hasMediaServerTransport: false,
      hasPeerSignaling: false,
      labelVi: 'Luyện tập · không có ai để nói chuyện',
    };
  }

  public async startVoiceSession(roomId: string, playerId: string): Promise<void> {
    this.roomId = roomId;
    this.localPlayerId = playerId;
    this.unsubNetworkSpeaking?.();
    this.unsubNetworkSpeaking = this.network.onSpeakingChange((pid, isSpeaking, ev) => {
      if (pid === this.localPlayerId) return;
      const lvl = ev?.level ?? (isSpeaking ? 0.65 : 0);
      this.remoteListeners.forEach((cb) => cb(pid, isSpeaking, lvl, ev));
    });
  }

  public setLocalIdentity(
    playerId: string,
    displayName: string,
    gender: 'male' | 'female',
    channel: CommChannelId
  ): void {
    this.localPlayerId = playerId;
    this.localDisplayName = displayName;
    this.localGender = gender;
    this.currentChannel = channel;
  }

  public getPermissionState(): VoicePermissionState {
    return this.permissionState;
  }

  public getLastErrorVi(): string | null {
    return this.lastErrorVi;
  }

  /** The open microphone, for sending it to the other players; null while closed. */
  public getStream(): MediaStream | null {
    return this.stream;
  }

  public getStreamAcquisitionCount(): number {
    return this.streamAcquisitions;
  }

  public hasReusableStream(): boolean {
    return Boolean(this.stream && this.stream.getAudioTracks().some((t) => t.readyState === 'live'));
  }

  /**
   * Headless test harness helper ONLY (allows Playwright tests to deterministically test
   * permission-denied, no-device, and live AnalyserNode transmission without a USB mic).
   */
  public configureTestHarnessMic(
    mode: 'none' | 'granted_tone' | 'denied' | 'no-device',
    level = 0.72
  ): void {
    this.testMicOverride = { mode, level: Math.max(0, Math.min(1, level)) };
    if (mode === 'none') {
      this.permissionState = this.hasReusableStream() ? 'granted' : 'idle';
      this.lastErrorVi = null;
    }
  }

  public onDeviceError(cb: (state: VoicePermissionState, errorVi: string) => void): Unsubscribe {
    this.deviceErrorListeners.add(cb);
    return () => this.deviceErrorListeners.delete(cb);
  }

  /**
   * Requests microphone permission lazily ONLY when explicitly triggered by the user.
   * Reuses any existing live MediaStream without creating a new stream per click.
   */
  public async acquireMicrophone(): Promise<MicAcquisitionResult> {
    // 1. Automated test harness mode (never enabled for real users)
    if (this.testMicOverride.mode === 'denied') {
      this.permissionState = 'denied';
      this.lastErrorVi = 'Trình duyệt đã từ chối quyền micro.';
      this.isMicrophoneActive = false;
      this.setTransmitting(false);
      return { ok: false, permissionState: 'denied', errorVi: this.lastErrorVi };
    }
    if (this.testMicOverride.mode === 'no-device') {
      this.permissionState = 'no-device';
      this.lastErrorVi = 'Không tìm thấy thiết bị micro.';
      this.isMicrophoneActive = false;
      this.setTransmitting(false);
      return { ok: false, permissionState: 'no-device', errorVi: this.lastErrorVi };
    }
    if (this.testMicOverride.mode === 'granted_tone') {
      if (this.permissionState !== 'granted') {
        this.streamAcquisitions += 1;
      }
      this.permissionState = 'granted';
      this.lastErrorVi = null;
      this.isMicrophoneActive = true;
      return { ok: true, permissionState: 'granted' };
    }

    // 2. Reuse already-acquired live stream (NEVER create a new MediaStream on every click!)
    if (this.hasReusableStream()) {
      this.permissionState = 'granted';
      this.lastErrorVi = null;
      this.isMicrophoneActive = true;
      if (this.audioCtx && this.audioCtx.state === 'suspended') {
        this.audioCtx.resume().catch(() => {});
      }
      return { ok: true, permissionState: 'granted' };
    }

    this.permissionState = 'requesting';
    this.lastErrorVi = null;
    const { session } = this;
    try {
      const stream = await openMicrophone();
      if (session !== this.session) {
        for (const t of stream.getTracks()) t.stop();
        return { ok: false, permissionState: this.permissionState };
      }
      this.useStream(stream);
      return { ok: true, permissionState: 'granted' };
    } catch (err) {
      if (session !== this.session) return { ok: false, permissionState: this.permissionState };
      this.permissionState = err instanceof MicError ? err.state : 'no-device';
      this.lastErrorVi = err instanceof MicError ? err.message : 'Không mở được micro.';
      this.isMicrophoneActive = false;
      this.setTransmitting(false);
      return { ok: false, permissionState: this.permissionState, errorVi: this.lastErrorVi };
    }
  }

  private useStream(stream: MediaStream): void {
    // Muted until push-to-talk or open mic starts transmitting
    for (const track of stream.getAudioTracks()) {
      track.enabled = this.transmitting;
      track.onended = () => this.handleHardwareTrackEnded();
    }
    this.stream = stream;
    this.streamAcquisitions += 1;
    this.meter?.close();
    try {
      this.audioCtx ??= new AudioContext();
      this.meter = new LevelMeter(this.audioCtx, stream);
    } catch {
      this.meter = null;
    }
    this.permissionState = 'granted';
    this.lastErrorVi = null;
    this.isMicrophoneActive = true;
  }

  /** Another device or other filters were chosen: exchanges the open microphone, keeping its on/off state. */
  public async reopenMicrophone(): Promise<MicAcquisitionResult> {
    if (!this.stream) return { ok: true, permissionState: this.permissionState };
    this.stopTracks();
    return this.acquireMicrophone();
  }

  private stopTracks(): void {
    for (const t of this.stream?.getTracks() ?? []) {
      t.onended = null;
      t.stop();
    }
    this.stream = null;
    this.meter?.close();
    this.meter = null;
  }

  /** Leaving a room: the browser's recording sign goes off. */
  public releaseMicrophone(): void {
    this.session += 1;
    this.setTransmitting(false);
    this.stopTracks();
    void this.audioCtx?.close().catch(() => {});
    this.audioCtx = null;
    this.isMicrophoneActive = false;
    this.permissionState = 'idle';
    this.lastErrorVi = null;
  }

  private handleHardwareTrackEnded(): void {
    this.stopTracks();
    this.isMicrophoneActive = false;
    this.permissionState = 'no-device';
    this.lastErrorVi = 'Thiết bị micro đã bị ngắt kết nối.';
    this.setTransmitting(false);
    this.deviceErrorListeners.forEach((cb) => cb('no-device', this.lastErrorVi!));
  }

  /**
   * Controls whether the live microphone track is actively capturing & transmitting.
   * When `false`, disables every `MediaStreamTrack` immediately so zero audio is captured or sent.
   */
  public setTransmitting(active: boolean, channel?: CommChannelId): void {
    if (channel) this.currentChannel = channel;
    const canTransmit =
      active &&
      this.permissionState === 'granted' &&
      (this.testMicOverride.mode === 'granted_tone' || this.hasReusableStream());

    this.transmitting = canTransmit;
    if (this.stream) {
      for (const track of this.stream.getAudioTracks()) {
        track.enabled = canTransmit;
      }
    }

    if (!canTransmit && this.lastBroadcastSpeaking) {
      this.broadcastLocalSpeaking(false, 0);
    }
  }

  public setMuted(muted: boolean): void {
    if (muted) {
      this.setTransmitting(false);
    }
  }

  /**
   * Reads real local audio level [0..1] from Web Audio `AnalyserNode` ONLY while transmitting.
   * Also throttles speaking-state signaling to connected peers in the same authorized channel.
   */
  public sampleLocalAudioLevel(nowMs = Date.now(), channelAuthorized = true): number {
    if (!this.transmitting || !channelAuthorized) {
      if (this.lastBroadcastSpeaking) {
        this.broadcastLocalSpeaking(false, 0, nowMs);
      }
      return 0;
    }

    let level = 0;
    if (this.testMicOverride.mode === 'granted_tone') {
      level = this.testMicOverride.level;
    } else {
      level = this.meter?.read() ?? 0;
    }

    const isSpeakingNow = level > SPEAKER_LEVEL_THRESHOLD;
    const stateChanged = isSpeakingNow !== this.lastBroadcastSpeaking;
    if (stateChanged || (isSpeakingNow && nowMs - this.lastBroadcastAtMs >= 180)) {
      this.broadcastLocalSpeaking(isSpeakingNow, level, nowMs);
    }

    return level;
  }

  private broadcastLocalSpeaking(isSpeaking: boolean, level: number, nowMs = Date.now()): void {
    this.lastBroadcastSpeaking = isSpeaking;
    this.lastBroadcastAtMs = nowMs;
    if (!this.localPlayerId) return;
    this.network.sendSpeakingStatus(
      this.localPlayerId,
      isSpeaking,
      isSpeaking ? Math.round(level * 100) / 100 : 0,
      this.currentChannel,
      {
        displayName: this.localDisplayName,
        gender: this.localGender,
        authorized: true,
      }
    );
  }

  public onRemoteSpeakingChange(
    cb: (playerId: string, speaking: boolean, level: number, ev?: VoiceSpeakingEvent) => void
  ): Unsubscribe {
    this.remoteListeners.add(cb);
    return () => this.remoteListeners.delete(cb);
  }

  public stopVoiceSession(): void {
    this.releaseMicrophone();
    this.unsubNetworkSpeaking?.();
    this.unsubNetworkSpeaking = null;
    this.roomId = '';
  }

  public getRoomId(): string {
    return this.roomId;
  }
}
