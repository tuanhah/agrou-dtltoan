import { DtlRoomSummary, RoomSettingsInput, getDtlIconPath } from '@/auth/dtlAuthClient';
import { STAGES } from '@/werewolf/PhaseSchedule';
import {
  PHASE_TIMINGS,
  PhaseTimings,
  ROOM_PLAYERS,
  TIMING_PRESETS,
  TIMING_STEP,
  TimedPhaseId,
  TimingPresetId,
  normalizeTimings,
} from '../../shared/phaseTimings.mjs';
import {
  MAX_WEREWOLVES,
  RoleDeck,
  UNIQUE_ROLES,
  UniqueRoleId,
  deckProblem,
  deckSummary,
  normalizeDeck,
  suggestedDeck,
} from '../../shared/roleDeck.mjs';
import { ROLE_DEFINITIONS, RoleId } from '@/werewolf/RoleDefinitions';
import { normalizeRules } from '../../shared/roomRules.mjs';
import { readRoomRules, roomRulesHtml } from './RoomRules';
import './room-settings.css';
import './match-extras.css';

export type RoomSettingsMode = { kind: 'create'; name: string } | { kind: 'edit'; room: DtlRoomSummary };

interface Row {
  id: TimedPhaseId;
  name: string;
  hint: string;
}

const NIGHT: Row[] = [
  { id: 'cupid', name: 'Thần Tình Yêu', hint: 'Đêm đầu tiên' },
  { id: 'seer', name: 'Tiên Tri', hint: 'Soi người chơi' },
  { id: 'guard', name: 'Bảo Vệ', hint: 'Chọn người bảo vệ' },
  { id: 'werewolves', name: 'Ma Sói', hint: 'Chọn mục tiêu' },
  { id: 'white_wolf', name: 'Sói Trắng', hint: 'Đêm chẵn' },
  { id: 'witch', name: 'Phù Thủy', hint: 'Cứu hoặc đầu độc' },
  { id: 'pied_piper', name: 'Kẻ Thổi Sáo', hint: 'Mê hoặc hai người' },
];
const DAY: Row[] = [
  { id: 'election', name: 'Bầu Trưởng Làng', hint: 'Chỉ Ngày 1' },
  { id: 'discussion', name: 'Thảo luận', hint: 'Cùng nhau suy luận' },
  { id: 'vote', name: 'Bỏ phiếu', hint: 'Chọn người nghi ngờ' },
];
const SPECIAL: Row[] = [
  { id: 'hunter', name: 'Thợ Săn', hint: 'Phát súng cuối khi bị loại' },
  { id: 'chief', name: 'Trưởng Làng', hint: 'Chọn người kế nhiệm' },
];
/** Every timed phase the dialog offers; a test keeps this equal to what the engine supports. */
export const ROOM_TIMING_ROWS: readonly Row[] = [...NIGHT, ...DAY, ...SPECIAL];

const PRESET_LABELS: Record<TimingPresetId, string> = { fast: 'Nhanh', default: 'Mặc định', long: 'Dài' };
const CARD_ORDER: RoleId[] = ['werewolf', ...UNIQUE_ROLES, 'villager'];
const FACTION_LABELS = { werewolf: 'Phe Sói', villager: 'Phe Dân', neutral: 'Phe riêng' } as const;
const CLICK_SOUND = '/assets/voting-hud/sfx/target_select.wav';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const iconOf = (id: TimedPhaseId) =>
  id === 'vote' ? '/assets/role-effects/items/vote_token.png' : STAGES[id].icon;

const MOON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#d9c8ff" d="M15.5 2.6A10 10 0 1 0 21.4 17 9 9 0 0 1 15.5 2.6Z"/></svg>';
const SUN = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="5" fill="#f3cf74"/><path stroke="#f3cf74" stroke-width="2" stroke-linecap="round" d="M12 1.5v2.6M12 19.9v2.6M1.5 12h2.6M19.9 12h2.6M4.6 4.6l1.8 1.8M17.6 17.6l1.8 1.8M4.6 19.4l1.8-1.8M17.6 6.4l1.8-1.8"/></svg>';

