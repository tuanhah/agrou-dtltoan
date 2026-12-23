import { getDtlIconPath } from '@/auth/dtlAuthClient';
import { MicTest, canChooseOutput, listSoundDevices } from '@/multiplayer/microphone';
import { VoiceSettingsData, voiceSettings } from '@/multiplayer/VoiceSettings';
import type { RoomNetwork } from '@/online/RoomNetwork';
import type { VoiceLink } from '@/online/VoiceLink';
import { CHAT_VOICE_PATHS } from '@/werewolf/ChatVoiceRuntime';
import './voice-panel.css';

export interface VoicePanelContext {
  /** Inside a room: the players, the connection and the microphone already in use. */
  net: RoomNetwork;
  link: VoiceLink;
  me: () => string;
  gameStream: () => MediaStream | null;
}

const ECHO_SECONDS = 3;
const METER_BARS = 16;
const FILTERS: Array<[keyof VoiceSettingsData & ('echoCancellation' | 'noiseSuppression' | 'autoGainControl'), string]> = [
  ['echoCancellation', 'Khử tiếng vọng'],
  ['noiseSuppression', 'Giảm tiếng ồn'],
  ['autoGainControl', 'Tự chỉnh âm lượng mic'],
];
const percent = (v: number) => `${Math.round(v * 100)}%`;

let closeOpen: (() => void) | null = null;

export function closeVoicePanel(): void {
  closeOpen?.();
}

/**
 * Sound settings and microphone check. In a game it takes the place of the side column, so the
 * village stays in view; before a game it is an ordinary dialog.
 */
