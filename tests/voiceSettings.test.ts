import { describe, expect, it } from 'vitest';
import { DEFAULT_VOICE_SETTINGS, parseVoiceSettings } from '@/multiplayer/VoiceSettings';
import {
  INITIAL_COMMUNICATION_STATE, derivePhaseCommPermissions, deriveVoiceMicState, isSpeakerVisibleToViewer, isTransmitting,
  transitionCommunicationState, voiceChannelOf,
} from '@/werewolf/ChatVoiceRuntime';

describe('Saved sound settings', () => {
  it('survives damaged data and keeps numbers in range', () => {
    expect(parseVoiceSettings('{rác')).toEqual(DEFAULT_VOICE_SETTINGS);
    expect(parseVoiceSettings('null')).toEqual(DEFAULT_VOICE_SETTINGS);
    const s = parseVoiceSettings(JSON.stringify({ master: 7, mode: 'x', echoCancellation: false, players: { a: { volume: -1, muted: true }, b: null } }));
    expect(s).toMatchObject({ master: 1, mode: 'ptt', echoCancellation: false, noiseSuppression: true });
    expect(s.players).toEqual({ a: { volume: 0, muted: true }, b: { volume: 1, muted: false } });
  });
});

describe('The server grant decides on this screen too', () => {
  const night = { ...INITIAL_COMMUNICATION_STATE, ...derivePhaseCommPermissions({ matchPhase: 'NIGHT', isAlive: true, nightNumber: 1 }), permissionState: 'granted' as const };
  it('lets a wolf talk at night only with the grant', () => {
    const on = { micEnabled: true, mode: 'open' as const };
    expect(isTransmitting(transitionCommunicationState(night, on))).toBe(false);
    const wolf = transitionCommunicationState(night, { ...on, voiceGrant: 'wolf_pack' });
    expect([isTransmitting(wolf), voiceChannelOf(wolf)]).toEqual([true, 'wolf_pack']);
    const after = transitionCommunicationState(wolf, { voiceGrant: null });
    expect([after.micEnabled, deriveVoiceMicState(after)]).toEqual([false, 'forbidden-by-phase']);
    // By day the server can close the channel as well
    expect(deriveVoiceMicState({ ...INITIAL_COMMUNICATION_STATE, voiceGrant: null })).toBe('forbidden-by-phase');
  });
  it('shows a speaking wolf to wolves only', () => {
    const speaker = { playerId: 'w', channel: 'wolf_pack' as const, authorized: true, speaking: true, level: 0.8, updatedAtMs: 0 };
    expect(isSpeakerVisibleToViewer({ ...night, voiceGrant: 'wolf_pack' }, speaker)).toBe(true);
    expect(isSpeakerVisibleToViewer({ ...night, voiceGrant: null }, speaker)).toBe(false);
    expect(isSpeakerVisibleToViewer({ ...night, alive: false, isSpectator: true, voiceGrant: 'spirit_forest' }, speaker)).toBe(false);
  });
});
