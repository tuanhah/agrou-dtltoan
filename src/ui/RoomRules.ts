import { ROOM_RULES, RoomRules, normalizeRules } from '../../shared/roomRules.mjs';

/** One switch per optional rule, for the room settings and the practice setup. */
export const roomRulesHtml = (rules: RoomRules, locked = false): string =>
  ROOM_RULES.map(({ id, nameVi, hintVi }) => `
    <label class="rs-private rs-rule">
      <span><b>${nameVi}</b><small>${hintVi}</small></span>
      <input type="checkbox" class="dtl-switch" data-room-rule="${id}" ${rules[id] ? 'checked' : ''} ${locked ? 'disabled' : ''} />
    </label>`).join('');

export const readRoomRules = (root: ParentNode): RoomRules =>
  normalizeRules(Object.fromEntries(
    [...root.querySelectorAll<HTMLInputElement>('[data-room-rule]')].map((box) => [box.dataset.roomRule, box.checked])
  ));
