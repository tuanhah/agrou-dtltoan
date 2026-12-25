import { IS_TOUCH } from './touchScreen';
import { dtlAudio } from '@/audio/DtlAudioEngine';
import { getCharacterDefinition } from '@/characters/CharacterRegistry';
import { WebAudioVoiceChatAdapter } from '@/multiplayer/VoiceChatManager';
import { CharacterPlayground } from '@/scenes/CharacterPlayground';
import {
  CHAT_VOICE_PATHS,
  ChatChannelAuthority,
  ChatMessageRecord,
  CommChannelId,
  CommunicationState,
  INITIAL_COMMUNICATION_STATE,
  MAX_CHAT_CODEPOINTS,
  RemoteSpeakerSignal,
  SpeakerActivityTracker,
  TrackedSpeakerVisual,
  VOICE_METER_BARS,
  VoiceMicState,
  VoiceMode,
  countCodePoints,
  derivePhaseCommPermissions,
  deriveVoiceMicState,
  formatChatTime,
  getLocalMeterLevel,
  isChatAllowed,
  isSpeakerVisibleToViewer,
  isTransmitting,
  isVoicePermitted,
  transitionCommunicationState,
  voiceChannelOf,
} from '@/werewolf/ChatVoiceRuntime';
import type { MatchPhase } from '@/werewolf/WerewolfServerEngine';
import { exposeForDev } from '@/dev/devMode';
import { RoomNetwork } from '@/online/RoomNetwork';
import { VoiceLink } from '@/online/VoiceLink';
import { voiceSettings } from '@/multiplayer/VoiceSettings';
import { closeVoicePanel, openVoicePanel } from './VoiceSettingsPanel';

export interface ChatVoiceTelemetry {
  micState: VoiceMicState;
  micEnabled: boolean;
  hearEnabled: boolean;
  mode: VoiceMode;
  holding: boolean;
  transmitting: boolean;
  localLevel: number;
  permissionState: CommunicationState['permissionState'];
  phase: 'day' | 'night';
  matchPhase: MatchPhase;
  channel: CommChannelId;
  /** Where the voice goes; null while the server lets this player speak nowhere. */
  voiceChannel: CommChannelId | null;
  alive: boolean;
  isSpectator: boolean;
  voiceConnected: boolean;
  chatOpen: boolean;
  activeTab: 'village' | 'system';
  messageCount: number;
  activeSpeakers: TrackedSpeakerVisual[];
  streamAcquisitionCount: number;
  errorMessageVi: string | null;
  transportLabelVi: string;
}

export interface ChatVoiceHudController {
  syncFromMatchState: (params: {
    matchPhase: MatchPhase;
    isAlive: boolean;
    isSpectator?: boolean;
    dayNumber?: number;
    nightNumber?: number;
    /** Server-confirmed eliminated player: private spirit chat + voice only. */
    isEliminatedPlayer?: boolean;
  }) => void;
  setReducedMotion: (enabled: boolean) => void;
  setConnected: (connected: boolean) => void;
  setChatOpen: (open: boolean) => void;
  toggleChat: () => void;
  isChatOpen: () => boolean;
  pushSystemNotice: (text: string) => void;
  /** Village-channel line from a locally simulated player (practice bots). */
  pushPlayerMessage: (msg: { senderId: string; senderName: string; gender: 'male' | 'female'; text: string }) => void;
  /** Called with each confirmed village message the local player sends. */
  onLocalVillageMessage: (listener: (text: string) => void) => void;
  getVoiceAdapter: () => WebAudioVoiceChatAdapter;
  getTelemetry: () => ChatVoiceTelemetry;
  /** A new room: forget the previous conversation and close the microphone. */
  resetRoom: () => void;
  destroy: () => void;
}

function isEditableElement(el: Element | null): boolean {
  if (!el) return false;
  const tag = el.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  return (el as HTMLElement).isContentEditable === true;
}

function getPortraitForGender(gender: 'male' | 'female'): string {
  return getCharacterDefinition(gender).portraitPath;
}

/**
 * AGROU Chat & Voice HUD V1.
 *
 * - Renders the wooden Chat Sidebar (`chat_panel.png`) and wooden bottom Voice Dock (`voice_dock.png`)
 *   using the exact supplied production PNG assets (`mic_on`, `mic_off`, `hear_on`, `hear_off`, `chat`, `send`).
 * - Connects mic controls to `WebAudioVoiceChatAdapter` (lazy permission on explicit user click,
 *   single reusable MediaStream, real AnalyserNode RMS meter, real permission-denied/no-device handling).
 * - Supports both Push-to-Talk (`KeyV` & touch hold with full pointer/blur/visibility/phase release)
 *   and Open Mic mode (automatically silenced on night lock, channel revoke, or tab hidden).
 * - Drives in-world character nameplate green border + 5 waveform bars + soft ground ring via
 *   `SpeakerActivityTracker` (120ms attack / 280ms release) strictly for authorized same-channel speakers.
 * - Escapes all chat text via `.textContent`, enforces 240-codepoint validation, rate limiting,
 *   deduplication by server `messageId`, and zero vote-identity or secret-channel leaks.
 */
