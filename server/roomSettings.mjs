import { ROOM_PLAYERS, normalizeTimings } from '../shared/phaseTimings.mjs';
import { deckProblem, normalizeDeck } from '../shared/roleDeck.mjs';
import { normalizeRules } from '../shared/roomRules.mjs';

/** Playable maps; the first one is the default. */
export const ROOM_MAP_IDS = Object.freeze(['lang_anh_lua']);

/**
 * Checks the settings of a new room, or of `current` when it is being edited.
 * `tools`: the account server's own `normalizeDisplayName` and `hashPassword`.
 */
export function checkRoomSettings(input, current, { normalizeDisplayName, hashPassword }) {
  const { name, maxPlayers, deck, isPrivate, password, timings, rules, mapId } = input;
  if (mapId !== undefined && mapId !== null && !ROOM_MAP_IDS.includes(mapId)) {
    return { status: 400, error: 'Bản đồ không hợp lệ.' };
  }
  const cleanName = normalizeDisplayName(name);
  if (Array.from(cleanName).length < 2 || Array.from(cleanName).length > 32) {
    return { status: 400, error: 'Tên phòng phải từ 2–32 ký tự.' };
  }
  const cap = Number(maxPlayers);
  if (!Number.isInteger(cap) || cap < ROOM_PLAYERS.min || cap > ROOM_PLAYERS.max) {
    return { status: 400, error: `Số người tối đa phải từ ${ROOM_PLAYERS.min} đến ${ROOM_PLAYERS.max}.` };
  }
  if (current && cap < current.players.length) {
    return { status: 400, error: `Phòng đang có ${current.players.length} người, không thể giảm xuống ${cap}.` };
  }
  const priv = Boolean(isPrivate);
  const newPassword = String(password ?? '');
  // Editing a room that is already private: an empty field keeps the old password
  const keepPassword = priv && Boolean(current?.passwordHash) && newPassword === '';
  if (priv && !keepPassword && newPassword.length < 4) {
    return { status: 400, error: 'Phòng riêng tư cần mật khẩu ít nhất 4 ký tự.' };
  }
  // No deck means the suggested line-up for however many people play
  const cleanDeck = deck ? normalizeDeck(deck) : null;
  const problem = cleanDeck && deckProblem(cleanDeck, cap);
  if (problem) return { status: 400, error: problem };
  return {
    settings: {
      name: cleanName,
      maxPlayers: cap,
      mode: cleanDeck ? 'Tự chọn vai' : 'Cổ điển',
      mapId: ROOM_MAP_IDS[0],
      deck: cleanDeck,
      isPrivate: priv,
      passwordHash: !priv ? null : keepPassword ? current.passwordHash : hashPassword(newPassword),
      timings: normalizeTimings(timings),
      rules: normalizeRules(rules),
    },
  };
}