export function openVoicePanel(host: HTMLElement, game: VoicePanelContext | null): void {
  if (closeOpen) {
    closeOpen();
    return;
  }
  const opener = document.activeElement as HTMLElement | null;
  const s = voiceSettings.get();
  const panel = document.createElement('section');
  panel.className = 'vp';
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-labelledby', 'vp-title');
  panel.innerHTML = `
    <header class="vp-head">
      <img src="${CHAT_VOICE_PATHS.hearOn}" alt="" />
      <h2 id="vp-title">Âm thanh</h2>
      <button type="button" class="vp-close" aria-label="Đóng"><img src="${getDtlIconPath('close')}" alt="" /></button>
    </header>
    <div class="vp-body">
      <label class="vp-field"><span>Micro</span><select id="vp-input"></select></label>
      <label class="vp-field" id="vp-output-row"><span>Loa / tai nghe</span><select id="vp-output"></select></label>
      <div class="vp-test">
        <div class="vp-buttons">
          <button type="button" class="vp-btn" id="vp-test">Kiểm tra mic</button>
          <button type="button" class="vp-btn" id="vp-echo" disabled>Nghe lại ${ECHO_SECONDS} giây</button>
        </div>
        <div class="vp-meter" id="vp-meter" role="meter" aria-label="Mức âm lượng micro" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0">
          ${'<i></i>'.repeat(METER_BARS)}
        </div>
        <p class="vp-note" id="vp-test-note" role="status"></p>
      </div>
      <label class="vp-field"><span>Cách nói</span>
        <select id="vp-mode"><option value="ptt">Giữ phím V để nói</option><option value="open">Mic luôn mở</option></select>
      </label>
      <label class="vp-field"><span>Âm lượng chung <b id="vp-master-text"></b></span>
        <input type="range" id="vp-master" min="0" max="100" step="5" />
      </label>
      ${FILTERS.map(([key, text]) => `
        <label class="vp-switch"><span>${text}</span><input type="checkbox" class="dtl-switch" data-filter="${key}" ${s[key] ? 'checked' : ''} /></label>`).join('')}
      ${game ? '<h3>Từng người chơi</h3><div id="vp-players"></div><p class="vp-note" id="vp-quality"></p>' : ''}
    </div>`;

  const backdrop = game ? null : document.createElement('div');
  if (backdrop) {
    backdrop.className = 'dtl-wood-modal-backdrop vp-backdrop';
    backdrop.append(panel);
    backdrop.addEventListener('click', (e) => { if (e.target === backdrop) close(); });
    panel.setAttribute('aria-modal', 'true');
  }
  host.append(backdrop ?? panel);

  const $ = <T extends HTMLElement>(id: string) => panel.querySelector(`#${id}`) as T;
  const input = $<HTMLSelectElement>('vp-input');
  const output = $<HTMLSelectElement>('vp-output');
  const mode = $<HTMLSelectElement>('vp-mode');
  const master = $<HTMLInputElement>('vp-master');
  const testBtn = $<HTMLButtonElement>('vp-test');
  const echoBtn = $<HTMLButtonElement>('vp-echo');
  const note = $('vp-test-note');
  const meter = $('vp-meter');
  const test = new MicTest();
  let raf = 0;
  let closed = false;

  // --- Devices ----------------------------------------------------------------------
  const fill = (select: HTMLSelectElement, devices: MediaDeviceInfo[], chosen: string, kind: string) => {
    const option = (value: string, text: string) => {
      const o = document.createElement('option');
      o.value = value;
      o.textContent = text;
      return o;
    };
    select.replaceChildren(
      option('', 'Mặc định của máy'),
      ...devices.map((d, i) => option(d.deviceId, d.label || `${kind} ${i + 1}`))
    );
    // Keep the wish for a device that is unplugged at the moment
    if (chosen && !devices.some((d) => d.deviceId === chosen)) select.append(option(chosen, `${kind} đã chọn (chưa cắm)`));
    select.value = chosen;
  };
  const refreshDevices = async () => {
    const { inputs, outputs } = await listSoundDevices();
    if (closed) return;
    fill(input, inputs, voiceSettings.get().inputId, 'Micro');
    fill(output, outputs, voiceSettings.get().outputId, 'Loa');
  };
  // Shown at once; the first look at the devices can take a moment
  fill(input, [], '', 'Micro');
  fill(output, [], '', 'Loa');
  $('vp-output-row').hidden = !canChooseOutput();
  void refreshDevices();
  navigator.mediaDevices?.addEventListener?.('devicechange', refreshDevices);

  // --- Microphone check -------------------------------------------------------------
  const paintLevel = (level: number) => {
    const lit = Math.round(level * METER_BARS);
    [...meter.children].forEach((bar, i) => bar.classList.toggle('on', i < lit));
    meter.setAttribute('aria-valuenow', String(Math.round(level * 100)));
  };
  const stopTest = (text = '') => {
    test.stop();
    window.cancelAnimationFrame(raf);
    paintLevel(0);
    testBtn.textContent = 'Kiểm tra mic';
    echoBtn.disabled = true;
    note.textContent = text;
  };
  const startTest = async () => {
    testBtn.disabled = true;
    note.classList.remove('is-error');
    note.textContent = 'Đang mở micro…';
    try {
      await test.start(game?.gameStream() ?? null);
    } catch (err) {
      note.classList.add('is-error');
      stopTest((err as Error).message);
      return;
    } finally {
      testBtn.disabled = false;
    }
    if (closed) return test.stop();
    // Device names are readable from now on
    void refreshDevices();
    testBtn.textContent = 'Dừng kiểm tra';
    echoBtn.disabled = false;
    note.textContent = 'Hãy nói thử, thanh xanh sẽ chạy theo giọng bạn.';
    const draw = () => {
      if (!test.running) return;
      paintLevel(test.level());
      raf = window.requestAnimationFrame(draw);
    };
    draw();
  };
  testBtn.addEventListener('click', () => {
    if (test.running) stopTest();
    else void startTest();
  });
  echoBtn.addEventListener('click', () => {
    echoBtn.disabled = true;
    note.textContent = `Đang ghi ${ECHO_SECONDS} giây, hãy nói…`;
    test.echo(ECHO_SECONDS, () => { note.textContent = 'Đang phát lại giọng của bạn…'; }).then(
      () => { if (test.running) note.textContent = 'Xong. Bản ghi đã được xóa.'; },
      (err: Error) => { note.textContent = err.message; }
    ).finally(() => { echoBtn.disabled = !test.running; });
  });

  // --- Choices ----------------------------------------------------------------------
  const restartTest = () => {
    if (!test.running) return;
    stopTest();
    // The game exchanges its own microphone first
    window.setTimeout(() => { if (!closed) void startTest(); }, 400);
  };
  input.addEventListener('change', () => {
    voiceSettings.set({ inputId: input.value });
    restartTest();
  });
  output.addEventListener('change', () => voiceSettings.set({ outputId: output.value }));
  mode.addEventListener('change', () => voiceSettings.set({ mode: mode.value === 'open' ? 'open' : 'ptt' }));
  master.addEventListener('input', () => voiceSettings.set({ master: Number(master.value) / 100 }));
  panel.querySelectorAll<HTMLInputElement>('[data-filter]').forEach((box) =>
    box.addEventListener('change', () => {
      voiceSettings.set({ [box.dataset.filter!]: box.checked });
      restartTest();
    })
  );
  const paintChoices = () => {
    const now = voiceSettings.get();
    mode.value = now.mode;
    master.value = String(Math.round(now.master * 100));
    $('vp-master-text').textContent = percent(now.master);
    panel.querySelectorAll<HTMLElement>('[data-player]').forEach((row) => {
      const p = voiceSettings.playerSound(row.dataset.player!);
      const btn = row.querySelector('button')!;
      btn.setAttribute('aria-pressed', String(p.muted));
      btn.setAttribute('aria-label', `${p.muted ? 'Bật' : 'Tắt'} tiếng ${row.dataset.name}`);
      btn.querySelector('img')!.src = p.muted ? CHAT_VOICE_PATHS.hearOff : CHAT_VOICE_PATHS.hearOn;
      const range = row.querySelector('input')!;
      range.value = String(Math.round(p.volume * 100));
      range.disabled = p.muted;
    });
  };

  // --- Players and connection -------------------------------------------------------
  let shownPlayers = '';
  const paintPlayers = () => {
    if (!game) return;
    const others = game.net.room?.members.filter((m) => m.id !== game.me()) ?? [];
    const key = JSON.stringify(others.map((m) => [m.id, m.name]));
    if (key === shownPlayers) return;
    shownPlayers = key;
    const list = $('vp-players');
    list.replaceChildren(...others.map((m) => {
      const row = document.createElement('div');
      row.className = 'vp-player';
      row.dataset.player = m.id;
      row.dataset.name = m.name;
      row.innerHTML = '<button type="button"><img alt="" /></button><span></span><input type="range" min="0" max="100" step="5" />';
      row.querySelector('span')!.textContent = m.name;
      row.querySelector('input')!.setAttribute('aria-label', `Âm lượng của ${m.name}`);
      row.querySelector('button')!.addEventListener('click', () =>
        voiceSettings.setPlayer(m.id, { muted: !voiceSettings.playerSound(m.id).muted }));
      row.querySelector('input')!.addEventListener('input', (e) =>
        voiceSettings.setPlayer(m.id, { volume: Number((e.target as HTMLInputElement).value) / 100 }));
      return row;
    }));
    if (!others.length) list.textContent = 'Chưa có ai khác trong phòng.';
    paintChoices();
  };
  const paintQuality = async () => {
    if (!game) return;
    const q = await game.link.quality();
    if (closed) return;
    const bits = [
      { idle: 'Voice chưa kết nối', connecting: 'Đang kết nối voice…', connected: 'Đã kết nối voice', lost: 'Mất kết nối, đang thử lại…' }[game.link.state],
      q.rttMs !== null && `trễ ${q.rttMs} ms`,
      q.jitterMs !== null && `rung ${q.jitterMs} ms`,
      q.lossPercent !== null && `mất gói ${q.lossPercent}%`,
    ];
    $('vp-quality').textContent = bits.filter(Boolean).join(' · ');
  };
  const offRoom = game?.net.on('room', paintPlayers);
  const offSettings = voiceSettings.onChange(paintChoices);
  const qualityTimer = game ? window.setInterval(() => void paintQuality(), 2000) : 0;

  // --- Closing ----------------------------------------------------------------------
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      close();
    }
    if (e.key !== 'Tab' || !backdrop) return;
    const items = [...panel.querySelectorAll<HTMLElement>('button, select, input')].filter((x) => !(x as HTMLButtonElement).disabled && x.offsetParent);
    const edge = e.shiftKey ? items[0] : items[items.length - 1];
    if (document.activeElement !== edge && panel.contains(document.activeElement)) return;
    e.preventDefault();
    items[e.shiftKey ? items.length - 1 : 0]?.focus();
  };
  const close = () => {
    if (closed) return;
    closed = true;
    closeOpen = null;
    stopTest();
    window.clearInterval(qualityTimer);
    window.removeEventListener('keydown', onKey, true);
    navigator.mediaDevices?.removeEventListener?.('devicechange', refreshDevices);
    offRoom?.();
    offSettings();
    (backdrop ?? panel).remove();
    if (opener?.isConnected && backdrop) opener.focus();
  };
  closeOpen = close;
  window.addEventListener('keydown', onKey, true);
  panel.querySelector('.vp-close')!.addEventListener('click', close);
  // A moved slider must not keep the keyboard: V talks and WASD walks
  panel.addEventListener('pointerup', (e) => {
    if (game && (e.target as HTMLElement).matches('input, button')) window.setTimeout(() => (document.activeElement as HTMLElement | null)?.blur());
  });

  paintPlayers();
  paintChoices();
  void paintQuality();
  if (backdrop) testBtn.focus();
}