export function mountChatVoiceHud(
  root: HTMLElement,
  scene: CharacterPlayground,
  callbacks?: { onUnreadChanged?: (count: number) => void }
): ChatVoiceHudController {
  const voice = new WebAudioVoiceChatAdapter(scene.network);
  const net = scene.network instanceof RoomNetwork ? scene.network : null;
  const link = net ? new VoiceLink(net) : null;
  /** The host switched voice off for this room. */
  const roomIsSilent = () => net?.room?.micEnabled === false;
  const chatAuthority = new ChatChannelAuthority();
  const localMessageListeners: Array<(text: string) => void> = [];
  const speakerTracker = new SpeakerActivityTracker();

  let state: CommunicationState = { ...INITIAL_COMMUNICATION_STATE, mode: voiceSettings.get().mode };
  /** The player switched the microphone on; night or a lost connection only interrupt it. */
  let micWanted = false;
  let activeTab: 'village' | 'system' = 'village';
  let reducedMotion = false;
  let chatOpen = true;
  let unreadCount = 0;
  let renderedMessages: ChatMessageRecord[] = [];
  let activeSpeakers: TrackedSpeakerVisual[] = [];
  let transientHelpError: string | null = null;
  let transientErrorTimer: number | null = null;
  let localTempSeq = 1;
  let lastAppliedActors = new Set<string>();
  let rafId = 0;

  if (typeof window !== 'undefined' && window.matchMedia) {
    reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  // =========================================================================
  // 1. MOUNT DOM LAYERS (Voice Dock + Chat Sidebar + Compact Active Speaker Pill)
  // =========================================================================

  // Top-center compact active speaker indicator pill (yields automatically when Voting HUD V2 or banner is shown)
  const topSpeakerPill = document.createElement('div');
  topSpeakerPill.id = 'cv-top-speaker-pill';
  topSpeakerPill.className = 'cv-top-speaker-pill hidden';
  topSpeakerPill.setAttribute('aria-live', 'polite');
  topSpeakerPill.innerHTML = `
    <span class="cv-wave cv-wave-mini" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></span>
    <span id="cv-top-speaker-text"></span>
  `;
  root.appendChild(topSpeakerPill);

  // Wooden Bottom Voice Dock
  const voiceDock = document.createElement('section');
  voiceDock.id = 'cv-voice-dock';
  voiceDock.className = 'cv-voice-dock';
  voiceDock.setAttribute('aria-label', 'Điều khiển voice chat');
  voiceDock.innerHTML = `
      <button type="button" class="cv-art-control" id="cv-btn-mic" aria-label="Bật mic" aria-pressed="false">
        <img src="${CHAT_VOICE_PATHS.micOff}" alt="" />
        <span>Mic tắt</span>
      </button>
      <button type="button" class="cv-art-control" id="cv-btn-hear" aria-label="Tắt nghe" aria-pressed="true">
        <img src="${CHAT_VOICE_PATHS.hearOn}" alt="" />
        <span>Nghe bật</span>
      </button>
      <div class="cv-voice-side">
        <div class="cv-status-row">
          <div id="cv-voice-status" class="cv-voice-status" role="status">Mic đang tắt</div>
          <button type="button" id="cv-btn-sound" class="cv-btn-sound" aria-label="Cài đặt âm thanh" title="Cài đặt âm thanh">
            <svg viewBox="0 0 24 24" aria-hidden="true" fill="currentColor"><path d="M19.14 12.94c.04-.3.06-.61.06-.94 0-.32-.02-.64-.07-.94l2.03-1.58a.49.49 0 0 0 .12-.61l-1.92-3.32a.49.49 0 0 0-.59-.22l-2.39.96c-.5-.38-1.03-.7-1.62-.94l-.36-2.54a.48.48 0 0 0-.48-.41h-3.84a.48.48 0 0 0-.47.41l-.36 2.54c-.59.24-1.13.57-1.62.94l-2.39-.96a.48.48 0 0 0-.59.22L2.74 8.87a.48.48 0 0 0 .12.61l2.03 1.58c-.05.3-.09.63-.09.94s.02.64.07.94l-2.03 1.58a.49.49 0 0 0-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.47-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32a.48.48 0 0 0-.12-.61l-2.01-1.58zM12 15.6a3.6 3.6 0 1 1 0-7.2 3.6 3.6 0 0 1 0 7.2z"/></svg>
          </button>
        </div>
        <select id="cv-mode" aria-label="Chế độ mic">
          <option value="ptt">Giữ để nói</option>
          <option value="open">Mic mở</option>
        </select>
        <button type="button" id="cv-btn-hold" class="cv-hold-btn" disabled>
          <kbd>V</kbd><span>Giữ để nói</span>
        </button>
        <div class="cv-meter" id="cv-meter" aria-hidden="true">
          ${Array.from({ length: VOICE_METER_BARS }, () => '<i></i>').join('')}
        </div>
      </div>
  `;
  root.appendChild(voiceDock);

  // Wooden Right Chat Sidebar (desktop) / Collapsible Drawer (mobile <= 830px)
  const chatPanel = document.createElement('aside');
  chatPanel.id = 'cv-chat-panel';
  chatPanel.className = `cv-chat-panel${chatOpen ? '' : ' is-collapsed'}`;
  chatPanel.setAttribute('aria-label', 'Khung trò chuyện');
  chatPanel.innerHTML = `
    <div class="cv-chat-header">
      <img src="${CHAT_VOICE_PATHS.chatIcon}" alt="" />
      <h2>Trò chuyện</h2>
    </div>

    <div class="cv-tabs" role="tablist" aria-label="Kênh chat">
      <button type="button" id="cv-tab-village" role="tab" aria-selected="true">Làng</button>
      <button type="button" id="cv-tab-system" role="tab" aria-selected="false">Hệ thống</button>
    </div>

    <div class="cv-channel-status">
      <span class="cv-led" id="cv-channel-led"></span>
      <span id="cv-channel-status-text">Kênh công khai · Phòng chờ</span>
    </div>

    <div id="cv-messages" class="cv-messages" role="log" aria-live="polite"></div>

    <div class="cv-typing" id="cv-typing"></div>

    <form id="cv-chat-form" class="cv-composer" novalidate>
      <div class="cv-input-box">
        <input
          id="cv-input"
          type="text"
          aria-label="Tin nhắn trò chuyện"
          placeholder="Nhập tin nhắn..."
          autocomplete="off"
        />
        <button type="submit" id="cv-btn-send" aria-label="Gửi tin nhắn">
          <img src="${CHAT_VOICE_PATHS.sendIcon}" alt="" />
        </button>
      </div>
      <div class="cv-composer-footer">
        <span id="cv-chat-help">Enter để gửi</span>
        <span id="cv-char-count">0/${MAX_CHAT_CODEPOINTS}</span>
      </div>
    </form>
  `;
  root.appendChild(chatPanel);

  // Query elements
  const topSpeakerTextEl = topSpeakerPill.querySelector('#cv-top-speaker-text') as HTMLElement;

  const voiceStatusEl = voiceDock.querySelector('#cv-voice-status') as HTMLElement;
  const meterEl = voiceDock.querySelector('#cv-meter') as HTMLElement;

  const btnMic = voiceDock.querySelector('#cv-btn-mic') as HTMLButtonElement;
  const btnHear = voiceDock.querySelector('#cv-btn-hear') as HTMLButtonElement;
  const selMode = voiceDock.querySelector('#cv-mode') as HTMLSelectElement;
  const btnHold = voiceDock.querySelector('#cv-btn-hold') as HTMLButtonElement;

  const tabVillage = chatPanel.querySelector('#cv-tab-village') as HTMLButtonElement;
  const tabSystem = chatPanel.querySelector('#cv-tab-system') as HTMLButtonElement;
  const channelLedEl = chatPanel.querySelector('#cv-channel-led') as HTMLElement;
  const channelStatusTextEl = chatPanel.querySelector('#cv-channel-status-text') as HTMLElement;
  const messagesEl = chatPanel.querySelector('#cv-messages') as HTMLElement;
  const typingEl = chatPanel.querySelector('#cv-typing') as HTMLElement;
  const chatForm = chatPanel.querySelector('#cv-chat-form') as HTMLFormElement;
  const chatInput = chatPanel.querySelector('#cv-input') as HTMLInputElement;
  const btnSend = chatPanel.querySelector('#cv-btn-send') as HTMLButtonElement;
  const chatHelpEl = chatPanel.querySelector('#cv-chat-help') as HTMLElement;
  const charCountEl = chatPanel.querySelector('#cv-char-count') as HTMLElement;

  // Mark local player self-highlight on nameplate
  scene.player.setLocalSelfHighlight(true);

  const getLocalGender = (): 'male' | 'female' =>
    scene.player.characterId === 'female' ? 'female' : 'male';

  const syncVoiceIdentity = () => {
    voice.setLocalIdentity(
      scene.player.playerId,
      scene.player.displayName || 'Bạn',
      getLocalGender(),
      voiceChannelOf(state)
    );
  };

  const syncLayout = () => {
    chatPanel.classList.toggle('is-collapsed', !chatOpen);
    callbacks?.onUnreadChanged?.(unreadCount);
  };

  const showTransientHelpError = (msg: string) => {
    transientHelpError = msg;
    if (transientErrorTimer !== null) window.clearTimeout(transientErrorTimer);
    transientErrorTimer = window.setTimeout(() => {
      transientHelpError = null;
      transientErrorTimer = null;
      renderControls();
    }, 3200);
    renderControls();
  };

  const updateState = (patch: Partial<CommunicationState>) => {
    const prevTx = isTransmitting(state);
    const prevChannel = voiceChannelOf(state);
    state = transitionCommunicationState(state, patch);
    // Back in a channel (morning, reconnected): the microphone returns as the player left it
    if (micWanted && !state.micEnabled && state.permissionState === 'granted' && isVoicePermitted(state) && !document.hidden) {
      state = transitionCommunicationState(state, { micEnabled: true });
    }
    const nextTx = isTransmitting(state);
    link?.setMicOn(state.micEnabled);
    if (prevTx !== nextTx || prevChannel !== voiceChannelOf(state)) {
      if (prevTx !== nextTx) {
        dtlAudio.playVoiceCue(nextTx ? 'mic_on' : 'mic_off');
      }
      syncVoiceIdentity();
      voice.setTransmitting(nextTx, voiceChannelOf(state));
      if (!nextTx) {
        speakerTracker.reportSignal({
          playerId: scene.player.playerId,
          channel: state.channel,
          speaking: false,
          level: 0,
          immediateClear: true,
        });
      }
    }
    renderControls();
  };

  const renderControls = () => {
    const micState = deriveVoiceMicState(state);
    const allowed = isVoicePermitted(state);
    const tx = isTransmitting(state);
    const canSendChat = isChatAllowed(state) && activeTab === 'village';

    // 1. Mic button visual (uses exact supplied mic_on.png / mic_off.png)
    const micVisualOn = state.micEnabled && state.permissionState === 'granted' && allowed;
    const micImg = btnMic.querySelector('img') as HTMLImageElement;
    micImg.src = micVisualOn ? CHAT_VOICE_PATHS.micOn : CHAT_VOICE_PATHS.micOff;
    (btnMic.querySelector('span') as HTMLElement).textContent = micState === 'forbidden-by-phase' ? 'Mic khóa' : micVisualOn ? 'Mic bật' : 'Mic tắt';
    btnMic.setAttribute('aria-label', micVisualOn ? 'Tắt mic' : 'Bật mic');
    btnMic.setAttribute('aria-pressed', String(micVisualOn));
    btnMic.classList.toggle('talking', tx);
    btnMic.classList.toggle('locked', micState === 'forbidden-by-phase');
    btnMic.dataset.mic = micState === 'disconnected' ? 'lost' : tx ? 'talking' : micVisualOn ? 'ready' : 'off';
    btnMic.classList.toggle(
      'is-error',
      micState === 'permission-denied' || micState === 'no-device'
    );
    const silent = roomIsSilent();
    btnMic.disabled = silent || state.permissionState === 'requesting' || micState === 'forbidden-by-phase' || micState === 'disconnected';

    // 2. Hear button visual (independent of Mic; uses exact supplied hear_on.png / hear_off.png)
    const hearImg = btnHear.querySelector('img') as HTMLImageElement;
    hearImg.src = state.hearEnabled ? CHAT_VOICE_PATHS.hearOn : CHAT_VOICE_PATHS.hearOff;
    (btnHear.querySelector('span') as HTMLElement).textContent = state.hearEnabled
      ? 'Nghe bật'
      : 'Nghe tắt';
    btnHear.setAttribute('aria-label', state.hearEnabled ? 'Tắt nghe' : 'Bật nghe');
    btnHear.setAttribute('aria-pressed', String(state.hearEnabled));

    // 3. Mode select & PTT hold button
    selMode.value = state.mode;
    selMode.disabled = silent || micState === 'forbidden-by-phase' || micState === 'disconnected';
    btnHold.disabled = IS_TOUCH
      ? silent || micState === 'forbidden-by-phase' || micState === 'disconnected'
      : !micVisualOn || state.mode !== 'ptt';
    btnHold.classList.toggle('active', tx && state.mode === 'ptt');
    (btnHold.querySelector('span') as HTMLElement).textContent =
      state.mode === 'open' && !IS_TOUCH
        ? micVisualOn
          ? 'Mic mở'
          : 'Đang tắt mic'
        : tx
          ? 'Đang nói'
          : 'Giữ để nói';

    // 4. Authentic status line & LED dot across all distinct states
    let statusText = 'Mic đang tắt';
    let ledColor = '#a6de8a';
    switch (micState) {
      case 'disconnected':
        statusText = net?.voice.down ? 'Máy chủ voice tạm nghỉ' : 'Đang kết nối lại voice…';
        ledColor = '#c65442';
        break;
      case 'forbidden-by-phase':
        statusText = state.isSpectator
          ? 'Khán giả · chỉ nghe kênh làng'
          : 'Ban đêm · mic bị khóa';
        ledColor = '#7e899a';
        break;
      case 'permission-denied':
        statusText = state.errorMessageVi || 'Từ chối quyền micro';
        ledColor = '#c65442';
        break;
      case 'no-device':
        statusText = state.errorMessageVi || 'Không tìm thấy thiết bị micro';
        ledColor = '#c65442';
        break;
      case 'transmitting':
        statusText = state.mode === 'open' ? 'Mic mở · Đang phát biểu' : 'Bạn đang phát biểu';
        ledColor = '#a6f8b5';
        break;
      case 'ready':
        statusText = IS_TOUCH ? 'Sẵn sàng · Giữ nút để nói' : 'Sẵn sàng · Giữ V để nói';
        ledColor = '#a6de8a';
        break;
      default:
        statusText =
          state.permissionState === 'requesting'
            ? 'Đang xin quyền micro...'
            : state.mode === 'open'
              ? 'Mic đang tắt (chế độ mic mở)'
              : 'Mic đang tắt';
        ledColor = '#a6de8a';
        break;
    }
    const where = state.voiceGrant === 'wolf_pack' ? 'Kênh Sói' : state.voiceGrant === 'spirit_forest' ? 'Kênh linh hồn' : '';
    if (where && isVoicePermitted(state)) statusText = `${where} · ${statusText}`;
    if (silent && state.voiceConnected) statusText = 'Phòng này đã tắt voice';
    voiceStatusEl.textContent = statusText;
    voiceStatusEl.classList.toggle(
      'is-error',
      micState === 'permission-denied' || micState === 'no-device' || micState === 'disconnected'
    );
    voiceStatusEl.title = `${statusText} (${voice.getTransportMeta().labelVi})`;

    // 5. Chat tabs, channel header & composer lock state
    tabVillage.setAttribute('aria-selected', String(activeTab === 'village'));
    tabSystem.setAttribute('aria-selected', String(activeTab === 'system'));

    const phaseDesc =
      state.matchPhase === 'NIGHT'
        ? `Kênh công khai · Đêm ${Math.max(1, state.nightNumber)} (khóa)`
        : state.matchPhase === 'ROLE_REVEAL'
          ? 'Kênh công khai · Chuẩn bị vai trò (khóa)'
          : state.matchPhase === 'DAY_VOTE'
            ? `Kênh công khai · Biểu quyết Ngày ${state.dayNumber}`
            : state.matchPhase === 'DAY_DISCUSSION'
              ? `Kênh công khai · Ngày ${state.dayNumber}`
              : state.matchPhase === 'GAME_OVER'
                ? 'Kênh công khai · Tổng kết ván'
                : 'Kênh công khai · Sảnh làng';
    channelStatusTextEl.textContent = state.ghostChannel
      ? 'Kênh linh hồn · chỉ người đã khuất'
      : state.isSpectator
      ? `${phaseDesc} (Khán giả)`
      : phaseDesc;
    channelLedEl.style.background = canSendChat ? '#a6de8a' : '#7e899a';

    chatInput.disabled = !canSendChat;
    btnSend.disabled = !canSendChat;
    chatInput.placeholder = canSendChat
      ? state.ghostChannel
        ? 'Nhắn riêng cho các linh hồn...'
        : 'Nhập tin nhắn...'
      : activeTab === 'system'
        ? 'Tab Hệ thống chỉ đọc'
        : state.ghostChannel
          ? 'Nhắn cho các linh hồn khác...'
          : state.isSpectator
          ? 'Khán giả không thể nhắn vào kênh làng'
          : 'Kênh đang khóa vào ban đêm';

    const curLen = countCodePoints(chatInput.value);
    charCountEl.textContent = `${curLen}/${MAX_CHAT_CODEPOINTS}`;
    charCountEl.classList.toggle('is-over', curLen > MAX_CHAT_CODEPOINTS);

    if (transientHelpError) {
      chatHelpEl.textContent = transientHelpError;
      chatHelpEl.classList.add('is-error');
    } else if (curLen > MAX_CHAT_CODEPOINTS) {
      chatHelpEl.textContent = `Vượt quá giới hạn ${MAX_CHAT_CODEPOINTS} ký tự`;
      chatHelpEl.classList.add('is-error');
    } else {
      chatHelpEl.textContent = canSendChat ? 'Enter để gửi' : 'Không thể gửi ở kênh này';
      chatHelpEl.classList.remove('is-error');
    }

    // 6. Reduced motion class on containers
    voiceDock.classList.toggle('reduce-motion', reducedMotion);
    chatPanel.classList.toggle('reduce-motion', reducedMotion);
    topSpeakerPill.classList.toggle('reduce-motion', reducedMotion);

    renderSpeakerIndicators();
  };

  const renderSpeakerIndicators = () => {
    const primary = activeSpeakers[0] ?? null;
    const count = activeSpeakers.length;

    // Chat typing/speaking footer line
    if (primary) {
      typingEl.textContent =
        count > 1
          ? `● ${activeSpeakers.map((s) => s.displayName).join(', ')} đang phát biểu`
          : `● ${primary.displayName} đang phát biểu`;
    } else if (state.voiceGrant === 'wolf_pack') {
      typingEl.textContent = 'Kênh voice của Sói đang mở · chỉ Sói nghe được';
    } else if (state.phase === 'night') {
      typingEl.textContent = 'Kênh làng tạm khóa vào ban đêm';
    } else if (!state.hearEnabled) {
      typingEl.textContent = 'Đã tắt nghe voice';
    } else {
      typingEl.textContent = IS_TOUCH ? 'Kênh thảo luận mở · Giữ nút để nói' : 'Kênh thảo luận mở · Giữ V để nói';
    }

    if (primary && !scene.judgmentScene?.isActive()) {
      topSpeakerTextEl.textContent =
        count > 1
          ? `${primary.displayName} +${count - 1} đang nói`
          : `${primary.displayName} đang nói`;
      topSpeakerPill.classList.remove('hidden');
    } else {
      topSpeakerPill.classList.add('hidden');
    }
  };

  const renderMessages = () => {
    const visible = renderedMessages.filter((m) => {
      if (!chatAuthority.canViewerReadChannel(m.channel, state)) return false;
      if (activeTab === 'system') return Boolean(m.isSystem);
      return true;
    });

    const nearBottom =
      messagesEl.scrollHeight - messagesEl.scrollTop - messagesEl.clientHeight < 64;

    // Someone reading older lines keeps their place
    const readingAt = messagesEl.scrollTop;
    messagesEl.replaceChildren();

    if (visible.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'cv-system-msg';
      empty.textContent =
        activeTab === 'system'
          ? 'Chưa có thông báo hệ thống.'
          : 'Chào mừng đến Làng Ánh Lửa. Hãy trò chuyện công khai cùng mọi người!';
      messagesEl.appendChild(empty);
      return;
    }

    for (const msg of visible) {
      if (msg.isSystem) {
        const sys = document.createElement('div');
        sys.className = 'cv-system-msg';
        sys.textContent = msg.text;
        messagesEl.appendChild(sys);
        continue;
      }

      const row = document.createElement('div');
      row.className = `cv-msg${msg.status === 'pending' ? ' is-pending' : ''}${msg.status === 'failed' ? ' is-failed' : ''}`;
      row.dataset.messageId = msg.messageId;

      const avatar = document.createElement('div');
      avatar.className = 'cv-avatar';
      const img = document.createElement('img');
      img.src = getPortraitForGender(msg.gender);
      img.alt = '';
      avatar.appendChild(img);

      const content = document.createElement('div');
      content.className = 'cv-msg-content';

      const nameLine = document.createElement('div');
      nameLine.className = 'cv-name-line';
      const b = document.createElement('b');
      const isMe = msg.senderId === scene.player.playerId;
      b.textContent = isMe ? `${msg.senderName} · Bạn` : msg.senderName;
      if (isMe) b.className = 'me';
      const timeEl = document.createElement('time');
      timeEl.textContent =
        msg.status === 'pending'
          ? 'Đang gửi...'
          : msg.status === 'failed'
            ? 'Lỗi gửi'
            : formatChatTime(msg.timestamp);
      nameLine.append(b, timeEl);

      // Strictly use textContent — NEVER innerHTML — so user HTML renders literally!
      const p = document.createElement('p');
      p.textContent = msg.text;
      content.append(nameLine, p);

      if (msg.status === 'failed') {
        const retryWrap = document.createElement('div');
        retryWrap.className = 'cv-msg-error';
        const errSpan = document.createElement('span');
        errSpan.textContent = msg.errorVi ?? 'Gửi thất bại';
        const retryBtn = document.createElement('button');
        retryBtn.type = 'button';
        retryBtn.className = 'cv-retry-btn';
        retryBtn.textContent = 'Thử lại';
        retryBtn.addEventListener('click', () => {
          renderedMessages = renderedMessages.filter((x) => x.messageId !== msg.messageId);
          submitLocalMessage(msg.text);
        });
        retryWrap.append(errSpan, retryBtn);
        content.appendChild(retryWrap);
      }

      row.append(avatar, content);
      messagesEl.appendChild(row);
    }

    if (nearBottom || visible.length <= 4) {
      messagesEl.scrollTop = messagesEl.scrollHeight;
    } else {
      messagesEl.scrollTop = readingAt;
    }
  };

  const upsertRenderedMessage = (msg: ChatMessageRecord) => {
    const idx = renderedMessages.findIndex(
      (m) =>
        m.messageId === msg.messageId ||
        (msg.clientTempId && m.clientTempId === msg.clientTempId)
    );
    if (idx >= 0) {
      renderedMessages[idx] = { ...msg };
    } else {
      renderedMessages.push({ ...msg });
      if (renderedMessages.length > 160) {
        renderedMessages.splice(0, renderedMessages.length - 160);
      }
      if (!msg.isSystem) {
        dtlAudio.playChat(msg.senderId === scene.player.playerId ? 'send' : 'receive');
      }
      if (!chatOpen && !msg.isSystem && msg.senderId !== scene.player.playerId) {
        unreadCount += 1;
        syncLayout();
      }
    }
    renderMessages();
  };

  const submitLocalMessage = (rawText: string) => {
    const trimmed = rawText.replace(/\r?\n/g, ' ').trim();
    const len = countCodePoints(trimmed);
    if (len === 0) {
      showTransientHelpError('Tin nhắn không được để trống.');
      return;
    }
    if (len > MAX_CHAT_CODEPOINTS) {
      showTransientHelpError(`Tin nhắn tối đa ${MAX_CHAT_CODEPOINTS} ký tự.`);
      return;
    }
    if (!isChatAllowed(state) || activeTab !== 'village') {
      showTransientHelpError('Không thể gửi tin nhắn ở trạng thái hiện tại.');
      return;
    }

    const tempId = `tmp_${Date.now()}_${localTempSeq++}`;
    const pendingMsg: ChatMessageRecord = {
      messageId: tempId,
      clientTempId: tempId,
      senderId: scene.player.playerId,
      senderName: scene.player.displayName || 'Bạn',
      gender: getLocalGender(),
      channel: state.channel,
      text: trimmed,
      timestamp: Date.now(),
      isSystem: false,
      status: 'pending',
    };
    upsertRenderedMessage(pendingMsg);

    // In a room the server checks the message; its answer replaces the pending line
    if (net?.inRoom) {
      net.sendChatMessage({ clientTempId: tempId, playerId: scene.player.playerId, text: trimmed, timestamp: Date.now() });
      return;
    }

    // Validate through authoritative server guard before confirming & broadcasting
    const res = chatAuthority.submitMessage({
      senderId: scene.player.playerId,
      senderName: scene.player.displayName || 'Bạn',
      gender: getLocalGender(),
      channel: state.channel,
      rawText: trimmed,
      senderAlive: state.alive && !state.isSpectator,
      phase: state.phase,
      clientTempId: tempId,
      nowMs: Date.now(),
    });

    if (!res.ok || !res.message) {
      upsertRenderedMessage({
        ...pendingMsg,
        status: 'failed',
        errorVi: res.errorVi ?? 'Không thể gửi tin nhắn.',
      });
      showTransientHelpError(res.errorVi ?? 'Không thể gửi tin nhắn.');
      return;
    }

    const confirmed = res.message;
    upsertRenderedMessage(confirmed);
    if (confirmed.channel === 'village') {
      for (const listener of localMessageListeners) listener(confirmed.text);
    }

    // Broadcast strictly confirmed, server-id-tagged message to room peers
    scene.network.sendChatMessage({
      messageId: confirmed.messageId,
      playerId: confirmed.senderId,
      senderName: confirmed.senderName,
      gender: confirmed.gender,
      channel: confirmed.channel === 'spirit_forest' ? 'spirit_forest' : 'village',
      isSystem: false,
      text: confirmed.text,
      timestamp: confirmed.timestamp,
    });
  };

  // =========================================================================
  // 2. MIC, HEAR, PTT, KEYBOARD & LIFECYCLE HANDLERS
  // =========================================================================

  const handleToggleMic = async () => {
    if (!isVoicePermitted(state) && state.permissionState !== 'denied' && state.permissionState !== 'no-device') {
      return;
    }
    if (state.permissionState === 'requesting') return;
    if (state.micEnabled) {
      micWanted = false;
      updateState({ micEnabled: false, holding: false, errorMessageVi: null });
      return;
    }

    // Lazily acquire real microphone permission ONLY on explicit user action
    updateState({ permissionState: 'requesting', errorMessageVi: null });
    const res = await voice.acquireMicrophone();
    link?.setStream(voice.getStream());
    // The player left while the browser was still asking
    if (!res.ok && !res.errorVi) return;
    micWanted = res.ok;
    if (!res.ok) {
      updateState({
        permissionState: res.permissionState,
        micEnabled: false,
        holding: false,
        errorMessageVi: res.errorVi ?? 'Không thể bật micro.',
      });
      return;
    }

    syncVoiceIdentity();
    updateState({
      permissionState: 'granted',
      micEnabled: true,
      holding: false,
      errorMessageVi: null,
    });
  };

  /** A finger is on the hold button; it may lift while the browser still asks for the microphone. */
  let holdWanted = false;
  /** On a touch screen the button is always there: it turns the microphone on and picks "hold to talk" itself. */
  const touchHold = async () => {
    holdWanted = true;
    if (state.mode !== 'ptt') voiceSettings.set({ mode: 'ptt' });
    if (!state.micEnabled) await handleToggleMic();
    if (holdWanted) pressPTT();
  };

  const pressPTT = () => {
    if (btnHold.disabled) return;
    if (!state.holding) {
      syncVoiceIdentity();
      updateState({ holding: true });
    }
  };

  const releasePTT = () => {
    holdWanted = false;
    if (state.holding) {
      updateState({ holding: false });
    }
  };

  btnMic.addEventListener('click', () => {
    void handleToggleMic();
    btnMic.blur();
  });

  btnHear.addEventListener('click', () => {
    const nextHear = !state.hearEnabled;
    if (!nextHear) {
      speakerTracker.clearAll();
      activeSpeakers = [];
      applySpeakerVisualsToWorld();
    }
    updateState({ hearEnabled: nextHear });
    link?.setHearing(nextHear);
    btnHear.blur();
  });

  selMode.addEventListener('change', () => {
    const nextMode: VoiceMode = selMode.value === 'open' ? 'open' : 'ptt';
    voiceSettings.set({ mode: nextMode });
    selMode.blur();
  });

  const openSoundPanel = () => {
    const frame = document.getElementById('game-hud') ?? root;
    openVoicePanel(frame, net && link && net.inRoom ? { net, link, me: () => scene.player.playerId, gameStream: () => voice.getStream() } : null);
  };
  (voiceDock.querySelector('#cv-btn-sound') as HTMLElement).addEventListener('click', openSoundPanel);
  window.addEventListener('dtl-open-voice-panel', openSoundPanel);

  const unsubSettings = voiceSettings.onChange((now, before) => {
    if (now.mode !== before.mode) updateState({ mode: now.mode, holding: false });
    const sameMic = (['inputId', 'echoCancellation', 'noiseSuppression', 'autoGainControl'] as const).every((k) => now[k] === before[k]);
    if (sameMic || !voice.getStream()) return;
    void voice.reopenMicrophone().then((res) => {
      link?.setStream(voice.getStream());
      if (res.ok || !res.errorVi) return;
      micWanted = false;
      updateState({ permissionState: res.permissionState, errorMessageVi: res.errorVi });
    });
  });

  // Touch & Mouse PTT hold with complete capture/cancel/release coverage
  btnHold.addEventListener('pointerdown', (e: PointerEvent) => {
    e.preventDefault();
    try {
      btnHold.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic pointer events without active pointerId
    }
    if (IS_TOUCH) void touchHold();
    else pressPTT();
  });
  for (const evName of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
    btnHold.addEventListener(evName, releasePTT);
  }
  btnHold.addEventListener('keydown', (e: KeyboardEvent) => {
    if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault();
      pressPTT();
    }
  });
  btnHold.addEventListener('keyup', (e: KeyboardEvent) => {
    if (e.key === ' ' || e.key === 'Enter') {
      releasePTT();
    }
  });

  // Keyboard PTT (KeyV) — strictly ignored while typing in chat or any input/select/textarea!
  const onWindowKeyDown = (e: KeyboardEvent) => {
    if (e.code === 'KeyV' && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey) {
      if (isEditableElement(document.activeElement)) return;
      if (btnHold.disabled) return;
      e.preventDefault();
      pressPTT();
    }
  };
  const onWindowKeyUp = (e: KeyboardEvent) => {
    if (e.code === 'KeyV') {
      releasePTT();
    }
  };
  const onWindowBlur = () => {
    releasePTT();
  };
  const onVisibilityChange = () => {
    if (document.hidden) {
      releasePTT();
      if (state.mode === 'open' && state.micEnabled) {
        updateState({ micEnabled: false, holding: false });
      }
    } else {
      updateState({});
    }
  };
  const onWindowResize = () => {
    syncLayout();
  };

  window.addEventListener('keydown', onWindowKeyDown);
  window.addEventListener('keyup', onWindowKeyUp);
  window.addEventListener('blur', onWindowBlur);
  document.addEventListener('visibilitychange', onVisibilityChange);
  window.addEventListener('resize', onWindowResize);

  // Chat UI handlers
  tabVillage.addEventListener('click', () => {
    activeTab = 'village';
    renderMessages();
    renderControls();
  });
  tabSystem.addEventListener('click', () => {
    activeTab = 'system';
    renderMessages();
    renderControls();
  });
  chatInput.addEventListener('input', () => {
    const len = countCodePoints(chatInput.value);
    charCountEl.textContent = `${len}/${MAX_CHAT_CODEPOINTS}`;
    charCountEl.classList.toggle('is-over', len > MAX_CHAT_CODEPOINTS);
    if (transientHelpError) {
      transientHelpError = null;
      renderControls();
    }
  });

  chatForm.addEventListener('submit', (e: Event) => {
    e.preventDefault();
    const raw = chatInput.value;
    const trimmed = raw.replace(/\r?\n/g, ' ').trim();
    const len = countCodePoints(trimmed);
    if (len === 0) {
      showTransientHelpError('Tin nhắn không được để trống.');
      return;
    }
    if (len > MAX_CHAT_CODEPOINTS) {
      showTransientHelpError(`Tin nhắn tối đa ${MAX_CHAT_CODEPOINTS} ký tự.`);
      return;
    }
    submitLocalMessage(trimmed);
    chatInput.value = '';
    renderControls();
  });

  // =========================================================================
  // 3. VOICE ADAPTER & NETWORK SUBSCRIPTIONS
  // =========================================================================

  void voice.startVoiceSession('active_room', scene.player.playerId);

  const unsubDeviceError = voice.onDeviceError((permState, errVi) => {
    micWanted = false;
    link?.setStream(null);
    updateState({
      permissionState: permState,
      micEnabled: false,
      holding: false,
      errorMessageVi: errVi,
    });
  });

  const unsubRemoteSpeak = voice.onRemoteSpeakingChange((playerId, speaking, level, ev) => {
    const actor = scene.findActorById(playerId);
    const signal: RemoteSpeakerSignal = {
      playerId,
      displayName: ev?.displayName ?? actor?.displayName ?? playerId,
      gender:
        ev?.gender ??
        (actor?.characterId === 'female' ? 'female' : 'male'),
      channel: ev?.channel ?? 'village',
      authorized: ev?.authorized ?? true,
      speaking,
      level,
      updatedAtMs: ev?.timestamp ?? Date.now(),
    };

    if (isSpeakerVisibleToViewer(state, signal)) {
      speakerTracker.reportSignal({
        playerId: signal.playerId,
        displayName: signal.displayName,
        gender: signal.gender,
        channel: signal.channel,
        speaking: true,
        level: signal.level,
      });
    } else {
      speakerTracker.reportSignal({
        playerId: signal.playerId,
        channel: signal.channel,
        speaking: false,
        level: 0,
        immediateClear: !speaking || !state.hearEnabled || state.phase === 'night',
      });
    }
  });

  const unsubInboundChat = scene.network.onChatMessage((payload) => {
    const incoming: ChatMessageRecord = {
      messageId: payload.messageId ?? `net_${payload.playerId}_${payload.timestamp}`,
      clientTempId: payload.clientTempId,
      senderId: payload.playerId,
      senderName: payload.senderName ?? scene.findActorById(payload.playerId)?.displayName ?? payload.playerId,
      gender:
        payload.gender ??
        (scene.findActorById(payload.playerId)?.characterId === 'female' ? 'female' : 'male'),
      channel: payload.channel ?? 'village',
      text: payload.text,
      timestamp: payload.timestamp || Date.now(),
      isSystem: Boolean(payload.isSystem),
      status: 'confirmed',
    };
    const accepted = chatAuthority.acceptInboundMessage(incoming, state);
    if (accepted) {
      upsertRenderedMessage({ ...accepted, clientTempId: payload.clientTempId });
    }
  });

  const unsubChatFail = net?.on('chatFail', ({ tempId, error }) => {
    const msg = renderedMessages.find((m) => m.clientTempId === tempId);
    if (msg) upsertRenderedMessage({ ...msg, status: 'failed', errorVi: error });
    showTransientHelpError(error);
  });
  // The server's word on who may speak where; the phase rules only cover practice without a room
  const syncVoiceLink = () => {
    if (!net?.inRoom) {
      updateState({ voiceGrant: undefined, voiceConnected: true });
      return;
    }
    updateState({
      voiceGrant: net.voice.channel,
      voiceConnected: net.status === 'online' && link?.state !== 'lost' && !net.voice.down,
    });
  };
  const unsubVoice = net?.on('voice', syncVoiceLink);
  const unsubStatus = net?.on('status', syncVoiceLink);
  link?.onState(syncVoiceLink);
  const unsubRoom = net?.on('room', () => {
    renderControls();
  });

  const unsubPlayerLeave = scene.network.onPlayerLeave((playerId) => {
    speakerTracker.clearPlayer(playerId);
  });

  // =========================================================================
  // 4. PER-FRAME AUDIO METER & IN-WORLD NAMEPLATE SPEAKER SYNC
  // =========================================================================

  const applySpeakerVisualsToWorld = () => {
    const speakerById = new Map(activeSpeakers.map((s) => [s.playerId, s]));
    const liveActors = scene.getAllSelectableActors();
    const seenIds = new Set<string>();

    for (const actor of liveActors) {
      seenIds.add(actor.playerId);
      const sp = speakerById.get(actor.playerId);
      if (sp && sp.active) {
        actor.setVoiceSpeakingVisual(true, sp.level, reducedMotion);
      } else if (actor.isVoiceSpeakingVisualActive()) {
        actor.setVoiceSpeakingVisual(false, 0, reducedMotion);
      }
    }

    // Clear stale tracked references if any actor disappeared
    for (const prevId of lastAppliedActors) {
      if (!seenIds.has(prevId)) {
        const gone = scene.findActorById(prevId);
        gone?.setVoiceSpeakingVisual(false, 0, reducedMotion);
      }
    }
    lastAppliedActors = seenIds;

    // Spirit-channel speakers glow on their ghost (only ever received by eliminated viewers).
    const ghostLevels = new Map<string, number>();
    for (const sp of activeSpeakers) {
      if (sp.active && sp.channel === 'spirit_forest') ghostLevels.set(sp.playerId, sp.level);
    }
    scene.seatGhost?.setSpeakingGhosts(ghostLevels);
  };

  const tick = () => {
    const now = Date.now();

    // 1. Sample real local AnalyserNode level ONLY while transmitting
    const tx = isTransmitting(state);
    const level = tx ? voice.sampleLocalAudioLevel(now, isVoicePermitted(state)) : 0;
    if (state.localLevel !== level) {
      state.localLevel = level;
    }

    // 2. Drive 8-bar local level meter strictly from real local level
    const meterLvl = getLocalMeterLevel(state);
    const litBars = Math.round(meterLvl * VOICE_METER_BARS);
    const barEls = meterEl.children;
    for (let i = 0; i < barEls.length; i++) {
      barEls[i].classList.toggle('on', i < litBars);
    }

    // 3. Feed local speaking signal into hysteresis tracker (120ms attack / 280ms release)
    if (tx && level > 0.08) {
      speakerTracker.reportSignal(
        {
          playerId: scene.player.playerId,
          displayName: scene.player.displayName || 'Bạn',
          gender: getLocalGender(),
          channel: voiceChannelOf(state),
          speaking: true,
          level,
        },
        now
      );
    } else {
      speakerTracker.reportSignal(
        {
          playerId: scene.player.playerId,
          channel: state.channel,
          speaking: false,
          level: 0,
          immediateClear: !tx,
        },
        now
      );
    }

    // 4. Step 120ms/280ms hysteresis across all speakers & apply to live Phaser characters
    const nextSpeakers = speakerTracker.step(now);
    const prevKey = activeSpeakers.map((s) => `${s.playerId}:${s.active}`).join('|');
    const nextKey = nextSpeakers.map((s) => `${s.playerId}:${s.active}`).join('|');
    activeSpeakers = nextSpeakers;

    applySpeakerVisualsToWorld();
    if (prevKey !== nextKey) {
      renderSpeakerIndicators();
    }

    rafId = window.requestAnimationFrame(tick);
  };

  // Seed initial clean room welcome system message (no hardcoded demo player names or fake timer!)
  const welcome = chatAuthority.recordSystemMessage('Phòng Làng Ánh Lửa đã sẵn sàng. Mic mặc định tắt.');
  renderedMessages.push(welcome);

  const setChatOpen = (open: boolean) => {
    chatOpen = open;
    if (open) unreadCount = 0;
    syncLayout();
    if (open) messagesEl.scrollTop = messagesEl.scrollHeight;
  };

  const controller: ChatVoiceHudController = {
    syncFromMatchState: (params) => {
      const prevPhase = state.phase;
      const prevMatchPhase = state.matchPhase;
      const perms = derivePhaseCommPermissions(params);

      // On night lock or spectator transition: stop publishing, clear speakers, prevent stale voice bleed!
      const enteringOrLeavingGhost = Boolean(perms.ghostChannel) !== Boolean(state.ghostChannel);
      if (
        enteringOrLeavingGhost ||
        (state.voiceGrant === undefined && !perms.ghostChannel && (perms.phase === 'night' || perms.isSpectator))
      ) {
        voice.setTransmitting(false, perms.channel);
        speakerTracker.clearAll();
        activeSpeakers = [];
        applySpeakerVisualsToWorld();
      }

      updateState({
        ...perms,
        // Every vote brings a new state: it must not cut off somebody who is talking
        holding: state.holding && prevPhase === perms.phase && !enteringOrLeavingGhost,
      });
      // The vote board lives where the sound panel opens
      if (params.matchPhase === 'DAY_VOTE' && prevMatchPhase !== 'DAY_VOTE') closeVoicePanel();

      if (prevPhase !== perms.phase) {
        const notice =
          perms.phase === 'night'
            ? `Đêm ${Math.max(1, perms.nightNumber)} · Kênh làng tạm khóa.`
            : `Ngày ${Math.max(1, perms.dayNumber)} · Kênh thảo luận đã mở.`;
        const sys = chatAuthority.recordSystemMessage(notice, 'village');
        upsertRenderedMessage(sys);
      }

      renderMessages();
    },

    setReducedMotion: (enabled) => {
      reducedMotion = enabled;
      renderControls();
      applySpeakerVisualsToWorld();
    },

    setConnected: (connected) => {
      if (!connected) {
        voice.setTransmitting(false);
        speakerTracker.clearAll();
        activeSpeakers = [];
        applySpeakerVisualsToWorld();
      }
      updateState({
        voiceConnected: connected,
        micEnabled: connected ? state.micEnabled : false,
        holding: false,
      });
    },

    setChatOpen,

    toggleChat: () => setChatOpen(!chatOpen),

    isChatOpen: () => chatOpen,

    pushSystemNotice: (text: string) => {
      const sys = chatAuthority.recordSystemMessage(text, 'village');
      upsertRenderedMessage(sys);
    },

    pushPlayerMessage: ({ senderId, senderName, gender, text }) => {
      const res = chatAuthority.submitMessage({
        senderId, senderName, gender,
        channel: 'village',
        rawText: text,
        senderAlive: true,
        phase: state.phase,
      });
      if (res.ok && res.message) upsertRenderedMessage(res.message);
    },

    onLocalVillageMessage: (listener) => {
      localMessageListeners.push(listener);
    },

    getVoiceAdapter: () => voice,

    getTelemetry: () => ({
      micState: deriveVoiceMicState(state),
      micEnabled: state.micEnabled,
      hearEnabled: state.hearEnabled,
      mode: state.mode,
      holding: state.holding,
      transmitting: isTransmitting(state),
      localLevel: getLocalMeterLevel(state),
      permissionState: state.permissionState,
      phase: state.phase,
      matchPhase: state.matchPhase,
      channel: state.channel,
      voiceChannel: isVoicePermitted(state) ? voiceChannelOf(state) : null,
      alive: state.alive,
      isSpectator: state.isSpectator,
      voiceConnected: state.voiceConnected,
      chatOpen,
      activeTab,
      messageCount: renderedMessages.length,
      activeSpeakers: activeSpeakers.map((s) => ({ ...s })),
      streamAcquisitionCount: voice.getStreamAcquisitionCount(),
      errorMessageVi: state.errorMessageVi,
      transportLabelVi: voice.getTransportMeta().labelVi,
    }),

    resetRoom: () => {
      micWanted = false;
      closeVoicePanel();
      voice.releaseMicrophone();
      link?.setStream(null);
      updateState({ micEnabled: false, holding: false, permissionState: 'idle', errorMessageVi: null });
      renderedMessages = [];
      unreadCount = 0;
      activeTab = 'village';
      syncLayout();
      renderMessages();
      renderControls();
    },

    destroy: () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      if (transientErrorTimer !== null) window.clearTimeout(transientErrorTimer);
      window.removeEventListener('keydown', onWindowKeyDown);
      window.removeEventListener('keyup', onWindowKeyUp);
      window.removeEventListener('blur', onWindowBlur);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('resize', onWindowResize);
      unsubDeviceError();
      unsubRemoteSpeak();
      unsubInboundChat();
      unsubChatFail?.();
      unsubRoom?.();
      unsubVoice?.();
      unsubStatus?.();
      unsubSettings();
      window.removeEventListener('dtl-open-voice-panel', openSoundPanel);
      closeVoicePanel();
      link?.setStream(null);
      unsubPlayerLeave();
      voice.stopVoiceSession();
      speakerTracker.clearAll();
      topSpeakerPill.remove();
      voiceDock.remove();
      chatPanel.remove();
    },
  };

  renderMessages();
  renderControls();
  syncLayout();
  rafId = window.requestAnimationFrame(tick);

  scene.chatVoice = controller;
  exposeForDev('__CHAT_VOICE_HUD__', controller);

  return controller;
}
