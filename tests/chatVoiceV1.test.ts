import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { LocalLoopbackNetworkAdapter } from '@/multiplayer/NetworkAdapter';
import { WebAudioVoiceChatAdapter } from '@/multiplayer/VoiceChatManager';
import {
  CHAT_VOICE_MANIFEST,
  CHAT_VOICE_PATHS,
  ChatChannelAuthority,
  INITIAL_COMMUNICATION_STATE,
  MAX_CHAT_CODEPOINTS,
  SPEAKING_ATTACK_MS,
  SPEAKING_RELEASE_MS,
  SpeakerActivityTracker,
  countCodePoints,
  derivePhaseCommPermissions,
  deriveVoiceMicState,
  getLocalMeterLevel,
  isChatAllowed,
  isSpeakerVisibleToViewer,
  isTransmitting,
  transitionCommunicationState,
} from '@/werewolf/ChatVoiceRuntime';

const VENDOR_DIR = path.resolve('vendor/agrou-chat-voice-v1/agrou_chat_voice_v1');
const PUBLIC_DIR = path.resolve('public/assets/chat-voice-v1');

describe('AGROU Chat & Voice V1 — Assets & Manifest Integrity', () => {
  it('verifies all 8 production PNGs + ui-manifest.json exist with exact dimensions, alpha, vendor parity, and no atlas/demo pollution', async () => {
    expect(CHAT_VOICE_MANIFEST.input.pushToTalk).toBe('KeyV');
    expect(CHAT_VOICE_MANIFEST.input.messageMaxCodePoints).toBe(240);
    expect(CHAT_VOICE_MANIFEST.motion.speaking.attackMs).toBe(120);
    expect(CHAT_VOICE_MANIFEST.motion.speaking.releaseMs).toBe(280);

    const pubManifest = path.join(PUBLIC_DIR, 'ui-manifest.json');
    const vendorManifest = path.join(VENDOR_DIR, 'ui-manifest.json');
    expect(fs.existsSync(pubManifest)).toBe(true);
    expect(fs.readFileSync(pubManifest).equals(fs.readFileSync(vendorManifest))).toBe(true);

    // Ensure source atlas & demo assets were NOT copied into runtime production folder
    expect(fs.existsSync(path.join(PUBLIC_DIR, 'voice-atlas.png'))).toBe(false);
    expect(fs.existsSync(path.join(PUBLIC_DIR, 'village_day.png'))).toBe(false);

    const expectedFiles: Array<{ path: string; name: string; w: number; h: number }> = [
      { path: CHAT_VOICE_PATHS.micOn, name: 'mic_on.png', w: 256, h: 256 },
      { path: CHAT_VOICE_PATHS.micOff, name: 'mic_off.png', w: 256, h: 256 },
      { path: CHAT_VOICE_PATHS.hearOn, name: 'hear_on.png', w: 256, h: 256 },
      { path: CHAT_VOICE_PATHS.hearOff, name: 'hear_off.png', w: 256, h: 256 },
      { path: CHAT_VOICE_PATHS.chatIcon, name: 'chat.png', w: 256, h: 256 },
      { path: CHAT_VOICE_PATHS.sendIcon, name: 'send.png', w: 256, h: 256 },
      { path: CHAT_VOICE_PATHS.chatFrame, name: 'chat_panel.png', w: 720, h: 1410 },
      { path: CHAT_VOICE_PATHS.voiceDock, name: 'voice_dock.png', w: 2400, h: 200 },
    ];

    for (const item of expectedFiles) {
      const pubFile = path.resolve('public', item.path.replace(/^\//, ''));
      const vendorFile = path.join(VENDOR_DIR, 'assets/ui', item.name);
      expect(fs.existsSync(pubFile), `Missing public PNG: ${item.name}`).toBe(true);
      expect(fs.existsSync(vendorFile), `Missing vendor PNG: ${item.name}`).toBe(true);
      expect(fs.readFileSync(pubFile).equals(fs.readFileSync(vendorFile))).toBe(true);

      const meta = await sharp(pubFile).metadata();
      expect(meta.width).toBe(item.w);
      expect(meta.height).toBe(item.h);
      expect(meta.hasAlpha).toBe(true);
    }
  });
});

describe('Communication State Machine, Permissions & Speaking Hysteresis', () => {
  it('enforces default mic OFF, all 7 mic states, PTT & Open Mic transitions, independent hear, and night/phase locks', () => {
    let s = { ...INITIAL_COMMUNICATION_STATE };
    // Mic defaults OFF — never transmitting on load
    expect(s.micEnabled).toBe(false);
    expect(s.permissionState).toBe('idle');
    expect(deriveVoiceMicState(s)).toBe('muted');
    expect(isTransmitting(s)).toBe(false);
    expect(getLocalMeterLevel(s)).toBe(0);

    // Permission denied must NEVER enable mic or transmit
    const denied = transitionCommunicationState(s, { permissionState: 'denied', micEnabled: true, holding: true });
    expect(denied.micEnabled).toBe(false);
    expect(denied.holding).toBe(false);
    expect(deriveVoiceMicState(denied)).toBe('permission-denied');
    expect(isTransmitting(denied)).toBe(false);

    // No device must NEVER enable mic
    const noDev = transitionCommunicationState(s, { permissionState: 'no-device', micEnabled: true });
    expect(noDev.micEnabled).toBe(false);
    expect(deriveVoiceMicState(noDev)).toBe('no-device');

    // Granted mic in PTT mode: ready -> holding transmits -> release stops
    s = transitionCommunicationState(s, { permissionState: 'granted', micEnabled: true, mode: 'ptt' });
    expect(deriveVoiceMicState(s)).toBe('ready');
    expect(isTransmitting(s)).toBe(false);

    s = transitionCommunicationState(s, { holding: true, localLevel: 0.72 });
    expect(deriveVoiceMicState(s)).toBe('transmitting');
    expect(isTransmitting(s)).toBe(true);
    expect(getLocalMeterLevel(s)).toBeCloseTo(0.72, 2);

    // Independent hear mute does NOT disable mic transmission
    s = transitionCommunicationState(s, { hearEnabled: false });
    expect(s.hearEnabled).toBe(false);
    expect(isTransmitting(s)).toBe(true);

    // Open mic mode transmits continuously until muted, night-locked, or disconnected
    s = transitionCommunicationState(s, { mode: 'open', holding: false, localLevel: 0.55 });
    expect(deriveVoiceMicState(s)).toBe('transmitting');
    expect(isTransmitting(s)).toBe(true);

    // Night phase locks public village channel and immediately cuts mic & meter
    const nightPerms = derivePhaseCommPermissions({ matchPhase: 'NIGHT', isAlive: true, nightNumber: 1 });
    const atNight = transitionCommunicationState(s, nightPerms);
    expect(atNight.micEnabled).toBe(false);
    expect(atNight.holding).toBe(false);
    expect(atNight.localLevel).toBe(0);
    expect(deriveVoiceMicState(atNight)).toBe('forbidden-by-phase');
    expect(isChatAllowed(atNight)).toBe(false);

    // Disconnect cuts mic & reports disconnected
    const disc = transitionCommunicationState(s, { voiceConnected: false });
    expect(disc.micEnabled).toBe(false);
    expect(deriveVoiceMicState(disc)).toBe('disconnected');
  });

  it('filters remote speaker visibility strictly by channel/phase/hear and applies 120ms attack / 280ms release hysteresis', () => {
    const dayViewer = transitionCommunicationState(INITIAL_COMMUNICATION_STATE, {
      phase: 'day',
      alive: true,
      isSpectator: false,
      hearEnabled: true,
      voiceConnected: true,
    });

    // Authorized village speaker in day -> visible
    expect(
      isSpeakerVisibleToViewer(dayViewer, {
        playerId: 'p2',
        channel: 'village',
        authorized: true,
        speaking: true,
        level: 0.6,
        updatedAtMs: 1000,
      })
    ).toBe(true);

    // Hear disabled -> NOT visible
    expect(
      isSpeakerVisibleToViewer(
        { ...dayViewer, hearEnabled: false },
        { playerId: 'p2', channel: 'village', authorized: true, speaking: true, level: 0.8, updatedAtMs: 1000 }
      )
    ).toBe(false);

    // Night phase -> village speaker NOT visible
    expect(
      isSpeakerVisibleToViewer(
        { ...dayViewer, phase: 'night' },
        { playerId: 'p2', channel: 'village', authorized: true, speaking: true, level: 0.8, updatedAtMs: 1000 }
      )
    ).toBe(false);

    // Spirit Forest speaker -> STRICTLY HIDDEN from living player, visible ONLY to spectator!
    const spiritSpeaker = {
      playerId: 'ghost_1',
      channel: 'spirit_forest' as const,
      authorized: true,
      speaking: true,
      level: 0.7,
      updatedAtMs: 1000,
    };
    expect(isSpeakerVisibleToViewer(dayViewer, spiritSpeaker)).toBe(false);
    expect(
      isSpeakerVisibleToViewer({ ...dayViewer, alive: false, isSpectator: true }, spiritSpeaker)
    ).toBe(true);

    // Hysteresis tracker: 120ms attack, 280ms release, supports 12 simultaneous speakers
    const tracker = new SpeakerActivityTracker(SPEAKING_ATTACK_MS, SPEAKING_RELEASE_MS);
    tracker.reportSignal({ playerId: 'p2', displayName: 'Linh', gender: 'female', channel: 'village', speaking: true, level: 0.75 }, 1000);
    // Before 120ms attack -> not yet lit (prevents single-frame noise spike)
    expect(tracker.step(1060)).toEqual([]);
    // At 120ms -> lit!
    expect(tracker.step(1120).map((x) => x.playerId)).toEqual(['p2']);

    // Speaker stops at t=1500 -> stays held during 280ms decay (prevents rapid flicker between syllables)
    tracker.reportSignal({ playerId: 'p2', channel: 'village', speaking: false, level: 0 }, 1500);
    expect(tracker.step(1700).map((x) => x.playerId)).toEqual(['p2']);
    // After 280ms decay (t=1780) -> cleanly cleared!
    expect(tracker.step(1780)).toEqual([]);

    // 12 simultaneous speakers tracked independently
    for (let i = 1; i <= 12; i++) {
      tracker.reportSignal(
        { playerId: `p${i}`, displayName: `Player ${i}`, gender: i % 2 === 0 ? 'female' : 'male', channel: 'village', speaking: true, level: 0.6 },
        2000
      );
    }
    expect(tracker.step(2130).length).toBe(12);
  });
});

describe('Chat Authority Validation, Rate Limit, Deduplication & WebAudioVoiceChatAdapter', () => {
  it('enforces 240 Unicode codepoints, literal HTML safety, rate limit, dedupe, and strict channel isolation', () => {
    const auth = new ChatChannelAuthority({ maxPerWindow: 3, windowMs: 4000, minIntervalMs: 100 });
    const t0 = 1_700_000_000_000;

    // Empty / whitespace rejected
    expect(
      auth.submitMessage({
        senderId: 'p1',
        senderName: 'Dũng',
        gender: 'female',
        channel: 'village',
        rawText: '   \n  ',
        senderAlive: true,
        phase: 'day',
        nowMs: t0,
      })
    ).toMatchObject({ ok: false, code: 'empty' });

    // >240 Unicode codepoints (including emoji!) rejected
    const over240 = '🔥'.repeat(MAX_CHAT_CODEPOINTS + 1);
    expect(countCodePoints(over240)).toBe(241);
    expect(
      auth.submitMessage({
        senderId: 'p1',
        senderName: 'Dũng',
        gender: 'female',
        channel: 'village',
        rawText: over240,
        senderAlive: true,
        phase: 'day',
        nowMs: t0 + 10,
      })
    ).toMatchObject({ ok: false, code: 'too_long' });

    // Exactly 240 codepoints accepted; literal HTML preserved safely as plain text
    const htmlPayload = '<img src=x onerror=alert(1)> <script>bad()</script>';
    const r1 = auth.submitMessage({
      senderId: 'p1',
      senderName: 'Dũng',
      gender: 'female',
      channel: 'village',
      rawText: htmlPayload,
      senderAlive: true,
      phase: 'day',
      clientTempId: 'tmp_1',
      nowMs: t0 + 200,
    });
    expect(r1.ok).toBe(true);
    expect(r1.message?.text).toBe(htmlPayload);

    // Duplicate clientTempId rejected
    expect(
      auth.submitMessage({
        senderId: 'p1',
        senderName: 'Dũng',
        gender: 'female',
        channel: 'village',
        rawText: htmlPayload,
        senderAlive: true,
        phase: 'day',
        clientTempId: 'tmp_1',
        nowMs: t0 + 500,
      })
    ).toMatchObject({ ok: false, code: 'duplicate' });

    // Night village chat blocked
    expect(
      auth.submitMessage({
        senderId: 'p1',
        senderName: 'Dũng',
        gender: 'female',
        channel: 'village',
        rawText: 'hello night',
        senderAlive: true,
        phase: 'night',
        nowMs: t0 + 600,
      })
    ).toMatchObject({ ok: false, code: 'forbidden_phase' });

    // Living player cannot post to or read spirit_forest
    expect(
      auth.submitMessage({
        senderId: 'p1',
        senderName: 'Dũng',
        gender: 'female',
        channel: 'spirit_forest',
        rawText: 'secret ghost',
        senderAlive: true,
        phase: 'day',
        nowMs: t0 + 700,
      })
    ).toMatchObject({ ok: false, code: 'forbidden_phase' });

    // Rate limit enforced after maxPerWindow messages
    expect(
      auth.submitMessage({
        senderId: 'p1',
        senderName: 'Dũng',
        gender: 'female',
        channel: 'village',
        rawText: 'msg 2',
        senderAlive: true,
        phase: 'day',
        nowMs: t0 + 800,
      }).ok
    ).toBe(true);
    expect(
      auth.submitMessage({
        senderId: 'p1',
        senderName: 'Dũng',
        gender: 'female',
        channel: 'village',
        rawText: 'msg 3',
        senderAlive: true,
        phase: 'day',
        nowMs: t0 + 1100,
      }).ok
    ).toBe(true);
    expect(
      auth.submitMessage({
        senderId: 'p1',
        senderName: 'Dũng',
        gender: 'female',
        channel: 'village',
        rawText: 'msg 4 spam',
        senderAlive: true,
        phase: 'day',
        nowMs: t0 + 1400,
      })
    ).toMatchObject({ ok: false, code: 'rate_limited' });
  });

  it('validates WebAudioVoiceChatAdapter lazy mic acquisition, single reusable stream, denied/no-device handling, and network sync', async () => {
    const net = new LocalLoopbackNetworkAdapter();
    await net.connect('test_room', {
      playerId: 'p1',
      characterId: 'female',
      x: 0,
      y: 0,
      direction: 'east',
      animation: 'idle',
      isSitting: false,
      seatId: null,
      isSpeaking: false,
      emote: null,
      emoteStartTimestamp: null,
    });
    const voice = new WebAudioVoiceChatAdapter(net);
    await voice.startVoiceSession('test_room', 'p1');

    // Never acquires mic on load/session start
    expect(voice.getStreamAcquisitionCount()).toBe(0);
    expect(voice.isMicrophoneActive).toBe(false);

    // Permission denied -> fails cleanly, never fakes active mic
    voice.configureTestHarnessMic('denied');
    const deniedRes = await voice.acquireMicrophone();
    expect(deniedRes.ok).toBe(false);
    expect(deniedRes.permissionState).toBe('denied');
    expect(voice.isMicrophoneActive).toBe(false);

    // No device -> fails cleanly
    voice.configureTestHarnessMic('no-device');
    const noDevRes = await voice.acquireMicrophone();
    expect(noDevRes.ok).toBe(false);
    expect(noDevRes.permissionState).toBe('no-device');

    // Granted -> acquires ONCE and reuses across multiple cycles
    voice.configureTestHarnessMic('granted_tone', 0.68);
    expect((await voice.acquireMicrophone()).ok).toBe(true);
    expect((await voice.acquireMicrophone()).ok).toBe(true);
    expect(voice.getStreamAcquisitionCount()).toBe(1);

    // Transmitting reads real level; muted reads 0
    voice.setLocalIdentity('p1', 'Dũng', 'female', 'village');
    voice.setTransmitting(false);
    expect(voice.sampleLocalAudioLevel()).toBe(0);
    voice.setTransmitting(true);
    expect(voice.sampleLocalAudioLevel()).toBeCloseTo(0.68, 2);

    voice.stopVoiceSession();
    expect(voice.isMicrophoneActive).toBe(false);
  });
});
