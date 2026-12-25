import { fullscreenButton } from './Fullscreen';
import { dtlAudio } from '@/audio/DtlAudioEngine';
import { exposeForDev } from '@/dev/devMode';
import {
  DonateQrLoadStatus,
  DtlRoomSummary,
  DtlUserProfile,
  fetchCurrentSession,
  fetchServerRoom,
  getDtlIconPath,
  leaveServerRoom,
  logoutAccount,
  resolveDonateQrDisplayState,
  updateAccountProfile,
} from '@/auth/dtlAuthClient';
import { renderInlineBadgeHtml } from '@/auth/dtlBadges';
import {
  DtlAuthMode,
  DtlAuthPanelController,
  mountDtlAuthPanel,
} from './DtlAuthPanel';
import {
  LobbyCharacterStageController,
  mountLobbyCharacterStage,
} from './DtlLobbyCharacterStage';
import {
  escapeHtml,
  formatNumberVi,
  mountDtlLobbyModals,
  renderPortraitMarkup,
} from './DtlLobbyModals';
import { narratorWanted, setNarratorWanted } from '@/audio/Narrator';
import { cinematicsWanted, setCinematicsWanted } from './Cinematics';
import { handbookSeen, markHandbookSeen, openHandbook } from './Handbook';
import { closeGameModals, gameIconButton, showNote } from './kit/kit';
import { mountNoticeBoard } from './NoticeBoard';
import { SocialUI, mountSocialUI } from './SocialUI';
import { openVoicePanel } from './VoiceSettingsPanel';
import { createRoomSync } from './RoomSync';
import { bindPlayerPrefs, playerPrefsHtml } from './PlayerPrefs';
import type { ByeReason } from '@/online/protocol';

export type DtlPreGameRoute = 'title' | 'login' | 'register' | 'lobby' | 'game';

export interface DtlPreGameCallbacks {
  /** Practice, straight to the bot setup. */
  onPlayWithBots: () => void;
  onEnterGame: (user: DtlUserProfile, room?: DtlRoomSummary) => void;
  onReturnToLobby: (user: DtlUserProfile) => void;
  onUserUpdated: (user: DtlUserProfile) => void;
  onLoggedOut: () => void;
  onSettingsChanged: (settings: { sound: boolean; reducedMotion: boolean }) => void;
}

export interface DtlTitleScreenController {
  getRoute: () => DtlPreGameRoute;
  getUser: () => DtlUserProfile | null;
  navigate: (route: Exclude<DtlPreGameRoute, 'game'>, pushHistory?: boolean) => void;
  enterGame: (room?: DtlRoomSummary) => void;
  toast: (text: string) => void;
  /** Newer data of the room being played, from the room socket. */
  syncRoom: (room: DtlRoomSummary) => void;
  /** The server ended this player's stay in the room. */
  closeRoom: (reason: ByeReason) => void;
  requestReturnToLobby: () => void;
  openSettings: () => void;
  openProfile: () => void;
  openWallet: () => void;
  social: SocialUI;
  syncExternalUserUpdate: (user: DtlUserProfile) => void;
  logout: () => Promise<void>;
  isOverlayActive: () => boolean;
  getDonateQrStatus: () => DonateQrLoadStatus;
}

const DONATE_QR_SRC = 'assets/donate-qr.png';

function parseInitialRoute(): Exclude<DtlPreGameRoute, 'game'> {
  const path = window.location.pathname.replace(/\/+$/, '') || '/';
  if (path === '/voucher') return 'login';
  if (path === '/login') return 'login';
  if (path === '/register') return 'register';
  if (path === '/lobby' || path === '/profile' || path === '/wallet' || path === '/shop' || path === '/inventory' || path === '/rooms' || path === '/friends') {
    return 'lobby';
  }
  return 'title';
}

function routeToPathname(route: DtlPreGameRoute): string {
  switch (route) {
    case 'login':
      return '/login';
    case 'register':
      return '/register';
    case 'lobby':
      return '/lobby';
    case 'game':
      return '/game';
    case 'title':
    default:
      return '/';
  }
}

const BYE_TEXT: Record<ByeReason, string> = {
  kicked: 'Chủ phòng đã mời bạn ra khỏi phòng.',
  replaced: 'Bạn đã vào phòng này ở một cửa sổ khác.',
  closed: 'Phòng đã đóng hoặc bạn không còn trong phòng.',
  auth: 'Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại.',
};

const ROOM_KEY = 'dtl-room';
const rememberRoom = (code: string | null) => {
  try {
    if (code) sessionStorage.setItem(ROOM_KEY, code);
    else sessionStorage.removeItem(ROOM_KEY);
  } catch {
    // Storage may be blocked; then a reload just ends in the lobby
  }
};
const rememberedRoom = (): string | null => {
  try {
    return sessionStorage.getItem(ROOM_KEY);
  } catch {
    return null;
  }
};

