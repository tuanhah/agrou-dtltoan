import type { DtlRoomSummary } from '@/auth/dtlAuthClient';
import { setRoomConfig } from '@/werewolf/RoomConfig';

export interface RoomSync {
  /** Starts following a room (null stops). */
  follow: (room: DtlRoomSummary | null) => void;
  /** Takes over a newer version of the followed room; the room socket brings the host's changes. */
  apply: (room: DtlRoomSummary, notify?: boolean) => void;
}

/** Keeps the followed room on its newest version and says when the host changed the settings. */
export function createRoomSync(onRoom: (room: DtlRoomSummary, changedByHost: boolean) => void): RoomSync {
  let room: DtlRoomSummary | null = null;
  return {
    follow: (next) => {
      room = next;
    },
    apply: (next, notify = false) => {
      // An answer sent before a save may arrive after it
      if (!room || next.code !== room.code || (next.revision ?? 0) < (room.revision ?? 0)) return;
      const settings = (r: DtlRoomSummary) => JSON.stringify([r.name, r.maxPlayers, r.timings, r.deck, r.rules, r.micEnabled, r.isPrivate]);
      const changed = settings(next) !== settings(room);
      room = next;
      setRoomConfig(next);
      onRoom(next, notify && changed && !next.isHost);
    },
  };
}
