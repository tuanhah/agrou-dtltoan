import { PhaseTimings, normalizeTimings } from '../../shared/phaseTimings.mjs';
import { RoleDeck, normalizeDeck } from '../../shared/roleDeck.mjs';

/** Settings of the room the player is in, read when a match starts. */
export interface RoomConfig {
  timings: PhaseTimings;
  /** Line-up picked by the host; null means the suggested one for the number of players. */
  deck: RoleDeck | null;
  maxPlayers: number | null;
}

const read = (room?: { timings?: unknown; deck?: unknown; maxPlayers?: number } | null): RoomConfig => ({
  timings: normalizeTimings(room?.timings),
  deck: room?.deck ? normalizeDeck(room.deck) : null,
  maxPlayers: room?.maxPlayers ?? null,
});

let current = read();

/** No room (quick play) means the defaults. */
export function setRoomConfig(room?: Parameters<typeof read>[0]): void {
  current = read(room);
}

export function getRoomConfig(): RoomConfig {
  return current;
}