const rowHtml = (row: Row, value: number, locked: boolean): string => {
  const { min, max } = PHASE_TIMINGS[row.id];
  const off = locked ? 'disabled' : '';
  return `
    <div class="rs-row" data-rs-row="${row.id}">
      <span class="rs-icon"><img src="${iconOf(row.id)}" alt="" /></span>
      <div class="rs-text"><label for="rs-t-${row.id}">${row.name}</label><small>${row.hint}</small></div>
      <div class="rs-stepper" title="Từ ${min} đến ${max} giây">
        <button type="button" data-rs-step="${row.id}" data-dir="-1" aria-label="Giảm thời gian ${row.name}" ${off}>−</button>
        <span class="rs-value"><input id="rs-t-${row.id}" data-rs-time="${row.id}" inputmode="numeric" autocomplete="off" maxlength="3" value="${value}" ${off} /><i>s</i></span>
        <button type="button" data-rs-step="${row.id}" data-dir="1" aria-label="Tăng thời gian ${row.name}" ${off}>+</button>
      </div>
    </div>`;
};

const cardHtml = (id: RoleId, locked: boolean): string => {
  const { nameVi, faction, shortSummaryVi } = ROLE_DEFINITIONS[id];
  const off = locked ? 'disabled' : '';
  const art = `<span class="rs-art"><img src="/assets/cards/${id}.png" alt="" /></span>`;
  const text = `<b>${nameVi}</b><small>${FACTION_LABELS[faction]}</small>`;
  if (id === 'villager') {
    return `<div class="rs-card villager" data-rs-card="${id}" title="Dân Làng tự lấp các chỗ còn trống">${art}${text}<span class="rs-pick"><output id="rs-villagers"></output></span></div>`;
  }
  if (id === 'werewolf') {
    return `<div class="rs-card werewolf" data-rs-card="${id}">${art}${text}
      <div class="rs-stepper"><button type="button" data-rs-wolf="-1" aria-label="Bớt Ma Sói" ${off}>−</button><output id="rs-wolves" aria-label="Số Ma Sói"></output><button type="button" data-rs-wolf="1" aria-label="Thêm Ma Sói" ${off}>+</button></div></div>`;
  }
  return `<button type="button" class="rs-card ${faction}" data-rs-card="${id}" aria-pressed="false" title="${esc(shortSummaryVi)}" ${off}>${art}${text}<span class="rs-pick"></span></button>`;
};

/** The preset these timings match exactly, if any. */
const presetOf = (timings: PhaseTimings): TimingPresetId | null =>
  (Object.keys(TIMING_PRESETS) as TimingPresetId[]).find((p) =>
    ROOM_TIMING_ROWS.every(({ id }) => timings[id] === TIMING_PRESETS[p][id])
  ) ?? null;

/** Why the settings cannot be changed right now, or '' when they can. */
function lockReason(mode: RoomSettingsMode): string {
  if (mode.kind === 'create') return '';
  if (!mode.room.isHost) return 'Chỉ chủ phòng được thay đổi cài đặt.';
  if (mode.room.matchActive) return 'Trận đấu đang diễn ra, chưa thể đổi cài đặt.';
  return '';
}