/**
 * DTL Pre-Game Application Controller:
 * Title V3 -> Wooden Login / Register -> Main Lobby (Profile, Avatar Upload, Wallet, Rooms, Shop, Inventory, Friends) -> Live Phaser 3 Gameplay.
 *
 * Security & UX guarantees:
 * - Visible brand = "DTL" only. ZERO guest/trial bypass.
 * - Uses supplied 2D wooden PNG buttons & 16 wooden navigation icons throughout.
 * - All auth, profile, avatar upload, wallet, rooms, and shop calls go through the real server API.
 */
export function mountDtlTitleScreen(
  callbacks: DtlPreGameCallbacks
): DtlTitleScreenController {
  const root = document.createElement('div');
  root.id = 'dtl-title-root';
  document.body.appendChild(root);

  const settingsModal = document.createElement('div');
  settingsModal.id = 'dtl-settings-modal';
  settingsModal.className = 'dtl-wood-modal-backdrop hidden';
  document.body.appendChild(settingsModal);
  settingsModal.addEventListener('click', (ev) => {
    if (ev.target === settingsModal) closeSettings();
  });

  const toastEl = document.createElement('div');
  toastEl.id = 'dtl-toast';
  toastEl.className = 'dtl-toast';
  toastEl.setAttribute('role', 'status');
  toastEl.setAttribute('aria-live', 'polite');
  document.body.appendChild(toastEl);

  let toastTimer: number | null = null;
  const showToast = (msg: string) => {
    toastEl.textContent = msg;
    if (msg) dtlAudio.playUi('toast');
    if (toastTimer !== null) window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => {
      toastEl.textContent = '';
    }, 3400);
  };

  let wantsVoucher = window.location.pathname.replace(/\/+$/, '') === '/voucher';
  let currentRoute: DtlPreGameRoute = parseInitialRoute();
  let currentUser: DtlUserProfile | null = null;
  let activeRoom: DtlRoomSummary | null = null;
  let lobbyStageController: LobbyCharacterStageController | null = null;
  let authPanelController: DtlAuthPanelController | null = null;
  let donateQrStatus: DonateQrLoadStatus = 'loading';
  let soundEnabled = !dtlAudio.isMuted();
  let reducedMotion =
    typeof window !== 'undefined' &&
    Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

  const applyMotionClass = () => {
    document.documentElement.classList.toggle('dtl-reduced-motion', reducedMotion);
  };
  applyMotionClass();

  const updateUrl = (route: DtlPreGameRoute, push = true) => {
    const target = routeToPathname(route);
    if (window.location.pathname === target) return;
    try {
      if (push) window.history.pushState({ route }, '', target);
      else window.history.replaceState({ route }, '', target);
    } catch {
      // Ignore history API restrictions
    }
  };

  const noticeBoard = mountNoticeBoard({ inLobby: () => currentRoute === 'lobby', toast: (text) => showToast(text) });
  const modals = mountDtlLobbyModals({
    onUserUpdated: (updated) => {
      if (currentUser?.userId !== updated.userId) return;
      currentUser = updated;
      if (currentRoute === 'lobby') renderLobbyView();
      callbacks.onUserUpdated(updated);
    },
    onEnterGameRoom: (room) => {
      enterGame(room);
    },
    onRoomUpdated: (room) => roomSync.apply(room),
    isSoundOn: () => soundEnabled,
    onToast: showToast,
  });

  /** Between an accepted invite and the new room, the old room's goodbye is expected. */
  let moving = false;
  const social = mountSocialUI({
    toast: (text) => showToast(text),
    getRoom: () => (currentRoute === 'game' ? activeRoom : null),
    setMoving: (on) => { moving = on; },
    enterRoom: (room) => {
      if (!currentUser) return;
      if (currentRoute === 'game') callbacks.onReturnToLobby(currentUser);
      enterGame(room);
    },
    editProfile: () => { if (currentUser) modals.openProfile(currentUser); },
  });
  let guideNote: { close: () => void } | null = null;
  const showGuide = () => {
    guideNote?.close();
    openHandbook({ playWithBots: callbacks.onPlayWithBots });
  };
  let guideOffered = false;
  const offerGuide = () => {
    if (guideOffered || handbookSeen()) return;
    guideOffered = true;
    guideNote = showNote({
      icon: 'guide', title: 'Lần đầu vào làng?', text: 'Cẩm nang chỉ cách đi, nói, dùng kỹ năng và bỏ phiếu trong 2 phút.', ms: 15_000,
      actions: [{ label: 'Xem cẩm nang', tone: 'gold', run: showGuide }, { label: 'Để sau', run: markHandbookSeen }],
    });
  };

  const roomSync = createRoomSync((room, changedByHost) => {
    activeRoom = room;
    if (changedByHost) showToast('Chủ phòng vừa đổi cài đặt phòng. Áp dụng từ ván sau.');
  });

  // =========================================================================
  // 1. TITLE SCREEN V3 (/)
  // =========================================================================
  const applyDonateQrState = () => {
    const panel = root.querySelector('#dtl-donate-panel') as HTMLElement | null;
    const img = root.querySelector('#dtl-donate-qr') as HTMLImageElement | null;
    const placeholder = root.querySelector('#dtl-qr-placeholder') as HTMLElement | null;
    if (!panel || !img || !placeholder) return;

    const vis = resolveDonateQrDisplayState({
      isDev: Boolean(import.meta.env.DEV),
      status: donateQrStatus,
    });
    panel.hidden = !vis.panelVisible;
    img.hidden = !vis.imageVisible;
    placeholder.hidden = !vis.placeholderVisible;
  };

  const hydrateDonateQr = () => {
    const img = root.querySelector('#dtl-donate-qr') as HTMLImageElement | null;
    if (!img) return;
    donateQrStatus = 'loading';
    applyDonateQrState();

    img.onload = () => {
      donateQrStatus = img.naturalWidth > 0 && img.naturalHeight > 0 ? 'present' : 'broken';
      applyDonateQrState();
    };
    img.onerror = () => {
      donateQrStatus = 'missing';
      applyDonateQrState();
    };
    img.src = DONATE_QR_SRC;
  };

  const destroyLobbyStage = () => {
    if (lobbyStageController) {
      lobbyStageController.destroy();
      lobbyStageController = null;
    }
  };

  const destroyAuthPanel = () => {
    if (authPanelController) {
      authPanelController.destroy();
      authPanelController = null;
    }
    document.documentElement.classList.remove('dtl-route-auth');
  };

  const renderTitleView = () => {
    destroyLobbyStage();
    destroyAuthPanel();
    dtlAudio.setMusicMood('title');
    document.title = 'DTL';
    root.classList.remove('hidden');
    root.innerHTML = `
      <section class="dtl-welcome" aria-label="Màn hình chính DTL">
        <div class="dtl-welcome-head">
          ${fullscreenButton('dtl-icon-btn lg')}
          <button type="button" class="dtl-icon-btn lg" id="dtl-btn-settings" aria-label="Cài đặt" title="Cài đặt">
            <img src="${getDtlIconPath('settings')}" alt="" />
          </button>
        </div>

        <div class="dtl-welcome-content">
          <div class="dtl-brand">
            <img class="dtl-brand-moon" src="/assets/dtl-title-v3/moon-crest.png" alt="" aria-hidden="true" />
            <div class="dtl-logo-plate">
              <h1>DTL</h1>
              <div class="dtl-brand-subtitle">Ai sẽ sống sót qua đêm nay?</div>
            </div>
          </div>

          <div class="dtl-title-actions" role="group" aria-label="Tài khoản DTL">
            <button type="button" class="dtl-game-btn dtl-game-btn-gold" id="dtl-btn-login">
              <span>ĐĂNG NHẬP</span>
            </button>
            <button type="button" class="dtl-game-btn dtl-game-btn-green" id="dtl-btn-register">
              <span>ĐĂNG KÝ</span>
            </button>
          </div>
        </div>

        <aside class="dtl-donate-panel" id="dtl-donate-panel" aria-label="Ủng hộ DTL">
          <h2>ỦNG HỘ DTL</h2>
          <div class="dtl-donate-square">
            <div class="dtl-qr-placeholder" id="dtl-qr-placeholder">
              VỊ TRÍ<br />MÃ QR<br /><small>Chưa gắn mã</small>
            </div>
            <img class="dtl-donate-qr" id="dtl-donate-qr" alt="Mã QR ủng hộ DTL" hidden />
          </div>
          <p>Cảm ơn bạn!</p>
        </aside>
      </section>
    `;

    root.querySelector('#dtl-btn-login')?.addEventListener('click', () => navigate('login', true));
    root.querySelector('#dtl-btn-register')?.addEventListener('click', () => navigate('register', true));
    root.querySelector('#dtl-btn-settings')?.addEventListener('click', () => openSettings());
    hydrateDonateQr();
  };

  // =========================================================================
  // 2. SHARED RESPONSIVE AUTH V2 (/login, /register)
  // Matches preview/login-desktop.png, preview/register-desktop.png & preview/mobile.png
  // Switching tabs updates the mounted panel in-place without reloading background art.
  // =========================================================================
  const renderAuthView = (mode: DtlAuthMode) => {
    destroyLobbyStage();
    dtlAudio.setMusicMood('title');
    root.classList.remove('hidden');
    document.documentElement.classList.add('dtl-route-auth');

    if (authPanelController && root.querySelector('#dtl-auth-panel')) {
      if (authPanelController.getMode() !== mode) {
        authPanelController.setMode(mode, { focusInput: true });
      }
      return;
    }

    authPanelController = mountDtlAuthPanel(root, mode, {
      onBack: () => navigate('title', true),
      onModeSwitch: (nextMode) => {
        currentRoute = nextMode;
        updateUrl(nextMode, true);
      },
      onAuthenticated: (user) => {
        enterAuthenticatedLobby(user);
      },
    });
  };

  // =========================================================================
  // 3. REDESIGNED MAIN LOBBY (/lobby — Matches reference/01_Lobby.png)
  // =========================================================================
  let friendCount = 0;
  const paintFriendCount = () => {
    const el = root.querySelector<HTMLElement>('.dtl-friend-count');
    if (!el) return;
    el.hidden = friendCount === 0;
    el.textContent = String(friendCount);
  };
  social.onCount((n) => {
    friendCount = n;
    paintFriendCount();
  });

  const renderLobbyView = () => {
    destroyLobbyStage();
    destroyAuthPanel();
    if (!currentUser) {
      navigate('title', false);
      return;
    }
    const user = currentUser;
    dtlAudio.setMusicMood('tavern');
    document.title = 'DTL — Sảnh chính';
    root.classList.remove('hidden');

    const initialGender: 'male' | 'female' = user.character === 'female' ? 'female' : 'male';
    const initialSprite =
      initialGender === 'female'
        ? '/assets/characters/female_v1/frames/idle_south.png'
        : '/assets/characters/male_v3/frames/idle_south.png';

    root.innerHTML = `
      <main class="dtl-lobby" aria-label="Sảnh chính DTL">
        <header class="dtl-lobby-hud">
          <button type="button" class="dtl-lobby-brand" id="dtl-lobby-home" aria-label="DTL — Sảnh chính">
            <img src="/assets/dtl-title-v3/moon-crest.png" alt="" aria-hidden="true" />
            <strong>DTL</strong>
          </button>

          <button type="button" class="dtl-profile-pill" id="dtl-lobby-profile-pill" title="Chỉnh sửa hồ sơ (${escapeHtml(user.publicId)})">
            ${renderPortraitMarkup(user.profileAvatar, { size: 'small', frame: user.equip.frame, id: 'dtl-hud-avatar' })}
            <span class="dtl-name-with-badge">
              <b id="dtl-hud-name">${escapeHtml(user.displayName)}</b>
              ${renderInlineBadgeHtml(user.equip.badge, 'md')}
            </span>
          </button>

          <div class="dtl-hud-spacer"></div>

          <div class="dtl-wallet-pill" aria-label="Ví xu">
            <span class="dtl-coin-icon" aria-hidden="true">✦</span>
            <strong id="dtl-hud-balance">${formatNumberVi(user.coins)}</strong>
            <button type="button" class="dtl-icon-btn sm" id="dtl-lobby-topup-open" aria-label="Nạp xu" title="Nạp xu DTL">
              <img src="${getDtlIconPath('plus')}" alt="" />
            </button>
          </div>

          <button type="button" class="dtl-icon-btn dtl-notice-btn" id="dtl-lobby-notices" aria-label="Thông báo" title="Thông báo">
            <img src="${getDtlIconPath('info')}" alt="" />
            <span class="dtl-notice-count" hidden></span>
          </button>

          ${gameIconButton({ label: 'Cẩm nang làng', tile: 'guide', className: 'dtl-icon-btn', attrs: 'id="dtl-lobby-guide"' })}
          ${fullscreenButton('dtl-icon-btn')}
          <button type="button" class="dtl-icon-btn" id="dtl-lobby-settings-open" aria-label="Cài đặt" title="Cài đặt">
            <img src="${getDtlIconPath('settings')}" alt="" />
          </button>
        </header>

        <section class="dtl-lobby-main">
          <nav class="dtl-play-menu" aria-label="Chơi game DTL">
            <button type="button" class="dtl-wood-btn brown" id="dtl-btn-quick-play">CHƠI NHANH</button>
            <button type="button" class="dtl-wood-btn gold" id="dtl-btn-create-room">TẠO PHÒNG</button>
            <button type="button" class="dtl-wood-btn green" id="dtl-btn-find-room">TÌM PHÒNG</button>
          </nav>

          <section class="dtl-character-col" aria-label="Nhân vật sử dụng trong trận">
            <div
              class="dtl-character-stage"
              id="dtl-lobby-char-stage"
              tabindex="0"
              role="region"
              aria-label="Kéo chuột trái hoặc phải để xoay nhân vật 360 độ"
              title="Kéo chuột để xoay 360° hoặc cuộn chuột để đổi hướng"
            >
              <img class="dtl-pedestal" src="/assets/dtl-title-v3/pedestal.png" alt="" aria-hidden="true" />
              <div class="dtl-char-shadow" id="dtl-lobby-char-shadow" aria-hidden="true"></div>
              <img
                class="dtl-character-sprite"
                id="dtl-lobby-char-sprite"
                src="${initialSprite}"
                data-character="${initialGender}"
                alt="${initialGender === 'female' ? 'Nữ mặc định' : 'Nam mặc định'}"
                draggable="false"
              />
              <button type="button" class="dtl-turn-btn left" id="dtl-turn-left" aria-label="Xoay sang trái" title="Xoay trái">◀</button>
              <button type="button" class="dtl-turn-btn right" id="dtl-turn-right" aria-label="Xoay sang phải" title="Xoay phải">▶</button>
            </div>

            <div class="dtl-emote-strip" id="dtl-lobby-emote-strip" role="toolbar" aria-label="Thử động tác và biểu cảm nhân vật"></div>

            <button type="button" class="dtl-wood-btn brown dtl-gear-btn" id="dtl-btn-inventory">TỦ ĐỒ</button>
          </section>
        </section>

        <footer class="dtl-bottom-menu">
          <button type="button" class="dtl-wood-btn brown" id="dtl-btn-shop">CỬA HÀNG</button>
          <button type="button" class="dtl-wood-btn brown" id="dtl-btn-voucher">VOUCHER</button>
          <button type="button" class="dtl-wood-btn brown" id="dtl-btn-friends">BẠN BÈ<span class="dtl-friend-count" hidden></span></button>
          <button type="button" class="dtl-wood-btn brown" id="dtl-btn-profile-bottom">HỒ SƠ</button>
        </footer>
        <span class="dtl-lobby-credit">By DaylatoanDev</span>
      </main>
    `;

    const stageEl = root.querySelector('#dtl-lobby-char-stage') as HTMLElement | null;
    const spriteImg = root.querySelector('#dtl-lobby-char-sprite') as HTMLImageElement | null;
    const shadowEl = root.querySelector('#dtl-lobby-char-shadow') as HTMLElement | null;
    const turnLeftBtn = root.querySelector('#dtl-turn-left') as HTMLButtonElement | null;
    const turnRightBtn = root.querySelector('#dtl-turn-right') as HTMLButtonElement | null;
    const actionsBarEl = root.querySelector('#dtl-lobby-emote-strip') as HTMLElement | null;

    if (stageEl && spriteImg && shadowEl && turnLeftBtn && turnRightBtn && actionsBarEl) {
      lobbyStageController = mountLobbyCharacterStage({
        stageEl,
        spriteImg,
        shadowEl,
        turnLeftBtn,
        turnRightBtn,
        actionsBarEl,
        initialGender,
      });
    }

    root.querySelector('#dtl-lobby-profile-pill')?.addEventListener('click', () => modals.openProfile(user));
    root.querySelector('#dtl-btn-profile-bottom')?.addEventListener('click', () => social.openProfile());
    root.querySelector('#dtl-lobby-guide')?.addEventListener('click', showGuide);
    root.querySelector('#dtl-lobby-topup-open')?.addEventListener('click', () => void modals.openWallet(user));
    noticeBoard.attach(root.querySelector('#dtl-lobby-notices'));
    root.querySelector('#dtl-lobby-settings-open')?.addEventListener('click', () => openSettings());
    root.querySelector('#dtl-btn-quick-play')?.addEventListener('click', () => enterGame());
    root.querySelector('#dtl-btn-create-room')?.addEventListener('click', () => modals.openCreateRoom(user));
    root.querySelector('#dtl-btn-find-room')?.addEventListener('click', () => void modals.openFindRooms(user));
    root.querySelector('#dtl-btn-inventory')?.addEventListener('click', () => void modals.openInventory(user));
    root.querySelector('#dtl-btn-voucher')?.addEventListener('click', () => modals.openVoucher(user));
    root.querySelector('#dtl-btn-shop')?.addEventListener('click', () => void modals.openShop(user));
    root.querySelector('#dtl-btn-friends')?.addEventListener('click', () => social.openFriends());
    paintFriendCount();
  };

  // =========================================================================
  // 4. TRANSITIONS & SETTINGS MODAL
  // =========================================================================
  const enterAuthenticatedLobby = (user: DtlUserProfile, pushHistory = true) => {
    currentUser = user;
    social.setUser(user);
    if (!wantsVoucher) offerGuide();
    soundEnabled = user.settings.sound;
    reducedMotion = user.settings.reducedMotion;
    applyMotionClass();
    currentRoute = 'lobby';
    closeSettings();
    modals.close();
    updateUrl('lobby', pushHistory);
    callbacks.onSettingsChanged({ sound: soundEnabled, reducedMotion });
    callbacks.onUserUpdated(user);
    renderLobbyView();
    if (wantsVoucher) {
      wantsVoucher = false;
      modals.openVoucher(user);
    }
  };

  const enterGame = (room?: DtlRoomSummary) => {
    if (!currentUser) {
      navigate('title', true);
      return;
    }
    guideNote?.close();
    destroyLobbyStage();
    destroyAuthPanel();
    activeRoom = room ?? null;
    roomSync.follow(activeRoom);
    rememberRoom(activeRoom?.code ?? null);
    currentRoute = 'game';
    document.title = 'DTL';
    noticeBoard.close();
    modals.close();
    closeSettings();
    root.classList.add('hidden');
    root.innerHTML = '';
    updateUrl('game', true);
    callbacks.onEnterGame(currentUser, room);
  };

  /** After a page reload: straight back into the room, if the server still counts this player in. */
  const returnToRoom = async () => {
    const code = rememberedRoom();
    if (!code) return;
    const res = await fetchServerRoom(code);
    if (res.ok && res.room && currentRoute === 'lobby') enterGame(res.room);
    else rememberRoom(null);
  };

  const requestReturnToLobby = () => {
    if (!currentUser) {
      navigate('title', true);
      return;
    }
    const warning = activeRoom?.matchActive
      ? 'Ván đang diễn ra. Khi bạn rời đi, nhân vật của bạn sẽ bỏ lượt và bỏ phiếu trống cho tới hết ván. Nếu còn sống mà bỏ đi, bạn không được tính thắng và không nhận xu.'
      : activeRoom?.isHost
        ? 'Bạn là chủ phòng. Khi bạn rời đi, quyền chủ phòng chuyển cho người khác.'
        : undefined;
    modals.openConfirmLeave(() => {
      if (activeRoom) void leaveServerRoom(activeRoom.code);
      showLobby();
    }, warning);
  };

  const showLobby = () => {
    activeRoom = null;
    roomSync.follow(null);
    rememberRoom(null);
    closeSettings();
    modals.close();
    currentRoute = 'lobby';
    updateUrl('lobby', true);
    callbacks.onReturnToLobby(currentUser!);
    renderLobbyView();
  };

  const navigate = (route: Exclude<DtlPreGameRoute, 'game'>, pushHistory = true) => {
    if (route === 'lobby' && !currentUser) {
      currentRoute = 'title';
      updateUrl('title', false);
      renderTitleView();
      return;
    }
    currentRoute = route;
    modals.close();
    updateUrl(route, pushHistory);
    if (route === 'title') renderTitleView();
    else if (route === 'lobby') renderLobbyView();
    else renderAuthView(route);
  };

  const closeSettings = () => {
    settingsModal.classList.add('hidden');
    settingsModal.innerHTML = '';
  };

  const openSettings = () => {
    dtlAudio.playUi('open');
    const audioPrefs = dtlAudio.getPreferences();
    const bgmPct = Math.round(audioPrefs.musicVolume * 100);
    const sfxPct = Math.round(audioPrefs.sfxVolume * 100);
    settingsModal.classList.remove('hidden');
    settingsModal.innerHTML = `
      <section class="dtl-wood-dialog compact" role="dialog" aria-modal="true" aria-labelledby="dtl-set-title">
        <h1 class="dtl-dialog-title" id="dtl-set-title">CÀI ĐẶT DTL</h1>
        <button type="button" class="dtl-icon-btn dtl-dialog-close" id="dtl-settings-close" aria-label="Đóng">
          <img src="${getDtlIconPath('close')}" alt="" />
        </button>

        <label class="dtl-switch-row">
          <span>Âm thanh tổng</span>
          <input type="checkbox" class="dtl-switch" id="dtl-set-sound" ${soundEnabled ? 'checked' : ''} />
        </label>

        <div class="dtl-slider-row">
          <div class="dtl-slider-head">
            <label for="dtl-set-bgm-vol">Nhạc nền</label>
            <strong id="dtl-set-bgm-val">${bgmPct}%</strong>
          </div>
          <input type="range" class="dtl-range" id="dtl-set-bgm-vol" min="0" max="100" step="5" value="${bgmPct}" ${soundEnabled ? '' : 'disabled'} />
        </div>

        <div class="dtl-slider-row">
          <div class="dtl-slider-head">
            <label for="dtl-set-sfx-vol">Hiệu ứng &amp; môi trường</label>
            <strong id="dtl-set-sfx-val">${sfxPct}%</strong>
          </div>
          <div class="dtl-slider-inline">
            <input type="range" class="dtl-range" id="dtl-set-sfx-vol" min="0" max="100" step="5" value="${sfxPct}" ${soundEnabled ? '' : 'disabled'} />
            <button type="button" class="dtl-test-audio-btn" id="dtl-set-test-audio" ${soundEnabled ? '' : 'disabled'}>Nghe thử</button>
          </div>
        </div>

        <label class="dtl-switch-row">
          <span>Giọng quản trò</span>
          <input type="checkbox" class="dtl-switch" id="dtl-set-narrator" ${narratorWanted() ? 'checked' : ''} />
        </label>

        <label class="dtl-switch-row">
          <span>Giảm chuyển động</span>
          <input type="checkbox" class="dtl-switch" id="dtl-set-reduced" ${reducedMotion ? 'checked' : ''} />
        </label>

        <label class="dtl-switch-row">
          <span>Cảnh chuyển trong ván</span>
          <input type="checkbox" class="dtl-switch" id="dtl-set-scenes" ${cinematicsWanted() ? 'checked' : ''} />
        </label>

        ${playerPrefsHtml()}

        <button type="button" class="dtl-wood-btn brown" style="max-width:320px;margin:14px auto 0;font-size:20px;" id="dtl-set-voice">MIC &amp; ÂM THANH</button>
        ${
          activeRoom && currentRoute === 'game'
            ? '<button type="button" class="dtl-wood-btn green" style="max-width:320px;margin:14px auto 0;font-size:20px;" id="dtl-set-room">CÀI ĐẶT PHÒNG</button>'
            : ''
        }
        ${
          currentRoute === 'game'
            ? `<p class="dtl-set-keys"><b>Phím:</b> WASD đi · Shift chạy · Space nhảy · E ngồi/đứng · 1–9, 0 cảm xúc · V giữ để nói · Enter gửi tin.<br />Mic, nghe và cài đặt âm thanh nằm ở thanh dưới bản đồ.</p>`
            : ''
        }
        <div class="dtl-dialog-footer">
          ${
            currentUser
              ? `<button type="button" class="dtl-icon-btn" id="dtl-set-logout" aria-label="Đăng xuất về Trang đầu" title="Đăng xuất về Trang đầu">
                   <img src="${getDtlIconPath('logout')}" alt="" />
                 </button>`
              : ''
          }
          <button type="button" class="dtl-wood-btn gold" style="max-width:200px;" id="dtl-set-done">HOÀN TẤT</button>
        </div>
      </section>
    `;

    settingsModal.querySelector('#dtl-settings-close')?.addEventListener('click', closeSettings);
    settingsModal.querySelector('#dtl-set-done')?.addEventListener('click', closeSettings);

    settingsModal.querySelector('#dtl-set-voice')?.addEventListener('click', () => {
      closeSettings();
      // In a game the panel opens beside the map; here it is where the microphone is tried out first
      if (currentRoute === 'game') window.dispatchEvent(new Event('dtl-open-voice-panel'));
      else openVoicePanel(document.body, null);
    });
    settingsModal.querySelector('#dtl-set-room')?.addEventListener('click', () => {
      closeSettings();
      if (activeRoom) modals.openRoomSettings(activeRoom);
    });
    const soundCb = settingsModal.querySelector('#dtl-set-sound') as HTMLInputElement | null;
    const redCb = settingsModal.querySelector('#dtl-set-reduced') as HTMLInputElement | null;
    const bgmSlider = settingsModal.querySelector('#dtl-set-bgm-vol') as HTMLInputElement | null;
    const sfxSlider = settingsModal.querySelector('#dtl-set-sfx-vol') as HTMLInputElement | null;
    const bgmVal = settingsModal.querySelector('#dtl-set-bgm-val') as HTMLElement | null;
    const sfxVal = settingsModal.querySelector('#dtl-set-sfx-val') as HTMLElement | null;
    const testAudioBtn = settingsModal.querySelector('#dtl-set-test-audio') as HTMLButtonElement | null;

    const persistSettings = () => {
      applyMotionClass();
      dtlAudio.setMuted(!soundEnabled);
      callbacks.onSettingsChanged({ sound: soundEnabled, reducedMotion });
      if (currentUser) {
        currentUser = {
          ...currentUser,
          settings: { sound: soundEnabled, reducedMotion },
        };
        void updateAccountProfile({ settings: { sound: soundEnabled, reducedMotion } });
      }
    };

    soundCb?.addEventListener('change', () => {
      soundEnabled = Boolean(soundCb.checked);
      if (bgmSlider) bgmSlider.disabled = !soundEnabled;
      if (sfxSlider) sfxSlider.disabled = !soundEnabled;
      if (testAudioBtn) testAudioBtn.disabled = !soundEnabled;
      persistSettings();
      if (soundEnabled) dtlAudio.playUi('confirm');
    });
    bgmSlider?.addEventListener('input', () => {
      const pct = Number(bgmSlider.value);
      if (bgmVal) bgmVal.textContent = `${pct}%`;
      dtlAudio.setMusicVolume(pct / 100);
    });
    sfxSlider?.addEventListener('input', () => {
      const pct = Number(sfxSlider.value);
      if (sfxVal) sfxVal.textContent = `${pct}%`;
      dtlAudio.setSfxVolume(pct / 100);
    });
    sfxSlider?.addEventListener('change', () => {
      dtlAudio.playUi('click');
    });
    testAudioBtn?.addEventListener('click', () => {
      dtlAudio.playPhase('mayor_elected');
    });
    settingsModal.querySelector<HTMLInputElement>('#dtl-set-narrator')?.addEventListener('change', (e) => setNarratorWanted((e.target as HTMLInputElement).checked));
    settingsModal.querySelector<HTMLInputElement>('#dtl-set-scenes')?.addEventListener('change', (e) => {
      setCinematicsWanted((e.target as HTMLInputElement).checked);
    });
    bindPlayerPrefs(settingsModal);
    redCb?.addEventListener('change', () => {
      reducedMotion = Boolean(redCb.checked);
      persistSettings();
    });

    settingsModal.querySelector('#dtl-set-logout')?.addEventListener('click', () => {
      void logout();
    });

    (settingsModal.querySelector('#dtl-set-done') as HTMLElement | null)?.focus({ preventScroll: true });
  };

  const logout = async () => {
    if (activeRoom) {
      await leaveServerRoom(activeRoom.code);
      activeRoom = null;
      roomSync.follow(null);
    }
    rememberRoom(null);
    await logoutAccount();
    currentUser = null;
    social.setUser(null);
    closeGameModals();
    destroyAuthPanel();
    modals.close();
    closeSettings();
    callbacks.onLoggedOut();
    navigate('title', true);
  };

  window.addEventListener('keydown', (e) => {
    if (settingsModal.classList.contains('hidden')) return;
    if (e.key === 'Escape') closeSettings();
    if (e.key !== 'Tab') return;
    // Keep the keyboard inside the open dialog
    const items = [...settingsModal.querySelectorAll<HTMLElement>('button, input')];
    const edge = e.shiftKey ? items[0] : items[items.length - 1];
    if (document.activeElement === edge || !settingsModal.contains(document.activeElement)) {
      e.preventDefault();
      items[e.shiftKey ? items.length - 1 : 0]?.focus();
    }
  });

  window.addEventListener('popstate', () => {
    const next = parseInitialRoute();
    if (!currentUser) {
      currentRoute = next === 'lobby' ? 'title' : next;
      if (currentRoute === 'title') renderTitleView();
      else renderAuthView(currentRoute);
    } else if (currentRoute === 'game') {
      // Prevent blind browser back from abandoning an active match silently
      updateUrl('game', false);
      requestReturnToLobby();
    } else {
      currentRoute = 'lobby';
      updateUrl('lobby', false);
      renderLobbyView();
    }
  });

  // Render unauthenticated initial view immediately (ZERO guest access)
  if (currentRoute === 'login' || currentRoute === 'register') {
    renderAuthView(currentRoute);
  } else {
    currentRoute = 'title';
    renderTitleView();
  }

  // Verify existing server-side HttpOnly session on boot
  void fetchCurrentSession().then((res) => {
    if (res.ok && res.authenticated && res.user) {
      const resume = !wantsVoucher;
      enterAuthenticatedLobby(res.user, false);
      if (resume) void returnToRoom();
    }
  });

  const controller: DtlTitleScreenController = {
    getRoute: () => currentRoute,
    getUser: () => currentUser,
    navigate,
    enterGame,
    toast: showToast,
    syncRoom: (room) => roomSync.apply(room, true),
    closeRoom: (reason) => {
      if (!currentUser || currentRoute !== 'game' || moving) return;
      showLobby();
      showToast(BYE_TEXT[reason]);
    },
    requestReturnToLobby,
    openSettings,
    openProfile: () => social.openProfile(),
    social,
    openWallet: () => {
      if (currentUser) void modals.openWallet(currentUser);
    },
    syncExternalUserUpdate: (user) => {
      currentUser = user;
      if (currentRoute === 'lobby') renderLobbyView();
    },
    logout,
    isOverlayActive: () => currentRoute !== 'game',
    getDonateQrStatus: () => donateQrStatus,
  };

  exposeForDev('__DTL_TITLE__', controller);

  return controller;
}
