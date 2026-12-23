export interface SpiritChatMessage {
  messageId: string;
  senderId: string;
  senderName: string;
  text: string;
  channel: 'living' | 'spirit_forest';
  timestamp: number;
}

export interface SpectatorParticipant {
  playerId: string;
  isAlive: boolean;
}

/**
 * Enforces strict multiplayer information isolation for Map 06 (Spirit Forest).
 * Eliminated players can freely communicate in the Spirit Forest channel and spectate
 * public match state, while active living players NEVER receive spectator messages
 * or hidden spectator information.
 */
export class SpiritSpectatorGuard {
  private messages: SpiritChatMessage[] = [];
  private seq = 1;

  public canAccessSpiritForest(participant: SpectatorParticipant): boolean {
    return !participant.isAlive;
  }

  public postMessage(
    sender: SpectatorParticipant,
    senderName: string,
    text: string,
    requestedChannel: 'living' | 'spirit_forest'
  ): { ok: boolean; error?: string; message?: SpiritChatMessage } {
    if (requestedChannel === 'spirit_forest' && sender.isAlive) {
      return { ok: false, error: 'Active players cannot access the Spirit Forest channel.' };
    }
    if (requestedChannel === 'living' && !sender.isAlive) {
      return {
        ok: false,
        error: 'Eliminated spectators cannot send messages into the active village chat.',
      };
    }

    const msg: SpiritChatMessage = {
      messageId: `chat_${this.seq++}`,
      senderId: sender.playerId,
      senderName,
      text: text.trim().slice(0, 240),
      channel: requestedChannel,
      timestamp: Date.now(),
    };
    this.messages.push(msg);
    return { ok: true, message: msg };
  }

  public getVisibleMessagesFor(viewer: SpectatorParticipant): SpiritChatMessage[] {
    if (viewer.isAlive) {
      // Active players ONLY see living channel — ZERO Spirit Forest leaks!
      return this.messages.filter((m) => m.channel === 'living').map((m) => ({ ...m }));
    }
    // Eliminated spectators may observe public living chat + Spirit Forest chat
    return this.messages.map((m) => ({ ...m }));
  }

  public clear(): void {
    this.messages = [];
  }
}