export function roomSettingsHtml(mode: RoomSettingsMode): string {
  const room = mode.kind === 'edit' ? mode.room : null;
  const reason = lockReason(mode);
  const locked = reason !== '';
  const off = locked ? 'disabled' : '';
  const timings = room ? normalizeTimings(room.timings) : TIMING_PRESETS.default;
  const seats = Array.from({ length: ROOM_PLAYERS.max - ROOM_PLAYERS.min + 1 }, (_, i) => ROOM_PLAYERS.max - i);
  const rows = (list: Row[]) => list.map((r) => rowHtml(r, timings[r.id], locked)).join('');
  const title = room ? 'CÀI ĐẶT PHÒNG' : 'TẠO PHÒNG MỚI';

  return `
    <section class="rs-dialog" role="dialog" aria-modal="true" aria-labelledby="rs-title" tabindex="-1">
      <h1 class="rs-title" id="rs-title">${title}</h1>
      <button type="button" class="dtl-icon-btn rs-close" data-dtl-close aria-label="Đóng"><img src="${getDtlIconPath('close')}" alt="" /></button>
      <form class="rs-form" id="rs-form" novalidate>
        <div class="rs-body">
          <div class="rs-panel rs-room">
            <h2><img src="${getDtlIconPath('settings')}" alt="" />THIẾT LẬP PHÒNG</h2>
            <label for="rs-name">Tên phòng</label>
            <input id="rs-name" class="rs-field" maxlength="32" autocomplete="off" value="${esc(mode.kind === 'create' ? mode.name : mode.room.name)}" ${off} />
            <label for="rs-max">Số người tối đa</label>
            <select id="rs-max" class="rs-field" ${off}>${seats
              .map((n) => `<option value="${n}" ${n === (room?.maxPlayers ?? ROOM_PLAYERS.max) ? 'selected' : ''}>${n} người</option>`)
              .join('')}</select>
            <label for="rs-mode">Đội hình</label>
            <select id="rs-mode" class="rs-field" ${off}>
              <option value="auto">Gợi ý theo số người</option>
              <option value="custom" ${room?.deck ? 'selected' : ''}>Tự chọn vai</option>
            </select>
            <label class="rs-private">
              <span><b>Phòng riêng tư</b><small>Bật để yêu cầu mật khẩu</small></span>
              <input type="checkbox" class="dtl-switch" id="rs-private" ${room?.isPrivate ? 'checked' : ''} ${off} />
            </label>
            <input id="rs-password" class="rs-field" type="password" autocomplete="new-password" aria-label="Mật khẩu phòng"
              placeholder="${room?.isPrivate ? 'Để trống nếu giữ mật khẩu cũ' : 'Mật khẩu, ít nhất 4 ký tự'}" ${room?.isPrivate ? '' : 'hidden'} ${off} />
            <div class="rs-preview"><span>Bản đồ: Làng Ánh Lửa</span><img src="/assets/maps/village-preview.webp" alt="Bản đồ Làng Ánh Lửa" /></div>
          </div>

          <div class="rs-panel rs-times">
            <div class="rs-times-head">
              <div class="rs-tabs" role="tablist">
                <button type="button" role="tab" data-rs-tab="roles" aria-selected="true" aria-controls="rs-tab-roles">VAI TRÒ</button>
                <button type="button" role="tab" data-rs-tab="times" aria-selected="false" aria-controls="rs-tab-times">THỜI GIAN</button>
                <button type="button" role="tab" data-rs-tab="rules" aria-selected="false" aria-controls="rs-tab-rules">LUẬT CHƠI</button>
              </div>
              <button type="button" class="rs-suggest" id="rs-suggest" data-rs-for="roles" ${off}>Dùng đội hình gợi ý</button>
              <div class="rs-presets" data-rs-for="times" hidden role="group" aria-label="Chế độ thời gian">${(Object.keys(PRESET_LABELS) as TimingPresetId[])
                .map((id) => `<button type="button" data-rs-preset="${id}" aria-pressed="${id === presetOf(timings)}" ${off}>${PRESET_LABELS[id]}</button>`)
                .join('')}</div>
            </div>
            <div class="rs-roles" id="rs-tab-roles" role="tabpanel" data-rs-for="roles">
              <div class="rs-cards">${CARD_ORDER.map((id) => cardHtml(id, locked)).join('')}</div>
              <p class="rs-deck" id="rs-deck" role="status"></p>
            </div>
            <div class="rs-rules" id="rs-tab-rules" role="tabpanel" data-rs-for="rules" hidden>
              <p>Tắt hết là luật thường. Người mới nên bật “Đêm đầu yên bình” và “Lật vai người chết”.</p>
              ${roomRulesHtml(normalizeRules(room?.rules), locked)}
            </div>
            <div class="rs-cols" id="rs-tab-times" role="tabpanel" data-rs-for="times" hidden>
              <div class="rs-col"><h3 class="night">${MOON}BAN ĐÊM</h3>${rows(NIGHT)}</div>
              <div class="rs-col">
                <h3>${SUN}BAN NGÀY</h3>${rows(DAY)}
                <h3 class="special">LƯỢT ĐẶC BIỆT</h3>${rows(SPECIAL)}
                <button type="button" class="rs-reset" id="rs-reset" ${off}>
                  <img src="${getDtlIconPath('refresh')}" alt="" />
                  <span><b>Khôi phục mặc định</b><small id="rs-custom"></small></span>
                </button>
              </div>
            </div>
          </div>
        </div>
        <footer class="rs-footer">
          <button type="button" class="dtl-wood-btn brown" data-dtl-close>${locked ? 'ĐÓNG' : 'HỦY'}</button>
          <p class="rs-status${locked ? ' err' : ''}" id="rs-status" role="status">${reason}</p>
          ${locked ? '' : `<button type="submit" class="dtl-wood-btn gold" id="rs-submit">${room ? 'LƯU CÀI ĐẶT' : 'TẠO PHÒNG'}</button>`}
        </footer>
      </form>
    </section>`;
}

export function bindRoomSettings(
  root: HTMLElement,
  mode: RoomSettingsMode,
  opts: {
    /** Saves the settings; resolves to an error message, or null when done. */
    submit: (input: RoomSettingsInput) => Promise<string | null>;
    isSoundOn: () => boolean;
  }
): void {
  const dialog = root.querySelector('.rs-dialog') as HTMLElement;
  const $ = <T extends HTMLElement>(sel: string) => dialog.querySelector(sel) as T;
  const nameEl = $<HTMLInputElement>('#rs-name');
  const maxEl = $<HTMLSelectElement>('#rs-max');
  const modeEl = $<HTMLSelectElement>('#rs-mode');
  const privateEl = $<HTMLInputElement>('#rs-private');
  const passwordEl = $<HTMLInputElement>('#rs-password');
  const status = $('#rs-status');
  const locked = lockReason(mode) !== '';
  const timings: PhaseTimings = normalizeTimings(mode.kind === 'edit' ? mode.room.timings : TIMING_PRESETS.default);
  const ids = ROOM_TIMING_ROWS.map((r) => r.id);

  // In-game shortcuts (movement, emotes) must not react to typing here
  dialog.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Escape') ev.stopPropagation();
  });
  const click = new Audio(CLICK_SOUND);
  click.volume = 0.4;
  dialog.addEventListener('click', (ev) => {
    if (!(ev.target as HTMLElement).closest('button, .dtl-switch') || !opts.isSoundOn()) return;
    click.currentTime = 0;
    void click.play().catch(() => {});
  });
  dialog.focus({ preventScroll: true });

  const showTab = (tab: string) => {
    dialog.querySelectorAll<HTMLElement>('[data-rs-tab]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.rsTab === tab)));
    dialog.querySelectorAll<HTMLElement>('[data-rs-for]').forEach((el) => { el.hidden = el.dataset.rsFor !== tab; });
  };
  dialog.querySelectorAll<HTMLElement>('[data-rs-tab]').forEach((b) => b.addEventListener('click', () => showTab(b.dataset.rsTab!)));

  const seats = () => Number(maxEl.value);
  /** The host's own line-up; null follows the suggestion for the table size. */
  let picked: RoleDeck | null = mode.kind === 'edit' && mode.room.deck ? normalizeDeck(mode.room.deck) : null;
  const deckNow = (): RoleDeck => picked ?? suggestedDeck(seats());

  const paintDeck = () => {
    const deck = deckNow();
    const { wolves, specials, villagers } = deckSummary(deck, seats());
    for (const id of UNIQUE_ROLES) $(`[data-rs-card="${id}"]`).setAttribute('aria-pressed', String(id in deck));
    $('#rs-wolves').textContent = String(deck.werewolf);
    $('#rs-villagers').textContent = villagers > 0 ? `× ${villagers}` : '× 0';
    $('.rs-card.villager[data-rs-card="villager"]').classList.toggle('none', villagers <= 0);
    if (!locked) {
      $<HTMLButtonElement>('[data-rs-wolf="-1"]').disabled = deck.werewolf <= 1;
      $<HTMLButtonElement>('[data-rs-wolf="1"]').disabled = deck.werewolf >= MAX_WEREWOLVES;
      $<HTMLButtonElement>('#rs-suggest').disabled = picked === null;
    }
    modeEl.value = picked ? 'custom' : 'auto';
    const problem = deckProblem(deck, seats());
    const line = $('#rs-deck');
    line.classList.toggle('err', problem !== null);
    line.textContent = problem ?? `${seats()} người: ${wolves} Sói · ${specials} vai đặc biệt · ${villagers} Dân Làng (tự lấp chỗ trống)`;
    // Times of roles nobody will get are still editable, just visibly unused
    for (const { id, hint } of [...NIGHT, ...SPECIAL]) {
      const unused = id !== 'werewolves' && id !== 'chief' && !(id in deck);
      const row = $(`[data-rs-row="${id}"]`);
      row.classList.toggle('unused', unused);
      row.querySelector('small')!.textContent = unused ? 'Không có trong ván' : hint;
    }
  };
  paintDeck();
  if (locked) return;

  const editDeck = (change: (deck: RoleDeck) => void) => {
    const next = { ...deckNow() };
    change(next);
    picked = next;
    paintDeck();
    showSummary();
  };
  dialog.querySelectorAll<HTMLElement>('button[data-rs-card]').forEach((card) => {
    const id = card.dataset.rsCard as UniqueRoleId;
    card.addEventListener('click', () => editDeck((d) => { if (id in d) delete d[id]; else d[id] = 1; }));
  });
  dialog.querySelectorAll<HTMLElement>('[data-rs-wolf]').forEach((b) => {
    b.addEventListener('click', () => editDeck((d) => { d.werewolf += Number(b.dataset.rsWolf); }));
  });
  const useSuggested = () => {
    picked = null;
    paintDeck();
    showSummary();
  };
  $('#rs-suggest').addEventListener('click', useSuggested);

  const showSummary = () => {
    status.classList.remove('err');
    status.textContent = `${nameEl.value.trim() || 'Chưa đặt tên'} · ${maxEl.value} người · ${deckSummary(deckNow(), seats()).wolves} Sói`;
  };

  const paintTimes = () => {
    for (const id of ids) {
      $<HTMLInputElement>(`[data-rs-time="${id}"]`).value = String(timings[id]);
      $<HTMLButtonElement>(`[data-rs-step="${id}"][data-dir="-1"]`).disabled = timings[id] <= PHASE_TIMINGS[id].min;
      $<HTMLButtonElement>(`[data-rs-step="${id}"][data-dir="1"]`).disabled = timings[id] >= PHASE_TIMINGS[id].max;
    }
    const preset = presetOf(timings);
    dialog.querySelectorAll<HTMLElement>('[data-rs-preset]').forEach((b) => {
      b.setAttribute('aria-pressed', String(b.dataset.rsPreset === preset));
    });
    $('#rs-custom').textContent = preset ? 'Đặt lại toàn bộ thời gian lượt.' : 'Thời gian đang tùy chỉnh.';
  };

  const setTime = (id: TimedPhaseId, value: number) => {
    Object.assign(timings, normalizeTimings({ ...timings, [id]: Number.isFinite(value) ? value : timings[id] }));
    paintTimes();
  };
  const usePreset = (preset: TimingPresetId) => {
    Object.assign(timings, TIMING_PRESETS[preset]);
    paintTimes();
  };

  dialog.querySelectorAll<HTMLButtonElement>('[data-rs-step]').forEach((b) => {
    const id = b.dataset.rsStep as TimedPhaseId;
    b.addEventListener('click', () => setTime(id, timings[id] + Number(b.dataset.dir) * TIMING_STEP));
  });
  const readTyped = (input: HTMLInputElement) =>
    setTime(input.dataset.rsTime as TimedPhaseId, input.value.trim() === '' ? NaN : Number(input.value));
  dialog.querySelectorAll<HTMLInputElement>('[data-rs-time]').forEach((input) => {
    input.addEventListener('focus', () => input.select());
    input.addEventListener('input', () => { input.value = input.value.replace(/\D/g, ''); });
    input.addEventListener('change', () => readTyped(input));
  });
  dialog.querySelectorAll<HTMLElement>('[data-rs-preset]').forEach((b) => {
    b.addEventListener('click', () => usePreset(b.dataset.rsPreset as TimingPresetId));
  });
  $('#rs-reset').addEventListener('click', () => usePreset('default'));

  modeEl.addEventListener('change', () => {
    if (modeEl.value === 'auto') return useSuggested();
    editDeck(() => {});
    showTab('roles');
  });
  nameEl.addEventListener('input', showSummary);
  maxEl.addEventListener('change', () => {
    paintDeck();
    showSummary();
  });
  privateEl.addEventListener('change', () => {
    passwordEl.hidden = !privateEl.checked;
    if (privateEl.checked) passwordEl.focus();
  });

  const fail = (message: string, field?: HTMLElement) => {
    status.classList.add('err');
    status.textContent = message;
    field?.focus();
  };

  let sending = false;
  $('#rs-form').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    if (sending) return;
    // Enter inside a time box submits before its change event
    if (document.activeElement instanceof HTMLInputElement && document.activeElement.dataset.rsTime) {
      readTyped(document.activeElement);
    }
    const name = nameEl.value.trim();
    if (Array.from(name).length < 2) return fail('Tên phòng cần ít nhất 2 ký tự.', nameEl);
    const keepsPassword = mode.kind === 'edit' && mode.room.isPrivate && passwordEl.value === '';
    if (privateEl.checked && !keepsPassword && passwordEl.value.length < 4) {
      return fail('Mật khẩu cần ít nhất 4 ký tự.', passwordEl);
    }
    const problem = deckProblem(deckNow(), seats());
    if (problem) {
      showTab('roles');
      return fail(problem);
    }
    const button = $<HTMLButtonElement>('#rs-submit');
    sending = true;
    button.disabled = true;
    const error = await opts.submit({
      name,
      maxPlayers: Number(maxEl.value),
      deck: picked,
      rules: readRoomRules(dialog),
      isPrivate: privateEl.checked,
      password: privateEl.checked ? passwordEl.value : '',
      timings: { ...timings },
    });
    sending = false;
    button.disabled = false;
    if (error) fail(error);
  });

  paintTimes();
  showSummary();
}
